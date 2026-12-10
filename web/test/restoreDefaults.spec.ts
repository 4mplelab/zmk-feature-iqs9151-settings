import { restoreFirmwareDefaults } from "../src/restoreDefaults";
import { Response } from "../src/proto/simplelab/iqs9151-settings/iqs9151_settings";
import { Setting } from "../src/proto/cormoran/zmk/custom_settings/custom_settings";

function setup({
  legacy = false,
  missingSide = false,
  failReset = false,
} = {}) {
  let restored = false;
  const setting = (source: number) =>
    Setting.create({
      customSubsystemIndex: 4,
      key: "tp_touch",
      source,
      value: { int32Value: restored ? 24 : 40 },
      defaultValue: restored ? undefined : { int32Value: 24 },
    });
  const settings = {
    moduleIndex: 4,
    list: jest.fn(async () =>
      restored && missingSide
        ? [setting(0)]
        : [
            setting(0),
            setting(1),
            Setting.create({
              customSubsystemIndex: 9,
              key: "keymap",
              value: { int32Value: 12 },
            }),
          ]
    ),
    reset: jest.fn(async () => {
      if (failReset) throw Error("Disconnected");
      restored = true;
    }),
  };
  const call = jest.fn(async (request) =>
    Response.create({
      pointerSpeed: {
        speeds: [
          {
            source: 0,
            scaleX10: request.setPointerSpeed ? 17 : restored ? 17 : 30,
          },
        ],
        minX10: 2,
        maxX10: 50,
        defaultScaleX10: legacy ? 0 : 17,
      },
    })
  );
  return { settings, call };
}

it("restores only this module on both sources and uses the firmware's speed, not a UI constant", async () => {
  const f = setup();
  await restoreFirmwareDefaults(f.settings, f.call);
  expect(f.settings.reset.mock.calls).toEqual([[0], [1]]);
  expect(f.call).toHaveBeenCalledWith({
    setPointerSpeed: { source: 0, scaleX10: 17 },
  });
  expect(f.settings.list).toHaveBeenCalledTimes(2);
});

it("does not modify anything if older firmware cannot report its initial speed", async () => {
  const f = setup({ legacy: true });
  await expect(restoreFirmwareDefaults(f.settings, f.call)).rejects.toThrow(
    "未対応"
  );
  expect(f.settings.reset).not.toHaveBeenCalled();
  expect(f.call).not.toHaveBeenCalledWith(
    expect.objectContaining({ setPointerSpeed: expect.anything() })
  );
});

it("reports a peripheral lost during reset instead of reporting success", async () => {
  const f = setup({ missingSide: true });
  await expect(restoreFirmwareDefaults(f.settings, f.call)).rejects.toThrow(
    "左右の接続"
  );
});

it("stops after a rejected reset and does not change cursor speed", async () => {
  const f = setup({ failReset: true });
  await expect(restoreFirmwareDefaults(f.settings, f.call)).rejects.toThrow(
    "Disconnected"
  );
  expect(f.call).toHaveBeenCalledTimes(1);
});

it("rejects stale nondefault values returned after reset", async () => {
  const f = setup();
  const before = await f.settings.list();
  f.settings.list.mockResolvedValue(before);
  await expect(restoreFirmwareDefaults(f.settings, f.call)).rejects.toThrow(
    "初期化を確認できない"
  );
});
