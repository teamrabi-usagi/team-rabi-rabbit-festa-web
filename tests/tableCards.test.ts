import { RS_RULES } from './legacyRules.js';
import { describe, expect, it } from 'vitest';
import { applyAction, createGame, startNextRound, type Action } from '../src/shared/game/engine.js';
import type { GameState } from '../src/shared/game/state.js';
import { toPlayerView } from '../src/shared/game/view.js';
import { cardFaceSvg, directionCardSvg, directionSide, setEightCutCard, specialCardSvg, summaryCardSvg } from '../src/client/ui/cardArt.js';
import { eightCutCardId } from '../src/shared/rules/cards.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

function act(s: GameState, p: number, a: Action): void {
  const r = applyAction(s, p, a, seededRng(7));
  if (!r.ok) throw new Error(`${r.code}: ${r.message}`);
}

/** プレイヤー p から見た強さの向きカードの面。 */
function sideFor(s: GameState, p = 0): 'front' | 'back' {
  return directionSide(toPlayerView(s, p).revolution);
}

describe('強さの向きカード', () => {
  // 絵（表＝小さいうさぎコンテスト・裏＝大きいうさぎコンテスト）は smallStrong.test.ts。ここは旧構成 rare-strong でも裏返りが同じことを確かめる。
  it('ゲームの最初のラウンドは表', () => {
    const s = createGame([{ name: 'A', isCpu: false }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }], undefined, seededRng(3));
    expect(sideFor(s)).toBe('front');
  });

  it('革命で裏返り、もう一度の革命で表に戻る（全員から同じ面に見える）', () => {
    const s = playState([[card(3, 0), card(10)], [card(8, 0), card(4, 0)], [card(2, 0), card(1, 0)]]);
    expect(sideFor(s)).toBe('front');
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'special', ability: 'revolution' });
    for (const p of [0, 1, 2]) expect(sideFor(s, p)).toBe('back');
    act(s, 1, { type: 'pass', draw: 'deck' });
    act(s, 2, { type: 'special', ability: 'revolution' });
    for (const p of [0, 1, 2]) expect(sideFor(s, p)).toBe('front');
  });

  it('革命中にラウンドが終わっても、次のラウンドの最初は表', () => {
    const s = playState([[card(3, 0), card(10)], [card(8, 0), card(4, 0)], [card(2, 0), card(1, 0)]]);
    act(s, 0, { type: 'play', cards: [card(3, 0)] });
    act(s, 1, { type: 'special', ability: 'revolution' });
    expect(sideFor(s)).toBe('back');
    s.phase = 'roundEnd';
    const r = startNextRound(s, seededRng(9));
    expect(r.ok).toBe(true);
    expect(s.phase).toBe('build');
    expect(sideFor(s)).toBe('front');
  });
});

describe('サマリーカード', () => {
  const text = (svg: string): string => [...svg.matchAll(/>([^<>]+)</g)].map((m) => m[1]).join('');

  it('表：特殊カードの4つの能力と共通の決まり（アイコンは特殊カードと同じ）', () => {
    const front = summaryCardSvg('front');
    const t = text(front);
    for (const w of ['8切り', '革命', 'ワイルド', 'オーバーフェスタ', '1人1回', 'どれで上がってもよい']) expect(t).toContain(w);
    // 8切りは手札の8と一緒に使う（前の「場が1枚出しなら何にでも」ではない）
    expect(t).toContain('手札の8を含む組と一緒に使う');
    expect(t).not.toContain('1枚出しなら何にでも');
    expect(t).toContain('小さい⇔大きいうさぎコンテスト');
    expect(t).toContain('1枚だけでは出せない');
    // 特殊カードと同じアイコン（8切りの赤い斜線・革命の矢印）
    expect(specialCardSvg()).toContain('M-8 7L8 -7');
    expect(front).toContain('M-8 7L8 -7');
    expect(front).toContain('M-5.5 -2a6 6 0 0 1 10 -3');
  });

  it('裏（既定）：手番でできること（フェスタは手札1枚ではできない）・ラビット8。8切りつきの8の項目はない', () => {
    const t = text(summaryCardSvg('back'));
    for (const w of ['出す', 'フェスタ', '特殊カード', 'パス：山札から1枚引く', 'ラビット8', '同じ数字8枚以上']) expect(t).toContain(w);
    // ラビット8は、手札ちょうど8枚の連番でもよい
    expect(t).toContain('ちょうど8枚の');
    expect(t).toContain('連番で、いつでも宣言して上がり');
    expect(t).not.toContain('8切りつきの8');
    // 捨て札拾いは既定でなし
    expect(t).not.toContain('捨て札拾い');
    expect(t).not.toContain('★64');
    expect(t).toContain('手札が1枚のときはできない');
    expect(t).toContain('フェスタでは上がれない');
    // 表の「どれで上がってもよい」と食い違わないよう、オーバーフェスタは上がれることも書く
    expect(t).toContain('オーバーフェスタは上がれる');
  });

  it("裏：設定で8切りつきの8を選んだときだけ、その項目（'weakest' は★64、'strongest' は★68）。★64の8の絵の印も同じ", () => {
    const plain = cardFaceSvg(card(8, 4));
    expect(plain).not.toContain('eight-cut-badge');
    try {
      setEightCutCard(eightCutCardId('weakest'));
      const t = text(summaryCardSvg('back'));
      expect(t).toContain('8切りつきの8');
      expect(t).toContain('一番弱い8（★64）');
      expect(cardFaceSvg(card(8, 4))).toContain('eight-cut-badge');
      setEightCutCard(eightCutCardId('strongest'));
      expect(text(summaryCardSvg('back'))).toContain('一番強い8（★68）');
    } finally {
      setEightCutCard(null);
    }
  });

  it('裏：捨て札拾い（takeField）がオンのときだけ、その項目。8切りつきの8と両方あっても、カードの中に収まる', () => {
    const on = summaryCardSvg('back', { takeField: true });
    expect(text(on)).toContain('捨て札拾い');
    expect(text(on)).toContain('直前の組を');
    expect(text(summaryCardSvg('back', { takeField: false }))).not.toContain('捨て札拾い');
    const bottom = (svg: string): number => Math.max(...[...svg.matchAll(/<rect x="6" y="([d.]+)" width="88" height="([d.]+)"/g)].map((m) => Number(m[1]) + Number(m[2])));
    expect(bottom(on)).toBeLessThanOrEqual(136);
    try {
      setEightCutCard(eightCutCardId('weakest'));
      const both = summaryCardSvg('back', { takeField: true });
      for (const w of ['ラビット8', '8切りつきの8', '捨て札拾い']) expect(text(both)).toContain(w);
      expect(bottom(both)).toBeLessThanOrEqual(136);
    } finally {
      setEightCutCard(null);
    }
  });
});
