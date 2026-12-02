import { applyAction, createGame, startNextRound } from '../src/shared/game/engine.js';
import { decideCpuAction } from '../src/shared/game/cpu.js';
import type { GameState } from '../src/shared/game/state.js';
import type { RuleOptions } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { DECK_SIZE } from '../src/shared/rules/cards.js';
import { seededRng } from './rng.js';

export interface SimStats {
  rounds: number;
  actions: number;
}

export function totalCards(s: GameState): number {
  return (
    s.deck.length +
    s.discard.length +
    s.removed.length +
    s.players.reduce((a, p) => a + p.hand.length, 0) +
    (s.field?.cards.filter((c) => c.id !== null).length ?? 0)
  );
}

/** CPUだけで1ゲームを最後まで回す。止まった・CPUの行動が通らなかった・カード枚数が合わないときは例外。 */
export function runCpuGame(n: number, seed: number, rules: RuleOptions = DEFAULT_RULES): { state: GameState; stats: SimStats } {
  const rng = seededRng(seed);
  const s = createGame(
    Array.from({ length: n }, (_, i) => ({ name: `CPU${i}`, isCpu: true })),
    rules,
    rng,
  );
  const stats: SimStats = { rounds: 0, actions: 0 };
  let guard = 0;
  while (s.phase !== 'gameOver') {
    if (++guard > 20000) throw new Error(`game did not finish (n=${n}, seed=${seed})`);
    if (s.phase === 'roundEnd') {
      stats.rounds++;
      const r = startNextRound(s, rng);
      if (!r.ok) throw new Error(r.message);
      continue;
    }
    const action = decideCpuAction(s, s.turn, rng);
    const r = applyAction(s, s.turn, action, rng);
    stats.actions++;
    if (!r.ok) {
      throw new Error(`CPU action rejected (n=${n}, seed=${seed}): ${r.code} ${JSON.stringify(action)}`);
    }
    if (totalCards(s) !== DECK_SIZE) throw new Error(`card count mismatch (n=${n}, seed=${seed})`);
  }
  stats.rounds++;
  return { state: s, stats };
}
