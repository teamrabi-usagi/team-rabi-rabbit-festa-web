import { RS_RULES } from './legacyRules.js';
import { describe, expect, it } from 'vitest';
import { abilityAvailability, applyAction, rabbitEightMatch } from '../src/shared/game/engine.js';
import { decideCpuAction } from '../src/shared/game/cpu.js';
import { abilitiesFor, normalizeRules } from '../src/shared/types.js';
import { cardStar } from '../src/shared/rules/cards.js';
import { card, playState } from './cardHelpers.js';
import { seededRng } from './rng.js';

const single13 = { kind: 'single' as const, size: 1, strength: cardStar(card(13)), low: 13, top: 13, owner: 1, cards: [{ id: card(13), as: null }] };

describe('席ごとに選べる能力（playerAbilities、シミュレーション用）', () => {
  it('省略・null の席は allowedAbilities のまま、配列の席はそれだけ', () => {
    expect(abilitiesFor(RS_RULES, 0)).toEqual(RS_RULES.allowedAbilities);
    const r = { ...RS_RULES, playerAbilities: [['kiri'] as const, null] };
    expect(abilitiesFor(r, 0)).toEqual(['kiri']);
    expect(abilitiesFor(r, 1)).toEqual(RS_RULES.allowedAbilities);
    expect(abilitiesFor(r, 2)).toEqual(RS_RULES.allowedAbilities);
  });

  it('URL・画面の設定（normalizeRules）からは指定できない', () => {
    expect(normalizeRules({ playerAbilities: [['kiri']] } as never).playerAbilities).toBeUndefined();
  });

  it('8切りだけの席はほかの能力を使えず、ほかの席は今までどおり使える', () => {
    const s = playState([[card(8, 0), card(3, 0)], [card(8, 1), card(4, 0)], [card(5, 0)]], {
      turn: 0,
      field: single13,
      rules: { playerAbilities: [['kiri'], null, null] },
    });
    expect(abilityAvailability(s, 0)).toMatchObject({ kiri: true, revolution: false, wild: false, overFesta: false });
    expect(applyAction(s, 0, { type: 'special', ability: 'revolution' }, seededRng(1)).ok).toBe(false);
    s.turn = 1;
    expect(abilityAvailability(s, 1)).toMatchObject({ kiri: true, revolution: true, wild: true });
  });

  it('能力なし（[]）の席は特殊カードを使えず、ラビット8でワイルドにも数えない。CPUも使おうとしない', () => {
    // 1は12枚ある。7枚＋ワイルドでラビット8になる形
    const ones = [0, 1, 2, 3, 4, 5, 6].map((k) => card(1, k));
    const s = playState([[...ones, card(2, 0)], [card(4, 0)], [card(5, 0)]], {
      turn: 0,
      field: single13,
      rules: { playerAbilities: [[], null, null] },
    });
    expect(abilityAvailability(s, 0)).toMatchObject({ kiri: false, revolution: false, wild: false, overFesta: false });
    expect(rabbitEightMatch(s, 0)).toBeNull();
    // 上書きのない席なら同じ手札でワイルドを数えてラビット8になる
    const t = playState([[...ones, card(2, 0)], [card(4, 0)], [card(5, 0)]], { turn: 0, field: single13 });
    expect(rabbitEightMatch(t, 0)).toMatchObject({ kind: 'same', low: 1, wild: true });
    const a = decideCpuAction(s, 0, seededRng(1));
    expect(a.type).toBe('pass');
  });
});
