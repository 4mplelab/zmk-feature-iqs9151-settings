import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ResetDefaults } from "../src/DefaultsControl";
import { restoreFirmwareDefaults } from "../src/restoreDefaults";
import { useCustomSettings } from "../src/useCustomSettings";
import { useStudioLockState } from "@cormoran/zmk-studio-react-hook";

jest.mock("../src/restoreDefaults", () => ({
  restoreFirmwareDefaults: jest.fn(),
}));
jest.mock("../src/useCustomSettings", () => ({
  useCustomSettings: jest.fn(),
  drainLivePreviews: jest.fn(async () => {}),
}));
jest.mock("@cormoran/zmk-studio-react-hook", () => ({
  useStudioLockState: jest.fn(),
  useCustomSubsystem: () => ({ call: jest.fn() }),
}));

beforeEach(() => {
  jest.clearAllMocks();
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() {
      this.removeAttribute("open");
    },
  });
  jest.mocked(useCustomSettings).mockReturnValue({
    ready: true,
    available: true,
    moduleIndex: 2,
    list: jest.fn(),
    reset: jest.fn(),
    write: jest.fn(),
  });
  jest
    .mocked(useStudioLockState)
    .mockReturnValue({ locked: false } as ReturnType<
      typeof useStudioLockState
    >);
  jest.mocked(restoreFirmwareDefaults).mockResolvedValue(undefined);
});

function setup(busy = false) {
  const onBusy = jest.fn(),
    onReload = jest.fn();
  render(
    <ResetDefaults
      moduleSubsystemIdentifier="simplelab__iqs9151_settings"
      onBusy={onBusy}
      onReload={onReload}
      externallyBusy={busy}
    />
  );
  return { onBusy, onReload };
}

it("requires confirmation; cancelling makes no device request", () => {
  setup();
  fireEvent.click(screen.getByText("FWのデフォルトに戻す"));
  expect(screen.getByRole("dialog")).toBeVisible();
  fireEvent.click(screen.getByText("キャンセル"));
  expect(restoreFirmwareDefaults).not.toHaveBeenCalled();
});

it("suspends editors, restores defaults, and reloads all pages", async () => {
  const f = setup();
  fireEvent.click(screen.getByText("FWのデフォルトに戻す"));
  fireEvent.click(screen.getByText("初期化する"));
  await screen.findByText("FWのデフォルトに戻しました。");
  expect(f.onBusy.mock.calls).toEqual([[true], [false]]);
  expect(f.onReload).toHaveBeenCalledTimes(1);
});

it("reports failure, reloads actual state, and never shows success", async () => {
  jest.mocked(restoreFirmwareDefaults).mockRejectedValue(Error("Disconnected"));
  const f = setup();
  fireEvent.click(screen.getByText("FWのデフォルトに戻す"));
  fireEvent.click(screen.getByText("初期化する"));
  await screen.findByText(/一部だけ戻っている可能性/);
  expect(
    screen.queryByText("FWのデフォルトに戻しました。")
  ).not.toBeInTheDocument();
  expect(f.onReload).toHaveBeenCalledTimes(1);
});

it("cannot reset while Studio is locked or another page is saving", () => {
  jest
    .mocked(useStudioLockState)
    .mockReturnValue({ locked: true } as ReturnType<typeof useStudioLockState>);
  const { unmount } = render(
    <ResetDefaults
      moduleSubsystemIdentifier="test"
      onBusy={jest.fn()}
      onReload={jest.fn()}
    />
  );
  expect(screen.getByText("FWのデフォルトに戻す")).toBeDisabled();
  unmount();
  setup(true);
  expect(screen.getByText("FWのデフォルトに戻す")).toBeDisabled();
});

it("ignores reset messages from other origins", async () => {
  setup();
  fireEvent(
    window,
    new MessageEvent("message", {
      origin: "https://example.com",
      data: { type: "lism:reset-defaults", requestId: "untrusted" },
    })
  );
  await waitFor(() =>
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  );
  expect(restoreFirmwareDefaults).not.toHaveBeenCalled();
});
