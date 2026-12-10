import { useState } from "react";
import type { HostOs } from "./preferences";
import {
  ACTION,
  AMOUNT_MAX,
  AMOUNT_MIN,
  DECAY_MAX,
  DECAY_MIN,
  DECAY_STEP,
  NO_BINDING,
  PRESETS,
  applyPreset,
  isKeyBindings,
  isScroll,
  keyBinding,
  presetOf,
  type EdgeAction,
} from "./edgeModel";
import {
  COMBO_BEHAVIOR_ID,
  bindingLabel,
  bindingValue,
  presetName,
  comboContents,
  macroContents,
  type DescribeContext,
} from "./edgeDescribe";
import { inertiaSeconds } from "./gestureSettings";
import { Segmented, Switch } from "./GestureSettingsSection";
import { Select } from "./ui";
import type { Messages } from "./i18n";
import { GestureIcon, type GestureIconKind } from "./GestureIcon";
import { KeyField, PresetGroups, type PresetItem } from "./PresetGroups";

/**
 * What an edge, the circle or the pinch does: presets, a macro or combo,
 * direction, inertia for scrolls and the amount per step.
 */
export function ActionPicker({
  idPrefix,
  action,
  keyPressId,
  os,
  decay,
  decayDirty = false,
  onDecay,
  ctx,
  locked,
  t,
  onAction,
  amountLabel,
  amountUnit,
  upLabel,
  downLabel,
  icon,
}: {
  idPrefix: string;
  action: EdgeAction;
  keyPressId: number | undefined;
  os: HostOs;
  // The shared inertia length; left out where it is set elsewhere.
  decay?: number;
  decayDirty?: boolean;
  onDecay?: (value: number) => void;
  ctx: DescribeContext;
  locked: boolean;
  t: Messages;
  onAction: (action: EdgeAction) => void;
  // Label and unit of the movement per step, by action type.
  amountLabel?: (type: number) => string;
  amountUnit?: string;
  // Custom bindings for the two directions.
  upLabel?: string;
  downLabel?: string;
  // A picture beside the action's title.
  icon?: GestureIconKind;
}) {
  const current = presetOf(action, keyPressId);
  const id = (field: string) => `${idPrefix}${field}`;
  // "Choose keys" or "Macro / Combo" picked here, for this action only.
  const [picked, setPicked] = useState<{
    for: string;
    mode: "keys" | "custom";
  } | null>(null);
  const keys = isKeyBindings([action.up, action.down], keyPressId);
  const mode =
    (picked?.for === idPrefix ? picked.mode : undefined) ??
    (current !== "custom" ? current : keys ? "keys" : "custom");
  // Both start as one-shot bindings: keys keep the keys already set.
  const startBindings = (next: "keys" | "custom") => {
    setPicked({ for: idPrefix, mode: next });
    if (mode === next) return;
    const keep = next === "keys" && keys && !isScroll(action.type);
    onAction({
      ...action,
      type: keep && action.type === ACTION.step ? ACTION.step : ACTION.once,
      up: keep ? action.up : NO_BINDING,
      down: keep ? action.down : NO_BINDING,
    });
  };

  const items: PresetItem[] = PRESETS.map((preset) => {
    const next = applyPreset(action, preset, keyPressId, os);
    return {
      id: preset.id,
      group: preset.group,
      label: presetName(t, preset.id, os),
      pressed: mode === preset.id,
      disabled: locked || !next,
      onClick: () => {
        setPicked(null);
        if (next) onAction(next);
      },
    };
  });
  items.splice(items.length - 1, 0, {
    id: "keys",
    group: "other",
    label: t.chooseKeys,
    pressed: mode === "keys",
    disabled: locked || keyPressId === undefined,
    onClick: () => startBindings("keys"),
  });
  items.splice(items.length - 1, 0, {
    id: "custom",
    group: "other",
    label: t.macroOrCombo,
    pressed: mode === "custom",
    disabled: locked || (ctx.macros.length === 0 && ctx.combos.length === 0),
    onClick: () => startBindings("custom"),
  });

  return (
    <>
      {action && (
        <fieldset className="preset-group">
          <legend className="group-title icon-title">
            {icon && <GestureIcon kind={icon} />}
            {t.action}
          </legend>
          <PresetGroups items={items} t={t} />
          {mode === "custom" && (
            <CustomBindings
              idPrefix={id("")}
              upLabel={upLabel}
              downLabel={downLabel}
              action={action}
              ctx={ctx}
              locked={locked}
              t={t}
              onAction={onAction}
            />
          )}
          {mode === "keys" && keyPressId !== undefined && (
            <div className="custom-bindings">
              <RunSegmented action={action} t={t} onAction={onAction} />
              {(["up", "down"] as const).map((direction) => (
                <KeyField
                  key={direction}
                  id={id(`key-${direction}`)}
                  label={
                    direction === "up"
                      ? (upLabel ?? t.slideUp)
                      : (downLabel ?? t.slideDown)
                  }
                  usage={action[direction].param1}
                  os={os}
                  disabled={locked}
                  t={t}
                  onChange={(usage) =>
                    onAction({
                      ...action,
                      [direction]: keyBinding(keyPressId, usage),
                    })
                  }
                />
              ))}
            </div>
          )}
          <p className="setting-help">{t.presetsOs(t.overviewNames[os])}</p>
          {keyPressId === undefined && (
            <p className="setting-help">{t.presetsNeedUnlock}</p>
          )}
        </fieldset>
      )}
      {action && action.type !== ACTION.none && (
        <div className="group">
          <h3 className="group-title">{t.output}</h3>
          <div className="setting-row">
            <div className="setting-text">
              <label htmlFor={id("rev")}>{t.reverse}</label>
            </div>
            <Switch
              id={id("rev")}
              checked={action.reverse}
              disabled={locked}
              onChange={(reverse) => onAction({ ...action, reverse })}
            />
          </div>
          {isScroll(action.type) && (
            <div className="setting-row">
              <div className="setting-text">
                <label htmlFor={id("inertia")}>{t.inertia}</label>
                <div className="setting-help">{t.inertiaHelp}</div>
              </div>
              <Switch
                id={id("inertia")}
                checked={action.inertia}
                disabled={locked}
                onChange={(inertia) => onAction({ ...action, inertia })}
              />
            </div>
          )}
          {isScroll(action.type) &&
            action.inertia &&
            decay !== undefined &&
            onDecay && (
              <div className="setting-row speed-row">
                <div className="speed-head">
                  <label htmlFor={id("decay")}>{t.inertiaLength}</label>
                  <span
                    className={decayDirty ? "speed-value dirty" : "speed-value"}
                  >
                    {t.inertiaSeconds(inertiaSeconds(decay))}
                  </span>
                </div>
                <input
                  id={id("decay")}
                  type="range"
                  min={DECAY_MIN}
                  max={DECAY_MAX}
                  step={DECAY_STEP}
                  value={decay}
                  disabled={locked}
                  aria-valuetext={t.inertiaSeconds(inertiaSeconds(decay))}
                  onChange={(e) => onDecay(e.target.valueAsNumber)}
                />
                <div className="speed-scale" aria-hidden="true">
                  <span>{t.inertiaShort}</span>
                  <span>{t.inertiaLong}</span>
                </div>
              </div>
            )}
          {action.type !== ACTION.once && (
            <NumberRow
              id={id("amount")}
              label={
                amountLabel?.(action.type) ??
                (action.type === ACTION.step ? t.stepAmount : t.scrollAmount)
              }
              unit={amountUnit ?? t.counts}
              value={action.amount}
              min={AMOUNT_MIN}
              max={AMOUNT_MAX}
              disabled={locked}
              onChange={(amount) => onAction({ ...action, amount })}
            />
          )}
        </div>
      )}
    </>
  );
}

function CustomBindings({
  idPrefix,
  upLabel,
  downLabel,
  action,
  ctx,
  locked,
  t,
  onAction,
}: {
  idPrefix: string;
  upLabel?: string;
  downLabel?: string;
  action: EdgeAction;
  ctx: DescribeContext;
  locked: boolean;
  t: Messages;
  onAction: (action: EdgeAction) => void;
}) {
  const choose = (direction: "up" | "down", value: string) => {
    const [kind, index] = value.split(":");
    const binding =
      kind === "m" && ctx.macroBehaviorId !== undefined
        ? { behaviorId: ctx.macroBehaviorId, param1: Number(index), param2: 0 }
        : kind === "c"
          ? { behaviorId: COMBO_BEHAVIOR_ID, param1: Number(index), param2: 0 }
          : { behaviorId: 0, param1: 0, param2: 0 };
    onAction({ ...action, [direction]: binding });
  };

  const contents = (binding: EdgeAction["up"]): string | undefined => {
    if (binding.behaviorId === COMBO_BEHAVIOR_ID) {
      const combo = ctx.combos.find((c) => c.index === binding.param1);
      return combo && comboContents(combo, ctx);
    }
    if (
      binding.behaviorId !== 0 &&
      binding.behaviorId === ctx.macroBehaviorId
    ) {
      const macro = ctx.macros.find((m) => m.slot === binding.param1);
      return macro && macroContents(macro, ctx);
    }
    return undefined;
  };

  return (
    <div className="custom-bindings">
      <RunSegmented action={action} t={t} onAction={onAction} />
      {(["up", "down"] as const).map((direction) => {
        const binding = action[direction];
        const value = bindingValue(binding, ctx);
        const selectId = `${idPrefix}${direction}`;
        const detail = contents(binding);
        return (
          <div className="setting-row binding-row" key={direction}>
            <label htmlFor={selectId}>
              {direction === "up"
                ? (upLabel ?? t.slideUp)
                : (downLabel ?? t.slideDown)}
            </label>
            <Select
              id={selectId}
              value={value}
              disabled={locked}
              onChange={(v) => choose(direction, v)}
              items={[
                { value: "", label: t.nothing },
                ...(value === "x"
                  ? [{ value: "x", label: bindingLabel(binding, ctx) }]
                  : []),
                {
                  group: t.macro,
                  options: ctx.macros.map((m) => ({
                    value: `m:${m.slot}`,
                    label: m.name || `#${m.slot}`,
                    disabled: ctx.macroBehaviorId === undefined,
                  })),
                },
                {
                  group: t.combo,
                  options: ctx.combos.map((c) => ({
                    value: `c:${c.index}`,
                    label: c.name || `#${c.index}`,
                  })),
                },
              ]}
            />
            {detail && (
              <div className="setting-help binding-detail">{detail}</div>
            )}
          </div>
        );
      })}
      {ctx.macros.length > 0 && ctx.macroBehaviorId === undefined && (
        <p className="setting-help">{t.macrosNeedUnlock}</p>
      )}
    </div>
  );
}

/** Whether custom bindings run once per touch or every step of the slide. */
function RunSegmented({
  action,
  t,
  onAction,
}: {
  action: EdgeAction;
  t: Messages;
  onAction: (action: EdgeAction) => void;
}) {
  return (
    <Segmented
      options={[
        { value: String(ACTION.once), label: t.runOnce },
        { value: String(ACTION.step), label: t.runStep },
      ]}
      value={String(action.type)}
      onChange={(v) => onAction({ ...action, type: Number(v) })}
    />
  );
}

export function NumberRow({
  id,
  label,
  help,
  unit,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  help?: string;
  unit: string;
  value: number | undefined;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  if (value === undefined) return null;
  const invalid = !Number.isInteger(value) || value < min || value > max;
  return (
    <div className="setting-row">
      <div className="setting-text">
        <label htmlFor={id}>{label}</label>
        {help && <div className="setting-help">{help}</div>}
      </div>
      <div className="number-field">
        <input
          id={id}
          type="number"
          min={min}
          max={max}
          aria-invalid={invalid}
          value={Number.isNaN(value) ? "" : String(value)}
          disabled={disabled}
          onChange={(e) => onChange(e.target.valueAsNumber)}
        />
        <span className="unit">{unit}</span>
      </div>
    </div>
  );
}
