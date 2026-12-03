/**
 * カード一覧（?gallery=1）。デザイン確認用。
 */

import { allCardIds, cardNumber } from '../../shared/rules/cards.js';
import { cardBackSvg, cardFaceSvg, specialCardSvg, wildFaceSvg } from './cardArt.js';

export function renderGallery(root: HTMLElement): void {
  const firstOfEach: number[] = [];
  for (const id of allCardIds()) {
    const i = firstOfEach.findIndex((x) => cardNumber(x) === cardNumber(id));
    // ID は同じ数字の中で★の低い順なので、後のカードで置きかえて一番強い1枚を残す
    if (i < 0) firstOfEach.push(id);
    else firstOfEach[i] = id;
  }
  const cards = firstOfEach.map((id) => `<div class="card gallery-card">${cardFaceSvg(id)}</div>`).join('');
  root.innerHTML = `
  <div class="start gallery">
    <h1>ラビットエイト カード一覧 <small>数字1〜13（各数字の一番強い1枚。数字が大きいほど強い）・特殊カード・場に出たワイルド・裏面</small></h1>
    <div class="gallery-grid">${cards}
      <div class="card gallery-card">${specialCardSvg()}</div>
      <div class="card gallery-card">${wildFaceSvg(6)}</div>
      <div class="card gallery-card">${cardBackSvg()}</div>
    </div>
    <p><a href="./" style="color:#ffe082">開始画面へ</a></p>
  </div>`;
}
