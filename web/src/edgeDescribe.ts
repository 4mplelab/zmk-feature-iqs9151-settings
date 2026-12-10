import type { Binding, EdgeAction, PresetId } from "./edgeModel";
import type { HostOs } from "./preferences";
import type { Messages } from "./i18n";
import { packedKeysText, usageName } from "./keyNames";
import type { Combo } from "./proto/cormoran/runtime_combo/runtime_combo";
import type { MacroEntry } from "./runtimeLibrary";

// Must match IQS9151_SETTINGS_COMBO_BEHAVIOR_ID in edge_settings.h.
export const COMBO_BEHAVIOR_ID = 0xffff;

export interface DescribeContext {
  macros: MacroEntry[];
  combos: Combo[];
  behaviorNames: Map<number, string>;
  keyPressId?: number;
  macroBehaviorId?: number;
  t: Messages;
}

/** One behavior binding as text, e.g. "Ctrl+C" or "Mouse Key Press 1". */
export function describeBehavior(
  behaviorId: number,
  param1: number,
  ctx: DescribeContext
): string {
  if (ctx.keyPressId !== undefined && behaviorId === ctx.keyPressId) {
    return usageName(param1);
  }
  const name = ctx.behaviorNames.get(behaviorId) ?? `#${behaviorId}`;
  return param1 ? `${name} ${param1}` : name;
}

/** What an edge binding runs, or undefined when it runs nothing. */
export function bindingLabel(
  binding: Binding,
  ctx: DescribeContext
): string | undefined {
  if (binding.behaviorId === 0) return undefined;
  if (binding.behaviorId === COMBO_BEHAVIOR_ID) {
    const combo = ctx.combos.find((c) => c.index === binding.param1);
    return `${ctx.t.combo}: ${combo?.name || `#${binding.param1}`}`;
  }
  if (
    ctx.macroBehaviorId !== undefined &&
    binding.behaviorId === ctx.macroBehaviorId
  ) {
    const macro = ctx.macros.find((m) => m.slot === binding.param1);
    return `${ctx.t.macro}: ${macro?.name || `#${binding.param1}`}`;
  }
  return describeBehavior(binding.behaviorId, binding.param1, ctx);
}

export function comboContents(combo: Combo, ctx: DescribeContext): string {
  const output = combo.behavior
    ? describeBehavior(combo.behavior.behaviorId, combo.behavior.param1, ctx)
    : "-";
  const keys = ctx.t.keyPositions(combo.keyPositions.join(" + "));
  const text = `${keys} → ${output}`;
  return combo.enabled ? text : `${text}（${ctx.t.disabled}）`;
}

export function macroContents(
  macro: MacroEntry,
  ctx: DescribeContext
): string | undefined {
  if (!macro.steps) return undefined;
  const parts = macro.steps.map((step) => {
    if (step.keyTapSequence)
      return packedKeysText(step.keyTapSequence.packedKeys);
    if (step.delay) return ctx.t.waitMs(step.delay.delayMs);
    const binding = step.tap ?? step.down ?? step.up;
    if (!binding) return "?";
    const text = describeBehavior(binding.behaviorId, binding.param1, ctx);
    if (step.down) return `${text} ↓`;
    if (step.up) return `${text} ↑`;
    return text;
  });
  return parts.length > 0 ? parts.join(" → ") : ctx.t.emptyMacro;
}

/** A preset's name; the overview is named after the OS's feature. */
export function presetName(t: Messages, id: PresetId, os: HostOs): string {
  return id === "overview" ? t.overviewNames[os] : t.presets[id];
}

// <select> values: "" for nothing, "m:<slot>" for a macro, "c:<index>" for a
// combo, "x" for any other binding already stored (kept as is).
export function bindingValue(
  binding: EdgeAction["up"],
  ctx: DescribeContext
): string {
  if (binding.behaviorId === 0) return "";
  if (binding.behaviorId === COMBO_BEHAVIOR_ID) return `c:${binding.param1}`;
  if (binding.behaviorId === ctx.macroBehaviorId) return `m:${binding.param1}`;
  return "x";
}
