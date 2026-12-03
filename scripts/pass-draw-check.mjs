// 捨て札の山・パスで引く・場のカードを手札に加える場面を確かめる補助スクリプト（スクリーンショットを撮る）。
//   1. 手札構築：捨てた枚数だけ山札から引く（捨て札の山から引く枚数の選択はない）（27）
//   2. 場を上回って出した後：「場にあったカードを手札に加える／加えない」（28）
//   3. パス（既定 forced）：ボタンを押すと山札から自動で1枚引く（29）
//   4. 場が流れた後：場のカードが捨て札の山に入り、最後に出したカードが一番上（30）
//   5. 山札を0枚にしてパス：捨て札の山にカードがあっても引かずにパス（31）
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
    return {
      phase: s.phase,
      turn: s.turn,
      field: s.field === null ? null : s.field.cards.map((c) => c.id),
      hand: [...s.players[0].hand],
      deck: s.deck.length,
      discard: s.discard.length,
      discardTop: s.discard[s.discard.length - 1] ?? null,
      played: [...s.played],
      pendingTake: s.pendingTake,
    };
  });
const label = (sel) => page.locator(sel).first().innerText();

await page.goto(`${base}?cpus=3&seed=11&speed=slow&autostart=1`);
// 1. 手札構築（あなたの番まで待つ）
for (let i = 0; i < 300 && !((await st()).phase === 'build' && (await st()).turn === 0); i++) await page.waitForTimeout(100);
const b0 = await st();
for (const id of [...b0.hand].sort((a, b) => a - b).slice(0, 3)) await page.click(`[data-act=card][data-id="${id}"]`);
console.log('1. build hint:', await label('.build-row'));
await page.screenshot({ path: 'screenshots/27-build-deck-only.png' });
await page.click('[data-act=build-confirm]');
await page.waitForTimeout(200);
const b1 = await st();
console.log('1. deck', b0.deck, '->', b1.deck, '/ discard', b0.discard, '->', b1.discard);

// 2〜5. 大富豪フェーズ。場にカードがあり、上回れるあなたの番を待つ
let tookShot = false;
let passShot = false;
let flowShot = false;
await page.goto(`${base}?cpus=3&seed=11&speed=fast&autostart=1`);
for (let i = 0; i < 2000 && !(tookShot && passShot && flowShot); i++) {
  const s = await st();
  if (s.phase === 'roundEnd' || s.phase === 'gameOver') break;
  if (s.turn !== 0) {
    await page.waitForTimeout(80);
    continue;
  }
  if (s.phase === 'build') {
    await page.click('[data-act=build-confirm]');
    continue;
  }
  if (s.pendingTake !== null) {
    console.log('2. take choice:', await label('.take-row'));
    await page.screenshot({ path: 'screenshots/28-take-field.png' });
    const h = s.hand.length;
    await page.click('[data-testid=take-yes]');
    await page.waitForTimeout(200);
    const t = await st();
    console.log('2. hand', h, '->', t.hand.length, '/ log:', await page.locator('#log-list li', { hasText: 'を手札に加えた' }).last().innerText().catch(() => '?'));
    tookShot = true;
    continue;
  }
  // 出せるなら一番弱い1枚、出せなければパス
  let played = false;
  for (const id of [...s.hand].sort((a, b) => a - b)) {
    await page.click(`[data-act=card][data-id="${id}"]`);
    const btn = page.locator('[data-testid=play-btn]');
    if ((await btn.count()) && (await btn.isEnabled()) && (s.field !== null || !tookShot)) {
      await btn.click();
      played = true;
      break;
    }
    await page.click(`[data-act=card][data-id="${id}"]`);
  }
  if (played) continue;
  if (await page.locator('[data-testid=pass-btn]').isEnabled()) {
    const before = await st();
    const text = await label('[data-testid=pass-btn]');
    await page.click('[data-testid=pass-btn]');
    await page.waitForTimeout(150);
    const after = await st();
    if (!passShot && before.deck > 0) {
      console.log('3. pass button:', text, '/ hand', before.hand.length, '->', after.hand.length, '/ deck', before.deck, '->', after.deck, '/ discard', before.discard, '->', after.discard);
      await page.screenshot({ path: 'screenshots/29-pass-auto-draw.png' });
      passShot = true;
    }
    // 場が流れるのを待って、捨て札の山の一番上を確かめる
    for (let k = 0; k < 60 && !flowShot; k++) {
      const f = await st();
      if (f.field === null && f.discard > before.discard) {
        const lastPlayed = before.played[before.played.length - 1];
        console.log('4. flowed: discard', before.discard, '->', f.discard, '/ top', f.discardTop, '= last played', lastPlayed, f.discardTop === lastPlayed, '/ shown count:', await label('[data-testid=discard-count]'));
        await page.screenshot({ path: 'screenshots/30-discard-after-flow.png' });
        flowShot = true;
      }
      if (f.turn === 0 || f.field === null) break;
      await page.waitForTimeout(80);
    }
    continue;
  }
  await page.click('[data-act=card]');
  await page.waitForTimeout(50);
}

// 5. 山札を0枚にして、場があるあなたの番でパス
for (let i = 0; i < 600; i++) {
  const s = await st();
  if (s.turn === 0 && s.phase === 'play' && s.field !== null && s.pendingTake === null) break;
  if (s.turn === 0 && s.phase === 'play' && s.pendingTake !== null) await page.click('[data-testid=take-no]');
  else if (s.turn === 0 && s.phase === 'play') {
    await page.locator('[data-act=card]').first().click();
    if (await page.locator('[data-testid=play-btn]').isEnabled()) await page.click('[data-testid=play-btn]');
  }
  await page.waitForTimeout(80);
}
await page.evaluate(() => {
  const s = window.__rabbit8.state;
  s.discard.push(...s.deck.splice(0));
  s.version += 1;
});
await page.locator('[data-act=card]').first().click();
await page.locator('[data-act=card]').first().click();
const e0 = await st();
console.log('5. pass button:', await label('[data-testid=pass-btn]'), '/ deck note:', await label('[data-testid=deck-empty-note]'), '/ discard', e0.discard);
await page.screenshot({ path: 'screenshots/31-pass-deck-empty.png' });
await page.click('[data-testid=pass-btn]');
await page.waitForTimeout(200);
const e1 = await st();
console.log('5. hand', e0.hand.length, '->', e1.hand.length, '/ discard', e0.discard, '->', e1.discard);
console.log('shots:', { tookShot, passShot, flowShot });
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
