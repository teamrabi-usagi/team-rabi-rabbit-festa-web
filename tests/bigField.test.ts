import { describe, expect, it } from 'vitest';
import { applyAction, playOptions } from '../src/shared/game/engine.js';
import { cardStar } from '../src/shared/rules/cards.js';
import type { GameState } from '../src/shared/game/state.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

function act(state: GameState, p: number, action: Parameters<typeof applyAction>[2]) {
  const r = applyAction(state, p, action, seededRng(9));
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
}

const ids = (vs: number[], k = 0) => vs.map((v) => card(v, k));
const desc = (cs: { low: number | null; top: number | null; wildAs: number | null }[]) => cs.map((c) => `${c.low}-${c.top}:${c.wildAs}`);

/** 6〜12 の7枚の階段（各数字の2枚目）。強さは 6 の★。 */
function stairs7() {
  const cards = ids([6, 7, 8, 9, 10, 11, 12], 1);
  return { kind: 'stairs' as const, size: 7, strength: cardStar(card(6, 1)), low: 6, top: 12, owner: 0, cards: cards.map((id) => ({ id, as: null })) };
}

describe('オーバーフェスタで4枚以上になった場に、同じ型・同じ枚数の組を一度に出す', () => {
  it('同じ数字6枚の場（12×6）には、★がより高い同じ数字6枚を出して上回れる。5枚・7枚では出せない', () => {
    const elevens = [0, 1, 2, 3, 4, 5, 6].map((k) => card(11, k));
    const s = playState([
      [card(12, 3), card(12, 4), card(12, 5), card(0)],
      [card(12, 0), card(12, 1), card(12, 2), card(2, 0)],
      [...elevens, card(1)],
    ]);
    act(s, 0, { type: 'play', cards: [card(12, 3), card(12, 4), card(12, 5)] });
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(12, 0), card(12, 1), card(12, 2)] });
    expect(s.field).toMatchObject({ kind: 'same', size: 6 });
    expect(s.turn).toBe(2);
    expect(playOptions(s, 2, elevens.slice(0, 5), false)).toHaveLength(0);
    expect(playOptions(s, 2, elevens, false)).toHaveLength(0);
    expect(playOptions(s, 2, elevens.slice(0, 6), false)).toHaveLength(1);
    act(s, 2, { type: 'play', cards: elevens.slice(0, 6) });
    expect(s.field).toMatchObject({ kind: 'same', size: 6, low: 11, strength: cardStar(card(11, 0)), owner: 2 });
    expect(s.field!.cards).toHaveLength(6);
    expect(s.players[2]!.hand).toEqual([card(11, 6), card(1)]);
    expect(s.log.at(-1)!.text).toContain('11の6枚');
  });

  it('★が場より低い（革命中は高い）同じ数字6枚は出せない', () => {
    const field = { kind: 'same' as const, size: 6, strength: cardStar(card(11, 0)), low: 11, top: 11, owner: 0, cards: [0, 1, 2, 3, 4, 5].map((k) => ({ id: card(11, k), as: null })) };
    const twelves = [0, 1, 2, 3, 4, 5].map((k) => card(12, k));
    const s = playState([[card(0)], [...twelves, card(3)], [card(5, 0)]], { turn: 1, field });
    expect(playOptions(s, 1, twelves, false)).toHaveLength(0);
    expect(applyAction(s, 1, { type: 'play', cards: twelves }).ok).toBe(false);
    const r = playState([[card(0)], [...twelves, card(3)], [card(5, 0)]], { turn: 1, field, revolution: true });
    expect(playOptions(r, 1, twelves, false)).toHaveLength(1);
  });

  it('階段7枚の場（6〜12）には、同じ7枚の連番で★の最大が高いものを出せる', () => {
    const s = playState([[card(0)], [...ids([3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), card(6, 2)], [card(5, 3)]], { turn: 1, field: stairs7() });
    expect(playOptions(s, 1, ids([3, 4, 5, 6, 7, 8, 9]), false)).toHaveLength(1);
    expect(playOptions(s, 1, ids([5, 6, 7, 8, 9, 10, 11]), false)).toHaveLength(1);
    // 6〜12 を★のより高い6で：上回る。★のより低い6で：上回らない
    expect(playOptions(s, 1, ids([6, 7, 8, 9, 10, 11, 12]), false)).toHaveLength(1);
    expect(playOptions(s, 1, [card(6, 2), ...ids([7, 8, 9, 10, 11, 12])], false)).toHaveLength(0);
    // 枚数違い・連番でない組は出せない
    expect(playOptions(s, 1, ids([3, 4, 5, 6, 7, 8]), false)).toHaveLength(0);
    expect(playOptions(s, 1, ids([3, 4, 5, 6, 7, 8, 9, 10]), false)).toHaveLength(0);
    expect(playOptions(s, 1, ids([3, 4, 5, 6, 7, 8, 10]), false)).toHaveLength(0);
    act(s, 1, { type: 'play', cards: ids([3, 4, 5, 6, 7, 8, 9]) });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 7, low: 3, top: 9, strength: cardStar(card(3)), owner: 1 });
    expect(s.log.at(-1)!.text).toContain('3-4-5-6-7-8-9の階段');
  });

  it('4枚以上の組にもワイルドを1枚使える（一番上の数字の代わりにはならない）', () => {
    const s = playState([[card(0)], ids([3, 4, 6, 7, 8, 9]).concat(ids([3, 4, 5, 6, 7, 8], 1)), [card(5, 3)]], { turn: 1, field: stairs7() });
    expect(desc(playOptions(s, 1, ids([3, 4, 6, 7, 8, 9]), true))).toEqual(['3-9:5']);
    // 3〜8 + ワイルドで 9 の代わり（一番上）にはできない。2 の代わりなら 2〜8
    expect(desc(playOptions(s, 1, ids([3, 4, 5, 6, 7, 8], 1), true))).toEqual(['2-8:2']);
    act(s, 1, { type: 'play', cards: ids([3, 4, 6, 7, 8, 9]), wild: true });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 7, low: 3, top: 9 });
    expect(s.players[1]!.special).toBe('used');
  });

  it('何もない場への切り出しは3枚まで（4枚の階段・同じ数字は出せない）。3枚の場にも4枚は出せない', () => {
    const hand = [...ids([3, 4, 5, 6]), card(8, 0), card(8, 1), card(8, 2), card(8, 3)];
    const s = playState([hand, [card(0)], [card(1)]]);
    expect(s.field).toBeNull();
    expect(playOptions(s, 0, ids([3, 4, 5, 6]), false)).toHaveLength(0);
    expect(playOptions(s, 0, [card(8, 0), card(8, 1), card(8, 2), card(8, 3)], false)).toHaveLength(0);
    expect(playOptions(s, 0, [card(8, 0), card(8, 1), card(8, 2)], true)).toHaveLength(0);
    expect(applyAction(s, 0, { type: 'play', cards: ids([3, 4, 5, 6]) }).ok).toBe(false);
    expect(playOptions(s, 0, ids([3, 4, 5]), false)).toHaveLength(1);

    const t = playState([[card(0)], hand, [card(1)]], { turn: 1, field: { kind: 'stairs', size: 3, strength: cardStar(card(10, 0)), low: 10, top: 12, owner: 0 } });
    expect(playOptions(t, 1, ids([3, 4, 5, 6]), false)).toHaveLength(0);
    expect(playOptions(t, 1, ids([3, 4, 5]), false)).toHaveLength(1);
  });
});
