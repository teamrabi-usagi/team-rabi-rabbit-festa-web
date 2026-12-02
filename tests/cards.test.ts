import { describe, expect, it } from 'vitest';
import { DECK_SIZE, KIRI_STAR_LIMIT, cardNumber, cardStar, maxStarOfNumber } from '../src/shared/rules/cards.js';
import { DEFAULT_RULES, normalizeRules } from '../src/shared/types.js';

describe('カード', () => {
  it('79枚で、各数字の枚数はその数字と同じ（0と1は1枚）', () => {
    expect(DECK_SIZE).toBe(79);
    const counts = new Map<number, number>();
    for (let id = 0; id < DECK_SIZE; id++) counts.set(cardNumber(id), (counts.get(cardNumber(id)) ?? 0) + 1);
    expect(counts.get(0)).toBe(1);
    expect(counts.get(1)).toBe(1);
    for (let v = 2; v <= 12; v++) expect(counts.get(v)).toBe(v);
  });

  it('★はすべて違い、0が★79、1が★78、2が★77と★76、12は★12〜★1', () => {
    const stars = Array.from({ length: DECK_SIZE }, (_, id) => cardStar(id));
    expect(new Set(stars).size).toBe(79);
    expect(cardStar(0)).toBe(79);
    expect(cardStar(1)).toBe(78);
    expect([cardStar(2), cardStar(3)]).toEqual([77, 76]);
    const twelves = stars.filter((_, id) => cardNumber(id) === 12);
    expect(Math.max(...twelves)).toBe(12);
    expect(Math.min(...twelves)).toBe(1);
  });

  it('8の8枚は★50〜★43で、8切りの基準は★50', () => {
    const eights = Array.from({ length: DECK_SIZE }, (_, id) => id).filter((id) => cardNumber(id) === 8).map(cardStar);
    expect(eights).toEqual([50, 49, 48, 47, 46, 45, 44, 43]);
    expect(maxStarOfNumber(8)).toBe(50);
    expect(KIRI_STAR_LIMIT).toBe(50);
  });
});

describe('ルール設定値', () => {
  it('既定値は文書の太字のとおり', () => {
    expect(DEFAULT_RULES.specialInHand).toBe(false);
    expect(DEFAULT_RULES.festaMaxField).toBe(3);
    expect(DEFAULT_RULES.passDraw).toBe('optional');
    expect(DEFAULT_RULES.kiriRule).toBe('single-under-8');
    expect([...DEFAULT_RULES.allowedAbilities].sort()).toEqual(['doubleFesta', 'kiri', 'revolution', 'wild']);
    expect(DEFAULT_RULES.startingLives).toBe(2);
  });

  it('不正な値は既定値に戻す', () => {
    const r = normalizeRules({ festaMaxField: 7, passDraw: 'swap', allowedAbilities: ['kiri', 'bogus'] });
    expect(r.festaMaxField).toBe(3);
    expect(r.passDraw).toBe('swap');
    expect(r.allowedAbilities).toEqual(['kiri']);
  });
});
