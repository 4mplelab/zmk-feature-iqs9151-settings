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
import { EdgesSection } from "../src/EdgesSection";
import type { HostOs } from "../src/preferences";
import { SUBSYSTEM_IDENTIFIER } from "../src/App";
import { CUSTOM_SETTINGS_IDENTIFIER } from "../src/gestureSettings";
import {
  Notification,
  Request,
  Response,
  SettingNotificationKind,
  SettingWriteMode,
  type Setting,
  type SettingValue,
} from "../src/proto/cormoran/zmk/custom_settings/custom_settings";
import { actionValues, readAction } from "../src/edgeModel";
import {
  Request as MacroRequest,
  Response as MacroResponse,
} from "../src/proto/cormoran/runtime_macro/runtime_macro";
import { Response as ComboResponse } from "../src/proto/cormoran/runtime_combo/runtime_combo";
import {
  RUNTIME_COMBO_IDENTIFIER,
  RUNTIME_MACRO_IDENTIFIER,
} from "../src/runtimeLibrary";

jest.mock("@zmkfirmware/zmk-studio-ts-client", () => ({
  create_rpc_connection: jest.fn(),
  call_rpc: jest.fn(),
  MetaError: class MetaError extends Error {},
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const zmkClient = require("@zmkfirmware/zmk-studio-ts-client");

const BASE_SUBSYSTEMS = [CUSTOM_SETTINGS_IDENTIFIER, SUBSYSTEM_IDENTIFIER];
const RUNTIME_SUBSYSTEMS = [RUNTIME_MACRO_IDENTIFIER, RUNTIME_COMBO_IDENTIFIER];
const MACRO_INDEX = 2;
const COMBO_INDEX = 3;
const RUNTIME_MACRO_ID = 9;
const MODULE_INDEX = 1;
const KEY_PRESS_ID = 7;

function item(key: string, value: Setting["value"], source: number) {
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

function halfItems(source: number) {
  const items = [
    item("pad_rx", { int32Value: 4 }, source),
    item("pad_tx", { int32Value: 10 }, source),
    item("edge_start_lr", { int32Value: 80 }, source),
    item("edge_start_tb", { int32Value: 160 }, source),
    item("edge_swipe_dist", { int32Value: 300 }, source),
  ];
  for (const e of ["l", "r", "t", "b"]) {
    items.push(
      item(`edge_${e}_on`, { boolValue: e === "r" && source === 0 }, source),
      item(`edge_${e}_swipe`, { boolValue: false }, source),
      item(`edge_${e}_width`, { int32Value: 12 }, source),
      item(`edge_${e}_from`, { int32Value: 0 }, source),
      item(`edge_${e}_to`, { int32Value: 100 }, source)
    );
  }
  return items;
}

// The action written for an edge of a source, from "source:key" writes.
function writtenAction(
  byKey: Map<string, SettingValue | undefined>,
  source: number,
  edge: "l" | "r" | "t" | "b"
) {
  const key = `act_${source}${edge}`;
  const value = byKey.get(`0:${key}`);
  return value ? readAction(new Map([[key, value]]), source, edge) : undefined;
}

function actionItems() {
  const items = [];
  const none = { behaviorId: 0, param1: 0, param2: 0 };
  for (const s of [0, 1]) {
    for (const e of ["l", "r", "t", "b"] as const) {
      const scroll = s === 0 && e === "r";
      const [[key, value]] = actionValues(s, e, {
        type: scroll ? 1 : 0,
        amount: 100,
        reverse: false,
        inertia: false,
        up: none,
        down: none,
        swipe: none,
      });
      items.push(item(key, value, 0));
    }
  }
  items.push(item("act_inertia_decay", { int32Value: 980 }, 0));
  return items;
}

function macroResponse(request: MacroRequest, unlocked: boolean) {
  if (request.listMacros) {
    return {
      listMacros: {
        macros: [
          { slot: 0, name: "Copy", encodedSize: 4, hasUnsavedChanges: false },
        ],
        maxMacroBytes: 64,
        maxNameLength: 24,
      },
    };
  }
  if (request.getMacroGlobalSettings) {
    return {
      getMacroGlobalSettings: {
        settings: {
          tapMs: 30,
          maxEntries: 8,
          keyPressBehaviorId: KEY_PRESS_ID,
          poolBytesTotal: 1024,
          poolBytesUsed: 8,
        },
      },
    };
  }
  if (request.getMacro && unlocked) {
    return {
      getMacro: {
        macro: {
          slot: 0,
          name: "Copy",
          encodedSize: 4,
          steps: [
            {
              tap: { behaviorId: KEY_PRESS_ID, param1: 0x01070006, param2: 0 },
            },
          ],
        },
      },
    };
  }
  return { error: { message: "unlock required" } };
}

const comboList = ComboResponse.encode(
  ComboResponse.create({
    listCombos: {
      combos: [
        {
          index: 4,
          name: "Paste",
          keyPositions: [1, 2],
          behavior: { behaviorId: KEY_PRESS_ID, param1: 0x01070019, param2: 0 },
          enabled: true,
        },
      ],
    },
  })
).finish();

function setup({
  unlocked = true,
  runtime = true,
  os = "mac",
}: { unlocked?: boolean; runtime?: boolean; os?: HostOs } = {}) {
  const SUBSYSTEMS = runtime
    ? [...BASE_SUBSYSTEMS, ...RUNTIME_SUBSYSTEMS]
    : BASE_SUBSYSTEMS;
  const requests: Request[] = [];
  let notify: ((payload: Uint8Array) => void) | undefined;
  const zmkApp = createConnectedMockZMKApp({ subsystems: SUBSYSTEMS });
  zmkApp.onNotification = jest.fn((subscription) => {
    if (subscription.type === "custom" && subscription.subsystemIndex === 0) {
      notify = (payload) =>
        subscription.callback({ subsystemIndex: 0, payload });
    }
    return () => {};
  });

  zmkClient.call_rpc.mockImplementation(
    (
      _connection: unknown,
      req: {
        core?: { getLockState?: boolean };
        behaviors?: {
          listAllBehaviors?: boolean;
          getBehaviorDetails?: { behaviorId: number };
        };
        custom?: { call?: { subsystemIndex: number; payload: Uint8Array } };
      }
    ) => {
      if (req.core?.getLockState) {
        return Promise.resolve({
          core: { getLockState: LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED },
        });
      }
      if (req.behaviors?.listAllBehaviors) {
        return unlocked
          ? Promise.resolve({
              behaviors: {
                listAllBehaviors: {
                  behaviors: [3, KEY_PRESS_ID, RUNTIME_MACRO_ID],
                },
              },
            })
          : Promise.reject(new zmkClient.MetaError("locked"));
      }
      if (req.behaviors?.getBehaviorDetails) {
        const id = req.behaviors.getBehaviorDetails.behaviorId;
        return Promise.resolve({
          behaviors: {
            getBehaviorDetails: {
              id,
              displayName:
                id === KEY_PRESS_ID
                  ? "Key Press"
                  : id === RUNTIME_MACRO_ID
                    ? "Runtime Macro"
                    : "Mouse Key Press",
              metadata: [],
            },
          },
        });
      }
      if (req.custom?.call?.subsystemIndex === MACRO_INDEX) {
        const response = macroResponse(
          MacroRequest.decode(req.custom.call.payload),
          unlocked
        );
        const payload = MacroResponse.encode(
          MacroResponse.create(response)
        ).finish();
        return Promise.resolve({ custom: { call: { payload } } });
      }
      if (req.custom?.call?.subsystemIndex === COMBO_INDEX) {
        return Promise.resolve({ custom: { call: { payload: comboList } } });
      }
      const request = Request.decode(req.custom!.call!.payload);
      requests.push(request);
      if (request.listSettings) {
        setTimeout(() => {
          [...halfItems(0), ...halfItems(1), ...actionItems()].forEach((p) =>
            notify?.(p)
          );
        }, 0);
      }
      const payload = Response.encode(
        Response.create({ status: { affectedCount: 1, message: "" } })
      ).finish();
      return Promise.resolve({ custom: { call: { payload } } });
    }
  );

  render(
    <ZMKAppProvider value={zmkApp}>
      <EdgesSection
        moduleSubsystemIdentifier={SUBSYSTEM_IDENTIFIER}
        centralPosition="right"
        onCentralPositionChange={() => {}}
        os={os}
        onOsChange={() => {}}
      />
    </ZMKAppProvider>
  );
  return { requests };
}

async function waitForPads() {
  await waitFor(
    () => expect(screen.getByText("ペリフェラル 1")).toBeInTheDocument(),
    { timeout: 3000 }
  );
}

/** Picks an option from one of the app's selects (Radix UI): open it, click the option. */
async function choose(
  user: ReturnType<typeof userEvent.setup>,
  label: string,
  option: string
) {
  await user.click(screen.getByLabelText(label));
  await user.click(screen.getByRole("option", { name: option }));
}

describe("EdgesSection", () => {
  beforeEach(() => jest.clearAllMocks());

  it("draws both pads with each edge's action", async () => {
    setup();
    await waitForPads();

    expect(screen.getAllByText("4 Rx × 10 Tx")).toHaveLength(2);
    expect(
      screen.getByRole("button", { name: "セントラル 右辺: 縦スクロール" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ペリフェラル 1 左辺: 未設定" })
    ).toBeInTheDocument();
    expect(
      screen.getByText("パッドの辺を選んでください。")
    ).toBeInTheDocument();
  });

  it("assigns volume to an edge and switches the edge on", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 左辺: 未設定" })
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "音量" })).toBeEnabled()
    );
    await user.click(screen.getByRole("button", { name: "音量" }));
    expect(
      screen.getByRole("button", { name: "ペリフェラル 1 左辺: 音量" })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );

    const writes = requests
      .filter((r) => r.writeSetting)
      .map((r) => r.writeSetting!);
    const byKey = new Map(
      writes.map((w) => [`${w.setting!.source}:${w.setting!.key}`, w.value])
    );
    const left = writtenAction(byKey, 1, "l")!;
    expect(left.type).toBe(3);
    expect(left.up).toEqual({
      behaviorId: KEY_PRESS_ID,
      param1: 0x0c00e9,
      param2: 0,
    });
    expect(left.down).toEqual({
      behaviorId: KEY_PRESS_ID,
      param1: 0x0c00ea,
      param2: 0,
    });
    expect(byKey.get("1:edge_l_on")).toEqual({ boolValue: true });
  });

  it("turns on a swipe for an edge and assigns Back to it", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 上辺: 未設定" })
    );
    expect(
      screen.queryByRole("button", { name: "戻る" })
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("switch", { name: "スワイプを使う" }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "戻る" })).toBeEnabled()
    );
    await user.click(screen.getByRole("button", { name: "戻る" }));
    expect(
      screen.getByRole("button", {
        name: "ペリフェラル 1 上辺: スワイプ: 戻る",
      })
    ).toBeInTheDocument();
    // The swipe has its own label and a dashed arrow on the pad.
    expect(screen.getByText("スワイプ: 戻る")).toHaveClass("edge-label swipe");
    expect(document.querySelectorAll(".swipe-arrows g")).toHaveLength(1);
    expect(screen.getByLabelText("スワイプとみなす距離")).toHaveValue(300);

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
    expect(byKey.get("1:edge_t_swipe")).toEqual({ boolValue: true });
    expect(writtenAction(byKey, 1, "t")!.swipe).toEqual({
      behaviorId: KEY_PRESS_ID,
      param1: 0x0c0224,
      param2: 0,
    });
    // A swipe alone leaves slides off.
    expect(byKey.has("1:edge_t_on")).toBe(false);
  });

  it("lists swipe presets by kind and swipes a chosen shortcut", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 上辺: 未設定" })
    );
    await user.click(screen.getByRole("switch", { name: "スワイプを使う" }));
    const swipe = within(
      screen
        .getByRole("heading", { name: "内側へスワイプ" })
        .closest(".group") as HTMLElement
    );
    const media = swipe.getByRole("group", { name: "メディア" });
    await waitFor(() =>
      expect(
        within(media).getByRole("button", { name: "ミュート" })
      ).toBeEnabled()
    );

    await user.click(swipe.getByRole("button", { name: "キーを指定" }));
    expect(swipe.getByRole("button", { name: "キーを指定" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    // Modifiers picked before the key are kept for it.
    const mods = screen.getByRole("group", {
      name: "スワイプで押すキーの修飾キー",
    });
    await user.click(within(mods).getByRole("button", { name: "Ctrl" }));
    await user.click(within(mods).getByRole("button", { name: "Shift" }));
    await choose(user, "スワイプで押すキー", "T");
    expect(screen.getByText("スワイプ: Ctrl+Shift+T")).toBeInTheDocument();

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
    expect(writtenAction(byKey, 1, "t")!.swipe).toEqual({
      behaviorId: KEY_PRESS_ID,
      param1: 0x03070017,
      param2: 0,
    });
  });

  it("slides a shortcut each way, starting from a preset's keys", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 下辺: 未設定" })
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Page Up / Down" })
      ).toBeEnabled()
    );
    await user.click(screen.getByRole("button", { name: "Page Up / Down" }));
    await user.click(screen.getByRole("button", { name: "キーを指定" }));
    expect(screen.getByLabelText("上/右へなぞる")).toHaveTextContent("Page Up");
    const down = screen.getByRole("group", {
      name: "下/左へなぞるの修飾キー",
    });
    await user.click(within(down).getByRole("button", { name: "Option" }));
    await choose(user, "下/左へなぞる", "End");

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
    const bottom = writtenAction(byKey, 1, "b")!;
    // Page Up / Down steps, and keeps stepping with the keys chosen.
    expect(bottom.type).toBe(3);
    expect(bottom.up).toEqual({
      behaviorId: KEY_PRESS_ID,
      param1: 0x07004b,
      param2: 0,
    });
    expect(bottom.down).toEqual({
      behaviorId: KEY_PRESS_ID,
      param1: 0x0407004d,
      param2: 0,
    });
  });

  it("shows the selected edge's area beside the pads, not in the editor", async () => {
    setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 上辺: 未設定" })
    );
    const area = screen.getByRole("complementary", {
      name: "範囲 · ペリフェラル 1 上辺",
    });
    expect(screen.getByRole("region", { name: "辺の操作" })).toContainElement(
      area
    );
    expect(within(area).getByLabelText("辺からの幅")).toBeInTheDocument();
    expect(within(area).getByLabelText("操作を始める距離")).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "ペリフェラル 1 · 上辺" })
    ).not.toContainElement(area);
  });

  it("turns on inertia for a new scroll edge and shows it for scrolls only", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 左辺: 未設定" })
    );
    expect(screen.queryByLabelText("慣性スクロール")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "横スクロール" }));
    expect(screen.getByLabelText("慣性スクロール")).toBeChecked();
    const length = screen.getByLabelText("慣性の長さ（全部の辺で共通）");
    expect(length).toHaveValue("980");
    fireEvent.change(length, { target: { value: "990" } });

    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    const write = requests
      .filter((r) => r.writeSetting)
      .find((r) => r.writeSetting!.setting!.key === "act_1l");
    expect(
      readAction(new Map([["act_1l", write!.writeSetting!.value!]]), 1, "l")!
        .inertia
    ).toBe(true);
    const decay = requests
      .filter((r) => r.writeSetting)
      .find((r) => r.writeSetting!.setting!.key === "act_inertia_decay");
    expect(decay?.writeSetting!.value).toEqual({ int32Value: 990 });
  });

  it("assigns the selected OS's shortcut and names the overview after it", async () => {
    const { requests } = setup({ os: "windows" });
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 左辺: 未設定" })
    );
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "デスクトップ移動" })
      ).toBeEnabled()
    );
    expect(screen.getByRole("button", { name: "タスクビュー" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "デスクトップ移動" }));

    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    const write = requests
      .filter((r) => r.writeSetting)
      .find((r) => r.writeSetting!.setting!.key === "act_1l");
    // Win+Ctrl+Right
    expect(
      readAction(new Map([["act_1l", write!.writeSetting!.value!]]), 1, "l")!.up
    ).toEqual({
      behaviorId: KEY_PRESS_ID,
      param1: 0x09070000 + 0x4f,
      param2: 0,
    });
  });

  it("keeps key presets disabled until Studio is unlocked", async () => {
    setup({ unlocked: false, runtime: false });
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "セントラル 上辺: 未設定" })
    );
    expect(screen.getByRole("button", { name: "音量" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "縦スクロール" })).toBeEnabled();
    expect(screen.getByText(/ロックを解除してください/)).toBeInTheDocument();
  });

  it("runs a macro one way and a combo the other, showing what they do", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 下辺: 未設定" })
    );
    await user.click(screen.getByRole("button", { name: "マクロ・コンボ" }));
    await choose(user, "上/右へなぞる", "Copy");
    await choose(user, "下/左へなぞる", "Paste");

    expect(screen.getByText("Ctrl+C")).toBeInTheDocument();
    expect(screen.getByText("キー位置 1 + 2 → Ctrl+V")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "ペリフェラル 1 下辺: マクロ: Copy / コンボ: Paste",
      })
    ).toBeInTheDocument();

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
    const bottom = writtenAction(byKey, 1, "b")!;
    expect(bottom.type).toBe(4);
    expect(bottom.up).toEqual({
      behaviorId: RUNTIME_MACRO_ID,
      param1: 0,
      param2: 0,
    });
    expect(bottom.down).toEqual({ behaviorId: 0xffff, param1: 4, param2: 0 });
  });

  it("uses runtime-macro's Key Press id while locked, but not macros", async () => {
    setup({ unlocked: false });
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "セントラル 上辺: 未設定" })
    );
    expect(screen.getByRole("button", { name: "音量" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "マクロ・コンボ" }));
    await user.click(screen.getByLabelText("上/右へなぞる"));
    expect(screen.getByRole("option", { name: "Copy" })).toHaveAttribute(
      "aria-disabled",
      "true"
    );
    expect(screen.getByRole("option", { name: "Paste" })).not.toHaveAttribute(
      "aria-disabled"
    );
    await user.keyboard("{Escape}");
    expect(
      screen.getByText(/マクロを選ぶ・中身を見るには/)
    ).toBeInTheDocument();
  });

  it("keeps the start distance per axis: left/right in Y, top/bottom in X", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 上辺: 未設定" })
    );
    const top = document.getElementById("edge-1-t-start") as HTMLInputElement;
    expect(top).toHaveValue(160);
    fireEvent.change(top, { target: { value: "200" } });

    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 左辺: 未設定" })
    );
    expect(document.getElementById("edge-1-l-start")).toHaveValue(80);

    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    const writes = requests
      .filter((r) => r.writeSetting)
      .map((r) => [r.writeSetting!.setting!.key, r.writeSetting!.value]);
    expect(writes).toContainEqual(["edge_start_tb", { int32Value: 200 }]);
    expect(writes.map(([key]) => key)).not.toContain("edge_start_lr");
  });

  it("tries a zone edit on the keyboard before saving", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 上辺: 未設定" })
    );
    fireEvent.change(document.getElementById("edge-1-t-start")!, {
      target: { value: "220" },
    });

    await waitFor(() =>
      expect(
        requests
          .filter(
            (r) =>
              r.writeSetting?.mode ===
              SettingWriteMode.SETTING_WRITE_MODE_MEMORY
          )
          .map((r) => [r.writeSetting!.setting!.key, r.writeSetting!.value])
      ).toContainEqual(["edge_start_tb", { int32Value: 220 }])
    );
    expect(
      requests.filter(
        (r) =>
          r.writeSetting?.mode === SettingWriteMode.SETTING_WRITE_MODE_PERSIST
      )
    ).toHaveLength(0);
  });

  it("moves the range and width with the diagram handles", async () => {
    const { requests } = setup();
    await waitForPads();

    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: "ペリフェラル 1 右辺: 未設定" })
    );
    const end = screen.getByRole("slider", { name: "右辺 終了位置" });
    expect(end).toHaveAttribute("aria-valuenow", "100");
    end.focus();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(end).toHaveAttribute("aria-valuenow", "98");
    expect(document.getElementById("edge-1-r-to")).toHaveValue(98);

    const width = screen.getByRole("slider", { name: "右辺 辺からの幅" });
    width.focus();
    await user.keyboard("{ArrowUp}");

    await user.click(screen.getByRole("button", { name: "キーボードに保存" }));
    await waitFor(() =>
      expect(screen.getByText("保存しました")).toBeInTheDocument()
    );
    const writes = requests
      .filter((r) => r.writeSetting)
      .map((r) => [
        r.writeSetting!.setting!.source,
        r.writeSetting!.setting!.key,
        r.writeSetting!.value,
      ]);
    expect(writes).toEqual(
      expect.arrayContaining([
        [1, "edge_r_to", { int32Value: 98 }],
        [1, "edge_r_width", { int32Value: 13 }],
      ])
    );
  });
});
