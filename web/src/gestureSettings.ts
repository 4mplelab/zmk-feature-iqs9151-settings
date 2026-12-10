import type {
  Setting,
  SettingValue,
} from "./proto/cormoran/zmk/custom_settings/custom_settings";
import type { GestureIconKind } from "./GestureIcon";

// Subsystem of zmk-feature-custom-settings, which stores the gesture values.
export const CUSTOM_SETTINGS_IDENTIFIER = "cormoran_custom_settings";

// SettingRef/SettingScope source: 0 is the half the browser is connected to,
// UINT32_MAX asks the central for every split half.
export const SOURCE_LOCAL = 0;
export const SOURCE_ALL = 0xffffffff;

// Matches IQS9151_SETTINGS_GESTURE_VALUE_MIN/MAX in the firmware.
export const VALUE_MIN = 1;
export const VALUE_MAX = 1000;
// Inertia decay: speed x value/1000 every 10 ms. Matches
// IQS9151_SETTINGS_DECAY_MIN/MAX and the edge scroll inertia slider.
export const DECAY_MIN = 900;
export const DECAY_MAX = 995;
export const DECAY_STEP = 5;

/**
 * Inertia multiplies the speed by decay/1000 every 10 ms. This is how long, in
 * seconds, it takes to slow to a tenth; the firmware stops it after 3 s.
 */
export function inertiaSeconds(decay: number): number {
  const steps = Math.log(0.1) / Math.log(decay / 1000);
  return Math.min(3, (steps * 10) / 1000);
}

export type GestureKey =
  | "1f_tap"
  | "1f_tap_ms"
  | "1f_tap_move"
  | "1f_tapdrag"
  | "1f_tapdrag_ms"
  | "2f_tap"
  | "2f_tap_ms"
  | "2f_tap_move"
  | "1f_inertia"
  | "1f_inertia_decay"
  | "2f_scroll"
  | "2f_inertia"
  | "2f_inertia_decay"
  | "1f_lift_ms"
  | "1f_pointer"
  | "1f_speed_narrow"
  | "1f_circle"
  | "1f_circle_deg"
  | "1f_circle_round"
  | "1f_circle_ms"
  | "2f_pinch"
  | "2f_pinch_start";

// 2f_pinch: the driver's IQS9151_PINCH_MODE_*. The UI turns a pinch on as
// ACTION, which runs the pinch action; WHEEL (BTN_7 with the wheel) is shown
// as on and kept until switched.
export const PINCH = { off: 0, wheel: 1, action: 2 } as const;

export interface GestureField {
  key: GestureKey;
  // "decay" is an inertia length slider (DECAY_MIN..DECAY_MAX); "pinch" is a
  // switch over the PINCH mode.
  kind: "bool" | "int" | "decay" | "pinch";
  unit?: "ms" | "counts" | "percent" | "degrees";
  // Shown under the label; the key of a translated message.
  help?:
    | "1f_tap.help"
    | "1f_tapdrag.help"
    | "2f_tap.help"
    | "1f_inertia.help"
    | "2f_inertia.help"
    | "1f_lift_ms.help"
    | "1f_pointer.help"
    | "1f_speed_narrow.help"
    | "1f_circle.help"
    | "1f_circle_deg.help"
    | "1f_circle_round.help"
    | "1f_circle_ms.help"
    | "2f_pinch.help"
    | "2f_pinch_start.help";
  // Range of an "int" field; VALUE_MIN..VALUE_MAX when left out.
  min?: number;
  max?: number;
  // The field only has an effect while these bool settings are on.
  requires?: GestureKey[];
  // Indented under the setting it depends on.
  nested?: boolean;
  // A picture of the gesture, beside settings that are not nested.
  icon?: GestureIconKind;
}

// Each card's settings, in blocks of related ones shown apart.
export const GESTURE_GROUPS: {
  title: "oneFinger" | "twoFingers";
  blocks: GestureField[][];
}[] = [
  {
    title: "oneFinger",
    blocks: [
      [
        {
          key: "1f_pointer",
          kind: "bool",
          help: "1f_pointer.help",
          icon: "pointer",
        },
        {
          key: "1f_speed_narrow",
          kind: "int",
          unit: "percent",
          help: "1f_speed_narrow.help",
          requires: ["1f_pointer"],
          icon: "narrow",
          // Matches IQS9151_SETTINGS_SPEED_NARROW_MIN/MAX.
          min: 50,
          max: 300,
        },
        {
          key: "1f_lift_ms",
          kind: "int",
          unit: "ms",
          help: "1f_lift_ms.help",
          icon: "lift",
          // Matches IQS9151_SETTINGS_LIFT_MS_MAX; 0 turns it off.
          min: 0,
          max: 60,
        },
        {
          key: "1f_inertia",
          kind: "bool",
          help: "1f_inertia.help",
          icon: "cursorInertia",
        },
        {
          key: "1f_inertia_decay",
          kind: "decay",
          requires: ["1f_inertia"],
          nested: true,
        },
      ],
      [
        { key: "1f_tap", kind: "bool", help: "1f_tap.help", icon: "tap" },
        { key: "1f_tap_ms", kind: "int", unit: "ms", requires: ["1f_tap"] },
        {
          key: "1f_tap_move",
          kind: "int",
          unit: "counts",
          requires: ["1f_tap"],
        },
        {
          key: "1f_tapdrag",
          kind: "bool",
          help: "1f_tapdrag.help",
          requires: ["1f_tap"],
          icon: "tapDrag",
        },
        {
          key: "1f_tapdrag_ms",
          kind: "int",
          unit: "ms",
          requires: ["1f_tap", "1f_tapdrag"],
          nested: true,
        },
      ],
      [
        {
          key: "1f_circle",
          kind: "bool",
          help: "1f_circle.help",
          icon: "circle",
        },
        {
          key: "1f_circle_deg",
          kind: "int",
          unit: "degrees",
          help: "1f_circle_deg.help",
          requires: ["1f_circle"],
          nested: true,
          // Matches IQS9151_SETTINGS_CIRCLE_DEG_MIN/MAX.
          min: 90,
          max: 1080,
        },
        {
          key: "1f_circle_round",
          kind: "int",
          unit: "percent",
          help: "1f_circle_round.help",
          requires: ["1f_circle"],
          nested: true,
          // Matches IQS9151_SETTINGS_CIRCLE_ROUND_MAX; 0 turns the check off.
          min: 0,
          max: 100,
        },
        {
          key: "1f_circle_ms",
          kind: "int",
          unit: "ms",
          help: "1f_circle_ms.help",
          requires: ["1f_circle"],
          nested: true,
          // Matches IQS9151_SETTINGS_CIRCLE_MS_MAX; 0 is no limit.
          min: 0,
          max: 3000,
        },
      ],
    ],
  },
  {
    title: "twoFingers",
    blocks: [
      [
        {
          key: "2f_tap",
          kind: "bool",
          help: "2f_tap.help",
          icon: "twoFingerTap",
        },
        { key: "2f_tap_ms", kind: "int", unit: "ms", requires: ["2f_tap"] },
        {
          key: "2f_tap_move",
          kind: "int",
          unit: "counts",
          requires: ["2f_tap"],
        },
      ],
      [
        { key: "2f_scroll", kind: "bool", icon: "twoFingerScroll" },
        {
          key: "2f_inertia",
          kind: "bool",
          help: "2f_inertia.help",
          requires: ["2f_scroll"],
          icon: "scrollInertia",
        },
        {
          key: "2f_inertia_decay",
          kind: "decay",
          requires: ["2f_scroll", "2f_inertia"],
          nested: true,
        },
      ],
      [
        {
          key: "2f_pinch",
          kind: "pinch",
          help: "2f_pinch.help",
          icon: "pinch",
        },
        {
          key: "2f_pinch_start",
          kind: "int",
          unit: "counts",
          help: "2f_pinch_start.help",
          requires: ["2f_pinch"],
          nested: true,
          // Matches IQS9151_SETTINGS_PINCH_START_MIN/MAX.
          min: 1,
          max: 2000,
        },
      ],
    ],
  },
];

export const GESTURE_FIELDS: GestureField[] = GESTURE_GROUPS.flatMap((group) =>
  group.blocks.flat()
);

export type GestureValues = Partial<Record<GestureKey, boolean | number>>;

const FIELD_BY_KEY = new Map(GESTURE_FIELDS.map((field) => [field.key, field]));

// Groups listed settings by split source, keeping only this module's keys.
export function groupBySource(
  settings: Setting[],
  subsystemIndex: number
): Map<number, GestureValues> {
  const sides = new Map<number, GestureValues>();

  for (const setting of settings) {
    const field = FIELD_BY_KEY.get(setting.key as GestureKey);
    if (setting.customSubsystemIndex !== subsystemIndex || !field) {
      continue;
    }
    const value =
      field.kind === "bool"
        ? setting.value?.boolValue
        : setting.value?.int32Value;
    if (value === undefined) {
      continue;
    }
    const side = sides.get(setting.source) ?? {};
    side[field.key] = value;
    sides.set(setting.source, side);
  }
  return sides;
}

export function toSettingValue(
  field: GestureField,
  value: boolean | number
): SettingValue {
  return field.kind === "bool"
    ? { boolValue: Boolean(value) }
    : { int32Value: Number(value) };
}

export function isValidValue(field: GestureField, value: unknown): boolean {
  if (field.kind === "bool") {
    return typeof value === "boolean";
  }
  if (field.kind === "pinch") {
    return (Object.values(PINCH) as unknown[]).includes(value);
  }
  const [min, max] =
    field.kind === "decay"
      ? [DECAY_MIN, DECAY_MAX]
      : [field.min ?? VALUE_MIN, field.max ?? VALUE_MAX];
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

// A switch is on: a true bool, or a pinch mode other than off.
const isOn = (value: boolean | number | undefined) =>
  value === true || (typeof value === "number" && value !== PINCH.off);

export function isFieldActive(
  field: GestureField,
  values: GestureValues
): boolean {
  return (field.requires ?? []).every((key) => isOn(values[key]));
}

export function changedKeys(
  saved: GestureValues,
  edited: GestureValues
): GestureKey[] {
  return GESTURE_FIELDS.map((field) => field.key).filter(
    (key) => edited[key] !== undefined && edited[key] !== saved[key]
  );
}

// The first setting in `requires` that is off, which the UI names as the
// reason a field is disabled.
export function missingRequirement(
  field: GestureField,
  values: GestureValues
): GestureKey | undefined {
  return (field.requires ?? []).find((key) => !isOn(values[key]));
}

// Studio always talks to the central, so source 0 is the central.
export function isCentral(source: number): boolean {
  return source === SOURCE_LOCAL;
}
