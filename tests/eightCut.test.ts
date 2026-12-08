import { RS_RULES } from './legacyRules.js';
import { describe, expect, it } from 'vitest';
import { applyAction, playOptions } from '../src/shared/game/engine.js';
import { decideCpuAction } from '../src/shared/game/cpu.js';
import type { GameState } from '../src/shared/game/state.js';
import { cardStar, eightCutCardId } from '../src/shared/rules/cards.js';
import type { CardId, EightCutRule } from '../src/shared/types.js';
import { normalizeRules } from '../src/shared/types.js';
import { card, playState } from './cardHelpers.js';
import { runCpuGame, yieldToEventLoop } from './simHelpers.js';
import { seededRng } from './rng.js';

function act(state: GameState, p: number, action: Parameters<typeof applyAction>[2]) {
  const r = applyAction(state, p, action, seededRng(9));
  expect(r).toEqual({ ok: true });
}

describe('8切りつきの8（eightCutCard）', () => {
  it("既定はなし（'off'）。'weakest' は8の中で一番弱いカード（★64）、'strongest' は★68", () => {
    expect(RS_RULES.eightCutCard).toBe('off');
    expect(cardStar(eightCutCardId('weakest')!)).toBe(64);
    expect(cardStar(eightCutCardId('strongest')!)).toBe(68);
    expect(eightCutCardId('off')).toBeNull();
    expect(normalizeRules({ eightCutCard: 'strongest' }).eightCutCard).toBe('strongest');
    expect(normalizeRules({ eightCutCard: 'bogus' }).eightCutCard).toBe('off');
    expect(normalizeRules({ eightCutCard: 'weakest' }).eightCutCard).toBe('weakest');
  });

  // 両方の設定で同じことを確かめる（cut が8切りつきの8、other はほかの8）
  const cases: [EightCutRule, CardId, CardId][] = [
    ['weakest', card(8, 4), card(8, 0)],
    ['strongest', card(8, 0), card(8, 4)],
  ];
  for (const [rule, cut, other] of cases) {
    const rules = { eightCutCard: rule };
    describe(`eightCutCard='${rule}'（★${cardStar(cut)}）`, () => {
      it('1枚出しで切り出すと場が流れ、同じ人が続けて何もない場から出す', () => {
        const s = playState([[cut, card(2, 0), card(3, 0)], [card(9, 0), card(1, 0)], [card(7, 0), card(1, 1)]], { rules });
        act(s, 0, { type: 'play', cards: [cut] });
        expect(s.field).toBeNull();
        expect(s.turn).toBe(0);
        expect(s.discard.at(-1)).toBe(cut);
        expect(s.log.at(-1)!.text).toContain('8切りつきの8で8切り');
        act(s, 0, { type: 'play', cards: [card(2, 0)] });
        expect(s.turn).toBe(1);
      });

      it('1枚出しの場を上回って出すと、手札に加えるかを選んでから場が流れ、同じ人が続けて出す', () => {
        const s = playState([[card(3, 0), card(9, 0)], [cut, card(1, 0), card(2, 0)], [card(7, 0), card(1, 1)]], { rules: { ...rules, takeField: true } });
        act(s, 0, { type: 'play', cards: [card(3, 0)] });
        act(s, 1, { type: 'play', cards: [cut] });
        // takeField の選択は8切りの前
        expect(s.pendingTake).toEqual([card(3, 0)]);
        expect(s.field).not.toBeNull();
        act(s, 1, { type: 'takeField', take: true });
        expect(s.players[1]!.hand).toContain(card(3, 0));
        expect(s.field).toBeNull();
        expect(s.turn).toBe(1);
        expect(s.discard.at(-1)).toBe(cut);
        expect(s.discard).not.toContain(card(3, 0));
      });

      it('ペアや階段の一部として出しても8切りが発動する', () => {
        const pair = playState([[card(6, 0), card(6, 1), card(1, 0)], [cut, other, card(2, 0)], [card(7, 0), card(1, 1)]], { rules: { ...rules, takeField: false } });
        act(pair, 0, { type: 'play', cards: [card(6, 0), card(6, 1)] });
        act(pair, 1, { type: 'play', cards: [cut, other] });
        expect(pair.field).toBeNull();
        expect(pair.turn).toBe(1);

        const stairs = playState([[cut, card(9, 0), card(1, 0)], [card(2, 0), card(3, 0)], [card(4, 0), card(1, 1)]], { rules });
        act(stairs, 0, { type: 'play', cards: [cut, card(9, 0)] });
        expect(stairs.field).toBeNull();
        expect(stairs.turn).toBe(0);
        expect(stairs.discard.slice(-2)).toEqual([cut, card(9, 0)]);
      });

      it('場を上回れないときは出せない（ふつうの8と同じ★で比べる）', () => {
        const s = playState([[card(9, 0), card(1, 0)], [cut, card(2, 0)], [card(7, 0), card(1, 1)]], { rules });
        act(s, 0, { type: 'play', cards: [card(9, 0)] });
        expect(playOptions(s, 1, [cut], false)).toEqual([]);
        expect(applyAction(s, 1, { type: 'play', cards: [cut] }).ok).toBe(false);
        // 革命中は★が低いほど強いので、9 の上に出せて8切りが発動する
        const r = playState([[card(9, 0), card(1, 0)], [cut, card(2, 0)], [card(7, 0), card(1, 1)]], { rules: { ...rules, takeField: false }, revolution: true });
        act(r, 0, { type: 'play', cards: [card(9, 0)] });
        act(r, 1, { type: 'play', cards: [cut] });
        expect(r.field).toBeNull();
        expect(r.turn).toBe(1);
      });

      it('ほかの8では発動しない。フェスタで足しても発動しない', () => {
        const s = playState([[card(3, 0), card(9, 0)], [other, card(1, 0)], [card(7, 0), card(1, 1)]], { rules: { ...rules, takeField: false } });
        act(s, 0, { type: 'play', cards: [card(3, 0)] });
        act(s, 1, { type: 'play', cards: [other] });
        expect(s.field).not.toBeNull();
        expect(s.turn).toBe(2);

        const f = playState([[card(7, 0), card(9, 0)], [cut, card(1, 0)], [card(2, 0), card(1, 1)]], { rules });
        act(f, 0, { type: 'play', cards: [card(7, 0)] });
        act(f, 1, { type: 'festa', card: cut });
        expect(f.field).not.toBeNull();
        expect(f.field!.size).toBe(2);
        expect(f.turn).toBe(2);
      });

      it('出して手札が0枚になったら上がり。場は流れ、次の人から', () => {
        const s = playState([[card(3, 0), card(9, 0)], [cut], [card(7, 0), card(1, 1)]], { rules });
        act(s, 0, { type: 'play', cards: [card(3, 0)] });
        act(s, 1, { type: 'play', cards: [cut] });
        expect(s.players[1]!.out).toBe(true);
        expect(s.field).toBeNull();
        expect(s.turn).toBe(2);
      });

      it('CPUは8切りつきの8で場を取り返す', () => {
        // 手札は 8 と 12・13。場の 5 を 8 で上回って流し、続けて出す
        const s = playState([[card(5, 0), card(1, 0)], [cut, card(12, 0), card(13, 0)], [card(7, 0), card(1, 1)]], { rules: { ...rules, takeField: false } });
        s.players[1]!.special = 'used';
        act(s, 0, { type: 'play', cards: [card(5, 0)] });
        expect(decideCpuAction(s, 1, seededRng(1))).toMatchObject({ type: 'play', cards: [cut] });
      });
    });
  }

  it("'off' なら8はどれも8切りにならない", () => {
    const s = playState([[card(8, 4), card(2, 0)], [card(9, 0), card(1, 0)], [card(7, 0), card(1, 1)]], { rules: { eightCutCard: 'off' } });
    act(s, 0, { type: 'play', cards: [card(8, 4)] });
    expect(s.field).not.toBeNull();
    expect(s.turn).toBe(1);
  });
});

describe("CPUだけで最後まで遊ぶ（eightCutCard='strongest'）", () => {
  for (const n of [3, 4, 5]) {
    it(`${n}人・100ゲームが止まらずに終わり、8切りつきの8が使われる`, async () => {
      let cuts = 0;
      for (let seed = 1; seed <= 100; seed++) {
        await yieldToEventLoop();
        const { state, stats } = runCpuGame(n, seed * 7919 + n, { ...RS_RULES, eightCutCard: 'strongest' });
        expect(state.phase).toBe('gameOver');
        cuts += stats.eightCut;
      }
      expect(cuts).toBeGreaterThan(0);
    }, 120_000);
  }
});
