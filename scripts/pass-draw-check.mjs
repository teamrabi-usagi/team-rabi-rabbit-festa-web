// パスしたら必ず1枚引く（passDraw='forced'、既定）の場面を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. 場にカードがあるあなたの手番でパスを押す → 「山札から引く／捨て札の山の一番上を引く」だけが出る（27）
//   2. 捨て札の山の一番上を引く → 手札が1枚増え、ログに出る（28）
//   3. 山札も捨て札の山も空にしてパスを押す → 引かずにパスするボタンだけ（29）
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/pass-draw-check.mjs [URL]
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
const st = () =>
  page.evaluate(() => {
    const s = window.__rabbit8.state;
    return { phase: s.phase, turn: s.turn, field: s.field !== null, hand: s.players[0].hand.length, deck: s.deck.length, discard: s.discard.length };
  });

/** 場にカードがある、あなたの手番まで進める（自分が出す番なら一番弱い1枚を出す）。 */
async function toMyPassTurn() {
  for (let i = 0; i < 800; i++) {
    const s = await st();
    if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
    if (s.turn === 0 && s.phase === 'play') {
      if (await page.locator('[data-testid=pass-btn]').isEnabled()) return;
      await page.locator('[data-act=card]').first().click();
      await page.click('[data-testid=play-btn]');
      continue;
    }
    await page.waitForTimeout(100);
  }
  throw new Error('パスできる手番になりませんでした');
}

async function dialogButtons() {
  return page.locator('.pass-dialog button[data-act=pass]').evaluateAll((bs) => bs.map((b) => `${b.textContent.trim()}${b.disabled ? '（押せない）' : ''}`));
}

await page.goto(`${base}?cpus=3&seed=7&speed=fast&autostart=1`);
await toMyPassTurn();
await page.click('[data-testid=pass-btn]');
console.log('1. buttons:', await dialogButtons(), '/ title:', await page.locator('.pass-dialog h2').innerText());
await page.screenshot({ path: 'screenshots/27-pass-draw-select.png' });
const before = await st();
const top = await page.evaluate(() => { const s = window.__rabbit8.state; return s.discard[s.discard.length - 1]; });
await page.click('[data-testid=pass-discard]');
await page.waitForTimeout(300);
const after = await st();
const has = await page.evaluate((top) => window.__rabbit8.state.players[0].hand.includes(top), top);
console.log('2. hand', before.hand, '->', after.hand, '/ drew top of discard:', has, '/ log:', await page.locator('#log-list li', { hasText: 'あなた：パスして' }).last().innerText().catch(() => '?'));
await page.screenshot({ path: 'screenshots/28-pass-drew.png' });

await toMyPassTurn();
await page.evaluate(() => {
  const s = window.__rabbit8.state;
  s.removed.push(...s.deck.splice(0), ...s.discard.splice(0));
  s.version += 1;
});
await page.click('[data-testid=pass-btn]');
console.log('3. buttons:', await dialogButtons());
await page.screenshot({ path: 'screenshots/29-pass-no-cards.png' });
const h3 = (await st()).hand;
await page.click('[data-testid=pass-none]');
await page.waitForTimeout(300);
console.log('3. hand', h3, '->', (await st()).hand);
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
