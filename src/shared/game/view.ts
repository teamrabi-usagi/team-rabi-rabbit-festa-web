/**
 * プレイヤー1人から見える情報（他人の手札・山札の中身を隠す）。
 * いまはローカル対戦のUIがこれを使って描画する。オンライン対戦にするときはこれをそのまま各自へ送る。
 */

import type { Ability, CardId, RuleOptions } from '../types.js';
import type { FieldState, LogEntry, Phase, RabbitEightDeclaration, RoundResult } from './state.js';
import type { GameState } from './state.js';
import { handCount } from './engine.js';

export interface PublicPlayerView {
  readonly index: number;
  readonly name: string;
  readonly isCpu: boolean;
  readonly lives: number;
  /** ルール上の手札の枚数。 */
  readonly handCount: number;
  readonly specialHeld: boolean;
  readonly usedAbility: Ability | null;
  readonly out: boolean;
  readonly built: boolean;
  /** 上がった順位（1始まり）。まだなら null。 */
  readonly finishRank: number | null;
}

export interface PlayerView {
  readonly options: RuleOptions;
  readonly viewer: number;
  readonly phase: Phase;
  readonly roundNo: number;
  readonly parent: number;
  readonly turn: number;
  readonly players: readonly PublicPlayerView[];
  readonly myHand: readonly CardId[];
  readonly deckCount: number;
  /** 捨て札の山の一番上（見えるのはこの1枚だけ）。空なら null。 */
  readonly discardTop: CardId | null;
  /** 捨て札の山の枚数。 */
  readonly discardCount: number;
  readonly field: Readonly<FieldState> | null;
  readonly passCount: number;
  readonly revolution: boolean;
  readonly continuing: boolean;
  readonly pendingSwap: boolean;
  /** 手番の人が手札に加えるか選んでいる、直前に場にあった組（選んでいないなら null）。 */
  readonly pendingTake: readonly CardId[] | null;
  readonly log: readonly LogEntry[];
  readonly lastRound: RoundResult | null;
  readonly loser: number | null;
  /** このラウンドで最後にあったラビット8の宣言（公開された手札を含む）。 */
  readonly lastRabbitEight: RabbitEightDeclaration | null;
  readonly version: number;
}

export function toPlayerView(state: GameState, viewer: number): PlayerView {
  return {
    options: state.options,
    viewer,
    phase: state.phase,
    roundNo: state.roundNo,
    parent: state.parent,
    turn: state.turn,
    players: state.players.map((p) => {
      const rank = state.finishOrder.indexOf(p.index);
      return {
        index: p.index,
        name: p.name,
        isCpu: p.isCpu,
        lives: p.lives,
        handCount: handCount(state, p),
        specialHeld: p.special === 'held',
        usedAbility: p.usedAbility,
        out: p.out,
        built: p.built,
        finishRank: rank >= 0 ? rank + 1 : null,
      };
    }),
    myHand: [...(state.players[viewer]?.hand ?? [])],
    deckCount: state.deck.length,
    discardTop: state.discard[state.discard.length - 1] ?? null,
    discardCount: state.discard.length,
    field: state.field === null ? null : { ...state.field, cards: [...state.field.cards] },
    passCount: state.passCount,
    revolution: state.revolution,
    continuing: state.continuing,
    pendingSwap: state.pendingSwap,
    pendingTake: state.pendingTake === null ? null : [...state.pendingTake],
    log: state.log,
    lastRound: state.lastRound,
    loser: state.loser,
    lastRabbitEight: state.lastRabbitEight,
    version: state.version,
  };
}
