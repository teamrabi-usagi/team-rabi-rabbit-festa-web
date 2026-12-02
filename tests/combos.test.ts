import { describe, expect, it } from 'vitest';
import { beats, describeCombo, interpretCombo } from '../src/shared/rules/combos.js';
import { cardStar } from '../src/shared/rules/cards.js';
import { card } from './cardHelpers.js';

describe('組の判定', () => {
  it('1枚出し', () => {
    const [c] = interpretCombo([card(5)], false);
    expect(c).toMatchObject({ kind: 'single', size: 1, low: 5, top: 5, strength: cardStar(card(5)) });
  });

  it('階段は数字が連続した2〜3枚', () => {
    expect(interpretCombo([card(3), card(4)], false)[0]).toMatchObject({ kind: 'stairs', size: 2, low: 3, top: 4 });
    expect(interpretCombo([card(7), card(5), card(6)], false)[0]).toMatchObject({ kind: 'stairs', size: 3, low: 5, top: 7 });
    expect(interpretCombo([card(3), card(5)], false)).toEqual([]);
    expect(interpretCombo([card(3), card(4), card(5), card(6)], false)).toEqual([]);
  });

  it('同じ数字は2枚か3枚', () => {
    expect(interpretCombo([card(8, 0), card(8, 1)], false)[0]).toMatchObject({ kind: 'same', size: 2 });
    expect(interpretCombo([card(8, 0), card(8, 1), card(8, 2)], false)[0]).toMatchObject({ kind: 'same', size: 3 });
    expect(interpretCombo([card(8, 0), card(8, 1), card(8, 2), card(8, 3)], false)).toEqual([]);
    expect(interpretCombo([card(8, 0), card(9, 1), card(9, 2)], false)).toEqual([]);
  });

  it('強さは一番高い★', () => {
    const [c] = interpretCombo([card(5, 4), card(6, 0), card(7, 0)], false);
    expect(c?.strength).toBe(Math.max(cardStar(card(5, 4)), cardStar(card(6, 0)), cardStar(card(7, 0))));
  });
});

describe('ワイルド', () => {
  it('ワイルド1枚出しは★0', () => {
    const [c] = interpretCombo([], true);
    expect(c).toMatchObject({ kind: 'single', strength: 0, low: null, wild: true });
    expect(describeCombo(c!)).toContain('★0');
  });

  it('5+ワイルドは 5のペア／4-5の階段／5-6の階段 のどれにもなれる。強さは5の★', () => {
    const opts = interpretCombo([card(5, 2)], true);
    const kinds = opts.map((c) => `${c.kind}:${c.low}-${c.top}`).sort();
    expect(kinds).toEqual(['same:5-5', 'stairs:4-5', 'stairs:5-6']);
    for (const c of opts) expect(c.strength).toBe(cardStar(card(5, 2)));
  });

  it('5と7の間をワイルドで埋めて5-6-7の階段', () => {
    const opts = interpretCombo([card(5), card(7)], true);
    expect(opts).toHaveLength(1);
    expect(opts[0]).toMatchObject({ kind: 'stairs', low: 5, top: 7, wildAs: 6 });
  });

  it('0や12の外にははみ出さない', () => {
    expect(interpretCombo([card(12)], true).filter((c) => c.kind === 'stairs').map((c) => c.low)).toEqual([11]);
    expect(interpretCombo([card(0)], true).filter((c) => c.kind === 'stairs').map((c) => c.low)).toEqual([0]);
  });

  it('ペア+ワイルドで3枚', () => {
    expect(interpretCombo([card(9, 0), card(9, 1)], true).map((c) => c.kind)).toEqual(['same']);
  });
});

describe('強さ比較', () => {
  const s = (strength: number, kind: 'single' | 'stairs' | 'same' = 'single', size = 1) => ({ kind, size, strength });
  it('同じ型・同じ枚数で★が高いものだけ上回る', () => {
    expect(beats(s(40), s(30), false)).toBe(true);
    expect(beats(s(30), s(40), false)).toBe(false);
    expect(beats(s(40, 'same', 2), s(30), false)).toBe(false);
    expect(beats(s(40, 'stairs', 3), s(30, 'stairs', 2), false)).toBe(false);
  });
  it('革命中は★が低いほど強い', () => {
    expect(beats(s(30), s(40), true)).toBe(true);
    expect(beats(s(40), s(30), true)).toBe(false);
  });
  it('ワイルド1枚出し（★0）はどの1枚にも負け、革命中は最強', () => {
    expect(beats(s(1), s(0), false)).toBe(true);
    expect(beats(s(0), s(1), true)).toBe(true);
    expect(beats(s(1), s(0), true)).toBe(false);
  });
});
