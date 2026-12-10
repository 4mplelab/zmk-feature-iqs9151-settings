// Readable names for ZMK HID usages (&kp parameters), to show what a macro or
// combo does. Unknown usages fall back to hex.

const MODIFIERS: [number, string][] = [
  [0x01, "Ctrl"],
  [0x02, "Shift"],
  [0x04, "Alt"],
  [0x08, "GUI"],
  [0x10, "RCtrl"],
  [0x20, "RShift"],
  [0x40, "RAlt"],
  [0x80, "RGUI"],
];

const KEYBOARD: Record<number, string> = {
  0x28: "Enter",
  0x29: "Esc",
  0x2a: "Backspace",
  0x2b: "Tab",
  0x2c: "Space",
  0x2d: "-",
  0x2e: "=",
  0x2f: "[",
  0x30: "]",
  0x31: "\\",
  0x33: ";",
  0x34: "'",
  0x35: "`",
  0x36: ",",
  0x37: ".",
  0x38: "/",
  0x39: "Caps Lock",
  0x46: "Print Screen",
  0x49: "Insert",
  0x4a: "Home",
  0x4b: "Page Up",
  0x4c: "Delete",
  0x4d: "End",
  0x4e: "Page Down",
  0x4f: "→",
  0x50: "←",
  0x51: "↓",
  0x52: "↑",
  0xe0: "Ctrl",
  0xe1: "Shift",
  0xe2: "Alt",
  0xe3: "GUI",
  0xe4: "RCtrl",
  0xe5: "RShift",
  0xe6: "RAlt",
  0xe7: "RGUI",
};

const CONSUMER: Record<number, string> = {
  0xb5: "Next Track",
  0xb6: "Previous Track",
  0xcd: "Play/Pause",
  0xe2: "Mute",
  0xe9: "Volume Up",
  0xea: "Volume Down",
  0x6f: "Brightness Up",
  0x70: "Brightness Down",
  0x224: "Back",
  0x225: "Forward",
};

function keyboardName(id: number): string | undefined {
  if (id >= 0x04 && id <= 0x1d) return String.fromCharCode(65 + id - 0x04);
  if (id >= 0x1e && id <= 0x26) return String(id - 0x1d);
  if (id === 0x27) return "0";
  if (id >= 0x3a && id <= 0x45) return `F${id - 0x39}`;
  if (id >= 0x68 && id <= 0x73) return `F${id - 0x68 + 13}`;
  return KEYBOARD[id];
}

/** Name of a ZMK_HID_USAGE value with implicit modifiers, e.g. "Ctrl+C". */
export function usageName(usage: number): string {
  const mods = (usage >>> 24) & 0xff;
  const page = (usage >>> 16) & 0xff;
  const id = usage & 0xffff;
  const base =
    page === 0x07 ? keyboardName(id) : page === 0x0c ? CONSUMER[id] : undefined;
  const name = base ?? `0x${(usage & 0xffffff).toString(16)}`;
  const prefix = MODIFIERS.filter(([bit]) => mods & bit).map(([, n]) => n);
  return [...prefix, name].join("+");
}

/** Text of runtime-macro packed key taps: bit 7 is left shift, bits 0-6 the usage. */
export function packedKeysText(packed: Uint8Array): string {
  return Array.from(packed)
    .map((byte) => {
      const shift = (byte & 0x80) !== 0;
      const id = byte & 0x7f;
      const name = keyboardName(id) ?? `0x${id.toString(16)}`;
      if (id >= 0x04 && id <= 0x1d) return shift ? name : name.toLowerCase();
      if (id === 0x2c) return " ";
      if (name.length === 1) return shift ? `Shift+${name}` : name;
      return shift ? `[Shift+${name}]` : `[${name}]`;
    })
    .join("");
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const kb = (id: number) => 0x070000 + id;
const consumer = (id: number) => 0x0c0000 + id;

export type KeyChoiceGroup =
  | "letters"
  | "digits"
  | "function"
  | "navigation"
  | "editing"
  | "symbols"
  | "media";

/** Keys to pick for a shortcut, as usages without modifiers. */
export const KEY_CHOICES: { group: KeyChoiceGroup; usages: number[] }[] = [
  { group: "letters", usages: range(0x04, 0x1d).map(kb) },
  { group: "digits", usages: range(0x1e, 0x27).map(kb) },
  {
    group: "function",
    usages: [...range(0x3a, 0x45), ...range(0x68, 0x73)].map(kb),
  },
  {
    group: "navigation",
    usages: [0x52, 0x51, 0x50, 0x4f, 0x4a, 0x4d, 0x4b, 0x4e].map(kb),
  },
  {
    group: "editing",
    usages: [0x28, 0x29, 0x2b, 0x2c, 0x2a, 0x4c, 0x49, 0x46].map(kb),
  },
  {
    group: "symbols",
    usages: [
      0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38,
    ].map(kb),
  },
  {
    group: "media",
    usages: [0xcd, 0xe2, 0xe9, 0xea, 0xb5, 0xb6, 0x6f, 0x70, 0x224, 0x225].map(
      consumer
    ),
  },
];
