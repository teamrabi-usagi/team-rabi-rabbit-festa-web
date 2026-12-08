/**
 * カード一覧（?gallery=1）。デザイン確認用。
 */

import { MAX_NUMBER, MIN_NUMBER, allCardIds, cardNumber, cardStar, eightCutCardId, smallStrong, starStrongerNormally } from '../../shared/rules/cards.js';
import type { RuleOptions } from '../../shared/types.js';
import { cardBackSvg, cardFaceSvg, directionCardSvg, setEightCutCard, specialCardSvg, summaryCardSvg, wildFaceSvg } from './cardArt.js';

export function renderGallery(root: HTMLElement, rules: RuleOptions): void {
  const cutId = eightCutCardId(rules.eightCutCard);
  setEightCutCard(cutId);
  const firstOfEach: number[] = [];
  for (const id of allCardIds()) {
    const i = firstOfEach.findIndex((x) => cardNumber(x) === cardNumber(id));
    // 同じ数字の中で、ふだん一番強い1枚（small-strong は★の一番小さいカード）を残す
    if (i < 0) firstOfEach.push(id);
    else if (starStrongerNormally(cardStar(id), cardStar(firstOfEach[i] as number))) firstOfEach[i] = id;
  }
  const cards = firstOfEach.map((id) => `<div class="card gallery-card">${cardFaceSvg(id)}</div>`).join('');
  // 8切りつきの8（設定 eightCutCard。一番強い8でなければ別に並べる）
  const cut = cutId !== null && !firstOfEach.includes(cutId) ? `<div class="card gallery-card" data-testid="eight-cut-card">${cardFaceSvg(cutId)}</div>` : '';
  root.innerHTML = `
  <div class="start gallery">
    <h1>ラビットフェスタ カード一覧 <small>数字${MIN_NUMBER}〜${MAX_NUMBER}（各数字の一番強い1枚。枚数は${smallStrong() ? '数字と同じ（0だけ1枚）。数字が小さいほど強く、0が最強' : '数字ごとに違う。数字が大きいほど強い'}）${cut === '' ? '' : '・8切りつきの8'}・特殊カード・場に出たワイルド・裏面・強さの向きカード（表＝ふだん：小さいうさぎコンテスト！・裏＝革命中：大きいうさぎコンテスト！）・サマリーカード（表・裏）</small></h1>
    <div class="gallery-grid">${cards}${cut}
      <div class="card gallery-card">${specialCardSvg()}</div>
      <div class="card gallery-card">${wildFaceSvg(6)}</div>
      <div class="card gallery-card">${cardBackSvg()}</div>
      <div class="card gallery-card" data-testid="direction-front">${directionCardSvg('front')}</div>
      <div class="card gallery-card" data-testid="direction-back">${directionCardSvg('back')}</div>
      <div class="card gallery-card" data-testid="summary-front">${summaryCardSvg('front')}</div>
      <div class="card gallery-card" data-testid="summary-back">${summaryCardSvg('back', { takeField: rules.takeField })}</div>
    </div>
    <p><a href="./" style="color:#ffe082">開始画面へ</a></p>
  </div>`;
}
