// ラビット8の場面を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. CPUの手番中に、あなたの手札を「1が8枚＋2枚」に置きかえる → 「ラビット8！」ボタン（24）→ 押して上がる（25）
//   2. CPUの手札を「2が7枚＋1枚」に置きかえる（手元の特殊カードをワイルドとして数える）→ CPUがすぐ宣言する（26）
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/rabbit8-check.mjs [URL]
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
const st = () => page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn, r8: s.lastRabbitEight }; });

/** 大富豪フェーズで、CPU（player）の手番になるまで進める。 */
async function toCpuTurn(speed) {
  await page.goto(`${base}?cpus=2&seed=99&speed=${speed}&autostart=1`);
  for (let i = 0; i < 600; i++) {
    const s = await st();
    if (s.phase === 'play' && s.turn !== 0) return;
    if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
    if (s.turn === 0 && s.phase === 'play') {
      // 自分の番はパス（場が空なら一番弱い1枚を出す）
      if (await page.locator('[data-testid=pass-btn]').isEnabled()) {
        await page.click('[data-testid=pass-btn]');
        await page.locator('.pass-dialog button[data-act=pass]:not([disabled])').first().click();
      } else {
        await page.locator('[data-act=card]').first().click();
        await page.click('[data-testid=play-btn]');
      }
      continue;
    }
    await page.waitForTimeout(100);
  }
  throw new Error('CPUの手番になりませんでした');
}

/** player の手札を [数字, 枚数] の組に置きかえる（山札と入れかえてカードの枚数を保つ）。 */
async function setHand(player, spec, note) {
  return page.evaluate(({ player, spec, note }) => {
    const s = window.__rabbit8.state;
    const count = (v) => Math.max(1, 13 - v);
    const card = (v, k) => { let off = 0; for (let u = 1; u < v; u++) off += count(u); return off + count(v) - 1 - k; };
    const want = spec.flatMap(([v, n, from = 0]) => Array.from({ length: n }, (_, k) => card(v, from + k)));
    const fieldIds = new Set((s.field?.cards ?? []).map((c) => c.id));
    const avail = want.filter((id) => !fieldIds.has(id) && !s.removed.includes(id));
    for (const id of avail) {
      for (const arr of [s.deck, s.discard, ...s.players.map((p) => p.hand)]) {
        const i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1);
      }
    }
    const p = s.players[player];
    s.deck.push(...p.hand);
    p.hand = avail;
    s.log.push({ seq: s.log.length, round: s.roundNo, player: null, kind: 'info', text: `（確認用に置きかえ）${note}` });
    s.version += 1;
    const total = s.deck.length + s.discard.length + s.removed.length + s.players.reduce((a, q) => a + q.hand.length, 0) + (s.field?.cards.filter((c) => c.id !== null).length ?? 0);
    return { hand: p.hand.length, total };
  }, { player, spec, note });
}

async function rerender() {
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.dataset.act = 'clear-sel';
    document.querySelector('[data-act]').parentElement.appendChild(b);
    b.click();
  });
}

// 1. あなたが CPU の手番中に宣言する
await toCpuTurn('slow');
const r1 = await setHand(0, [[1, 8], [6, 1], [11, 1]], 'あなたの手札が「1が8枚」になった場面');
console.log('hand', r1);
await rerender();
const btn = page.locator('[data-testid=rabbit8-btn]');
console.log('button:', await btn.innerText(), '/ turn:', (await st()).turn);
await page.screenshot({ path: 'screenshots/24-rabbit8-button.png' });
await btn.click();
await page.waitForTimeout(700);
const after1 = await st();
console.log('declared:', JSON.stringify({ player: after1.r8?.player, kind: after1.r8?.kind, low: after1.r8?.low, wild: after1.r8?.wild }));
console.log('dialog:', (await page.locator('[data-testid=rabbit8-dialog] .big-msg').innerText()).replace(/\s+/g, ' '));
await page.screenshot({ path: 'screenshots/25-rabbit8-declared.png' });
await page.click('[data-testid=rabbit8-close]');

// 2. CPU が「2が7枚＋ワイルド」でそろった時点ですぐ宣言する
await toCpuTurn('slow');
const cpu = (await st()).turn;
const r2 = await setHand(cpu, [[2, 7], [9, 1]], 'CPUの手札が「2が7枚」になった場面（手元の特殊カードをワイルドとして数える）');
console.log('cpu', cpu, r2);
for (let i = 0; i < 60 && (await st()).r8 === null; i++) await page.waitForTimeout(100);
await page.waitForTimeout(700);
const after2 = await st();
console.log('declared:', JSON.stringify({ player: after2.r8?.player, kind: after2.r8?.kind, low: after2.r8?.low, wild: after2.r8?.wild, wildAs: after2.r8?.wildAs }));
console.log('dialog:', (await page.locator('[data-testid=rabbit8-dialog] .big-msg').innerText()).replace(/\s+/g, ' '));
await page.screenshot({ path: 'screenshots/26-rabbit8-cpu.png' });
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
