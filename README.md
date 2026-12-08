# team-rabi-rabbit-eight-web

TeamRABI「ラビットエイト」のWeb版（1台のブラウザで、あなた1人＋CPU 2〜4人）。ルールは [docs/rules-v3.md](docs/rules-v3.md)（末尾に「実装で決めたこと」）。

- カードは数字0〜12の79枚。**0が一番強い**。各数字の枚数は数字と同じ（0だけ1枚、12は12枚）。★は数字の小さい順に★0〜★78。
- 強さの向き：ふだんは **小さいうさぎコンテスト！**（★が小さいほど強い）、革命中は **大きいうさぎコンテスト！**（★が大きいほど強い）。場のそばの「強さの向きカード」（表＝小さい・裏＝大きい）と画面上部の表示で分かる。

## 遊び方

```bash
npm install
npm run dev          # http://localhost:5173/ を開く
```

本番相当で確認するなら `npm run build && npm run preview`（http://localhost:4173/）。

- 開始画面で CPU の人数・CPU の速さ・ルール設定（【オプション】の項目）を選んで「ゲーム開始」。
- 設定は URL でも指定できる（例：`/?cpus=4&festaMax=4&passDraw=none&abilities=kiri,revolution&specialInHand=1&lives=3&speed=fast&seed=42&autostart=1`）。`seed` を付けると配札が毎回同じになる。`autostart=1` で開始画面をとばす。
- `passDraw` はパスしたときの引き方：`forced`（既定・山札から必ず1枚引く。山札がなければ引かない）／`optional`（山札から引いてもよい）／`none`（引かない）／`swap`（山札から1枚引いて1枚捨てる・試験用）。どれでも捨て札の山からは引けない。
- 特殊カードの8切りは、手札の8を含む組を出すときに一緒に使う（「特殊カードで8切りにして出す」ボタン）。場を上回れるときと何もない場への切り出しで使え、出したら場を流して続けて出せる。
- `cut8` は8切りつきの8：`off`（既定・なし）／`weakest`（8の中でふだん一番弱い★36）／`strongest`（一番強い★29）。選んだカードを含む組を出すと、場を流して続けて出せる。カード一覧（`?gallery=1&cut8=weakest` など）・カードの印・サマリーカードの裏の項目は、選んだときだけ出る。
- `takeField=0` で「場を上回って出したら、直前に場にあったカードを手札に加えてもよい」をなくす（既定は加えてもよい）。
- 捨て札の山は1つ（「除外」はない）。空から始まり、手札構築で捨てたカードと、場が流れたときの場のカード（出した順・最後に出したカードが一番上）が入る。山札にリシャッフルして戻すことはなく、だれも捨て札の山からは引かない。
- `festaRev` は革命中のフェスタの向き：`reverse`（既定・逆向き：大きいうさぎコンテストで強くなる向き＝階段は数字の大きい側、同じ数字は★がより大きいカード）／`normal`（ふだんと同じ向き＝数字の小さい側・★がより小さいカード）。
- ラビット8の設定：`r8`（必要な枚数・既定8）／`r8wild=0`（特殊カードをワイルドとして数えない）／`r8straight=1`（連番でもよい）／`r8wildTop=0`（連番の一番強い数字をワイルドで埋めない）。8枚以上ある数字は8〜12（7は特殊カードをワイルドとして数えたときだけ）。
- カード一覧（デザイン確認）：`/?gallery=1`。通常カードの上端と下端の真ん中の●の数は、その数字のカードの枚数（0と1は1個 … 12は12個）。一番強い0は金の枠と後光・王冠のうさぎ。強さの向きカード（表・裏）とサマリーカードも並ぶ。

## 構成

gotojail / rrrr と同じ流儀（TypeScript + Vite + Vanilla TS + Vitest。tsconfig は strict + noUncheckedIndexedAccess + exactOptionalPropertyTypes、ESM で相対 import は `.js` 付き）。いまはサーバーなし。

- カード構成は `RuleOptions.deckLayout`（シミュレーション用。画面・URLからは指定しない）。既定 `small-strong`：数字0〜12・枚数＝数字・ふだん★が小さいほど強い。カードIDは数字の昇順（同じ数字は★の小さい順）で、★ = ID。オプションの `count-equals-number`（同じカードで★が大きいほど強い）と `rare-strong`（2026-12-07 までの既定：数字1〜13・★1〜★79・★が大きいほど強い）も残してある。
- 強さの向きは `rules/cards.ts` の `bigStarStrong(revolution)`（今の向きで★が大きいほど強いか）・`comboStrength`（組の強さ＝ふだん一番強いカードの★）・`contestName(revolution)`（「小さいうさぎコンテスト！」「大きいうさぎコンテスト！」）にまとめてあり、組の比べ方・フェスタの向き（`engine.ts` の `festaDown`）・ワイルドの位置・CPU の評価はこれを使う。
- `src/shared/` … ルールエンジン（純粋ロジック。DOM 非依存。乱数は引数で差し替え）
  - `types.ts` … ルール設定値 `RuleOptions`（既定値 `DEFAULT_RULES` は文書の太字）
  - `rules/cards.ts`（カードと★）、`rules/combos.ts`（組の判定・強さ比較）、`rules/rng.ts`
  - `game/engine.ts` … `createGame` / `applyAction` / `startNextRound` と、出せるかどうかの判定（`playOptions` / `canFesta` / `abilityAvailability` など）
  - `game/cpu.ts` … CPU の思考（v3bsim.js と同じ考え方）
  - `game/view.ts` … 1人から見える情報 `toPlayerView`（オンライン対戦にするときはこれを各自へ送る）
- 捨て札の山は一番上だけが見える：`toPlayerView` は一番上と枚数だけを渡し、CPU は一番上と自分が置いたカード（`PlayerState.ownDiscards`）と、この場に出たカードだけで判断する。
- 場が流れるまでに出したカードは `GameState.played`（出した順）にためておき、流れたらその順で捨て札の山 `GameState.discard` へ移す。場を上回って出した人が直前の組を手札に加えるかを選ぶ間は `GameState.pendingTake` にその組が入る（行動 `{ type: 'takeField', take }`）。
- `src/client/` … 画面（`app.ts` が進行役、`ui/gameView.ts` が描画、`ui/cardArt.ts` がカードの SVG）
- `tests/` … Vitest

## テスト

```bash
npm test             # 既定の small-strong（0が最強・革命で逆・フェスタの向き・ワイルド・ラビット8の対象・強さの向きカード、tests/smallStrong.test.ts）と、旧構成 rare-strong で書いたテスト（tests/legacyRules.ts を読み込むファイル）＋ルールエンジンの単体テスト＋捨て札の山・場のカードを加える（takeField）のテスト＋カードの●の数＋CPUだけで3・4・5人のゲームを各100回（パスで引くのは山札だけ・捨て札の山をリシャッフルしないこと・takeField を使うことの確認も同じ300ゲーム＋比較用に optional の102ゲーム）＋オプション違い220回＋8切り・オーバーフェスタの使用確認45回＋同じ数字の場へのフェスタの使用確認90回＋4枚以上の場に同じ枚数の組を出す確認300回＋ラビット8（必要枚数を減らした180ゲームと既定の300ゲーム）＋8切りつきの8（★64・★68の両方の単体テストと、★68での3・4・5人×100ゲーム）
npm run typecheck
```

ブラウザで最後まで遊ぶ確認（Playwright）：`npm run dev` を起動したまま `npm run screenshots`。`screenshots/` に各場面の画像ができる（引数：`node scripts/playthrough.mjs <URL> <CPU人数> <seed> <ファイル名の接頭辞>`）。

4枚以上の場に同じ枚数を出す場面の確認：`node scripts/big-field-check.mjs <URL>`（seed 固定で自分の手番まで進め、場と手札を置きかえて 1〜7 の7枚の階段に 4〜10 を出す。`screenshots/16-big-field-select.png`・`17-big-field-played.png`）。ワイルドの解釈ボタンの確認：`node scripts/wild-check.mjs <URL>`。フェスタの確認：`node scripts/festa-check.mjs <URL>`（ペアの場に同じ数字を足す・革命中のペアの場・階段に足す。`screenshots/18`〜`23`）。ラビット8の確認：`node scripts/rabbit8-check.mjs <URL>`（CPUの手番中にあなたが宣言する・CPUが7枚＋ワイルドで宣言する。`screenshots/24`〜`26`）。捨て札の山・パス・場のカードを加える場面の確認：`node scripts/pass-draw-check.mjs <URL>`（手札構築は山札からだけ・場を上回った後の「場にあったカードを手札に加える／加えない」・パスで山札から自動で1枚・場が流れて場のカードが捨て札の山の一番上に・山札0枚でパスしても引かない。`screenshots/27`〜`31`）。`npm run screenshots` の `07-take-field.png` も、場のカードを加えるかを選ぶ場面。カード一覧：`node scripts/shot.mjs "<URL>?gallery=1" screenshots/08-card-gallery.png`。 特殊カードの8切りの確認：`node scripts/kiri-check.mjs <URL>`（ダイアログ・8切りを使うモード・「特殊カードで8切りにして出す」・発動・切り出し・サマリーカード・カード一覧。`screenshots/45`〜`53`）。

特殊カードの能力の組み合わせの比較（CPUだけ・4人・1条件100ゲーム。1本ずつ低優先度で）：`start /b /wait /belownormal node node_modules\vite-node\vite-node.mjs scripts\ability-sim.ts -- run base all`（制限なし）・`-- run base kiri`（1人だけ8切りに限る。revolution・wild・overFesta・none も同じ）を順に回し、`node node_modules\vite-node\vite-node.mjs scripts\ability-sim.ts -- report` で表にする。

CPUだけのゲームが最後まで終わるかの確認（既定のルール・1本ずつ低優先度で）：`start /b /wait /belownormal node node_modules\vite-node\vite-node.mjs scripts\cpu-games-check.ts -- <人数> [ゲーム数]`（例：`-- 4 100`）。
