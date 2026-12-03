import type { CardId, RuleOptions } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { DECK_SIZE, cardNumber } from '../src/shared/rules/cards.js';
import { createGame } from '../src/shared/game/engine.js';
import type { FieldState, GameState } from '../src/shared/game/state.js';
import { seededRng } from './rng.js';

/** 数字 v のカードのうち k 番目（0始まり、★の高い順）のID。 */
export function card(v: number, k = 0): CardId {
  let seen = 0;
  for (let id = DECK_SIZE - 1; id >= 0; id--) {
    if (cardNumber(id) === v) {
      if (seen === k) return id;
      seen++;
    }
  }
  throw new Error(`card(${v}, ${k}) does not exist`);
}

/**
 * 大富豪フェーズの途中の状態を直接作る。hands[i] が各自の手札。turn の人の手番。
 */
export function playState(
  hands: CardId[][],
  opts: { turn?: number; field?: Omit<FieldState, 'cards'> & { cards?: FieldState['cards'] }; rules?: Partial<RuleOptions>; revolution?: boolean } = {},
): GameState {
  const rules: RuleOptions = { ...DEFAULT_RULES, ...opts.rules };
  const state = createGame(
    hands.map((_, i) => ({ name: `P${i}`, isCpu: true })),
    rules,
    seededRng(1),
  );
  const used = new Set(hands.flat());
  state.players.forEach((p, i) => {
    p.hand = [...(hands[i] as CardId[])];
    p.built = true;
  });
  state.discard = [];
  state.deck = [];
  for (let id = 0; id < DECK_SIZE; id++) {
    if (!used.has(id)) state.deck.push(id);
  }
  state.discard = state.deck.splice(0, 5);
  state.phase = 'play';
  state.turn = opts.turn ?? 0;
  state.revolution = opts.revolution ?? false;
  if (opts.field) {
    state.field = { cards: opts.field.cards ?? [], ...opts.field };
  }
  return state;
}
