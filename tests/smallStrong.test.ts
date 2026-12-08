import { beforeEach, describe, expect, it } from 'vitest';
import { applyAction, canFesta, festaTargets, overFestaOptions, playOptions, rabbitEightMatch, type Action } from '../src/shared/game/engine.js';
import { decideCpuAction } from '../src/shared/game/cpu.js';
import { DECK_SIZE, cardNumber, cardStar, eightCutCardId, minStarOfNumber, setDeckLayout } from '../src/shared/rules/cards.js';
import { beats, interpretCombo } from '../src/shared/rules/combos.js';
import type { GameState } from '../src/shared/game/state.js';
import type { CardId } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { directionCardSvg, summaryCardSvg } from '../src/client/ui/cardArt.js';
import { playState } from './cardHelpers.js';
import { seededRng } from './rng.js';
import { runCpuGame, totalCards, yieldToEventLoop } from './simHelpers.js';

/**
 * 既定のカード構成 small-strong（2026-12-08 オーナー決定）：数字0〜12・枚数＝数字・★0〜★78。
 * ふだん（小さいうさぎコンテスト）は★が小さいほど強く、革命中（大きいうさぎコンテスト）は★が大きいほど強い。
 */

/** 数字 v のカードのうち、ふだん k 番目に強いカード（k=0 が★の一番小さいカード）。small-strong では ID = ★。 */
const c = (v: number, k = 0): CardId => {
  const id = minStarOfNumber(v) + k;
  if (cardNumber(id) !== v) throw new Error(`c(${v}, ${k}) does not exist`);
  return id;
};
const many = (v: number, n: number): CardId[] => Array.from({ length: n }, (_, k) => c(v, k));

function single(id: CardId, owner = 1) {
  const v = cardNumber(id);
  return { kind: 'single' as const, size: 1, strength: cardStar(id), low: v, top: v, owner, cards: [{ id, as: null }] };
}

function act(s: GameState, p: number, a: Action): void {
  const r = applyAction(s, p, a, seededRng(7));
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
}

beforeEach(() => setDeckLayout('small-strong'));

describe('強さ：0が最強、革命で逆', () => {
  it('ふだんは★が小さいほど強い：0（★0）はどの1枚にも勝ち、12はどの1枚にも負ける', () => {
    const zero = interpretCombo([c(0)], false)[0]!;
    const one = interpretCombo([c(1)], false)[0]!;
    const twelve = interpretCombo([c(12, 11)], false)[0]!;
    expect(zero.strength).toBe(0);
    expect(beats(zero, one, false)).toBe(true);
    expect(beats(one, zero, false)).toBe(false);
    expect(beats(one, twelve, false)).toBe(true);
    // 同じ数字なら★の小さいほうが強い
    expect(beats(interpretCombo([c(5, 0)], false)[0]!, interpretCombo([c(5, 1)], false)[0]!, false)).toBe(true);
  });

  it('組の強さは一番強いカード（★の最小）：0-1-2 の階段は★0、5のペアは2枚のうち小さい★', () => {
    expect(interpretCombo([c(0), c(1), c(2, 1)], false)[0]).toMatchObject({ kind: 'stairs', low: 0, top: 2, strength: 0 });
    expect(interpretCombo([c(5, 3), c(5, 1)], false)[0]).toMatchObject({ kind: 'same', strength: cardStar(c(5, 1)) });
    // 2のペア（★2・★3）は3のペアより強い
    const p2 = interpretCombo([c(2, 0), c(2, 1)], false)[0]!;
    const p3 = interpretCombo([c(3, 0), c(3, 1)], false)[0]!;
    expect(beats(p2, p3, false)).toBe(true);
    expect(beats(p3, p2, false)).toBe(false);
  });

  it('革命中（大きいうさぎコンテスト）は★が大きいほど強い：12が0に勝つ', () => {
    const zero = interpretCombo([c(0)], false)[0]!;
    const twelve = interpretCombo([c(12)], false)[0]!;
    expect(beats(twelve, zero, true)).toBe(true);
    expect(beats(zero, twelve, true)).toBe(false);
  });

  it('場に合わせて出せるのは、今の向きでより強い組だけ（エンジン）', () => {
    const s = playState([[c(3, 1)], [c(3, 0), c(3, 2), c(9)], [c(10)]], { turn: 1, field: single(c(3, 1), 0) });
    expect(playOptions(s, 1, [c(3, 0)], false)).toHaveLength(1);
    expect(playOptions(s, 1, [c(3, 2)], false)).toHaveLength(0);
    expect(playOptions(s, 1, [c(9)], false)).toHaveLength(0);
    s.revolution = true;
    expect(playOptions(s, 1, [c(9)], false)).toHaveLength(1);
    expect(playOptions(s, 1, [c(3, 0)], false)).toHaveLength(0);
  });

  it('革命を使うと「大きいうさぎコンテスト！」、もう一度で「小さいうさぎコンテスト！」に戻る', () => {
    const s = playState([[c(6), c(10)], [c(8), c(4)], [c(2), c(1)]]);
    act(s, 0, { type: 'play', cards: [c(6)] });
    act(s, 1, { type: 'special', ability: 'revolution' });
    expect(s.revolution).toBe(true);
    expect(s.log.at(-1)!.text).toContain('大きいうさぎコンテスト！');
    act(s, 1, { type: 'play', cards: [c(8)] });
    act(s, 1, { type: 'takeField', take: false });
    act(s, 2, { type: 'special', ability: 'revolution' });
    expect(s.revolution).toBe(false);
    expect(s.log.at(-1)!.text).toContain('小さいうさぎコンテスト！');
  });
});

describe('フェスタの向き（場が強くならなくても足してよい）', () => {
  it('1枚出しの5には4・6（連番・どちらの端にも）か、同じ数字の5（★に関係なく）を足せる。3・7は足せない', () => {
    const s = playState([[c(4, 2), c(5, 0), c(5, 4), c(6), c(3), c(7), c(11)], [c(9)], [c(10)]], { turn: 0, field: single(c(5, 2)) });
    expect(festaTargets(s)).toEqual([4, 5, 6]);
    for (const id of [c(4, 2), c(5, 0), c(5, 4), c(6)]) expect(canFesta(s, 0, id)).toBe(true);
    for (const id of [c(3), c(7), c(11)]) expect(canFesta(s, 0, id)).toBe(false);
    act(s, 0, { type: 'festa', card: c(4, 2) });
    expect(s.field).toMatchObject({ kind: 'stairs', low: 4, top: 5, size: 2, strength: Math.min(cardStar(c(4, 2)), cardStar(c(5, 2))), owner: 0 });
    // 場の並びは数字の小さい順（足した4が先頭）
    expect(s.field!.cards.map((x) => x.id)).toEqual([c(4, 2), c(5, 2)]);
  });

  it('場が弱くなる向き（数字の大きい側）にも足せる。強さは足したカードを含めた★の最小なので、弱いカードを足しても変わらない', () => {
    const field = { kind: 'stairs' as const, size: 2, strength: cardStar(c(5)), low: 5, top: 6, owner: 1, cards: [{ id: c(5), as: null }, { id: c(6), as: null }] };
    const s = playState([[c(4), c(7), c(11)], [c(9)], [c(10)]], { turn: 0, field: structuredClone(field) });
    expect(festaTargets(s)).toEqual([4, 7]);
    expect(cardStar(c(7))).toBeGreaterThan(cardStar(c(5)));
    act(s, 0, { type: 'festa', card: c(7) });
    expect(s.field).toMatchObject({ kind: 'stairs', low: 5, top: 7, size: 3, strength: cardStar(c(5)), owner: 0 });
    expect(s.field!.cards.map((x) => x.id)).toEqual([c(5), c(6), c(7)]);
  });

  it('ペアの場には、★が場より大きい（弱い）同じ数字も小さい（強い）同じ数字も足せる。強さは★の最小で計算し直す', () => {
    const field = { kind: 'same' as const, size: 2, strength: cardStar(c(7, 2)), low: 7, top: 7, owner: 1, cards: [{ id: c(7, 2), as: null }, { id: c(7, 5), as: null }] };
    const stars = [c(7, 0), c(7, 6)].map(cardStar);
    const weak = stars[0]! > stars[1]! ? c(7, 0) : c(7, 6);
    const strong = weak === c(7, 0) ? c(7, 6) : c(7, 0);
    expect(cardStar(weak)).toBeGreaterThan(field.strength);
    expect(cardStar(strong)).toBeLessThan(field.strength);

    const s = playState([[weak, strong, c(9)], [c(9, 1)], [c(10)]], { turn: 0, field: structuredClone(field) });
    expect(canFesta(s, 0, weak)).toBe(true);
    act(s, 0, { type: 'festa', card: weak });
    expect(s.field).toMatchObject({ kind: 'same', size: 3, strength: field.strength });

    const t = playState([[weak, strong, c(9)], [c(9, 1)], [c(10)]], { turn: 0, field: structuredClone(field) });
    act(t, 0, { type: 'festa', card: strong });
    expect(t.field).toMatchObject({ kind: 'same', size: 3, strength: cardStar(strong) });
  });

  it('革命中も同じ：どちらの端にも足せる。強さの計算も変わらない（組の★の最小）', () => {
    const field = { kind: 'stairs' as const, size: 2, strength: cardStar(c(5)), low: 5, top: 6, owner: 1, cards: [{ id: c(5), as: null }, { id: c(6), as: null }] };
    const s = playState([[c(4), c(7), c(11)], [c(9)], [c(10)]], { turn: 0, revolution: true, field: structuredClone(field) });
    expect(festaTargets(s)).toEqual([4, 7]);
    expect(canFesta(s, 0, c(4))).toBe(true);
    expect(canFesta(s, 0, c(7))).toBe(true);
    act(s, 0, { type: 'festa', card: c(4) });
    expect(s.field).toMatchObject({ low: 4, top: 6, strength: Math.min(cardStar(c(4)), cardStar(c(5))) });
  });

  it('オーバーフェスタ：8-9 に 7・6・5（下へ）か 10・11（上へ）を連番で何枚でも。強さは★の最小', () => {
    const field = { kind: 'stairs' as const, size: 2, strength: cardStar(c(8, 4)), low: 8, top: 9, owner: 1, cards: [{ id: c(8, 4), as: null }, { id: c(9, 0), as: null }] };
    const hand = [c(7, 3), c(6, 1), c(5, 2), c(10, 1), c(11, 2), c(3), c(2)];
    const s = playState([hand, [c(11)], [c(10)]], { turn: 0, field: structuredClone(field) });
    const of = overFestaOptions(s, s.players[0]!)!;
    expect(of.runDown).toEqual([c(7, 3), c(6, 1), c(5, 2)]);
    expect(of.runUp).toEqual([c(10, 1), c(11, 2)]);
    expect(of.same).toEqual([]);
    act(s, 0, { type: 'special', ability: 'overFesta', cards: of.runDown });
    expect(s.field).toMatchObject({ kind: 'stairs', low: 5, top: 9, size: 5, strength: Math.min(field.strength, ...of.runDown.map(cardStar)) });
    expect(s.field!.cards.map((x) => cardNumber(x.id!))).toEqual([5, 6, 7, 8, 9]);

    // 上へ（弱くなる向き）足しても場の強さは変わらない
    const t = playState([hand, [c(11)], [c(10)]], { turn: 0, field: structuredClone(field) });
    act(t, 0, { type: 'special', ability: 'overFesta', cards: [c(10, 1), c(11, 2)] });
    expect(t.field).toMatchObject({ kind: 'stairs', low: 8, top: 11, size: 4, strength: field.strength });
    expect(t.field!.cards.map((x) => cardNumber(x.id!))).toEqual([8, 9, 10, 11]);
  });

  it('オーバーフェスタの連番は、各数字のふだん一番弱いカード（★の一番大きいカード）を使う', () => {
    const s = playState([[c(4, 0), c(4, 3), c(6, 0), c(6, 2), c(12)], [c(11)], [c(10)]], { turn: 0, field: single(c(5, 2)) });
    const weakest = (x: number, y: number) => (cardStar(x) > cardStar(y) ? x : y);
    const of = overFestaOptions(s, s.players[0]!)!;
    expect(of.runDown).toEqual([weakest(c(4, 0), c(4, 3))]);
    expect(of.runUp).toEqual([weakest(c(6, 0), c(6, 2))]);
  });
});

describe('ワイルド：組の一番強い数字（一番小さい数字）の代わりにはなれない', () => {
  it('5+ワイルドは 5のペア／5-6の階段（ワイルドが6）。4-5（ワイルドが一番強い4）にはなれない', () => {
    const r = interpretCombo([c(5)], true);
    expect(r.map((x) => `${x.kind}:${x.low}-${x.top}:${x.wildAs}`).sort()).toEqual(['same:5-5:5', 'stairs:5-6:6']);
  });

  it('5-6+ワイルド → 5-6-7 のみ（4の代わりにはならない）。5-7+ワイルド → 5-6-7（ワイルドが6）', () => {
    expect(interpretCombo([c(5), c(6)], true).map((x) => `${x.low}-${x.top}:${x.wildAs}`)).toEqual(['5-7:7']);
    expect(interpretCombo([c(5), c(7)], true).map((x) => `${x.low}-${x.top}:${x.wildAs}`)).toEqual(['5-7:6']);
  });

  it('12+ワイルドは13がないので階段にならない（ペアだけ）。強さはワイルド以外の★', () => {
    const r = interpretCombo([c(12, 3)], true);
    expect(r).toEqual([expect.objectContaining({ kind: 'same', strength: cardStar(c(12, 3)) })]);
  });

  it('ワイルド1枚だけでは出せない', () => {
    expect(interpretCombo([], true)).toEqual([]);
  });

  it('CPUは一番小さい数字の代わりにワイルドを使わない（出した組はどれもルールに通る）', () => {
    const s = playState([[c(5), c(7), c(9), c(11)], [c(10)], [c(12)]], { turn: 0 });
    const a = decideCpuAction(s, 0, seededRng(3));
    expect(applyAction(s, 0, a, seededRng(3)).ok).toBe(true);
  });
});

describe('ラビット8・8切り・場のカードを手札に加える', () => {
  it('同じ数字8枚：8〜12が対象。9が8枚でそろう', () => {
    for (const v of [8, 9, 10, 11, 12]) {
      const s = playState([[...many(v, 8), c(3)], [c(1)], [c(2)]]);
      expect(rabbitEightMatch(s, 0)).toEqual({ kind: 'same', low: v, top: v, wild: false, wildAs: null });
    }
  });

  it('7は7枚しかないので、手元の特殊カード（ワイルド）を1枚分に数えたときだけ。6以下はワイルドを入れても届かない', () => {
    const s = playState([[...many(7, 7)], [...many(6, 6), c(1)], [c(2)]]);
    expect(rabbitEightMatch(s, 0)).toEqual({ kind: 'same', low: 7, top: 7, wild: true, wildAs: 7 });
    expect(rabbitEightMatch(s, 1)).toBeNull();
    const t = playState([[...many(7, 7)], [c(1)], [c(2)]], { rules: { rabbitEightWild: false } });
    expect(rabbitEightMatch(t, 0)).toBeNull();
  });

  it('8切り：特殊カードを8を含む組と一緒に使うと、場を流して続けて出す', () => {
    const s = playState([[c(8, 7), c(3), c(4)], [c(9), c(10)], [c(11), c(12)]], { turn: 0, field: single(c(10, 0)) });
    act(s, 0, { type: 'play', cards: [c(8, 7)], kiri: true });
    act(s, 0, { type: 'takeField', take: false });
    expect(s.field).toBeNull();
    expect(s.turn).toBe(0);
  });

  it('場を上回って出したら、直前の組（より弱い組）を手札に加えられる', () => {
    const s = playState([[c(2), c(9)], [c(11)], [c(12)]], { turn: 0, field: single(c(6, 3)) });
    act(s, 0, { type: 'play', cards: [c(2)] });
    expect(s.pendingTake).toEqual([c(6, 3)]);
    act(s, 0, { type: 'takeField', take: true });
    expect(s.players[0]!.hand).toContain(c(6, 3));
  });

  it("8切りつきの8（オプション）：'weakest' は★36、'strongest' は★29", () => {
    expect(cardStar(eightCutCardId('weakest')!)).toBe(36);
    expect(cardStar(eightCutCardId('strongest')!)).toBe(29);
  });
});

describe('CPUの評価', () => {
  it('場が空なら一番弱い組（数字の大きいカード）から出し、0は温存する', () => {
    const s = playState([[c(0), c(12, 5), c(6, 2)], [c(10)], [c(11)]], { turn: 0 });
    s.players[0]!.special = 'used';
    expect(decideCpuAction(s, 0, seededRng(1))).toMatchObject({ type: 'play', cards: [c(12, 5)] });
  });

  it('革命中は一番弱い組（数字の小さいカード）から出す', () => {
    const s = playState([[c(0), c(12, 5), c(6, 2)], [c(10)], [c(11)]], { turn: 0, revolution: true });
    s.players[0]!.special = 'used';
    expect(decideCpuAction(s, 0, seededRng(1))).toMatchObject({ type: 'play', cards: [c(0)] });
  });
});

describe('強さの向きカード（表＝小さいうさぎコンテスト！・裏＝大きいうさぎコンテスト！）', () => {
  const stars = (svg: string): number[] => [...svg.matchAll(/class="dir-star"[^>]*>(\d+)</g)].map((m) => Number(m[1]));
  const text = (svg: string): string => [...svg.matchAll(/>([^<>]+)</g)].map((m) => m[1]).join('');

  it('表：左に★78（よわい）・右に★0（つよい）。小さいうさぎが王冠をかぶる', () => {
    const front = directionCardSvg('front');
    expect(front).toContain('direction-front');
    expect(stars(front)).toEqual([DECK_SIZE - 1, 0]);
    expect(text(front)).toContain('小さいうさぎ');
    expect(text(front)).toContain('コンテスト！');
    expect(text(front)).toContain('★が小さいほど強い');
    // 王冠は強い側（右）の小さいうさぎ（scale が小さい）
    expect(front).toMatch(/class="dir-rabbit crowned" transform="translate\(79 [\d.]+\) scale\(0\.6/);
    expect(front).toMatch(/class="dir-rabbit" transform="translate\(21 [\d.]+\) scale\(1\.0/);
  });

  it('裏：左に★0・右に★78。大きいうさぎが王冠をかぶる。表と色が大きく違う', () => {
    const back = directionCardSvg('back');
    const front = directionCardSvg('front');
    expect(stars(back)).toEqual([0, DECK_SIZE - 1]);
    expect(text(back)).toContain('大きいうさぎ');
    expect(text(back)).toContain('★が大きいほど強い');
    expect(back).toMatch(/class="dir-rabbit crowned" transform="translate\(78 [\d.]+\) scale\(1\.1/);
    const colors = (svg: string) => [...svg.matchAll(/stop-color="([^"]+)"/g)].map((m) => m[1]);
    expect(colors(back).some((col) => colors(front).includes(col))).toBe(false);
  });

  it('サマリーカード：革命は「小さい⇔大きいうさぎコンテスト」を入れかえる。ワイルドは一番強い数字の代わり不可', () => {
    const t = text(summaryCardSvg('front'));
    expect(t).toContain('小さい⇔大きいうさぎコンテスト');
    expect(t).toContain('組の一番強い数字の代わりは');
  });
});

describe('CPUだけのゲーム（既定の small-strong）', () => {
  it('3・4・5人で最後まで終わる（各5ゲーム。カードは79枚のまま）', async () => {
    expect(DEFAULT_RULES.deckLayout ?? 'small-strong').toBe('small-strong');
    for (const n of [3, 4, 5]) {
      for (let seed = 1; seed <= 5; seed++) {
        const { state } = runCpuGame(n, seed * 101 + n, DEFAULT_RULES);
        expect(state.phase).toBe('gameOver');
        expect(totalCards(state)).toBe(79);
        await yieldToEventLoop();
      }
    }
  });
});
