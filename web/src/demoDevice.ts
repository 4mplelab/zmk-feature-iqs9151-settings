import type {
  UseZMKAppReturn,
  NotificationSubscription,
} from "@cormoran/zmk-studio-react-hook";
import {
  type RpcConnection,
  RequestResponse,
} from "@zmkfirmware/zmk-studio-ts-client";
import { LockState } from "@zmkfirmware/zmk-studio-ts-client/core";
import {
  Request as SettingsRequest,
  Response as SettingsResponse,
  Notification,
  SettingNotificationKind,
  SettingWriteMode,
  type WriteSettingRequest,
  type Setting,
  type SettingValue,
} from "./proto/cormoran/zmk/custom_settings/custom_settings";
import {
  Request as ModuleRequest,
  Response as ModuleResponse,
} from "./proto/simplelab/iqs9151-settings/iqs9151_settings";
import { CUSTOM_SETTINGS_IDENTIFIER, SOURCE_ALL } from "./gestureSettings";
import { actionValues } from "./edgeModel";
import { KEY_PRESS_NAME } from "./behaviors";
import { TOUCH_DEFAULT, ATI_DEFAULT } from "./touchSettings";

const MODULE = "simplelab__iqs9151_settings";
const DEMO_KEY_PRESS_ID = 1;
/** Illustrative values only; never advertised as the connected firmware's defaults. */
export function demoSettings(): Setting[] {
  const items: Setting[] = [];
  const add = (key: string, value: SettingValue, source: number) =>
    items.push({
      customSubsystemIndex: 1,
      key,
      value,
      source,
      hasUnsavedValue: false,
    });
  const values = {
    "1f_tap": true,
    "1f_tap_ms": 250,
    "1f_tap_move": 50,
    "1f_tapdrag": true,
    "1f_tapdrag_ms": 160,
    "2f_tap": true,
    "2f_tap_ms": 250,
    "2f_tap_move": 50,
    "1f_pointer": true,
    "1f_speed_narrow": 100,
    "1f_lift_ms": 33,
    "1f_inertia": true,
    "1f_inertia_decay": 950,
    "2f_scroll": true,
    "2f_inertia": true,
    "2f_inertia_decay": 980,
    "1f_circle": false,
    "1f_circle_deg": 300,
    "1f_circle_round": 40,
    "1f_circle_ms": 1000,
    "2f_pinch": 2,
    "2f_pinch_start": 100,
    pad_rx: 4,
    pad_tx: 10,
    edge_start_lr: 80,
    edge_start_tb: 160,
    edge_swipe_dist: 300,
    tp_touch: TOUCH_DEFAULT,
    tp_ati: ATI_DEFAULT,
  };
  for (const source of [0, 1]) {
    for (const [key, value] of Object.entries(values))
      add(
        key,
        typeof value === "boolean"
          ? { boolValue: value }
          : { int32Value: value },
        source
      );
    for (const edge of ["l", "r", "t", "b"] as const) {
      add(`edge_${edge}_on`, { boolValue: edge === "r" }, source);
      add(`edge_${edge}_swipe`, { boolValue: false }, source);
      for (const [field, value] of [
        ["width", 12],
        ["from", 0],
        ["to", 100],
      ] as const)
        add(`edge_${edge}_${field}`, { int32Value: value }, source);
    }
    for (const target of ["l", "r", "t", "b", "c", "p"] as const) {
      const none = { behaviorId: 0, param1: 0, param2: 0 };
      for (const [key, value] of actionValues(source, target, {
        type: target === "r" ? 1 : 0,
        amount: 100,
        reverse: false,
        inertia: false,
        up: none,
        down: none,
        swipe: none,
      }))
        add(key, value, 0);
    }
  }
  add("act_inertia_decay", { int32Value: 980 }, 0);
  return items;
}

/**
 * In-memory RPC endpoint. It has no Bluetooth/serial transport. Changes can be tried and saved like on a
 * keyboard, but they live only in this endpoint (gone when the page closes); reset is not offered.
 */
export function createDemoApp(exit: () => void): UseZMKAppReturn {
  const subscriptions = new Set<NotificationSubscription>();
  let responses: ReadableStreamDefaultController<RequestResponse>;
  const settings = demoSettings();
  // What a save would have stored, to mark values changed but not saved.
  const saved = new Map(
    settings.map((s) => [`${s.source}:${s.key}`, JSON.stringify(s.value)])
  );
  const speeds = new Map([
    [0, 10],
    [1, 10],
  ]);
  const reply = (requestId: number, payload: Uint8Array) =>
    RequestResponse.create({ requestId, custom: { call: { payload } } });
  const settingsReply = (requestId: number, r: SettingsResponse) =>
    reply(requestId, SettingsResponse.encode(r).finish());
  const pointerSpeed = () =>
    ModuleResponse.create({
      pointerSpeed: {
        minX10: 1,
        maxX10: 50,
        defaultScaleX10: 10,
        speeds: [...speeds].map(([source, scaleX10]) => ({
          source,
          scaleX10,
        })),
      },
    });
  // A write: the value changes here (MEMORY), and is also kept as saved (PERSIST). SOURCE_ALL is both halves.
  const write = (req: WriteSettingRequest): SettingsResponse => {
    const ref = req.setting;
    const targets = settings.filter(
      (s) =>
        s.key === ref?.key &&
        (ref?.source === SOURCE_ALL || s.source === (ref?.source ?? 0))
    );
    if (!targets.length || !req.value)
      return SettingsResponse.create({
        error: { message: `unknown setting ${ref?.key}` },
      });
    for (const s of targets) {
      s.value = req.value;
      const id = `${s.source}:${s.key}`;
      if (req.mode === SettingWriteMode.SETTING_WRITE_MODE_PERSIST)
        saved.set(id, JSON.stringify(s.value));
      s.hasUnsavedValue = saved.get(id) !== JSON.stringify(s.value);
    }
    return SettingsResponse.create({
      status: { affectedCount: targets.length },
    });
  };
  const connection: RpcConnection = {
    label: "Demo",
    current_request: 0,
    request_response_readable: new ReadableStream({
      start(controller) {
        responses = controller;
      },
    }),
    notification_readable: new ReadableStream(),
    request_writable: new WritableStream({
      write(request) {
        let response = RequestResponse.create({
          requestId: request.requestId,
          meta: { simpleError: 2 },
        });
        if (request.core?.getLockState)
          response = RequestResponse.create({
            requestId: request.requestId,
            core: {
              getLockState: LockState.ZMK_STUDIO_CORE_LOCK_STATE_UNLOCKED,
            },
          });
        // Key Press, so the edges can send keys (a keyboard lists it once Studio is unlocked).
        if (request.behaviors?.listAllBehaviors)
          response = RequestResponse.create({
            requestId: request.requestId,
            behaviors: { listAllBehaviors: { behaviors: [DEMO_KEY_PRESS_ID] } },
          });
        else if (
          request.behaviors?.getBehaviorDetails?.behaviorId ===
          DEMO_KEY_PRESS_ID
        )
          response = RequestResponse.create({
            requestId: request.requestId,
            behaviors: {
              getBehaviorDetails: {
                id: DEMO_KEY_PRESS_ID,
                displayName: KEY_PRESS_NAME,
                metadata: [],
              },
            },
          });
        const custom = request.custom?.call;
        if (custom?.subsystemIndex === 0) {
          const req = SettingsRequest.decode(custom.payload);
          if (req.listSettings) {
            response = settingsReply(
              request.requestId,
              SettingsResponse.create({})
            );
            for (const item of settings) {
              const payload = Notification.encode(
                Notification.create({
                  setting: {
                    kind: SettingNotificationKind.SETTING_NOTIFICATION_KIND_LIST_ITEM,
                    setting: item,
                  },
                })
              ).finish();
              for (const sub of subscriptions)
                if (sub.type === "custom" && sub.subsystemIndex === 0)
                  sub.callback({ subsystemIndex: 0, payload });
            }
          } else if (req.writeSetting) {
            response = settingsReply(
              request.requestId,
              write(req.writeSetting)
            );
          }
        } else if (custom?.subsystemIndex === 1) {
          const req = ModuleRequest.decode(custom.payload);
          const set = req.setPointerSpeed;
          const result = req.getPointerSpeed
            ? pointerSpeed()
            : req.getTouchSignal && !req.getTouchSignal.reset
              ? ModuleResponse.create({
                  touchSignal: {
                    source: req.getTouchSignal.source,
                    known: false,
                  },
                })
              : set &&
                  speeds.has(set.source) &&
                  set.scaleX10 >= 1 &&
                  set.scaleX10 <= 50
                ? (speeds.set(set.source, set.scaleX10), pointerSpeed())
                : null;
          if (result)
            response = reply(
              request.requestId,
              ModuleResponse.encode(result).finish()
            );
        }
        responses.enqueue(response);
      },
    }),
  };
  const subsystems = [
    { index: 0, identifier: CUSTOM_SETTINGS_IDENTIFIER },
    { index: 1, identifier: MODULE },
  ];
  return {
    state: {
      connection,
      deviceInfo: { name: "Demo", serialNumber: new Uint8Array() },
      customSubsystems: {
        subsystems: subsystems.map((s) => ({ ...s, uiUrl: [] })),
      },
      isLoading: false,
      error: null,
    },
    isConnected: true,
    findSubsystem: (identifier) =>
      subsystems.find((s) => s.identifier === identifier) ?? null,
    connect: async () => {
      throw new Error("Demo has no device to connect to");
    },
    disconnect: exit,
    onNotification: (subscription) => {
      subscriptions.add(subscription);
      return () => subscriptions.delete(subscription);
    },
  };
}
