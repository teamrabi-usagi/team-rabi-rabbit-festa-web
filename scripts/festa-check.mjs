// フェスタの場面を確かめる補助スクリプト（スクリーンショットを撮る）。
// シード固定で自分の手番（大富豪フェーズ）まで進め、場と手札を置きかえてからフェスタする。
//   1. ペアの場（3,3 ★32・★31）に、★がより高い3（★33）を足して3が3枚（18・19）
//   2. 革命中のペアの場（3,3 ★32・★31）に、★がより低い3（★27）を足す（オーナーが遊んだ場面。20・21）
//   3. 階段の場（7-8）に、強い側の9を足して7〜9の階段（22・23）
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/festa-check.mjs [URL]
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

/** 場と手札を置きかえる。field / hand は [数字, k（★の高い順で何番目）] の並び。 */
async function setScene({ field, kind, hand, revolution, note }) {
  return page.evaluate(({ field, kind, hand, revolution, note }) => {
    const s = window.__rabbit8.state;
    // カードID は数字の昇順（数字1〜13、枚数は 13−数字・12と13は1枚）、同じ数字は★の低い順。★ = ID + 1。
    const count = (v) => Math.max(1, 13 - v);
    const card = (v, k) => { let off = 0; for (let u = 1; u < v; u++) off += count(u); return off + count(v) - 1 - k; };
    const take = (id) => {
      for (const arr of [s.deck, s.discard, s.played, ...s.players.map((p) => p.hand)]) {
        const i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1);
      }
      return id;
    };
    // 場（とその下）に出ていたカードは山札へ戻す
    s.deck.push(...s.played.splice(0));
    s.field = null;
    for (const id of s.players[0].hand.splice(0)) s.deck.push(id);
    const fieldIds = field.map(([v, k]) => take(card(v, k)));
    s.players[0].hand = hand.map(([v, k]) => take(card(v, k)));
    const nums = field.map(([v]) => v);
    s.field = {
      cards: fieldIds.map((id) => ({ id, as: null })),
      kind,
      size: fieldIds.length,
      strength: Math.max(...fieldIds) + 1,
      low: Math.min(...nums),
      top: Math.max(...nums),
      owner: 1,
    };
    s.played = [...fieldIds];
    s.pendingTake = null;
    s.revolution = revolution;
    s.continuing = false;
    s.passCount = 0;
    s.turn = 0;
    s.log.push({ seq: s.log.length, round: s.roundNo, player: null, kind: 'info', text: `（確認用に置きかえ）${note}` });
    s.version += 1;
    const total = s.deck.length + s.discard.length + s.played.length + s.players.reduce((a, p) => a + p.hand.length, 0);
    return { hand: s.players[0].hand, total };
  }, { field, kind, hand, revolution, note });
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

async function festaScene(scene, addId, selectShot, doneShot) {
  await toMyPlayTurn();
  const r = await setScene(scene);
  if (r.total !== 79) throw new Error(`カードの枚数が合いません: ${r.total}`);
  await rerender();
  await page.click(`[data-act=card][data-id="${r.hand[addId]}"]`);
  const label = await page.locator('[data-testid=festa-btn]').innerText();
  const enabled = await page.locator('[data-testid=festa-btn]').isEnabled();
  console.log(selectShot, 'festa button:', label, enabled ? '(enabled)' : '(disabled)');
  console.log('hint:', await page.locator('.hint').first().innerText());
  await page.waitForTimeout(150);
  await page.screenshot({ path: `screenshots/${selectShot}.png` });
  await page.click('[data-testid=festa-btn]');
  await page.waitForTimeout(150);
  const after = await page.evaluate(() => { const s = window.__rabbit8.state; return { field: s.field, log: s.log.slice(-1)[0]?.text }; });
  console.log(doneShot, 'field:', JSON.stringify({ kind: after.field.kind, size: after.field.size, low: after.field.low, top: after.field.top, strength: after.field.strength, owner: after.field.owner }));
  console.log('log:', after.log);
  await page.screenshot({ path: `screenshots/${doneShot}.png` });
}

const others = [[1, 0], [6, 0], [10, 0], [11, 0], [5, 2]];
await festaScene(
  { field: [[3, 1], [3, 2]], kind: 'same', hand: [[3, 0], ...others], revolution: false, note: 'ミミが3のペア（★32・★31）を出した場面' },
  0,
  '18-festa-pair-select',
  '19-festa-pair-done',
);
await festaScene(
  { field: [[3, 1], [3, 2]], kind: 'same', hand: [[3, 6], ...others], revolution: true, note: '革命中に、ミミが3のペア（★32・★31）を出した場面' },
  0,
  '20-festa-pair-revolution-select',
  '21-festa-pair-revolution-done',
);
await festaScene(
  { field: [[7, 1], [8, 1]], kind: 'stairs', hand: [[9, 2], ...others], revolution: false, note: 'ミミが7-8の階段を出した場面' },
  0,
  '22-festa-stairs-select',
  '23-festa-stairs-done',
);
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
