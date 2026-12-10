import type {
  Request,
  Response,
} from "./proto/simplelab/iqs9151-settings/iqs9151_settings";
import type { Setting } from "./proto/cormoran/zmk/custom_settings/custom_settings";

export async function restoreFirmwareDefaults(
  settings: {
    moduleIndex: number;
    list: (defaults?: boolean) => Promise<Setting[]>;
    reset: (source: number) => Promise<void>;
  },
  call: (request: Request) => Promise<Response | undefined | null>
) {
  const own = (items: Setting[]) =>
    items.filter(
      (s) => s.customSubsystemIndex === settings.moduleIndex && s.value
    );
  const before = own(await settings.list(true));
  if (!before.length)
    throw new Error("設定を取得できません。接続を確認してください。");
  const speed = (await call({ getPointerSpeed: {} }))?.pointerSpeed;
  if (!speed)
    throw new Error("初期速度を確認できません。FWと接続を確認してください。");
  if (
    speed.speeds.length &&
    (!speed.defaultScaleX10 ||
      speed.defaultScaleX10 < speed.minX10 ||
      speed.defaultScaleX10 > speed.maxX10)
  ) {
    throw new Error(
      "このFWは初期速度の取得に未対応です。最新の設定モジュールを組み込んでください。"
    );
  }
  for (const source of new Set(before.map((s) => s.source)))
    await settings.reset(source);
  for (const item of speed.speeds) {
    const result = await call({
      setPointerSpeed: { source: item.source, scaleX10: speed.defaultScaleX10 },
    });
    if (!result?.pointerSpeed || result.error)
      throw new Error(
        result?.error?.message || "カーソル速度を戻せませんでした。"
      );
  }
  // A lost peripheral or a partial reset is an error, not a success notice.
  const after = own(await settings.list(true));
  for (const previous of before) {
    const current = after.find(
      (s) => s.source === previous.source && s.key === previous.key
    );
    if (!current || current.hasUnsavedValue || current.defaultValue) {
      throw new Error(
        "初期化を確認できない設定があります。左右の接続を確認して再実行してください。"
      );
    }
  }
  if (speed.speeds.length) {
    const actual = (await call({ getPointerSpeed: {} }))?.pointerSpeed;
    if (
      speed.speeds.some(
        (item) =>
          actual?.speeds.find((s) => s.source === item.source)?.scaleX10 !==
          speed.defaultScaleX10
      )
    ) {
      throw new Error("カーソル速度の初期化を確認できませんでした。");
    }
  }
}
