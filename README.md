# zmk-feature-iqs9151-settings

**IQS9151 トラックパッドの動きを、ブラウザから設定できる ZMK モジュールです。**

タップ・慣性・スクロール・円を描く操作・ピンチ・辺の操作・タッチ感度などを、ZMK Studio から変えて保存できます。

> [!WARNING]
> 開発中です。実機での動作は未確認の項目があります（後述の「確認状況」）。

設計の詳細は [DESIGN.md](./DESIGN.md) を参照してください。

---

## 🧭 目指すこと

- 🖱️ ZMK Studio から左右それぞれのパッド設定を変えて、保存する
- 🎯 ポインターの移動量・1本指のタップ・端のジェスチャーを調整する
- 🔁 スクロール・音量などの定番動作を選んで割り当てる（キー・マクロ・コンボにも対応）
- 📐 特定のキーボードの寸法に頼らず、どの基板のパッド寸法でも使えるようにする
- 📌 初期プロファイルは、2本指タップ（右クリック）だけに対応する。3本指など未使用の多指機能は Studio の設定の対象外

## 🔗 依存関係

- [zmk-driver-iqs9151](https://github.com/4mplelab/zmk-driver-iqs9151)：センサー入力と共通の処理を担当します
- Studio を使わない構成では、ユーザー向けの設定画面は出さず、ZMK の設定を直接書く方針です
- Studio 対応ビルドと非対応ビルドは、ZMK 構成リポジトリのブランチで分けます

---

## 🚀 セットアップ

### 必要なもの

- `include/zmk/iqs9151_gesture.h`（実行時のジェスチャー設定 API）を含む `zmk-driver-iqs9151`
- custom Studio RPC に対応した ZMK（`main+custom-studio-protocol` 系）

### 1. 各半分で有効にする

IQS9151 がある半分すべてに書きます。

```conf
CONFIG_ZMK_IQS9151_SETTINGS=y
CONFIG_ZMK_CUSTOM_SETTINGS=y
```

### 2. Studio から変えられるようにする（セントラル）

```conf
CONFIG_ZMK_STUDIO=y
CONFIG_ZMK_IQS9151_SETTINGS_STUDIO_RPC=y
CONFIG_ZMK_CUSTOM_SETTINGS_STUDIO_RPC=y
CONFIG_ZMK_STUDIO_RPC_RX_BUF_SIZE=128
```

### 3. ペリフェラルの設定も変えられるようにする（任意）

両方の半分に書きます。

```conf
CONFIG_ZMK_SPLIT_RELAY_EVENT=y
CONFIG_ZMK_CUSTOM_SETTINGS_SPLIT_RPC_RELAY=y
```

> [!NOTE]
> Web UI はセントラルとペリフェラルの設定を並べて表示し、変えた値だけを保存します。左右の判定はしません。ペリフェラルが複数の構成は未確認です。

### Web UI で決めること

次の設定はブラウザに保存され、キーボードには保存されません。

- セントラルを左右どちらに表示するか
- 表示言語（日本語 / English）
- テーマ（ライト / ダーク / OS に合わせる）

---

## 🖱️ 設定項目

### タップ・慣性・スクロール

| 設定 | key | 範囲 |
| --- | --- | --- |
| 1本指タップでクリック | `1f_tap` | on / off |
| 1本指タップの最大時間 | `1f_tap_ms` | 1〜1000 ms |
| 1本指タップの最大移動量 | `1f_tap_move` | 1〜1000（座標単位） |
| タップ後の再タッチでドラッグ | `1f_tapdrag` | on / off |
| 再タッチの待ち時間 | `1f_tapdrag_ms` | 1〜1000 ms |
| 2本指タップで右クリック | `2f_tap` | on / off |
| 2本指タップの最大時間 | `2f_tap_ms` | 1〜1000 ms |
| 2本指タップの最大移動量 | `2f_tap_move` | 1〜1000（座標単位） |
| ポインタ操作 | `1f_pointer` | on / off（off では1本指でカーソルを動かさない。辺の操作・タップ・2本指は動く） |
| 狭い方向の速さ | `1f_speed_narrow` | 50〜300%（パッドの狭い方向のカーソル速度。慣性にも効く。辺の操作には効かない） |
| 指を離すときの補正 | `1f_lift_ms` | 0〜60 ms（1本指の移動を遅らせ、離した時点で未送信の分を捨てる。0 でオフ） |
| カーソルの慣性 | `1f_inertia` | on / off |
| カーソルの慣性の長さ | `1f_inertia_decay` | 900〜995（10 ms ごとの速度の倍率 × 1000） |
| 2本指でスクロール | `2f_scroll` | on / off |
| 2本指スクロールの慣性 | `2f_inertia` | on / off |
| 2本指スクロールの慣性の長さ | `2f_inertia_decay` | 900〜995 |

> [!NOTE]
> タップを off にすると、そのタップのドラッグ待ちも無効になります。2本指スクロールを off にすると、2本指はタップとピンチだけになり、スクロールの慣性も止まります。

既定値は driver の Kconfig にあります（`CONFIG_INPUT_IQS9151_1F_*` / `2F_*`、慣性は `CURSOR_INERTIA_*` / `SCROLL_INERTIA_*`、補正は `LIFT_DELAY_MS`、狭い方向の速さは `CURSOR_NARROW_PERCENT`、スクロールは `SCROLL_X/Y_ENABLE`）。

### 円を描いてスクロール・ピンチ

| 設定 | key | 範囲 |
| --- | --- | --- |
| 円を描いてスクロール | `1f_circle` | on / off（driver の `CONFIG_INPUT_IQS9151_CIRCLE_SCROLL` が必要） |
| 回り始めの判定 | `1f_circle_deg` | 90〜1080°（同じ向きにこれだけ回るまではカーソルが動く） |
| 円の丸さ | `1f_circle_round` | 0〜100%（真円が 100、縦横比 5:1 の楕円が約 45。これ未満は円とみなさない。0 でオフ） |
| 回り始めの時間 | `1f_circle_ms` | 0〜3000 ms（この時間内に判定の角度まで回すと円。0 で制限なし） |
| ピンチ | `2f_pinch` | 0: オフ、1: ホイール（`INPUT_BTN_7` を押しながら `REL_WHEEL`）、2: 操作（central の `act_<s>p`）。Web UI でオンにすると 2 |
| ピンチの判定 | `2f_pinch_start` | 1〜2000（指の間隔の変化、座標単位） |

> [!TIP]
> 円の操作（`act_<s>c`）とピンチの操作（`act_<s>p`）は、Web UI の「ジェスチャー」画面で選びます。縦横スクロール・音量・ズームなど、辺の操作と同じプリセットか、マクロ・コンボを割り当てられます。方向の反転と、1段あたりの量（円は角度、ピンチは指の間隔の変化）も設定できます。ズームなど OS で変わるショートカットは、画面上部で選んだ OS のものになります。

### 保存と元に戻す

- Web UI で変えた値は、その場でキーボードに反映されます（custom settings の MEMORY 書き込み。フラッシュには保存しません）
- **「キーボードに保存」** で保存、**「元に戻す」** で保存済みの値に戻ります
- 保存しないまま再起動すると、保存済みの値に戻ります
- 保存バーはジェスチャーと辺の操作の画面で共通です。どちらの画面からでも、両方の変更をまとめて保存・元に戻せます
- 未保存の変更がある画面のタブには ● が付き、ブラウザを閉じるときに確認が出ます

値は [zmk-feature-custom-settings](https://github.com/cormoran/zmk-feature-custom-settings) に保存され、起動時と変更時に、その半分にあるすべての IQS9151 へ反映されます。

---

## 🏃 カーソル速度

左右それぞれのカーソル速度を **0.2×〜5.0×** で変えられます。値は driver の `dynamic-scaler`（`zmk,input-processor-dynamic-scaler`）が持ち、central に保存されます。

- central の半分：source 0（`ZDS_XY`）
- ペリフェラル N：source N（`ZDS_XY_N`）

各トラックパッドの listener（central で動く）に scaler を付けてください。

```dts
#include <dt-bindings/zmk/zip_dynamic_scale.h>

/ {
    central_speed: central_speed {
        compatible = "zmk,input-processor-dynamic-scaler";
        #input-processor-cells = <0>;
        type = <INPUT_EV_REL>;
        codes = <INPUT_REL_X INPUT_REL_Y>;
        scale-group = <ZDS_XY>;
    };

    peripheral_speed: peripheral_speed {
        compatible = "zmk,input-processor-dynamic-scaler";
        #input-processor-cells = <0>;
        type = <INPUT_EV_REL>;
        codes = <INPUT_REL_X INPUT_REL_Y>;
        scale-group = <ZDS_XY_1>;
    };
};

&trackpad_local_listener { input-processors = <&central_speed>; };
&trackpad_remote_listener { input-processors = <&peripheral_speed>; };
```

> [!NOTE]
> ペリフェラル用のグループ数は driver の `CONFIG_ZMK_INPUT_PROCESSOR_DYNAMIC_SCALER_SPLIT_XY_GROUPS`（既定 1）です。キーマップの `&zip_dyn_scale ZDS_XY ...` は、すべてのカーソル速度を同じ比率で変えます。

---

## 🎚️ タッチ感度（開発中）

オーバーレイの厚さや好みに合わせて、パッドの反応を左右別に変えられます（`CONFIG_ZMK_IQS9151_SETTINGS_TOUCH`、既定 y）。キーは `include/simplelab/iqs9151-settings/touch_settings.h` にあります。

| 設定 | 内容 |
| --- | --- |
| `tp_touch` | タッチと判定するしきい値（1〜255、小さいほど敏感）。カウントが「基準値 ×（1 ＋ 値 / 128）」を超えるとタッチ。離れた判定のしきい値も、driver の既定と同じ比率で追従 |
| `tp_ati` | センサー信号の大きさ（ATI Target、100〜1000）。変えると ATI をやり直すので、約 0.3 秒は入力がありません |

> [!WARNING]
> `tp_ati` を driver の既定（`CONFIG_INPUT_IQS9151_ATI_TARGETCOUNT`）以外に保存すると、起動のたびに ATI が入り、起動が約 0.3 秒遅れます。気になる場合は、その値を config の `CONFIG_INPUT_IQS9151_ATI_TARGETCOUNT` に書いてビルドし直すと、既定として扱われて遅れがなくなります。

**Web UI の「タッチ感度」画面**では、次のことができます。

- 「反応のしやすさ」（`tp_touch`）を変えながら、指の信号を反応する線と並べて確認する
- 中央の最大と端（外周 15%）の最小を記録する
- 指の信号が線の 2 倍以上なら「余裕あり」、線以上なら「ぎりぎり」と表示する（2 倍は実測で見直す予定の仮の目安）
- 「上級：センサーの信号を強くする」で `tp_ati` を選び、「この強さで試す」を押したときだけ ATI を実行する。センサーが届かない値（ATI Error）や応答がないときは元の値に戻す

指の信号は、このモジュールの独自 RPC `GetTouchSignal` で取得します。聞かれてから 3 秒間、各半分が driver のカウントを読みます（その間はフレームが少し減ります）。ペリフェラルの値は split の中継（`CONFIG_ZMK_SPLIT_RELAY_EVENT`、BLE の split のみ）で central へ送ります。

---

## 🌀 辺の操作（開発中）

パッドの辺から触れ始めて辺に沿ってなぞると、割り当てた操作をします。スクロール、音量などの段階操作、戻る／進むなどの 1 回操作が対象です。

判定と変換は driver（`CONFIG_INPUT_IQS9151_EDGE_GESTURES` と `zmk,input-processor-iqs9151-edge`）が行います。Studio を使わない構成でも devicetree で設定できます（設定方法は driver の `documents/behavior_input_processor_reference.md` を参照）。

このモジュールは辺の設定を custom settings に保存し、起動時と変更時に反映します（`CONFIG_ZMK_IQS9151_SETTINGS_EDGE`、既定 y）。キーの一覧は `include/simplelab/iqs9151-settings/edge_settings.h` にあります。

### 保存される内容

- **各半分**：各辺のオン／オフ、内側へのスワイプのオン／オフ、幅、辺に沿った有効範囲、操作を始める距離、スワイプとみなす距離（全辺共通）。パッド図用の Rx／Tx 数も読めます
- **central**：半分ごと・辺ごとの操作、出力量、方向反転、スクロールの慣性、上／右と下／左の behavior、スワイプの behavior。円（`c`）とピンチ（`p`）の操作も辺と同じ形で持ちます
  - 1 つの操作は 1 つの bytes 設定 `act_<s><e>` にまとめて保存します（設定ごとに Flash と RAM を使うため）
  - 慣性の長さは全辺共通です
  - behavior を設定していない間と、パラメータが behavior に合わない間は、devicetree の既定の binding を使います

> [!NOTE]
> nRF52840 のビルドでは、この設定に flash 約 20 KB と RAM 約 3.4 KB を使います。

### 内側へのスワイプ

辺の「内側へスワイプ」をオンにすると、その辺から触れ始めて内側へ「スワイプとみなす距離」動かしたとき、指を離さずに割り当てた操作を 1 回します。

- 対象：戻る、進む、次／前のタブ、Page Up／Down、左右のデスクトップ、Mission Control 相当、再生／一時停止、ミュート、次／前の曲、指定したキー、マクロ・コンボ
- オンの辺では、内側への動きはすべてスワイプになります。その辺からカーソル操作は始まりません
- 辺に沿ってなぞる操作とは別に設定できます（Web UI の辺の編集欄「内側へスワイプ」）

### Web UI の「辺の操作」画面

半分ごとに、パッドの辺を選んで次を設定します。

- **操作**：縦／横スクロール、音量、ズーム、戻る／進む、Page Up／Down、タブ切替、デスクトップ移動、Mission Control 相当、前／次の曲
- **出力量・方向反転・幅・有効範囲・開始距離**

操作を割り当てると、その辺がオンになります。「なし」にするとオフです。

- **慣性スクロール**：スクロールの辺では、指を離した後も 2 本指スクロールと同じ慣性で減速しながらスクロールを続けます（新しくスクロールにした辺は既定でオン）。同じパッドに触れるかマウスボタンを押すと止まります
- **慣性の長さ**：全辺共通（`act_inertia_decay`、900〜995、既定は driver の `CONFIG_INPUT_IQS9151_SCROLL_INERTIA_DECAY`）
- **幅・有効範囲**：選んだ辺のつまみをドラッグ（または矢印キー）で変えられます

#### OS ごとのショートカット

ズーム・デスクトップ移動・Mission Control 相当は、画面上部で選んだ OS（Mac／Windows／Linux。ブラウザに保存）のショートカットを割り当てます。OS を切り替えても、割り当て済みの辺は変わりません。

| OS | ズーム | デスクトップ移動 | Mission Control 相当 |
| --- | --- | --- | --- |
| Mac | ⌘ +／− | Ctrl+←／→ | Ctrl+↑／↓ |
| Windows | Ctrl +／− | Win+Ctrl+←／→ | Win+Tab／Win+D |
| Linux（GNOME） | Ctrl +／− | Super+PageUp／PageDown | Super（逆方向はなし） |

タブ切替は、どの OS でも Ctrl+Tab／Ctrl+Shift+Tab です。

音量などキー入力を使うプリセットは、runtime-macro があればそのまま選べます。なければ、Studio のロックを解除すると選べます（`&kp` の behavior ID を得るため）。

#### 操作の候補

「スクロール」「ナビ」「デスクトップ」「メディア」「その他」の種類ごとに並びます。

「その他」の **「キーを指定」** では、修飾キー（Ctrl、Shift、Alt／Option、Cmd／Win／Super）と 1 つのキーを選んで、プリセットにないショートカットを割り当てられます。

- なぞる操作は、上／右と下／左のそれぞれに設定します。スワイプは 1 つです
- `&kp` を使うので、プリセットと同じく behavior ID が必要です
- プリセットを選んでから「キーを指定」にすると、そのキーから変えられます

#### マクロ・コンボ

複数のキーを順に押す操作は、次のどちらかを辺に割り当てて使います。

- [zmk-feature-runtime-macro](https://github.com/cormoran/zmk-feature-runtime-macro) のマクロ（1 キーだけでも可）
- [zmk-feature-runtime-combo](https://github.com/cormoran/zmk-feature-runtime-combo) のコンボ

「マクロ・コンボ」を選ぶと、上／右と下／左のそれぞれに名前で選べ、マクロの手順やコンボのキー位置と出力も表示します。

- **マクロ**：一覧は常に取得できますが、選ぶ・中身を見るには Studio のロック解除が必要です（behavior ID と手順の取得に必要なため）。数の上限は `CONFIG_ZMK_RUNTIME_MACRO_COUNT`（既定 8）で、キーマップのマクロと共通です
- **コンボ**：コンボの出力 behavior を実行します。キー位置の同時押し判定、レイヤー制限、タイミングは辺には適用しません。コンボが空または無効の間、その辺は何もしません。コンボを編集すると、辺の割り当てにも反映されます

---

## ⏱️ Bluetooth の自動再接続とデモ

**「Bluetoothで接続」** で一度キーボードを選ぶと、そのページを開いている間は、接続が切れたりキーボードの電源を入れ直したりしたときに、同じ機器へ再接続を試みます。

- 電源を入れたら、キーボードで **Studio のロックを解除** してください。この機能は Studio のロックを無効にも回避もしません
- 切断すると再試行は止まります。また選び直すには、ボタンを押す必要があります
- 接続が戻っても、接続前の未保存の編集は再送されません
- 再試行の間隔は 2 秒から 15 秒まで伸びます

ブラウザが `getDevices()` で以前許可した機器を返せる場合は、再読み込みのあとも機器 ID を復元できます。ただし、ブラウザの権限は期限切れになったり、利用できなくなったりすることがあります（Electron を含む）。ブラウザや PC を再起動したあとの自動再接続は当てにしないでください。

**「デモを見る（接続不要）」** では、見本の値で設定画面を開けます。

- 値は変えて保存し、画面を試せます。ただし、保存先はページ内のメモリだけで、キーボードには何も書き込みません
- リセットと、ハードウェアの操作はできません
- 見本の値は、接続した FW の既定値ではありません。センサーの実測値も見えません
- **「切断」** でデモを終わります

ステータスの表示は、接続中・ロック中・再接続中・切断・デモを区別します。再接続の待ちでは、電源とロック解除の確認を促します。Studio が実際に状態を返すまでは、ロックの状態を断定しません。

---

## 🪟 ほかのアプリに埋め込む（`?embed=parent`）

ZMK Studio は接続を 1 つしか持てません。すでに接続を持っているホストアプリは、`<iframe>` で `?embed=parent` を付けてこの UI を表示できます。

このとき UI は、接続せずに Studio の要求を `postMessage` でホストへ渡します。また、ブランド・言語とテーマの切り替え・フッター・保存バーは表示しません。

| パラメータ | 内容 |
| --- | --- |
| `lang` | `ja` または `en` |
| `theme` | `light` または `dark` |
| `os` | `mac`、`windows`、`linux`（ページの OS 切替を隠す） |
| `central` | `left` または `right` |
| `central-label` / `peripheral-label` | 半分の呼び名 |
| `side` | 最初に表示する半分（`left` または `right`） |
| `demo` | `1` でデモ |
| `motion` | `reduce` または `full`（省略するとOSの「動きを減らす」設定に従う） |

- 保存はホストの保存バーを通します。ページは未保存の変更を報告し、ホストの要求で保存や取り消しをします
- メッセージの形式は `web/src/parentBridge.ts` の先頭に書いてあります

---

## 🧪 確認状況

| 項目 | 状況 |
| --- | --- |
| ビルドテスト（実 driver とのリンクを含む） | ✅ 確認済み |
| native_sim での起動時の反映 | ✅ 確認済み |
| driver の単体テスト・Web UI の単体テスト | ✅ 確認済み |
| 実機での手触り | ⚠️ 未確認 |
| split の中継 | ⚠️ 未確認 |
| カーソル速度の RPC と、辺の操作の実動作 | ⚠️ 未確認 |
| Web UI と FW をつないだ保存の E2E（Renode） | ⏸️ 停止中 |

辺の変換処理は、native_sim で入力を再生して確認しています。

保存の E2E（`web/e2e/rpc.spec.ts`）は止めています。
Renode 上の DUT は設定の一覧の要求に「24 件」と返しますが、一覧の中身を送る通知を 1 件も出さないため、画面に設定が出ません。
同じ画面は実機では動きます。デモの E2E（`web/e2e/demo.spec.ts`）は動かしています。

---

## ♻️ FW のデフォルトに戻す

接続後の **「FW のデフォルトに戻す」** は、接続中の各側のトラックパッド設定とカーソル速度を、FW で定義した初期値に戻します。

- 保存済みの調整と未保存の編集は置き換わります
- キー配列、マクロ・コンボ自体、Bluetooth のペアリングは変わりません
- Studio のロック解除が必要です
- 切断中の側は対象にできないため、左右を接続して実行してください

> [!IMPORTANT]
> カーソル速度の初期値を取得するため、この変更を含むモジュールで FW を再ビルドしてください。旧 FW が速度の初期値を返さない場合は、値を推測せず初期化を開始しません。
>
> 初期化後の読み直しが失敗した場合は、成功とは表示しません。ただし、すでに戻った値を自動的に元の調整値へ巻き戻すことはありません。

---

## 📜 サードパーティのライセンス

Web のビルドは、バンドルに入っている npm パッケージとライセンス文を `licenses.txt` に書き出します（`index.html` と同じ場所）。ページのフッターからリンクしています。
