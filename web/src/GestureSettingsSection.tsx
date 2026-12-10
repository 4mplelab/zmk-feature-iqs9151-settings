import { Fragment, useCallback, useContext, useEffect, useState } from "react";
import {
  ZMKAppContext,
  useCustomSubsystem,
  useStudioLockState,
} from "@cormoran/zmk-studio-react-hook";

import {
  GESTURE_FIELDS,
  DECAY_MAX,
  DECAY_MIN,
  DECAY_STEP,
  GESTURE_GROUPS,
  PINCH,
  inertiaSeconds,
  VALUE_MAX,
  VALUE_MIN,
  changedKeys,
  groupBySource,
  isCentral,
  isValidValue,
  missingRequirement,
  toSettingValue,
  type GestureField,
  type GestureKey,
  type GestureValues,
} from "./gestureSettings";
import {
  Request as ModuleRequest,
  Response as ModuleResponse,
} from "./proto/simplelab/iqs9151-settings/iqs9151_settings";
import { useMessages, type Messages } from "./i18n";
import { SaveBar } from "./saveBar";
import { useSaveSlot } from "./saveSlot";
import {
  useCustomSettings,
  useLivePreview,
  valuesBySource,
  type SettingEntry,
} from "./useCustomSettings";
import type { CentralPosition, HostOs } from "./preferences";
import type { SettingValue } from "./proto/cormoran/zmk/custom_settings/custom_settings";
import {
  OSES,
  actionValues,
  isInvalidAction,
  readAction,
  sameValue,
  type EdgeAction,
} from "./edgeModel";
import { ActionPicker } from "./ActionPicker";
import { GestureIcon } from "./GestureIcon";
import {
  KEY_PRESS_NAME,
  RUNTIME_MACRO_NAME,
  behaviorIdByName,
  listBehaviorNames,
} from "./behaviors";
import type { DescribeContext } from "./edgeDescribe";
import { useRuntimeLibrary, type Library } from "./runtimeLibrary";
import { Switch } from "./ui";

// Circle and pinch actions are stored on the central (source 0) for every
// source, like edge actions: act_<source>c and act_<source>p.
const ACTION_HOST = 0;
const isGestureActionKey = (key: string) => /^act_\d+[cp]$/.test(key);

function actionChanges(
  saved: Map<string, SettingValue>,
  edited: Map<string, SettingValue>
): [string, SettingValue][] {
  return [...edited].filter(
    ([key, value]) => !sameValue(saved.get(key), value)
  );
}

interface Side {
  saved: GestureValues;
  edited: GestureValues;
  // Cursor speed x10, from this module's RPC; undefined when the firmware has
  // no speed for the half.
  savedSpeed?: number;
  editedSpeed?: number;
}

interface SpeedRange {
  min: number;
  max: number;
}

function sideChangeCount(side: Side): number {
  return (
    changedKeys(side.saved, side.edited).length +
    (side.editedSpeed !== side.savedSpeed ? 1 : 0)
  );
}

type Status = { kind: "saved" } | { kind: "error"; message: string } | null;

const REQUIREMENT_MESSAGE: Partial<
  Record<
    GestureKey,
    | "requiresTap"
    | "requiresTwoFingerTap"
    | "requiresTapdrag"
    | "requiresInertia"
    | "requiresScroll"
    | "requiresScrollInertia"
    | "requiresCircle"
    | "requiresPinch"
  >
> = {
  "1f_tap": "requiresTap",
  "2f_tap": "requiresTwoFingerTap",
  "1f_tapdrag": "requiresTapdrag",
  "1f_inertia": "requiresInertia",
  "2f_scroll": "requiresScroll",
  "2f_inertia": "requiresScrollInertia",
  "1f_circle": "requiresCircle",
  "2f_pinch": "requiresPinch",
};

export function GestureSettingsSection({
  moduleSubsystemIdentifier,
  centralPosition,
  onCentralPositionChange,
  os,
  onOsChange,
}: {
  moduleSubsystemIdentifier: string;
  centralPosition: CentralPosition;
  onCentralPositionChange: (position: CentralPosition) => void;
  os: HostOs;
  onOsChange: (os: HostOs) => void;
}) {
  const t = useMessages();
  const zmkApp = useContext(ZMKAppContext);
  const settings = useCustomSettings(moduleSubsystemIdentifier);
  const { ready, moduleIndex } = settings;
  const moduleRpc = useCustomSubsystem(moduleSubsystemIdentifier, {
    encode: (r: ModuleRequest) =>
      ModuleRequest.encode(ModuleRequest.create(r)).finish(),
    decode: ModuleResponse.decode,
  });
  const { locked } = useStudioLockState();
  const [sides, setSides] = useState<Map<number, Side>>(new Map());
  const [linked, setLinked] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [speedRange, setSpeedRange] = useState<SpeedRange>({ min: 2, max: 50 });
  const [savedActions, setSavedActions] = useState<Map<string, SettingValue>>(
    new Map()
  );
  const [editedActions, setEditedActions] = useState<Map<string, SettingValue>>(
    new Map()
  );
  const runtime = useRuntimeLibrary();
  const [library, setLibrary] = useState<Library>({ macros: [], combos: [] });
  const [behaviorNames, setBehaviorNames] = useState<Map<number, string>>(
    new Map()
  );

  // Edits apply on the keyboard right away; saving keeps them after a reboot.
  const previewEntries = [
    ...[...sides].flatMap(([source, side]) =>
      gestureEntries(source, side.edited)
    ),
    ...actionEntries(editedActions),
  ];
  const preview = useLivePreview(
    settings.write,
    previewEntries,
    !locked && sides.size > 0,
    (message) => setStatus({ kind: "error", message })
  );

  const load = useCallback(async () => {
    if (moduleIndex === undefined) return;
    setIsLoading(true);
    setLoadError(null);
    setStatus(null);
    try {
      const listed = await settings.list();
      const grouped = groupBySource(listed, moduleIndex);
      const actions = new Map(
        [
          ...(valuesBySource(listed, moduleIndex).get(ACTION_HOST) ?? []),
        ].filter(([key]) => isGestureActionKey(key))
      );
      // Firmware without the cursor speed RPC answers with an error; the
      // speed row is then left out.
      const speedResp = await moduleRpc
        .call({ getPointerSpeed: {} })
        .catch(() => null);
      const speeds = new Map(
        (speedResp?.pointerSpeed?.speeds ?? []).map((s) => [
          s.source,
          s.scaleX10,
        ])
      );
      if (speedResp?.pointerSpeed) {
        setSpeedRange({
          min: speedResp.pointerSpeed.minX10,
          max: speedResp.pointerSpeed.maxX10,
        });
      }
      const next = new Map<number, Side>();
      for (const [source, values] of [...grouped].sort((a, b) => a[0] - b[0])) {
        const speed = speeds.get(source);
        next.set(source, {
          saved: values,
          edited: values,
          savedSpeed: speed,
          editedSpeed: speed,
        });
      }
      setSides(next);
      setSavedActions(actions);
      setEditedActions(new Map(actions));
      preview.sync([
        ...[...next].flatMap(([source, side]) =>
          gestureEntries(source, side.saved)
        ),
        ...actionEntries(actions),
      ]);
      setLibrary(await runtime.load());
      const connection = zmkApp?.state.connection;
      if (connection) {
        setBehaviorNames(await listBehaviorNames(connection));
      }
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setIsLoading(false);
    }
  }, [settings, moduleIndex, moduleRpc, preview, runtime, zmkApp]);

  // Reload whenever the device becomes reachable; this follows the device
  // connection and lock state, so the setState inside load() is intended.
  // `load` is left out of the deps: the hook's `call` changes identity on
  // every render, and reloading then would discard unsaved edits.
  useEffect(() => {
    if (ready && moduleIndex !== undefined && !locked) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, moduleIndex, locked]);

  const edit = (source: number, key: GestureKey, value: boolean | number) => {
    setStatus(null);
    setSides((prev) => {
      const next = new Map(prev);
      for (const [s, side] of prev) {
        if (s === source || linked) {
          next.set(s, { ...side, edited: { ...side.edited, [key]: value } });
        }
      }
      return next;
    });
  };

  const editAction = (
    source: number,
    target: "c" | "p",
    action: EdgeAction
  ) => {
    setStatus(null);
    setEditedActions((prev) => {
      const next = new Map(prev);
      for (const s of sides.keys()) {
        if (s === source || linked) {
          for (const [key, value] of actionValues(s, target, action)) {
            next.set(key, value);
          }
        }
      }
      return next;
    });
  };

  const editSpeed = (source: number, value: number) => {
    setStatus(null);
    setSides((prev) => {
      const next = new Map(prev);
      for (const [s, side] of prev) {
        if ((s === source || linked) && side.savedSpeed !== undefined) {
          next.set(s, { ...side, editedSpeed: value });
        }
      }
      return next;
    });
  };

  const changes = [...sides].map(
    ([source, side]) => [source, changedKeys(side.saved, side.edited)] as const
  );
  const pendingActions = actionChanges(savedActions, editedActions);
  const changeCount =
    [...sides.values()].reduce((sum, side) => sum + sideChangeCount(side), 0) +
    pendingActions.length;
  const invalid =
    [...sides.values()].some((side) =>
      GESTURE_FIELDS.some(
        (field) =>
          side.edited[field.key] !== undefined &&
          !isValidValue(field, side.edited[field.key])
      )
    ) || [...editedActions.values()].some(isInvalidAction);

  const save = async (): Promise<string | undefined> => {
    if (moduleIndex === undefined) return "Unknown subsystem";
    setIsLoading(true);
    try {
      for (const [source, keys] of changes) {
        const side = sides.get(source)!;
        if (sideChangeCount(side) === 0) continue;
        for (const key of keys) {
          const field = GESTURE_FIELDS.find((f) => f.key === key)!;
          await settings.write(
            key,
            source,
            toSettingValue(field, side.edited[key] as boolean | number)
          );
        }
        preview.sync(previewEntries);
        if (
          side.editedSpeed !== undefined &&
          side.editedSpeed !== side.savedSpeed
        ) {
          const resp = await moduleRpc.call({
            setPointerSpeed: { source, scaleX10: side.editedSpeed },
          });
          if (!resp?.pointerSpeed) {
            throw new Error(resp?.error?.message || "pointer speed");
          }
        }
        setSides((prev) =>
          new Map(prev).set(source, {
            ...side,
            saved: side.edited,
            savedSpeed: side.editedSpeed,
          })
        );
      }
      for (const [key, value] of pendingActions) {
        await settings.write(key, ACTION_HOST, value);
      }
      preview.sync(previewEntries);
      setSavedActions(new Map(editedActions));
      setStatus({ kind: "saved" });
      return undefined;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Unknown error";
      setStatus({ kind: "error", message });
      return message;
    } finally {
      setIsLoading(false);
    }
  };

  const revert = () => {
    setStatus(null);
    setEditedActions(new Map(savedActions));
    setSides(
      (prev) =>
        new Map(
          [...prev].map(([source, side]) => [
            source,
            { ...side, edited: side.saved, editedSpeed: side.savedSpeed },
          ])
        )
    );
  };

  const shared = useSaveSlot(
    "gestures",
    { count: changeCount, busy: isLoading, blocked: locked || invalid },
    { save, revert }
  );

  if (!zmkApp) return null;

  // runtime-macro reports &kp without unlocking; otherwise use the behaviors.
  const keyPressId =
    library.keyPressId || behaviorIdByName(behaviorNames, KEY_PRESS_NAME);
  const ctx: DescribeContext = {
    macros: library.macros,
    combos: library.combos,
    behaviorNames,
    keyPressId,
    macroBehaviorId: behaviorIdByName(behaviorNames, RUNTIME_MACRO_NAME),
    t,
  };

  // The circle or pinch action of a half, below the setting that turns it on.
  const actionPicker = (
    source: number,
    values: GestureValues,
    fieldKey: GestureKey
  ) => {
    const target =
      fieldKey === "1f_circle_ms"
        ? "c"
        : fieldKey === "2f_pinch_start"
          ? "p"
          : undefined;
    if (!target) return null;
    const on =
      target === "c"
        ? values["1f_circle"] === true
        : values["2f_pinch"] === PINCH.action;
    const action = readAction(editedActions, source, target);
    if (target === "p" && values["2f_pinch"] === PINCH.wheel) {
      return <p className="setting-help nested-note">{t.pinchWheelNote}</p>;
    }
    if (!on || !action) return null;
    const circle = target === "c";
    return (
      <div className="nested-action">
        <ActionPicker
          idPrefix={`gesture-${source}-${target}-`}
          action={action}
          keyPressId={keyPressId}
          os={os}
          ctx={ctx}
          locked={locked}
          t={t}
          onAction={(next) => editAction(source, target, next)}
          amountLabel={() => (circle ? t.circleStep : t.pinchStep)}
          amountUnit={circle ? t.degrees : t.counts}
          upLabel={circle ? t.counterClockwise : t.spread}
          downLabel={circle ? t.clockwise : t.close}
        />
      </div>
    );
  };

  if (!settings.available || moduleIndex === undefined) {
    return (
      <section className="panel notice-panel">
        <h1 className="page-title">{t.gestures}</h1>
        <p className="message warning">{t.missingFirmware}</p>
      </section>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t.gestures}</h1>
          <p className="page-lead">{t.gesturesLead}</p>
        </div>
        <div className="page-tools">
          <div
            role="group"
            aria-label={t.centralPosition}
            className="tool-label central-position"
          >
            <span>{t.centralPosition}</span>
            <Segmented
              options={[
                { value: "left", label: t.left },
                { value: "right", label: t.right },
              ]}
              value={centralPosition}
              onChange={(v) => onCentralPositionChange(v as CentralPosition)}
            />
          </div>
          <div
            role="group"
            aria-label={t.hostOs}
            className="tool-label host-os"
          >
            <span>{t.hostOs}</span>
            <Segmented
              options={OSES.map((value) => ({
                value,
                label: t.osNames[value],
              }))}
              value={os}
              onChange={(v) => onOsChange(v as HostOs)}
            />
          </div>
          <label className="tool-label">
            <span>{t.sameValues}</span>
            <Switch checked={linked} onChange={setLinked} />
          </label>
          <button
            type="button"
            className="btn"
            disabled={isLoading || locked}
            onClick={() => void load()}
          >
            {isLoading ? t.loading : t.reload}
          </button>
        </div>
      </div>

      {locked && <p className="message warning">{t.locked}</p>}
      {loadError && <p className="message error">{t.failed(loadError)}</p>}
      {!isLoading && !loadError && sides.size === 0 && (
        <p className="message">{t.noSettings}</p>
      )}

      <div className="halves" data-central={centralPosition}>
        {[...sides].map(([source, side]) => {
          const count = sideChangeCount(side);
          const titleId = `half-${source}-title`;
          return (
            <section
              className="half gesture-half"
              key={source}
              data-half={isCentral(source) ? "central" : "peripheral"}
              aria-labelledby={titleId}
            >
              <div className="half-title">
                <div className="half-name">
                  <h2 id={titleId}>
                    {isCentral(source) ? t.central : t.peripheral(source)}
                  </h2>
                  {isCentral(source) && (
                    <span className="chip">{t.connected}</span>
                  )}
                </div>
                <span className={count > 0 ? "half-state dirty" : "half-state"}>
                  {count > 0 ? `● ${t.unsavedCount(count)}` : t.saved}
                </span>
              </div>
              {GESTURE_GROUPS.map((group) => (
                <section
                  key={group.title}
                  className="panel group group-card"
                  aria-labelledby={`${titleId}-${group.title}`}
                >
                  <h3 id={`${titleId}-${group.title}`} className="card-title">
                    {t[group.title]}
                  </h3>
                  {group.blocks.map((block) => (
                    <div className="setting-block" key={block[0].key}>
                      {block.map((field) => (
                        <Fragment key={field.key}>
                          <SettingRow
                            id={`gesture-${source}-${field.key}`}
                            field={field}
                            values={side.edited}
                            dirty={
                              side.edited[field.key] !== side.saved[field.key]
                            }
                            locked={locked}
                            t={t}
                            onChange={(value) => edit(source, field.key, value)}
                          />
                          {field.key === "1f_pointer" &&
                            side.editedSpeed !== undefined && (
                              <SpeedRow
                                id={`gesture-${source}-pointer_speed`}
                                value={side.editedSpeed}
                                range={speedRange}
                                dirty={side.editedSpeed !== side.savedSpeed}
                                locked={locked}
                                t={t}
                                onChange={(value) => editSpeed(source, value)}
                              />
                            )}
                          {actionPicker(source, side.edited, field.key)}
                        </Fragment>
                      ))}
                    </div>
                  ))}
                </section>
              ))}
            </section>
          );
        })}
      </div>

      {shared ? (
        status?.kind === "error" && (
          <p className="message error">{t.failed(status.message)}</p>
        )
      ) : (
        <SaveBar
          count={changeCount}
          status={status}
          busy={isLoading}
          blocked={locked || invalid}
          onSave={() => void save()}
          onRevert={revert}
        />
      )}
    </>
  );
}

function SettingRow({
  id,
  field,
  values,
  dirty,
  locked,
  t,
  onChange,
}: {
  id: string;
  field: GestureField;
  values: GestureValues;
  dirty: boolean;
  locked: boolean;
  t: Messages;
  onChange: (value: boolean | number) => void;
}) {
  const value = values[field.key];
  if (value === undefined) return null;

  const missing = missingRequirement(field, values);
  const disabled = locked || missing !== undefined;
  // Only switches explain why they are off; dimmed numbers follow them.
  const requirement =
    (field.kind === "bool" || field.kind === "pinch") &&
    missing &&
    REQUIREMENT_MESSAGE[missing];

  if (field.kind === "decay") {
    return (
      <div
        className={[
          "setting-row",
          "speed-row",
          field.nested ? "nested" : "",
          missing ? "inactive" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <div className="speed-head">
          <label htmlFor={id}>{t[field.key]}</label>
          <span className={dirty ? "speed-value dirty" : "speed-value"}>
            {t.inertiaSeconds(inertiaSeconds(Number(value)))}
          </span>
        </div>
        <input
          id={id}
          type="range"
          aria-valuetext={t.inertiaSeconds(inertiaSeconds(Number(value)))}
          min={DECAY_MIN}
          max={DECAY_MAX}
          step={DECAY_STEP}
          value={Number(value)}
          className={dirty ? "dirty" : undefined}
          disabled={disabled}
          onChange={(e) => onChange(e.target.valueAsNumber)}
        />
        <div className="speed-scale" aria-hidden="true">
          <span>{t.inertiaShort}</span>
          <span>{t.inertiaLong}</span>
        </div>
      </div>
    );
  }
  const help = requirement ? t[requirement] : field.help && t[field.help];
  const className = [
    "setting-row",
    field.nested ? "nested" : "",
    missing ? "inactive" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className}>
      <div className="setting-lead">
        {!field.nested && <GestureIcon kind={field.icon} />}
        <div className="setting-text">
          <label htmlFor={id}>{t[field.key]}</label>
          {help && <div className="setting-help">{help}</div>}
        </div>
      </div>
      {field.kind === "bool" ? (
        <Switch
          id={id}
          checked={value === true}
          disabled={disabled}
          onChange={onChange}
        />
      ) : field.kind === "pinch" ? (
        <Switch
          id={id}
          checked={value !== PINCH.off}
          disabled={disabled}
          onChange={(on) => onChange(on ? PINCH.action : PINCH.off)}
        />
      ) : (
        <div className="number-field">
          <input
            id={id}
            type="number"
            min={field.min ?? VALUE_MIN}
            max={field.max ?? VALUE_MAX}
            className={dirty ? "dirty" : undefined}
            aria-invalid={!isValidValue(field, value)}
            value={Number.isNaN(value) ? "" : String(value)}
            disabled={disabled}
            onChange={(e) => onChange(e.target.valueAsNumber)}
          />
          <span className="unit">{field.unit && t[field.unit]}</span>
        </div>
      )}
    </div>
  );
}

// Circle and pinch actions, as settings to send to the central.
function actionEntries(actions: Map<string, SettingValue>): SettingEntry[] {
  return [...actions]
    .filter(([, value]) => !isInvalidAction(value))
    .map(([key, value]) => [ACTION_HOST, key, value] as const);
}

// The valid edited values of one half, as settings to send.
function gestureEntries(source: number, values: GestureValues): SettingEntry[] {
  return GESTURE_FIELDS.filter(
    (field) =>
      values[field.key] !== undefined && isValidValue(field, values[field.key])
  ).map(
    (field) =>
      [
        source,
        field.key,
        toSettingValue(field, values[field.key] as boolean | number),
      ] as const
  );
}

const formatSpeed = (x10: number) => `${(x10 / 10).toFixed(1)}×`;

function SpeedRow({
  id,
  value,
  range,
  dirty,
  locked,
  t,
  onChange,
}: {
  id: string;
  value: number;
  range: SpeedRange;
  dirty: boolean;
  locked: boolean;
  t: Messages;
  onChange: (value: number) => void;
}) {
  return (
    <div className="setting-row speed-row">
      <div className="speed-head">
        <label htmlFor={id}>{t.pointerSpeed}</label>
        <span className={dirty ? "speed-value dirty" : "speed-value"}>
          {formatSpeed(value)}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={range.min}
        max={range.max}
        step={1}
        value={value}
        disabled={locked}
        aria-valuetext={formatSpeed(value)}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
      <div className="speed-scale" aria-hidden="true">
        <span>{formatSpeed(range.min)}</span>
        <span>{formatSpeed(range.max)}</span>
      </div>
    </div>
  );
}

export { Switch };

export function Segmented({
  options,
  value,
  onChange,
}: {
  options: { value: string; label: string }[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="segmented">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
