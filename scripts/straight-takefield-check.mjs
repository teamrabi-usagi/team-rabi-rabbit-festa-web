// 8連番のラビット8と、捨て札拾い（takeField）の設定を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. 開始画面のルール設定（捨て札拾いは既定でオフ・8連番は既定でオン）（60）
//   2. CPUの手番中に、あなたの手札を「3〜10の8枚の連番」に置きかえる → 「ラビット8！」ボタン（61）→ 押して上がる（62）
//      手札9枚（3〜10＋1枚）ではボタンが出ないことも見る
//   3. サマリーカードの裏：既定（63）・捨て札拾いあり（64、画面の上に「捨て札拾いあり」）
//   4. オンライン（サーバーの URL を2つ目の引数に渡したときだけ）：ホストが捨て札拾いをオン → 参加者の待合室のルール（65）
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/straight-takefield-check.mjs [URL] [オンラインのURL]
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
const base = process.argv[2] ?? 'http://localhost:5173/';
const online = process.argv[3] ?? null;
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

// 1. 開始画面
await page.goto(base);
const tf = page.locator('[data-testid=rule-take-field]');
console.log('1. start: takeField checked', await tf.isChecked(), '/ r8straight checked', await page.locator('input[name=r8straight]').isChecked(), '/ r8straightWild checked', await page.locator('input[name=r8straightWild]').isChecked());
await tf.scrollIntoViewIfNeeded();
await page.screenshot({ path: 'screenshots/60-start-rules.png', fullPage: true });

/** 大富豪フェーズで、CPU の手番になるまで進める。 */
async function toCpuTurn(query) {
  await page.goto(`${base}?cpus=2&seed=99&speed=slow&autostart=1${query}`);
  for (let i = 0; i < 600; i++) {
    const s = await st();
    if (s.phase === 'play' && s.turn !== 0) return;
    if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
    if (s.turn === 0 && s.phase === 'play') {
      if (await page.locator('[data-testid=pass-btn]').isEnabled()) {
        await page.click('[data-testid=pass-btn]');
        await page.locator('.pass-dialog button[data-act=pass]:not([disabled])').first().click().catch(() => {});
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

/** 自分（席0）の手札を、数字の並び nums（各数字のふだん一番弱いカード）に置きかえる。small-strong（0〜12・v は v 枚）。 */
async function setHand(nums, note) {
  return page.evaluate(({ nums, note }) => {
    const s = window.__rabbit8.state;
    const first = (v) => (v === 0 ? 0 : 1 + (v * (v - 1)) / 2);
    const want = nums.map((v) => first(v) + Math.max(1, v) - 1).filter((id) => !s.played.includes(id));
    for (const id of want) {
      for (const arr of [s.deck, s.discard, ...s.players.map((p) => p.hand)]) {
        const i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1);
      }
    }
    const p = s.players[0];
    s.deck.push(...p.hand);
    p.hand = want;
    s.log.push({ seq: s.log.length, round: s.roundNo, player: null, kind: 'info', text: `（確認用に置きかえ）${note}` });
    s.version += 1;
    return p.hand.length;
  }, { nums, note });
}

async function rerender() {
  await page.evaluate(() => {
    const b = document.createElement('button');
    b.dataset.act = 'clear-sel';
    document.querySelector('[data-act]').parentElement.appendChild(b);
    b.click();
  });
  await page.waitForTimeout(150);
}

// 2. 8連番のラビット8
await toCpuTurn('');
console.log('2. nine cards (3-10 + 12):', await setHand([3, 4, 5, 6, 7, 8, 9, 10, 12], 'あなたの手札が「3〜10の連番＋12」の9枚'));
await rerender();
console.log('   button with 9 cards:', await page.locator('[data-testid=rabbit8-btn]').count());
console.log('   eight cards (3-10):', await setHand([3, 4, 5, 6, 7, 8, 9, 10], 'あなたの手札が「3〜10の8枚の連番」'));
await rerender();
console.log('   button with 8-card straight:', await page.locator('[data-testid=rabbit8-btn]').count(), (await page.locator('[data-testid=rabbit8-btn]').textContent())?.trim());
await page.screenshot({ path: 'screenshots/61-rabbit8-straight-button.png' });
await page.click('[data-testid=rabbit8-btn]');
await page.waitForSelector('[data-testid=rabbit8-dialog]');
console.log('   declared:', JSON.stringify((await st()).r8 && { kind: (await st()).r8.kind, low: (await st()).r8.low, top: (await st()).r8.top, wild: (await st()).r8.wild }));
console.log('   dialog:', (await page.locator('[data-testid=rabbit8-dialog] .big-msg').textContent())?.trim());
await page.waitForTimeout(1200);
await page.screenshot({ path: 'screenshots/62-rabbit8-straight-declared.png' });

// 3. サマリーカードの裏（既定・捨て札拾いあり）
for (const [query, file] of [['', '63-summary-back-default.png'], ['&takeField=1', '64-summary-back-take-field.png']]) {
  await toCpuTurn(query);
  await page.click('[data-testid=summary-btn]');
  await page.click('[data-testid=summary-flip]');
  await page.waitForTimeout(200);
  const t = await page.locator('[data-testid=summary-big]').textContent();
  console.log(`3. ${file}: 捨て札拾い ${t.includes('捨て札拾い')} / 8連番 ${t.includes('ちょうど8枚の')} / tag ${await page.locator('[data-testid=rule-tag-take-field]').count()}`);
  await page.screenshot({ path: `screenshots/${file}` });
}

// 4. オンライン：ホストが捨て札拾いをオンにすると、参加者の待合室のルールに出る
if (online !== null) {
  const ctxA = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const ctxB = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const A = await ctxA.newPage();
  const B = await ctxB.newPage();
  for (const [l, p] of [['A', A], ['B', B]]) p.on('pageerror', (e) => errors.push(`${l}: ${e}`));
  await A.goto(online);
  await A.click('[data-testid=online-entry]');
  await A.fill('[data-testid=entry-name]', 'うさこ');
  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room-code]');
  const url = await A.inputValue('[data-testid=room-url]');
  await B.goto(url);
  await B.fill('[data-testid=entry-name]', 'ぴょん');
  await B.click('[data-testid=join-room]');
  await B.waitForSelector('[data-testid=rules-summary]');
  console.log('4. guest rules (before):', (await B.textContent('[data-testid=rules-summary]')).trim());
  await A.check('#room-settings [data-testid=rule-take-field]');
  await B.waitForFunction(() => document.querySelector('[data-testid=rules-summary]')?.textContent?.includes('捨て札拾い あり'));
  console.log('   guest rules (after):', (await B.textContent('[data-testid=rules-summary]')).trim());
  await A.locator('#room-settings [data-testid=rule-take-field]').scrollIntoViewIfNeeded();
  await A.screenshot({ path: 'screenshots/65-online-host-take-field.png', fullPage: true });
  await B.screenshot({ path: 'screenshots/66-online-guest-rules.png', fullPage: true });
  await A.click('[data-testid=start-online]');
  await B.waitForSelector('[data-testid=rule-tag-take-field]');
  console.log('   guest in game: tag', await B.locator('[data-testid=rule-tag-take-field]').count());
  await B.screenshot({ path: 'screenshots/67-online-guest-game-tag.png' });
  await ctxA.close();
  await ctxB.close();
}

console.log('errors:', errors.length ? errors : 'none');
await browser.close();
