import { RS_RULES } from './legacyRules.js';
import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/shared/game/engine.js';
import type { GameState } from '../src/shared/game/state.js';
import { toPlayerView } from '../src/shared/game/view.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

function act(state: GameState, p: number, action: Parameters<typeof applyAction>[2]) {
  const r = applyAction(state, p, action, seededRng(9));
  expect(r).toEqual({ ok: true });
}

describe('捨て札の山（除外はなく、場が流れたら場のカードは捨て札の山へ）', () => {
  it('場が流れたら、この場に出したカードを出した順に捨て札の山の上へ置く（最後に出したカードが一番上）', () => {
    const s = playState([[card(3, 0), card(9, 0)], [card(5, 0), card(1, 0)], [card(7, 0), card(2, 0)]]);
    const pile = [...s.discard];
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'play', cards: [card(5, 0)] });
    act(s, 1, { type: 'takeField', take: false });
    act(s, 2, { type: 'play', cards: [card(7, 0)] });
    act(s, 2, { type: 'takeField', take: false });
    // 上回られたカードも流れるまでは捨て札の山に入らない
    expect(s.discard).toEqual(pile);
    expect(s.played).toEqual([card(3, 0), card(5, 0), card(7, 0)]);
    act(s, 0, { type: 'pass' });
    act(s, 1, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.discard).toEqual([...pile, card(3, 0), card(5, 0), card(7, 0)]);
    expect(s.discard.at(-1)).toBe(card(7, 0));
    expect(s.played).toEqual([]);
    // 見えるのは一番上と枚数だけ（除外の枚数はない）
    const v = toPlayerView(s, 0);
    expect(v.discardTop).toBe(card(7, 0));
    expect(v.discardCount).toBe(pile.length + 3);
    expect(v).not.toHaveProperty('removedCount');
  });

  it('フェスタで足したカードも、足した順に捨て札の山へ入る', () => {
    const s = playState([[card(3, 0), card(9, 0)], [card(4, 0), card(1, 0)], [card(11, 0), card(2, 0)]]);
    const pile = [...s.discard];
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'festa', card: card(4, 0) });
    act(s, 2, { type: 'pass' });
    act(s, 0, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.discard).toEqual([...pile, card(3, 0), card(4, 0)]);
  });

  it('8切りで流れたときも、場のカードは捨て札の山へ（特殊カードは入らない）', () => {
    const s = playState([[card(3, 0), card(9, 0)], [card(5, 0), card(1, 0)], [card(8, 0), card(2, 0)]]);
    const pile = [...s.discard];
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'play', cards: [card(5, 0)] });
    act(s, 1, { type: 'takeField', take: false });
    act(s, 2, { type: 'play', cards: [card(8, 0)], kiri: true });
    act(s, 2, { type: 'takeField', take: false });
    expect(s.field).toBeNull();
    expect(s.discard).toEqual([...pile, card(3, 0), card(5, 0), card(8, 0)]);
    expect(s.players[2]!.special).toBe('used');
  });

  it('山札が0枚でも捨て札の山を山札に戻さない（リシャッフルしない）。パスでも捨て札の山からは引かない', () => {
    const s = playState([[card(3, 0), card(9, 0)], [card(1, 0), card(1, 1)], [card(2, 0), card(2, 1)]]);
    s.deck = [];
    const pile = [...s.discard];
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'pass' });
    act(s, 2, { type: 'pass' });
    expect(s.deck).toEqual([]);
    expect(s.discard).toEqual([...pile, card(3, 0)]);
    expect(s.players[1]!.hand).toHaveLength(2);
    expect(s.players[2]!.hand).toHaveLength(2);
  });
});
