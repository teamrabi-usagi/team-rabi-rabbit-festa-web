import { describe, expect, it } from 'vitest';
import {
  abilityAvailability,
  applyAction,
  canFesta,
  canPass,
  createGame,
  playOptions,
  startNextRound,
} from '../src/shared/game/engine.js';
import { cardNumber, cardStar } from '../src/shared/rules/cards.js';
import type { GameState } from '../src/shared/game/state.js';
import type { CardId } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

function singleField(id: CardId, owner: number) {
  const v = cardNumber(id);
  return { kind: 'single' as const, size: 1, strength: cardStar(id), low: v, top: v, owner, cards: [{ id, as: null }] };
}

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
  it('1枚出しの5に6を足して5-6の階段。強さは変わらず、足した人が最後に出した人', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(6, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0)] });
    expect(canFesta(s, 1, card(6, 0))).toBe(true);
    expect(canFesta(s, 1, card(9, 0))).toBe(false);
    act(s, 1, { type: 'festa', card: card(6, 0) });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 2, low: 5, top: 6, strength: cardStar(card(5, 0)), owner: 1 });
    act(s, 2, { type: 'pass' });
    act(s, 0, { type: 'pass' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
  });

  it('5-6に7を足して5-6-7。3枚の場には足せない（festaMaxField=3）', () => {
    const s = playState([[card(5, 0), card(6, 0), card(12, 0)], [card(7, 0), card(9, 0)], [card(8, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0), card(6, 0)] });
    act(s, 1, { type: 'festa', card: card(7, 0) });
    expect(s.field).toMatchObject({ size: 3, top: 7 });
    expect(canFesta(s, 2, card(8, 0))).toBe(false);
  });

  it('festaMaxField=4 なら3枚の場にも足せる', () => {
    const s = playState([[card(5, 0), card(6, 0), card(7, 0), card(12, 0)], [card(8, 0), card(9, 0)], [card(10, 0), card(11, 0)]], { rules: { festaMaxField: 4 } });
    act(s, 0, { type: 'play', cards: [card(5, 0), card(6, 0), card(7, 0)] });
    expect(canFesta(s, 1, card(8, 0))).toBe(true);
  });

  it('手札が1枚のときはフェスタできない（フェスタで上がれない）', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(6, 0)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0)] });
    expect(canFesta(s, 1, card(6, 0))).toBe(false);
  });

  it('同じ数字の場、ワイルド1枚の場には足せない', () => {
    const s = playState([[card(5, 0), card(5, 1), card(12, 0)], [card(6, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0), card(5, 1)] });
    expect(canFesta(s, 1, card(6, 0))).toBe(false);

    const w = playState([[card(4, 0), card(12, 0)], [card(6, 0), card(9, 0)], [card(10, 0), card(11, 0)]]);
    act(w, 0, { type: 'play', cards: [], wild: true });
    expect(w.field?.low).toBeNull();
    for (const id of [card(6, 0), card(9, 0)]) expect(canFesta(w, 1, id)).toBe(false);
  });
});

describe('特殊カード', () => {
  it('8切り：場が1枚出しで★49以下なら使える。場を流して使った人が次を出す', () => {
    const s = playState([[card(10, 0), card(12, 0)], [card(8, 1), card(9, 0)], [card(10, 1), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(10, 0)] });
    expect(abilityAvailability(s, 1).kiri).toBe(true);
    act(s, 1, { type: 'special', ability: 'kiri' });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(1);
    expect(s.players[1]!.special).toBe('used');
  });

  it('8切り：★50以上の1枚、階段の場には使えない', () => {
    const s = playState([[card(8, 0), card(12, 0)], [card(3), card(9, 0)], [card(10, 1), card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(8, 0)] }); // ★50
    expect(abilityAvailability(s, 1).kiri).toBe(false);
    const t = playState([[card(10, 0), card(11, 1), card(12, 0)], [card(3), card(9, 0)], [card(10, 1), card(11, 0)]]);
    act(t, 0, { type: 'play', cards: [card(10, 0), card(11, 1)] });
    expect(abilityAvailability(t, 1).kiri).toBe(false);
  });

  it("kiriRule='any' ならどの場にも使える", () => {
    const t = playState([[card(10, 0), card(11, 1), card(12, 0)], [card(3), card(9, 0)], [card(10, 1), card(11, 0)]], { rules: { kiriRule: 'any' } });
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

  it('ワイルドで階段の解釈を選べる（4-5 か 5-6）', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(9, 0)], [card(11, 0)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0)], wild: true, kind: 'stairs', wildAs: 4 });
    expect(s.field).toMatchObject({ kind: 'stairs', low: 4, top: 5 });
  });

  it('ダブルフェスタ：場が1枚のとき次と次の次を足して3枚の階段。これで上がってよい', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(6, 0), card(7, 0)], [card(11, 0), card(12, 1)]]);
    act(s, 0, { type: 'play', cards: [card(5, 0)] });
    expect(abilityAvailability(s, 1).doubleFesta).toBe(true);
    act(s, 1, { type: 'special', ability: 'doubleFesta' });
    expect(s.field).toMatchObject({ kind: 'stairs', size: 3, low: 5, top: 7, strength: cardStar(card(5, 0)), owner: 1 });
    expect(s.players[1]!.out).toBe(true);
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
    expect(abilityAvailability(s, 1)).toEqual({ kiri: false, revolution: true, wild: false, doubleFesta: false });
    expect(applyAction(s, 1, { type: 'special', ability: 'kiri' }).ok).toBe(false);
  });

  it('specialInHand=true なら特殊カードを使い切らないと上がれない', () => {
    const s = playState([[card(5, 0), card(12, 0)], [card(9, 0)], [card(11, 0), card(12, 1)]], { rules: { specialInHand: true } });
    act(s, 0, { type: 'play', cards: [card(12, 0)] });
    act(s, 1, { type: 'play', cards: [card(9, 0)] });
    expect(s.players[1]!.out).toBe(false);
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
