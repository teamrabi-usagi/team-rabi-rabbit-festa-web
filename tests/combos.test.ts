import { RS_RULES } from './legacyRules.js';
import { describe, expect, it } from 'vitest';
import { MAX_LEAD_SIZE, wildSingle, beats, describeCombo, interpretCombo } from '../src/shared/rules/combos.js';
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

  it('強さは一番高い★（数字が大きいほど★が高い）', () => {
    const [c] = interpretCombo([card(5, 4), card(6, 0), card(7, 0)], false);
    expect(c?.strength).toBe(Math.max(cardStar(card(5, 4)), cardStar(card(6, 0)), cardStar(card(7, 0))));
    expect(c?.strength).toBe(cardStar(card(7, 0)));
  });
});

describe('ワイルド', () => {
  it('ワイルド1枚だけは出せない（ワイルド自体が一番上の数字になるため）', () => {
    expect(interpretCombo([], true)).toEqual([]);
    expect(describeCombo(wildSingle())).toContain('一番弱い');
  });

  it('5+ワイルドは 5のペア／4-5の階段 になれるが、5-6の階段（ワイルドが一番上＝一番強いカード）にはなれない。強さは5の★', () => {
    const opts = interpretCombo([card(5, 2)], true);
    const kinds = opts.map((c) => `${c.kind}:${c.low}-${c.top}`).sort();
    expect(kinds).toEqual(['same:5-5', 'stairs:4-5']);
    for (const c of opts) expect(c.strength).toBe(cardStar(card(5, 2)));
  });

  it('ワイルドが階段の一番上の数字になる組は出せない（5-6+ワイルド → 4-5-6 のみ、7の代わりにはならない）', () => {
    const opts = interpretCombo([card(5), card(6)], true);
    expect(opts).toHaveLength(1);
    expect(opts[0]).toMatchObject({ kind: 'stairs', low: 4, top: 6, wildAs: 4 });
    expect(opts.some((c) => c.wildAs === c.top)).toBe(false);
    // 12-13+ワイルドは 11-12-13 だけ。1-2+ワイルドは 3 の代わりにできず、0 はないので出せない
    expect(interpretCombo([card(12), card(13)], true).map((c) => c.low)).toEqual([11]);
    expect(interpretCombo([card(1), card(2)], true)).toEqual([]);
  });

  it('5と7の間をワイルドで埋めて5-6-7の階段', () => {
    const opts = interpretCombo([card(5), card(7)], true);
    expect(opts).toHaveLength(1);
    expect(opts[0]).toMatchObject({ kind: 'stairs', low: 5, top: 7, wildAs: 6 });
  });

  it('1や13の外にははみ出さない（1+ワイルドはワイルドが一番上になるので階段にならない）', () => {
    expect(interpretCombo([card(13)], true).filter((c) => c.kind === 'stairs').map((c) => c.low)).toEqual([12]);
    expect(interpretCombo([card(1)], true).filter((c) => c.kind === 'stairs')).toEqual([]);
  });

  it('ペア+ワイルドで3枚', () => {
    expect(interpretCombo([card(9, 0), card(9, 1)], true).map((c) => c.kind)).toEqual(['same']);
  });
});

describe('4枚以上の組（オーバーフェスタで4枚以上になった場に合わせるときだけ）', () => {
  it('ふだん（何もない場への切り出し）は3枚まで', () => {
    expect(MAX_LEAD_SIZE).toBe(3);
    expect(interpretCombo([card(3), card(4), card(5), card(6)], false)).toEqual([]);
    expect(interpretCombo([card(8, 0), card(8, 1), card(8, 2), card(8, 3)], false)).toEqual([]);
  });

  it('maxSize を場の枚数にすると、その枚数までの階段・同じ数字が成り立つ', () => {
    expect(interpretCombo([card(3), card(4), card(5), card(6)], false, 4)[0]).toMatchObject({ kind: 'stairs', size: 4, low: 3, top: 6 });
    const seven = [6, 7, 8, 9, 10, 11, 12].map((v) => card(v));
    expect(interpretCombo(seven, false, 7)[0]).toMatchObject({ kind: 'stairs', size: 7, low: 6, top: 12, strength: cardStar(card(12)) });
    expect(interpretCombo(seven, false, 6)).toEqual([]);
    const six2 = [0, 1, 2, 3, 4, 5].map((k) => card(2, k));
    expect(interpretCombo(six2, false, 6)[0]).toMatchObject({ kind: 'same', size: 6, low: 2, strength: cardStar(card(2, 0)) });
    // 連番でない・数字が混ざる組は何枚でも成り立たない
    expect(interpretCombo([card(3), card(4), card(6), card(7)], false, 4)).toEqual([]);
    expect(interpretCombo([card(8, 0), card(8, 1), card(8, 2), card(9, 0)], false, 4)).toEqual([]);
  });

  it('4枚以上の組にもワイルドを1枚使える（一番上の数字の代わりにはならない）', () => {
    const opts = interpretCombo([card(3), card(5), card(6)], true, 4);
    expect(opts.map((c) => `${c.low}-${c.top}:${c.wildAs}`)).toEqual(['3-6:4']);
    // 3-4-5-6 + ワイルドで 7 の代わりはできない（2 の代わりならよい）
    expect(interpretCombo([card(3), card(4), card(5), card(6)], true, 5).map((c) => `${c.low}-${c.top}:${c.wildAs}`)).toEqual(['2-6:2']);
    expect(interpretCombo([card(9, 0), card(9, 1), card(9, 2)], true, 4)[0]).toMatchObject({ kind: 'same', size: 4, wildAs: 9 });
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
