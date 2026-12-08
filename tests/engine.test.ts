import { RS_RULES } from './legacyRules.js';
import { describe, expect, it } from 'vitest';
import {
  abilityAvailability,
  applyAction,
  canFesta,
  festaTargets,
  canPass,
  createGame,
  overFestaOptions,
  playOptions,
  startNextRound,
} from '../src/shared/game/engine.js';
import { cardNumber, cardStar } from '../src/shared/rules/cards.js';
import type { GameState } from '../src/shared/game/state.js';
import type { CardId } from '../src/shared/types.js';

import { toPlayerView } from '../src/shared/game/view.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

function singleField(id: CardId, owner: number) {
  const v = cardNumber(id);
  return { kind: 'single' as const, size: 1, strength: cardStar(id), low: v, top: v, owner, cards: [{ id, as: null }] };
}

/** ワイルド1枚出し（★0）の場。ふだんは出せないが、specialInHand=true で詰まないようにするときだけできる。 */
const WILD_SINGLE_FIELD = { kind: 'single' as const, size: 1, strength: 0, low: null, top: null, owner: 0, cards: [{ id: null, as: null }] };

function act(state: GameState, p: number, action: Parameters<typeof applyAction>[2]) {
  const r = applyAction(state, p, action, seededRng(9));
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
}

describe('準備', () => {
  it('手札8枚・捨て札の山は空・残りが山札。特殊カードは手元に1枚。親から手札構築', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }, { name: 'D', isCpu: true }], RS_RULES, seededRng(3));
    expect(s.phase).toBe('build');
    for (const p of s.players) {
      expect(p.hand).toHaveLength(8);
      expect(p.special).toBe('held');
      expect(p.lives).toBe(2);
    }
    expect(s.discard).toEqual([]);
    expect(s.deck).toHaveLength(79 - 32);
    expect(s.turn).toBe(s.parent);
    const all = [...s.deck, ...s.discard, ...s.players.flatMap((p) => p.hand)];
    expect(new Set(all).size).toBe(79);
  });
});

describe('手札構築', () => {
  it('捨て札の山は空から始まる。捨てた枚数だけ山札の上から引き、捨てたカードを捨て札の山に置く', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], RS_RULES, seededRng(5));
    expect(s.discard).toEqual([]);
    // 79枚から8枚ずつ配った残りが山札
    expect(s.deck).toHaveLength(79 - 24);
    const p = s.players[s.turn]!;
    const before = [...p.hand];
    const top3 = s.deck.slice(-3).reverse();
    const discard = [before[0]!, before[1]!, before[2]!];
    act(s, p.index, { type: 'build', discard });
    expect(p.hand).toHaveLength(8);
    expect(p.hand).toEqual(expect.arrayContaining(top3));
    expect(s.deck).toHaveLength(79 - 24 - 3);
    expect(s.discard).toEqual(discard);
    expect(s.log.at(-1)!.text).toContain('3枚捨てて、山札から3枚引いた');
    expect(s.turn).toBe((p.index + 1) % 3);
  });

  it('手札構築でも捨て札の山からは引けない。捨てられるのは山札の枚数まで', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], RS_RULES, seededRng(5));
    const p = s.players[s.turn]!;
    s.discard = s.deck.splice(0, s.deck.length - 2);
    const r = applyAction(s, p.index, { type: 'build', discard: p.hand.slice(0, 3) });
    expect(r.ok).toBe(false);
    expect(p.hand).toHaveLength(8);
    act(s, p.index, { type: 'build', discard: p.hand.slice(0, 2) });
    expect(s.deck).toEqual([]);
  });

  it('全員が終えたら大富豪フェーズ（最初に出す人はランダム）', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], RS_RULES, seededRng(5));
    for (let i = 0; i < 3; i++) act(s, s.turn, { type: 'build', discard: [] });
    expect(s.phase).toBe('play');
    expect(s.leader).not.toBeNull();
    expect(s.turn).toBe(s.leader);
  });
});

describe('出す・パス・場の流れ', () => {
  it('場を上回る組だけ出せる', () => {
    const s = playState([[card(10), card(4, 0)], [card(8)], [card(3)]], { field: singleField(card(7), 2) });
    expect(playOptions(s, 0, [card(10)], false)).toHaveLength(1);
    expect(playOptions(s, 0, [card(4, 0)], false)).toHaveLength(0);
    expect(applyAction(s, 0, { type: 'play', cards: [card(4, 0)] }).ok).toBe(false);
  });

  it('場が空ならパスできない（出す番）', () => {
    const s = playState([[card(10), card(9)], [card(8)], [card(3)]]);
    expect(canPass(s, 0)).toBe(false);
    expect(applyAction(s, 0, { type: 'pass' }).ok).toBe(false);
  });

  it('全員がパスしたら場を流し、最後に出した人から次を出す。出したカードは捨て札の山の一番上へ', () => {
    const s = playState([[card(10), card(9, 0)], [card(8, 0), card(4, 0)], [card(3, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(10)] });
    act(s, 1, { type: 'pass', draw: 'deck' });
    act(s, 2, { type: 'pass', draw: 'deck' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(0);
    expect(s.discard.at(-1)).toBe(card(10));
    expect(s.played).toEqual([]);
  });

  it('パスした人も、場が流れる前に手番が来たら出してよい', () => {
    const s = playState([[card(7, 0), card(11, 0)], [card(10), card(4, 0)], [card(3, 0), card(9, 0)], [card(1, 0), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(7, 0)] });
    act(s, 1, { type: 'pass', draw: 'deck' });
    act(s, 2, { type: 'play', cards: [card(9, 0)] });
    act(s, 2, { type: 'takeField', take: false });
    act(s, 3, { type: 'pass', draw: 'deck' });
    act(s, 0, { type: 'pass', draw: 'deck' });
    // P1 はさっきパスしたが、まだ流れていないので出せる
    expect(s.turn).toBe(1);
    expect(playOptions(s, 1, [card(10)], false)).toHaveLength(1);
    act(s, 1, { type: 'pass', draw: 'deck' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(2);
  });

  it('最後に出した人が上がっていたら、その次の人から', () => {
    const s = playState([[card(10)], [card(8, 0), card(4, 0)], [card(3, 0), card(2, 0)], [card(1, 0), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(10)] });
    expect(s.players[0]!.out).toBe(true);
    act(s, 1, { type: 'pass', draw: 'deck' });
    act(s, 2, { type: 'pass', draw: 'deck' });
    expect(s.field).not.toBeNull();
    act(s, 3, { type: 'pass', draw: 'deck' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
  });

  it('既定（passDraw=forced）：パスしたら山札から自動で1枚引く（捨て札の山からは引けない）', () => {
    const s = playState([[card(10), card(9, 0)], [card(8, 0)], [card(3, 0)]]);
    act(s, 0, { type: 'play', cards: [card(10)] });
    // 引かないパス・捨て札の山から引くパスはできない
    expect(applyAction(s, 1, { type: 'pass', draw: 'none' }).ok).toBe(false);
    expect(applyAction(s, 1, { type: 'pass', draw: 'discard' as never }).ok).toBe(false);
    expect(s.turn).toBe(1);
    const discardN = s.discard.length;
    const deckN = s.deck.length;
    const deckTop = s.deck[deckN - 1]!;
    // draw を省略すると山札から引く
    act(s, 1, { type: 'pass' });
    expect(s.deck.length).toBe(deckN - 1);
    expect(s.players[1]!.hand).toEqual([card(8, 0), deckTop]);
    expect(s.discard.length).toBe(discardN);
    act(s, 2, { type: 'pass', draw: 'deck' });
    expect(s.deck.length).toBe(deckN - 2);
    expect(s.log.at(-2)!.text).toContain('パスして山札から1枚引いた');
  });

  it('既定（passDraw=forced）：山札が0枚なら、捨て札の山にカードがあってもパスで引かない', () => {
    const s = playState([[card(10), card(9, 0)], [card(8, 0)], [card(3, 0)]]);
    s.deck = [];
    expect(s.discard.length).toBeGreaterThan(0);
    const pile = [...s.discard];
    act(s, 0, { type: 'play', cards: [card(10)] });
    expect(applyAction(s, 1, { type: 'pass', draw: 'deck' }).ok).toBe(false);
    expect(applyAction(s, 1, { type: 'pass', draw: 'discard' as never }).ok).toBe(false);
    act(s, 1, { type: 'pass' });
    expect(s.players[1]!.hand).toEqual([card(8, 0)]);
    act(s, 2, { type: 'pass', draw: 'none' });
    expect(s.players[2]!.hand).toEqual([card(3, 0)]);
    // 捨て札の山は山札に戻らない（リシャッフルしない）。流れた場のカードが上に重なるだけ
    expect(s.deck).toEqual([]);
    expect(s.discard).toEqual([...pile, card(10)]);
  });

  it("passDraw='optional'：パスしたら山札から1枚引ける（引かなくてもよい。捨て札の山からは引けない）", () => {
    const s = playState([[card(10), card(9, 0)], [card(8, 0)], [card(3, 0)]], { rules: { passDraw: 'optional' } });
    act(s, 0, { type: 'play', cards: [card(10)] });
    expect(applyAction(s, 1, { type: 'pass', draw: 'discard' as never }).ok).toBe(false);
    act(s, 1, { type: 'pass' });
    expect(s.players[1]!.hand).toEqual([card(8, 0)]);
    const deckN = s.deck.length;
    act(s, 2, { type: 'pass', draw: 'deck' });
    expect(s.deck.length).toBe(deckN - 1);
    expect(s.players[2]!.hand).toHaveLength(2);
  });

  it("passDraw='none' なら引けない／'swap' なら引いて1枚捨てる", () => {
    const s = playState([[card(10), card(9, 0)], [card(8, 0)], [card(3, 0)]], { rules: { passDraw: 'none' } });
    act(s, 0, { type: 'play', cards: [card(10)] });
    expect(applyAction(s, 1, { type: 'pass', draw: 'deck' }).ok).toBe(false);

    const w = playState([[card(10), card(9, 0)], [card(8, 0)], [card(3, 0)]], { rules: { passDraw: 'swap' } });
    act(w, 0, { type: 'play', cards: [card(10)] });
    expect(applyAction(w, 1, { type: 'pass', draw: 'none' }).ok).toBe(false);
    act(w, 1, { type: 'pass' });
    expect(w.pendingSwap).toBe(true);
    expect(w.turn).toBe(1);
    act(w, 1, { type: 'swapDiscard', card: card(8, 0) });
    expect(w.players[1]!.hand).toHaveLength(1);
    expect(w.discard[w.discard.length - 1]).toBe(card(8, 0));
    expect(w.turn).toBe(2);
  });
});

describe('フェスタ', () => {
  it('1枚出しの7に8を足して7-8の階段。強さは足した8の★、足した人が最後に出した人', () => {
    const s = playState([[card(7, 0), card(1, 0)], [card(8, 0), card(6, 0), card(4, 0)], [card(3, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(7, 0)] });
    expect(canFesta(s, 1, card(8, 0))).toBe(true);
    // 場が弱くなる側（6）にも足せる。離れた数字は足せない
    expect(canFesta(s, 1, card(6, 0))).toBe(true);
    expect(canFesta(s, 1, card(4, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(8, 0) });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 2, low: 7, top: 8, strength: cardStar(card(8, 0)), owner: 1 });
    expect(s.field!.cards.map((c) => c.id)).toEqual([card(7, 0), card(8, 0)]);
    expect(s.log.at(-1)!.text).toContain('7〜8の階段');
    act(s, 2, { type: 'pass', draw: 'deck' });
    act(s, 0, { type: 'pass', draw: 'deck' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
  });

  it('8-9 に 10 を足して 8-9-10（7 も足せる）。3枚の場には足せない（festaMaxField=3）', () => {
    const s = playState([[card(8, 0), card(9, 0), card(1, 0)], [card(10, 0), card(7, 0), card(4, 0)], [card(11, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(8, 0), card(9, 0)] });
    expect(festaTargets(s)).toEqual([7, 10]);
    expect(canFesta(s, 1, card(7, 0))).toBe(true);
    expect(canFesta(s, 1, card(4, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(10, 0) });
    expect(s.field).toMatchObject({ size: 3, low: 8, top: 10, strength: cardStar(card(10, 0)) });
    expect(canFesta(s, 2, card(11, 0))).toBe(false);
  });

  it('13 の上・1 の下には足せない（下の 12・上の 2 には足せる）', () => {
    const s = playState([[card(13), card(1, 0)], [card(12), card(4, 0)], [card(3, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(13)] });
    expect(festaTargets(s)).toEqual([12, 13]);
    expect(canFesta(s, 1, card(12))).toBe(true);

    const o = playState([[card(1, 0), card(5, 0)], [card(2, 0), card(4, 0)], [card(3, 0), card(6, 0)]]);
    act(o, 0, { type: 'play', cards: [card(1, 0)] });
    expect(festaTargets(o)).toEqual([1, 2]);
  });

  it('festaMaxField=4 なら3枚の場にも足せる', () => {
    const s = playState([[card(6, 0), card(7, 0), card(8, 0), card(1, 0)], [card(9, 0), card(4, 0)], [card(3, 0), card(2, 0)]], { rules: { festaMaxField: 4 } });
    act(s, 0, { type: 'play', cards: [card(6, 0), card(7, 0), card(8, 0)] });
    expect(canFesta(s, 1, card(9, 0))).toBe(true);
  });

  it('手札が1枚のときはフェスタできない（フェスタで上がれない）', () => {
    const s = playState([[card(7, 0), card(1, 0)], [card(8, 0)], [card(3, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(7, 0)] });
    expect(canFesta(s, 1, card(8, 0))).toBe(false);
  });

  it('同じ数字の場に連番は足せない。ワイルド1枚の場には足せない', () => {
    const s = playState([[card(8, 1), card(8, 2), card(1, 0)], [card(9, 0), card(7, 0), card(4, 0)], [card(3, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(8, 1), card(8, 2)] });
    expect(festaTargets(s)).toEqual([8]);
    expect(canFesta(s, 1, card(9, 0))).toBe(false);
    expect(canFesta(s, 1, card(7, 0))).toBe(false);

    const w = playState([[card(9, 0), card(1, 0)], [card(7, 0), card(4, 0)], [card(3, 0), card(2, 0)]], { turn: 1, field: WILD_SINGLE_FIELD });
    expect(w.field?.low).toBeNull();
    for (const id of [card(7, 0), card(4, 0)]) expect(canFesta(w, 1, id)).toBe(false);
  });

  it('ワイルドを含む階段の場にも、一番上の次の数字・一番下の前の数字を足せる（ワイルドの数字も数える）', () => {
    const t = playState([[card(7, 0), card(1, 0)], [card(8, 0), card(5, 0), card(11, 0)], [card(3, 0), card(2, 0)]]);
    act(t, 0, { type: 'play', cards: [card(7, 0)], wild: true, kind: 'stairs', wildAs: 6 });
    expect(t.field).toMatchObject({ low: 6, top: 7 });
    expect(festaTargets(t)).toEqual([5, 8]);
    expect(canFesta(t, 1, card(5, 0))).toBe(true);
    act(t, 1, { type: 'festa', card: card(8, 0) });
    expect(t.field).toMatchObject({ size: 3, low: 6, top: 8, strength: cardStar(card(8, 0)) });
  });
});

describe('フェスタ（同じ数字を足す）', () => {
  it('ペアの場（3,3）に、★が場より高い3を足して3が3枚。強さは足したカードを含めた★の最大、足した人が場を取る', () => {
    const s = playState([[card(3, 1), card(3, 2), card(1, 0)], [card(3, 0), card(3, 3), card(2, 0), card(4, 0)], [card(10, 0), card(9, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 1), card(3, 2)] });
    expect(festaTargets(s)).toEqual([3]);
    expect(canFesta(s, 1, card(3, 0))).toBe(true);
    // 場の強さ（★の最大）より弱い3も足せる（場が強くならなくてよい）
    expect(canFesta(s, 1, card(3, 3))).toBe(true);
    expect(canFesta(s, 1, card(2, 0))).toBe(false);
    expect(canFesta(s, 1, card(4, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(3, 0) });
    expect(s.field).toMatchObject({ kind: 'same', size: 3, low: 3, top: 3, strength: cardStar(card(3, 0)), owner: 1 });
    expect(s.field!.cards).toHaveLength(3);
    expect(s.log.at(-1)!.text).toContain('3の3枚');
    // 次の人は同じ数字3枚で上回る（1枚では出せない）
    expect(playOptions(s, 2, [card(10, 0)], false)).toHaveLength(0);
    act(s, 2, { type: 'pass', draw: 'deck' });
    act(s, 0, { type: 'pass', draw: 'deck' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
  });

  it('ペアの場に★が場より低い同じ数字を足しても、場の強さ（★の最大）は変わらない', () => {
    const pair = [card(3, 1), card(3, 2)];
    const s = playState([[...pair, card(1, 0)], [card(3, 3), card(2, 0), card(4, 0)], [card(10, 0), card(9, 0)]]);
    act(s, 0, { type: 'play', cards: pair });
    act(s, 1, { type: 'festa', card: card(3, 3) });
    expect(s.field).toMatchObject({ kind: 'same', size: 3, low: 3, strength: cardStar(card(3, 1)), owner: 1 });
    expect(s.log.at(-1)!.text).toContain(`★${cardStar(card(3, 1))}`);
  });

  it('革命中も向きは同じ：ペアの場に★が高い3も低い3も足せる（オーナーの場面：3のペア★32に3の★27）。強さは組の強さ（★の最大）で計算し直す', () => {
    const pair = [card(3, 1), card(3, 2)];
    const add = card(3, 6);
    expect([cardStar(card(3, 1)), cardStar(add)]).toEqual([32, 27]);
    const hands = () => [[...pair, card(1, 0)], [add, card(3, 0), card(2, 0), card(4, 0)], [card(10, 0), card(9, 0)]];
    const s = playState(hands(), { revolution: true });
    act(s, 0, { type: 'play', cards: pair });
    expect(canFesta(s, 1, add)).toBe(true);
    expect(canFesta(s, 1, card(3, 0))).toBe(true);
    act(s, 1, { type: 'festa', card: add });
    expect(s.field).toMatchObject({ kind: 'same', size: 3, low: 3, strength: 32, owner: 1 });
    expect(s.revolution).toBe(true);

    const t = playState(hands(), { revolution: true });
    act(t, 0, { type: 'play', cards: pair });
    act(t, 1, { type: 'festa', card: card(3, 0) });
    expect(t.field).toMatchObject({ kind: 'same', size: 3, strength: cardStar(card(3, 0)) });
  });

  it('革命中も階段はどちらの端にも足せる（8-9 に 7 か 10）。強さは組の強さ（★の最大）', () => {
    const hands = () => [[card(8, 0), card(9, 0), card(1, 0)], [card(7, 0), card(10, 0), card(4, 0)], [card(11, 0), card(2, 0)]];
    const s = playState(hands(), { revolution: true });
    act(s, 0, { type: 'play', cards: [card(8, 0), card(9, 0)] });
    expect(festaTargets(s)).toEqual([7, 10]);
    expect(canFesta(s, 1, card(10, 0))).toBe(true);
    act(s, 1, { type: 'festa', card: card(7, 0) });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 3, low: 7, top: 9, strength: cardStar(card(9, 0)) });
    expect(s.field!.cards.map((c) => c.id)).toEqual([card(7, 0), card(8, 0), card(9, 0)]);

    const t = playState(hands(), { revolution: true });
    act(t, 0, { type: 'play', cards: [card(8, 0), card(9, 0)] });
    act(t, 1, { type: 'festa', card: card(10, 0) });
    expect(t.field).toMatchObject({ kind: 'stairs', size: 3, low: 8, top: 10, strength: cardStar(card(10, 0)) });
  });

  it('同じ数字3枚の場には通常のフェスタはできない（4枚以上はオーバーフェスタ）。手札1枚でもできない', () => {
    const s = playState([[card(3, 1), card(3, 2), card(3, 3), card(1, 0)], [card(3, 0), card(4, 0)], [card(10, 0), card(9, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 1), card(3, 2), card(3, 3)] });
    expect(festaTargets(s)).toEqual([]);
    expect(canFesta(s, 1, card(3, 0))).toBe(false);
    expect(applyAction(s, 1, { type: 'festa', card: card(3, 0) }).ok).toBe(false);
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ runUp: [], runDown: [], same: [card(3, 0)] });

    const one = playState([[card(3, 1), card(3, 2), card(1, 0)], [card(3, 0)], [card(10, 0), card(9, 0)]]);
    act(one, 0, { type: 'play', cards: [card(3, 1), card(3, 2)] });
    expect(canFesta(one, 1, card(3, 0))).toBe(false);
  });

  it('festaMaxField=4 なら同じ数字3枚の場にも足せる', () => {
    const s = playState([[card(3, 1), card(3, 2), card(3, 3), card(1, 0)], [card(3, 0), card(4, 0)], [card(10, 0), card(9, 0)]], { rules: { festaMaxField: 4 } });
    act(s, 0, { type: 'play', cards: [card(3, 1), card(3, 2), card(3, 3)] });
    act(s, 1, { type: 'festa', card: card(3, 0) });
    expect(s.field).toMatchObject({ kind: 'same', size: 4 });
  });

  it('1枚出しの場には、連番（1大きいか1小さい数字）か、同じ数字（★に関係なく）かを選んで足せる', () => {
    const hands = () => [[card(8, 1), card(1, 0)], [card(8, 0), card(8, 2), card(9, 0), card(7, 0), card(4, 0)], [card(10, 0), card(10, 1), card(3, 0)]];
    const s = playState(hands());
    act(s, 0, { type: 'play', cards: [card(8, 1)] });
    expect(festaTargets(s)).toEqual([7, 8, 9]);
    expect(canFesta(s, 1, card(9, 0))).toBe(true);
    expect(canFesta(s, 1, card(8, 0))).toBe(true);
    expect(canFesta(s, 1, card(8, 2))).toBe(true);
    expect(canFesta(s, 1, card(7, 0))).toBe(true);
    expect(canFesta(s, 1, card(4, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(8, 0) });
    expect(s.field).toMatchObject({ kind: 'same', size: 2, low: 8, top: 8, strength: cardStar(card(8, 0)), owner: 1 });
    expect(abilityAvailability(s, 2).kiri).toBe(false);
    expect(playOptions(s, 2, [card(10, 0), card(10, 1)], false)).toHaveLength(1);
    // 同じ数字2枚になった場に、さらに同じ数字を足して3枚にできる
    expect(festaTargets(s)).toEqual([8]);

    const t = playState(hands());
    act(t, 0, { type: 'play', cards: [card(8, 1)] });
    act(t, 1, { type: 'festa', card: card(9, 0) });
    expect(t.field).toMatchObject({ kind: 'stairs', size: 2, low: 8, top: 9, strength: cardStar(card(9, 0)) });
  });
});

describe('特殊カード', () => {
  it('8切り：8を含む組を場を上回って出すときに一緒に使う。場を流して使った人が続けて出す', () => {
    const s = playState([[card(5, 0), card(1, 0)], [card(8, 1), card(4, 0)], [card(3, 1), card(2, 0)]], { rules: { takeField: false } });
    act(s, 0, { type: 'play', cards: [card(5, 0)] });
    expect(abilityAvailability(s, 1).kiri).toBe(true);
    act(s, 1, { type: 'play', cards: [card(8, 1)], kiri: true });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
    expect(s.players[1]!.special).toBe('used');
    expect(s.players[1]!.usedAbility).toBe('kiri');
    expect(s.players[1]!.hand).toEqual([card(4, 0)]);
    expect(s.log.some((e) => e.text.includes('特殊カードで8切り！'))).toBe(true);
  });

  it('8切り：何もない場への切り出しでも使える（場を流して、もう一度自分から出す）', () => {
    const s = playState([[card(8, 0), card(1, 0)], [card(7, 0)], [card(6, 0)]]);
    expect(s.field).toBeNull();
    expect(abilityAvailability(s, 0).kiri).toBe(true);
    act(s, 0, { type: 'play', cards: [card(8, 0)], kiri: true });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(0);
    expect(s.players[0]!.hand).toEqual([card(1, 0)]);
  });

  it('8切り：ペアや階段の一部として8を出しても発動する', () => {
    const pair = playState([[card(8, 0), card(8, 1), card(1, 0)], [card(7, 0)], [card(6, 0)]]);
    act(pair, 0, { type: 'play', cards: [card(8, 0), card(8, 1)], kiri: true });
    expect(pair.field).toBeNull();
    expect(pair.turn).toBe(0);

    const stairs = playState([[card(2, 0), card(2, 1)], [card(7, 0), card(8, 0), card(9, 0), card(1, 0)], [card(6, 0)]], { rules: { takeField: false } });
    act(stairs, 0, { type: 'play', cards: [card(2, 0), card(2, 1)] });
    // 同じ数字の場には同じ数字で上回る（階段では出せない）
    expect(applyAction(stairs, 1, { type: 'play', cards: [card(7, 0), card(8, 0)], kiri: true }).ok).toBe(false);
    const t = playState([[card(2, 0), card(3, 0), card(1, 0)], [card(7, 0), card(8, 0), card(9, 0), card(1, 1)], [card(6, 0)]], { rules: { takeField: false } });
    act(t, 0, { type: 'play', cards: [card(2, 0), card(3, 0)] });
    act(t, 1, { type: 'play', cards: [card(7, 0), card(8, 0)], kiri: true });
    expect(t.field).toBeNull();
    expect(t.turn).toBe(1);
    expect(t.players[1]!.hand).toEqual([card(9, 0), card(1, 1)]);
  });

  it('8切り：場を上回れないとき・8がないとき・8を含まない組・ワイルドと一緒には使えない（特殊カードは残る）', () => {
    const s = playState([[card(9, 0), card(1, 0)], [card(8, 0), card(4, 0)], [card(3, 1), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(9, 0)] });
    expect(abilityAvailability(s, 1).kiri).toBe(true);
    expect(playOptions(s, 1, [card(8, 0)], false, true)).toEqual([]);
    expect(applyAction(s, 1, { type: 'play', cards: [card(8, 0)], kiri: true }).ok).toBe(false);
    expect(s.players[1]!.special).toBe('held');

    const n = playState([[card(3, 0), card(1, 0)], [card(5, 0), card(4, 0)], [card(3, 1), card(2, 0)]]);
    act(n, 0, { type: 'play', cards: [card(3, 0)] });
    expect(abilityAvailability(n, 1).kiri).toBe(false);
    expect(applyAction(n, 1, { type: 'play', cards: [card(5, 0)], kiri: true }).ok).toBe(false);

    const m = playState([[card(3, 0), card(1, 0)], [card(5, 0), card(8, 0)], [card(3, 1), card(2, 0)]]);
    act(m, 0, { type: 'play', cards: [card(3, 0)] });
    expect(applyAction(m, 1, { type: 'play', cards: [card(5, 0)], kiri: true }).ok).toBe(false);
    expect(applyAction(m, 1, { type: 'play', cards: [card(8, 0)], kiri: true, wild: true }).ok).toBe(false);
    // 8切りは「出す」と一緒に使う。特殊カードだけでは使えない
    expect(applyAction(m, 1, { type: 'special', ability: 'kiri' } as never).ok).toBe(false);
    expect(m.players[1]!.special).toBe('held');
    expect(m.field).not.toBeNull();
  });

  it('8切り：これで手札が0枚になれば、ふつうに上がり', () => {
    const s = playState([[card(5, 0), card(1, 0)], [card(8, 0)], [card(3, 1), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0)] });
    act(s, 1, { type: 'play', cards: [card(8, 0)], kiri: true });
    expect(s.players[1]!.out).toBe(true);
    expect(s.field).toBeNull();
    expect(s.turn).toBe(2);
  });

  it('8切り：場を上回って出したときは、直前の組を手札に加えるか選んでから場が流れる（8切りつきの8と同じ）', () => {
    const s = playState([[card(5, 0), card(1, 0)], [card(8, 0), card(4, 0)], [card(3, 1), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0)] });
    act(s, 1, { type: 'play', cards: [card(8, 0)], kiri: true });
    expect(s.pendingTake).toEqual([card(5, 0)]);
    act(s, 1, { type: 'takeField', take: true });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
    expect(s.players[1]!.hand).toEqual([card(4, 0), card(5, 0)]);
  });

  it('革命：強さが逆転し、続けて同じ手番で出せる。もう一度使われたら元に戻る', () => {
    const s = playState([[card(3, 0), card(10)], [card(8, 0), card(4, 0)], [card(2, 0), card(1, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    expect(playOptions(s, 1, [card(8, 0)], false)).toHaveLength(1);
    act(s, 1, { type: 'special', ability: 'revolution' });
    expect(s.revolution).toBe(true);
    expect(s.turn).toBe(1);
    expect(s.continuing).toBe(true);
    expect(playOptions(s, 1, [card(8, 0)], false)).toHaveLength(0);
    act(s, 1, { type: 'pass', draw: 'deck' });
    expect(s.turn).toBe(2);
    expect(playOptions(s, 2, [card(2, 0)], false)).toHaveLength(1);
    act(s, 2, { type: 'special', ability: 'revolution' });
    expect(s.revolution).toBe(false);
  });

  it('ワイルド：組の一部として使える。強さはワイルド以外の★', () => {
    const s = playState([[card(9, 0), card(9, 1), card(1, 0)], [card(4, 0), card(11, 0)], [card(2, 0), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(9, 0), card(9, 1)] });
    const opts = playOptions(s, 1, [card(11, 0)], true);
    expect(opts.map((c) => c.kind)).toEqual(['same']);
    act(s, 1, { type: 'play', cards: [card(11, 0)], wild: true });
    expect(s.field).toMatchObject({ kind: 'same', size: 2, strength: cardStar(card(11, 0)) });
    expect(s.players[1]!.special).toBe('used');
  });

  it('ワイルドで階段の解釈を選べる（5+ワイルドは 4-5。ワイルドが一番上になる 5-6 は不可）', () => {
    const s = playState([[card(5, 0), card(1, 0)], [card(4, 0)], [card(2, 0)]]);
    expect(playOptions(s, 0, [card(5, 0)], true).map((c) => `${c.kind}:${c.wildAs}`).sort()).toEqual(['same:5', 'stairs:4']);
    expect(applyAction(s, 0, { type: 'play', cards: [card(5, 0)], wild: true, kind: 'stairs', wildAs: 6 }).ok).toBe(false);
    act(s, 0, { type: 'play', cards: [card(5, 0)], wild: true, kind: 'stairs', wildAs: 4 });
    expect(s.field).toMatchObject({ kind: 'stairs', low: 4, top: 5 });
  });

  it('ワイルド1枚だけは出せない（場が空でも、1枚出しの場でも）', () => {
    const s = playState([[card(8, 0), card(1, 0)], [card(4, 0), card(10)], [card(2, 0)]]);
    expect(playOptions(s, 0, [], true)).toEqual([]);
    expect(applyAction(s, 0, { type: 'play', cards: [], wild: true }).ok).toBe(false);
    act(s, 0, { type: 'play', cards: [card(1, 0)] });
    expect(playOptions(s, 1, [], true)).toEqual([]);
    expect(applyAction(s, 1, { type: 'play', cards: [], wild: true }).ok).toBe(false);
  });

  it('specialInHand=true で手札が特殊カードだけ・場が空・革命を選べないときだけ、詰まないようにワイルド1枚出し（★0）ができる', () => {
    const s = playState([[], [card(4, 0)], [card(2, 0)]], { rules: { specialInHand: true, allowedAbilities: ['wild', 'kiri'] } });
    expect(abilityAvailability(s, 0).wild).toBe(true);
    act(s, 0, { type: 'play', cards: [], wild: true });
    expect(s.field).toMatchObject({ kind: 'single', strength: 0, low: null });
    expect(s.players[0]!.out).toBe(true);
    // 革命を選べるなら革命で上がれるので、ワイルド1枚出しはできない
    const t = playState([[], [card(4, 0)], [card(2, 0)]], { rules: { specialInHand: true } });
    expect(playOptions(t, 0, [], true)).toEqual([]);
  });

  it('特殊カードが手元に残っていても、手札が0枚なら上がり', () => {
    const s = playState([[card(8, 0), card(1, 0)], [card(4, 0)], [card(2, 0), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(1, 0)] });
    act(s, 1, { type: 'play', cards: [card(4, 0)] });
    expect(s.players[1]!.out).toBe(true);
    expect(s.players[1]!.special).toBe('held');
  });

  it('使える能力は allowedAbilities で絞れる', () => {
    const s = playState([[card(3, 0), card(1, 0)], [card(5, 1), card(4, 0)], [card(3, 1), card(2, 0)]], { rules: { allowedAbilities: ['revolution'] } });
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    expect(abilityAvailability(s, 1)).toEqual({ kiri: false, revolution: true, wild: false, overFesta: false });
    expect(applyAction(s, 1, { type: 'play', cards: [card(5, 1)], kiri: true }).ok).toBe(false);
  });

  it('specialInHand=true なら特殊カードを使い切らないと上がれない', () => {
    const s = playState([[card(8, 0), card(1, 0)], [card(4, 0)], [card(2, 0), card(1, 1)]], { rules: { specialInHand: true } });
    act(s, 0, { type: 'play', cards: [card(1, 0)] });
    act(s, 1, { type: 'play', cards: [card(4, 0)] });
    expect(s.players[1]!.out).toBe(false);
  });
});

describe('オーバーフェスタ（特殊カード）', () => {
  it('強い側（数字の大きい側）に連番を何枚でも足せる。場は3枚を超え、強さは足したカードを含めた★の最大、足した人が場を取る', () => {
    const s = playState([[card(4, 0), card(1, 0)], [card(5, 0), card(6, 0), card(7, 0), card(8, 0), card(2, 1)], [card(9, 0), card(10, 0), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(4, 0)] });
    expect(abilityAvailability(s, 1).overFesta).toBe(true);
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 5, low: 4, top: 8, strength: cardStar(card(8, 0)), owner: 1 });
    expect(s.field!.cards.map((c) => c.id)).toEqual([card(4, 0), card(5, 0), card(6, 0), card(7, 0), card(8, 0)]);
    expect(s.players[1]!.hand).toEqual([card(2, 1)]);
    expect(s.players[1]!.special).toBe('used');
    expect(s.log.at(-1)!.text).toContain('オーバーフェスタ');
    // 5枚の場は出して上回れず、通常のフェスタもできない
    expect(s.turn).toBe(2);
    expect(canFesta(s, 2, card(9, 0))).toBe(false);
    expect(playOptions(s, 2, [card(9, 0), card(10, 0)], false)).toHaveLength(0);
    // 別の人がさらにオーバーフェスタで足せる（7枚にもなる）
    act(s, 2, { type: 'special', ability: 'overFesta', cards: [card(9, 0), card(10, 0)] });
    expect(s.field).toMatchObject({ size: 7, low: 4, top: 10, strength: cardStar(card(10, 0)), owner: 2 });
    // 全員パスで流れ、最後に足した人から
    act(s, 0, { type: 'pass', draw: 'deck' });
    act(s, 1, { type: 'pass', draw: 'deck' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(2);
  });

  it('足す枚数を選べる（足す順に連番）。連番でない・空・重複・手札にないカード・順番違いは不可', () => {
    const s = playState([[card(4, 0), card(1, 0)], [card(5, 0), card(6, 0), card(7, 0), card(2, 1)], [card(3, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(4, 0)] });
    for (const cards of [[], [card(6, 0)], [card(5, 0), card(7, 0)], [card(5, 0), card(5, 0)], [card(5, 0), card(6, 1)], [card(6, 0), card(5, 0)]]) {
      expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards }).ok).toBe(false);
    }
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(5, 0), card(6, 0)] });
    expect(s.field).toMatchObject({ size: 3, low: 4, top: 6 });
    expect([...s.players[1]!.hand].sort()).toEqual([card(7, 0), card(2, 1)].sort());
  });

  it('3枚の階段にも足して4枚以上にできる（festaMaxField に関係しない）', () => {
    const s = playState([[card(6, 0), card(7, 0), card(8, 0), card(1, 0)], [card(9, 0), card(2, 1)], [card(3, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(6, 0), card(7, 0), card(8, 0)] });
    expect(canFesta(s, 1, card(9, 0))).toBe(false);
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 4, low: 6, top: 9, strength: cardStar(card(9, 0)) });
    // 2枚では4枚の場を上回れない
    expect(playOptions(s, 2, [card(3, 0), card(2, 0)], false)).toHaveLength(0);
  });

  it('ワイルドを含む階段の場にも足せる（場の一番上の次の数字から）', () => {
    const s = playState([[card(8, 0), card(6, 1), card(1, 0)], [card(9, 0), card(10, 0), card(2, 1)], [card(3, 0), card(2, 0)]]);
    act(s, 0, { type: 'play', cards: [card(8, 0), card(6, 1)], wild: true, kind: 'stairs', wildAs: 7 });
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.field).toMatchObject({ size: 5, low: 6, top: 10, strength: cardStar(card(10, 0)) });
  });

  it('どちらの向きにも足せる（8-9-10 に 11・12 か 7・6・5。弱くなる向きに足しても強さは変わらない）。一度に足すのは片側だけ。13 の上には足せない', () => {
    const hands = () => [
      [card(8, 0), card(9, 0), card(10, 0), card(1, 0)],
      [card(11, 0), card(12), card(7, 0), card(6, 0), card(5, 0), card(2, 2)],
      [card(3, 0), card(1, 1)],
    ];
    const s = playState(hands());
    act(s, 0, { type: 'play', cards: [card(8, 0), card(9, 0), card(10, 0)] });
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ runUp: [card(11, 0), card(12)], runDown: [card(7, 0), card(6, 0), card(5, 0)], same: [] });
    // 上と下を混ぜる・順番違い・飛ばしは不可
    for (const cards of [[card(11, 0), card(7, 0)], [card(7, 0), card(11, 0)], [card(6, 0), card(7, 0)], [card(7, 0), card(5, 0)]]) {
      expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards }).ok).toBe(false);
    }
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(7, 0), card(6, 0), card(5, 0)] });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 6, low: 5, top: 10, strength: cardStar(card(10, 0)), owner: 1 });
    expect(s.field!.cards.map((c) => c.id)).toEqual([card(5, 0), card(6, 0), card(7, 0), card(8, 0), card(9, 0), card(10, 0)]);
    expect(s.log.at(-1)!.text).toContain('5〜10の階段（6枚）');

    const u = playState(hands());
    act(u, 0, { type: 'play', cards: [card(8, 0), card(9, 0), card(10, 0)] });
    act(u, 1, { type: 'special', ability: 'overFesta', cards: [card(11, 0), card(12)] });
    expect(u.field).toMatchObject({ kind: 'stairs', size: 5, low: 8, top: 12, strength: cardStar(card(12)) });
    expect(u.field!.cards.map((c) => c.id)).toEqual([card(8, 0), card(9, 0), card(10, 0), card(11, 0), card(12)]);

    const z = playState([[card(12), card(13), card(1, 0)], [card(11, 1), card(2, 1)], [card(3, 0), card(1, 1)]]);
    act(z, 0, { type: 'play', cards: [card(12), card(13)] });
    expect(overFestaOptions(z, z.players[1]!)).toEqual({ runUp: [], runDown: [card(11, 1)], same: [] });
  });

  it('cards を省略したら一番長い足し方（同じ長さなら上側）', () => {
    const s = playState([[card(8, 0), card(1, 0)], [card(9, 0), card(7, 0), card(6, 0), card(2, 2)], [card(3, 0), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(8, 0)] });
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 3, low: 6, top: 8 });

    const t = playState([[card(8, 0), card(1, 0)], [card(9, 0), card(7, 0), card(2, 2)], [card(3, 0), card(1, 1)]]);
    act(t, 0, { type: 'play', cards: [card(8, 0)] });
    act(t, 1, { type: 'special', ability: 'overFesta' });
    expect(t.field).toMatchObject({ kind: 'stairs', size: 2, low: 8, top: 9 });
  });

  it('革命中もどちらの向きにも足せる。強さは組の強さ（★の最大）で計算し直す', () => {
    const s = playState([[card(8, 0), card(9, 0), card(10, 0), card(1, 0)], [card(7, 0), card(6, 0), card(11, 0), card(2, 2)], [card(3, 0), card(1, 1)]], { revolution: true });
    act(s, 0, { type: 'play', cards: [card(8, 0), card(9, 0), card(10, 0)] });
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ runUp: [card(11, 0)], runDown: [card(7, 0), card(6, 0)], same: [] });
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(7, 0), card(6, 0)] });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 5, low: 6, top: 10, strength: cardStar(card(10, 0)) });
    expect(s.field!.cards.map((c) => c.id)).toEqual([card(6, 0), card(7, 0), card(8, 0), card(9, 0), card(10, 0)]);
  });

  it('オーバーフェスタで上がってよい', () => {
    const s = playState([[card(6, 0), card(1, 0)], [card(7, 0), card(8, 0)], [card(3, 0), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(6, 0)] });
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.players[1]!.out).toBe(true);
    expect(s.field).toMatchObject({ size: 3, owner: 1 });
  });

  it('同じ数字の場には、同じ数字を★に関係なく何枚でも足せる（2×3 に 2×3 を足して 2 が6枚の場）。強さは足したカードを含めた★の最大', () => {
    const s = playState([
      [card(2, 3), card(2, 4), card(2, 5), card(13)],
      [card(2, 0), card(2, 1), card(2, 2), card(2, 6), card(11, 0)],
      [card(12), card(10, 0), card(10, 1), card(10, 2)],
    ]);
    act(s, 0, { type: 'play', cards: [card(2, 3), card(2, 4), card(2, 5)] });
    expect(s.field).toMatchObject({ kind: 'same', size: 3, strength: cardStar(card(2, 3)) });
    // ★が場より低い 2（card(2, 6)）も足せる（ふだん弱い順）。弱い2だけを足しても場の強さは変わらない
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ runUp: [], runDown: [], same: [card(2, 6), card(2, 2), card(2, 1), card(2, 0)] });
    const w = structuredClone(s);
    act(w, 1, { type: 'special', ability: 'overFesta', cards: [card(2, 6)] });
    expect(w.field).toMatchObject({ kind: 'same', size: 4, strength: cardStar(card(2, 3)) });
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(2, 0), card(2, 1), card(2, 2)] });
    expect(s.field).toMatchObject({ kind: 'same', size: 6, low: 2, top: 2, strength: cardStar(card(2, 0)), owner: 1 });
    expect(s.field!.cards).toHaveLength(6);
    expect(s.log.at(-1)!.text).toContain('2の6枚');
    // 3枚の同じ数字（10,10,10）では6枚の場を上回れない
    expect(playOptions(s, 2, [card(10, 0), card(10, 1), card(10, 2)], false)).toHaveLength(0);
    expect(canFesta(s, 2, card(10, 0))).toBe(false);
  });

  it('1枚出しの場には、同じ数字を足して同じ数字の組にもできる。次の人は同じ枚数の同じ数字で上回る', () => {
    const s = playState([[card(8, 1), card(1, 0)], [card(8, 0), card(9, 0), card(4, 0)], [card(10, 0), card(10, 1), card(3, 0)]]);
    act(s, 0, { type: 'play', cards: [card(8, 1)] });
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ runUp: [card(9, 0)], runDown: [], same: [card(8, 0)] });
    // 連番と同じ数字を混ぜては足せない
    expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards: [card(8, 0), card(9, 0)] }).ok).toBe(false);
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(8, 0)] });
    expect(s.field).toMatchObject({ kind: 'same', size: 2, low: 8, top: 8, strength: cardStar(card(8, 0)) });
    expect(abilityAvailability(s, 2).kiri).toBe(false);
    expect(playOptions(s, 2, [card(3, 0)], false)).toHaveLength(0);
    expect(playOptions(s, 2, [card(10, 0), card(10, 1)], false)).toHaveLength(1);
  });

  it('同じ数字の場に連番は足せず、階段の場に同じ数字は足せない', () => {
    const p = playState([[card(8, 1), card(8, 2), card(1, 0)], [card(9, 0), card(4, 0)], [card(3, 0), card(2, 0)]]);
    act(p, 0, { type: 'play', cards: [card(8, 1), card(8, 2)] });
    expect(abilityAvailability(p, 1).overFesta).toBe(false);
    expect(applyAction(p, 1, { type: 'special', ability: 'overFesta', cards: [card(9, 0)] }).ok).toBe(false);

    const t = playState([[card(8, 1), card(7, 0), card(1, 0)], [card(8, 0), card(4, 0)], [card(3, 0), card(2, 0)]]);
    act(t, 0, { type: 'play', cards: [card(8, 1), card(7, 0)] });
    expect(abilityAvailability(t, 1).overFesta).toBe(false);
    expect(applyAction(t, 1, { type: 'special', ability: 'overFesta', cards: [card(8, 0)] }).ok).toBe(false);
  });

  it('同じ数字のオーバーフェスタで上がってよい', () => {
    const s = playState([[card(6, 2), card(6, 3), card(1, 0)], [card(6, 0), card(6, 1)], [card(3, 0), card(1, 1)]]);
    act(s, 0, { type: 'play', cards: [card(6, 2), card(6, 3)] });
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.players[1]!.out).toBe(true);
    expect(s.field).toMatchObject({ kind: 'same', size: 4, strength: cardStar(card(6, 0)) });
  });

  it('ワイルド1枚の場・場が空・足せるカードがないときは使えない', () => {
    const w = playState([[card(9, 0), card(1, 0)], [card(13), card(12), card(7, 0)], [card(3, 0), card(2, 0)]], { turn: 1, field: WILD_SINGLE_FIELD });
    expect(abilityAvailability(w, 1).overFesta).toBe(false);
    expect(applyAction(w, 1, { type: 'special', ability: 'overFesta', cards: [card(13)] }).ok).toBe(false);

    const e = playState([[card(8, 0), card(7, 0)], [card(6, 0)], [card(5, 0)]]);
    expect(abilityAvailability(e, 0).overFesta).toBe(false);

    const n = playState([[card(8, 0), card(1, 0)], [card(10, 0), card(4, 0)], [card(3, 0), card(2, 0)]]);
    act(n, 0, { type: 'play', cards: [card(8, 0)] });
    expect(abilityAvailability(n, 1).overFesta).toBe(false);
  });
});

describe('捨て札の山の見え方', () => {
  it('プレイヤーに見えるのは一番上の1枚と枚数だけ', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], RS_RULES, seededRng(3));
    expect(toPlayerView(s, 0).discardTop).toBeNull();
    s.discard = s.deck.splice(0, 8);
    const v = toPlayerView(s, 0);
    expect(v.discardTop).toBe(s.discard[s.discard.length - 1]);
    expect(v.discardCount).toBe(8);
    expect(v).not.toHaveProperty('discard');
  });

  it('手札構築のログに捨てたカードの中身を書かない。自分が置いたカードは覚えていて、ラウンドごとに忘れる', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], RS_RULES, seededRng(3));
    const p = s.players[s.turn]!;
    const d = p.hand.slice(0, 2);
    act(s, p.index, { type: 'build', discard: d });
    const text = s.log.at(-1)!.text;
    expect(text).toContain('2枚捨てて');
    expect(text).not.toContain('★');
    expect(p.ownDiscards).toEqual(d);
    s.phase = 'roundEnd';
    expect(startNextRound(s, seededRng(1)).ok).toBe(true);
    expect(s.players.every((q) => q.ownDiscards.length === 0)).toBe(true);
  });
});

describe('上がりとライフ判定', () => {
  it('最後まで残った1人がライフを1つ失い、次のラウンドの親になる', () => {
    const s = playState([[card(10)], [card(9, 0)], [card(1, 0), card(1, 1)]]);
    // 山札も捨て札の山もないので、パスしても引かない
    s.deck = [];
    s.discard = [];
    act(s, 0, { type: 'play', cards: [card(10)] });
    act(s, 1, { type: 'pass' });
    act(s, 2, { type: 'pass' });
    // 流れたが P0 は上がり済み → P1 から
    expect(s.turn).toBe(1);
    act(s, 1, { type: 'play', cards: [card(9, 0)] });
    expect(s.phase).toBe('roundEnd');
    expect(s.lastRound).toMatchObject({ loser: 2, finishOrder: [0, 1], gameOver: false });
    expect(s.players[2]!.lives).toBe(1);
    expect(startNextRound(s, seededRng(2)).ok).toBe(true);
    expect(s.parent).toBe(2);
    expect(s.turn).toBe(2);
    expect(s.phase).toBe('build');
  });

  it('ライフが0になったらゲーム終了', () => {
    const s = playState([[card(10)], [card(9, 0)], [card(1, 0), card(1, 1)]]);
    // 山札も捨て札の山もないので、パスしても引かない
    s.deck = [];
    s.discard = [];
    s.players[2]!.lives = 1;
    act(s, 0, { type: 'play', cards: [card(10)] });
    act(s, 1, { type: 'pass' });
    act(s, 2, { type: 'pass' });
    act(s, 1, { type: 'play', cards: [card(9, 0)] });
    expect(s.phase).toBe('gameOver');
    expect(s.loser).toBe(2);
    expect(startNextRound(s).ok).toBe(false);
  });
});
