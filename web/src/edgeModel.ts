import type { SettingValue } from "./proto/cormoran/zmk/custom_settings/custom_settings";

// Mirrors include/simplelab/iqs9151-settings/edge_settings.h and the driver's
// <dt-bindings/zmk/iqs9151_edge.h>.
export const EDGES = ["l", "r", "t", "b"] as const;
export type Edge = (typeof EDGES)[number];
// What an action belongs to: an edge, drawing circles (c) or a pinch (p).
export type ActionTarget = Edge | "c" | "p";
const hasSwipe = (target: ActionTarget): target is Edge =>
  (EDGES as readonly string[]).includes(target);

export const ACTION = {
  none: 0,
  scrollV: 1,
  scrollH: 2,
  step: 3,
  once: 4,
} as const;

export const WIDTH_MIN = 1;
export const WIDTH_MAX = 50;
export const START_MIN = 1;
export const START_MAX = 4095;
export const AMOUNT_MIN = 1;
export const AMOUNT_MAX = 1000;
// Edge scroll inertia, for every edge: speed x value/1000 every 10 ms.
export const DECAY_KEY = "act_inertia_decay";
export const DECAY_MIN = 900;
export const DECAY_MAX = 995;
export const DECAY_STEP = 5;

export const zoneKey = (
  edge: Edge,
  field: "on" | "swipe" | "width" | "from" | "to"
) => `edge_${edge}_${field}`;
// Inward movement from a swipe edge that makes a swipe, per half.
export const SWIPE_DIST_KEY = "edge_swipe_dist";
export const SWIPE_DIST_MIN = 1;
export const SWIPE_DIST_MAX = 4095;
export const PAD_KEYS = { rx: "pad_rx", tx: "pad_tx" } as const;
// One bytes setting per action; see edge_settings.h for the layout.
export const actionKey = (source: number, edge: ActionTarget) =>
  `act_${source}${edge}`;
const ACTION_VERSION = 1;
const ACTION_HEAD = 5;
const BINDING_SIZE = 10;
const REVERSE = 0x01;
const INERTIA = 0x02;

export const isVertical = (edge: Edge) => edge === "l" || edge === "r";

// The slide before a gesture starts: in Y for the left/right edges and in X for
// the top/bottom edges, which have different units per millimetre.
export const startKey = (edge: Edge) =>
  isVertical(edge) ? "edge_start_lr" : "edge_start_tb";

export const isScroll = (type: number) =>
  type === ACTION.scrollV || type === ACTION.scrollH;

// ZMK's ZMK_HID_USAGE(page, id) for &kp's first parameter.
const usage = (page: number, id: number) => page * 0x10000 + id;
const KEYBOARD = 0x07;
const CONSUMER = 0x0c;

export interface Binding {
  behaviorId: number;
  param1: number;
  param2: number;
}

export interface EdgeAction {
  type: number;
  amount: number;
  reverse: boolean;
  // Scroll types: keep scrolling after the finger lifts.
  inertia: boolean;
  up: Binding;
  down: Binding;
  // Runs once on a swipe inward from the edge.
  swipe: Binding;
}

export type PresetId =
  | "none"
  | "scrollV"
  | "scrollH"
  | "volume"
  | "zoom"
  | "backForward"
  | "page"
  | "tab"
  | "desktop"
  | "overview"
  | "track";

// The host OS that picks the shortcuts of OS-dependent presets.
export type Os = "mac" | "windows" | "linux";
export const OSES: readonly Os[] = ["mac", "windows", "linux"];

// &kp usages for sliding up/right and down/left; 0 runs nothing.
export type KeyPair = [number, number];

// The heading a preset is listed under; "other" also holds the keys, macro
// and combo choices.
export type PresetGroupId = "scroll" | "nav" | "desktop" | "media" | "other";
export const PRESET_GROUPS: readonly PresetGroupId[] = [
  "scroll",
  "nav",
  "desktop",
  "media",
  "other",
];

export interface Preset {
  id: PresetId;
  group: PresetGroupId;
  type: number;
  keys?: KeyPair | Record<Os, KeyPair>;
}

// Implicit modifiers of ZMK's LC(), LS(), LG().
const CTRL = 0x01 << 24;
const SHIFT = 0x02 << 24;
const GUI = 0x08 << 24;
const key = (id: number) => usage(KEYBOARD, id);
const K = {
  minus: key(0x2d),
  equal: key(0x2e),
  tab: key(0x2b),
  d: key(0x07),
  pageUp: key(0x4b),
  pageDown: key(0x4e),
  right: key(0x4f),
  left: key(0x50),
  down: key(0x51),
  up: key(0x52),
  gui: key(0xe3),
};

export const PRESETS: Preset[] = [
  { id: "scrollV", group: "scroll", type: ACTION.scrollV },
  { id: "scrollH", group: "scroll", type: ACTION.scrollH },
  {
    id: "volume",
    group: "media",
    type: ACTION.step,
    keys: [usage(CONSUMER, 0xe9), usage(CONSUMER, 0xea)],
  },
  {
    id: "zoom",
    group: "scroll",
    type: ACTION.step,
    keys: {
      mac: [GUI | K.equal, GUI | K.minus],
      windows: [CTRL | K.equal, CTRL | K.minus],
      linux: [CTRL | K.equal, CTRL | K.minus],
    },
  },
  {
    id: "backForward",
    group: "nav",
    type: ACTION.once,
    keys: [usage(CONSUMER, 0x225), usage(CONSUMER, 0x224)],
  },
  { id: "page", group: "nav", type: ACTION.step, keys: [K.pageUp, K.pageDown] },
  // Next and previous tab in browsers and most tabbed apps.
  {
    id: "tab",
    group: "nav",
    type: ACTION.step,
    keys: [CTRL | K.tab, CTRL | SHIFT | K.tab],
  },
  {
    id: "desktop",
    group: "desktop",
    type: ACTION.once,
    keys: {
      mac: [CTRL | K.right, CTRL | K.left],
      windows: [GUI | CTRL | K.right, GUI | CTRL | K.left],
      linux: [GUI | K.pageDown, GUI | K.pageUp],
    },
  },
  // Mission Control / Task View / Activities, and the other way App Exposé
  // or Show desktop.
  {
    id: "overview",
    group: "desktop",
    type: ACTION.once,
    keys: {
      mac: [CTRL | K.up, CTRL | K.down],
      windows: [GUI | K.tab, GUI | K.d],
      linux: [K.gui, 0],
    },
  },
  {
    id: "track",
    group: "media",
    type: ACTION.once,
    keys: [usage(CONSUMER, 0xb5), usage(CONSUMER, 0xb6)],
  },
  { id: "none", group: "other", type: ACTION.none },
];

export type SwipePresetId =
  | "none"
  | "back"
  | "forward"
  | "nextTab"
  | "prevTab"
  | "pageUp"
  | "pageDown"
  | "desktopLeft"
  | "desktopRight"
  | "overview"
  | "playPause"
  | "mute"
  | "nextTrack"
  | "prevTrack";

/** One-shot shortcuts for a swipe; `key` 0 runs nothing. */
export interface SwipePreset {
  id: SwipePresetId;
  group: PresetGroupId;
  key: number | Record<Os, number>;
}

export const SWIPE_PRESETS: SwipePreset[] = [
  { id: "back", group: "nav", key: usage(CONSUMER, 0x224) },
  { id: "forward", group: "nav", key: usage(CONSUMER, 0x225) },
  { id: "nextTab", group: "nav", key: CTRL | K.tab },
  { id: "prevTab", group: "nav", key: CTRL | SHIFT | K.tab },
  { id: "pageUp", group: "nav", key: K.pageUp },
  { id: "pageDown", group: "nav", key: K.pageDown },
  {
    id: "desktopLeft",
    group: "desktop",
    key: {
      mac: CTRL | K.left,
      windows: GUI | CTRL | K.left,
      linux: GUI | K.pageUp,
    },
  },
  {
    id: "desktopRight",
    group: "desktop",
    key: {
      mac: CTRL | K.right,
      windows: GUI | CTRL | K.right,
      linux: GUI | K.pageDown,
    },
  },
  {
    id: "overview",
    group: "desktop",
    key: { mac: CTRL | K.up, windows: GUI | K.tab, linux: K.gui },
  },
  { id: "playPause", group: "media", key: usage(CONSUMER, 0xcd) },
  { id: "mute", group: "media", key: usage(CONSUMER, 0xe2) },
  { id: "nextTrack", group: "media", key: usage(CONSUMER, 0xb5) },
  { id: "prevTrack", group: "media", key: usage(CONSUMER, 0xb6) },
  { id: "none", group: "other", key: 0 },
];

const swipeKey = (preset: SwipePreset, os: Os) =>
  typeof preset.key === "number" ? preset.key : preset.key[os];

/** Which swipe preset a binding is, on any OS, or "custom". */
export function swipePresetOf(
  binding: Binding,
  keyPressId: number | undefined
): SwipePresetId | "custom" {
  const preset = SWIPE_PRESETS.find((p) =>
    OSES.some((os) => {
      const key = swipeKey(p, os);
      if (key === 0) return binding.behaviorId === 0;
      return keyPressId !== undefined && sameBinding(binding, key, keyPressId);
    })
  );
  return preset?.id ?? "custom";
}

/** The swipe binding of a preset; shortcuts need the Key Press id. */
export function swipeBinding(
  preset: SwipePreset,
  keyPressId: number | undefined,
  os: Os
): Binding | undefined {
  const key = swipeKey(preset, os);
  if (key === 0) return NO_BINDING;
  if (keyPressId === undefined) return undefined;
  return { behaviorId: keyPressId, param1: key, param2: 0 };
}

/** The preset's keys on an OS, or undefined for presets without keys. */
export function presetKeys(preset: Preset, os: Os): KeyPair | undefined {
  if (!preset.keys) return undefined;
  return Array.isArray(preset.keys) ? preset.keys : preset.keys[os];
}

export const NO_BINDING: Binding = { behaviorId: 0, param1: 0, param2: 0 };

/** A Key Press binding of a usage with implicit modifiers; 0 runs nothing. */
export const keyBinding = (keyPressId: number, usage: number): Binding =>
  usage === 0
    ? NO_BINDING
    : { behaviorId: keyPressId, param1: usage, param2: 0 };

/**
 * Bindings that are all Key Press or nothing, with at least one key: what
 * "choose keys" edits.
 */
export function isKeyBindings(
  bindings: Binding[],
  keyPressId: number | undefined
): boolean {
  return (
    keyPressId !== undefined &&
    bindings.some((b) => b.behaviorId === keyPressId) &&
    bindings.every((b) => b.behaviorId === 0 || b.behaviorId === keyPressId)
  );
}

const sameBinding = (b: Binding, param1: number, keyPressId: number) =>
  param1 === 0
    ? b.behaviorId === 0
    : b.behaviorId === keyPressId && b.param1 === param1;

/** Which preset the stored action is, on any OS, or "custom" for anything else. */
export function presetOf(
  action: EdgeAction,
  keyPressId: number | undefined
): PresetId | "custom" {
  const preset = PRESETS.find((p) => {
    if (p.type !== action.type) return false;
    if (!p.keys) return true;
    if (keyPressId === undefined) return false;
    return OSES.some((os) => {
      const keys = presetKeys(p, os)!;
      return (
        sameBinding(action.up, keys[0], keyPressId) &&
        sameBinding(action.down, keys[1], keyPressId)
      );
    });
  });
  return preset?.id ?? "custom";
}

/** The stored action for a preset; presets with keys need the Key Press id. */
export function applyPreset(
  action: EdgeAction,
  preset: Preset,
  keyPressId: number | undefined,
  os: Os
): EdgeAction | undefined {
  const keys = presetKeys(preset, os);
  if (keys && keyPressId === undefined) return undefined;
  const binding = (param1: number): Binding =>
    keyPressId === undefined || param1 === 0
      ? NO_BINDING
      : { behaviorId: keyPressId, param1, param2: 0 };
  return {
    ...action,
    type: preset.type,
    // Turning an edge into a scroll starts with inertia on.
    inertia: isScroll(action.type) ? action.inertia : isScroll(preset.type),
    up: keys ? binding(keys[0]) : NO_BINDING,
    down: keys ? binding(keys[1]) : NO_BINDING,
  };
}

export function readAction(
  values: Map<string, SettingValue>,
  source: number,
  edge: ActionTarget
): EdgeAction | undefined {
  const bytes = values.get(actionKey(source, edge))?.bytesValue;
  const bindings = hasSwipe(edge) ? 3 : 2;
  if (
    !bytes ||
    bytes.length !== ACTION_HEAD + bindings * BINDING_SIZE ||
    bytes[0] !== ACTION_VERSION
  ) {
    return undefined;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const binding = (index: number): Binding => {
    const at = ACTION_HEAD + index * BINDING_SIZE;
    return index < bindings
      ? {
          behaviorId: view.getUint16(at, true),
          param1: view.getUint32(at + 2, true),
          param2: view.getUint32(at + 6, true),
        }
      : NO_BINDING;
  };
  return {
    type: bytes[1],
    // 0 is an emptied amount field (see isInvalidAction).
    amount: view.getUint16(2, true) || NaN,
    reverse: (bytes[4] & REVERSE) !== 0,
    inertia: (bytes[4] & INERTIA) !== 0,
    up: binding(0),
    down: binding(1),
    swipe: binding(2),
  };
}

export function actionValues(
  source: number,
  edge: ActionTarget,
  action: EdgeAction
): [string, SettingValue][] {
  // Only edges swipe; the circle and the pinch have no swipe binding.
  const bindings = hasSwipe(edge)
    ? [action.up, action.down, action.swipe]
    : [action.up, action.down];
  const bytes = new Uint8Array(ACTION_HEAD + bindings.length * BINDING_SIZE);
  const view = new DataView(bytes.buffer);
  bytes[0] = ACTION_VERSION;
  bytes[1] = action.type;
  // An empty amount is stored as 0, which isInvalidAction rejects.
  view.setUint16(2, Math.max(0, Math.min(0xffff, action.amount || 0)), true);
  bytes[4] = (action.reverse ? REVERSE : 0) | (action.inertia ? INERTIA : 0);
  bindings.forEach((b, i) => {
    const at = ACTION_HEAD + i * BINDING_SIZE;
    view.setUint16(at, b.behaviorId, true);
    view.setUint32(at + 2, b.param1 >>> 0, true);
    view.setUint32(at + 6, b.param2 >>> 0, true);
  });
  return [[actionKey(source, edge), { bytesValue: bytes }]];
}

/** An action value with an amount the firmware must not get. */
export function isInvalidAction(value: SettingValue): boolean {
  const bytes = value.bytesValue;
  if (!bytes || bytes.length < ACTION_HEAD) return false;
  const amount = bytes[2] | (bytes[3] << 8);
  return amount < AMOUNT_MIN || amount > AMOUNT_MAX;
}

/** Pad box for drawing: Rx are columns, Tx are rows, plus an outer margin. */
export function padBox(
  rx: number | undefined,
  tx: number | undefined,
  cell = 24,
  margin = 12
): { width: number; height: number; rx: number; tx: number } {
  const cols = rx && rx > 0 ? rx : 4;
  const rows = tx && tx > 0 ? tx : 10;
  return {
    width: cols * cell + margin * 2,
    height: rows * cell + margin * 2,
    rx: cols,
    tx: rows,
  };
}

export function sameValue(a?: SettingValue, b?: SettingValue): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export type HandleKind = "from" | "to" | "width";

export interface Zone {
  width: number;
  from: number;
  to: number;
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/**
 * The zone value for a handle dragged to (x, y), given as fractions 0..1 of
 * the pad. Range handles follow the position along the edge; the width handle
 * follows the distance inward from the edge.
 */
export function dragValue(
  edge: Edge,
  kind: HandleKind,
  x: number,
  y: number,
  zone: Zone
): number {
  if (kind === "width") {
    const inward = { l: x, r: 1 - x, t: y, b: 1 - y }[edge];
    return clamp(Math.round(inward * 100), WIDTH_MIN, WIDTH_MAX);
  }
  const along = Math.round((isVertical(edge) ? y : x) * 100);
  return kind === "from"
    ? clamp(along, 0, zone.to - 1)
    : clamp(along, zone.from + 1, 100);
}

/** A handle moved by keyboard steps, within the same limits as dragging. */
export function stepValue(kind: HandleKind, delta: number, zone: Zone): number {
  if (kind === "width") return clamp(zone.width + delta, WIDTH_MIN, WIDTH_MAX);
  return kind === "from"
    ? clamp(zone.from + delta, 0, zone.to - 1)
    : clamp(zone.to + delta, zone.from + 1, 100);
}
