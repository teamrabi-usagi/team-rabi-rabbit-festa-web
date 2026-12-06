/**
 * カードの定義。通常カード79枚：数字1〜13。数字が大きいほど強く（★が高く）、枚数は少ない。
 * 各数字の枚数は 13−数字（12と13は1枚ずつ）：1が12枚、2が11枚 … 11が2枚。
 * ★は数字の昇順に★1から1ずつ上がる（1は★1〜12、13は★79）。IDを数字の昇順（同じ数字は★の低い順）に振るので ★ = ID + 1。
 * （2026-12-04 オーナー決定：旧番号の数字 n を 13−n に付け替えた。★の値は各カードでそのまま。）
 */

import type { CardId, DeckLayout, EightCutRule, Rng } from '../types.js';

/*
 * カード構成（deckLayout）。既定は 'rare-strong'（上の説明のとおり）。
 * 'count-equals-number'（シミュレーション用の案）：数字0〜12、枚数は数字と同じ（0だけ1枚、1が1枚、2が2枚 … 12が12枚、計79枚）。
 * ★は数字の昇順に★0から（0が★0、1が★1、2が★2・★3 … 12が★67〜★78）＝ ★ = ID。強さはどちらも★が大きいほど強い。
 * createGame が options.deckLayout で切り替える（モジュール全体で1つ。MIN_NUMBER などは切り替えに合わせて変わる）。
 */
let layout: DeckLayout = 'rare-strong';
export let MIN_NUMBER = 1;
export let MAX_NUMBER = 13;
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

/** その数字のカードの枚数（例：1 → 12枚、11 → 2枚、12・13 → 1枚。count-equals-number では 0 → 1枚、v → v枚）。 */
export function countOfNumber(v: number): number {
  if (!Number.isInteger(v) || v < MIN_NUMBER || v > MAX_NUMBER) {
    throw new Error(`countOfNumber(): unknown number ${v}`);
  }
  return layout === 'rare-strong' ? Math.max(1, MAX_NUMBER - v) : Math.max(1, v);
}

/** その数字のカードの★のうち最大のもの（例：5 → ★50）。 */
export function maxStarOfNumber(v: number): number {
  const last = NUMBERS.lastIndexOf(v);
  if (last < 0) {
    throw new Error(`maxStarOfNumber(): unknown number ${v}`);
  }
  return cardStar(last);
}

/** 8切りつきの8のカード（'weakest' は8の★64、'strongest' は8の★68。'off' なら null）。 */
export function eightCutCardId(rule: EightCutRule): CardId | null {
  if (rule === 'off') {
    return null;
  }
  return rule === 'weakest' ? NUMBERS.indexOf(8) : NUMBERS.lastIndexOf(8);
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

/** 表示用の並び（数字の昇順、同じ数字は★の低い順＝弱い順）＝ID昇順。 */
export function sortHand(hand: readonly CardId[]): CardId[] {
  return [...hand].sort((a, b) => a - b);
}
