import { afterAll, describe, expect, it } from 'vitest';
import { DECK_SIZE, cardNumber, cardStar, contestName, deckLayout, maxStarOfNumber, minStarOfNumber, setDeckLayout } from '../src/shared/rules/cards.js';
import { DEFAULT_RULES, normalizeRules } from '../src/shared/types.js';

const starsOf = (v: number): number[] => Array.from({ length: DECK_SIZE }, (_, id) => id).filter((id) => cardNumber(id) === v).map(cardStar);

describe('カード（既定の small-strong：0が最強・枚数＝数字）', () => {
  it('既定のカード構成は small-strong', () => {
    expect(deckLayout()).toBe('small-strong');
  });

  it('79枚で、数字は0〜12。0は1枚、ほかは数字と同じ枚数（1が1枚 … 12が12枚）', () => {
    expect(DECK_SIZE).toBe(79);
    const counts = new Map<number, number>();
    for (let id = 0; id < DECK_SIZE; id++) counts.set(cardNumber(id), (counts.get(cardNumber(id)) ?? 0) + 1);
    expect([...counts.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(counts.get(0)).toBe(1);
    for (let v = 1; v <= 12; v++) expect(counts.get(v)).toBe(v);
  });

  it('★は数字の小さい順に0から：0が★0、1が★1、2が★2・★3、3が★4〜★6 … 12が★67〜★78', () => {
    const stars = Array.from({ length: DECK_SIZE }, (_, id) => cardStar(id));
    expect(new Set(stars).size).toBe(79);
    expect(starsOf(0)).toEqual([0]);
    expect(starsOf(1)).toEqual([1]);
    expect(starsOf(2)).toEqual([2, 3]);
    expect(starsOf(3)).toEqual([4, 5, 6]);
    expect(starsOf(8)).toEqual([29, 30, 31, 32, 33, 34, 35, 36]);
    expect([minStarOfNumber(12), maxStarOfNumber(12)]).toEqual([67, 78]);
    // 数字と★の向きがそろっている
    for (let v = 0; v < 12; v++) expect(Math.max(...starsOf(v))).toBeLessThan(Math.min(...starsOf(v + 1)));
  });

  it('強さの向きの呼び名：ふだんは「小さいうさぎコンテスト！」、革命中は「大きいうさぎコンテスト！」', () => {
    expect(contestName(false)).toBe('小さいうさぎコンテスト！');
    expect(contestName(true)).toBe('大きいうさぎコンテスト！');
  });
});

describe('カード（オプション rare-strong：旧既定）', () => {
  afterAll(() => setDeckLayout('small-strong'));

  it('79枚で、数字は1〜13。各数字の枚数は 13−数字（12と13は1枚）。★1〜★79で数字が大きいほど高い', () => {
    setDeckLayout('rare-strong');
    expect(DECK_SIZE).toBe(79);
    for (let v = 1; v <= 11; v++) expect(starsOf(v)).toHaveLength(13 - v);
    expect(starsOf(13)).toEqual([79]);
    expect(starsOf(1)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(maxStarOfNumber(5)).toBe(50);
    // ふだん★が大きいほど強いので、呼び名は逆になる
    expect(contestName(false)).toBe('大きいうさぎコンテスト！');
  });
});

describe('ルール設定値', () => {
  it('既定値は文書の太字のとおり', () => {
    expect(DEFAULT_RULES.specialInHand).toBe(false);
    expect(DEFAULT_RULES.festaMaxField).toBe(3);
    expect(DEFAULT_RULES.passDraw).toBe('forced');
    expect(DEFAULT_RULES.eightCutCard).toBe('off');
    expect([...DEFAULT_RULES.allowedAbilities].sort()).toEqual(['kiri', 'overFesta', 'revolution', 'wild']);
    expect(DEFAULT_RULES.startingLives).toBe(2);
  });

  it('不正な値は既定値に戻す', () => {
    const r = normalizeRules({ festaMaxField: 7, passDraw: 'swap', allowedAbilities: ['kiri', 'bogus'] });
    expect(r.festaMaxField).toBe(3);
    expect(r.passDraw).toBe('swap');
    expect(r.allowedAbilities).toEqual(['kiri']);
  });
});
