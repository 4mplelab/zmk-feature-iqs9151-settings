import { useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  ZMKAppContext,
  useCustomSubsystem,
  useStudioLockState,
} from "@cormoran/zmk-studio-react-hook";

import {
  Request as ModuleRequest,
  Response as ModuleResponse,
  type TouchSignalResponse,
} from "./proto/simplelab/iqs9151-settings/iqs9151_settings";
import type { Setting } from "./proto/cormoran/zmk/custom_settings/custom_settings";
import { useMessages, type Messages } from "./i18n";
import { SaveBar } from "./saveBar";
import { useSaveSlot } from "./saveSlot";
import {
  useCustomSettings,
  useLivePreview,
  type SettingEntry,
} from "./useCustomSettings";
import { isCentral } from "./gestureSettings";
import { Segmented } from "./GestureSettingsSection";
import type { CentralPosition } from "./preferences";
import {
  ATI_DEFAULT,
  ATI_KEY,
  ATI_MAX,
  ATI_SLIDER_MIN,
  ATI_STATE,
  ATI_STEP,
  COMPENSATION_MAX,
  TOUCH_DEFAULT,
  TOUCH_KEY,
  TOUCH_MAX,
  TOUCH_MIN,
  isValidAti,
  isValidTouch,
  marginOf,
  sliderFromTouch,
  touchFromSlider,
  touchLinePercent,
  weakestPeak,
  type Margin,
} from "./touchSettings";

// How often the page asks each half for its finger signal, and when a half
// counts as gone quiet.
const POLL_MS = 250;
const STALE_MS = 1500;
// A try that has not finished by then is treated as no answer.
const TRY_TIMEOUT_MS = 5000;

interface Values {
  touch: number;
  ati: number;
}

interface Side {
  saved: Values;
  edited: Values;
  // The ATI target the keyboard runs now (tried, not necessarily saved).
  tried: number;
  defaults: Values;
}

type TryResult =
  | { kind: "ok"; value: number }
  | { kind: "error" }
  | { kind: "failed" };

interface Attempt {
  previous: number;
  value: number;
  startedAt: number;
}

type Status = { kind: "saved" } | { kind: "error"; message: string } | null;

function sideChanges(side: Side): number {
  return (
    (side.edited.touch !== side.saved.touch ? 1 : 0) +
    (side.edited.ati !== side.saved.ati ? 1 : 0)
  );
}

function readSides(settings: Setting[], moduleIndex: number) {
  const values = new Map<number, Partial<Values>>();
  const defaults = new Map<number, Partial<Values>>();
  for (const setting of settings) {
    if (setting.customSubsystemIndex !== moduleIndex) continue;
    const field =
      setting.key === TOUCH_KEY
        ? "touch"
        : setting.key === ATI_KEY
          ? "ati"
          : undefined;
    const value = setting.value?.int32Value;
    if (!field || value === undefined) continue;
    values.set(setting.source, {
      ...values.get(setting.source),
      [field]: value,
    });
    defaults.set(setting.source, {
      ...defaults.get(setting.source),
      // Only sent when the value differs from the default.
      [field]: setting.defaultValue?.int32Value ?? value,
    });
  }
  const sides = new Map<number, Side>();
  for (const [source, v] of [...values].sort((a, b) => a[0] - b[0])) {
    if (v.touch === undefined || v.ati === undefined) continue;
    const saved = { touch: v.touch, ati: v.ati };
    const d = defaults.get(source)!;
    sides.set(source, {
      saved,
      edited: saved,
      tried: saved.ati,
      defaults: {
        touch: d.touch ?? TOUCH_DEFAULT,
        ati: d.ati ?? ATI_DEFAULT,
      },
    });
  }
  return sides;
}

function entriesOf(sides: Map<number, Side>, saved = false): SettingEntry[] {
  return [...sides].flatMap(([source, side]) => {
    const touch = saved ? side.saved.touch : side.edited.touch;
    const ati = saved ? side.saved.ati : side.tried;
    const entries: SettingEntry[] = [];
    if (isValidTouch(touch)) {
      entries.push([source, TOUCH_KEY, { int32Value: touch }]);
    }
    if (isValidAti(ati)) entries.push([source, ATI_KEY, { int32Value: ati }]);
    return entries;
  });
}

export function TouchSection({
  moduleSubsystemIdentifier,
  centralPosition,
  onCentralPositionChange,
  active,
}: {
  moduleSubsystemIdentifier: string;
  centralPosition: CentralPosition;
  onCentralPositionChange: (position: CentralPosition) => void;
  // The page is shown, so the finger signal is worth asking for.
  active: boolean;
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
  const [signals, setSignals] = useState<Map<number, TouchSignalResponse>>(
    new Map()
  );
  const [signalSupported, setSignalSupported] = useState(true);
  const [attempts, setAttempts] = useState<Map<number, Attempt>>(new Map());
  const [results, setResults] = useState<Map<number, TryResult>>(new Map());
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const resetNext = useRef(new Set<number>());

  const preview = useLivePreview(
    settings.write,
    entriesOf(sides),
    !locked && sides.size > 0,
    (message) => setStatus({ kind: "error", message })
  );

  const load = useCallback(async () => {
    if (moduleIndex === undefined) return;
    setIsLoading(true);
    setLoadError(null);
    setStatus(null);
    try {
      const next = readSides(await settings.list(true), moduleIndex);
      setSides(next);
      setResults(new Map());
      setAttempts(new Map());
      preview.sync(entriesOf(next, true));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setIsLoading(false);
    }
  }, [settings, moduleIndex, preview]);

  // Reload whenever the device becomes reachable (see GestureSettingsSection).
  useEffect(() => {
    if (ready && moduleIndex !== undefined && !locked) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, moduleIndex, locked]);

  // Ask every half for its finger signal while the page is shown or a try
  // runs. One request at a time, so a slow link does not pile them up.
  const sources = [...sides.keys()].join(",");
  const polling =
    (active || attempts.size > 0) &&
    !locked &&
    sides.size > 0 &&
    signalSupported;
  // The hook's `call` changes identity on every render; the poll loop reads
  // the latest one from here instead of restarting.
  const callRef = useRef(moduleRpc.call);
  useEffect(() => {
    callRef.current = moduleRpc.call;
  });
  useEffect(() => {
    if (!polling) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const list = sources.split(",").map(Number);
    const tick = async () => {
      for (const source of list) {
        if (stopped) return;
        const reset = resetNext.current.delete(source);
        const resp = await callRef
          .current({ getTouchSignal: { source, reset } })
          .catch(() => null);
        if (stopped) return;
        if (!resp?.touchSignal) {
          if (resp?.error) setSignalSupported(false);
          continue;
        }
        const signal = resp.touchSignal;
        setSignals((prev) => new Map(prev).set(source, signal));
      }
      if (!stopped) timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [polling, sources]);

  // Finish a try once the half reports how its ATI went.
  useEffect(() => {
    if (attempts.size === 0) return;
    const now = Date.now();
    const finished = new Map<number, TryResult>();
    for (const [source, attempt] of attempts) {
      const signal = signals.get(source);
      const state = signal?.atiState;
      const reached = signal?.appliedAti === attempt.value;
      if (reached && state === ATI_STATE.ok) {
        finished.set(source, { kind: "ok", value: attempt.value });
      } else if (reached && state === ATI_STATE.error) {
        finished.set(source, { kind: "error" });
      } else if (
        state === ATI_STATE.failed ||
        now - attempt.startedAt > TRY_TIMEOUT_MS
      ) {
        finished.set(source, { kind: "failed" });
      }
    }
    if (finished.size === 0) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setResults((prev) => new Map([...prev, ...finished]));
    setAttempts((prev) => {
      const next = new Map(prev);
      for (const source of finished.keys()) next.delete(source);
      return next;
    });
    // A target the sensor cannot reach goes back to the previous one.
    setSides((prev) => {
      const next = new Map(prev);
      for (const [source, result] of finished) {
        const side = next.get(source);
        const attempt = attempts.get(source)!;
        if (!side || result.kind === "ok") continue;
        next.set(source, {
          ...side,
          tried: attempt.previous,
          edited: { ...side.edited, ati: attempt.previous },
        });
      }
      return next;
    });
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [signals, attempts]);

  const edit = (source: number, field: keyof Values, value: number) => {
    setStatus(null);
    setSides((prev) => {
      const side = prev.get(source);
      if (!side) return prev;
      return new Map(prev).set(source, {
        ...side,
        edited: { ...side.edited, [field]: value },
      });
    });
    if (field === "ati") {
      setResults((prev) => {
        const next = new Map(prev);
        next.delete(source);
        return next;
      });
    }
  };

  const tryStrength = (source: number) => {
    const side = sides.get(source);
    if (!side || !isValidAti(side.edited.ati)) return;
    setResults((prev) => {
      const next = new Map(prev);
      next.delete(source);
      return next;
    });
    setAttempts((prev) =>
      new Map(prev).set(source, {
        previous: side.tried,
        value: side.edited.ati,
        startedAt: Date.now(),
      })
    );
    setSides((prev) =>
      new Map(prev).set(source, { ...side, tried: side.edited.ati })
    );
  };

  const changeCount = [...sides.values()].reduce(
    (sum, side) => sum + sideChanges(side),
    0
  );
  const invalid = [...sides.values()].some(
    (side) => !isValidTouch(side.edited.touch) || !isValidAti(side.edited.ati)
  );

  const save = async (): Promise<string | undefined> => {
    if (moduleIndex === undefined) return "Unknown subsystem";
    setIsLoading(true);
    try {
      for (const [source, side] of sides) {
        if (side.edited.touch !== side.saved.touch) {
          await settings.write(TOUCH_KEY, source, {
            int32Value: side.edited.touch,
          });
        }
        if (side.edited.ati !== side.saved.ati) {
          await settings.write(ATI_KEY, source, {
            int32Value: side.edited.ati,
          });
        }
      }
      const next = new Map(
        [...sides].map(([source, side]) => [
          source,
          { ...side, saved: side.edited, tried: side.edited.ati },
        ])
      );
      setSides(next);
      preview.sync(entriesOf(next, true));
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
    setResults(new Map());
    setSides(
      (prev) =>
        new Map(
          [...prev].map(([source, side]) => [
            source,
            { ...side, edited: side.saved, tried: side.saved.ati },
          ])
        )
    );
  };

  const shared = useSaveSlot(
    "touch",
    {
      count: changeCount,
      busy: isLoading || attempts.size > 0,
      blocked: locked || invalid,
    },
    { save, revert }
  );

  if (!zmkApp) return null;

  if (!settings.available || moduleIndex === undefined) {
    return (
      <section className="panel notice-panel">
        <h1 className="page-title">{t.touch}</h1>
        <p className="message warning">{t.missingFirmware}</p>
      </section>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">{t.touch}</h1>
          <p className="page-lead">{t.touchLead}</p>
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
        <p className="message">{t.noTouchSettings}</p>
      )}
      {!signalSupported && (
        <p className="message warning">{t.signalUnsupported}</p>
      )}

      <div className="halves" data-central={centralPosition}>
        {[...sides].map(([source, side]) => (
          <TouchHalf
            key={source}
            source={source}
            side={side}
            signal={signals.get(source)}
            trying={attempts.has(source)}
            result={results.get(source)}
            locked={locked}
            t={t}
            onEdit={(field, value) => edit(source, field, value)}
            onTry={() => tryStrength(source)}
            onResetRecord={() => {
              resetNext.current.add(source);
              setSignals((prev) => {
                const next = new Map(prev);
                next.delete(source);
                return next;
              });
            }}
          />
        ))}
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

const MARGIN_LABEL: Record<
  Margin,
  "marginOk" | "marginLow" | "marginShort" | "marginUnknown"
> = {
  ok: "marginOk",
  low: "marginLow",
  short: "marginShort",
  unknown: "marginUnknown",
};

// The meter shows up to this rise (per mille of the reference).
const meterSpan = (linePermille: number) => Math.max(1000, linePermille * 3);

const percentOf = (permille: number) => Math.round(permille / 10);

function TouchHalf({
  source,
  side,
  signal,
  trying,
  result,
  locked,
  t,
  onEdit,
  onTry,
  onResetRecord,
}: {
  source: number;
  side: Side;
  signal?: TouchSignalResponse;
  trying: boolean;
  result?: TryResult;
  locked: boolean;
  t: Messages;
  onEdit: (field: keyof Values, value: number) => void;
  onTry: () => void;
  onResetRecord: () => void;
}) {
  const titleId = `touch-${source}-title`;
  const count = sideChanges(side);
  const touch = side.edited.touch;
  const linePermille = (touch / 128) * 1000;
  const span = meterSpan(linePermille);
  const live = signal?.known && signal.ageMs < STALE_MS;
  const peak = live && signal.touching ? signal.peakPermille : 0;
  const margin = marginOf(signal ? weakestPeak(signal) : 0, touch);
  const width = (permille: number) =>
    `${Math.min(100, (permille / span) * 100)}%`;
  const touchClamped = Math.min(TOUCH_MAX, Math.max(TOUCH_MIN, touch));

  return (
    <section
      className="half gesture-half"
      aria-labelledby={titleId}
      data-half={isCentral(source) ? "central" : "peripheral"}
    >
      <div className="half-title">
        <div className="half-name">
          <h2 id={titleId}>
            {isCentral(source) ? t.central : t.peripheral(source)}
          </h2>
          {isCentral(source) && <span className="chip">{t.connected}</span>}
        </div>
        <span className={count > 0 ? "half-state dirty" : "half-state"}>
          {count > 0 ? `● ${t.unsavedCount(count)}` : t.saved}
        </span>
      </div>

      <section
        className="panel group group-card touch-card"
        aria-labelledby={`${titleId}-card`}
      >
        <div className="card-head">
          <h3 id={`${titleId}-card`} className="card-title">
            {t.touchCard}
          </h3>
          <span className={`margin-badge margin-${margin}`}>
            {t[MARGIN_LABEL[margin]]}
          </span>
        </div>

        <div className="setting-row speed-row">
          <div className="speed-head">
            <label htmlFor={`touch-${source}-touch`}>
              {t.touchSensitivity}
            </label>
            <span
              className={
                side.edited.touch !== side.saved.touch
                  ? "speed-value dirty"
                  : "speed-value"
              }
            >
              {t.touchLine(touchLinePercent(touch))}
            </span>
          </div>
          <input
            id={`touch-${source}-touch`}
            type="range"
            min={TOUCH_MIN}
            max={TOUCH_MAX}
            step={1}
            value={sliderFromTouch(touchClamped)}
            aria-valuetext={t.touchLine(touchLinePercent(touch))}
            disabled={locked}
            onChange={(e) =>
              onEdit("touch", touchFromSlider(e.target.valueAsNumber))
            }
          />
          <div className="speed-scale" aria-hidden="true">
            <span>{t.touchDull}</span>
            <span>{t.touchKeen}</span>
          </div>
        </div>

        <div className="signal">
          <div className="signal-head">
            <span className="signal-label">{t.signalCheck}</span>
            <span>
              {peak > 0 ? t.signalFinger(percentOf(peak)) : t.signalNone}
            </span>
          </div>
          <div
            className="signal-meter"
            role="meter"
            aria-label={t.signalCheck}
            aria-valuemin={0}
            aria-valuemax={span}
            aria-valuenow={peak}
          >
            <div
              className={`signal-bar margin-${marginOf(peak, touch)}`}
              style={{ width: width(peak) }}
            />
            <div
              className="signal-margin-mark"
              style={{ left: width(linePermille * 2) }}
            />
            <div
              className="signal-line-mark"
              style={{ left: width(linePermille) }}
            />
          </div>
          <div className="signal-legend">
            <span className="legend-line">
              {t.signalLine} +{touchLinePercent(touch)}%
            </span>
            <span className="legend-margin">{t.signalMargin}</span>
          </div>
          {!live && signal !== undefined && (
            <p className="hint">{t.signalStale}</p>
          )}
          <div className="signal-stats">
            <div className="signal-stat">
              <div className="signal-stat-label">{t.signalCenterMax}</div>
              <div className="signal-stat-value">
                {signal?.centerMaxPermille
                  ? `+${percentOf(signal.centerMaxPermille)}%`
                  : "—"}
              </div>
            </div>
            <div className="signal-stat">
              <div className="signal-stat-label">{t.signalEdgeMin}</div>
              <div className="signal-stat-value">
                {signal?.edgeMinPermille
                  ? `+${percentOf(signal.edgeMinPermille)}%`
                  : "—"}
              </div>
            </div>
          </div>
          <p className="setting-help">{t.touchHelp}</p>
          <div className="signal-actions">
            <button type="button" className="btn" onClick={onResetRecord}>
              {t.signalReset}
            </button>
          </div>
        </div>
      </section>

      <StrengthPanel
        source={source}
        side={side}
        trying={trying}
        result={result}
        compensation={signal?.compensationMax ?? 0}
        locked={locked}
        t={t}
        onEdit={(value) => onEdit("ati", value)}
        onTry={onTry}
      />
    </section>
  );
}

function StrengthPanel({
  source,
  side,
  trying,
  result,
  compensation,
  locked,
  t,
  onEdit,
  onTry,
}: {
  source: number;
  side: Side;
  trying: boolean;
  result?: TryResult;
  compensation: number;
  locked: boolean;
  t: Messages;
  onEdit: (value: number) => void;
  onTry: () => void;
}) {
  const id = `touch-${source}-ati`;
  const ati = side.edited.ati;
  const changed = ati !== side.tried;
  // Open by default once someone has moved away from the default.
  const custom =
    side.saved.ati !== side.defaults.ati ||
    side.edited.ati !== side.defaults.ati;

  return (
    <details className="panel strength" open={custom || undefined}>
      <summary className="strength-summary">{t.strengthTitle}</summary>
      <p className="setting-help">{t.strengthLead}</p>
      <div className="setting-row speed-row">
        <div className="speed-head">
          <label htmlFor={id}>{t.strength}</label>
          <span
            className={
              ati !== side.saved.ati ? "speed-value dirty" : "speed-value"
            }
          >
            {ati === side.defaults.ati ? `${ati}（${t.strengthDefault}）` : ati}
          </span>
        </div>
        <input
          id={id}
          type="range"
          min={ATI_SLIDER_MIN}
          max={ATI_MAX}
          step={ATI_STEP}
          value={ati}
          aria-valuetext={String(ati)}
          disabled={locked || trying}
          onChange={(e) => onEdit(e.target.valueAsNumber)}
        />
        <div className="speed-scale" aria-hidden="true">
          <span>{t.strengthWeak}</span>
          <span>{t.strengthStrong}</span>
        </div>
      </div>
      <p className="message warning">{t.strengthWarning}</p>
      <div className="strength-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={locked || trying || !changed || !isValidAti(ati)}
          onClick={onTry}
        >
          {trying ? t.strengthTrying : t.strengthTry}
        </button>
        <button
          type="button"
          className="btn"
          disabled={locked || trying || ati === side.defaults.ati}
          onClick={() => onEdit(side.defaults.ati)}
        >
          {t.strengthReset}
        </button>
      </div>
      {result && (
        <div className={`strength-result strength-${result.kind}`}>
          <div className="strength-result-title">
            {result.kind === "ok"
              ? t.strengthOk(result.value)
              : result.kind === "error"
                ? t.strengthError
                : t.strengthFailed}
          </div>
          <div>
            {result.kind === "ok"
              ? t.strengthOkText
              : result.kind === "error"
                ? t.strengthErrorText
                : t.strengthFailedText}
          </div>
          {result.kind !== "failed" && compensation > 0 && (
            <div className="strength-room">
              <div className="signal-head">
                <span className="signal-label">{t.strengthRoom}</span>
                <span>
                  {compensation} / {COMPENSATION_MAX}
                </span>
              </div>
              <div className="room-meter">
                <div
                  className={
                    compensation >= COMPENSATION_MAX * 0.9
                      ? "room-bar room-low"
                      : "room-bar"
                  }
                  style={{
                    width: `${Math.min(100, (compensation / COMPENSATION_MAX) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}
          {result.kind === "ok" && <div>{t.strengthOkCheck}</div>}
        </div>
      )}
      {(side.saved.ati !== side.defaults.ati ||
        side.edited.ati !== side.defaults.ati) && (
        <p className="setting-help">{t.strengthBoot(side.edited.ati)}</p>
      )}
    </details>
  );
}
