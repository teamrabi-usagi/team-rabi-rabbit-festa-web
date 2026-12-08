/**
 * カードの定義。通常カード79枚。
 * 既定のカード構成 'small-strong'（2026-12-08 オーナー決定）：数字0〜12、各数字の枚数は数字と同じ（0だけ1枚。1が1枚、2が2枚 … 12が12枚）。
 * ★は数字の昇順に★0から1ずつ上がる（0が★0、1が★1、2が★2・★3 … 12が★67〜★78）＝ ★ = ID。
 * 強さ：ふだん（小さいうさぎコンテスト）は★が小さいほど強い（0・★0が最強）。革命中（大きいうさぎコンテスト）は★が大きいほど強い。
 * IDは数字の昇順（同じ数字は★の小さい順）に振る。
 */

import type { CardId, DeckLayout, EightCutRule, Rng } from '../types.js';

/*
 * カード構成（deckLayout）。既定は 'small-strong'（上の説明のとおり）。オプション：
 * - 'count-equals-number'：カードは small-strong と同じ（数字0〜12・枚数＝数字・★0〜★78）で、ふだん★が大きいほど強い。
 * - 'rare-strong'（旧既定）：数字1〜13、各数字の枚数は 13−数字（12と13は1枚ずつ）。★1〜★79（★ = ID + 1）。ふだん★が大きいほど強い。
 * createGame が options.deckLayout で切り替える（モジュール全体で1つ。MIN_NUMBER などは切り替えに合わせて変わる）。
 */
let layout: DeckLayout = 'small-strong';
export let MIN_NUMBER = 0;
export let MAX_NUMBER = 12;
let NUMBERS: number[] = buildNumbers();
export let DECK_SIZE = NUMBERS.length; // 79

function buildNumbers(): number[] {
  const out: number[] = [];
  for (let v = MIN_NUMBER; v <= MAX_NUMBER; v++) {
    const count = countOfNumber(v);
    for (let k = 0; k < count; k++) {
      out.push(v);
    }
  }
  return out;
}

/** カード構成を切り替える。 */
export function setDeckLayout(next: DeckLayout): void {
  if (next === layout) {
    return;
  }
  layout = next;
  MIN_NUMBER = next === 'rare-strong' ? 1 : 0;
  MAX_NUMBER = next === 'rare-strong' ? 13 : 12;
  NUMBERS = buildNumbers();
  DECK_SIZE = NUMBERS.length;
}

export function deckLayout(): DeckLayout {
  return layout;
}

/** ふだん（革命していないとき）★が小さいほど強いカード構成か（'small-strong'）。 */
export function smallStrong(): boolean {
  return layout === 'small-strong';
}

/** 今の強さの向きで★が大きいほど強いか（revolution＝革命中）。small-strong ではふだん false、革命中 true。 */
export function bigStarStrong(revolution: boolean): boolean {
  return smallStrong() === revolution;
}

/** 強さの向きの呼び名：★が小さいほど強い向きは「小さいうさぎコンテスト！」、大きいほど強い向きは「大きいうさぎコンテスト！」。 */
export function contestName(revolution: boolean): string {
  return bigStarStrong(revolution) ? '大きいうさぎコンテスト！' : '小さいうさぎコンテスト！';
}

/** 組の強さとして使う★：ふだん一番強いカードの★（small-strong は★の最小、ほかは★の最大）。革命中もこの値で比べる。 */
export function comboStrength(stars: readonly number[]): number {
  return smallStrong() ? Math.min(...stars) : Math.max(...stars);
}

/** ★ a が ★ b より、ふだんの向きで強いか（small-strong は小さいほう、ほかは大きいほう）。 */
export function starStrongerNormally(a: number, b: number): boolean {
  return smallStrong() ? a < b : a > b;
}

export function cardNumber(id: CardId): number {
  const v = NUMBERS[id];
  if (v === undefined) {
    throw new Error(`cardNumber(): unknown card id ${id}`);
  }
  return v;
}

export function cardStar(id: CardId): number {
  if (id < 0 || id >= DECK_SIZE) {
    throw new Error(`cardStar(): unknown card id ${id}`);
  }
  return layout === 'rare-strong' ? id + 1 : id;
}

/** その数字のカードの枚数（small-strong・count-equals-number では 0 → 1枚、v → v枚。rare-strong では 1 → 12枚、11 → 2枚、12・13 → 1枚）。 */
export function countOfNumber(v: number): number {
  if (!Number.isInteger(v) || v < MIN_NUMBER || v > MAX_NUMBER) {
    throw new Error(`countOfNumber(): unknown number ${v}`);
  }
  return layout === 'rare-strong' ? Math.max(1, MAX_NUMBER - v) : Math.max(1, v);
}

/** その数字のカードの★のうち最大のもの（例：small-strong の 3 → ★6）。 */
export function maxStarOfNumber(v: number): number {
  const last = NUMBERS.lastIndexOf(v);
  if (last < 0) {
    throw new Error(`maxStarOfNumber(): unknown number ${v}`);
  }
  return cardStar(last);
}

/** その数字のカードの★のうち最小のもの（例：small-strong の 3 → ★4）。 */
export function minStarOfNumber(v: number): number {
  const first = NUMBERS.indexOf(v);
  if (first < 0) {
    throw new Error(`minStarOfNumber(): unknown number ${v}`);
  }
  return cardStar(first);
}

/** 8切りつきの8のカード（8の中でふだん一番弱い／一番強いカード。small-strong では 'weakest' が★36、'strongest' が★29。'off' なら null）。 */
export function eightCutCardId(rule: EightCutRule): CardId | null {
  if (rule === 'off') {
    return null;
  }
  return (rule === 'weakest') !== smallStrong() ? NUMBERS.indexOf(8) : NUMBERS.lastIndexOf(8);
}

export function allCardIds(): CardId[] {
  return Array.from({ length: DECK_SIZE }, (_, i) => i);
}

export function shuffleInPlace<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = tmp;
  }
  return arr;
}

/** 表示用の並び（数字の昇順、同じ数字は★の小さい順）＝ID昇順。 */
export function sortHand(hand: readonly CardId[]): CardId[] {
  return [...hand].sort((a, b) => a - b);
}
