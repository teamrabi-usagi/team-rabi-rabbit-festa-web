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
import { DEFAULT_RULES } from '../src/shared/types.js';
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
  it('手札8枚・捨て札の山8枚・残りが山札。特殊カードは手元に1枚。親から手札構築', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }, { name: 'D', isCpu: true }], DEFAULT_RULES, seededRng(3));
    expect(s.phase).toBe('build');
    for (const p of s.players) {
      expect(p.hand).toHaveLength(8);
      expect(p.special).toBe('held');
      expect(p.lives).toBe(2);
    }
    expect(s.discard).toHaveLength(8);
    expect(s.deck).toHaveLength(79 - 32 - 8);
    expect(s.turn).toBe(s.parent);
    const all = [...s.deck, ...s.discard, ...s.players.flatMap((p) => p.hand)];
    expect(new Set(all).size).toBe(79);
  });
});

describe('手札構築', () => {
  it('捨てた枚数だけ引く。捨て札の山からは上から順に、引いた後に捨てたカードを山に置く', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], DEFAULT_RULES, seededRng(5));
    const p = s.players[s.turn]!;
    const before = [...p.hand];
    const top2 = s.discard.slice(-2).reverse();
    const deckTop = s.deck[s.deck.length - 1]!;
    const discard = [before[0]!, before[1]!, before[2]!];
    act(s, p.index, { type: 'build', discard, fromDiscard: 2 });
    expect(p.hand).toHaveLength(8);
    expect(p.hand).toEqual(expect.arrayContaining([...top2, deckTop]));
    expect(s.discard.slice(-3)).toEqual(discard);
    expect(s.turn).toBe((p.index + 1) % 3);
  });

  it('捨て札の山から捨てた枚数より多くは引けない', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], DEFAULT_RULES, seededRng(5));
    const p = s.players[s.turn]!;
    const r = applyAction(s, p.index, { type: 'build', discard: [p.hand[0]!], fromDiscard: 2 });
    expect(r.ok).toBe(false);
  });

  it('全員が終えたら大富豪フェーズ（最初に出す人はランダム）', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], DEFAULT_RULES, seededRng(5));
    for (let i = 0; i < 3; i++) act(s, s.turn, { type: 'build', discard: [], fromDiscard: 0 });
    expect(s.phase).toBe('play');
    expect(s.leader).not.toBeNull();
    expect(s.turn).toBe(s.leader);
  });
});

describe('出す・パス・場の流れ', () => {
  it('場を上回る組だけ出せる', () => {
    const s = playState([[card(3), card(9, 0)], [card(5)], [card(10)]], { field: singleField(card(6), 2) });
    expect(playOptions(s, 0, [card(3)], false)).toHaveLength(1);
    expect(playOptions(s, 0, [card(9, 0)], false)).toHaveLength(0);
    expect(applyAction(s, 0, { type: 'play', cards: [card(9, 0)] }).ok).toBe(false);
  });

  it('場が空ならパスできない（出す番）', () => {
    const s = playState([[card(3), card(4)], [card(5)], [card(10)]]);
    expect(canPass(s, 0)).toBe(false);
    expect(applyAction(s, 0, { type: 'pass' }).ok).toBe(false);
  });

  it('全員がパスしたら場を流し、最後に出した人から次を出す。出したカードは除外', () => {
    const s = playState([[card(3), card(4, 0)], [card(5, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3)] });
    act(s, 1, { type: 'pass' });
    act(s, 2, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(0);
    expect(s.removed).toContain(card(3));
    expect(s.discard).not.toContain(card(3));
  });

  it('パスした人も、場が流れる前に手番が来たら出してよい', () => {
    const s = playState([[card(6, 0), card(2, 0)], [card(3), card(9, 0)], [card(10, 0), card(4, 0)], [card(12, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(6, 0)] });
    act(s, 1, { type: 'pass' });
    act(s, 2, { type: 'play', cards: [card(4, 0)] });
    act(s, 3, { type: 'pass' });
    act(s, 0, { type: 'pass' });
    // P1 はさっきパスしたが、まだ流れていないので出せる
    expect(s.turn).toBe(1);
    expect(playOptions(s, 1, [card(3)], false)).toHaveLength(1);
    act(s, 1, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(2);
  });

  it('最後に出した人が上がっていたら、その次の人から', () => {
    const s = playState([[card(3)], [card(5, 0), card(9, 0)], [card(10, 0), card(11, 0)], [card(12, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(3)] });
    expect(s.players[0]!.out).toBe(true);
    act(s, 1, { type: 'pass' });
    act(s, 2, { type: 'pass' });
    expect(s.field).not.toBeNull();
    act(s, 3, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
  });

  it('パスしたら山札か捨て札の山の一番上から1枚引ける（引かなくてもよい）', () => {
    const s = playState([[card(3), card(4, 0)], [card(5, 0)], [card(10, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3)] });
    const top = s.discard[s.discard.length - 1]!;
    act(s, 1, { type: 'pass', draw: 'discard' });
    expect(s.players[1]!.hand).toContain(top);
    const deckN = s.deck.length;
    act(s, 2, { type: 'pass', draw: 'deck' });
    expect(s.deck.length).toBe(deckN - 1);
    expect(s.players[2]!.hand).toHaveLength(2);
  });

  it("passDraw='none' なら引けない／'swap' なら引いて1枚捨てる", () => {
    const s = playState([[card(3), card(4, 0)], [card(5, 0)], [card(10, 0)]], { rules: { passDraw: 'none' } });
    act(s, 0, { type: 'play', cards: [card(3)] });
    expect(applyAction(s, 1, { type: 'pass', draw: 'deck' }).ok).toBe(false);

    const w = playState([[card(3), card(4, 0)], [card(5, 0)], [card(10, 0)]], { rules: { passDraw: 'swap' } });
    act(w, 0, { type: 'play', cards: [card(3)] });
    expect(applyAction(w, 1, { type: 'pass' }).ok).toBe(false);
    act(w, 1, { type: 'pass', draw: 'deck' });
    expect(w.pendingSwap).toBe(true);
    expect(w.turn).toBe(1);
    act(w, 1, { type: 'swapDiscard', card: card(5, 0) });
    expect(w.players[1]!.hand).toHaveLength(1);
    expect(w.discard[w.discard.length - 1]).toBe(card(5, 0));
    expect(w.turn).toBe(2);
  });
});

describe('フェスタ', () => {
  it('1枚出しの6に5を足して5-6の階段。強さは足した5の★、足した人が最後に出した人', () => {
    const s = playState([[card(6, 0), card(12, 0)], [card(5, 0), card(7, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(6, 0)] });
    expect(canFesta(s, 1, card(5, 0))).toBe(true);
    // 弱くなる側（7）や離れた数字は足せない
    expect(canFesta(s, 1, card(7, 0))).toBe(false);
    expect(canFesta(s, 1, card(9, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(5, 0) });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 2, low: 5, top: 6, strength: cardStar(card(5, 0)), owner: 1 });
    expect(s.field!.cards.map((c) => c.id)).toEqual([card(5, 0), card(6, 0)]);
    expect(s.log.at(-1)!.text).toContain('5〜6の階段');
    act(s, 2, { type: 'pass' });
    act(s, 0, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
  });

  it('4-5 に 3 を足して 3-4-5（6 は足せない）。3枚の場には足せない（festaMaxField=3）', () => {
    const s = playState([[card(4, 0), card(5, 0), card(12, 0)], [card(3, 0), card(6, 0), card(9, 0)], [card(2, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(4, 0), card(5, 0)] });
    expect(festaTargets(s)).toEqual([3]);
    expect(canFesta(s, 1, card(6, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(3, 0) });
    expect(s.field).toMatchObject({ size: 3, low: 3, top: 5, strength: cardStar(card(3, 0)) });
    expect(canFesta(s, 2, card(2, 0))).toBe(false);
  });

  it('0 より下には足せない', () => {
    const s = playState([[card(0), card(12, 0)], [card(1), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(0)] });
    expect(festaTargets(s)).toEqual([0]);
    expect(canFesta(s, 1, card(1))).toBe(false);
  });

  it('festaMaxField=4 なら3枚の場にも足せる', () => {
    const s = playState([[card(5, 0), card(6, 0), card(7, 0), card(12, 0)], [card(4, 0), card(9, 0)], [card(10, 0), card(11, 0)]], { rules: { festaMaxField: 4 } });
    act(s, 0, { type: 'play', cards: [card(5, 0), card(6, 0), card(7, 0)] });
    expect(canFesta(s, 1, card(4, 0))).toBe(true);
  });

  it('手札が1枚のときはフェスタできない（フェスタで上がれない）', () => {
    const s = playState([[card(6, 0), card(12, 0)], [card(5, 0)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(6, 0)] });
    expect(canFesta(s, 1, card(5, 0))).toBe(false);
  });

  it('同じ数字の場に連番は足せない。ワイルド1枚の場には足せない', () => {
    const s = playState([[card(5, 1), card(5, 2), card(12, 0)], [card(4, 0), card(6, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 1), card(5, 2)] });
    expect(festaTargets(s)).toEqual([5]);
    expect(canFesta(s, 1, card(4, 0))).toBe(false);
    expect(canFesta(s, 1, card(6, 0))).toBe(false);

    const w = playState([[card(4, 0), card(12, 0)], [card(6, 0), card(9, 0)], [card(10, 0), card(11, 0)]], { turn: 1, field: WILD_SINGLE_FIELD });
    expect(w.field?.low).toBeNull();
    for (const id of [card(6, 0), card(9, 0)]) expect(canFesta(w, 1, id)).toBe(false);
  });

  it('ワイルドを含む階段の場にも、一番下の数字の次に小さい数字を足せる', () => {
    const t = playState([[card(6, 0), card(12, 0)], [card(4, 0), card(8, 0), card(2, 0)], [card(10, 0), card(11, 0)]]);
    act(t, 0, { type: 'play', cards: [card(6, 0)], wild: true, kind: 'stairs', wildAs: 5 });
    expect(t.field).toMatchObject({ low: 5, top: 6 });
    expect(festaTargets(t)).toEqual([4]);
    act(t, 1, { type: 'festa', card: card(4, 0) });
    expect(t.field).toMatchObject({ size: 3, low: 4, top: 6, strength: cardStar(card(4, 0)) });
  });
});

describe('フェスタ（同じ数字を足す）', () => {
  it('ペアの場（10,10）に、★が場より高い10を足して10が3枚。強さは足したカードを含めた★の最大、足した人が場を取る', () => {
    const s = playState([[card(10, 1), card(10, 2), card(12, 0)], [card(10, 0), card(10, 3), card(11, 0), card(9, 0)], [card(3, 0), card(4, 0)]]);
    act(s, 0, { type: 'play', cards: [card(10, 1), card(10, 2)] });
    expect(festaTargets(s)).toEqual([10]);
    expect(canFesta(s, 1, card(10, 0))).toBe(true);
    // 場の強さ（★の最大）より弱い10は足せない（場が強くならない）
    expect(canFesta(s, 1, card(10, 3))).toBe(false);
    expect(applyAction(s, 1, { type: 'festa', card: card(10, 3) }).ok).toBe(false);
    expect(canFesta(s, 1, card(9, 0))).toBe(false);
    expect(canFesta(s, 1, card(11, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(10, 0) });
    expect(s.field).toMatchObject({ kind: 'same', size: 3, low: 10, top: 10, strength: cardStar(card(10, 0)), owner: 1 });
    expect(s.field!.cards).toHaveLength(3);
    expect(s.log.at(-1)!.text).toContain('10の3枚');
    // 次の人は同じ数字3枚で上回る（1枚では出せない）
    expect(playOptions(s, 2, [card(3, 0)], false)).toHaveLength(0);
    act(s, 2, { type: 'pass' });
    act(s, 0, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
  });

  it('革命中は逆向き：ペアの場に★が場の最大より低い同じ数字を足せる（オーナーの場面：10のペア★32に10★27）。強さ（★の最大）は変わらない', () => {
    const pair = [card(10, 1), card(10, 2)];
    const add = card(10, 6);
    expect([cardStar(card(10, 1)), cardStar(add)]).toEqual([32, 27]);
    const s = playState([[...pair, card(12, 0)], [add, card(10, 0), card(11, 0), card(9, 0)], [card(3, 0), card(4, 0)]], { revolution: true });
    act(s, 0, { type: 'play', cards: pair });
    expect(canFesta(s, 1, add)).toBe(true);
    // 革命中は、★が場より高い10は足せない
    expect(canFesta(s, 1, card(10, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: add });
    expect(s.field).toMatchObject({ kind: 'same', size: 3, low: 10, strength: 32, owner: 1 });
    expect(s.revolution).toBe(true);
  });

  it('革命中は逆向き：階段は数字の大きい側に足す（4-5 に 6。3 は足せない）', () => {
    const s = playState([[card(4, 0), card(5, 0), card(12, 0)], [card(3, 0), card(6, 0), card(9, 0)], [card(2, 0), card(11, 0)]], { revolution: true });
    act(s, 0, { type: 'play', cards: [card(4, 0), card(5, 0)] });
    expect(festaTargets(s)).toEqual([6]);
    expect(canFesta(s, 1, card(3, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(6, 0) });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 3, low: 4, top: 6, strength: cardStar(card(4, 0)) });
  });

  it("festaRevolution='normal' なら革命中もふだんと同じ向き", () => {
    const s = playState([[card(4, 0), card(5, 0), card(12, 0)], [card(3, 0), card(6, 0), card(9, 0)], [card(2, 0), card(11, 0)]], {
      revolution: true,
      rules: { festaRevolution: 'normal' },
    });
    act(s, 0, { type: 'play', cards: [card(4, 0), card(5, 0)] });
    expect(festaTargets(s)).toEqual([3]);
    expect(canFesta(s, 1, card(6, 0))).toBe(false);
    expect(canFesta(s, 1, card(3, 0))).toBe(true);
  });

  it('同じ数字3枚の場には通常のフェスタはできない（4枚以上はオーバーフェスタ）。手札1枚でもできない', () => {
    const s = playState([[card(10, 1), card(10, 2), card(10, 3), card(12, 0)], [card(10, 0), card(9, 0)], [card(3, 0), card(4, 0)]]);
    act(s, 0, { type: 'play', cards: [card(10, 1), card(10, 2), card(10, 3)] });
    expect(festaTargets(s)).toEqual([]);
    expect(canFesta(s, 1, card(10, 0))).toBe(false);
    expect(applyAction(s, 1, { type: 'festa', card: card(10, 0) }).ok).toBe(false);
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ run: [], same: [card(10, 0)], runUp: false });

    const one = playState([[card(10, 1), card(10, 2), card(12, 0)], [card(10, 0)], [card(3, 0), card(4, 0)]]);
    act(one, 0, { type: 'play', cards: [card(10, 1), card(10, 2)] });
    expect(canFesta(one, 1, card(10, 0))).toBe(false);
  });

  it('festaMaxField=4 なら同じ数字3枚の場にも足せる', () => {
    const s = playState([[card(10, 1), card(10, 2), card(10, 3), card(12, 0)], [card(10, 0), card(9, 0)], [card(3, 0), card(4, 0)]], { rules: { festaMaxField: 4 } });
    act(s, 0, { type: 'play', cards: [card(10, 1), card(10, 2), card(10, 3)] });
    act(s, 1, { type: 'festa', card: card(10, 0) });
    expect(s.field).toMatchObject({ kind: 'same', size: 4 });
  });

  it('1枚出しの場には、連番（1小さい数字）か、より強い同じ数字かを選んで足せる', () => {
    const hands = () => [[card(5, 1), card(12, 0)], [card(5, 0), card(5, 2), card(4, 0), card(6, 0), card(9, 0)], [card(3, 0), card(3, 1), card(10, 0)]];
    const s = playState(hands());
    act(s, 0, { type: 'play', cards: [card(5, 1)] });
    expect(festaTargets(s)).toEqual([4, 5]);
    expect(canFesta(s, 1, card(4, 0))).toBe(true);
    expect(canFesta(s, 1, card(5, 0))).toBe(true);
    expect(canFesta(s, 1, card(5, 2))).toBe(false);
    expect(canFesta(s, 1, card(6, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(5, 0) });
    expect(s.field).toMatchObject({ kind: 'same', size: 2, low: 5, top: 5, strength: cardStar(card(5, 0)), owner: 1 });
    expect(abilityAvailability(s, 2).kiri).toBe(false);
    expect(playOptions(s, 2, [card(3, 0), card(3, 1)], false)).toHaveLength(1);
    // 同じ数字2枚になった場に、さらに同じ数字を足して3枚にできる
    expect(festaTargets(s)).toEqual([5]);

    const t = playState(hands());
    act(t, 0, { type: 'play', cards: [card(5, 1)] });
    act(t, 1, { type: 'festa', card: card(4, 0) });
    expect(t.field).toMatchObject({ kind: 'stairs', size: 2, low: 4, top: 5, strength: cardStar(card(4, 0)) });
  });
});

describe('特殊カード', () => {
  it('8切り（既定）：場が1枚出しならどのカードにも使える。場を流して使った人が次を出す', () => {
    // ★49・★50・★79（いちばん強い1枚）のどれでも使える
    for (const top of [card(10, 0), card(8, 0), card(0)]) {
      const s = playState([[top, card(12, 0)], [card(8, 1), card(9, 0)], [card(10, 1), card(11, 0)]]);
      act(s, 0, { type: 'play', cards: [top] });
      expect(abilityAvailability(s, 1).kiri).toBe(true);
      act(s, 1, { type: 'special', ability: 'kiri' });
      expect(s.field).toBeNull();
      expect(s.turn).toBe(1);
      expect(s.players[1]!.special).toBe('used');
    }
  });

  it('8切り（既定）：ワイルド1枚出しの場（specialInHand=true の詰み回避でだけできる）にも使える', () => {
    const s = playState([[card(4, 0), card(12, 0)], [card(6, 0), card(9, 0)], [card(10, 0), card(11, 0)]], { turn: 1, field: WILD_SINGLE_FIELD });
    expect(s.field).toMatchObject({ kind: 'single', size: 1, low: null });
    expect(abilityAvailability(s, 1).kiri).toBe(true);
  });

  it('8切り（既定）：場が2枚以上（階段・同じ数字・フェスタ後）や、場が空のときは使えない', () => {
    const t = playState([[card(10, 0), card(11, 1), card(12, 0)], [card(3), card(9, 0)], [card(10, 1), card(11, 0)]]);
    act(t, 0, { type: 'play', cards: [card(10, 0), card(11, 1)] });
    expect(abilityAvailability(t, 1).kiri).toBe(false);
    expect(applyAction(t, 1, { type: 'special', ability: 'kiri' }).ok).toBe(false);

    const u = playState([[card(5, 0), card(5, 1), card(12, 0)], [card(3), card(9, 0)], [card(10, 1), card(11, 0)]]);
    act(u, 0, { type: 'play', cards: [card(5, 0), card(5, 1)] });
    expect(abilityAvailability(u, 1).kiri).toBe(false);

    const f = playState([[card(5, 0), card(12, 0)], [card(4, 0), card(9, 0)], [card(10, 1), card(11, 0)]]);
    act(f, 0, { type: 'play', cards: [card(5, 0)] });
    act(f, 1, { type: 'festa', card: card(4, 0) });
    expect(abilityAvailability(f, 2).kiri).toBe(false);

    const e = playState([[card(5, 0), card(12, 0)], [card(6, 0)], [card(7, 0)]]);
    expect(e.field).toBeNull();
    expect(abilityAvailability(e, 0).kiri).toBe(false);
  });

  it("kiriRule='single-under-8'（旧）：1枚出しで★49以下のときだけ", () => {
    const rules = { kiriRule: 'single-under-8' as const };
    const s = playState([[card(8, 0), card(12, 0)], [card(3), card(9, 0)], [card(10, 1), card(11, 0)]], { rules });
    act(s, 0, { type: 'play', cards: [card(8, 0)] }); // ★50
    expect(abilityAvailability(s, 1).kiri).toBe(false);
    expect(applyAction(s, 1, { type: 'special', ability: 'kiri' }).ok).toBe(false);
    const t = playState([[card(8, 1), card(12, 0)], [card(3), card(9, 0)], [card(10, 1), card(11, 0)]], { rules });
    act(t, 0, { type: 'play', cards: [card(8, 1)] }); // ★49
    expect(abilityAvailability(t, 1).kiri).toBe(true);
  });

  it("kiriRule='any' ならどの場にも使える（場が空のときは使えない）", () => {
    const t = playState([[card(10, 0), card(11, 1), card(12, 0)], [card(3), card(9, 0)], [card(10, 1), card(11, 0)]], { rules: { kiriRule: 'any' } });
    expect(abilityAvailability(t, 0).kiri).toBe(false);
    act(t, 0, { type: 'play', cards: [card(10, 0), card(11, 1)] });
    expect(abilityAvailability(t, 1).kiri).toBe(true);
  });

  it('革命：強さが逆転し、続けて同じ手番で出せる。もう一度使われたら元に戻る', () => {
    const s = playState([[card(10, 0), card(3)], [card(5, 0), card(9, 0)], [card(11, 0), card(12, 0)]]);
    act(s, 0, { type: 'play', cards: [card(10, 0)] });
    expect(playOptions(s, 1, [card(5, 0)], false)).toHaveLength(1);
    act(s, 1, { type: 'special', ability: 'revolution' });
    expect(s.revolution).toBe(true);
    expect(s.turn).toBe(1);
    expect(s.continuing).toBe(true);
    expect(playOptions(s, 1, [card(5, 0)], false)).toHaveLength(0);
    act(s, 1, { type: 'pass' });
    expect(s.turn).toBe(2);
    expect(playOptions(s, 2, [card(11, 0)], false)).toHaveLength(1);
    act(s, 2, { type: 'special', ability: 'revolution' });
    expect(s.revolution).toBe(false);
  });

  it('ワイルド：組の一部として使える。強さはワイルド以外の★', () => {
    const s = playState([[card(4, 0), card(4, 1), card(12, 0)], [card(9, 0), card(2, 0)], [card(11, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(4, 0), card(4, 1)] });
    const opts = playOptions(s, 1, [card(2, 0)], true);
    expect(opts.map((c) => c.kind)).toEqual(['same']);
    act(s, 1, { type: 'play', cards: [card(2, 0)], wild: true });
    expect(s.field).toMatchObject({ kind: 'same', size: 2, strength: cardStar(card(2, 0)) });
    expect(s.players[1]!.special).toBe('used');
  });

  it('ワイルドで階段の解釈を選べる（5+ワイルドは 4-5。ワイルドが一番上になる 5-6 は不可）', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(9, 0)], [card(11, 0)]]);
    expect(playOptions(s, 0, [card(5, 0)], true).map((c) => `${c.kind}:${c.wildAs}`).sort()).toEqual(['same:5', 'stairs:4']);
    expect(applyAction(s, 0, { type: 'play', cards: [card(5, 0)], wild: true, kind: 'stairs', wildAs: 6 }).ok).toBe(false);
    act(s, 0, { type: 'play', cards: [card(5, 0)], wild: true, kind: 'stairs', wildAs: 4 });
    expect(s.field).toMatchObject({ kind: 'stairs', low: 4, top: 5 });
  });

  it('ワイルド1枚だけは出せない（場が空でも、1枚出しの場でも）', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(9, 0), card(3)], [card(11, 0)]]);
    expect(playOptions(s, 0, [], true)).toEqual([]);
    expect(applyAction(s, 0, { type: 'play', cards: [], wild: true }).ok).toBe(false);
    act(s, 0, { type: 'play', cards: [card(12, 0)] });
    expect(playOptions(s, 1, [], true)).toEqual([]);
    expect(applyAction(s, 1, { type: 'play', cards: [], wild: true }).ok).toBe(false);
  });

  it('specialInHand=true で手札が特殊カードだけ・場が空・革命を選べないときだけ、詰まないようにワイルド1枚出し（★0）ができる', () => {
    const s = playState([[], [card(9, 0)], [card(11, 0)]], { rules: { specialInHand: true, allowedAbilities: ['wild', 'kiri'] } });
    expect(abilityAvailability(s, 0).wild).toBe(true);
    act(s, 0, { type: 'play', cards: [], wild: true });
    expect(s.field).toMatchObject({ kind: 'single', strength: 0, low: null });
    expect(s.players[0]!.out).toBe(true);
    // 革命を選べるなら革命で上がれるので、ワイルド1枚出しはできない
    const t = playState([[], [card(9, 0)], [card(11, 0)]], { rules: { specialInHand: true } });
    expect(playOptions(t, 0, [], true)).toEqual([]);
  });

  it('特殊カードが手元に残っていても、手札が0枚なら上がり', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(9, 0)], [card(11, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(12, 0)] });
    act(s, 1, { type: 'play', cards: [card(9, 0)] });
    expect(s.players[1]!.out).toBe(true);
    expect(s.players[1]!.special).toBe('held');
  });

  it('使える能力は allowedAbilities で絞れる', () => {
    const s = playState([[card(10, 0), card(12, 0)], [card(8, 1), card(9, 0)], [card(10, 1), card(11, 0)]], { rules: { allowedAbilities: ['revolution'] } });
    act(s, 0, { type: 'play', cards: [card(10, 0)] });
    expect(abilityAvailability(s, 1)).toEqual({ kiri: false, revolution: true, wild: false, overFesta: false });
    expect(applyAction(s, 1, { type: 'special', ability: 'kiri' }).ok).toBe(false);
  });

  it('specialInHand=true なら特殊カードを使い切らないと上がれない', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(9, 0)], [card(11, 0), card(12, 1)]], { rules: { specialInHand: true } });
    act(s, 0, { type: 'play', cards: [card(12, 0)] });
    act(s, 1, { type: 'play', cards: [card(9, 0)] });
    expect(s.players[1]!.out).toBe(false);
  });
});

describe('オーバーフェスタ（特殊カード）', () => {
  it('強い側（数字の小さい側）に連番を何枚でも足せる。場は3枚を超え、強さは足したカードを含めた★の最大、足した人が場を取る', () => {
    const s = playState([[card(9, 0), card(12, 0)], [card(8, 0), card(7, 0), card(6, 0), card(5, 0), card(11, 1)], [card(4, 0), card(3, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(9, 0)] });
    expect(abilityAvailability(s, 1).overFesta).toBe(true);
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 5, low: 5, top: 9, strength: cardStar(card(5, 0)), owner: 1 });
    expect(s.field!.cards.map((c) => c.id)).toEqual([card(5, 0), card(6, 0), card(7, 0), card(8, 0), card(9, 0)]);
    expect(s.players[1]!.hand).toEqual([card(11, 1)]);
    expect(s.players[1]!.special).toBe('used');
    expect(s.log.at(-1)!.text).toContain('オーバーフェスタ');
    // 5枚の場は出して上回れず、通常のフェスタもできない
    expect(s.turn).toBe(2);
    expect(canFesta(s, 2, card(4, 0))).toBe(false);
    expect(playOptions(s, 2, [card(3, 0), card(4, 0)], false)).toHaveLength(0);
    // 別の人がさらにオーバーフェスタで足せる（7枚にもなる）
    act(s, 2, { type: 'special', ability: 'overFesta', cards: [card(4, 0), card(3, 0)] });
    expect(s.field).toMatchObject({ size: 7, low: 3, top: 9, strength: cardStar(card(3, 0)), owner: 2 });
    // 全員パスで流れ、最後に足した人から
    act(s, 0, { type: 'pass' });
    act(s, 1, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(2);
  });

  it('足す枚数を選べる（足す順に連番）。連番でない・空・重複・手札にないカード・順番違いは不可', () => {
    const s = playState([[card(9, 0), card(12, 0)], [card(8, 0), card(7, 0), card(6, 0), card(11, 1)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(9, 0)] });
    for (const cards of [[], [card(7, 0)], [card(8, 0), card(6, 0)], [card(8, 0), card(8, 0)], [card(8, 0), card(7, 1)], [card(7, 0), card(8, 0)]]) {
      expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards }).ok).toBe(false);
    }
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(8, 0), card(7, 0)] });
    expect(s.field).toMatchObject({ size: 3, low: 7, top: 9 });
    expect([...s.players[1]!.hand].sort()).toEqual([card(6, 0), card(11, 1)].sort());
  });

  it('3枚の階段にも足して4枚以上にできる（festaMaxField に関係しない）', () => {
    const s = playState([[card(5, 0), card(6, 0), card(7, 0), card(12, 0)], [card(4, 0), card(11, 1)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0), card(6, 0), card(7, 0)] });
    expect(canFesta(s, 1, card(4, 0))).toBe(false);
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 4, low: 4, top: 7, strength: cardStar(card(4, 0)) });
    // 2枚では4枚の場を上回れない
    expect(playOptions(s, 2, [card(10, 0), card(11, 0)], false)).toHaveLength(0);
  });

  it('ワイルドを含む階段の場にも足せる（場の一番下の数字の次に小さい数字から）', () => {
    const s = playState([[card(5, 0), card(7, 1), card(12, 0)], [card(4, 0), card(3, 0), card(11, 1)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0), card(7, 1)], wild: true, kind: 'stairs', wildAs: 6 });
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.field).toMatchObject({ size: 5, low: 3, top: 7, strength: cardStar(card(3, 0)) });
  });

  it('場を強くする向きにしか足せない（3-4-5 に 2・1 を足して 1〜5 の5枚。6 以上は足せない。0 の下には足せない）', () => {
    const s = playState([
      [card(3, 0), card(4, 0), card(5, 0), card(12, 0)],
      [card(2, 0), card(1), card(6, 0), card(7, 0), card(8, 0), card(11, 2)],
      [card(11, 0), card(12, 1)],
    ]);
    act(s, 0, { type: 'play', cards: [card(3, 0), card(4, 0), card(5, 0)] });
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ run: [card(2, 0), card(1)], same: [], runUp: false });
    // 上の数字（6、6-7-8）は足せない
    expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards: [card(6, 0)] }).ok).toBe(false);
    expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards: [card(6, 0), card(7, 0), card(8, 0)] }).ok).toBe(false);
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(2, 0), card(1)] });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 5, low: 1, top: 5, strength: cardStar(card(1)) });
    expect(s.field!.cards.map((c) => c.id)).toEqual([card(1), card(2, 0), card(3, 0), card(4, 0), card(5, 0)]);

    const z = playState([[card(0), card(1), card(12, 0)], [card(2, 0), card(11, 1)], [card(11, 0), card(12, 1)]]);
    act(z, 0, { type: 'play', cards: [card(0), card(1)] });
    expect(abilityAvailability(z, 1).overFesta).toBe(false);
  });

  it('革命中は逆向き：数字の大きい側に連番を足す。強さ（★の最大）は変わらない', () => {
    const s = playState([[card(3, 0), card(4, 0), card(5, 0), card(12, 0)], [card(2, 0), card(6, 0), card(7, 0), card(11, 2)], [card(11, 0), card(12, 1)]], { revolution: true });
    act(s, 0, { type: 'play', cards: [card(3, 0), card(4, 0), card(5, 0)] });
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ run: [card(6, 0), card(7, 0)], same: [], runUp: true });
    expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards: [card(2, 0)] }).ok).toBe(false);
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(6, 0), card(7, 0)] });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 5, low: 3, top: 7, strength: cardStar(card(3, 0)) });
  });

  it('オーバーフェスタで上がってよい', () => {
    const s = playState([[card(7, 0), card(12, 0)], [card(6, 0), card(5, 0)], [card(11, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(7, 0)] });
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.players[1]!.out).toBe(true);
    expect(s.field).toMatchObject({ size: 3, owner: 1 });
  });

  it('同じ数字の場には、場より強い同じ数字を何枚でも足せる（12×3 に 12×3 を足して 12 が6枚の場）。強さは足したカードを含めた★の最大', () => {
    const s = playState([
      [card(12, 3), card(12, 4), card(12, 5), card(0)],
      [card(12, 0), card(12, 1), card(12, 2), card(12, 6), card(2, 0)],
      [card(1), card(3, 0), card(3, 1), card(3, 2)],
    ]);
    act(s, 0, { type: 'play', cards: [card(12, 3), card(12, 4), card(12, 5)] });
    expect(s.field).toMatchObject({ kind: 'same', size: 3, strength: cardStar(card(12, 3)) });
    // ★が場より低い 12（card(12, 6)）は足せない
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ run: [], same: [card(12, 0), card(12, 1), card(12, 2)], runUp: false });
    expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards: [card(12, 0), card(12, 6)] }).ok).toBe(false);
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(12, 0), card(12, 1), card(12, 2)] });
    expect(s.field).toMatchObject({ kind: 'same', size: 6, low: 12, top: 12, strength: cardStar(card(12, 0)), owner: 1 });
    expect(s.field!.cards).toHaveLength(6);
    expect(s.log.at(-1)!.text).toContain('12の6枚');
    // 3枚の同じ数字（3,3,3）では6枚の場を上回れない
    expect(playOptions(s, 2, [card(3, 0), card(3, 1), card(3, 2)], false)).toHaveLength(0);
    expect(canFesta(s, 2, card(3, 0))).toBe(false);
  });

  it('1枚出しの場には、同じ数字を足して同じ数字の組にもできる。次の人は同じ枚数の同じ数字で上回る', () => {
    const s = playState([[card(5, 1), card(12, 0)], [card(5, 0), card(4, 0), card(9, 0)], [card(3, 0), card(3, 1), card(10, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 1)] });
    expect(overFestaOptions(s, s.players[1]!)).toEqual({ run: [card(4, 0)], same: [card(5, 0)], runUp: false });
    // 連番と同じ数字を混ぜては足せない
    expect(applyAction(s, 1, { type: 'special', ability: 'overFesta', cards: [card(5, 0), card(4, 0)] }).ok).toBe(false);
    act(s, 1, { type: 'special', ability: 'overFesta', cards: [card(5, 0)] });
    expect(s.field).toMatchObject({ kind: 'same', size: 2, low: 5, top: 5, strength: cardStar(card(5, 0)) });
    expect(abilityAvailability(s, 2).kiri).toBe(false);
    expect(playOptions(s, 2, [card(10, 0)], false)).toHaveLength(0);
    expect(playOptions(s, 2, [card(3, 0), card(3, 1)], false)).toHaveLength(1);
  });

  it('同じ数字の場に連番は足せず、階段の場に同じ数字は足せない', () => {
    const p = playState([[card(5, 1), card(5, 2), card(12, 0)], [card(4, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(p, 0, { type: 'play', cards: [card(5, 1), card(5, 2)] });
    expect(abilityAvailability(p, 1).overFesta).toBe(false);
    expect(applyAction(p, 1, { type: 'special', ability: 'overFesta', cards: [card(4, 0)] }).ok).toBe(false);

    const t = playState([[card(5, 1), card(6, 0), card(12, 0)], [card(5, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(t, 0, { type: 'play', cards: [card(5, 1), card(6, 0)] });
    expect(abilityAvailability(t, 1).overFesta).toBe(false);
    expect(applyAction(t, 1, { type: 'special', ability: 'overFesta', cards: [card(5, 0)] }).ok).toBe(false);
  });

  it('同じ数字のオーバーフェスタで上がってよい', () => {
    const s = playState([[card(7, 2), card(7, 3), card(12, 0)], [card(7, 0), card(7, 1)], [card(11, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(7, 2), card(7, 3)] });
    act(s, 1, { type: 'special', ability: 'overFesta' });
    expect(s.players[1]!.out).toBe(true);
    expect(s.field).toMatchObject({ kind: 'same', size: 4, strength: cardStar(card(7, 0)) });
  });

  it('ワイルド1枚の場・場が空・足せるカードがないときは使えない', () => {
    const w = playState([[card(4, 0), card(12, 0)], [card(0), card(1), card(6, 0)], [card(10, 0), card(11, 0)]], { turn: 1, field: WILD_SINGLE_FIELD });
    expect(abilityAvailability(w, 1).overFesta).toBe(false);
    expect(applyAction(w, 1, { type: 'special', ability: 'overFesta', cards: [card(0)] }).ok).toBe(false);

    const e = playState([[card(5, 0), card(6, 0)], [card(7, 0)], [card(8, 0)]]);
    expect(abilityAvailability(e, 0).overFesta).toBe(false);

    const n = playState([[card(5, 0), card(12, 0)], [card(6, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(n, 0, { type: 'play', cards: [card(5, 0)] });
    expect(abilityAvailability(n, 1).overFesta).toBe(false);
  });
});

describe('捨て札の山の見え方', () => {
  it('プレイヤーに見えるのは一番上の1枚と枚数だけ', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], DEFAULT_RULES, seededRng(3));
    const v = toPlayerView(s, 0);
    expect(v.discardTop).toBe(s.discard[s.discard.length - 1]);
    expect(v.discardCount).toBe(8);
    expect(v).not.toHaveProperty('discard');
  });

  it('手札構築のログに捨てたカードの中身を書かない。自分が置いたカードは覚えていて、ラウンドごとに忘れる', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], DEFAULT_RULES, seededRng(3));
    const p = s.players[s.turn]!;
    const d = p.hand.slice(0, 2);
    act(s, p.index, { type: 'build', discard: d, fromDiscard: 0 });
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
    const s = playState([[card(3)], [card(4, 0)], [card(12, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(3)] });
    act(s, 1, { type: 'pass' });
    act(s, 2, { type: 'pass' });
    // 流れたが P0 は上がり済み → P1 から
    expect(s.turn).toBe(1);
    act(s, 1, { type: 'play', cards: [card(4, 0)] });
    expect(s.phase).toBe('roundEnd');
    expect(s.lastRound).toMatchObject({ loser: 2, finishOrder: [0, 1], gameOver: false });
    expect(s.players[2]!.lives).toBe(1);
    expect(startNextRound(s, seededRng(2)).ok).toBe(true);
    expect(s.parent).toBe(2);
    expect(s.turn).toBe(2);
    expect(s.phase).toBe('build');
  });

  it('ライフが0になったらゲーム終了', () => {
    const s = playState([[card(3)], [card(4, 0)], [card(12, 0), card(12, 1)]]);
    s.players[2]!.lives = 1;
    act(s, 0, { type: 'play', cards: [card(3)] });
    act(s, 1, { type: 'pass' });
    act(s, 2, { type: 'pass' });
    act(s, 1, { type: 'play', cards: [card(4, 0)] });
    expect(s.phase).toBe('gameOver');
    expect(s.loser).toBe(2);
    expect(startNextRound(s).ok).toBe(false);
  });
});
