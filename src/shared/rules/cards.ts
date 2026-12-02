/**
 * カードの定義。通常カード79枚：数字0〜12、各数字の枚数はその数字と同じ（0と1は1枚ずつ）。
 * ★は数字の昇順に★79から1ずつ下がる。IDを数字の昇順に振るので ★ = 79 - ID。
 */

import type { CardId, Rng } from '../types.js';

export const MAX_NUMBER = 12;

const NUMBERS: number[] = [];
for (let v = 0; v <= MAX_NUMBER; v++) {
  const count = Math.max(1, v);
  for (let k = 0; k < count; k++) {
    NUMBERS.push(v);
  }
}

export const DECK_SIZE = NUMBERS.length; // 79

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
  return DECK_SIZE - id;
}

/** その数字のカードの★のうち最大のもの（例：8 → ★50）。 */
export function maxStarOfNumber(v: number): number {
  const first = NUMBERS.indexOf(v);
  if (first < 0) {
    throw new Error(`maxStarOfNumber(): unknown number ${v}`);
  }
  return cardStar(first);
}

/** 8切りの基準：8の最大★（★50）。 */
export const KIRI_STAR_LIMIT = maxStarOfNumber(8);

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

/** 表示用の並び（数字の昇順、同じ数字は★の高い順）＝ID昇順。 */
export function sortHand(hand: readonly CardId[]): CardId[] {
  return [...hand].sort((a, b) => a - b);
}
