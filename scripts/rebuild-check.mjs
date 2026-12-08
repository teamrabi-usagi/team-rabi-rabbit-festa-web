// 「テーブルを作り直す」まわりをブラウザ3つ（＋ひとり用1つ）で確かめる（Playwright）。
// 使い方: `npm run build && PORT=3100 npm start` でサーバーを起動してから
//   node scripts/rebuild-check.mjs http://localhost:3100/
// - ホストがゲームの途中で「テーブルを作り直す」→ 全員が待合室（お知らせ）→ 人数を選び直して再開
// - 参加者がゲーム中に「部屋を出る」→ 席の情報が消えてトップへ
// - ゲーム終了後、ホストの「同じメンバーでもう一度」→ 同じ部屋の待合室で設定を選び直して開始
// - ホストが出ると次の人がホストになる
// - 消えた部屋の席の情報が残っていても、自動で忘れて入口に戻り、新しく部屋を作れる
// - ひとりで遊ぶ：ゲーム中に「やめて開始画面へ」
// screenshots/rebuild-*.png を撮る。Playwright のブラウザが別の場所にあるなら環境変数 CHROME_PATH で指定。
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
  await p.page.waitForTimeout(250);
  await p.page.screenshot({ path: join(outDir, `rebuild-${name}.png`) });
  console.log('screenshot', `rebuild-${name}.png`);
};
const msgOf = (p) => p.page.evaluate(() => window.__rabbitOnline?.message ?? null);
const stored = (p) => p.page.evaluate(() => [sessionStorage.getItem('rabbit-festa:session'), localStorage.getItem('rabbit-festa:session')]);
function check(cond, what) {
  if (!cond) throw new Error(`check failed: ${what}`);
  console.log('ok:', what);
}

/** 自分の手番なら、画面のボタンで1手指す（出せる1枚があれば出す・なければパス）。online-check.mjs と同じ。 */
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

const A = await openPlayer('A');
const B = await openPlayer('B');
const C = await openPlayer('C');

// 1. A が部屋を作り、B・C が招待URLで入る
await A.page.goto(`${base}?online=1`);
await A.page.fill('[data-testid=entry-name]', 'うさこ');
await A.page.click('[data-testid=create-room]');
await A.page.waitForSelector('[data-testid=room-code]');
const code = (await A.page.textContent('[data-testid=room-code]')).trim();
const url = await A.page.inputValue('[data-testid=room-url]');
for (const [p, name] of [[B, 'ぴょん'], [C, 'みみこ']]) {
  await p.page.goto(url);
  await p.page.fill('[data-testid=entry-name]', name);
  await p.page.click('[data-testid=join-room]');
  await p.page.waitForSelector('[data-testid=settings-summary]');
}

// 2. 4人（3人＋CPU1）・制限なし・CPUはやい・ライフ1で開始
await A.page.check('#room-settings input[name=seatCount][value="4"]');
await A.page.selectOption('#room-settings select[name=turnTimeoutSec]', '0');
await A.page.check('#room-settings input[name=cpuSpeed][value="fast"]');
await A.page.fill('#room-settings input[name=lives]', '1');
await A.page.dispatchEvent('#room-settings input[name=lives]', 'change');
await B.page.waitForFunction(() => document.querySelector('[data-testid=settings-summary]')?.textContent?.includes('ライフ 1'));
await A.page.click('[data-testid=start-online]');
for (const p of [A, B, C]) await p.page.waitForSelector('[data-testid=hand]');
check((await A.page.locator('[data-testid=rebuild-open]').count()) === 1, 'host sees テーブルを作り直す in game');
check((await B.page.locator('[data-testid=rebuild-open]').count()) === 0, 'guest does not see テーブルを作り直す');
check((await B.page.locator('[data-testid=quit-open]').count()) === 1, 'guest sees 部屋を出る in game');
await shot(A, '01-game-host-topbar');

// 3. ホストがゲームの途中で作り直す
await A.page.click('[data-testid=rebuild-open]');
await A.page.waitForSelector('[data-testid=rebuild-confirm]');
await shot(A, '02-rebuild-confirm');
await A.page.click('[data-testid=rebuild-confirm]');
for (const p of [A, B, C]) await p.page.waitForSelector('[data-testid=lobby-notice]');
check((await B.page.textContent('[data-testid=lobby-notice]')).includes('作り直しました'), 'guest sees rebuild notice');
await shot(B, '03-guest-lobby-notice');

// 4. ホストが人数を選び直す（5人）
await A.page.check('#room-settings input[name=seatCount][value="5"]');
await B.page.waitForFunction(() => document.querySelector('[data-testid=settings-summary]')?.textContent?.includes('5人で遊ぶ'));
await shot(A, '04-host-reselect');
await A.page.click('[data-testid=start-online]');
for (const p of [A, B, C]) await p.page.waitForSelector('[data-testid=hand]');
check((await msgOf(A)).view.players.length === 5, 'restarted with 5 seats');
check((await msgOf(A)).view.roundNo === 1, 'restarted from round 1');

// 5. B がゲーム中に部屋を出る → トップへ、席の情報は消える
await B.page.click('[data-testid=quit-open]');
await B.page.waitForSelector('[data-testid=quit-confirm]');
await shot(B, '05-guest-quit-confirm');
await B.page.click('[data-testid=quit-confirm]');
await B.page.waitForSelector('[data-testid=start-btn]');
const bs = await stored(B);
check(bs[0] === null && bs[1] === null, 'guest seat info cleared after leaving');
await shot(B, '06-guest-back-to-top');
await A.page.waitForFunction(() => window.__rabbitOnline?.message?.seats?.[1]?.playerId === null);
check(true, 'left seat is now CPU');

// 6. A と C でゲーム終了まで
const t0 = Date.now();
for (;;) {
  const ma = await msgOf(A);
  if (ma !== null && ma.view.phase === 'gameOver') break;
  if (Date.now() - t0 > 8 * 60 * 1000) throw new Error('game did not finish in time');
  const didA = await step(A);
  const didC = await step(C);
  if (!didA && !didC) await A.page.waitForTimeout(150);
}
await A.page.waitForSelector('[data-testid=play-again]');
await C.page.waitForSelector('[data-testid=wait-host]');
check((await C.page.locator('[data-testid=play-again]').count()) === 0, 'guest has no play-again (waits for host)');
await shot(A, '07-gameover-host');
await shot(C, '08-gameover-guest');

// 7. ホストの「同じメンバーでもう一度」→ 同じ部屋の待合室で設定を選び直す
await A.page.click('[data-testid=play-again]');
await C.page.waitForSelector('[data-testid=lobby-notice]');
check((await C.page.textContent('[data-testid=room-code]')).trim() === code, 'same room code after play again');
await A.page.check('#room-settings input[name=seatCount][value="3"]');
await C.page.waitForFunction(() => document.querySelector('[data-testid=settings-summary]')?.textContent?.includes('3人で遊ぶ'));
await shot(C, '09-play-again-lobby-guest');
await A.page.click('[data-testid=start-online]');
await C.page.waitForSelector('[data-testid=hand]');
check((await msgOf(C)).view.players.length === 3, 'next game with 3 seats');

// 8. ホストが出る → C がホストになる
await A.page.click('[data-testid=quit-open]');
await A.page.click('[data-testid=quit-confirm]');
await A.page.waitForSelector('[data-testid=start-btn]');
await C.page.waitForSelector('[data-testid=rebuild-open]');
check(true, 'C became host after A left');
await shot(C, '10-new-host');
// 新しいホストも作り直せる
await C.page.click('[data-testid=rebuild-open]');
await C.page.click('[data-testid=rebuild-confirm]');
await C.page.waitForSelector('[data-testid=start-online]');
check(true, 'new host can rebuild the table');

// 9. 消えた部屋の席の情報：このタブ・この端末に残っていても、自動で忘れて入口へ
await B.page.evaluate(() => {
  const s = JSON.stringify({ code: 'ZZZZ', reconnectToken: 'stale-token', name: 'ぴょん' });
  sessionStorage.setItem('rabbit-festa:session', s);
  localStorage.setItem('rabbit-festa:session', s);
});
await B.page.goto(`${base}?room=ZZZZ`);
await B.page.waitForSelector('[data-testid=entry-error]');
check(new URL(B.page.url()).search === '?online=1', 'URL reset to the entry');
const st = await stored(B);
check(st[0] === null && st[1] === null, 'stale tab seat forgotten');
check((await B.page.locator('[data-testid=resume-btn]').count()) === 0, 'no resume button for a vanished room');
await shot(B, '11-stale-room-forgotten');
// この端末だけに残っていた場合（ブラウザを開き直した）
await B.page.evaluate(() => localStorage.setItem('rabbit-festa:session', JSON.stringify({ code: 'ZZZZ', reconnectToken: 'stale-token', name: 'ぴょん' })));
await B.page.goto(`${base}?online=1`);
await B.page.waitForSelector('[data-testid=create-room]');
await B.page.waitForFunction(() => localStorage.getItem('rabbit-festa:session') === null);
check((await B.page.locator('[data-testid=resume-btn]').count()) === 0, 'stale device seat forgotten without a resume button');
await B.page.fill('[data-testid=entry-name]', 'ぴょん');
await B.page.click('[data-testid=create-room]');
await B.page.waitForSelector('[data-testid=room-code]');
check((await B.page.textContent('[data-testid=room-code]')).trim() !== code, 'can create a fresh room');
await shot(B, '12-fresh-room');

// 10. ひとりで遊ぶ：ゲーム中にやめて開始画面へ
const D = await openPlayer('D');
await D.page.goto(base);
await D.page.click('[data-testid=start-btn]');
await D.page.waitForSelector('[data-testid=hand]');
await D.page.click('[data-testid=quit-open]');
await D.page.waitForSelector('[data-testid=quit-confirm]');
await shot(D, '13-solo-quit-confirm');
await D.page.click('[data-testid=quit-confirm]');
await D.page.waitForSelector('[data-testid=start-btn]');
await shot(D, '14-solo-back-to-start');
check(true, 'solo game can quit to the start screen');

console.log(errors.length === 0 ? 'no page errors' : `page errors:\n${errors.join('\n')}`);
await browser.close();
if (errors.length > 0) process.exit(1);
