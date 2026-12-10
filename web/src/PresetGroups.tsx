import { useId, useState } from "react";
import { PRESET_GROUPS, type PresetGroupId } from "./edgeModel";
import type { Messages } from "./i18n";
import { KEY_CHOICES, usageName } from "./keyNames";
import type { HostOs } from "./preferences";
import { Select } from "./ui";

export interface PresetItem {
  id: string;
  group: PresetGroupId;
  label: string;
  pressed: boolean;
  disabled: boolean;
  onClick: () => void;
}

/** Preset buttons under a heading per kind, in PRESET_GROUPS order. */
export function PresetGroups({
  items,
  t,
}: {
  items: PresetItem[];
  t: Messages;
}) {
  const id = useId();
  return (
    <div className="preset-groups">
      {PRESET_GROUPS.map((group) => {
        const inGroup = items.filter((item) => item.group === group);
        if (inGroup.length === 0) return null;
        return (
          <div
            key={group}
            className="preset-row"
            role="group"
            aria-labelledby={`${id}${group}`}
          >
            <span id={`${id}${group}`} className="preset-row-title">
              {t.presetGroups[group]}
            </span>
            <div className="preset-grid">
              {inGroup.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="preset"
                  aria-pressed={item.pressed}
                  disabled={item.disabled}
                  onClick={item.onClick}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Implicit modifier bits of ZMK's LC(), LS(), LA(), LG() in a usage.
const MODIFIERS = [0x01, 0x02, 0x04, 0x08] as const;
const MODIFIER_SHIFT = 24;

function modifierName(bit: number, os: HostOs): string {
  if (bit === 0x01) return "Ctrl";
  if (bit === 0x02) return "Shift";
  if (bit === 0x04) return os === "mac" ? "Option" : "Alt";
  return os === "mac" ? "Cmd" : os === "windows" ? "Win" : "Super";
}

/**
 * A shortcut: modifiers and one key, as a usage with implicit modifiers.
 * Modifiers picked before the key are kept here until a key is chosen.
 */
export function KeyField({
  id,
  label,
  usage,
  os,
  disabled,
  t,
  onChange,
}: {
  id: string;
  label: string;
  // 0 when no key is set.
  usage: number;
  os: HostOs;
  disabled: boolean;
  t: Messages;
  onChange: (usage: number) => void;
}) {
  const [pendingMods, setPendingMods] = useState(0);
  const key = usage & 0xffffff;
  const mods = key ? (usage >>> MODIFIER_SHIFT) & 0x0f : pendingMods;
  const known = KEY_CHOICES.some((c) => c.usages.includes(key));
  const emit = (nextKey: number, nextMods: number) => {
    setPendingMods(nextMods);
    onChange(nextKey ? (nextMods << MODIFIER_SHIFT) | nextKey : 0);
  };

  return (
    <div className="setting-row binding-row key-field">
      <label htmlFor={id}>{label}</label>
      <div className="key-inputs">
        <div
          className="modifiers"
          role="group"
          aria-label={t.modifiersOf(label)}
        >
          {MODIFIERS.map((bit) => (
            <button
              key={bit}
              type="button"
              className="modifier"
              aria-pressed={(mods & bit) !== 0}
              disabled={disabled}
              onClick={() => emit(key, mods ^ bit)}
            >
              {modifierName(bit, os)}
            </button>
          ))}
        </div>
        <Select
          id={id}
          value={key ? String(key) : ""}
          disabled={disabled}
          onChange={(v) => emit(Number(v), mods)}
          items={[
            { value: "", label: t.chooseKey },
            ...(key !== 0 && !known
              ? [{ value: String(key), label: usageName(key) }]
              : []),
            ...KEY_CHOICES.map((choice) => ({
              group: t.keyGroups[choice.group],
              options: choice.usages.map((u) => ({
                value: String(u),
                label: usageName(u),
              })),
            })),
          ]}
        />
      </div>
    </div>
  );
}
