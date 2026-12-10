import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { setupZMKMocks } from "@cormoran/zmk-studio-react-hook/testing";
import App, { TEMPLATE_CREDIT_REPO } from "../src/App";

// Mock the ZMK client
jest.mock("@zmkfirmware/zmk-studio-ts-client", () => ({
  create_rpc_connection: jest.fn(),
  call_rpc: jest.fn(),
}));

jest.mock("../src/bleTransport", () => ({
  ...jest.requireActual("../src/bleTransport"),
  connectGatt: jest.fn(),
}));

// App.tsx uses connectSerial (not the ts-client's raw transport/serial
// connect) so that a manual USB connect remembers the port for auto-reconnect
// -- see @cormoran/zmk-studio-react-hook's README. Mock just that one export,
// keeping everything else (ZMKConnection, hooks, etc.) real.
jest.mock("@cormoran/zmk-studio-react-hook", () => ({
  ...jest.requireActual("@cormoran/zmk-studio-react-hook"),
  connectSerial: jest.fn(),
}));

// jsdom defines neither navigator.serial nor navigator.bluetooth by default;
// define/delete them per test to exercise feature detection.
function setTransportSupport({
  serial,
  bluetooth,
}: {
  serial: boolean;
  bluetooth: boolean;
}) {
  if (serial) {
    Object.defineProperty(navigator, "serial", {
      value: {},
      configurable: true,
    });
  } else {
    delete (navigator as { serial?: unknown }).serial;
  }
  if (bluetooth) {
    Object.defineProperty(navigator, "bluetooth", {
      value: {},
      configurable: true,
    });
  } else {
    delete (navigator as { bluetooth?: unknown }).bluetooth;
  }
}

describe("App Component", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    setTransportSupport({ serial: false, bluetooth: false });
  });

  describe("Basic Rendering", () => {
    it("renders the header in Japanese by default", () => {
      render(<App />);

      expect(screen.getByText("トラックパッド設定")).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "キーボードに接続" })
      ).toBeInTheDocument();
      expect(document.documentElement.lang).toBe("ja");
    });

    it("switches to English and remembers it", async () => {
      const user = userEvent.setup();
      const { unmount } = render(<App />);

      await user.click(screen.getByRole("button", { name: "English" }));
      expect(screen.getByText("Trackpad Settings")).toBeInTheDocument();
      expect(document.documentElement.lang).toBe("en");

      unmount();
      render(<App />);
      expect(screen.getByText("Trackpad Settings")).toBeInTheDocument();
    });

    it("cycles the theme light, dark, then OS and remembers it", async () => {
      const user = userEvent.setup();
      window.localStorage.setItem(
        "iqs9151-settings.preferences",
        JSON.stringify({ theme: "light" })
      );
      const { unmount } = render(<App />);
      expect(document.documentElement.dataset.theme).toBe("light");

      await user.click(screen.getByRole("button", { name: /テーマ: ライト/ }));
      expect(document.documentElement.dataset.theme).toBe("dark");

      unmount();
      render(<App />);
      expect(document.documentElement.dataset.theme).toBe("dark");
      await user.click(screen.getByRole("button", { name: /テーマ: ダーク/ }));
      expect(
        screen.getByRole("button", { name: /テーマ: OSに合わせる/ })
      ).toBeInTheDocument();
    });

    it("renders footer with repo link", () => {
      render(<App />);

      expect(
        screen.getByRole("link", {
          name: "4mplelab/zmk-feature-iqs9151-settings",
        })
      ).toHaveAttribute(
        "href",
        "https://github.com/4mplelab/zmk-feature-iqs9151-settings"
      );
    });

    it("should render a permanent template credit that survives initialization", () => {
      render(<App />);

      expect(screen.getByText(/Built from/i)).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: TEMPLATE_CREDIT_REPO })
      ).toHaveAttribute("href", `https://github.com/${TEMPLATE_CREDIT_REPO}`);
      const creditLink = screen.getByRole("link", { name: "@cormoran" });
      expect(creditLink).toHaveAttribute("href", "https://github.com/cormoran");
    });
  });

  describe("Transport feature detection", () => {
    it("shows both connect buttons when both transports are supported", () => {
      setTransportSupport({ serial: true, bluetooth: true });
      render(<App />);

      expect(screen.getByText("USBで接続")).toBeInTheDocument();
      expect(screen.getByText("Bluetoothで接続")).toBeInTheDocument();
    });

    it("shows only USB button when only Web Serial is supported", () => {
      setTransportSupport({ serial: true, bluetooth: false });
      render(<App />);

      expect(screen.getByText("USBで接続")).toBeInTheDocument();
      expect(screen.queryByText("Bluetoothで接続")).not.toBeInTheDocument();
      expect(screen.queryByText(/見つからない場合/)).not.toBeInTheDocument();
    });

    it("shows only Bluetooth button when only Web Bluetooth is supported", () => {
      setTransportSupport({ serial: false, bluetooth: true });
      render(<App />);

      expect(screen.queryByText("USBで接続")).not.toBeInTheDocument();
      expect(screen.getByText("Bluetoothで接続")).toBeInTheDocument();
    });

    it("shows a hint that unlocking may be needed for the keyboard to appear over Bluetooth", () => {
      setTransportSupport({ serial: false, bluetooth: true });
      render(<App />);

      expect(screen.getByText(/見つからない場合/)).toBeInTheDocument();
      expect(screen.getByText(/studio_unlock/i)).toBeInTheDocument();
    });

    it("shows a guidance message when neither transport is supported", () => {
      setTransportSupport({ serial: false, bluetooth: false });
      render(<App />);

      expect(screen.queryByText("USBで接続")).not.toBeInTheDocument();
      expect(screen.queryByText("Bluetoothで接続")).not.toBeInTheDocument();
      expect(screen.getByText(/Chromium系のブラウザ/)).toBeInTheDocument();
    });
  });

  describe("Connection Flow", () => {
    let mocks: ReturnType<typeof setupZMKMocks>;

    beforeEach(() => {
      mocks = setupZMKMocks();
    });

    it("should connect to device via USB when connect button is clicked", async () => {
      setTransportSupport({ serial: true, bluetooth: true });
      mocks.mockSuccessfulConnection({
        deviceName: "Test Keyboard",
        subsystems: ["simplelab__iqs9151_settings"],
      });

      const { connectSerial } = await import("@cormoran/zmk-studio-react-hook");
      (connectSerial as jest.Mock).mockResolvedValue(mocks.mockTransport);

      render(<App />);

      const user = userEvent.setup();
      await user.click(screen.getByText("USBで接続"));

      await waitFor(() => {
        expect(screen.getByText("Test Keyboard")).toBeInTheDocument();
      });

      expect(screen.getByRole("button", { name: "切断" })).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "ジェスチャー" })
      ).toBeInTheDocument();
    });

    it("should connect to device via Bluetooth when connect button is clicked", async () => {
      setTransportSupport({ serial: true, bluetooth: true });
      mocks.mockSuccessfulConnection({
        deviceName: "Test Keyboard BLE",
        subsystems: ["simplelab__iqs9151_settings"],
      });

      const { connectGatt } = await import("../src/bleTransport");
      (connectGatt as jest.Mock).mockResolvedValue(mocks.mockTransport);
      Object.defineProperty(navigator, "bluetooth", {
        configurable: true,
        value: {
          requestDevice: jest.fn(async () => ({
            id: "selected-lism",
            name: "Test Keyboard BLE",
          })),
        },
      });

      render(<App />);

      const user = userEvent.setup();
      await user.click(screen.getByText("Bluetoothで接続"));

      await waitFor(() => {
        expect(screen.getByText("Test Keyboard BLE")).toBeInTheDocument();
      });
    });
  });

  describe("Pages", () => {
    it("keeps a page and its edits when switching to the other and back", async () => {
      const mocks = setupZMKMocks();
      setTransportSupport({ serial: true, bluetooth: false });
      mocks.mockSuccessfulConnection({
        deviceName: "Test Keyboard",
        subsystems: ["simplelab__iqs9151_settings"],
      });
      const { connectSerial } = await import("@cormoran/zmk-studio-react-hook");
      (connectSerial as jest.Mock).mockResolvedValue(mocks.mockTransport);

      render(<App />);
      const user = userEvent.setup();
      await user.click(screen.getByText("USBで接続"));
      const gestures = await screen.findByRole("heading", {
        name: "ジェスチャー",
      });

      await user.click(screen.getByRole("button", { name: "辺の操作" }));
      // Hidden, not unmounted: unmounting would drop unsaved edits, which
      // the keyboard already runs, and a reload would show them as saved.
      expect(gestures).toBeInTheDocument();
      expect(gestures).not.toBeVisible();

      await user.click(screen.getByRole("button", { name: "ジェスチャー" }));
      expect(gestures).toBeVisible();
    });
  });

  describe("Auto-reconnect", () => {
    it("does not crash and stays disconnected when no serial port was previously paired", async () => {
      // No navigator.serial defined: ZMKConnection's autoReconnect calls
      // connectToPairedSerial(), which resolves null silently in that case.
      setTransportSupport({ serial: false, bluetooth: false });

      render(<App />);

      await waitFor(() => {
        expect(screen.getByText(/Chromium系のブラウザ/)).toBeInTheDocument();
      });
    });
  });
});
