import {
  inertiaSeconds,
  GESTURE_FIELDS,
  changedKeys,
  groupBySource,
  isFieldActive,
  isValidValue,
  isCentral,
  missingRequirement,
  toSettingValue,
} from "../src/gestureSettings";
import type { Setting } from "../src/proto/cormoran/zmk/custom_settings/custom_settings";

function setting(partial: Partial<Setting>): Setting {
  return {
    customSubsystemIndex: 1,
    key: "1f_tap",
    hasUnsavedValue: false,
    value: { boolValue: true },
    source: 0,
    ...partial,
  };
}

const field = (key: string) => GESTURE_FIELDS.find((f) => f.key === key)!;

describe("gestureSettings", () => {
  it("groups this module's settings by split source", () => {
    const sides = groupBySource(
      [
        setting({ key: "1f_tap", value: { boolValue: false } }),
        setting({ key: "1f_tap_ms", value: { int32Value: 200 }, source: 1 }),
        setting({ key: "unknown", value: { int32Value: 5 } }),
        setting({ key: "2f_tap", customSubsystemIndex: 7 }),
      ],
      1
    );

    expect([...sides.keys()]).toEqual([0, 1]);
    expect(sides.get(0)).toEqual({ "1f_tap": false });
    expect(sides.get(1)).toEqual({ "1f_tap_ms": 200 });
  });

  it("reports only edited values that differ", () => {
    expect(
      changedKeys(
        { "1f_tap": true, "1f_tap_ms": 250 },
        { "1f_tap": true, "1f_tap_ms": 300 }
      )
    ).toEqual(["1f_tap_ms"]);
  });

  it("validates the firmware range", () => {
    expect(isValidValue(field("1f_tap_ms"), 1)).toBe(true);
    expect(isValidValue(field("1f_tap_ms"), 1000)).toBe(true);
    expect(isValidValue(field("1f_tap_ms"), 0)).toBe(false);
    expect(isValidValue(field("1f_tap_ms"), 1001)).toBe(false);
    expect(isValidValue(field("1f_tap_ms"), Number.NaN)).toBe(false);
    expect(isValidValue(field("1f_tap"), true)).toBe(true);
    expect(isValidValue(field("1f_speed_narrow"), 50)).toBe(true);
    expect(isValidValue(field("1f_speed_narrow"), 301)).toBe(false);
    expect(isValidValue(field("1f_lift_ms"), 0)).toBe(true);
    expect(isValidValue(field("1f_lift_ms"), 60)).toBe(true);
    expect(isValidValue(field("1f_lift_ms"), 61)).toBe(false);
    expect(isValidValue(field("1f_inertia_decay"), 900)).toBe(true);
    expect(isValidValue(field("1f_inertia_decay"), 995)).toBe(true);
    expect(isValidValue(field("2f_inertia_decay"), 899)).toBe(false);
    expect(isValidValue(field("2f_inertia_decay"), 996)).toBe(false);
  });

  it("disables tap-drag timing unless tap and tap-drag are on", () => {
    const gap = field("1f_tapdrag_ms");
    expect(isFieldActive(gap, { "1f_tap": true, "1f_tapdrag": true })).toBe(
      true
    );
    expect(isFieldActive(gap, { "1f_tap": false, "1f_tapdrag": true })).toBe(
      false
    );
  });

  it("encodes values for the custom settings RPC", () => {
    expect(toSettingValue(field("2f_tap"), false)).toEqual({
      boolValue: false,
    });
    expect(toSettingValue(field("2f_tap_move"), 40)).toEqual({
      int32Value: 40,
    });
  });

  it("treats source 0 as the central", () => {
    expect(isCentral(0)).toBe(true);
    expect(isCentral(1)).toBe(false);
  });

  it("names the first setting a field is waiting for", () => {
    const gap = field("1f_tapdrag_ms");
    expect(
      missingRequirement(gap, { "1f_tap": false, "1f_tapdrag": false })
    ).toBe("1f_tap");
    expect(
      missingRequirement(gap, { "1f_tap": true, "1f_tapdrag": false })
    ).toBe("1f_tapdrag");
    expect(
      missingRequirement(gap, { "1f_tap": true, "1f_tapdrag": true })
    ).toBeUndefined();
  });

  it("treats a pinch mode other than off as on", () => {
    const start = field("2f_pinch_start");
    expect(isFieldActive(start, { "2f_pinch": 2 })).toBe(true);
    expect(isFieldActive(start, { "2f_pinch": 1 })).toBe(true);
    expect(missingRequirement(start, { "2f_pinch": 0 })).toBe("2f_pinch");
    expect(isValidValue(field("2f_pinch"), 2)).toBe(true);
    expect(isValidValue(field("2f_pinch"), 3)).toBe(false);
    expect(toSettingValue(field("2f_pinch"), 2)).toEqual({ int32Value: 2 });
  });

  it("limits the circle start to the firmware's range", () => {
    const deg = field("1f_circle_deg");
    expect(isValidValue(deg, 90)).toBe(true);
    expect(isValidValue(deg, 1080)).toBe(true);
    expect(isValidValue(deg, 89)).toBe(false);
    expect(isFieldActive(deg, { "1f_circle": false })).toBe(false);
  });

  it("turns an inertia decay into the time to slow to a tenth", () => {
    expect(inertiaSeconds(980)).toBeCloseTo(1.14, 2);
    expect(inertiaSeconds(910)).toBeCloseTo(0.24, 2);
    expect(inertiaSeconds(995)).toBe(3);
  });
});
