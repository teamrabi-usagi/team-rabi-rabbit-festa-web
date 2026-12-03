import { describe, expect, it } from 'vitest';
import { DECK_SIZE, KIRI_STAR_LIMIT, cardNumber, cardStar, maxStarOfNumber } from '../src/shared/rules/cards.js';
import { DEFAULT_RULES, normalizeRules } from '../src/shared/types.js';

describe('カード', () => {
  it('79枚で、数字は1〜13。各数字の枚数は 13−数字（12と13は1枚）', () => {
    expect(DECK_SIZE).toBe(79);
    const counts = new Map<number, number>();
    for (let id = 0; id < DECK_SIZE; id++) counts.set(cardNumber(id), (counts.get(cardNumber(id)) ?? 0) + 1);
    expect([...counts.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(counts.get(13)).toBe(1);
    expect(counts.get(12)).toBe(1);
    for (let v = 1; v <= 11; v++) expect(counts.get(v)).toBe(13 - v);
  });

  it('★はすべて違い、数字が大きいほど高い：13が★79、12が★78、11が★77と★76、1は★12〜★1', () => {
    const stars = Array.from({ length: DECK_SIZE }, (_, id) => cardStar(id));
    expect(new Set(stars).size).toBe(79);
    const of = (v: number) => stars.filter((_, id) => cardNumber(id) === v).sort((a, b) => b - a);
    expect(of(13)).toEqual([79]);
    expect(of(12)).toEqual([78]);
    expect(of(11)).toEqual([77, 76]);
    expect(Math.max(...of(1))).toBe(12);
    expect(Math.min(...of(1))).toBe(1);
    for (let v = 1; v < 13; v++) expect(Math.max(...of(v))).toBeLessThan(Math.min(...of(v + 1)));
  });

  it('5の8枚は★50〜★43（旧番号の8）で、8切りの旧条件の基準は★50', () => {
    expect(of5()).toEqual([50, 49, 48, 47, 46, 45, 44, 43]);
    expect(maxStarOfNumber(5)).toBe(50);
    expect(KIRI_STAR_LIMIT).toBe(50);
  });
});

function of5(): number[] {
  return Array.from({ length: DECK_SIZE }, (_, id) => id).filter((id) => cardNumber(id) === 5).map(cardStar).sort((a, b) => b - a);
}

describe('ルール設定値', () => {
  it('既定値は文書の太字のとおり', () => {
    expect(DEFAULT_RULES.specialInHand).toBe(false);
    expect(DEFAULT_RULES.festaMaxField).toBe(3);
    expect(DEFAULT_RULES.passDraw).toBe('optional');
    expect(DEFAULT_RULES.kiriRule).toBe('single');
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
