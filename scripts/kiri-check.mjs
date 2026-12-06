// 特殊カードの8切り（手札の8を含む組と一緒に使う）の場面を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. 特殊カードのダイアログ（8切りの説明）（45）
//   2. ダイアログで8切りを選び、8を選ぶ → 「出す：…（特殊カードで8切り）」（46）
//   3. ふつうに8を選ぶと「特殊カードで8切りにして出す：…」のボタンも出る（47）
//   4. 出す → 手札に加えるかを選ぶ（加えない）→ 場が流れ、続けてあなたが出す番（48）
//   5. 何もない場への切り出しでも、8のペアで使える（49）
//   6. サマリーカード（表：8切りの説明／裏：既定では8切りつきの8の項目なし）（50・51）
//   7. カード一覧（既定：★64の8に印なし）（52）、cut8=weakest のとき（★64の8に印・サマリー裏に項目）（53）
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/kiri-check.mjs [URL]
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
const base = process.argv[2] ?? 'http://localhost:5173/';
const root = join(homedir(), 'AppData', 'Local', 'ms-playwright');
const exe = process.env.CHROME_PATH ?? ['chromium-1255', 'chromium-1248'].map((d) => join(root, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text());
});

async function toMyPlayTurn() {
  await page.goto(`${base}?cpus=2&seed=99&speed=slow&autostart=1`);
  for (let i = 0; i < 400; i++) {
    const s = await page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn }; });
    if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
    if (s.phase === 'roundEnd') { await page.click('[data-testid=next-round]'); continue; }
    if (s.turn === 0 && s.phase === 'play') return;
    if (await page.locator('[data-act=skip]').isEnabled()) await page.click('[data-act=skip]', { timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(100);
  }
  throw new Error('自分の手番になりませんでした');
}

/** 場と手札を置きかえる。field / hand は [数字, k（★の高い順で何番目）] の並び。field が空なら何もない場。 */
async function setScene({ field, kind, hand, note }) {
  return page.evaluate(({ field, kind, hand, note }) => {
    const s = window.__rabbit8.state;
    const count = (v) => Math.max(1, 13 - v);
    const card = (v, k) => { let off = 0; for (let u = 1; u < v; u++) off += count(u); return off + count(v) - 1 - k; };
    const take = (id) => {
      for (const arr of [s.deck, s.discard, s.played, ...s.players.map((p) => p.hand)]) {
        const i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1);
      }
      return id;
    };
    s.deck.push(...s.played.splice(0));
    s.field = null;
    for (const id of s.players[0].hand.splice(0)) s.deck.push(id);
    const fieldIds = field.map(([v, k]) => take(card(v, k)));
    s.players[0].hand = hand.map(([v, k]) => take(card(v, k)));
    s.players[0].special = 'held';
    s.players[0].usedAbility = null;
    if (fieldIds.length > 0) {
      const nums = field.map(([v]) => v);
      s.field = { cards: fieldIds.map((id) => ({ id, as: null })), kind, size: fieldIds.length, strength: Math.max(...fieldIds) + 1, low: Math.min(...nums), top: Math.max(...nums), owner: 1 };
    }
    s.played = [...fieldIds];
    s.pendingTake = null;
    s.revolution = false;
    s.continuing = false;
    s.passCount = 0;
    s.turn = 0;
    s.log.push({ seq: s.log.length, round: s.roundNo, player: null, kind: 'info', text: `（確認用に置きかえ）${note}` });
    s.version += 1;
    return { eight: card(8, 2), eight2: card(8, 1) };
  }, { field, kind, hand, note });
}
async function rerender() {
  // 画面を描き直す（「選択を解除」と同じ扱いのボタンを一時的に置いて押す）
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.dataset.act = 'clear-sel';
    document.querySelector('[data-act]').parentElement.appendChild(b);
    b.click();
  });
}
const st = () => page.evaluate(() => { const s = window.__rabbit8.state; return { turn: s.turn, field: s.field, pendingTake: s.pendingTake, special: s.players[0].special, used: s.players[0].usedAbility, hand: s.players[0].hand.length }; });
const lastLog = () => page.locator('#log-list li', { hasText: '8切り' }).last().innerText().catch(() => '?');

await toMyPlayTurn();
// 1〜2. ダイアログで8切りを選ぶ → 8切りを使うモードで8を選ぶ
const ids = await setScene({ field: [[5, 0]], kind: 'single', hand: [[8, 2], [2, 0], [3, 0], [11, 0]], note: 'ミミが5を1枚出しした場面' });
await rerender();
await page.click('[data-testid=special-btn]');
console.log('1. dialog kiri enabled:', await page.locator('[data-testid=ability-kiri]').isEnabled(), '/', (await page.locator('[data-testid=ability-kiri]').innerText()).replace(/\s+/g, ' '));
await page.screenshot({ path: 'screenshots/45-kiri-dialog.png' });
await page.click('[data-testid=ability-kiri]');
await page.click(`[data-act=card][data-id="${ids.eight}"]`);
console.log('2. kiri mode play button:', await page.locator('[data-testid=play-btn]').innerText());
await page.screenshot({ path: 'screenshots/46-kiri-mode-select.png' });
await page.click('[data-testid=kiri-cancel]');
await page.click(`[data-act=card][data-id="${ids.eight}"]`);
// 3. ふつうに8を選ぶ → 2つのボタン
await page.click(`[data-act=card][data-id="${ids.eight}"]`);
console.log('3. buttons:', await page.locator('[data-testid=play-btn]').innerText(), '|', await page.locator('[data-testid=kiri-play-btn-0]').innerText());
await page.screenshot({ path: 'screenshots/47-kiri-select.png' });
// 4. 8切りにして出す
await page.click('[data-testid=kiri-play-btn-0]');
await page.waitForTimeout(150);
if ((await st()).pendingTake !== null) await page.click('[data-testid=take-no]');
await page.waitForTimeout(200);
const a = await st();
console.log('4. after: field', a.field, '/ turn', a.turn, '/ special', a.special, a.used, '/ log:', await lastLog());
await page.screenshot({ path: 'screenshots/48-kiri-done.png' });

// 5. 何もない場への切り出し（8のペア）
await setScene({ field: [], kind: 'single', hand: [[8, 2], [8, 1], [2, 0], [11, 0]], note: '場が流れて、あなたが出す番' });
await rerender();
await page.click(`[data-act=card][data-id="${ids.eight}"]`);
await page.click(`[data-act=card][data-id="${ids.eight2}"]`);
console.log('5. lead buttons:', await page.locator('[data-testid=play-btn]').innerText(), '|', await page.locator('[data-testid=kiri-play-btn-0]').innerText());
await page.click('[data-testid=kiri-play-btn-0]');
await page.waitForTimeout(200);
const b = await st();
console.log('5. after lead: field', b.field, '/ turn', b.turn, '/ hand', b.hand, '/ log:', await lastLog());
await page.screenshot({ path: 'screenshots/49-kiri-lead.png' });

// 6. サマリーカード
await page.click('[data-testid=summary-btn]');
await page.screenshot({ path: 'screenshots/50-summary-front-kiri.png' });
await page.click('[data-testid=summary-flip]');
await page.screenshot({ path: 'screenshots/51-summary-back-default.png' });
console.log('6. summary back has eight-cut row:', (await page.locator('[data-testid=summary-big]').innerText().catch(() => '')).includes('8切りつきの8'), '/ title:', await page.locator('.summary-dialog h2').innerText().catch(() => '?'));
await page.click('[data-testid=summary-close]');

// 7. カード一覧
await page.goto(`${base}?gallery=1`);
console.log('7. gallery default: eight-cut card', await page.locator('[data-testid=eight-cut-card]').count(), '/ badges', await page.locator('.eight-cut-badge').count());
await page.screenshot({ path: 'screenshots/52-gallery-default.png', fullPage: true });
await page.goto(`${base}?gallery=1&cut8=weakest`);
console.log('7. gallery cut8=weakest: eight-cut card', await page.locator('[data-testid=eight-cut-card]').count(), '/ badges', await page.locator('.eight-cut-badge').count());
await page.screenshot({ path: 'screenshots/53-gallery-cut8-weakest.png', fullPage: true });
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
