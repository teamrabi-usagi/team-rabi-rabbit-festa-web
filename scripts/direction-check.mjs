// 強さの向きカードの場面を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. カード一覧の強さの向きカード（表・裏）（37）
//   2. ゲーム中・ふだん：場のそばに表（★1＜★79）（38）
//   3. 自分で革命を使う → 裏返しの途中（39）→ 裏（★79＜★1）（40）
//   4. カードをクリックすると裏返しの動きを飛ばせる
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/direction-check.mjs [URL]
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
await page.locator('[data-testid=direction-back]').scrollIntoViewIfNeeded();
await page.screenshot({ path: 'screenshots/37-gallery-direction.png', fullPage: true });
console.log('1. gallery: front', await page.locator('[data-testid=direction-front] svg.direction-front').count(), '/ back', await page.locator('[data-testid=direction-back] svg.direction-back').count());

// 2. 自分の大富豪フェーズの手番まで進める
await page.goto(`${base}?cpus=2&seed=99&speed=slow&autostart=1`);
for (let i = 0; i < 400; i++) {
  const s = await page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn }; });
  if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
  if (s.phase === 'roundEnd') { await page.click('[data-testid=next-round]'); continue; }
  if (s.turn === 0 && s.phase === 'play' && !(await page.evaluate(() => window.__rabbit8.state.revolution))) break;
  if (await page.locator('[data-act=skip]').isEnabled()) await page.click('[data-act=skip]', { timeout: 1000 }).catch(() => {});
  await page.waitForTimeout(100);
}
const card = page.locator('[data-testid=direction-card]');
// CPUの革命で裏返しの途中なら、動きが終わるのを待つ
await page.waitForTimeout(700);
console.log('2. normal: side', await card.getAttribute('data-side'), '/ banner', await page.locator('[data-testid=rev-banner]').count());
await page.screenshot({ path: 'screenshots/38-direction-front.png' });

// 3. 革命を使う（特殊カード → 革命）
await page.click('[data-testid=special-btn]');
await page.click('[data-testid=ability-revolution]');
await page.waitForTimeout(250);
console.log('3. after revolution: side', await card.getAttribute('data-side'), '/ flipping', (await card.getAttribute('class')).includes('flipping'), '/ banner', await page.locator('[data-testid=rev-banner]').count());
await page.screenshot({ path: 'screenshots/39-direction-flipping.png' });
await page.waitForTimeout(700);
await page.screenshot({ path: 'screenshots/40-direction-back.png' });

// 4. 裏返しを飛ばせる：向きを元に戻して描き直し、すぐにクリック
await page.evaluate(() => { const s = window.__rabbit8.state; s.revolution = false; s.version += 1; });
await page.click('[data-act=direction-skip]');
console.log('4. flip started on change:', (await card.getAttribute('class')).includes('flipping'));
await page.click('[data-act=direction-skip]');
console.log('4. after click: flipping', (await card.getAttribute('class')).includes('flipping'), '/ side', await card.getAttribute('data-side'));

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
