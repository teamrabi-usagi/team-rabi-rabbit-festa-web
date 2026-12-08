import { RS_RULES } from './legacyRules.js';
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

/** 1〜7 の7枚の階段（各数字の★が2番目に高いカード）。強さは 7 の★。 */
function stairs7() {
  const cards = ids([1, 2, 3, 4, 5, 6, 7], 1);
  return { kind: 'stairs' as const, size: 7, strength: cardStar(card(7, 1)), low: 1, top: 7, owner: 0, cards: cards.map((id) => ({ id, as: null })) };
}

describe('オーバーフェスタで4枚以上になった場に、同じ型・同じ枚数の組を一度に出す', () => {
  it('同じ数字6枚の場（1×6）には、★がより高い同じ数字6枚を出して上回れる。5枚・7枚では出せない', () => {
    const twos = [0, 1, 2, 3, 4, 5, 6].map((k) => card(2, k));
    const s = playState([
      [card(1, 3), card(1, 4), card(1, 5), card(13)],
      [card(1, 0), card(1, 1), card(1, 2), card(11, 0)],
      [...twos, card(12)],
    ]);
    act(s, 0, { type: 'play', cards: [card(1, 3), card(1, 4), card(1, 5)] });
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(1, 0), card(1, 1), card(1, 2)] });
    expect(s.field).toMatchObject({ kind: 'same', size: 6 });
    expect(s.turn).toBe(2);
    expect(playOptions(s, 2, twos.slice(0, 5), false)).toHaveLength(0);
    expect(playOptions(s, 2, twos, false)).toHaveLength(0);
    expect(playOptions(s, 2, twos.slice(0, 6), false)).toHaveLength(1);
    act(s, 2, { type: 'play', cards: twos.slice(0, 6) });
    expect(s.field).toMatchObject({ kind: 'same', size: 6, low: 2, strength: cardStar(card(2, 0)), owner: 2 });
    expect(s.field!.cards).toHaveLength(6);
    expect(s.players[2]!.hand).toEqual([card(2, 6), card(12)]);
    expect(s.log.at(-1)!.text).toContain('2の6枚');
  });

  it('★が場より低い（革命中は高い）同じ数字6枚は出せない', () => {
    const field = { kind: 'same' as const, size: 6, strength: cardStar(card(2, 0)), low: 2, top: 2, owner: 0, cards: [0, 1, 2, 3, 4, 5].map((k) => ({ id: card(2, k), as: null })) };
    const ones = [0, 1, 2, 3, 4, 5].map((k) => card(1, k));
    const s = playState([[card(13)], [...ones, card(10)], [card(8, 0)]], { turn: 1, field });
    expect(playOptions(s, 1, ones, false)).toHaveLength(0);
    expect(applyAction(s, 1, { type: 'play', cards: ones }).ok).toBe(false);
    const r = playState([[card(13)], [...ones, card(10)], [card(8, 0)]], { turn: 1, field, revolution: true });
    expect(playOptions(r, 1, ones, false)).toHaveLength(1);
  });

  it('階段7枚の場（1〜7）には、同じ7枚の連番で★の最大が高いものを出せる', () => {
    const s = playState([[card(13)], [...ids([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), card(7, 2)], [card(8, 3)]], { turn: 1, field: stairs7() });
    expect(playOptions(s, 1, ids([4, 5, 6, 7, 8, 9, 10]), false)).toHaveLength(1);
    expect(playOptions(s, 1, ids([2, 3, 4, 5, 6, 7, 8]), false)).toHaveLength(1);
    // 1〜7 を★のより高い7で：上回る。★のより低い7で：上回らない
    expect(playOptions(s, 1, ids([1, 2, 3, 4, 5, 6, 7]), false)).toHaveLength(1);
    expect(playOptions(s, 1, [card(7, 2), ...ids([1, 2, 3, 4, 5, 6])], false)).toHaveLength(0);
    // 枚数違い・連番でない組は出せない
    expect(playOptions(s, 1, ids([5, 6, 7, 8, 9, 10]), false)).toHaveLength(0);
    expect(playOptions(s, 1, ids([3, 4, 5, 6, 7, 8, 9, 10]), false)).toHaveLength(0);
    expect(playOptions(s, 1, ids([3, 5, 6, 7, 8, 9, 10]), false)).toHaveLength(0);
    act(s, 1, { type: 'play', cards: ids([4, 5, 6, 7, 8, 9, 10]) });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 7, low: 4, top: 10, strength: cardStar(card(10)), owner: 1 });
    expect(s.log.at(-1)!.text).toContain('4-5-6-7-8-9-10の階段');
  });

  it('4枚以上の組にもワイルドを1枚使える（一番上の数字＝一番強いカードの代わりにはならない）', () => {
    const s = playState([[card(13)], ids([4, 5, 6, 7, 9, 10]).concat(ids([5, 6, 7, 8, 9, 10], 1)), [card(8, 3)]], { turn: 1, field: stairs7() });
    expect(desc(playOptions(s, 1, ids([4, 5, 6, 7, 9, 10]), true))).toEqual(['4-10:8']);
    // 5〜10 + ワイルドで 11 の代わり（一番上）にはできない。4 の代わりなら 4〜10
    expect(desc(playOptions(s, 1, ids([5, 6, 7, 8, 9, 10], 1), true))).toEqual(['4-10:4']);
    act(s, 1, { type: 'play', cards: ids([4, 5, 6, 7, 9, 10]), wild: true });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 7, low: 4, top: 10 });
    expect(s.players[1]!.special).toBe('used');
  });

  it('何もない場への切り出しは3枚まで（4枚の階段・同じ数字は出せない）。3枚の場にも4枚は出せない', () => {
    const hand = [...ids([7, 8, 9, 10]), card(5, 0), card(5, 1), card(5, 2), card(5, 3)];
    const s = playState([hand, [card(13)], [card(12)]]);
    expect(s.field).toBeNull();
    expect(playOptions(s, 0, ids([7, 8, 9, 10]), false)).toHaveLength(0);
    expect(playOptions(s, 0, [card(5, 0), card(5, 1), card(5, 2), card(5, 3)], false)).toHaveLength(0);
    expect(playOptions(s, 0, [card(5, 0), card(5, 1), card(5, 2)], true)).toHaveLength(0);
    expect(applyAction(s, 0, { type: 'play', cards: ids([7, 8, 9, 10]) }).ok).toBe(false);
    expect(playOptions(s, 0, ids([8, 9, 10]), false)).toHaveLength(1);

    const t = playState([[card(13)], hand, [card(12)]], { turn: 1, field: { kind: 'stairs', size: 3, strength: cardStar(card(3, 0)), low: 1, top: 3, owner: 0 } });
    expect(playOptions(t, 1, ids([7, 8, 9, 10]), false)).toHaveLength(0);
    expect(playOptions(t, 1, ids([8, 9, 10]), false)).toHaveLength(1);
  });
});
