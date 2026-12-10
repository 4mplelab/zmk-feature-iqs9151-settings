import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  createConnectedMockZMKApp,
  ZMKAppProvider,
} from "@cormoran/zmk-studio-react-hook/testing";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";
import { GestureSettingsSection } from "../src/GestureSettingsSection";
import { actionValues as storedAction, readAction } from "../src/edgeModel";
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
} from "../src/proto/simplelab/iqs9151-settings/iqs9151_settings";

jest.mock("@zmkfirmware/zmk-studio-ts-client", () => ({
  create_rpc_connection: jest.fn(),
  call_rpc: jest.fn(),
  MetaError: class MetaError extends Error {},
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const zmkClient = require("@zmkfirmware/zmk-studio-ts-client");

// createMockSubsystems assigns indexes in list order.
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

function sideValues(source: number) {
  return [
    listItem("1f_tap", { boolValue: true }, source),
    listItem("1f_tap_ms", { int32Value: 250 }, source),
    listItem("1f_tap_move", { int32Value: 50 }, source),
    listItem("1f_tapdrag", { boolValue: true }, source),
    listItem("1f_tapdrag_ms", { int32Value: 160 }, source),
    listItem("2f_tap", { boolValue: true }, source),
    listItem("2f_tap_ms", { int32Value: 250 }, source),
    listItem("2f_tap_move", { int32Value: 50 }, source),
    listItem("1f_pointer", { boolValue: true }, source),
    listItem("1f_speed_narrow", { int32Value: 100 }, source),
    listItem("1f_lift_ms", { int32Value: 33 }, source),
    listItem("1f_inertia", { boolValue: true }, source),
    listItem("1f_inertia_decay", { int32Value: 950 }, source),
    listItem("2f_scroll", { boolValue: true }, source),
    listItem("2f_inertia", { boolValue: true }, source),
    listItem("2f_inertia_decay", { int32Value: 980 }, source),
    listItem("1f_circle", { boolValue: false }, source),
    listItem("1f_circle_deg", { int32Value: 300 }, source),
    listItem("1f_circle_round", { int32Value: 40 }, source),
    listItem("1f_circle_ms", { int32Value: 1000 }, source),
    listItem("2f_pinch", { int32Value: 1 }, source),
    listItem("2f_pinch_start", { int32Value: 100 }, source),
  ];
}

// Circle (c) and pinch (p) actions of both halves, stored on the central.
function actionValues() {
  const none = { behaviorId: 0, param1: 0, param2: 0 };
  return [0, 1].flatMap((s) =>
    (["c", "p"] as const).map((target) => {
      const [[key, value]] = storedAction(s, target, {
        type: 0,
        amount: 30,
        reverse: false,
        inertia: false,
        up: none,
        down: none,
        swipe: none,
      });
      return listItem(key, value, 0);
    })
  );
}

function setup(
  centralPosition: "left" | "right" = "right",
  { pointerSpeed = true }: { pointerSpeed?: boolean } = {}
) {
  const onCentralPositionChange = jest.fn();
  const requests: Request[] = [];
  const moduleRequests: ModuleRequest[] = [];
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
        const response = pointerSpeed
          ? ModuleResponse.create({
              pointerSpeed: {
                speeds: [
                  { source: 0, scaleX10: 10 },
                  { source: 1, scaleX10: 14 },
                ],
                minX10: 2,
                maxX10: 50,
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
          [...sideValues(0), ...sideValues(1), ...actionValues()].forEach((p) =>
            notify?.(p)
          );
        }, 0);
      }
      const payload = Response.encode(
        Response.create({ status: { affectedCount: 8, message: "" } })
      ).finish();
      return Promise.resolve({ custom: { call: { payload } } });
    }
  );

  render(
    <ZMKAppProvider value={zmkApp}>
      <GestureSettingsSection
        moduleSubsystemIdentifier={SUBSYSTEM_IDENTIFIER}
        centralPosition={centralPosition}
        onCentralPositionChange={onCentralPositionChange}
        os="mac"
        onOsChange={jest.fn()}
      />
    </ZMKAppProvider>
  );
  return { requests, moduleRequests, onCentralPositionChange };
}

async function waitForHalves() {
  await waitFor(
    () => expect(screen.getByText("ペリフェラル 1")).toBeInTheDocument(),
    { timeout: 3000 }
  );
}

describe("GestureSettingsSection", () => {
  beforeEach(() => jest.clearAllMocks());

  it("lists every half and saves only the changed value", async () => {
    const { requests } = setup();
    await waitForHalves();

    expect(screen.getByText("セントラル")).toBeInTheDocument();
    expect(requests[0].listSettings?.scope).toEqual({
      customSubsystemIndex: MODULE_INDEX,
      source: 0xffffffff,
    });
    expect(screen.queryByText("キーボードに保存")).not.toBeInTheDocument();

    const user = userEvent.setup();
    const tapTime = document.getElementById(
      "gesture-1-1f_tap_ms"
    ) as HTMLInputElement;
    await user.clear(tapTime);
    await user.type(tapTime, "300");

    expect(screen.getByText(/^未保存の変更が1件あります/)).toBeInTheDocument();
    expect(screen.getByText("● 未保存の変更 1件")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));

    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    const writes = requests.filter((r) => r.writeSetting);
    expect(writes).toHaveLength(1);
    expect(writes[0].writeSetting).toEqual({
      setting: {
        customSubsystemIndex: MODULE_INDEX,
        key: "1f_tap_ms",
        source: 1,
      },
      value: { int32Value: 300 },
      mode: SettingWriteMode.SETTING_WRITE_MODE_PERSIST,
    });
  });

  it("tries an edit on the keyboard right away and puts it back on revert", async () => {
    const { requests } = setup();
    await waitForHalves();

    const user = userEvent.setup();
    await user.click(document.getElementById("gesture-0-2f_scroll")!);

    const memoryWrites = () =>
      requests
        .filter(
          (r) =>
            r.writeSetting?.mode === SettingWriteMode.SETTING_WRITE_MODE_MEMORY
        )
        .map((r) => [
          r.writeSetting!.setting!.source,
          r.writeSetting!.setting!.key,
          r.writeSetting!.value,
        ]);
    await waitFor(() =>
      expect(memoryWrites()).toEqual([[0, "2f_scroll", { boolValue: false }]])
    );

    await user.click(screen.getByRole("button", { name: "元に戻す" }));
    await waitFor(() =>
      expect(memoryWrites()).toEqual([
        [0, "2f_scroll", { boolValue: false }],
        [0, "2f_scroll", { boolValue: true }],
      ])
    );
    expect(
      requests.filter(
        (r) =>
          r.writeSetting?.mode === SettingWriteMode.SETTING_WRITE_MODE_PERSIST
      )
    ).toHaveLength(0);
  });

  it("reverts unsaved edits", async () => {
    const { requests } = setup();
    await waitForHalves();

    const user = userEvent.setup();
    await user.click(document.getElementById("gesture-0-2f_tap")!);
    await user.click(screen.getByRole("button", { name: "元に戻す" }));

    expect(document.getElementById("gesture-0-2f_tap")).toBeChecked();
    expect(requests.filter((r) => r.writeSetting)).toHaveLength(0);
  });

  it("disables tap timing when the tap is turned off", async () => {
    setup();
    await waitForHalves();

    const user = userEvent.setup();
    await user.click(document.getElementById("gesture-0-1f_tap")!);

    expect(document.getElementById("gesture-0-1f_tap_ms")).toBeDisabled();
    expect(document.getElementById("gesture-0-1f_tapdrag_ms")).toBeDisabled();
    expect(document.getElementById("gesture-1-1f_tap_ms")).not.toBeDisabled();
    expect(
      screen.getAllByText("先に「タップでクリック」をオンにしてください")
    ).not.toHaveLength(0);
  });

  it("sets the cursor and scroll inertia, and turns scrolling off", async () => {
    const { requests } = setup();
    await waitForHalves();

    const lift = document.getElementById(
      "gesture-1-1f_lift_ms"
    ) as HTMLInputElement;
    expect(lift).toHaveAttribute("min", "0");
    expect(lift).toHaveAttribute("max", "60");
    fireEvent.change(lift, { target: { value: "44" } });

    const decay = document.getElementById(
      "gesture-1-1f_inertia_decay"
    ) as HTMLInputElement;
    expect(decay).toHaveValue("950");
    expect(decay).toHaveAttribute("aria-valuetext", "約0.4秒");
    fireEvent.change(decay, { target: { value: "920" } });

    const user = userEvent.setup();
    await user.click(document.getElementById("gesture-1-2f_scroll")!);
    expect(document.getElementById("gesture-1-2f_inertia")).toBeDisabled();
    expect(
      document.getElementById("gesture-1-2f_inertia_decay")
    ).toBeDisabled();
    expect(
      screen.getAllByText("先に「2本指でスクロール」をオンにしてください")
    ).not.toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    const writes = requests
      .filter((r) => r.writeSetting)
      .map((r) => [r.writeSetting!.setting!.key, r.writeSetting!.value]);
    expect(writes).toEqual(
      expect.arrayContaining([
        ["1f_inertia_decay", { int32Value: 920 }],
        ["1f_lift_ms", { int32Value: 44 }],
        ["2f_scroll", { boolValue: false }],
      ])
    );
  });

  it("turns circles on and a wheel pinch into the pinch action", async () => {
    const { requests } = setup();
    await waitForHalves();

    const deg = document.getElementById("gesture-1-1f_circle_deg");
    expect(deg).toBeDisabled();
    const user = userEvent.setup();
    await user.click(document.getElementById("gesture-1-1f_circle")!);
    expect(deg).toBeEnabled();
    fireEvent.change(deg!, { target: { value: "360" } });
    const round = document.getElementById("gesture-1-1f_circle_round")!;
    expect(round).toHaveValue(40);
    fireEvent.change(round, { target: { value: "55" } });
    const ms = document.getElementById("gesture-1-1f_circle_ms")!;
    expect(ms).toHaveValue(1000);
    fireEvent.change(ms, { target: { value: "700" } });

    // The firmware's wheel pinch shows as on; switching off and on again
    // makes it the pinch action.
    const pinch = document.getElementById("gesture-1-2f_pinch")!;
    expect(pinch).toBeChecked();
    await user.click(pinch);
    expect(document.getElementById("gesture-1-2f_pinch_start")).toBeDisabled();
    await user.click(pinch);

    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    const writes = requests
      .filter((r) => r.writeSetting)
      .map((r) => [r.writeSetting!.setting!.key, r.writeSetting!.value]);
    expect(writes).toEqual(
      expect.arrayContaining([
        ["1f_circle", { boolValue: true }],
        ["1f_circle_deg", { int32Value: 360 }],
        ["1f_circle_round", { int32Value: 55 }],
        ["1f_circle_ms", { int32Value: 700 }],
        ["2f_pinch", { int32Value: 2 }],
      ])
    );
  });

  it("assigns an action to circles of one half on the gesture screen", async () => {
    const { requests } = setup();
    await waitForHalves();

    const user = userEvent.setup();
    const half = screen.getByRole("region", { name: "ペリフェラル 1" });
    expect(
      within(half).queryByRole("button", { name: "縦スクロール" })
    ).not.toBeInTheDocument();
    await user.click(document.getElementById("gesture-1-1f_circle")!);
    await user.click(
      within(half).getByRole("button", { name: "縦スクロール" })
    );
    // Turning per step is in degrees for circles.
    const step = within(half).getByLabelText("1段あたりの回転");
    expect(step).toHaveValue(30);
    fireEvent.change(step, { target: { value: "45" } });

    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    const byKey = new Map(
      requests
        .filter((r) => r.writeSetting)
        .map((r) => [
          `${r.writeSetting!.setting!.source}:${r.writeSetting!.setting!.key}`,
          r.writeSetting!.value,
        ])
    );
    expect(byKey.get("1:1f_circle")).toEqual({ boolValue: true });
    const circle = readAction(
      new Map([["act_1c", byKey.get("0:act_1c")!]]),
      1,
      "c"
    )!;
    expect(circle.type).toBe(1);
    expect(circle.amount).toBe(45);
    // The central's circle and the pinches are left alone.
    expect(byKey.has("0:act_0c")).toBe(false);
    expect(byKey.has("0:act_1p")).toBe(false);
  });

  it("applies an edit to every half while values are linked", async () => {
    const { requests } = setup();
    await waitForHalves();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("switch", { name: "両方に同じ値を使う" })
    );
    await user.click(document.getElementById("gesture-0-2f_tap")!);

    expect(document.getElementById("gesture-1-2f_tap")).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    expect(
      requests
        .filter((r) => r.writeSetting)
        .map((r) => r.writeSetting?.setting?.source)
    ).toEqual([0, 1]);
  });

  it("keeps the central first in the DOM and exposes the chosen side", async () => {
    const { onCentralPositionChange } = setup("right");
    await waitForHalves();

    const halves = document.querySelector(".halves")!;
    expect(halves).toHaveAttribute("data-central", "right");
    expect(halves.querySelectorAll("h2")[0]).toHaveTextContent("セントラル");

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "左" }));
    expect(onCentralPositionChange).toHaveBeenCalledWith("left");
  });

  it("shows and saves the cursor speed of each half", async () => {
    const { moduleRequests } = setup();
    await waitForHalves();

    const central = document.getElementById(
      "gesture-0-pointer_speed"
    ) as HTMLInputElement;
    const peripheral = document.getElementById(
      "gesture-1-pointer_speed"
    ) as HTMLInputElement;
    expect(central.value).toBe("10");
    expect(peripheral.value).toBe("14");
    // Right under the pointer switch, in the cursor's block, apart from taps.
    const pointer = document.getElementById("gesture-1-1f_pointer")!;
    const block = pointer.closest(".setting-block")!;
    expect(block).toContainElement(peripheral);
    expect(
      pointer.compareDocumentPosition(peripheral) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(block.querySelector(".setting-row:nth-child(2) input")).toBe(
      peripheral
    );
    expect(block).not.toContainElement(
      document.getElementById("gesture-1-1f_tap")
    );
    expect(screen.getByText("1.4×")).toBeInTheDocument();

    fireEvent.change(peripheral, { target: { value: "20" } });
    expect(screen.getByText("2.0×")).toBeInTheDocument();
    expect(screen.getByText(/^未保存の変更が1件あります/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    expect(
      moduleRequests
        .filter((r) => r.setPointerSpeed)
        .map((r) => r.setPointerSpeed)
    ).toEqual([{ source: 1, scaleX10: 20 }]);
  });

  it("leaves out the cursor speed when the firmware has none", async () => {
    setup("right", { pointerSpeed: false });
    await waitForHalves();

    expect(document.getElementById("gesture-0-pointer_speed")).toBeNull();
  });

  it("explains the missing firmware support", () => {
    render(
      <ZMKAppProvider
        value={createConnectedMockZMKApp({
          subsystems: [SUBSYSTEM_IDENTIFIER],
        })}
      >
        <GestureSettingsSection
          moduleSubsystemIdentifier={SUBSYSTEM_IDENTIFIER}
          centralPosition="right"
          onCentralPositionChange={() => {}}
        />
      </ZMKAppProvider>
    );
    expect(screen.getByText(/zmk-feature-custom-settings/)).toBeInTheDocument();
  });
});
