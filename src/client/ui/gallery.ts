/**
 * カード一覧（?gallery=1）。デザイン確認用。
 */

import { allCardIds, cardNumber } from '../../shared/rules/cards.js';
import { cardBackSvg, cardFaceSvg, specialCardSvg, wildFaceSvg } from './cardArt.js';

export function renderGallery(root: HTMLElement): void {
  const firstOfEach: number[] = [];
  for (const id of allCardIds()) {
    if (!firstOfEach.some((x) => cardNumber(x) === cardNumber(id))) firstOfEach.push(id);
  }
  const cards = firstOfEach.map((id) => `<div class="card gallery-card">${cardFaceSvg(id)}</div>`).join('');
  root.innerHTML = `
  <div class="start gallery">
    <h1>ラビットエイト カード一覧 <small>数字0〜12（各数字の最初の1枚）・特殊カード・場に出たワイルド・裏面</small></h1>
    <div class="gallery-grid">${cards}
      <div class="card gallery-card">${specialCardSvg()}</div>
      <div class="card gallery-card">${wildFaceSvg(6)}</div>
      <div class="card gallery-card">${cardBackSvg()}</div>
    </div>
    <p><a href="./" style="color:#ffe082">開始画面へ</a></p>
  </div>`;
}
