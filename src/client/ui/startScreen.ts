/**
 * 開始画面：オンライン対戦への入口と、CPU対戦の設定（名前・CPUの人数・ルール設定（【オプション】の項目）・CPUの速さ）。
 */

import type { Ability, RuleOptions } from '../../shared/types.js';
import { ABILITY_LABELS, ALL_ABILITIES, normalizeRules } from '../../shared/types.js';
import { cardBackSvg, cardFaceSvg, specialCardSvg } from './cardArt.js';
import type { AppSettings, Speed } from './settings.js';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

/** ルール設定（【オプション】の項目）の入力欄。オンライン対戦の部屋の設定でも使う。 */
export function rulesFieldset(r: RuleOptions): string {
  return `
      <fieldset>
        <legend>ルール設定（【オプション】）</legend>
        <label><input type="checkbox" name="specialInHand" ${r.specialInHand ? 'checked' : ''}> 特殊カードを手札に数える（出し切らないと上がれない）<span class="muted">既定：数えない</span></label>
        <label>フェスタで足せる場の最大枚数
          <select name="festaMax"><option value="3" ${r.festaMaxField === 3 ? 'selected' : ''}>3枚（既定）</option><option value="4" ${r.festaMaxField === 4 ? 'selected' : ''}>4枚（3枚の場にも足せる）</option></select></label>
        <label>革命中のフェスタの向き
          <select name="festaRev"><option value="reverse" ${r.festaRevolution === 'reverse' ? 'selected' : ''}>逆にする（大きいうさぎコンテストで強くなる向き：階段は数字の大きい側・同じ数字は★がより大きいカード。既定）</option><option value="normal" ${r.festaRevolution === 'normal' ? 'selected' : ''}>ふだんと同じ（数字の小さい側・★がより小さいカード）</option></select></label>
        <div class="radio-row">ラビット8（そろったらいつでも宣言して上がれる）：
          <label>必要な枚数 <input type="number" name="r8" min="4" max="12" value="${r.rabbitEightCount}"></label>
          <label><input type="checkbox" name="r8straight" ${r.rabbitEightStraight ? 'checked' : ''}> 連番でもよい<span class="muted">既定：同じ数字だけ</span></label>
          <label><input type="checkbox" name="r8wild" ${r.rabbitEightWild ? 'checked' : ''}> 特殊カードをワイルドとして1枚分に数える</label>
          <label><input type="checkbox" name="r8wildTop" ${r.rabbitEightWildTop ? 'checked' : ''}> 連番の一番上もワイルドで埋めてよい</label>
        </div>
        <label>パスしたとき
          <select name="passDraw">
            <option value="forced" ${r.passDraw === 'forced' ? 'selected' : ''}>山札から必ず1枚引く（山札がなければ引かない。既定）</option>
            <option value="optional" ${r.passDraw === 'optional' ? 'selected' : ''}>山札から1枚引いてもよい（引かなくてもよい）</option>
            <option value="none" ${r.passDraw === 'none' ? 'selected' : ''}>引かない</option>
            <option value="swap" ${r.passDraw === 'swap' ? 'selected' : ''}>山札から1枚引いて1枚捨てる（試験用）</option>
          </select></label>
        <label><input type="checkbox" name="takeField" ${r.takeField ? 'checked' : ''}> 場を上回って出したら、直前に場にあったカードを手札に加えてもよい<span class="muted">既定：加えてもよい</span></label>
        <label>8切りつきの8（出すと場を流して続けて出せる）
          <select name="cut8">
            <option value="off" ${r.eightCutCard === 'off' ? 'selected' : ''}>なし（既定）</option>
            <option value="weakest" ${r.eightCutCard === 'weakest' ? 'selected' : ''}>8の中で一番弱いカード（★36）</option>
            <option value="strongest" ${r.eightCutCard === 'strongest' ? 'selected' : ''}>8の中で一番強いカード（★29）</option>
          </select></label>
        <div class="radio-row">特殊カードで選べる能力：
          ${ALL_ABILITIES.map((a) => `<label><input type="checkbox" name="ab-${a}" ${r.allowedAbilities.includes(a) ? 'checked' : ''}> ${ABILITY_LABELS[a]}</label>`).join('')}
        </div>
        <label>ライフ <input type="number" name="lives" min="1" max="9" value="${r.startingLives}"></label>
      </fieldset>`;
}

/** rulesFieldset の入力からルール設定を読む。 */
export function readRules(fd: FormData): RuleOptions {
  const abilities = ALL_ABILITIES.filter((a: Ability) => fd.get(`ab-${a}`) === 'on');
  return normalizeRules({
    specialInHand: fd.get('specialInHand') === 'on',
    festaMaxField: Number(fd.get('festaMax')),
    festaRevolution: fd.get('festaRev'),
    rabbitEightCount: Number(fd.get('r8')),
    rabbitEightStraight: fd.get('r8straight') === 'on',
    rabbitEightWild: fd.get('r8wild') === 'on',
    rabbitEightWildTop: fd.get('r8wildTop') === 'on',
    passDraw: fd.get('passDraw'),
    takeField: fd.get('takeField') === 'on',
    eightCutCard: fd.get('cut8'),
    allowedAbilities: abilities,
    startingLives: Number(fd.get('lives')),
  });
}

export function renderStartScreen(root: HTMLElement, s: AppSettings, onStart: (s: AppSettings) => void): void {
  const r = s.rules;
  const sample = [0, 23, 44, 9, 70].map((id) => `<div class="card">${cardFaceSvg(id)}</div>`).join('');
  root.innerHTML = `
  <div class="start">
    <h1>ラビットフェスタ <small>Web版・ルール バージョン3</small></h1>
    <div class="start-cards">${sample}<div class="card">${specialCardSvg()}</div><div class="card">${cardBackSvg()}</div></div>
    <div class="online-entry">
      <a class="button primary big" href="?online=1" data-testid="online-entry">友達とオンラインで遊ぶ</a>
      <span class="muted">部屋を作って合言葉かURLを送ると、友達が入れます（3〜5人。空いた席はCPU）。</span>
    </div>
    <h2 class="start-sub">ひとりで遊ぶ（CPU対戦）</h2>
    <form id="start-form" class="start-form">
      <fieldset>
        <legend>プレイヤー</legend>
        <label>あなたの名前 <input name="name" maxlength="12" value="${esc(s.playerName)}"></label>
        <div class="radio-row">CPUの人数：
          ${[2, 3, 4].map((n) => `<label><input type="radio" name="cpus" value="${n}" ${s.cpuCount === n ? 'checked' : ''}> ${n}人（合計${n + 1}人）</label>`).join('')}
        </div>
        <div class="radio-row">CPUの速さ：
          ${(['slow', 'normal', 'fast'] as Speed[]).map((sp) => `<label><input type="radio" name="speed" value="${sp}" ${s.speed === sp ? 'checked' : ''}> ${sp === 'slow' ? 'ゆっくり' : sp === 'normal' ? 'ふつう' : 'はやい'}</label>`).join('')}
        </div>
      </fieldset>
      ${rulesFieldset(r)}
      <div class="action-row"><button class="primary big" type="submit" data-testid="start-btn">ゲーム開始</button></div>
      <p class="muted">設定はURLにも入ります（例：<code>?cpus=4&amp;festaMax=4&amp;passDraw=none</code>）。<code>&amp;autostart=1</code> を付けるとこの画面をとばします。</p>
    </form>
  </div>`;
  const form = root.querySelector<HTMLFormElement>('#start-form');
  form?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const rules = readRules(fd);
    const name = String(fd.get('name') ?? '').trim();
    onStart({
      ...s,
      playerName: name === '' ? 'あなた' : name.slice(0, 12),
      cpuCount: Number(fd.get('cpus')) || s.cpuCount,
      speed: (fd.get('speed') as Speed) ?? s.speed,
      rules,
      autostart: false,
    });
  });
}
