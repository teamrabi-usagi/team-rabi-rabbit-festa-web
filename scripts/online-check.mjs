// オンライン対戦をブラウザ3つで確かめる（Playwright）。
// 使い方: `npm run build && PORT=3100 npm start` でサーバーを起動してから
//   node scripts/online-check.mjs http://localhost:3100/
// ブラウザA（ホスト）が部屋を作り、ブラウザB（友達）が招待URLで入り、2人＋CPU2人の4人でゲーム終了まで画面を操作して遊ぶ。
// 途中でBを再読み込みして同じ席に戻れること、ブラウザC（3人目）が始まった部屋には入れないことも見る。
// screenshots/online-*.png を撮る。Playwright のブラウザが別の場所にあるなら環境変数 CHROME_PATH で指定。
import { chromium } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';

const base = process.argv[2] ?? 'http://localhost:3100/';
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
const errors = [];
async function openPlayer(label) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${label}: ${m.text()}`);
  });
  return { label, ctx, page };
}
const shot = async (p, name) => {
  await p.page.waitForTimeout(200);
  await p.page.screenshot({ path: join(outDir, `online-${name}.png`) });
  console.log('screenshot', `online-${name}.png`);
};
const msgOf = (p) => p.page.evaluate(() => window.__rabbitOnline?.message ?? null);

const A = await openPlayer('A');
const B = await openPlayer('B');
const C = await openPlayer('C');

// A：開始画面 → オンライン → 部屋を作る
await A.page.goto(base);
await A.page.click('[data-testid=online-entry]');
await A.page.fill('[data-testid=entry-name]', 'うさこ');
await shot(A, '01-entry');
await A.page.click('[data-testid=create-room]');
await A.page.waitForSelector('[data-testid=room-code]');
const code = (await A.page.textContent('[data-testid=room-code]')).trim();
const url = await A.page.inputValue('[data-testid=room-url]');
console.log('room', code, url);

// B：招待URLで入る
await B.page.goto(url);
await B.page.fill('[data-testid=entry-name]', 'ぴょん');
await B.page.click('[data-testid=join-room]');
await B.page.waitForSelector('[data-testid=settings-summary]');

// A：人数4（2人＋CPU2人）・制限時間30秒・CPUはやい・ライフ1
await A.page.check('#room-settings input[name=seatCount][value="4"]');
await A.page.selectOption('#room-settings select[name=turnTimeoutSec]', '30');
await A.page.check('#room-settings input[name=cpuSpeed][value="fast"]');
await A.page.fill('#room-settings input[name=lives]', '1');
await A.page.dispatchEvent('#room-settings input[name=lives]', 'change');
await B.page.waitForFunction(() => document.querySelector('[data-testid=settings-summary]')?.textContent?.includes('ライフ 1'));
await shot(A, '02-lobby-host');
await shot(B, '03-lobby-guest');

await A.page.click('[data-testid=start-online]');
await A.page.waitForSelector('[data-testid=hand]');
await B.page.waitForSelector('[data-testid=hand]');
await shot(A, '04-game-host');
await shot(B, '05-game-guest');

// C：始まった部屋には入れない
await C.page.goto(`${base}?room=${code}`);
await C.page.fill('[data-testid=entry-name]', 'みみこ');
await C.page.click('[data-testid=join-room]');
await C.page.waitForSelector('[data-testid=entry-error]');
await shot(C, '06-third-browser-rejected');

/** 自分の手番なら、画面のボタンで1手指す（出せる1枚があれば出す・なければパス）。 */
async function step(p) {
  const page = p.page;
  if ((await page.locator('[data-testid=rabbit8-close]').count()) > 0) {
    await page.click('[data-testid=rabbit8-close]');
    return true;
  }
  const m = await msgOf(p);
  if (m === null) return false;
  const v = m.view;
  if (v.phase === 'roundEnd') {
    if ((await page.locator('[data-testid=next-round]').count()) > 0) await page.click('[data-testid=next-round]');
    return true;
  }
  if (!(v.phase === 'build' || v.phase === 'play') || v.turn !== m.seat || v.players[m.seat].out) return false;
  if (v.phase === 'build') {
    // 1回目のラウンドだけ、いちばん弱いカードを1枚捨ててみる
    const cards = page.locator('[data-testid=hand] [data-act=card]');
    if (v.roundNo === 1 && (await cards.count()) > 0) await cards.last().click();
    await page.click('[data-act=build-confirm]');
    return true;
  }
  if (v.pendingTake !== null) {
    await page.click('[data-testid=take-no]');
    return true;
  }
  if (v.pendingSwap) {
    await page.locator('[data-testid=hand] [data-act=card]').first().click();
    await page.click('[data-act=swap]');
    return true;
  }
  const cards = page.locator('[data-testid=hand] [data-act=card]');
  const n = await cards.count();
  for (let i = n - 1; i >= 0; i--) {
    await cards.nth(i).click();
    const play = page.locator('[data-testid=play-btn]:not([disabled])');
    if ((await play.count()) > 0) {
      await play.first().click();
      return true;
    }
    await cards.nth(i).click();
  }
  const pass = page.locator('[data-testid=pass-btn]:not([disabled])');
  if ((await pass.count()) > 0) {
    await pass.click();
    const deck = page.locator('[data-testid=pass-deck]:not([disabled]), [data-testid=pass-none]:not([disabled])');
    if ((await deck.count()) > 0) await deck.first().click();
    return true;
  }
  return false;
}

let reloaded = false;
let shotMid = false;
const t0 = Date.now();
for (;;) {
  const ma = await msgOf(A);
  if (ma !== null && ma.view.phase === 'gameOver') break;
  if (Date.now() - t0 > 8 * 60 * 1000) throw new Error('game did not finish in time');
  const didA = await step(A);
  const didB = await step(B);
  if (!shotMid && ma !== null && ma.view.phase === 'play' && ma.view.field !== null) {
    shotMid = true;
    await shot(A, '07-play-host');
    await shot(B, '08-play-guest');
  }
  // 途中で B を再読み込み（同じ端末・同じタブ）→ 同じ席に戻る
  if (!reloaded && ma !== null && ma.view.phase === 'play' && ma.view.log.length > 20) {
    reloaded = true;
    const seatBefore = (await msgOf(B))?.seat;
    await B.page.reload();
    await B.page.waitForSelector('[data-testid=hand]');
    await B.page.waitForFunction(() => window.__rabbitOnline?.message !== null);
    const seatAfter = (await msgOf(B))?.seat;
    console.log('reload: seat', seatBefore, '->', seatAfter);
    if (seatBefore !== seatAfter) throw new Error('B did not return to the same seat');
    await shot(B, '09-guest-after-reload');
  }
  if (!didA && !didB) await A.page.waitForTimeout(150);
}
await A.page.waitForSelector('[data-testid=new-game]');
await B.page.waitForSelector('[data-testid=leave-room]');
await shot(A, '10-gameover-host');
await shot(B, '11-gameover-guest');

const ma = await msgOf(A);
const mb = await msgOf(B);
console.log('loser seat', ma.view.loser, 'rounds', ma.view.roundNo, 'same result on B:', mb.view.loser === ma.view.loser);
// 他人の手札が届いていないこと（届いた情報に hand / deck というキーがない）
for (const [label, m] of [['A', ma], ['B', mb]]) {
  const text = JSON.stringify(m);
  for (const key of ['"hand"', '"deck"', '"played"', '"ownDiscards"']) if (text.includes(key)) throw new Error(`${label} received ${key}`);
}
if (!reloaded) throw new Error('reload step did not run');
if (mb.view.loser !== ma.view.loser) throw new Error('A and B disagree');
console.log(errors.length === 0 ? 'no page errors' : `page errors:\n${errors.join('\n')}`);
await browser.close();
if (errors.length > 0) process.exit(1);
