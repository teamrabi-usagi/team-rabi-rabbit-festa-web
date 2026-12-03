// ワイルドの操作（特殊カード→ワイルド→カードを選ぶ→解釈ボタン）を確かめる補助スクリプト。
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
const base = process.argv[2] ?? 'http://localhost:5173/';
const root = join(homedir(), 'AppData', 'Local', 'ms-playwright');
const exe = process.env.CHROME_PATH ?? ['chromium-1255', 'chromium-1248'].map((d) => join(root, d, 'chrome-win64', 'chrome.exe')).find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(`${base}?cpus=2&seed=99&speed=fast&autostart=1`);
for (let i = 0; i < 400; i++) {
  const s = await page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn, field: s.field }; });
  if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
  if (s.phase === 'roundEnd') { await page.click('[data-testid=next-round]'); continue; }
  if (s.turn === 0 && s.phase === 'play' && s.field === null) break;
  if (s.turn === 0 && s.phase === 'play') { await page.click('[data-testid=pass-btn]'); continue; }
  // 押す直前に自分の番になってボタンが無効になることがあるので、失敗しても続ける
  if (await page.locator('[data-act=skip]').isEnabled()) await page.click('[data-act=skip]', { timeout: 1000 }).catch(() => {});
  await page.waitForTimeout(100);
}
console.log('state', JSON.stringify(await page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn, field: s.field, sp: s.players[0].special }; })));
await page.click('[data-testid=special-btn]');
await page.click('[data-testid=ability-wild]');
const hand = await page.evaluate(() => window.__rabbit8.state.players[0].hand);
const mid = hand.find((id) => id > 5 && id < 70) ?? hand[0];
await page.click(`[data-act=card][data-id="${mid}"]`);
const labels = await page.locator('[data-act=play]').allInnerTexts();
console.log('play options:', labels);
await page.screenshot({ path: 'screenshots/09-wild-choice.png' });
await page.locator('[data-act=play]').last().click();
const field = await page.evaluate(() => window.__rabbit8.state.field);
console.log('field:', JSON.stringify(field));
await page.screenshot({ path: 'screenshots/10-wild-played.png' });
await browser.close();
