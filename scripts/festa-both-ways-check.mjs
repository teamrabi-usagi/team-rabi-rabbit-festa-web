// フェスタ「場が強くならなくても足してよい」（2026-12-08 オーナー決定）の場面を確かめる補助スクリプト（スクリーンショットを撮る）。
// シード固定で自分の手番（大富豪フェーズ）まで進め、場と手札を置きかえてから試す。カード構成は既定の small-strong（★ = ID）。
//   1. 階段の場（5-6）に、場が弱くなる側の7を足して5〜7の階段（強さは変わらない）（51・52）
//   2. ペアの場（7,7）に、★が場より大きい（弱い）7を足して7が3枚（強さは変わらない）（53・54）
//   3. オーバーフェスタの選択肢（5-6 の場に上へ 7・8、下へ 4・3）（55）
//   4. サマリーカードの表（オーバーフェスタの説明）（56）
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/festa-both-ways-check.mjs [URL]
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
  await page.goto(`${base}?cpus=2&seed=99&speed=fast&autostart=1`);
  for (let i = 0; i < 400; i++) {
    const s = await page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn }; });
    if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
    if (s.phase === 'roundEnd') { await page.click('[data-testid=next-round]'); continue; }
    if (s.turn === 0 && s.phase === 'play') return;
    if (await page.locator('[data-act=skip]').isEnabled()) await page.click('[data-act=skip]');
    await page.waitForTimeout(100);
  }
  throw new Error('自分の手番になりませんでした');
}

/** 場と手札を置きかえる。field / hand は [数字, k（★の大きい順で何番目。k=0 がその数字でふだん一番弱い）] の並び。 */
async function setScene({ field, kind, hand, note }) {
  return page.evaluate(({ field, kind, hand, note }) => {
    const s = window.__rabbit8.state;
    // small-strong：カードID は数字の昇順（数字0〜12、枚数は max(1, 数字)）、同じ数字は★の小さい順。★ = ID。
    const count = (v) => Math.max(1, v);
    const card = (v, k) => { let off = 0; for (let u = 0; u < v; u++) off += count(u); return off + count(v) - 1 - k; };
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
    const nums = field.map(([v]) => v);
    s.field = { cards: fieldIds.map((id) => ({ id, as: null })), kind, size: fieldIds.length, strength: Math.min(...fieldIds), low: Math.min(...nums), top: Math.max(...nums), owner: 1 };
    s.played = [...fieldIds];
    s.pendingTake = null;
    s.revolution = false;
    s.continuing = false;
    s.passCount = 0;
    s.turn = 0;
    s.log.push({ seq: s.log.length, round: s.roundNo, player: null, kind: 'info', text: `（確認用に置きかえ）${note}` });
    s.version += 1;
    const total = s.deck.length + s.discard.length + s.played.length + s.players.reduce((a, p) => a + p.hand.length, 0);
    return { hand: s.players[0].hand, total, strength: s.field.strength };
  }, { field, kind, hand, note });
}

async function rerender() {
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.dataset.act = 'clear-sel';
    document.querySelector('[data-act]').parentElement.appendChild(b);
    b.click();
  });
}

async function festaScene(scene, addIdx, selectShot, doneShot) {
  await toMyPlayTurn();
  const r = await setScene(scene);
  if (r.total !== 79) throw new Error(`カードの枚数が合いません: ${r.total}`);
  await rerender();
  console.log(selectShot, 'field strength before: ★' + r.strength);
  console.log('hint:', await page.locator('.hint').first().innerText());
  await page.click(`[data-act=card][data-id="${r.hand[addIdx]}"]`);
  const label = await page.locator('[data-testid=festa-btn]').innerText();
  const enabled = await page.locator('[data-testid=festa-btn]').isEnabled();
  console.log('festa button:', label, enabled ? '(enabled)' : '(disabled)');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `screenshots/${selectShot}.png` });
  await page.click('[data-testid=festa-btn]');
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => { const s = window.__rabbit8.state; return { field: s.field, log: s.log.filter((e) => e.kind === 'festa').slice(-1)[0]?.text }; });
  console.log(doneShot, 'field:', JSON.stringify({ kind: after.field.kind, size: after.field.size, low: after.field.low, top: after.field.top, strength: after.field.strength, owner: after.field.owner }));
  console.log('log:', after.log);
  await page.screenshot({ path: `screenshots/${doneShot}.png` });
}

const others = [[0, 0], [2, 0], [10, 0], [11, 0], [12, 3]];
// 1. 階段 5-6 に、弱くなる側（数字の大きい側）の7を足す
await festaScene({ field: [[5, 2], [6, 1]], kind: 'stairs', hand: [[7, 0], [4, 0], ...others], note: 'ミミが5-6の階段を出した場面' }, 0, '51-festa-weaker-stairs-select', '52-festa-weaker-stairs-done');
// 2. ペア 7,7 に、★が場より大きい（弱い）7を足す
await festaScene({ field: [[7, 3], [7, 2]], kind: 'same', hand: [[7, 0], ...others], note: 'ミミが7のペアを出した場面' }, 0, '53-festa-weaker-pair-select', '54-festa-weaker-pair-done');

// 3. オーバーフェスタの選択肢（上へ・下へ）
await toMyPlayTurn();
const r3 = await setScene({ field: [[5, 2], [6, 1]], kind: 'stairs', hand: [[7, 0], [8, 0], [4, 0], [3, 0], ...others], note: 'ミミが5-6の階段を出した場面' });
if (r3.total !== 79) throw new Error(`カードの枚数が合いません: ${r3.total}`);
await rerender();
await page.click('[data-testid=special-btn]');
await page.waitForTimeout(200);
console.log('55 over festa choices:', await page.locator('[data-testid^=over-festa-]').allInnerTexts());
await page.screenshot({ path: 'screenshots/55-over-festa-both-ways.png' });

// 4. サマリーカード（表）
await page.goto(`${base}?cpus=2&seed=99&speed=slow&autostart=1`);
await page.waitForTimeout(500);
await page.click('[data-testid=summary-btn]');
await page.waitForTimeout(300);
await page.locator('[data-testid=summary-big]').screenshot({ path: 'screenshots/56-summary-front-over-festa.png' });
console.log('56 summary text:', await page.locator('[data-testid=summary-big]').innerText());

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
