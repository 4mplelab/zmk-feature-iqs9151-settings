import {
  WIDTH_MAX,
  ACTION,
  PRESETS,
  SWIPE_PRESETS,
  actionValues,
  applyPreset,
  dragValue,
  stepValue,
  padBox,
  presetOf,
  readAction,
  swipeBinding,
  swipePresetOf,
  type EdgeAction,
  isInvalidAction,
  isKeyBindings,
  keyBinding,
} from "../src/edgeModel";

const KP = 7;
const none: EdgeAction = {
  type: ACTION.none,
  amount: 100,
  reverse: false,
  inertia: false,
  up: { behaviorId: 0, param1: 0, param2: 0 },
  down: { behaviorId: 0, param1: 0, param2: 0 },
  swipe: { behaviorId: 0, param1: 0, param2: 0 },
};
const preset = (id: string) => PRESETS.find((p) => p.id === id)!;

describe("edgeModel", () => {
  it("treats Key Press bindings with at least one key as chosen keys", () => {
    const empty = { behaviorId: 0, param1: 0, param2: 0 };
    expect(keyBinding(KP, 0)).toEqual(empty);
    expect(isKeyBindings([keyBinding(KP, 0x070017), empty], KP)).toBe(true);
    expect(isKeyBindings([empty, empty], KP)).toBe(false);
    expect(
      isKeyBindings([keyBinding(KP, 0x070017), { ...empty, behaviorId: 9 }], KP)
    ).toBe(false);
    expect(isKeyBindings([keyBinding(KP, 0x070017)], undefined)).toBe(false);
  });

  it("gives every preset a heading", () => {
    for (const p of [...PRESETS, ...SWIPE_PRESETS]) {
      expect(p.group).toBeDefined();
    }
    // Nothing comes last, after the keys, macro and combo choices.
    expect(SWIPE_PRESETS.at(-1)!.id).toBe("none");
    expect(PRESETS.at(-1)!.id).toBe("none");
  });

  it("turns a preset into &kp bindings and recognizes it again", () => {
    const volume = applyPreset(none, preset("volume"), KP)!;
    expect(volume.type).toBe(ACTION.step);
    expect(volume.up).toEqual({ behaviorId: KP, param1: 0x0c00e9, param2: 0 });
    expect(volume.down).toEqual({
      behaviorId: KP,
      param1: 0x0c00ea,
      param2: 0,
    });
    expect(presetOf(volume, KP)).toBe("volume");
  });

  it("keeps the amount and direction when switching presets", () => {
    const tuned = { ...none, amount: 250, reverse: true };
    const scroll = applyPreset(tuned, preset("scrollV"), undefined)!;
    expect(scroll).toMatchObject({
      type: ACTION.scrollV,
      amount: 250,
      reverse: true,
    });
  });

  it("turns inertia on when an edge becomes a scroll, then keeps it", () => {
    const scroll = applyPreset(none, preset("scrollV"), undefined)!;
    expect(scroll.inertia).toBe(true);
    const off = { ...scroll, inertia: false };
    expect(applyPreset(off, preset("scrollH"), undefined)!.inertia).toBe(false);
    expect(applyPreset(none, preset("volume"), KP)!.inertia).toBe(false);
  });

  it("uses the OS's shortcuts and recognizes them on any OS", () => {
    const mac = applyPreset(none, preset("desktop"), KP, "mac")!;
    expect(mac.up.param1).toBe(0x01070000 + 0x4f); // Ctrl+Right
    const win = applyPreset(none, preset("desktop"), KP, "windows")!;
    expect(win.up.param1).toBe(0x09070000 + 0x4f); // Win+Ctrl+Right
    expect(presetOf(mac, KP)).toBe("desktop");
    expect(presetOf(win, KP)).toBe("desktop");

    // GNOME has no "other way" for the overview: that binding runs nothing.
    const linux = applyPreset(none, preset("overview"), KP, "linux")!;
    expect(linux.up).toEqual({
      behaviorId: KP,
      param1: 0x070000 + 0xe3,
      param2: 0,
    });
    expect(linux.down.behaviorId).toBe(0);
    expect(presetOf(linux, KP)).toBe("overview");

    const tab = applyPreset(none, preset("tab"), KP, "linux")!;
    expect(tab).toMatchObject({ type: ACTION.step });
    expect(tab.down.param1).toBe(0x03070000 + 0x2b); // Ctrl+Shift+Tab
  });

  it("needs the Key Press id for key presets only", () => {
    expect(applyPreset(none, preset("page"), undefined)).toBeUndefined();
    expect(applyPreset(none, preset("scrollH"), undefined)).toBeDefined();
  });

  it("calls anything else custom", () => {
    const custom = {
      ...applyPreset(none, preset("volume"), KP)!,
      up: { behaviorId: 9, param1: 1, param2: 0 },
    };
    expect(presetOf(custom, KP)).toBe("custom");
    expect(presetOf(none, undefined)).toBe("none");
  });

  it("round-trips the stored values", () => {
    const action = {
      ...applyPreset(none, preset("volume"), KP)!,
      reverse: true,
      swipe: { behaviorId: 0xffff, param1: 7, param2: 0xfffffffe },
    };
    const values = new Map(actionValues(1, "b", action));
    expect([...values.keys()]).toEqual(["act_1b"]);
    expect(values.get("act_1b")!.bytesValue).toHaveLength(35);
    expect(readAction(values, 1, "b")).toEqual(action);
    expect(readAction(values, 0, "b")).toBeUndefined();

    // The circle and the pinch have no swipe.
    const circle = new Map(actionValues(0, "c", action));
    expect(circle.get("act_0c")!.bytesValue).toHaveLength(25);
    expect(readAction(circle, 0, "c")).toEqual({
      ...action,
      swipe: { behaviorId: 0, param1: 0, param2: 0 },
    });
  });

  it("stores the layout edge_settings.h describes", () => {
    const action = {
      ...applyPreset(none, preset("volume"), KP)!,
      amount: 300,
      inertia: true,
    };
    const [[, value]] = actionValues(0, "l", action);
    expect([...value.bytesValue!.slice(0, 10)]).toEqual([
      1,
      3,
      0x2c,
      0x01,
      0x02,
      KP,
      0,
      0xe9,
      0x00,
      0x0c,
    ]);
  });

  it("rejects stored values of another size or version", () => {
    const [[key, value]] = actionValues(0, "l", none);
    const short = new Map([[key, { bytesValue: value.bytesValue!.slice(1) }]]);
    expect(readAction(short, 0, "l")).toBeUndefined();
    const other = value.bytesValue!.slice();
    other[0] = 2;
    expect(readAction(new Map([[key, { bytesValue: other }]]), 0, "l")).toBe(
      undefined
    );
  });

  it("treats an emptied amount as invalid", () => {
    const [[key, value]] = actionValues(0, "l", { ...none, amount: NaN });
    expect(isInvalidAction(value)).toBe(true);
    expect(readAction(new Map([[key, value]]), 0, "l")!.amount).toBeNaN();
    expect(isInvalidAction(actionValues(0, "l", none)[0][1])).toBe(false);
  });

  it("turns a swipe preset into one &kp binding and recognizes it on any OS", () => {
    const swipe = (id: string) => SWIPE_PRESETS.find((p) => p.id === id)!;
    const back = swipeBinding(swipe("back"), KP, "mac")!;
    expect(back).toEqual({ behaviorId: KP, param1: 0x0c0224, param2: 0 });
    expect(swipePresetOf(back, KP)).toBe("back");

    // The desktop shortcut differs per OS but is recognized on any of them.
    const left = swipeBinding(swipe("desktopLeft"), KP, "windows")!;
    expect(left.param1).not.toBe(
      swipeBinding(swipe("desktopLeft"), KP, "mac")!.param1
    );
    expect(swipePresetOf(left, KP)).toBe("desktopLeft");

    expect(swipeBinding(swipe("none"), undefined, "mac")).toEqual(none.swipe);
    expect(swipeBinding(swipe("back"), undefined, "mac")).toBeUndefined();
    expect(swipePresetOf(none.swipe, undefined)).toBe("none");
    expect(swipePresetOf({ behaviorId: 9, param1: 1, param2: 0 }, KP)).toBe(
      "custom"
    );
  });

  it("sizes the pad from Rx columns and Tx rows", () => {
    expect(padBox(4, 10, 24, 12)).toEqual({
      width: 120,
      height: 264,
      rx: 4,
      tx: 10,
    });
    expect(padBox(0, undefined, 24, 12)).toMatchObject({ rx: 4, tx: 10 });
  });

  it("turns a drag into the range along the edge and the width", () => {
    const zone = { width: 12, from: 10, to: 60 };
    // Left edge: along is y, inward is x.
    expect(dragValue("l", "from", 0.05, 0.3, zone)).toBe(30);
    expect(dragValue("l", "from", 0.05, 0.9, zone)).toBe(59);
    expect(dragValue("l", "to", 0.05, 0.02, zone)).toBe(11);
    expect(dragValue("l", "width", 0.2, 0.5, zone)).toBe(20);
    expect(dragValue("l", "width", 0.6, 0.5, zone)).toBe(WIDTH_MAX);
    // Bottom edge: along is x, inward from the bottom.
    expect(dragValue("b", "to", 0.75, 0.95, zone)).toBe(75);
    expect(dragValue("b", "width", 0.5, 0.9, zone)).toBe(10);
  });

  it("steps handles by keyboard within the same limits", () => {
    const zone = { width: WIDTH_MAX, from: 59, to: 60 };
    expect(stepValue("width", 1, zone)).toBe(WIDTH_MAX);
    expect(stepValue("from", 1, zone)).toBe(59);
    expect(stepValue("to", -1, zone)).toBe(60);
    expect(stepValue("to", 1, zone)).toBe(61);
  });
});
