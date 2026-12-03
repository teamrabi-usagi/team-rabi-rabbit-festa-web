// オーバーフェスタで4枚以上になった場に、手札から同じ枚数の組を出す場面を確かめる補助スクリプト。
// シード固定で自分の手番（大富豪フェーズ）まで進め、場と手札を「1〜7 の7枚の階段（CPUがオーバーフェスタで作った場）」と
// 「4〜10 の連番を持つ手札」に置きかえてから、7枚を選んで出す。
// 使い方: 別ターミナルで `npm run dev` を起動してから node scripts/big-field-check.mjs [URL]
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
await page.goto(`${base}?cpus=2&seed=99&speed=fast&autostart=1`);
for (let i = 0; i < 400; i++) {
  const s = await page.evaluate(() => { const s = window.__rabbit8.state; return { phase: s.phase, turn: s.turn }; });
  if (s.turn === 0 && s.phase === 'build') { await page.click('[data-act=build-confirm]'); continue; }
  if (s.phase === 'roundEnd') { await page.click('[data-testid=next-round]'); continue; }
  if (s.turn === 0 && s.phase === 'play') break;
  // 押す直前に自分の番になってボタンが無効になることがあるので、失敗しても続ける
  if (await page.locator('[data-act=skip]').isEnabled()) await page.click('[data-act=skip]', { timeout: 1000 }).catch(() => {});
  await page.waitForTimeout(100);
}

// 場：CPU1 がオーバーフェスタで作った 1〜7 の7枚の階段。手札：4〜10 の連番＋2枚。
const ids = await page.evaluate(() => {
  const s = window.__rabbit8.state;
  // カードID は数字の昇順（数字1〜13、枚数は 13−数字・12と13は1枚）、同じ数字は★の低い順。★ = ID + 1。数字 v の k 番目（★の高い順）
  const count = (v) => Math.max(1, 13 - v);
  const card = (v, k) => { let off = 0; for (let u = 1; u < v; u++) off += count(u); return off + count(v) - 1 - k; };
  const take = (id) => {
    for (const arr of [s.deck, s.discard, s.played, ...s.players.map((p) => p.hand)]) {
      const i = arr.indexOf(id);
      if (i >= 0) arr.splice(i, 1);
    }
    if (s.field) s.field.cards = s.field.cards.filter((c) => c.id !== id);
    return id;
  };
  const back = (cards) => { for (const id of cards) s.deck.push(id); };
  // 場（とその下）に出ていたカードは山札へ戻す
  back(s.played.splice(0));
  back(s.players[0].hand.splice(0));
  const fieldCards = [1, 2, 3, 4, 5, 6, 7].map((v) => take(card(v, 1)));
  const run = [4, 5, 6, 7, 8, 9, 10].map((v) => take(card(v, 0)));
  const extra = [take(card(2, 0)), take(card(11, 0))];
  s.players[0].hand = [...run, ...extra];
  s.field = { cards: fieldCards.map((id) => ({ id, as: null })), kind: 'stairs', size: 7, strength: card(7, 1) + 1, low: 1, top: 7, owner: 1 };
  s.played = [...fieldCards];
  s.pendingTake = null;
  s.passCount = 0;
  s.turn = 0;
  s.log.push({ seq: s.log.length, round: s.roundNo, player: null, kind: 'info', text: '（確認用に置きかえ）ミミがオーバーフェスタで1〜7の7枚の階段にした場面' });
  s.version += 1;
  return { run, total: s.deck.length + s.discard.length + s.played.length + s.players.reduce((a, p) => a + p.hand.length, 0) };
});
console.log('card total', ids.total);
// 画面を描き直す（「選択を解除」と同じ扱いのボタンを一時的に置いて押す）
await page.evaluate(() => {
  const b = document.createElement('button');
  b.dataset.act = 'clear-sel';
  document.querySelector('[data-act]').parentElement.appendChild(b);
  b.click();
});
for (const id of ids.run) await page.click(`[data-act=card][data-id="${id}"]`);
const labels = await page.locator('[data-act=play]').allInnerTexts();
console.log('play options:', labels);
console.log('hint:', await page.locator('.hint').first().innerText());
await page.screenshot({ path: 'screenshots/16-big-field-select.png' });
await page.locator('[data-act=play]').first().click();
await page.waitForTimeout(150);
const after = await page.evaluate(() => { const s = window.__rabbit8.state; return { field: s.field, log: s.log.slice(-1)[0]?.text }; });
console.log('field:', JSON.stringify({ kind: after.field.kind, size: after.field.size, low: after.field.low, top: after.field.top, owner: after.field.owner }));
console.log('log:', after.log);
await page.screenshot({ path: 'screenshots/17-big-field-played.png' });
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
