import { describe, expect, it } from 'vitest';
import type { RuleOptions } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { runCpuGame } from './simHelpers.js';

const GAMES_PER_COUNT = 100;
const CHUNK = 25;

describe('CPUだけで最後まで遊ぶ（既定ルール）', () => {
  for (const n of [3, 4, 5]) {
    for (let start = 1; start <= GAMES_PER_COUNT; start += CHUNK) {
      it(`${n}人：ゲーム${start}〜${start + CHUNK - 1}が止まらずに終わる`, () => {
        for (let seed = start; seed < start + CHUNK; seed++) {
          const { state, stats } = runCpuGame(n, seed * 7919 + n);
          expect(state.phase).toBe('gameOver');
          expect(state.loser).not.toBeNull();
          expect(state.players[state.loser!]!.lives).toBe(0);
          expect(state.players.filter((p) => p.lives <= 0)).toHaveLength(1);
          // ライフ2なので最低2ラウンド
          expect(stats.rounds).toBeGreaterThanOrEqual(2);
          expect(state.lastRound?.gameOver).toBe(true);
        }
      }, 60_000);
    }
  }
});

describe('CPUだけで最後まで遊ぶ（オプションを変えて）', () => {
  const variants: Partial<RuleOptions>[] = [
    { specialInHand: true },
    { festaMaxField: 4 },
    { passDraw: 'none' },
    { passDraw: 'swap' },
    { kiriRule: 'any' },
    { allowedAbilities: [] },
    { allowedAbilities: ['kiri'] },
    { specialInHand: true, allowedAbilities: ['doubleFesta'] },
  ];
  for (const v of variants) {
    it(`${JSON.stringify(v)} でも止まらずに終わる`, () => {
      for (let seed = 1; seed <= 20; seed++) {
        const { state } = runCpuGame(3 + (seed % 3), seed, { ...DEFAULT_RULES, ...v });
        expect(state.phase).toBe('gameOver');
      }
    }, 60_000);
  }
});
