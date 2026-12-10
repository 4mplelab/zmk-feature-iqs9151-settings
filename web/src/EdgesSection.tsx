import {
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  ZMKAppContext,
  useStudioLockState,
} from "@cormoran/zmk-studio-react-hook";
import type { SettingValue } from "./proto/cormoran/zmk/custom_settings/custom_settings";
import {
  ACTION,
  DECAY_KEY,
  EDGES,
  PAD_KEYS,
  OSES,
  START_MAX,
  START_MIN,
  SWIPE_DIST_KEY,
  SWIPE_DIST_MAX,
  SWIPE_DIST_MIN,
  SWIPE_PRESETS,
  NO_BINDING,
  WIDTH_MAX,
  WIDTH_MIN,
  actionValues,
  keyBinding,
  dragValue,
  stepValue,
  swipeBinding,
  swipePresetOf,
  isVertical,
  startKey,
  padBox,
  presetOf,
  isInvalidAction,
  readAction,
  sameValue,
  zoneKey,
  type Edge,
  type EdgeAction,
  type HandleKind,
  type Zone,
} from "./edgeModel";
import {
  KEY_PRESS_NAME,
  RUNTIME_MACRO_NAME,
  behaviorIdByName,
  listBehaviorNames,
} from "./behaviors";
import {
  COMBO_BEHAVIOR_ID,
  bindingLabel,
  bindingValue,
  presetName,
  type DescribeContext,
} from "./edgeDescribe";
import { useRuntimeLibrary, type Library } from "./runtimeLibrary";
import { isCentral } from "./gestureSettings";
import { useMessages, type Messages } from "./i18n";
import { SaveBar } from "./saveBar";
import { useSaveSlot } from "./saveSlot";
import { Segmented, Switch } from "./GestureSettingsSection";
import { Select } from "./ui";
import { ActionPicker, NumberRow } from "./ActionPicker";
import { GestureIcon } from "./GestureIcon";
import { KeyField, PresetGroups, type PresetItem } from "./PresetGroups";
import type { CentralPosition, HostOs } from "./preferences";
import {
  useCustomSettings,
  useLivePreview,
  valuesBySource,
  type SettingEntry,
} from "./useCustomSettings";
import { useScrollingEdgeCard } from "./parentBridge";

type Values = Map<number, Map<string, SettingValue>>;
type Selection = { source: number; edge: Edge } | null;
type Status = { kind: "saved" } | { kind: "error"; message: string } | null;

// Actions are stored on the central (source 0) for every source.
const ACTION_HOST = 0;

const cloneValues = (values: Values): Values =>
  new Map([...values].map(([s, v]) => [s, new Map(v)]));

function changes(
  saved: Values,
  edited: Values
): [number, string, SettingValue][] {
  const result: [number, string, SettingValue][] = [];
  for (const [source, values] of edited) {
    for (const [key, value] of values) {
      if (!sameValue(saved.get(source)?.get(key), value)) {
        result.push([source, key, value]);
      }
    }
  }
  return result;
}

/** A swipe preset's name; the overview is named after the OS's feature. */
function swipePresetName(
  t: Messages,
  id: Exclude<ReturnType<typeof swipePresetOf>, "custom">,
  os: HostOs
): string {
  return id === "overview" ? t.overviewNames[os] : t.swipePresets[id];
}

export function EdgesSection({
  moduleSubsystemIdentifier,
  centralPosition,
  onCentralPositionChange,
  os,
  onOsChange,
  readOnly = false,
}: {
  readOnly?: boolean;
  moduleSubsystemIdentifier: string;
  centralPosition: CentralPosition;
  onCentralPositionChange: (position: CentralPosition) => void;
  os: HostOs;
  onOsChange: (os: HostOs) => void;
}) {
  const t = useMessages();
  const padsRef = useScrollingEdgeCard();
  const zmkApp = useContext(ZMKAppContext);
  const settings = useCustomSettings(moduleSubsystemIdentifier);
  const { locked } = useStudioLockState();
  const [saved, setSaved] = useState<Values>(new Map());
  const [edited, setEdited] = useState<Values>(new Map());
  const [selected, setSelected] = useState<Selection>(null);
  const runtime = useRuntimeLibrary();
  const [library, setLibrary] = useState<Library>({ macros: [], combos: [] });
  const [behaviorNames, setBehaviorNames] = useState<Map<number, string>>(
    new Map()
  );
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);

  // Edits apply on the keyboard right away; saving keeps them after a reboot.
  const preview = useLivePreview(
    settings.write,
    valueEntries(edited),
    !locked && !readOnly && edited.size > 0 && !hasInvalidValue(edited),
    (message) => setStatus({ kind: "error", message })
  );

  const load = useCallback(async () => {
    if (settings.moduleIndex === undefined) return;
    setIsLoading(true);
    setLoadError(null);
    setStatus(null);
    try {
      const values = valuesBySource(
        await settings.list(),
        settings.moduleIndex
      );
      setSaved(values);
      setEdited(cloneValues(values));
      preview.sync(valueEntries(values));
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
  }, [settings, zmkApp, runtime, preview]);

  // Reload when the device becomes reachable or unlocked; `load` is left out
  // because the settings hook changes identity on every render.
  useEffect(() => {
    if (settings.ready && settings.moduleIndex !== undefined && !locked) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.ready, settings.moduleIndex, locked]);

  const setValues = (source: number, entries: [string, SettingValue][]) => {
    setStatus(null);
    setEdited((prev) => {
      const next = cloneValues(prev);
      const values = next.get(source) ?? new Map();
      for (const [key, value] of entries) values.set(key, value);
      next.set(source, values);
      return next;
    });
  };

  const pending = changes(saved, edited);
  const invalid = hasInvalidValue(edited);

  const save = async (): Promise<string | undefined> => {
    setIsLoading(true);
    try {
      for (const [source, key, value] of pending) {
        await settings.write(key, source, value);
      }
      preview.sync(valueEntries(edited));
      setSaved(cloneValues(edited));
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
    setEdited(cloneValues(saved));
  };
  const shared = useSaveSlot(
    "edges",
    {
      count: pending.length,
      busy: isLoading,
      blocked: locked || readOnly || invalid,
    },
    { save, revert }
  );

  if (!zmkApp) return null;

  if (!settings.available) {
    return (
      <section className="panel notice-panel">
        <h1 className="page-title">{t.edges}</h1>
        <p className="message warning">{t.missingFirmware}</p>
      </section>
    );
  }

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

  // Halves with edge zones, central first.
  const sources = [...edited]
    .filter(([, values]) => values.has(zoneKey("l", "on")))
    .map(([source]) => source)
    .sort((a, b) => a - b);
  const actionsHost = edited.get(ACTION_HOST);
  const hasActions =
    !!actionsHost && [...actionsHost.keys()].some((k) => k.startsWith("act_"));

  const actionOf = (source: number, edge: Edge): EdgeAction | undefined =>
    actionsHost ? readAction(actionsHost, source, edge) : undefined;

  const swipeLabelOf = (source: number, edge: Edge): string | undefined => {
    const action = actionOf(source, edge);
    if (!action || !edited.get(source)?.get(zoneKey(edge, "swipe"))?.boolValue)
      return undefined;
    const preset = swipePresetOf(action.swipe, keyPressId);
    if (preset === "none") return undefined;
    return preset === "custom"
      ? bindingLabel(action.swipe, ctx) || t.presets.custom
      : swipePresetName(t, preset, os);
  };

  const labelOf = (source: number, edge: Edge): string | undefined => {
    const swipe = swipeLabelOf(source, edge);
    const slide = slideLabelOf(source, edge);
    if (!swipe) return slide;
    return slide ? `${slide} / ${t.swipeShort(swipe)}` : t.swipeShort(swipe);
  };

  const slideLabelOf = (source: number, edge: Edge): string | undefined => {
    const action = actionOf(source, edge);
    if (!action || action.type === ACTION.none) return undefined;
    const preset = presetOf(action, keyPressId);
    if (preset !== "custom") return presetName(t, preset, os);
    const parts = [
      bindingLabel(action.up, ctx),
      bindingLabel(action.down, ctx),
    ];
    return parts.filter(Boolean).join(" / ") || t.presets.custom;
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t.edges}</h1>
          <p className="page-lead">{t.edgesLead}</p>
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
          <button
            type="button"
            className="btn"
            disabled={isLoading || locked || readOnly}
            onClick={() => void load()}
          >
            {isLoading ? t.loading : t.reload}
          </button>
        </div>
      </div>

      {locked && <p className="message warning">{t.locked}</p>}
      {loadError && <p className="message error">{t.failed(loadError)}</p>}
      {!isLoading && !loadError && sources.length === 0 && (
        <p className="message">{t.noEdges}</p>
      )}
      {sources.length > 0 && !hasActions && (
        <p className="message warning">{t.noEdgeActions}</p>
      )}

      {sources.length > 0 && (
        <section
          ref={padsRef}
          className="panel pads-panel"
          aria-label={t.edges}
        >
          <div className="pads-layout">
            <div className="pads-main">
              <div className="halves pads" data-central={centralPosition}>
                {sources.map((source) => (
                  <PadView
                    key={source}
                    source={source}
                    values={edited.get(source)!}
                    selected={selected}
                    labelOf={(edge) => labelOf(source, edge)}
                    slideLabelOf={(edge) => slideLabelOf(source, edge)}
                    swipeLabelOf={(edge) => swipeLabelOf(source, edge)}
                    onSelect={(edge) => setSelected({ source, edge })}
                    onZone={(entries) => setValues(source, entries)}
                    locked={locked || readOnly}
                    t={t}
                  />
                ))}
              </div>
              <div className="legend">
                <span>
                  <span className="swatch selected" />
                  {t.legendSelected}
                </span>
                <span>
                  <span className="swatch assigned" />
                  {t.legendAssigned}
                </span>
                <span>
                  <span className="swatch unassigned" />
                  {t.legendUnassigned}
                </span>
                <span>
                  <span className="swatch swipe" />
                  {t.legendSwipe}
                </span>
              </div>
            </div>
            {selected && edited.get(selected.source) && (
              <AreaPanel
                key={`${selected.source}-${selected.edge}`}
                selection={selected}
                zone={edited.get(selected.source)!}
                locked={locked || readOnly}
                t={t}
                onZone={(entries) => setValues(selected.source, entries)}
              />
            )}
          </div>
        </section>
      )}

      {sources.length > 0 &&
        (selected && edited.get(selected.source) ? (
          <EdgeEditor
            key={`${selected.source}-${selected.edge}`}
            selection={selected}
            zone={edited.get(selected.source)!}
            action={actionOf(selected.source, selected.edge)}
            keyPressId={keyPressId}
            os={os}
            decay={edited.get(ACTION_HOST)?.get(DECAY_KEY)?.int32Value}
            decayDirty={
              !sameValue(
                saved.get(ACTION_HOST)?.get(DECAY_KEY),
                edited.get(ACTION_HOST)?.get(DECAY_KEY)
              )
            }
            onDecay={(value) =>
              setValues(ACTION_HOST, [[DECAY_KEY, { int32Value: value }]])
            }
            ctx={ctx}
            locked={locked || readOnly}
            t={t}
            onZone={(entries) => setValues(selected.source, entries)}
            onAction={(action) => {
              setValues(
                ACTION_HOST,
                actionValues(selected.source, selected.edge, action)
              );
              // An edge without an action does not hold the cursor.
              setValues(selected.source, [
                [
                  zoneKey(selected.edge, "on"),
                  { boolValue: action.type !== ACTION.none },
                ],
              ]);
            }}
          />
        ) : (
          <p className="message">{t.selectEdge}</p>
        ))}

      {shared ? (
        status?.kind === "error" && (
          <p className="message error">{t.failed(status.message)}</p>
        )
      ) : (
        <SaveBar
          count={pending.length}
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

const EDGE_AREA: Record<Edge, string> = {
  l: "left",
  r: "right",
  t: "top",
  b: "bottom",
};

function PadView({
  source,
  values,
  selected,
  labelOf,
  slideLabelOf,
  swipeLabelOf,
  onSelect,
  onZone,
  locked,
  t,
}: {
  source: number;
  values: Map<string, SettingValue>;
  selected: Selection;
  labelOf: (edge: Edge) => string | undefined;
  // The slide and swipe parts of labelOf, shown apart.
  slideLabelOf: (edge: Edge) => string | undefined;
  swipeLabelOf: (edge: Edge) => string | undefined;
  onSelect: (edge: Edge) => void;
  onZone: (entries: [string, SettingValue][]) => void;
  locked: boolean;
  t: Messages;
}) {
  const padRef = useRef<HTMLDivElement>(null);
  const box = padBox(
    values.get(PAD_KEYS.rx)?.int32Value,
    values.get(PAD_KEYS.tx)?.int32Value
  );
  const name = isCentral(source) ? t.central : t.peripheral(source);

  return (
    <div
      className="pad-half"
      data-half={isCentral(source) ? "central" : "peripheral"}
    >
      <div className="pad-title">
        <span>{name}</span>
        {isCentral(source) && <span className="chip">{t.connected}</span>}
      </div>
      <div className="pad-grid">
        {EDGES.map((edge) => {
          const slide = slideLabelOf(edge);
          const swipe = swipeLabelOf(edge);
          const isSelected =
            selected?.source === source && selected.edge === edge;
          return (
            <span
              key={`label-${edge}`}
              className={`edge-labels edge-label-${EDGE_AREA[edge]}`}
            >
              {(slide || !swipe) && (
                <span
                  className={`edge-label${isSelected ? " selected" : ""}${
                    slide ? "" : " empty"
                  }`}
                >
                  {slide ?? t.unassigned}
                </span>
              )}
              {swipe && (
                <span
                  className={`edge-label swipe${isSelected ? " selected" : ""}`}
                >
                  {t.swipeShort(swipe)}
                </span>
              )}
            </span>
          );
        })}
        <div
          ref={padRef}
          className="pad-frame"
          style={{ width: box.width, height: box.height }}
        >
          <div className="pad">
            <div
              className="pad-cells"
              style={{ backgroundSize: `${100 / box.rx}% ${100 / box.tx}%` }}
            />
            {EDGES.map((edge) => {
              const vertical = isVertical(edge);
              const width =
                values.get(zoneKey(edge, "width"))?.int32Value ?? 12;
              const from = values.get(zoneKey(edge, "from"))?.int32Value ?? 0;
              const to = values.get(zoneKey(edge, "to"))?.int32Value ?? 100;
              const thickness = Math.max(
                10,
                ((vertical ? box.width : box.height) * width) / 100
              );
              const isSelected =
                selected?.source === source && selected.edge === edge;
              const state = isSelected
                ? "selected"
                : labelOf(edge)
                  ? "assigned"
                  : "unassigned";
              const style: CSSProperties = vertical
                ? {
                    [EDGE_AREA[edge]]: 0,
                    top: `${from}%`,
                    height: `${to - from}%`,
                    width: thickness,
                  }
                : {
                    [EDGE_AREA[edge]]: 0,
                    left: `${from}%`,
                    width: `${to - from}%`,
                    height: thickness,
                  };
              return (
                <button
                  key={edge}
                  type="button"
                  className={`edge-band ${state}`}
                  style={style}
                  aria-pressed={isSelected}
                  aria-label={`${name} ${t.edgeNames[edge]}: ${labelOf(edge) ?? t.unassigned}`}
                  onClick={() => onSelect(edge)}
                />
              );
            })}
          </div>
          <SwipeArrows
            box={box}
            values={values}
            on={(edge) => swipeLabelOf(edge) !== undefined}
          />
          {selected?.source === source && !locked && (
            <EdgeHandles
              edge={selected.edge}
              zone={{
                width:
                  values.get(zoneKey(selected.edge, "width"))?.int32Value ?? 12,
                from:
                  values.get(zoneKey(selected.edge, "from"))?.int32Value ?? 0,
                to: values.get(zoneKey(selected.edge, "to"))?.int32Value ?? 100,
              }}
              thickness={Math.max(
                10,
                ((isVertical(selected.edge) ? box.width : box.height) *
                  (values.get(zoneKey(selected.edge, "width"))?.int32Value ??
                    12)) /
                  100
              )}
              padRef={padRef}
              t={t}
              onChange={(kind, value) =>
                onZone([[zoneKey(selected.edge, kind), { int32Value: value }]])
              }
            />
          )}
        </div>
      </div>
      <div className="pad-size">
        {box.rx} Rx × {box.tx} Tx
      </div>
    </div>
  );
}

/** A dashed arrow inward from the middle of each edge that swipes. */
function SwipeArrows({
  box,
  values,
  on,
}: {
  box: { width: number; height: number };
  values: Map<string, SettingValue>;
  on: (edge: Edge) => boolean;
}) {
  const arrows = EDGES.filter(on).map((edge) => {
    const vertical = isVertical(edge);
    const width = values.get(zoneKey(edge, "width"))?.int32Value ?? 12;
    const from = values.get(zoneKey(edge, "from"))?.int32Value ?? 0;
    const to = values.get(zoneKey(edge, "to"))?.int32Value ?? 100;
    const across = vertical ? box.width : box.height;
    const along = vertical ? box.height : box.width;
    const inset = Math.max(10, (across * width) / 100) + 4;
    // Up to the middle of the pad, so arrows from opposite edges never meet.
    const length = Math.max(12, Math.min(48, across / 2 - inset - 6));
    const middle = (along * (from + to)) / 200;
    // Start and end across the pad, measured from the edge.
    const [a, b] = [inset, inset + length];
    const far = EDGE_AREA[edge] === "right" || EDGE_AREA[edge] === "bottom";
    const point = (d: number): [number, number] => {
      const c = far ? across - d : d;
      return vertical ? [c, middle] : [middle, c];
    };
    const [x0, y0] = point(a);
    const [x1, y1] = point(b);
    const angle = Math.atan2(y1 - y0, x1 - x0);
    const head = (turn: number) =>
      `${x1 - 8 * Math.cos(angle + turn)} ${y1 - 8 * Math.sin(angle + turn)}`;
    return (
      <g key={edge}>
        <path d={`M${x0} ${y0} L${x1} ${y1}`} strokeDasharray="5 4" />
        <path d={`M${head(-0.6)} L${x1} ${y1} L${head(0.6)}`} />
      </g>
    );
  });
  if (arrows.length === 0) return null;
  return (
    <svg
      className="swipe-arrows"
      aria-hidden="true"
      width={box.width}
      height={box.height}
      viewBox={`0 0 ${box.width} ${box.height}`}
    >
      {arrows}
    </svg>
  );
}

const HANDLE_LABEL: Record<
  HandleKind,
  "edgeRangeFrom" | "edgeRangeTo" | "edgeWidth"
> = {
  from: "edgeRangeFrom",
  to: "edgeRangeTo",
  width: "edgeWidth",
};

/** Drag handles for the selected edge's range and width. */
function EdgeHandles({
  edge,
  zone,
  thickness,
  padRef,
  t,
  onChange,
}: {
  edge: Edge;
  zone: Zone;
  thickness: number;
  padRef: React.RefObject<HTMLDivElement | null>;
  t: Messages;
  onChange: (kind: HandleKind, value: number) => void;
}) {
  const vertical = isVertical(edge);
  const side = EDGE_AREA[edge];
  const along = vertical ? "top" : "left";

  const position = (kind: HandleKind): CSSProperties => {
    const at =
      kind === "from"
        ? zone.from
        : kind === "to"
          ? zone.to
          : (zone.from + zone.to) / 2;
    const offset = kind === "width" ? thickness : thickness / 2;
    return { [along]: `${at}%`, [side]: offset };
  };

  const drag =
    (kind: HandleKind) => (event: React.PointerEvent<HTMLElement>) => {
      const pad = padRef.current;
      if (!pad || !event.currentTarget.hasPointerCapture(event.pointerId))
        return;
      const rect = pad.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      const value = dragValue(edge, kind, x, y, zone);
      if (value !== zone[kind]) onChange(kind, value);
    };

  return (
    <>
      {(["from", "to", "width"] as const).map((kind) => (
        <span
          key={kind}
          role="slider"
          tabIndex={0}
          aria-label={`${t.edgeNames[edge]} ${t[HANDLE_LABEL[kind]]}`}
          aria-valuenow={zone[kind]}
          aria-valuemin={
            kind === "to" ? zone.from + 1 : kind === "width" ? 1 : 0
          }
          aria-valuemax={
            kind === "from" ? zone.to - 1 : kind === "width" ? 25 : 100
          }
          aria-orientation={
            (kind === "width") === vertical ? "horizontal" : "vertical"
          }
          className={`edge-handle edge-handle-${kind} edge-handle-${side}`}
          style={position(kind)}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            event.preventDefault();
          }}
          onPointerMove={drag(kind)}
          onPointerUp={(event) =>
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
          onKeyDown={(event) => {
            const delta =
              event.key === "ArrowUp" || event.key === "ArrowRight"
                ? 1
                : event.key === "ArrowDown" || event.key === "ArrowLeft"
                  ? -1
                  : 0;
            if (delta === 0) return;
            event.preventDefault();
            onChange(kind, stepValue(kind, delta, zone));
          }}
        />
      ))}
    </>
  );
}

function EdgeEditor({
  selection,
  zone,
  action,
  keyPressId,
  os,
  decay,
  decayDirty,
  onDecay,
  ctx,
  locked,
  t,
  onZone,
  onAction,
}: {
  selection: { source: number; edge: Edge };
  zone: Map<string, SettingValue>;
  action: EdgeAction | undefined;
  keyPressId: number | undefined;
  os: HostOs;
  decay: number | undefined;
  decayDirty: boolean;
  onDecay: (value: number) => void;
  ctx: DescribeContext;
  locked: boolean;
  t: Messages;
  onZone: (entries: [string, SettingValue][]) => void;
  onAction: (action: EdgeAction) => void;
}) {
  const { source, edge } = selection;
  const id = (field: string) => `edge-${source}-${edge}-${field}`;
  const name = isCentral(source) ? t.central : t.peripheral(source);

  return (
    <section className="panel edge-editor" aria-labelledby="edge-editor-title">
      <div className="half-head">
        <h2 id="edge-editor-title">
          {name} · {t.edgeNames[edge]}
        </h2>
        {action && action.type !== ACTION.none && (
          <button
            type="button"
            className="btn"
            disabled={locked}
            onClick={() => onAction({ ...action, type: ACTION.none })}
          >
            {t.clearAction}
          </button>
        )}
      </div>
      <div className="edge-editor-body">
        <div className="edge-editor-col">
          {action && (
            <ActionPicker
              idPrefix={id("")}
              icon="edgeSlide"
              action={action}
              keyPressId={keyPressId}
              os={os}
              decay={decay}
              decayDirty={decayDirty}
              onDecay={onDecay}
              ctx={ctx}
              locked={locked}
              t={t}
              onAction={onAction}
            />
          )}
        </div>

        <div className="edge-editor-col">
          {action && (
            <SwipeGroup
              id={id}
              on={zone.get(zoneKey(edge, "swipe"))?.boolValue ?? false}
              action={action}
              distance={zone.get(SWIPE_DIST_KEY)?.int32Value}
              keyPressId={keyPressId}
              os={os}
              ctx={ctx}
              locked={locked}
              t={t}
              onOn={(on) =>
                onZone([[zoneKey(edge, "swipe"), { boolValue: on }]])
              }
              onDistance={(v) => onZone([[SWIPE_DIST_KEY, { int32Value: v }]])}
              onAction={onAction}
            />
          )}
          <p className="message note">{t.dragNote}</p>
        </div>
      </div>
    </section>
  );
}

/** Where the selected edge reacts; also set by dragging on the pad. */
function AreaPanel({
  selection,
  zone,
  locked,
  t,
  onZone,
}: {
  selection: { source: number; edge: Edge };
  zone: Map<string, SettingValue>;
  locked: boolean;
  t: Messages;
  onZone: (entries: [string, SettingValue][]) => void;
}) {
  const { source, edge } = selection;
  const id = (field: string) => `edge-${source}-${edge}-${field}`;
  const zoneInt = (field: "width" | "from" | "to") =>
    zone.get(zoneKey(edge, field))?.int32Value;
  const name = isCentral(source) ? t.central : t.peripheral(source);

  return (
    <aside className="area-panel" aria-labelledby="area-panel-title">
      <h3 id="area-panel-title" className="group-title">
        {t.area} · {name} {t.edgeNames[edge]}
      </h3>
      <NumberRow
        id={id("width")}
        label={t.edgeWidth}
        unit={t.percent}
        value={zoneInt("width")}
        min={WIDTH_MIN}
        max={WIDTH_MAX}
        disabled={locked}
        onChange={(v) => onZone([[zoneKey(edge, "width"), { int32Value: v }]])}
      />
      <div className="setting-row">
        <span className="setting-text">{t.edgeRange}</span>
        <div className="number-field">
          <input
            id={id("from")}
            type="number"
            aria-label={t.edgeRangeFrom}
            min={0}
            max={99}
            value={zoneInt("from") ?? 0}
            disabled={locked}
            onChange={(e) =>
              onZone([
                [zoneKey(edge, "from"), { int32Value: e.target.valueAsNumber }],
              ])
            }
          />
          <span>〜</span>
          <input
            id={id("to")}
            type="number"
            aria-label={t.edgeRangeTo}
            min={1}
            max={100}
            value={zoneInt("to") ?? 100}
            disabled={locked}
            onChange={(e) =>
              onZone([
                [zoneKey(edge, "to"), { int32Value: e.target.valueAsNumber }],
              ])
            }
          />
          <span className="unit">{t.percent}</span>
        </div>
      </div>
      <NumberRow
        id={id("start")}
        label={t.edgeStart}
        help={isVertical(edge) ? t.edgeStartHelpLR : t.edgeStartHelpTB}
        unit={t.counts}
        value={zone.get(startKey(edge))?.int32Value}
        min={START_MIN}
        max={START_MAX}
        disabled={locked}
        onChange={(v) => onZone([[startKey(edge), { int32Value: v }]])}
      />
    </aside>
  );
}

function SwipeGroup({
  id,
  on,
  action,
  distance,
  keyPressId,
  os,
  ctx,
  locked,
  t,
  onOn,
  onDistance,
  onAction,
}: {
  id: (field: string) => string;
  on: boolean;
  action: EdgeAction;
  distance: number | undefined;
  keyPressId: number | undefined;
  os: HostOs;
  ctx: DescribeContext;
  locked: boolean;
  t: Messages;
  onOn: (on: boolean) => void;
  onDistance: (value: number) => void;
  onAction: (action: EdgeAction) => void;
}) {
  const current = swipePresetOf(action.swipe, keyPressId);
  const customValue = bindingValue(action.swipe, ctx);
  // "Choose keys" or "Macro / Combo" picked here, for this edge only.
  const [picked, setPicked] = useState<{
    for: string;
    mode: "keys" | "custom";
  } | null>(null);
  const isKey =
    keyPressId !== undefined && action.swipe.behaviorId === keyPressId;
  const mode =
    (picked?.for === id("") ? picked.mode : undefined) ??
    (current !== "custom" ? current : isKey ? "keys" : "custom");
  const start = (next: "keys" | "custom") => {
    setPicked({ for: id(""), mode: next });
    if (mode === next) return;
    // Keys start from the preset's shortcut; a macro or combo from nothing.
    if (next === "custom" || !isKey) onAction({ ...action, swipe: NO_BINDING });
  };
  const items: PresetItem[] = SWIPE_PRESETS.map((preset) => {
    const swipe = swipeBinding(preset, keyPressId, os);
    return {
      id: preset.id,
      group: preset.group,
      label: swipePresetName(t, preset.id, os),
      pressed: mode === preset.id,
      disabled: locked || !swipe,
      onClick: () => {
        setPicked(null);
        if (swipe) onAction({ ...action, swipe });
      },
    };
  });
  items.splice(
    items.length - 1,
    0,
    {
      id: "keys",
      group: "other",
      label: t.chooseKeys,
      pressed: mode === "keys",
      disabled: locked || keyPressId === undefined,
      onClick: () => start("keys"),
    },
    {
      id: "custom",
      group: "other",
      label: t.macroOrCombo,
      pressed: mode === "custom",
      disabled: locked || (ctx.macros.length === 0 && ctx.combos.length === 0),
      onClick: () => start("custom"),
    }
  );
  const chooseCustom = (value: string) => {
    const [kind, index] = value.split(":");
    const swipe =
      kind === "m" && ctx.macroBehaviorId !== undefined
        ? { behaviorId: ctx.macroBehaviorId, param1: Number(index), param2: 0 }
        : kind === "c"
          ? { behaviorId: COMBO_BEHAVIOR_ID, param1: Number(index), param2: 0 }
          : { behaviorId: 0, param1: 0, param2: 0 };
    onAction({ ...action, swipe });
  };

  return (
    <div className="group">
      <h3 className="group-title icon-title">
        <GestureIcon kind="edgeSwipe" />
        {t.swipe}
      </h3>
      <div className="setting-row">
        <div className="setting-text">
          <label htmlFor={id("swipe")}>{t.swipeOn}</label>
          <div className="setting-help">{t.swipeHelp}</div>
        </div>
        <Switch
          id={id("swipe")}
          checked={on}
          disabled={locked}
          onChange={onOn}
        />
      </div>
      {on && (
        <>
          <fieldset className="preset-group">
            <legend className="group-title">{t.action}</legend>
            <PresetGroups items={items} t={t} />
            {mode === "keys" && keyPressId !== undefined && (
              <KeyField
                id={id("swipe-key")}
                label={t.swipeKey}
                usage={isKey ? action.swipe.param1 : 0}
                os={os}
                disabled={locked}
                t={t}
                onChange={(usage) =>
                  onAction({ ...action, swipe: keyBinding(keyPressId, usage) })
                }
              />
            )}
            {mode === "custom" && (
              <div className="setting-row binding-row">
                <label htmlFor={id("swipe-custom")}>{t.macroOrCombo}</label>
                <Select
                  id={id("swipe-custom")}
                  value={current === "custom" ? customValue : ""}
                  disabled={locked}
                  onChange={chooseCustom}
                  items={[
                    { value: "", label: t.nothing },
                    ...(current === "custom" && customValue === "x"
                      ? [{ value: "x", label: bindingLabel(action.swipe, ctx) }]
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
              </div>
            )}
          </fieldset>
          <NumberRow
            id={id("swipe-dist")}
            label={t.swipeDistance}
            help={t.swipeDistanceHelp}
            unit={t.counts}
            value={distance}
            min={SWIPE_DIST_MIN}
            max={SWIPE_DIST_MAX}
            disabled={locked}
            onChange={onDistance}
          />
        </>
      )}
    </div>
  );
}

// Every edited value, as settings to send.
function valueEntries(values: Values): SettingEntry[] {
  return [...values].flatMap(([source, byKey]) =>
    [...byKey].map(([key, value]) => [source, key, value] as const)
  );
}

// Number fields that are empty or out of range, or an empty range.
function hasInvalidValue(values: Values): boolean {
  return [...values.values()].some(
    (byKey) =>
      [...byKey.values()].some(
        (value) => Number.isNaN(value.int32Value) || isInvalidAction(value)
      ) ||
      EDGES.some(
        (edge) =>
          (byKey.get(zoneKey(edge, "from"))?.int32Value ?? 0) >=
          (byKey.get(zoneKey(edge, "to"))?.int32Value ?? 100)
      )
  );
}
