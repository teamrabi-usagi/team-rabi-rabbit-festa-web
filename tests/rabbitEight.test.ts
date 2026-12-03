import { describe, expect, it } from 'vitest';
import { applyAction, createGame, rabbitEightMatch } from '../src/shared/game/engine.js';
import { cpuRabbitEightDeclarer, decideCpuAction } from '../src/shared/game/cpu.js';
import type { GameState } from '../src/shared/game/state.js';
import { toPlayerView } from '../src/shared/game/view.js';
import { DEFAULT_RULES, normalizeRules } from '../src/shared/types.js';
import type { CardId } from '../src/shared/types.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

function act(state: GameState, p: number, action: Parameters<typeof applyAction>[2]) {
  const r = applyAction(state, p, action, seededRng(9));
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
}

/** 数字 v を n 枚（★の高い順）。 */
const many = (v: number, n: number): CardId[] => Array.from({ length: n }, (_, k) => card(v, k));
/** low から n 枚の連番（各数字の★が一番高いカード）。skip の数字は抜く。 */
const run = (low: number, n: number, skip: number | null = null): CardId[] =>
  Array.from({ length: n }, (_, i) => low + i)
    .filter((v) => v !== skip)
    .map((v) => card(v, 0));

describe('ラビット8', () => {
  it('既定の設定値：8枚・連番なし・ワイルドを数える・ワイルドは連番の一番上にもなれる', () => {
    expect(DEFAULT_RULES.rabbitEightCount).toBe(8);
    expect(DEFAULT_RULES.rabbitEightStraight).toBe(false);
    expect(DEFAULT_RULES.rabbitEightWild).toBe(true);
    expect(DEFAULT_RULES.rabbitEightWildTop).toBe(true);
    expect(normalizeRules({ rabbitEightCount: 6, rabbitEightStraight: true, rabbitEightWild: false }).rabbitEightCount).toBe(6);
    expect(normalizeRules({ rabbitEightCount: 99 }).rabbitEightCount).toBe(8);
  });

  it('同じ数字が8枚そろったら、相手の手番中でも宣言して上がれる。手札は公開して捨て札の山の上へ', () => {
    const hand = [...many(1, 8), card(9, 0)];
    const s = playState([[card(6, 0), card(13)], hand, [card(3, 0), card(2, 0)]]);
    expect(s.turn).toBe(0);
    expect(rabbitEightMatch(s, 1)).toEqual({ kind: 'same', low: 1, top: 1, wild: false, wildAs: null });
    act(s, 1, { type: 'rabbitEight' });
    expect(s.players[1]!.out).toBe(true);
    expect(s.players[1]!.hand).toEqual([]);
    expect(s.players[1]!.special).toBe('held');
    expect(s.finishOrder).toEqual([1]);
    expect(s.discard.slice(-hand.length)).toEqual([...hand].sort((a, b) => a - b));
    // 手番は変わらない
    expect(s.turn).toBe(0);
    expect(s.log.at(-2)).toMatchObject({ kind: 'rabbit8', player: 1 });
    expect(s.log.at(-2)!.text).toContain('ラビット8！（1が8枚）');
    expect(s.lastRabbitEight).toMatchObject({ player: 1, kind: 'same', low: 1, wild: false });
    expect([...s.lastRabbitEight!.cards].sort()).toEqual([...hand].sort());
    expect(toPlayerView(s, 0).lastRabbitEight).toEqual(s.lastRabbitEight);
    // 上がった人の手番は飛ばす
    act(s, 0, { type: 'play', cards: [card(6, 0)] });
    expect(s.turn).toBe(2);
  });

  it('革命中・場の型に関係なく、自分の手番でも宣言できる（次の人へ）', () => {
    const s = playState([[card(6, 0), card(13)], [...many(2, 8), card(9, 0)], [card(3, 0), card(2, 8)]], { revolution: true });
    act(s, 0, { type: 'play', cards: [card(6, 0)] });
    expect(s.turn).toBe(1);
    act(s, 1, { type: 'rabbitEight' });
    expect(s.players[1]!.out).toBe(true);
    expect(s.turn).toBe(2);
  });

  it('7枚ではできない。ワイルド（手元の未使用の特殊カード）を1枚分に数えれば7枚でもできる', () => {
    const seven = [...many(1, 7), card(9, 0)];
    const used = playState([[card(6, 0), card(13)], seven, [card(3, 0), card(2, 0)]]);
    used.players[1]!.special = 'used';
    expect(rabbitEightMatch(used, 1)).toBeNull();
    expect(applyAction(used, 1, { type: 'rabbitEight' }).ok).toBe(false);
    expect(used.players[1]!.out).toBe(false);

    const held = playState([[card(6, 0), card(13)], seven, [card(3, 0), card(2, 0)]]);
    expect(rabbitEightMatch(held, 1)).toEqual({ kind: 'same', low: 1, top: 1, wild: true, wildAs: 1 });
    act(held, 1, { type: 'rabbitEight' });
    expect(held.players[1]!.out).toBe(true);
    // ワイルドとして数えた特殊カードは使ったことになる
    expect(held.players[1]!.special).toBe('used');
    expect(held.players[1]!.usedAbility).toBe('wild');
    expect(held.log.at(-2)!.text).toContain('1が8枚・ワイルドを1の代わりに');

    // ワイルドを数えない設定・ワイルドを選べない設定ではできない
    const off = playState([[card(6, 0), card(13)], seven, [card(3, 0), card(2, 0)]], { rules: { rabbitEightWild: false } });
    expect(rabbitEightMatch(off, 1)).toBeNull();
    const noWild = playState([[card(6, 0), card(13)], seven, [card(3, 0), card(2, 0)]], { rules: { allowedAbilities: ['kiri', 'revolution'] } });
    expect(rabbitEightMatch(noWild, 1)).toBeNull();
  });

  it('必要な枚数は設定値（rabbitEightCount）で変えられる', () => {
    const six = [...many(1, 6), card(9, 0)];
    const s = playState([[card(6, 0), card(13)], six, [card(3, 0), card(2, 0)]], { rules: { rabbitEightCount: 6, rabbitEightWild: false } });
    expect(rabbitEightMatch(s, 1)).toMatchObject({ kind: 'same', low: 1 });
    const t = playState([[card(6, 0), card(13)], six, [card(3, 0), card(2, 0)]], { rules: { rabbitEightWild: false } });
    expect(rabbitEightMatch(t, 1)).toBeNull();
    const ten = playState([[card(6, 0), card(13)], [...many(1, 9), card(9, 0)], [card(3, 0), card(2, 0)]], { rules: { rabbitEightCount: 10 } });
    // 9枚＋ワイルドで10枚
    expect(rabbitEightMatch(ten, 1)).toMatchObject({ kind: 'same', wild: true });
  });

  it('既定では連番8枚では上がれない（rabbitEightStraight=false）', () => {
    const s = playState([[card(6, 0), card(13)], [...run(2, 8), card(1, 0)], [card(3, 1), card(2, 1)]]);
    s.players[1]!.special = 'used';
    expect(rabbitEightMatch(s, 1)).toBeNull();
    expect(applyAction(s, 1, { type: 'rabbitEight' }).ok).toBe(false);
    const w = playState([[card(6, 0), card(13)], [...run(2, 8, 5), card(1, 0)], [card(3, 1), card(2, 1)]]);
    expect(rabbitEightMatch(w, 1)).toBeNull();
  });

  it('rabbitEightStraight=true なら、8枚の連番（2-3-4-5-6-7-8-9）で上がれる。同じ数字が混ざっていてもよい', () => {
    const rules = { rabbitEightStraight: true };
    const s = playState([[card(6, 1), card(13)], [...run(2, 8), card(5, 1), card(1, 0)], [card(3, 1), card(2, 1)]], { rules });
    s.players[1]!.special = 'used';
    expect(rabbitEightMatch(s, 1)).toEqual({ kind: 'straight', low: 2, top: 9, wild: false, wildAs: null });
    act(s, 1, { type: 'rabbitEight' });
    expect(s.players[1]!.out).toBe(true);
    expect(s.log.at(-2)!.text).toContain('2〜9の連番');
    // 7枚の連番ではできない。13 の次は 1 に戻らない
    const seven = playState([[card(6, 1), card(13)], [...run(2, 7), card(11, 0)], [card(3, 1), card(2, 1)]], { rules });
    seven.players[1]!.special = 'used';
    expect(rabbitEightMatch(seven, 1)).toBeNull();
    const wrap = playState([[card(6, 1), card(10, 1)], [...run(9, 5), ...run(1, 3)], [card(3, 1), card(2, 1)]], { rules });
    wrap.players[1]!.special = 'used';
    expect(rabbitEightMatch(wrap, 1)).toBeNull();
  });

  it('rabbitEightStraight=true なら、7枚の連番＋ワイルドで抜けている1枚を埋めて上がれる', () => {
    const rules = { rabbitEightStraight: true };
    const s = playState([[card(6, 1), card(13)], [...run(2, 8, 5), card(1, 0)], [card(3, 1), card(2, 1)]], { rules });
    expect(rabbitEightMatch(s, 1)).toEqual({ kind: 'straight', low: 2, top: 9, wild: true, wildAs: 5 });
    act(s, 1, { type: 'rabbitEight' });
    expect(s.players[1]!.special).toBe('used');
    // ワイルドがもう使用済みなら、7枚の連番ではできない
    const used = playState([[card(6, 1), card(13)], [...run(2, 8, 5), card(1, 0)], [card(3, 1), card(2, 1)]], { rules });
    used.players[1]!.special = 'used';
    expect(rabbitEightMatch(used, 1)).toBeNull();
  });

  it('連番の一番上をワイルドで埋めるのは、既定ではよい。rabbitEightWildTop=false なら一番上にはできない', () => {
    // 1〜7 ＋ワイルドで 8 の代わり（1 の下はないので、ほかの埋め方はない）
    const hand = [...run(1, 7), card(10, 0)];
    const s = playState([[card(6, 1), card(13)], hand, [card(3, 1), card(2, 1)]], { rules: { rabbitEightStraight: true } });
    expect(rabbitEightMatch(s, 1)).toEqual({ kind: 'straight', low: 1, top: 8, wild: true, wildAs: 8 });
    const t = playState([[card(6, 1), card(13)], hand, [card(3, 1), card(2, 1)]], { rules: { rabbitEightStraight: true, rabbitEightWildTop: false } });
    expect(rabbitEightMatch(t, 1)).toBeNull();
  });

  it('手札構築フェーズ中でも宣言できる。上がった人は構築を飛ばし、大富豪フェーズでも手番が来ない', () => {
    const s = createGame([{ name: 'A', isCpu: true }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], DEFAULT_RULES, seededRng(3));
    expect(s.phase).toBe('build');
    const first = s.turn;
    const other = (first + 1) % 3;
    // other の手札を 3 が8枚に置きかえる（山札と入れかえて枚数を保つ）
    const want = many(3, 8);
    const me = s.players[other]!;
    for (const id of want) {
      for (const arr of [s.deck, s.discard, ...s.players.map((p) => p.hand)]) {
        const i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1);
      }
    }
    s.deck.push(...me.hand);
    me.hand = [...want];
    act(s, other, { type: 'rabbitEight' });
    expect(me.out).toBe(true);
    expect(me.built).toBe(true);
    expect(s.turn).toBe(first);
    act(s, first, { type: 'build', discard: [], fromDiscard: 0 });
    // other を飛ばして次の人へ
    const third = (first + 2) % 3;
    expect(s.turn).toBe(third);
    act(s, third, { type: 'build', discard: [], fromDiscard: 0 });
    expect(s.phase).toBe('play');
    expect(s.turn).not.toBe(other);
  });

  it('宣言で残りが1人になったらラウンド終了。ラウンド終了後は宣言できない', () => {
    const s = playState([[...many(1, 8)], [...many(2, 8)], [card(3, 0), card(13)]]);
    act(s, 0, { type: 'rabbitEight' });
    act(s, 1, { type: 'rabbitEight' });
    expect(s.phase).toBe('roundEnd');
    expect(s.lastRound).toMatchObject({ loser: 2, finishOrder: [0, 1] });
    expect(applyAction(s, 2, { type: 'rabbitEight' }).ok).toBe(false);
  });

  it('CPUはそろったらすぐ宣言する。同時に宣言できるときは、今の手番の人から時計回りで先の人から', () => {
    const s = playState([[card(6, 0), card(13)], [...many(1, 8), card(9, 0)], [...many(2, 8), card(10, 0)]]);
    expect(decideCpuAction(s, 1, seededRng(1))).toEqual({ type: 'rabbitEight' });
    expect(cpuRabbitEightDeclarer(s)).toBe(1);
    s.turn = 2;
    expect(cpuRabbitEightDeclarer(s)).toBe(2);
    // 人間のプレイヤーはボタンで自分から宣言するので、CPUの宣言には含めない
    (s.players[2] as { isCpu: boolean }).isCpu = false;
    expect(cpuRabbitEightDeclarer(s)).toBe(1);
  });
});
