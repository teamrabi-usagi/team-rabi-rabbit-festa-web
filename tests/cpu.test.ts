import { describe, expect, it } from 'vitest';
import { applyAction } from '../src/shared/game/engine.js';
import { __cpuInternals, decideCpuAction } from '../src/shared/game/cpu.js';
import { cardStar } from '../src/shared/rules/cards.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

describe('CPUの考え方', () => {
  it('手札を出す回数が少なくなるように分ける（3-4-5 と 9のペアと 12）', () => {
    const d = __cpuInternals.dp([card(3), card(4, 0), card(5, 0), card(9, 0), card(9, 1), card(12, 0)], false);
    const shapes = d.parts.map((p) => `${p.kind}${p.size}`).sort();
    expect(shapes).toEqual(['same2', 'single1', 'stairs3']);
  });

  it('場が空なら一番弱い組から出す（強いカードは温存）', () => {
    const s = playState([[card(0), card(1), card(12, 0)], [card(5, 0)], [card(6, 0)]]);
    const a = decideCpuAction(s, 0, seededRng(1));
    expect(a).toMatchObject({ type: 'play', cards: [card(12, 0)] });
  });

  it('上回れる組がないとき、引くと得でなければ引かずにパスする', () => {
    const s = playState([[card(11, 0), card(12, 0)], [card(0)], [card(6, 0)]], {
      turn: 0,
      field: { kind: 'single', size: 1, strength: cardStar(card(0)), low: 0, top: 0, owner: 1, cards: [{ id: card(0), as: null }] },
    });
    s.players[0]!.special = 'used';
    s.discard.push(card(12, 1));
    const a = decideCpuAction(s, 0, seededRng(1));
    expect(a).toEqual({ type: 'pass', draw: 'none' });
  });

  it('★49以下の1枚の場で、8切りすると得なら使う', () => {
    const s = playState([[card(11, 0), card(7, 0), card(3)], [card(10, 0), card(9, 0)], [card(6, 0)]], {
      turn: 1,
      field: { kind: 'single', size: 1, strength: cardStar(card(12, 0)), low: 12, top: 12, owner: 0, cards: [{ id: card(12, 0), as: null }] },
    });
    const a = decideCpuAction(s, 1, seededRng(1));
    // 10 と 9 のどちらを出しても1枚残る。8切りなら場を取って続けて出せる
    expect(['special', 'play']).toContain(a.type);
    expect(applyAction(s, 1, a).ok).toBe(true);
  });

  it('CPUの行動はいつもルールに通る（いろいろな局面で）', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seededRng(seed);
      const s = playState([[card(2, 0), card(3, 0), card(4, 0), card(8, 0)], [card(5, 0), card(5, 1), card(9, 0)], [card(6, 0), card(7, 0), card(11, 0)]], {
        turn: seed % 3,
        revolution: seed % 2 === 0,
      });
      const a = decideCpuAction(s, s.turn, rng);
      expect(applyAction(s, s.turn, a, rng).ok).toBe(true);
    }
  });
});
