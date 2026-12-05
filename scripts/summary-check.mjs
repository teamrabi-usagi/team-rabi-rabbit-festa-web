// サマリーカードの場面を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. カード一覧のサマリーカード（表・裏）（41）
//   2. ゲーム中：手元（特殊カードの右）のサマリーカード（42）
//   3. クリックで大きく表示（表）（43）→ 裏返す（裏）（44）→ 閉じる
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/summary-check.mjs [URL]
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
await page.goto(`${base}?gallery=1`);
await page.screenshot({ path: 'screenshots/41-gallery-summary.png', fullPage: true });
console.log('1. gallery: front', await page.locator('[data-testid=summary-front] svg.summary-front').count(), '/ back', await page.locator('[data-testid=summary-back] svg.summary-back').count());

// 2. 自分の大富豪フェーズの手番まで進める（CPUは止めて、表示を落ち着かせる）
await page.goto(`${base}?cpus=2&seed=99&speed=slow&autostart=1`);
for (let i = 0; i < 400; i++) {
  const s = await page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn }; });
  if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
  if (s.phase === 'roundEnd') { await page.click('[data-testid=next-round]'); continue; }
  if (s.turn === 0 && s.phase === 'play') break;
  if (await page.locator('[data-act=skip]').isEnabled()) await page.click('[data-act=skip]', { timeout: 1000 }).catch(() => {});
  await page.waitForTimeout(100);
}
await page.waitForTimeout(700);
await page.screenshot({ path: 'screenshots/42-summary-in-hand.png' });

// 3. 大きく表示して裏返す
await page.click('[data-testid=summary-btn]');
console.log('3. open: side', await page.locator('[data-testid=summary-big]').getAttribute('data-side'));
await page.screenshot({ path: 'screenshots/43-summary-big-front.png' });
await page.click('[data-testid=summary-flip]');
console.log('3. flip button: side', await page.locator('[data-testid=summary-big]').getAttribute('data-side'));
await page.screenshot({ path: 'screenshots/44-summary-big-back.png' });
await page.click('[data-testid=summary-big]');
console.log('3. click card: side', await page.locator('[data-testid=summary-big]').getAttribute('data-side'));
await page.click('[data-testid=summary-close]');
console.log('3. closed:', (await page.locator('[data-testid=summary-big]').count()) === 0);

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
