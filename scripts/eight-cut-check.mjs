// 8切りつきの8の場面を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. カード一覧（cut8=weakest：8の★64に印。既定はなし）（32）、'strongest' のとき（8の★68に印）（33）
//   2. 1枚出しの場（5）に8切りつきの8を選ぶ → 「出す：…（8切り）」（34）
//   3. 出す → 手札に加えるかを選ぶ（加えない）→ 場が流れ、続けてあなたが出す番（35）
//   4. ペア（8切りつきの8＋ほかの8）で出しても発動する（36）
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/eight-cut-check.mjs [URL]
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

// 1. カード一覧
await page.goto(`${base}?gallery=1&cut8=weakest`);
await page.screenshot({ path: 'screenshots/32-gallery-eight-cut.png', fullPage: true });
console.log('1. gallery: extra eight-cut card shown:', await page.locator('[data-testid=eight-cut-card]').count());
await page.goto(`${base}?gallery=1&cut8=strongest`);
await page.screenshot({ path: 'screenshots/33-gallery-eight-cut-strongest.png', fullPage: true });
console.log('1. gallery (strongest): extra card shown:', await page.locator('[data-testid=eight-cut-card]').count());

async function toMyPlayTurn() {
  await page.goto(`${base}?cpus=2&seed=99&speed=slow&autostart=1&cut8=weakest`);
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

/** 場と手札を置きかえる。field / hand は [数字, k（★の高い順で何番目）] の並び。 */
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
    const nums = field.map(([v]) => v);
    s.field = { cards: fieldIds.map((id) => ({ id, as: null })), kind, size: fieldIds.length, strength: Math.max(...fieldIds) + 1, low: Math.min(...nums), top: Math.max(...nums), owner: 1 };
    s.played = [...fieldIds];
    s.pendingTake = null;
    s.revolution = false;
    s.continuing = false;
    s.passCount = 0;
    s.turn = 0;
    s.log.push({ seq: s.log.length, round: s.roundNo, player: null, kind: 'info', text: `（確認用に置きかえ）${note}` });
    s.version += 1;
    return { cut: card(8, 4), other: card(8, 0) };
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
const st = () => page.evaluate(() => { const s = window.__rabbit8.state; return { turn: s.turn, field: s.field, pendingTake: s.pendingTake, top: s.discard[s.discard.length - 1] }; });

// 2〜3. 1枚出しの場に8切りつきの8（★64）を出す
await toMyPlayTurn();
const ids = await setScene({ field: [[5, 0]], kind: 'single', hand: [[8, 4], [2, 0], [3, 0], [11, 0]], note: 'ミミが5を1枚出しした場面' });
await rerender();
await page.click(`[data-act=card][data-id="${ids.cut}"]`);
console.log('2. play button:', await page.locator('[data-testid=play-btn]').innerText());
await page.screenshot({ path: 'screenshots/34-eight-cut-select.png' });
await page.click('[data-testid=play-btn]');
await page.waitForTimeout(150);
if ((await st()).pendingTake !== null) await page.click('[data-testid=take-no]');
await page.waitForTimeout(200);
const a = await st();
console.log('3. after: field', a.field, '/ turn', a.turn, '/ discard top is cut:', a.top === ids.cut, '/ log:', await page.locator('#log-list li', { hasText: '8切りつきの8' }).last().innerText().catch(() => '?'));
await page.screenshot({ path: 'screenshots/35-eight-cut-done.png' });

// 4. ペアで出しても発動する
await setScene({ field: [[6, 0], [6, 1]], kind: 'same', hand: [[8, 4], [8, 0], [2, 0], [11, 0]], note: 'ミミが6のペアを出した場面' });
await rerender();
await page.click(`[data-act=card][data-id="${ids.cut}"]`);
await page.click(`[data-act=card][data-id="${ids.other}"]`);
console.log('4. play button:', await page.locator('[data-testid=play-btn]').innerText());
await page.click('[data-testid=play-btn]');
await page.waitForTimeout(150);
if ((await st()).pendingTake !== null) await page.click('[data-testid=take-no]');
await page.waitForTimeout(200);
const b = await st();
console.log('4. after: field', b.field, '/ turn', b.turn);
await page.screenshot({ path: 'screenshots/36-eight-cut-pair.png' });
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
