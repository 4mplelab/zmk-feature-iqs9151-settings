// Touch sensitivity of each split half: tp_touch and tp_ati in this module's
// custom settings (include/simplelab/iqs9151-settings/touch_settings.h).

export const TOUCH_KEY = "tp_touch";
export const ATI_KEY = "tp_ati";

// The slider's span of the touch set threshold. The firmware takes 1..255;
// outside this the pad is either touched by air or hard to touch at all.
export const TOUCH_MIN = 6;
export const TOUCH_MAX = 90;
// Matches IQS9151_SETTINGS_TP_ATI_MIN/MAX; the slider moves in STEP.
export const ATI_MIN = 100;
export const ATI_MAX = 1000;
export const ATI_SLIDER_MIN = 200;
export const ATI_STEP = 50;
// What the driver uses without a stored value (CONFIG_INPUT_IQS9151_*).
export const TOUCH_DEFAULT = 30;
export const ATI_DEFAULT = 400;
// ATI Compensation is 10 bits: at this value the sensor has no room left.
export const COMPENSATION_MAX = 1023;

// The driver's enum iqs9151_touch_ati_state.
export const ATI_STATE = {
  none: 0,
  running: 1,
  ok: 2,
  error: 3,
  failed: 4,
} as const;

/** The touch line: a channel counts as touched above reference x (1 + set/128). */
export function touchLinePercent(touchSet: number): number {
  return Math.round((touchSet / 128) * 100);
}

/**
 * The slider runs from less to more responsive, so it moves opposite to the
 * threshold value.
 */
export const sliderFromTouch = (touchSet: number) =>
  TOUCH_MAX + TOUCH_MIN - touchSet;
export const touchFromSlider = (position: number) =>
  TOUCH_MAX + TOUCH_MIN - position;

export type Margin = "ok" | "low" | "short" | "unknown";

/**
 * How comfortably a peak clears the touch line. Room to spare is taken as
 * twice the line, a working assumption until measured on more pads.
 */
export function marginOf(peakPermille: number, touchSet: number): Margin {
  if (peakPermille <= 0) return "unknown";
  const line = (touchSet / 128) * 1000;
  if (peakPermille >= line * 2) return "ok";
  if (peakPermille >= line) return "low";
  return "short";
}

/** The weakest touch seen: an edge touch if any, else the middle, else now. */
export function weakestPeak(signal: {
  peakPermille: number;
  centerMaxPermille: number;
  edgeMinPermille: number;
}): number {
  return (
    signal.edgeMinPermille || signal.centerMaxPermille || signal.peakPermille
  );
}

export const isValidTouch = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= 255;

export const isValidAti = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= ATI_MIN &&
  value <= ATI_MAX;
