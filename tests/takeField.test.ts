import { RS_RULES } from './legacyRules.js';
import { describe, expect, it } from 'vitest';
import { applyAction, canPass, playOptions } from '../src/shared/game/engine.js';
import { decideCpuAction } from '../src/shared/game/cpu.js';
import type { GameState } from '../src/shared/game/state.js';
import { toPlayerView } from '../src/shared/game/view.js';
import { normalizeRules } from '../src/shared/types.js';
import { card, playState as basePlayState } from './cardHelpers.js';
import { seededRng } from './rng.js';

function act(state: GameState, p: number, action: Parameters<typeof applyAction>[2]) {
  const r = applyAction(state, p, action, seededRng(9));
  expect(r).toEqual({ ok: true });
}

/** このファイルのテストは、捨て札拾いをオンにして遊ぶ（rules で上書きできる）。 */
const playState: typeof basePlayState = (hands, opts = {}) => basePlayState(hands, { ...opts, rules: { takeField: true, ...opts.rules } });

describe('捨て札拾い：場のカードを手札に加える（takeField、既定 false）', () => {
  it('既定ではなし。設定でオンにできる', () => {
    expect(RS_RULES.takeField).toBe(false);
    expect(normalizeRules({}).takeField).toBe(false);
    expect(normalizeRules({ takeField: true }).takeField).toBe(true);
  });

  it('既定（なし）では、場を上回って出しても選ばずに次の人へ。直前の組は場の下に残る', () => {
    const s = basePlayState([[card(3, 0), card(9, 0)], [card(5, 0), card(1, 0)], [card(7, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'play', cards: [card(5, 0)] });
    expect(s.pendingTake).toBeNull();
    expect(toPlayerView(s, 1).pendingTake).toBeNull();
    expect(s.turn).toBe(2);
    expect(applyAction(s, 1, { type: 'takeField', take: true }).ok).toBe(false);
    expect(s.players[1]!.hand).toEqual([card(1, 0)]);
    expect(s.played).toEqual([card(3, 0), card(5, 0)]);
  });

  it('場を上回って出したら、直前の組を手札に加えるか選ぶ。加えたカードは手札に入り、場から消える', () => {
    const s = playState([[card(3, 0), card(3, 1), card(9, 0)], [card(5, 0), card(5, 1), card(1, 0)], [card(7, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 0), card(3, 1)] });
    // 何もない場への切り出しでは選ばない
    expect(s.pendingTake).toBeNull();
    expect(s.turn).toBe(1);
    act(s, 1, { type: 'play', cards: [card(5, 0), card(5, 1)] });
    // 選ぶまで手番は進まず、ほかの行動はできない
    expect(s.turn).toBe(1);
    const beaten = [card(3, 0), card(3, 1)].sort();
    expect([...s.pendingTake!].sort()).toEqual(beaten);
    expect([...toPlayerView(s, 2).pendingTake!].sort()).toEqual(beaten);
    expect(canPass(s, 1)).toBe(false);
    expect(playOptions(s, 1, [card(1, 0)], false)).toEqual([]);
    expect(applyAction(s, 1, { type: 'pass' }).ok).toBe(false);
    expect(applyAction(s, 2, { type: 'takeField', take: true }).ok).toBe(false);
    act(s, 1, { type: 'takeField', take: true });
    expect(s.pendingTake).toBeNull();
    expect([...s.players[1]!.hand].sort()).toEqual([card(1, 0), card(3, 0), card(3, 1)].sort());
    expect([...s.played].sort()).toEqual([card(5, 0), card(5, 1)].sort());
    expect(s.field!.cards.map((c) => c.id).sort()).toEqual([card(5, 0), card(5, 1)].sort());
    expect(s.turn).toBe(2);
    expect(s.log.at(-1)).toMatchObject({ kind: 'take', player: 1 });
    expect(s.log.at(-1)!.text).toContain('手札に加えた');
    // 流れたら、加えたカードは捨て札の山に入らない
    const pile = [...s.discard];
    act(s, 2, { type: 'pass' });
    act(s, 0, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.discard.slice(0, pile.length)).toEqual(pile);
    expect(s.discard.slice(pile.length).sort()).toEqual([card(5, 0), card(5, 1)].sort());
  });

  it('加えないを選ぶと、直前の組は場の下に残り、流れたら捨て札の山へ', () => {
    const s = playState([[card(3, 0), card(9, 0)], [card(5, 0), card(1, 0)], [card(7, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'play', cards: [card(5, 0)] });
    act(s, 1, { type: 'takeField', take: false });
    expect(s.players[1]!.hand).toEqual([card(1, 0)]);
    expect(s.log.at(-1)!.text).toContain('加えなかった');
    expect(s.turn).toBe(2);
    expect(s.played).toEqual([card(3, 0), card(5, 0)]);
  });

  it('加えられるのは直前の組だけ（フェスタで足したカードを含む。その前の組は含まない）', () => {
    const s = playState([[card(2, 0), card(9, 0)], [card(3, 0), card(12, 0)], [card(4, 0), card(1, 0)], [card(8, 0), card(9, 1), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(2, 0)] });
    act(s, 1, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'takeField', take: false });
    act(s, 2, { type: 'festa', card: card(4, 0) });
    // フェスタでは選ばない
    expect(s.pendingTake).toBeNull();
    act(s, 3, { type: 'play', cards: [card(8, 0), card(9, 1)] });
    expect(s.pendingTake).toEqual([card(3, 0), card(4, 0)]);
  });

  it('フェスタ・オーバーフェスタ・場が空のときの8切りでは選べない。takeField=false でも選ばない', () => {
    const s = playState([[card(3, 0), card(9, 0)], [card(4, 0), card(1, 0)], [card(7, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'festa', card: card(4, 0) });
    expect(s.pendingTake).toBeNull();
    expect(applyAction(s, 1, { type: 'takeField', take: true }).ok).toBe(false);

    const k = playState([[card(8, 0), card(9, 0)], [card(4, 0), card(1, 0)], [card(7, 0), card(2, 0)]]);
    act(k, 0, { type: 'play', cards: [card(8, 0)], kiri: true });
    expect(k.pendingTake).toBeNull();
    expect(k.field).toBeNull();
    expect(applyAction(k, 0, { type: 'takeField', take: true }).ok).toBe(false);

    const o = playState([[card(1, 0), card(9, 0)], [card(2, 0), card(3, 0), card(12, 0)], [card(7, 0), card(2, 1)]]);
    act(o, 0, { type: 'play', cards: [card(1, 0)] });
    act(o, 1, { type: 'special', ability: 'overFesta' });
    expect(o.pendingTake).toBeNull();

    const n = playState([[card(3, 0), card(9, 0)], [card(5, 0), card(1, 0)], [card(7, 0), card(2, 0)]], { rules: { takeField: false } });
    act(n, 0, { type: 'play', cards: [card(3, 0)] });
    act(n, 1, { type: 'play', cards: [card(5, 0)] });
    expect(n.pendingTake).toBeNull();
    expect(n.turn).toBe(2);
  });

  it('出して上がるときは選ばない（そのまま上がり）', () => {
    const s = playState([[card(3, 0), card(9, 0)], [card(5, 0)], [card(7, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'play', cards: [card(5, 0)] });
    expect(s.pendingTake).toBeNull();
    expect(s.players[1]!.out).toBe(true);
  });

  it('CPUは、加えると手札の評価が上がる（組がつながる）ときだけ加える', () => {
    // P1 は 4・6 を持っていて、場の 5 を加えると 4-5-6 の階段になる
    const s = playState([[card(5, 0), card(9, 0)], [card(4, 0), card(6, 0), card(10, 0)], [card(12, 0), card(2, 0)]]);
    s.players[1]!.special = 'used';
    act(s, 0, { type: 'play', cards: [card(5, 0)] });
    act(s, 1, { type: 'play', cards: [card(10, 0)] });
    expect(decideCpuAction(s, 1, seededRng(1))).toEqual({ type: 'takeField', take: true });
    // 場の 1 は手札の 7・9 とつながらない → 加えない
    const t = playState([[card(1, 0), card(11, 0)], [card(7, 0), card(9, 0), card(10, 0)], [card(12, 0), card(2, 0)]]);
    t.players[1]!.special = 'used';
    act(t, 0, { type: 'play', cards: [card(1, 0)] });
    act(t, 1, { type: 'play', cards: [card(10, 0)] });
    expect(decideCpuAction(t, 1, seededRng(1))).toEqual({ type: 'takeField', take: false });
  });
});
