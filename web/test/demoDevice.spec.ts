import { call_rpc } from "@zmkfirmware/zmk-studio-ts-client";
import { createDemoApp, demoSettings } from "../src/demoDevice";
import {
  Request,
  Response,
  Notification,
  SettingWriteMode,
  type Setting,
} from "../src/proto/cormoran/zmk/custom_settings/custom_settings";
import {
  Request as ModuleRequest,
  Response as ModuleResponse,
} from "../src/proto/simplelab/iqs9151-settings/iqs9151_settings";

it("lists both halves through the existing RPC path without a hardware transport", async () => {
  const demo = createDemoApp(jest.fn());
  const values: string[] = [];
  demo.onNotification({
    type: "custom",
    subsystemIndex: 0,
    callback: (n) =>
      values.push(Notification.decode(n.payload).setting!.setting!.key),
  });
  const result = await call_rpc(demo.state.connection!, {
    custom: {
      call: {
        subsystemIndex: 0,
        payload: Request.encode(Request.create({ listSettings: {} })).finish(),
      },
    },
  });
  expect(result.custom?.call?.payload).toBeDefined();
  expect(values).toContain("tp_touch");
  expect(values).toContain("1f_tap");
  expect(
    demoSettings()
      .filter((s) => s.key === "tp_touch")
      .map((s) => s.source)
  ).toEqual([0, 1]);
});
it("keeps writes in memory, marks them unsaved until saved, and changes cursor speed; reset stays unavailable", async () => {
  const demo = createDemoApp(jest.fn());
  const send = (subsystemIndex: number, payload: Uint8Array) =>
    call_rpc(demo.state.connection!, {
      custom: { call: { subsystemIndex, payload } },
    });
  const settings = (request: Parameters<typeof Request.create>[0]) =>
    send(0, Request.encode(Request.create(request)).finish()).then((r) =>
      Response.decode(r.custom!.call!.payload)
    );
  const listed = async () => {
    const items: Setting[] = [];
    const stop = demo.onNotification({
      type: "custom",
      subsystemIndex: 0,
      callback: (n) =>
        items.push(Notification.decode(n.payload).setting!.setting!),
    });
    await settings({ listSettings: {} });
    stop();
    return items.find((s) => s.key === "tp_touch" && s.source === 0)!;
  };
  const write = (mode: number) =>
    settings({
      writeSetting: {
        setting: { customSubsystemIndex: 1, key: "tp_touch", source: 0 },
        value: { int32Value: 99 },
        mode,
      },
    });

  expect(
    (await write(SettingWriteMode.SETTING_WRITE_MODE_MEMORY)).status
  ).toBeDefined();
  expect(await listed()).toMatchObject({
    value: { int32Value: 99 },
    hasUnsavedValue: true,
  });
  await write(SettingWriteMode.SETTING_WRITE_MODE_PERSIST);
  expect(await listed()).toMatchObject({
    value: { int32Value: 99 },
    hasUnsavedValue: false,
  });
  // A fresh demo starts from the samples again.
  expect(demoSettings().find((s) => s.key === "tp_touch")!.value).not.toEqual({
    int32Value: 99,
  });

  const speed = await send(
    1,
    ModuleRequest.encode(
      ModuleRequest.create({ setPointerSpeed: { source: 0, scaleX10: 40 } })
    ).finish()
  );
  expect(
    ModuleResponse.decode(speed.custom!.call!.payload).pointerSpeed!.speeds
  ).toContainEqual({ source: 0, scaleX10: 40 });

  await expect(settings({ resetSettings: {} })).rejects.toThrow();
});

it("lists Key Press, so the edges can send keys", async () => {
  const demo = createDemoApp(jest.fn());
  const list = await call_rpc(demo.state.connection!, {
    behaviors: { listAllBehaviors: true },
  });
  const [id] = list.behaviors!.listAllBehaviors!.behaviors;
  const details = await call_rpc(demo.state.connection!, {
    behaviors: { getBehaviorDetails: { behaviorId: id } },
  });
  expect(details.behaviors?.getBehaviorDetails?.displayName).toBe("Key Press");
});
