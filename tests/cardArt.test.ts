import { describe, expect, it } from 'vitest';
import { cardBackSvg, cardFaceSvg, specialCardSvg, wildFaceSvg } from '../src/client/ui/cardArt.js';
import { DECK_SIZE, MAX_NUMBER, MIN_NUMBER, cardNumber, countOfNumber } from '../src/shared/rules/cards.js';

/** カードの絵の中の「枚数の●」の数（上端と下端の2か所ぶん）。 */
function pipCount(svg: string): number {
  return (svg.match(/class="pip"/g) ?? []).length;
}

describe('カードの絵：枚数の●', () => {
  it('各数字の枚数（0は1枚、v は v 枚：12は12枚）', () => {
    expect([MIN_NUMBER, MAX_NUMBER]).toEqual([0, 12]);
    for (let v = MIN_NUMBER; v <= MAX_NUMBER; v++) {
      const want = Math.max(1, v);
      expect(countOfNumber(v)).toBe(want);
      expect(Array.from({ length: DECK_SIZE }, (_, id) => id).filter((id) => cardNumber(id) === v)).toHaveLength(want);
    }
  });

  it('一番強い0のカードだけ金の枠と後光（champion-glow）・王冠のうさぎ', () => {
    for (let id = 0; id < DECK_SIZE; id++) {
      const svg = cardFaceSvg(id);
      expect(svg.includes('champion-glow')).toBe(cardNumber(id) === 0);
    }
    // 王冠（LOOKS の crown）は0だけ
    const crown = 'M39 50l3 -10l5 6l3 -9l3 9l5 -6l3 10z';
    expect(cardFaceSvg(0)).toContain(crown);
    expect(Array.from({ length: DECK_SIZE - 1 }, (_, i) => cardFaceSvg(i + 1)).some((s) => s.includes(crown))).toBe(false);
  });

  it('すべての通常カードに、上端と下端の真ん中に、その数字の枚数と同じ数の●がある', () => {
    for (let id = 0; id < DECK_SIZE; id++) {
      const svg = cardFaceSvg(id);
      const groups = svg.match(/<g class="count-pips"[^>]*>.*?<\/g>/g) ?? [];
      expect(groups).toHaveLength(2);
      for (const g of groups) expect(pipCount(g)).toBe(countOfNumber(cardNumber(id)));
      // 下端は180度回転したグループの中
      expect(svg).toMatch(/<g transform="rotate\(180 [^"]*"\>[^]*class="count-pips"/);
    }
  });

  it('●はカードの横の真ん中にそろい、7個以上は2段になる', () => {
    for (let v = MIN_NUMBER; v <= MAX_NUMBER; v++) {
      const id = Array.from({ length: DECK_SIZE }, (_, i) => i).find((i) => cardNumber(i) === v)!;
      const g = cardFaceSvg(id).match(/<g class="count-pips"[^>]*>.*?<\/g>/)![0];
      const xs = [...g.matchAll(/cx="([\d.]+)"/g)].map((m) => Number(m[1]));
      const ys = new Set([...g.matchAll(/cy="([\d.]+)"/g)].map((m) => m[1]));
      expect(ys.size).toBe(countOfNumber(v) > 6 ? 2 : 1);
      // 一番上の段の左右の端がカードの中心（x=50）をはさんで対称
      expect(Math.min(...xs) + Math.max(...xs)).toBeCloseTo(100, 1);
    }
  });

  it('特殊カード・場に出たワイルド・裏面には●を入れない', () => {
    expect(pipCount(specialCardSvg())).toBe(0);
    expect(pipCount(wildFaceSvg(6))).toBe(0);
    expect(pipCount(wildFaceSvg(null))).toBe(0);
    expect(pipCount(cardBackSvg())).toBe(0);
  });
});
