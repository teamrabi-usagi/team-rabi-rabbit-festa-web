# team-rabi-rabbit-festa-web

TeamRABI「ラビットフェスタ」（旧名ラビットエイト）のWeb版。ひとりで遊ぶCPU対戦（あなた1人＋CPU 2〜4人・サーバーなしでも動く）と、友達と遊ぶオンライン対戦（3〜5人。空いた席はCPU）。ルールは [docs/rules-v3.md](docs/rules-v3.md)（末尾に「実装で決めたこと」）。

- カードは数字0〜12の79枚。**0が一番強い**。各数字の枚数は数字と同じ（0だけ1枚、12は12枚）。★は数字の小さい順に★0〜★78。
- 強さの向き：ふだんは **小さいうさぎコンテスト！**（★が小さいほど強い）、革命中は **大きいうさぎコンテスト！**（★が大きいほど強い）。場のそばの「強さの向きカード」（表＝小さい・裏＝大きい）と画面上部の表示で分かる。

## 遊び方

```bash
npm install
npm run dev:server   # オンライン対戦のサーバー（http://localhost:3000、Socket.IO）。CPU対戦だけなら不要
npm run dev          # http://localhost:5173/ を開く（/socket.io は 3000 番へ proxy）
```

本番相当で確認するなら `npm run build && npm start`（http://localhost:3000/。サーバーがビルド済みのクライアントも配る。ポートは環境変数 `PORT`）。

### オンライン対戦（友達と）

- 開始画面の「友達とオンラインで遊ぶ」（`/?online=1`）で名前を入れて「部屋を作る」。4文字の合言葉と招待URL（`/?room=ABCD`）が出るので友達に送る。友達は招待URLを開くか、合言葉を入れて「入る」。
- ホストが人数（3〜5人。人が足りない席はCPU）・手番の制限時間（30／60／90／180秒・なし）・CPUの速さ・ルール設定を決めて「ゲーム開始」。人は5人まで。始まった部屋には途中から入れない。
- ルールの判定はすべてサーバー（`src/shared` のエンジン）。各プレイヤーには自分の手札だけが届き、他人の手札・山札の中身は届かない。
- 手番の人が制限時間まで操作しないと、CPUが代わりに1手動かし、その人は「自動」になる（次の手番からは5秒で代わりに動く。自分で操作すれば元に戻る）。切断中の人の手番は10秒（`DISCONNECT_GRACE_SEC`）でCPUが代わりに動く。ゲームの途中で「部屋を出る」と、その席はゲームの終わりまでCPUになる。
- 切断・再読み込みしても、同じ端末で開き直せば席に戻れる（同じタブの再読み込みは自動、ブラウザを開き直したときは「この席に戻る」）。
- ラウンドの結果のあとは、だれか1人が「次のラウンドへ」を押すと全員が次へ進む。ゲーム終了のあとは、ホストの「同じメンバーでもう一度」で同じ部屋の待合室に戻り、ルール・人数を選び直して始める（「同じ設定ですぐ始める」もある）。
- 「部屋を出る」はゲーム中・待合室・ゲーム終了のどこからでも押せる。出ると保存していた席の情報を消してトップに戻る。ホストが出ると、残っている次の人がホストになる（最後の1人が出ると部屋は消える）。
- ホストはゲームの途中でも「テーブルを作り直す」で全員を待合室に戻せる（確認を出し、ほかの人の画面にはお知らせが出る）。
- 保存していた席の部屋が消えていたら（サーバーの再起動など）、その席の情報は自動で忘れて入口に戻る。
- 部屋はサーバーのメモリだけにある（再起動・再デプロイで消える。誰も接続していない部屋は1時間で消える）。
- 環境変数：`PORT`（既定 3000）・`TURN_TIMEOUT_SEC`（部屋を作ったときの制限時間の既定値。既定 60）・`DISCONNECT_GRACE_SEC`（既定 10）。`/healthz` は `{"ok":true,"rooms":N}`。

#### 友達とローカルで試す

同じ Wi-Fi なら：`npm run build && npm start` → 自分のPCのIPアドレス（例 `http://192.168.1.23:3000/`）を友達に開いてもらう（Windows のファイアウォールで Node.js の受信を許可する）。1台で試すなら、ふつうのウィンドウとシークレットウィンドウなど、別のブラウザ（プロファイル）で開く。

### 公開（Render）

GOTOJAIL! と同じ「1 Web Service」構成（Express + Socket.IO が dist/client も配る）。`render.yaml`（Blueprint・free plan・main ブランチ・`npm ci && npm run build` → `npm start`・ヘルスチェック `/healthz`）。DB は使わない。

### ひとりで遊ぶ（CPU対戦）

- 開始画面で CPU の人数・CPU の速さ・ルール設定（【オプション】の項目）を選んで「ゲーム開始」。
- 設定は URL でも指定できる（例：`/?cpus=4&festaMax=4&passDraw=none&abilities=kiri,revolution&specialInHand=1&lives=3&speed=fast&seed=42&autostart=1`）。`seed` を付けると配札が毎回同じになる。`autostart=1` で開始画面をとばす。
- `passDraw` はパスしたときの引き方：`forced`（既定・山札から必ず1枚引く。山札がなければ引かない）／`optional`（山札から引いてもよい）／`none`（引かない）／`swap`（山札から1枚引いて1枚捨てる・試験用）。どれでも捨て札の山からは引けない。
- 特殊カードの8切りは、手札の8を含む組を出すときに一緒に使う（「特殊カードで8切りにして出す」ボタン）。場を上回れるときと何もない場への切り出しで使え、出したら場を流して続けて出せる。
- `cut8` は8切りつきの8：`off`（既定・なし）／`weakest`（8の中でふだん一番弱い★36）／`strongest`（一番強い★29）。選んだカードを含む組を出すと、場を流して続けて出せる。カード一覧（`?gallery=1&cut8=weakest` など）・カードの印・サマリーカードの裏の項目は、選んだときだけ出る。
- 捨て札拾い（場を上回って出したら、直前に場にあった組を手札に加えてもよい）は既定でなし。`takeField=1` か、開始画面・オンラインの部屋の設定の「捨て札拾い」でオンにできる（オンのときだけサマリーカードの裏に項目が出る）。
- 捨て札の山は1つ（「除外」はない）。空から始まり、手札構築で捨てたカードと、場が流れたときの場のカード（出した順・最後に出したカードが一番上）が入る。山札にリシャッフルして戻すことはなく、だれも捨て札の山からは引かない。
- フェスタ・オーバーフェスタは、場が強くならなくても足してよい：連番は場の一番上の次か一番下の前のどちらへも、同じ数字は★に関係なく足せる。場の強さは足したカードを含めた組の強さで計算し直す（革命中も同じ。前の `festaRev` の設定はなくした）。
- ラビット8：同じ数字8枚以上か、手札ちょうど8枚の8連番（例：3〜10）で、いつでも宣言して上がれる。設定：`r8`（必要な枚数・既定8）／`r8wild=0`（同じ数字で特殊カードをワイルドとして数えない）／`r8straight=0`（連番をなくす）／`r8straightWild=1`（連番でもワイルドを数える。既定は数えない）／`r8wildTop=0`（連番の一番強い数字をワイルドで埋めない）。8枚以上ある数字は8〜12（7は特殊カードをワイルドとして数えたときだけ）。
- カード一覧（デザイン確認）：`/?gallery=1`。通常カードの上端と下端の真ん中の●の数は、その数字のカードの枚数（0と1は1個 … 12は12個）。一番強い0は金の枠と後光・王冠のうさぎ。強さの向きカード（表・裏）とサマリーカードも並ぶ。

## 構成

gotojail / rrrr と同じ流儀（TypeScript + Vite + Vanilla TS + Vitest + Express + Socket.IO。tsconfig は strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes、ESM で相対 import は `.js` 付き）。

- カード構成は `RuleOptions.deckLayout`（シミュレーション用。画面・URLからは指定しない）。既定 `small-strong`：数字0〜12・枚数＝数字・ふだん★が小さいほど強い。カードIDは数字の昇順（同じ数字は★の小さい順）で、★ = ID。オプションの `count-equals-number`（同じカードで★が大きいほど強い）と `rare-strong`（2026-12-07 までの既定：数字1〜13・★1〜★79・★が大きいほど強い）も残してある。
- 強さの向きは `rules/cards.ts` の `bigStarStrong(revolution)`（今の向きで★が大きいほど強いか）・`comboStrength`（組の強さ＝ふだん一番強いカードの★）・`contestName(revolution)`（「小さいうさぎコンテスト！」「大きいうさぎコンテスト！」）にまとめてあり、組の比べ方・ワイルドの位置・CPU の評価はこれを使う。
- `src/shared/` … ルールエンジン（純粋ロジック。DOM 非依存。乱数は引数で差し替え）
  - `types.ts` … ルール設定値 `RuleOptions`（既定値 `DEFAULT_RULES` は文書の太字）
  - `rules/cards.ts`（カードと★）、`rules/combos.ts`（組の判定・強さ比較）、`rules/rng.ts`
  - `game/engine.ts` … `createGame` / `applyAction` / `startNextRound` と、出せるかどうかの判定（`playOptions` / `canFesta` / `abilityAvailability` など）
  - `game/cpu.ts` … CPU の思考（v3bsim.js と同じ考え方）
  - `game/view.ts` … 1人から見える情報 `toPlayerView`（オンライン対戦ではこれを各自へ送る）と、そこから出せるかどうかの判定用の状態を組み立てる `stateFromView`（見えないカードは枚数だけ）
  - `online.ts` … オンライン対戦の通信の型（Socket.IO のイベント）と部屋の設定 `RoomSettings`
- 捨て札の山は一番上だけが見える：`toPlayerView` は一番上と枚数だけを渡し、CPU は一番上と自分が置いたカード（`PlayerState.ownDiscards`）と、この場に出たカードだけで判断する。
- 場が流れるまでに出したカードは `GameState.played`（出した順）にためておき、流れたらその順で捨て札の山 `GameState.discard` へ移す。場を上回って出した人が直前の組を手札に加えるかを選ぶ間は `GameState.pendingTake` にその組が入る（行動 `{ type: 'takeField', take }`）。
- `src/server/` … オンライン対戦のサーバー（`index.ts`＝Express + Socket.IO・`/healthz`・dist/client の配信、`rooms/roomStore.ts`＝部屋・合言葉・再接続トークン（SHA-256 の hash だけ持つ）、`game/onlineGame.ts`＝部屋ごとのゲーム進行・CPUの席・時間切れと切断中の代わりの1手、`socket/handlers.ts`＝イベントの配線）
- `src/client/` … 画面（`table.ts` が画面の操作役（オフライン・オンライン共通）、`app.ts` がCPU対戦の進行役、`online/onlineApp.ts` がオンライン対戦の進行役、`ui/lobby.ts` が部屋の画面、`ui/gameView.ts` が描画、`ui/cardArt.ts` がカードの SVG）
- `tests/` … Vitest

## テスト

```bash
npm test             # 既定の small-strong（0が最強・革命で逆・フェスタの向き・ワイルド・ラビット8の対象・強さの向きカード、tests/smallStrong.test.ts）と、旧構成 rare-strong で書いたテスト（tests/legacyRules.ts を読み込むファイル）＋ルールエンジンの単体テスト＋捨て札の山・捨て札拾い（takeField、既定なし）のテスト＋カードの●の数＋CPUだけで3・4・5人のゲームを各100回（パスで引くのは山札だけ・捨て札の山をリシャッフルしないこと・捨て札拾いの選択が既定で起きないことの確認も同じ300ゲーム＋捨て札拾いありの60ゲーム＋比較用に optional の102ゲーム）＋オプション違い220回＋8切り・オーバーフェスタの使用確認45回＋同じ数字の場へのフェスタの使用確認90回＋4枚以上の場に同じ枚数の組を出す確認300回＋ラビット8（必要枚数を減らした180ゲームと既定の300ゲーム。同じ数字と8連番の回数を数える）＋8切りつきの8（★64・★68の両方の単体テストと、★68での3・4・5人×100ゲーム）
npm run typecheck
```

オンライン対戦の確認：`npm test` の `tests/onlineGame.test.ts`（部屋ごとの進行・時間切れ・切断中・他人の手札を送らない・`stateFromView` の判定が本物と同じ）と `tests/onlineSocket.test.ts`（Socket.IO で部屋の作成・参加・開始・手番の進行・再接続・2人＋CPUでゲーム終了まで）。ブラウザ3つでの確認（Playwright）：`npm run build && PORT=3100 npm start` を起動したまま `node scripts/online-check.mjs http://localhost:3100/`（ホストが部屋を作り、友達が招待URLで入り、2人＋CPU2人で画面を操作してゲーム終了まで遊ぶ。途中で友達を再読み込みして同じ席に戻る・3人目は始まった部屋に入れない。`screenshots/online-01`〜`11`）。部屋を出る・作り直す・もう一度・消えた部屋の席の情報を忘れる・ひとりで遊ぶのをやめる、の確認は `node scripts/rebuild-check.mjs http://localhost:3100/`（`screenshots/rebuild-01`〜`14`）。

ブラウザで最後まで遊ぶ確認（Playwright）：`npm run dev` を起動したまま `npm run screenshots`。`screenshots/` に各場面の画像ができる（引数：`node scripts/playthrough.mjs <URL> <CPU人数> <seed> <ファイル名の接頭辞>`）。

4枚以上の場に同じ枚数を出す場面の確認：`node scripts/big-field-check.mjs <URL>`（seed 固定で自分の手番まで進め、場と手札を置きかえて 1〜7 の7枚の階段に 4〜10 を出す。`screenshots/16-big-field-select.png`・`17-big-field-played.png`）。ワイルドの解釈ボタンの確認：`node scripts/wild-check.mjs <URL>`。フェスタの確認：`node scripts/festa-check.mjs <URL>`（ペアの場に同じ数字を足す・革命中のペアの場・階段に足す。`screenshots/18`〜`23`）。ラビット8の確認：`node scripts/rabbit8-check.mjs <URL>`（CPUの手番中にあなたが宣言する・CPUが7枚＋ワイルドで宣言する。`screenshots/24`〜`26`）。8連番のラビット8と捨て札拾いの設定の確認：`node scripts/straight-takefield-check.mjs <URL> [オンラインのURL]`（開始画面のルール設定・手札9枚ではボタンが出ない・3〜10の8連番で宣言・サマリーカードの裏（既定／捨て札拾いあり）・オンラインでホストが捨て札拾いをオンにすると参加者の待合室とゲーム画面に出る。`screenshots/60`〜`67`）。捨て札の山・パス・場のカードを加える場面の確認：`node scripts/pass-draw-check.mjs <URL>`（手札構築は山札からだけ・場を上回った後の「場にあったカードを手札に加える／加えない」・パスで山札から自動で1枚・場が流れて場のカードが捨て札の山の一番上に・山札0枚でパスしても引かない。`screenshots/27`〜`31`）。`npm run screenshots` の `07-take-field.png` も、場のカードを加えるかを選ぶ場面。カード一覧：`node scripts/shot.mjs "<URL>?gallery=1" screenshots/08-card-gallery.png`。 特殊カードの8切りの確認：`node scripts/kiri-check.mjs <URL>`（ダイアログ・8切りを使うモード・「特殊カードで8切りにして出す」・発動・切り出し・サマリーカード・カード一覧。`screenshots/45`〜`53`）。

特殊カードの能力の組み合わせの比較（CPUだけ・4人・1条件100ゲーム。1本ずつ低優先度で）：`start /b /wait /belownormal node node_modules\vite-node\vite-node.mjs scripts\ability-sim.ts -- run base all`（制限なし）・`-- run base kiri`（1人だけ8切りに限る。revolution・wild・overFesta・none も同じ）を順に回し、`node node_modules\vite-node\vite-node.mjs scripts\ability-sim.ts -- report` で表にする。

CPUだけのゲームが最後まで終わるかの確認（既定のルール・1本ずつ低優先度で）：`start /b /wait /belownormal node node_modules\vite-node\vite-node.mjs scripts\cpu-games-check.ts -- <人数> [ゲーム数]`（例：`-- 4 100`）。
