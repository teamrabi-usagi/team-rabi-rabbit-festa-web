// 「0が最強・うさぎコンテスト」の画面を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. カード一覧（数字0〜12・強さの向きカード・サマリーカード）（54）
//   2. 強さの向きカードの表（小さいうさぎコンテスト！）と裏（大きいうさぎコンテスト！）を大きく（55・56）
//   3. ゲーム中・ふだん：上部に「小さいうさぎコンテスト！」、場のそばに表（57）
//   4. 自分で革命を使う → 上部に「大きいうさぎコンテスト！」、場のそばに裏（58）
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/contest-check.mjs [URL]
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
await page.waitForTimeout(300);
await page.screenshot({ path: 'screenshots/54-gallery-small-strong.png', fullPage: true });
console.log('1. gallery cards:', await page.locator('.gallery-card').count());

// 2. 強さの向きカード（表・裏）を大きく
const big = await browser.newPage({ viewport: { width: 760, height: 560 }, deviceScaleFactor: 2 });
await big.goto(`${base}?gallery=1`);
await big.addStyleTag({ content: '[data-testid=direction-front],[data-testid=direction-back]{width:300px !important;height:auto !important}' });
await big.waitForTimeout(300);
await big.locator('[data-testid=direction-front]').screenshot({ path: 'screenshots/55-direction-front-small-contest.png' });
await big.locator('[data-testid=direction-back]').screenshot({ path: 'screenshots/56-direction-back-big-contest.png' });
await big.close();

// 3. 自分の大富豪フェーズの手番まで進める（ふだん）
await page.goto(`${base}?cpus=3&seed=12&speed=slow&autostart=1`);
for (let i = 0; i < 400; i++) {
  const s = await page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn, rev: s.revolution, field: s.field !== null }; });
  if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
  if (s.phase === 'roundEnd') { await page.click('[data-testid=next-round]'); continue; }
  if (s.turn === 0 && s.phase === 'play' && !s.rev && s.field) break;
  if (await page.locator('[data-act=skip]').isEnabled()) await page.click('[data-act=skip]', { timeout: 1000 }).catch(() => {});
  await page.waitForTimeout(100);
}
await page.waitForTimeout(700);
console.log('3. normal: banner', await page.locator('[data-testid=contest-banner]').innerText(), '/ side', await page.locator('[data-testid=direction-card]').getAttribute('data-side'));
console.log('   hint:', (await page.locator('.hint').first().innerText()).slice(0, 80));
await page.screenshot({ path: 'screenshots/57-game-small-contest.png' });

// 4. 革命を使う（特殊カード → 革命）
await page.click('[data-testid=special-btn]');
await page.click('[data-testid=ability-revolution]');
await page.waitForTimeout(900);
console.log('4. revolution: banner', await page.locator('[data-testid=rev-banner]').innerText(), '/ side', await page.locator('[data-testid=direction-card]').getAttribute('data-side'));
console.log('   hint:', (await page.locator('.hint').first().innerText()).slice(0, 80));
await page.screenshot({ path: 'screenshots/58-game-big-contest.png' });

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
