import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  createConnectedMockZMKApp,
  ZMKAppProvider,
} from "@cormoran/zmk-studio-react-hook/testing";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";
import { TouchSection } from "../src/TouchSection";
import { SUBSYSTEM_IDENTIFIER } from "../src/App";
import { CUSTOM_SETTINGS_IDENTIFIER } from "../src/gestureSettings";
import {
  Notification,
  Request,
  Response,
  SettingNotificationKind,
  SettingWriteMode,
  type Setting,
} from "../src/proto/cormoran/zmk/custom_settings/custom_settings";
import {
  Request as ModuleRequest,
  Response as ModuleResponse,
  type TouchSignalResponse,
} from "../src/proto/simplelab/iqs9151-settings/iqs9151_settings";
import { ATI_STATE } from "../src/touchSettings";

jest.mock("@zmkfirmware/zmk-studio-ts-client", () => ({
  create_rpc_connection: jest.fn(),
  call_rpc: jest.fn(),
  MetaError: class MetaError extends Error {},
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const zmkClient = require("@zmkfirmware/zmk-studio-ts-client");

const SUBSYSTEMS = [CUSTOM_SETTINGS_IDENTIFIER, SUBSYSTEM_IDENTIFIER];
const CUSTOM_SETTINGS_INDEX = 0;
const MODULE_INDEX = 1;

function listItem(key: string, value: Setting["value"], source: number) {
  return Notification.encode(
    Notification.create({
      setting: {
        kind: SettingNotificationKind.SETTING_NOTIFICATION_KIND_LIST_ITEM,
        setting: {
          customSubsystemIndex: MODULE_INDEX,
          key,
          hasUnsavedValue: false,
          value,
          source,
        },
      },
    })
  ).finish();
}

// The keyboard's side of each half: what it runs and reports.
interface Half {
  touch: number;
  ati: number;
  signal: Partial<TouchSignalResponse>;
  // How a new ATI target ends: "ok" or "error".
  atiOutcome: "ok" | "error";
}

function setup({ signalRpc = true } = {}) {
  const requests: Request[] = [];
  const moduleRequests: ModuleRequest[] = [];
  const halves = new Map<number, Half>([
    [0, { touch: 30, ati: 400, signal: {}, atiOutcome: "ok" }],
    [1, { touch: 30, ati: 400, signal: {}, atiOutcome: "ok" }],
  ]);
  let notify: ((payload: Uint8Array) => void) | undefined;
  const zmkApp = createConnectedMockZMKApp({ subsystems: SUBSYSTEMS });
  zmkApp.onNotification = jest.fn((subscription) => {
    if (
      subscription.type === "custom" &&
      subscription.subsystemIndex === CUSTOM_SETTINGS_INDEX
    ) {
      notify = (payload) =>
        subscription.callback({
          subsystemIndex: CUSTOM_SETTINGS_INDEX,
          payload,
        });
    }
    return () => {};
  });

  zmkClient.call_rpc.mockImplementation(
    (
      _connection: unknown,
      req: {
        core?: { getLockState?: boolean };
        custom?: { call?: { subsystemIndex: number; payload: Uint8Array } };
      }
    ) => {
      if (req.core?.getLockState) {
        return Promise.resolve({
          core: { getLockState: LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED },
        });
      }
      if (req.custom?.call?.subsystemIndex === MODULE_INDEX) {
        const request = ModuleRequest.decode(req.custom.call.payload);
        moduleRequests.push(request);
        const source = request.getTouchSignal?.source ?? 0;
        const half = halves.get(source)!;
        const response = signalRpc
          ? ModuleResponse.create({
              touchSignal: {
                source,
                known: true,
                ageMs: 50,
                appliedTouch: half.touch,
                appliedAti: half.ati,
                ...half.signal,
              },
            })
          : ModuleResponse.create({ error: { message: "Unsupported" } });
        const payload = ModuleResponse.encode(response).finish();
        return Promise.resolve({ custom: { call: { payload } } });
      }
      const request = Request.decode(req.custom!.call!.payload);
      requests.push(request);
      if (request.listSettings) {
        setTimeout(() => {
          for (const [source, half] of halves) {
            notify?.(listItem("tp_touch", { int32Value: half.touch }, source));
            notify?.(listItem("tp_ati", { int32Value: half.ati }, source));
          }
        }, 0);
      }
      const write = request.writeSetting;
      if (write?.setting) {
        const half = halves.get(write.setting.source)!;
        if (write.setting.key === "tp_touch") {
          half.touch = write.value!.int32Value!;
        } else if (write.setting.key === "tp_ati") {
          half.ati = write.value!.int32Value!;
          half.signal = {
            ...half.signal,
            atiState: half.atiOutcome === "ok" ? ATI_STATE.ok : ATI_STATE.error,
            compensationMax: half.atiOutcome === "ok" ? 914 : 1023,
          };
        }
      }
      const payload = Response.encode(
        Response.create({ status: { affectedCount: 1, message: "" } })
      ).finish();
      return Promise.resolve({ custom: { call: { payload } } });
    }
  );

  render(
    <ZMKAppProvider value={zmkApp}>
      <TouchSection
        moduleSubsystemIdentifier={SUBSYSTEM_IDENTIFIER}
        centralPosition="right"
        onCentralPositionChange={jest.fn()}
        active
      />
    </ZMKAppProvider>
  );
  return { requests, moduleRequests, halves };
}

async function waitForHalves() {
  await waitFor(
    () => expect(screen.getByText("ペリフェラル 1")).toBeInTheDocument(),
    { timeout: 3000 }
  );
}

const writes = (requests: Request[], mode: SettingWriteMode) =>
  requests
    .filter((r) => r.writeSetting?.mode === mode)
    .map((r) => [
      r.writeSetting!.setting!.source,
      r.writeSetting!.setting!.key,
      r.writeSetting!.value!.int32Value,
    ]);

describe("TouchSection", () => {
  beforeEach(() => jest.clearAllMocks());

  it("tries a responsiveness change right away and saves it", async () => {
    const { requests } = setup();
    await waitForHalves();

    const slider = document.getElementById("touch-1-touch") as HTMLInputElement;
    // The slider runs opposite to the threshold: further right is lower.
    fireEvent.change(slider, { target: { value: "76" } });
    expect(screen.getAllByText("反応する線 +16%").length).toBeGreaterThan(0);

    await waitFor(() =>
      expect(
        writes(requests, SettingWriteMode.SETTING_WRITE_MODE_MEMORY)
      ).toEqual([[1, "tp_touch", 20]])
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    expect(
      writes(requests, SettingWriteMode.SETTING_WRITE_MODE_PERSIST)
    ).toEqual([[1, "tp_touch", 20]]);
  });

  it("shows the finger signal against the touch line", async () => {
    const { halves } = setup();
    await waitForHalves();

    halves.get(0)!.signal = {
      touching: true,
      peakPermille: 520,
      centerMaxPermille: 610,
      edgeMinPermille: 480,
    };
    await waitFor(() =>
      expect(screen.getByText("指の信号 +52%")).toBeInTheDocument()
    );
    expect(screen.getByText("+61%")).toBeInTheDocument();
    expect(screen.getByText("+48%")).toBeInTheDocument();
    // 48% at the edge clears twice the 23.4% line.
    expect(screen.getByText("余裕あり")).toBeInTheDocument();
  });

  it("asks to clear the record with the next poll", async () => {
    const { moduleRequests } = setup();
    await waitForHalves();

    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "記録をリセット" })[0]
    );
    await waitFor(() =>
      expect(moduleRequests.some((r) => r.getTouchSignal?.reset === true)).toBe(
        true
      )
    );
  });

  it("tries a stronger signal only when asked and keeps it on success", async () => {
    const { requests } = setup();
    await waitForHalves();

    const slider = document.getElementById("touch-0-ati") as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "600" } });
    // Moving the slider alone does not run the ATI.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(
      writes(requests, SettingWriteMode.SETTING_WRITE_MODE_MEMORY)
    ).toEqual([]);

    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "この強さで試す" })[0]
    );
    await waitFor(() =>
      expect(screen.getByText("信号を強くしました（600）")).toBeInTheDocument()
    );
    expect(
      writes(requests, SettingWriteMode.SETTING_WRITE_MODE_MEMORY)
    ).toEqual([[0, "tp_ati", 600]]);
    expect(screen.getByText("914 / 1023")).toBeInTheDocument();
    expect(screen.getByText(/^未保存の変更が1件あります/)).toBeInTheDocument();
  });

  it("goes back to the previous strength when the sensor cannot reach it", async () => {
    const { requests, halves } = setup();
    await waitForHalves();
    halves.get(0)!.atiOutcome = "error";

    const slider = document.getElementById("touch-0-ati") as HTMLInputElement;
    fireEvent.change(slider, { target: { value: "900" } });
    const user = userEvent.setup();
    await user.click(
      screen.getAllByRole("button", { name: "この強さで試す" })[0]
    );

    await waitFor(() =>
      expect(
        screen.getByText("これ以上は強くできませんでした")
      ).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(
        writes(requests, SettingWriteMode.SETTING_WRITE_MODE_MEMORY)
      ).toEqual([
        [0, "tp_ati", 900],
        [0, "tp_ati", 400],
      ])
    );
    expect(slider.value).toBe("400");
    expect(screen.queryByText(/^未保存の変更/)).not.toBeInTheDocument();
  });

  it("says so when the firmware does not send the signal", async () => {
    setup({ signalRpc: false });
    await waitForHalves();
    await waitFor(() =>
      expect(
        screen.getByText(/このファームウェアは指の信号を送りません/)
      ).toBeInTheDocument()
    );
  });
});
