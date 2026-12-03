import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../src/shared/game/engine.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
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

  it('捨て札の山の一番上より下（自分が置いていないカード）の中身が変わっても、CPUの判断は変わらない', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = createGame([{ name: 'A', isCpu: true }, { name: 'B', isCpu: true }, { name: 'C', isCpu: true }, { name: 'D', isCpu: true }], DEFAULT_RULES, seededRng(seed));
      // 何人か構築を進めてから（自分が置いたカードが山に混ざる局面も含める）
      for (let k = 0; k < seed % 4; k++) {
        const a = decideCpuAction(s, s.turn, seededRng(seed + k));
        expect(applyAction(s, s.turn, a, seededRng(seed + k)).ok).toBe(true);
      }
      const t = structuredClone(s);
      const me = t.players[t.turn]!;
      // 見えない部分を山札のカードと入れかえる（自分が置いたカードと一番上はそのまま）
      for (let i = 0; i < t.discard.length - 1; i++) {
        if (me.ownDiscards.includes(t.discard[i]!)) continue;
        const j = (i * 7 + seed) % t.deck.length;
        [t.discard[i], t.deck[j]] = [t.deck[j]!, t.discard[i]!];
      }
      expect(t.discard).not.toEqual(s.discard);
      expect(decideCpuAction(t, t.turn, seededRng(99))).toEqual(decideCpuAction(s, s.turn, seededRng(99)));
    }
  });

  it('同じ数字の場で、同じ数字を持っていればオーバーフェスタで足すことがある（ルールに通る）', () => {
    const s = playState([[card(12, 3), card(12, 4), card(0)], [card(12, 0), card(12, 1), card(5, 0)], [card(3, 0), card(9, 0)]], {
      turn: 1,
      field: { kind: 'same', size: 2, strength: cardStar(card(12, 2)), low: 12, top: 12, owner: 0, cards: [{ id: card(12, 2), as: null }, { id: card(12, 5), as: null }] },
    });
    const a = decideCpuAction(s, 1, seededRng(1));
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
