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

/** 見えないカードの代わりに入れる値（どのカードIDとも一致しない）。 */
export const HIDDEN_CARD: CardId = -1;

/**
 * PlayerView から、出せるかどうかの判定（`playOptions` / `canFesta` / `abilityAvailability` など）に使える GameState を組み立てる。
 * 他人の手札・山札・捨て札の山の見えない部分は HIDDEN_CARD で枚数だけ合わせる。オンライン対戦のクライアントが使う。
 * 判定はどれも手番の人（＝viewer）の手札と公開情報だけで決まるので、本物の状態と同じ結果になる。
 */
export function stateFromView(v: PlayerView): GameState {
  const hidden = (n: number): CardId[] => Array.from({ length: Math.max(0, n) }, () => HIDDEN_CARD);
  const finishOrder: number[] = v.players
    .filter((p) => p.finishRank !== null)
    .sort((a, b) => (a.finishRank as number) - (b.finishRank as number))
    .map((p) => p.index);
  return {
    options: v.options,
    players: v.players.map((p) => ({
      index: p.index,
      name: p.name,
      isCpu: p.isCpu,
      lives: p.lives,
      hand: p.index === v.viewer ? [...v.myHand] : hidden(p.handCount - (v.options.specialInHand && p.specialHeld ? 1 : 0)),
      special: p.specialHeld ? 'held' : 'used',
      usedAbility: p.usedAbility,
      out: p.out,
      built: p.built,
      ownDiscards: [],
    })),
    phase: v.phase,
    roundNo: v.roundNo,
    parent: v.parent,
    turn: v.turn,
    deck: hidden(v.deckCount),
    discard: v.discardTop === null ? [] : [...hidden(v.discardCount - 1), v.discardTop],
    played: [],
    field: v.field === null ? null : { ...v.field, cards: [...v.field.cards] },
    passCount: v.passCount,
    revolution: v.revolution,
    continuing: v.continuing,
    pendingSwap: v.pendingSwap,
    pendingTake: v.pendingTake === null ? null : [...v.pendingTake],
    finishOrder,
    leader: null,
    log: [...v.log],
    lastRound: v.lastRound,
    loser: v.loser,
    lastRabbitEight: v.lastRabbitEight,
    version: v.version,
  };
}
