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
    pendingTake: s.pendingTake,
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
  if (s.field !== null && s.field.size >= 4 && !taken.has('bigfield')) {
    await shot('15-over-festa-field');
    taken.add('bigfield');
  }
  const myTurn = s.turn === 0 && !s.out;
  if (!myTurn) {
    if (s.revolution && !taken.has('rev')) {
      await shot('06-revolution');
      taken.add('rev');
    }
    // 押す直前に自分の番になってボタンが無効になることがあるので、失敗しても続ける
    if (await enabled('[data-act=skip]')) await page.click('[data-act=skip]', { timeout: 1000 }).catch(() => {});
    await page.waitForTimeout(60);
    continue;
  }
  if (s.phase === 'build') {
    // 弱いカード（数字の小さいもの）を2枚捨て、山札から2枚引く
    const sorted = [...s.hand].sort((a, b) => a - b);
    for (const id of sorted.slice(0, 2)) await page.click(`[data-act=card][data-id="${id}"]`);
    if (!taken.has('build')) {
      await shot('01-build');
      taken.add('build');
    }
    await page.click('[data-act=build-confirm]');
    continue;
  }
  // 場を上回って出した後：直前に場にあったカードを手札に加えるか（最初の1回は加える）
  if (s.pendingTake !== null) {
    if (!taken.has('take')) {
      await shot('07-take-field');
      taken.add('take');
      await page.click('[data-testid=take-yes]');
    } else {
      await page.click('[data-testid=take-no]');
    }
    continue;
  }
  if (s.pendingSwap) {
    await page.click(`[data-act=card][data-id="${Math.max(...s.hand)}"]`);
    await page.click('[data-act=swap]');
    continue;
  }
  // 特殊カード：オーバーフェスタを1回、8切りを1回（別のラウンドで）使ってスクリーンショットを撮る
  if (s.special === 'held' && s.field !== null && (await enabled('[data-testid=special-btn]')) && !(taken.has('over') && taken.has('kiri'))) {
    await page.click('[data-testid=special-btn]');
    // 場が4枚以上になる足し方があるときだけ使う（いちばん多く足せるボタン）
    const results = await page.locator('[data-testid^=over-festa-]').evaluateAll((els) => els.map((e) => Number(e.dataset.result)));
    const bestIdx = results.reduce((bi, v, i) => (v > (results[bi] ?? 0) ? i : bi), 0);
    if (!taken.has('over') && results.length > 0 && (results[bestIdx] ?? 0) >= 4) {
      await shot('11-over-festa-select');
      await page.locator('[data-testid^=over-festa-]').nth(bestIdx).click();
      await shot('12-over-festa-done');
      taken.add('over');
      humanSpecial += 'overFesta ';
      continue;
    }
    // 8切り：8切りを使うモードにして、場を上回れる8（ID 63〜67）を選んで出す。出せる8がなければやめる
    if (!taken.has('kiri') && (await enabled('[data-testid=ability-kiri]'))) {
      await page.click('[data-testid=ability-kiri]');
      let done = false;
      for (const id of s.hand.filter((x) => x >= 63 && x <= 67)) {
        await page.click(`[data-act=card][data-id="${id}"]`);
        if (await enabled('[data-testid=play-btn]')) {
          await shot('13-kiri-select');
          await page.click('[data-testid=play-btn]');
          if ((await st()).pendingTake !== null) await page.click('[data-testid=take-no]');
          await shot('14-kiri-done');
          taken.add('kiri');
          humanSpecial += 'kiri ';
          done = true;
          break;
        }
        await page.click(`[data-act=card][data-id="${id}"]`);
      }
      if (done) continue;
      await page.click('[data-testid=kiri-cancel]');
      await page.click('[data-testid=special-btn]');
    }
    if (!taken.has('special')) {
      await shot('03-special-select');
      taken.add('special');
    }
    await page.click('[data-act=close]');
  }
  // 弱い順に1枚ずつ試し、出せるものを出す
  let played = false;
  const tryOrder = [...s.hand].sort((a, b) => a - b);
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
    // 既定（forced）ではボタンを押すと山札から自動で1枚引く（optional のときだけダイアログ）
    await page.click('[data-testid=pass-btn]');
    if (await page.locator('.pass-dialog').count()) await page.click('.pass-dialog button[data-act=pass]:not([disabled])');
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
console.log(JSON.stringify({ final: final.phase, rounds: final.roundNo, humanPlays, humanSpecial, taken: [...taken], errors }, null, 1));
await browser.close();
if (final.phase !== 'gameOver' || errors.length) process.exit(1);
