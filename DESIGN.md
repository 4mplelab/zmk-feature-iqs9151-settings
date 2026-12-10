# 設計方針

この文書ではモジュールの技術設計と実装前に解決する課題を扱う。

## 役割

- `zmk-driver-iqs9151`: IQS9151のドライバー、座標入力、センサーに共通するランタイム処理。
- `zmk-feature-iqs9151-settings`: 操作設定、設定の保存、Studio RPCとStudio UI。
- Studioを使わない構成では、この機能モジュールを含めず、ZMK設定ファイルを直接編集する。Studio対応/非対応のファームウェアは構成リポジトリのブランチで分ける。

この分割により、センサー入力ドライバーにStudio専用依存を持ち込まず、設定機能を必要な構成だけに追加できる。

## 設定UIの方向性

左右のパッドを並べて表示し、それぞれ独立に設定する。パッドの有効領域と端のジェスチャー幅を視覚的に示し、必要なら調整できるようにする。Rx/Tx数は形状の概算に使えるが、実際の有効寸法はボード側の定義を優先する。左右どちらか一方だけの構成も許容し、左右とcentral/peripheralの役割を混同しない。

## 入力と動作

- 1本指: ポインター、タップ、ドラッグ、および設定した端の操作。
- 2本指: タップのみ。LisM向け初期割り当ては右クリック。
- 3本指: 初期状態では無効。
- 端の標準動作候補: 縦/横スクロール、音量、戻る/進む、ページ移動、メディア曲送り。連続動作は速度を調整し、戻る/進むなどの離散動作には速度設定を設けない。
- 標準候補に加え、キー、マクロ、コンボへの割り当てを可能にする。既存のruntime-macro/runtime-combo等とのAPI互換性を実装前に確認する。

## LisM向けの通常ジェスチャー設定

Studioでは辺操作だけでなく、LisMで使う通常操作も設定できるようにする。設定値として用意するエンドユーザー向け項目は、基本的にStudio UIから調整可能にする。一方、LisM向け初版の操作範囲は1本指・2本指に限定し、センサーのboard-specificな較正値や使わないジェスチャーまでUIへ出さない。

- 1本指: ポインター移動量、タップクリック、ドラッグ関連とそのユーザー向け判定値を調整対象にする。
- 2本指: タップのみ。LisM既定は右クリック。2本指スクロール/ピンチなどは初版UIの対象外。
- 3本指: LisM向け初版UIの対象外。
- 辺操作は別設定として、辺幅・動作・連続動作の出力量等をStudioから調整する。

| 設定群 | Studioでの扱い | LisM向け初期値/制約 |
| --- | --- | --- |
| ポインター移動量 | 調整可能。driverのdynamic scaler（XY group、x10整数）を使い、左右共通値とする | トラックパッドのlistenerにdynamic scaler processorを配置する必要がある。runtime-input-processorはトラックボール等の別入力用で、ここでは使わない |
| 1Fタップ | 有効/無効、tap時間、移動しきい値を調整可能にする | 有効 |
| 1Fタップ後ドラッグ | 機能の有効/無効と再タッチ待ち時間を調整可能にする | 既存driverのdeferred-click/drag機構を利用できるか確認 |
| 2Fタップ | 有効/無効、tap時間、移動しきい値を調整可能にする | 有効、右クリック。2F tap-dragは初版対象外 |
| 端操作 | 辺ごとの有効幅、動作、連続操作の出力量を調整可能にする | 前節の初期操作方針に従う |
| 3F、ATI/解像度/回転/電極較正 | LisM向けStudio UIには出さない | 基板profile/developer設定 |

ドライバーの現行Kconfigには1F/2F tap enable、tap最大時間、移動しきい値、deferred-click/drag enable、2回目タッチ待ち時間があるが、現在はコンパイル時設定である。Studioから調整する項目はdriver側のruntime APIと結び付ける。カーソル量はdriverのdynamic scaler API（XY scale、x10値）が利用候補。既定値の反映、保存、両側センサーへの適用範囲、実際のイベントpipelineに接続されているかは実装前に確認する。ICのATI、電極/座標、回転、タッチ閾値などのboard-specific設定を一般ユーザー向けStudio設定へ混ぜない。

## 左右パッド間のドラッグ

左右いずれかでドラッグ中は、両側で新たな端ジェスチャーを開始せず、ポインター移動として扱う。端ジェスチャー中にドラッグが始まった場合は、それ以降の端出力を止める。この状態を分割構成で共有する方法は未実装であり、RPCやイベントの責務を決めてから実装する。

## 依存APIの現状（調査済み）

- driverの1F/2F/3F判定値（tap時間、移動しきい値、tap-drag待ち時間、enable）はすべてcompile-time Kconfigで、runtime APIはない。
- driverの出力は`INPUT_BTN_*`のkeyと`REL_X/Y`・`WHEEL/HWHEEL`のrelのみ。絶対座標はdriver内部にしかない。端判定は診断ログ用の実装のみ。
- driverには模擬frameを注入するtest hook（`CONFIG_INPUT_IQS9151_TEST`）がある。
- ZMKの`zmk,input-split`はevent type/code/valueを汎用に転送する。peripheralのdriverが追加したinput eventもcentralへ届く。
- `zmk-feature-custom-settings`はsplit relay（`CONFIG_ZMK_SPLIT_RELAY_EVENT` + `CONFIG_ZMK_CUSTOM_SETTINGS_SPLIT_RPC_RELAY`）でperipheralの設定を読み書きでき、behavior binding型の値を持てる。
- runtime macroはbehaviorとして呼べる。runtime-comboは`zmk_runtime_combo_read()`で出力behaviorを読める。

## 構成

### driver（`zmk-driver-iqs9151`）に追加するもの

1. 通常ジェスチャーのruntime設定API。Kconfig値を既定値とし、1F/2Fのtap enable・時間・移動しきい値、1F tap-drag待ち時間を実行時に変更できるようにする。
2. 端ジェスチャーの判定。辺ごとの幅・有効区間（始点/終点）・認識開始距離をruntime設定として持つ。辺で触れ始めた接触だけを候補にし、認識後は通常のカーソル出力の代わりに端イベントを出す。
3. 端イベントは抽象的なinput eventとして出す（辺、方向、辺に沿った移動量）。input-splitでそのままcentralへ届く。具体的なevent code割当はdriver側で定義する。
4. 端イベントにはカーソル換算の移動量も含め、central側でドラッグ中に通常移動へ戻せるようにする。

Studioへの依存は持ち込まない。

### この機能モジュール

- **central**: 端イベントを受け取るinput processorを提供する。割当に従ってscroll/音量等の出力やbehavior呼出しへ変換する。いずれかのパッドでマウスボタンを保持している間は、新しい端操作を開始せず、端イベントを通常のカーソル移動として出す。
- **sensorを持つ各半分**: 端の幅・有効区間・認識開始距離と通常ジェスチャーの設定をcustom settingsとして登録し、起動時と変更時にdriverのruntime APIへ反映する。peripheral側はsplit relayで設定する。
- **割当**: 辺と方向ごとに次のどれかを選ぶ。
  - 連続操作（縦/横スクロール）: 速度と方向反転を設定
  - 段階操作（音量等）: 1段階あたりの移動量でbehaviorを繰り返す
  - 1回操作（戻る/進む等）: 1接触につき1回behaviorを呼ぶ
  - behaviorは任意のbinding（キー、マウス、runtime macro）またはruntime-comboの番号で指定する。コンボを指定した場合はその出力behaviorを呼び、コンボが削除・無効なら何もしない（UIで未設定と表示）。
- **ポインター移動量**: driverのdynamic scaler APIを呼ぶ。

### 未決の技術課題

1. 端イベントのevent code・値の範囲と、input-split上の転送量。
2. ボタンを接触の途中で離した場合の再判定タイミング（案: その接触が終わるまで通常移動を維持）。
3. 同じ側に複数パッドがある構成での識別。
4. 任意サイズ基板向け寸法メタデータの形式と、未指定時の概略表示。
5. custom settingsのkey設計、relay payloadに収まるサイズ、schema互換。

## 現在の状態

- 実装済み: driverのruntime設定API（`iqs9151_gesture_config_get/set`）、1F/2Fタップ設定のcustom settings登録と反映（`src/gesture_settings.c`）、Web UIのタップ設定画面。
- タップをoffにした場合はdriverのtap-dragフラグも落とす（driverはKconfig同様、tap-dragが有効ならtap無効でもボタンを押すため）。2F tap-dragはユーザー設定にせず、2F tapがonの間はKconfig既定値を使う。
- Web UIは4mple Labサイトと同じ見た目（グレー地・細い枠線・ロゴの濃赤のみをアクセント）。表示言語（日本語既定/English）、テーマ（ライト/ダーク/OSに合わせる）、セントラルの表示位置（既定は右）はブラウザのlocalStorageに保存し、キーボードには保存しない。1列表示ではセントラルを先頭にする。左右（Left/Right）の判別は当面しない。
- テンプレート由来のサンプルRPC（`sample`）とsplit relayのサンプルは削除した（proto のフィールド番号1・2は`reserved`）。Renode試験はカーソル速度の取得、BLE試験はRPCの往復だけを確認する内容に置き換えた。
- 辺の操作画面ではパッドを基板のRx/Tx数から描く。Rx/Tx数をWebへ渡す手段は未実装。
- ポインター移動量: driverのdynamic scalerに左右別のカーソルグループを追加し、本モジュールのRPCで読み書きする。
- 辺の操作: driverが判定（辺キー＋REL）と変換処理（`zmk,input-processor-iqs9151-edge`）を持ち、本モジュールはcustom settingsで保存・反映し、Webで編集する。任意キーは専用のキー選択を作らず、runtime-macroのマクロとruntime-comboのコンボで代替する。コンボはbehavior ID 0xFFFF＋コンボ番号で保存し、反映時にコンボの出力behaviorへ解決する。
- タッチ感度: driverに実行時API（`zmk/iqs9151_touch.h`）を追加。しきい値とATI目標値はシステムワークキューでICへ書く（イベントモードではRDYが来ないため、窓の外で再試行する）。ATI目標値の変更時はTPのATIだけやり直し、結果（成功 / ATI Error / 応答なし）と補償値の最大を返す。本モジュールは各半分の `tp_touch` / `tp_ati` をcustom settingsで保存・反映する（`src/touch_settings.c`）。設定は今の仕組みで左右に中継し、実測値（指の信号・ATIの結果）は独自RPC `GetTouchSignal` とsplitの中継イベント（`Itm` セントラル→ペリフェラル、`Itr` ペリフェラル→セントラル、`src/touch_signal.c`）で集める。ATI目標値は使う人が選ぶオーバーレイに合わせる調整なので、基板の初回校正とは分けて日常用の画面に置く（上級としてたたむ）。

## Restore firmware defaults (2026-11-09)

The web UI resets only this module's custom settings, source by source, using
`reset_settings` with `custom_subsystem_index` set. It never calls the Studio
core factory reset, resets keymaps, or changes Bluetooth pairing. The existing
registry reset deletes persisted overrides and applies registered runtime/compile
defaults, including board-defined edge actions.

Cursor speed lives outside that registry. `PointerSpeedResponse.default_scale_x10`
(field 4) exposes `CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER_DEFAULT_SCALE_X10`;
the UI restores every reported cursor group through the existing setter. An
older FW reporting cursor groups but not the default is rejected before writes.
No extra driver state, settings registry entries, or new RPC operations are added.
The response adds one uint32 field without changing the request, the maximum
array count, or the configured Studio transport buffers.

Reset suspends/remounts all page editors and drains pending live-preview writes
before changing settings. It reads settings and cursor speeds back afterwards,
and reports an error on a missing source or a nondefault value. Partial failure
is not transactional: the user is told that some settings may have been restored.
Disconnected sources cannot be reset and must be reconnected before retrying.

A same-origin parent frame may request a reset using `lism:reset-defaults` plus
`requestId`. The settings UI still requires its confirmation dialog and an
unlocked Studio session; `lism:reset-result` reports success/failure to that exact
parent origin. The exhibition app resets its local board only after success.

## Connection lifecycle and offline demo (2026-11-10)

The web UI owns its connection instance. Manual Bluetooth selection uses the
browser picker once, then retains that exact BluetoothDevice for retries.
The local adapter rebuilds GATT services/characteristics and notifications on
every connection. A single reconnect scheduler uses 2–15 s backoff; manual
Disconnect, demo entry and component disposal cancel attempts and timers.
Transport setup and the existing RPC handshake both have timeouts. There are no
firmware, protocol, Studio lock or pairing-policy changes. The user must unlock
Studio physically after power-on. The UI reports an observed lock separately
from a reconnect wait where power/lock cannot yet be determined.

Previously remembered BLE IDs are used only with getDevices() when supported
and still authorized by the browser. No automatic picker, device-name fallback,
or global navigator patch is used. Browser/Electron restarts can require a new
manual connection. No unsaved values are replayed after disconnect.

Demo mode supplies an in-memory RpcConnection with illustrative settings for two
sources to the existing pages. It has no transport. Settings writes (memory and
persist) and cursor speed changes are kept in that endpoint only, so the pages
can be tried and saved as with a keyboard; nothing survives the page. Reset is
rejected. No Jest helpers ship in the production bundle. Demo is clearly
labelled, suppresses the reset control and reports unknown live sensor
measurements. The normal connection is stopped
before entering demo; a late permission lookup cannot restart it.

Connection state is also published to an exact same-origin parent for exhibition
status display. It never represents Bluetooth HID input state; the Mac shell
queries that separately. Heartbeats let the shell mark stale status as unknown.
Tests cover scheduler backoff/cancellation, GATT reconnect/notifications/timeout,
same-device reconnect without another picker, late restore cancellation,
the in-memory demo RPC and all existing demo pages. Native firmware tests remain
unchanged because the firmware/GATT server contract is unchanged.
