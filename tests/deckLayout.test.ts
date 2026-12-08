import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { applyAction, createGame, rabbitEightMatch } from '../src/shared/game/engine.js';
import { DECK_SIZE, MAX_NUMBER, MIN_NUMBER, cardNumber, cardStar, countOfNumber, deckLayout, setDeckLayout } from '../src/shared/rules/cards.js';
import { beats, interpretCombo } from '../src/shared/rules/combos.js';
import type { CardId, RuleOptions } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';
import { runCpuGame, totalCards, yieldToEventLoop } from './simHelpers.js';

const B: Partial<RuleOptions> = { deckLayout: 'count-equals-number' };
const many = (v: number, n: number): CardId[] => Array.from({ length: n }, (_, k) => card(v, k));

describe('カード構成 count-equals-number（数字0〜12・枚数は数字と同じ）', () => {
  beforeEach(() => setDeckLayout('count-equals-number'));
  afterAll(() => setDeckLayout('small-strong'));

  it('79枚で、0と1が1枚、v が v 枚。★は0〜78で数字の昇順（2は★2・★3、12は★67〜★78）', () => {
    expect(DECK_SIZE).toBe(79);
    expect([MIN_NUMBER, MAX_NUMBER]).toEqual([0, 12]);
    const counts = new Map<number, number>();
    for (let id = 0; id < DECK_SIZE; id++) counts.set(cardNumber(id), (counts.get(cardNumber(id)) ?? 0) + 1);
    expect(counts.get(0)).toBe(1);
    expect(counts.get(1)).toBe(1);
    for (let v = 2; v <= 12; v++) expect(counts.get(v)).toBe(v);
    expect(countOfNumber(0)).toBe(1);
    const stars = (v: number) => Array.from({ length: DECK_SIZE }, (_, id) => id).filter((id) => cardNumber(id) === v).map(cardStar);
    expect(stars(0)).toEqual([0]);
    expect(stars(1)).toEqual([1]);
    expect(stars(2)).toEqual([2, 3]);
    expect(Math.min(...stars(12))).toBe(67);
    expect(Math.max(...stars(12))).toBe(78);
  });

  it('createGame が deckLayout で切り替え、省略すると既定の small-strong に戻す', () => {
    setDeckLayout('rare-strong');
    createGame([{ name: 'a', isCpu: true }, { name: 'b', isCpu: true }, { name: 'c', isCpu: true }], { ...DEFAULT_RULES, ...B }, seededRng(1));
    expect(deckLayout()).toBe('count-equals-number');
    createGame([{ name: 'a', isCpu: true }, { name: 'b', isCpu: true }, { name: 'c', isCpu: true }], { ...DEFAULT_RULES, deckLayout: 'rare-strong' }, seededRng(1));
    expect(deckLayout()).toBe('rare-strong');
    expect([MIN_NUMBER, MAX_NUMBER, DECK_SIZE]).toEqual([1, 13, 79]);
    createGame([{ name: 'a', isCpu: true }, { name: 'b', isCpu: true }, { name: 'c', isCpu: true }], DEFAULT_RULES, seededRng(1));
    expect(deckLayout()).toBe('small-strong');
    expect([MIN_NUMBER, MAX_NUMBER, DECK_SIZE]).toEqual([0, 12, 79]);
  });

  it('組：0-1-2 の階段が出せる。12 が一番強く、革命中は 0 が一番強い。ワイルドは一番上の数字（12）の代わりにはなれない', () => {
    const stairs = interpretCombo([card(0), card(1), card(2)], false);
    expect(stairs).toEqual([expect.objectContaining({ kind: 'stairs', low: 0, top: 2 })]);
    const twelve = interpretCombo([card(12)], false)[0]!;
    const zero = interpretCombo([card(0)], false)[0]!;
    expect(beats(twelve, zero, false)).toBe(true);
    expect(beats(zero, twelve, true)).toBe(true);
    expect(interpretCombo([card(10), card(11)], true).filter((c) => c.kind === 'stairs').map((c) => c.top)).toEqual([11]);
  });

  it('ラビット8：9が8枚でそろう。7（7枚しかない）は手元の特殊カードを1枚分に数えればそろう', () => {
    const s = playState([[...many(9, 8), card(3)], [...many(7, 7), card(4)], [card(5), card(6)]], { rules: B });
    expect(rabbitEightMatch(s, 0)).toEqual({ kind: 'same', low: 9, top: 9, wild: false, wildAs: null });
    expect(rabbitEightMatch(s, 1)).toEqual({ kind: 'same', low: 7, top: 7, wild: true, wildAs: 7 });
  });

  it('8切り：特殊カードを、8を含む組と一緒に使える', () => {
    const s = playState([[card(8), card(3), card(4)], [card(5), card(6)], [card(5, 1), card(6, 1)]], { rules: B });
    const r = applyAction(s, 0, { type: 'play', cards: [card(8)], kiri: true }, seededRng(2));
    expect(r.ok).toBe(true);
    expect(s.turn).toBe(0);
    expect(s.field).toBeNull();
  });

  it('CPUだけのゲームが最後まで終わる（4人・10ゲーム）', async () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { state } = runCpuGame(4, seed, { ...DEFAULT_RULES, ...B });
      expect(state.phase).toBe('gameOver');
      expect(totalCards(state)).toBe(79);
      await yieldToEventLoop();
    }
  });
});
