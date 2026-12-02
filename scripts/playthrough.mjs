// ブラウザで実際に最後まで遊び、各場面のスクリーンショットを撮る（Playwright）。
// 使い方: 別ターミナルで `npm run dev` を起動してから `npm run screenshots`。
//   URL を変えるなら: node scripts/playthrough.mjs http://localhost:5173/
//   Playwright のブラウザが別の場所にあるなら環境変数 CHROME_PATH で指定。
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const base = process.argv[2] ?? 'http://localhost:5173/';
const cpus = process.argv[3] ?? '3';
const seed = process.argv[4] ?? '20261203';
const prefix = process.argv[5] ?? '';
const outDir = 'screenshots';
mkdirSync(outDir, { recursive: true });

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const root = join(homedir(), 'AppData', 'Local', 'ms-playwright');
  for (const dir of ['chromium-1255', 'chromium-1248']) {
    const p = join(root, dir, 'chrome-win64', 'chrome.exe');
    if (existsSync(p)) return p;
  }
  return undefined;
}

const browser = await chromium.launch({ executablePath: findChrome() });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

const shot = async (name) => {
  await page.waitForTimeout(150);
  await page.screenshot({ path: join(outDir, `${prefix}${name}.png`) });
  console.log('screenshot', name);
};
const st = () => page.evaluate(() => {
  const s = window.__rabbit8.state;
  return {
    phase: s.phase,
    turn: s.turn,
    field: s.field,
    hand: s.players[0].hand,
    out: s.players[0].out,
    special: s.players[0].special,
    revolution: s.revolution,
    pendingSwap: s.pendingSwap,
    roundNo: s.roundNo,
  };
});
const enabled = async (sel) => (await page.locator(sel).count()) > 0 && (await page.locator(sel).first().isEnabled());

await page.goto(`${base}?cpus=${cpus}&seed=${seed}&speed=fast`);
await shot('00-start');
await page.click('[data-testid=start-btn]');

const taken = new Set();
let guard = 0;
let humanPlays = 0;
let humanSpecial = '';
while (guard++ < 3000) {
  const s = await st();
  if (s.phase === 'gameOver') {
    await shot('05-game-over');
    break;
  }
  if (s.phase === 'roundEnd') {
    if (!taken.has('round')) {
      await shot('04-round-result');
      taken.add('round');
    }
    await page.click('[data-testid=next-round]');
    continue;
  }
  const myTurn = s.turn === 0 && !s.out;
  if (!myTurn) {
    if (s.revolution && !taken.has('rev')) {
      await shot('06-revolution');
      taken.add('rev');
    }
    if (await enabled('[data-act=skip]')) await page.click('[data-act=skip]');
    await page.waitForTimeout(60);
    continue;
  }
  if (s.phase === 'build') {
    // 弱いカード（数字の大きいもの）を2枚捨て、捨て札の山から1枚・山札から1枚引く
    const sorted = [...s.hand].sort((a, b) => b - a);
    for (const id of sorted.slice(0, 2)) await page.click(`[data-act=card][data-id="${id}"]`);
    await page.click('[data-act=m-inc]');
    if (!taken.has('build')) {
      await shot('01-build');
      taken.add('build');
    }
    await page.click('[data-act=build-confirm]');
    continue;
  }
  if (s.pendingSwap) {
    await page.click(`[data-act=card][data-id="${Math.max(...s.hand)}"]`);
    await page.click('[data-act=swap]');
    continue;
  }
  // 特殊カードの選択画面
  if (s.special === 'held' && s.field !== null && (await enabled('[data-testid=special-btn]')) && !taken.has('special')) {
    await page.click('[data-testid=special-btn]');
    await shot('03-special-select');
    taken.add('special');
    for (const ab of ['kiri', 'revolution']) {
      if (await enabled(`[data-testid=ability-${ab}]`)) {
        await page.click(`[data-testid=ability-${ab}]`);
        humanSpecial = ab;
        break;
      }
    }
    if (humanSpecial) continue;
    await page.click('[data-act=close]');
  }
  // 弱い順に1枚ずつ試し、出せるものを出す
  let played = false;
  const tryOrder = [...s.hand].sort((a, b) => b - a);
  for (const id of tryOrder) {
    await page.click(`[data-act=card][data-id="${id}"]`);
    if (await enabled('[data-testid=play-btn]')) {
      if (s.field !== null && !taken.has('daifugo')) {
        await shot('02-daifugo');
        taken.add('daifugo');
      }
      await page.click('[data-testid=play-btn]');
      played = true;
      humanPlays++;
      break;
    }
    await page.click(`[data-act=card][data-id="${id}"]`);
  }
  if (played) continue;
  if (await enabled('[data-testid=festa-btn]')) {
    await page.click('[data-testid=festa-btn]');
    continue;
  }
  if (await enabled('[data-testid=pass-btn]')) {
    await page.click('[data-testid=pass-btn]');
    if (!taken.has('pass')) {
      await shot('07-pass-dialog');
      taken.add('pass');
    }
    await page.click('[data-testid=pass-none]');
    continue;
  }
  if (s.special === 'held' && (await enabled('[data-testid=special-btn]'))) {
    await page.click('[data-testid=special-btn]');
    if (await enabled('[data-testid=ability-wild]')) {
      await page.click('[data-testid=ability-wild]');
      await page.click('[data-testid=play-btn]');
      continue;
    }
  }
  throw new Error(`stuck on my turn: ${JSON.stringify(s)}`);
}
const final = await st();
console.log(JSON.stringify({ final: final.phase, rounds: final.roundNo, humanPlays, humanSpecial, errors }, null, 1));
await browser.close();
if (final.phase !== 'gameOver' || errors.length) process.exit(1);
