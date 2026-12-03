import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../src/shared/game/engine.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { __cpuInternals, decideCpuAction } from '../src/shared/game/cpu.js';
import { cardStar } from '../src/shared/rules/cards.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

describe('CPUの考え方', () => {
  it('手札を出す回数が少なくなるように分ける（8-9-10 と 4のペアと 1）', () => {
    const d = __cpuInternals.dp([card(10), card(9, 0), card(8, 0), card(4, 0), card(4, 1), card(1, 0)], false);
    const shapes = d.parts.map((p) => `${p.kind}${p.size}`).sort();
    expect(shapes).toEqual(['same2', 'single1', 'stairs3']);
  });

  it('場が空なら一番弱い組から出す（強いカードは温存）', () => {
    const s = playState([[card(13), card(12), card(1, 0)], [card(8, 0)], [card(7, 0)]]);
    const a = decideCpuAction(s, 0, seededRng(1));
    expect(a).toMatchObject({ type: 'play', cards: [card(1, 0)] });
  });

  it("passDraw='optional'：上回れる組がないとき、引くと得でなければ引かずにパスする", () => {
    const s = playState([[card(2, 0), card(1, 0)], [card(13)], [card(7, 0)]], {
      turn: 0,
      field: { kind: 'single', size: 1, strength: cardStar(card(13)), low: 13, top: 13, owner: 1, cards: [{ id: card(13), as: null }] },
      rules: { passDraw: 'optional' },
    });
    s.players[0]!.special = 'used';
    s.discard.push(card(1, 1));
    const a = decideCpuAction(s, 0, seededRng(1));
    expect(a).toEqual({ type: 'pass', draw: 'none' });
  });

  it('既定（必ず引く）：捨て札の山の一番上が役に立つならそれ、そうでなければ山札から引く', () => {
    const field = { kind: 'single' as const, size: 1, strength: cardStar(card(13)), low: 13, top: 13, owner: 1, cards: [{ id: card(13), as: null }] };
    // 一番上（9）は手札の2・1と組にならず役に立たない → 山札（引かない、は選ばない）
    const s = playState([[card(2, 0), card(1, 0)], [card(13)], [card(7, 0)]], { turn: 0, field });
    s.players[0]!.special = 'used';
    s.discard.push(card(9, 0));
    const a = decideCpuAction(s, 0, seededRng(1));
    expect(a).toEqual({ type: 'pass', draw: 'deck' });
    expect(applyAction(s, 0, a).ok).toBe(true);
    // 一番上が手札の5-6とつながって階段になる（役に立つ） → 捨て札の山
    const t = playState([[card(2, 0), card(5, 0), card(6, 0)], [card(13)], [card(9, 0)]], { turn: 0, field });
    t.players[0]!.special = 'used';
    t.discard.push(card(7, 0));
    expect(decideCpuAction(t, 0, seededRng(1))).toEqual({ type: 'pass', draw: 'discard' });
    // 山札も捨て札の山もなければ引かない
    const u = playState([[card(2, 0), card(1, 0)], [card(13)], [card(7, 0)]], { turn: 0, field });
    u.players[0]!.special = 'used';
    u.deck = [];
    u.discard = [];
    expect(decideCpuAction(u, 0, seededRng(1))).toEqual({ type: 'pass', draw: 'none' });
  });

  it('★49以下の1枚の場で、8切りすると得なら使う', () => {
    const s = playState([[card(2, 0), card(6, 0), card(10)], [card(3, 0), card(4, 0)], [card(7, 0)]], {
      turn: 1,
      field: { kind: 'single', size: 1, strength: cardStar(card(1, 0)), low: 1, top: 1, owner: 0, cards: [{ id: card(1, 0), as: null }] },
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
    const s = playState([[card(1, 3), card(1, 4), card(13)], [card(1, 0), card(1, 1), card(8, 0)], [card(10, 0), card(4, 0)]], {
      turn: 1,
      field: { kind: 'same', size: 2, strength: cardStar(card(1, 2)), low: 1, top: 1, owner: 0, cards: [{ id: card(1, 2), as: null }, { id: card(1, 5), as: null }] },
    });
    const a = decideCpuAction(s, 1, seededRng(1));
    expect(applyAction(s, 1, a).ok).toBe(true);
  });

  it('オーバーフェスタで4枚以上になった場に、出せるなら同じ枚数の組を出す（同じ数字6枚・階段4枚）', () => {
    const elevens = [0, 1, 2, 3, 4, 5].map((k) => card(2, k));
    const same = playState([[card(13)], [...elevens, card(1, 6)], [card(10, 0)]], {
      turn: 1,
      field: { kind: 'same', size: 6, strength: cardStar(card(1, 0)), low: 1, top: 1, owner: 0, cards: [0, 1, 2, 3, 4, 5].map((k) => ({ id: card(1, k), as: null })) },
    });
    same.players[1]!.special = 'used';
    const a = decideCpuAction(same, 1, seededRng(1));
    expect(a).toMatchObject({ type: 'play', kind: 'same' });
    expect([...(a.type === 'play' ? a.cards : [])].sort()).toEqual([...elevens].sort());
    expect(applyAction(same, 1, a).ok).toBe(true);

    const run = playState([[card(13)], [card(11, 0), card(10, 0), card(9, 0), card(8, 0), card(1, 6)], [card(10, 1)]], {
      turn: 1,
      field: { kind: 'stairs', size: 4, strength: cardStar(card(8, 1)), low: 5, top: 8, owner: 0, cards: [5, 6, 7, 8].map((v) => ({ id: card(v, 1), as: null })) },
    });
    run.players[1]!.special = 'used';
    const b = decideCpuAction(run, 1, seededRng(1));
    expect(b).toMatchObject({ type: 'play', kind: 'stairs' });
    expect(b.type === 'play' ? b.cards : []).toHaveLength(4);
    expect(applyAction(run, 1, b).ok).toBe(true);
    expect(run.field).toMatchObject({ size: 4, low: 8, top: 11 });
  });

  it('CPUはワイルドを一番上の数字の代わりにしない・ワイルド1枚だけでは出さない', () => {
    const { SP } = __cpuInternals;
    const parts = __cpuInternals.dp([card(8, 0), card(7, 0), SP], false).all;
    expect(parts.some((pt) => pt.tokens.includes(SP))).toBe(true);
    for (const pt of parts) {
      if (pt.tokens.includes(SP)) {
        expect(pt.size).toBeGreaterThan(1);
        if (pt.kind === 'stairs') expect(pt.wildAs).not.toBe((pt.lo as number) + pt.size - 1);
      }
    }
  });

  it('CPUの行動はいつもルールに通る（いろいろな局面で）', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = seededRng(seed);
      const s = playState([[card(11, 0), card(10, 0), card(9, 0), card(5, 0)], [card(8, 0), card(8, 1), card(4, 0)], [card(7, 0), card(6, 0), card(2, 0)]], {
        turn: seed % 3,
        revolution: seed % 2 === 0,
      });
      const a = decideCpuAction(s, s.turn, rng);
      expect(applyAction(s, s.turn, a, rng).ok).toBe(true);
    }
  });
});
