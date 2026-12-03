/**
 * ゲーム状態の型。engine.ts の関数だけがこれを書き換える。
 * 山札・捨て札の山は配列の末尾が「一番上」。
 */

import type { Ability, CardId, RuleOptions } from '../types.js';
import type { ComboKind } from '../rules/combos.js';

export type Phase = 'build' | 'play' | 'roundEnd' | 'gameOver';

export interface PlayerState {
  readonly index: number;
  readonly name: string;
  readonly isCpu: boolean;
  lives: number;
  /** 通常カードの手札（特殊カードは含まない。specialInHand=true のときも special で別管理し、枚数にだけ数える）。 */
  hand: CardId[];
  /** 特殊カードを持っているか（'held'）、使ったか（'used'）。 */
  special: 'held' | 'used';
  /** 使った能力（表示用）。 */
  usedAbility: Ability | null;
  /** このラウンドで上がったか。 */
  out: boolean;
  /** このラウンドの手札構築を終えたか。 */
  built: boolean;
  /** このラウンドに自分が捨て札の山へ置いたカード（自分は覚えていてよい情報。CPUが使う）。 */
  ownDiscards: CardId[];
}

/** 場のカード1枚。id が null のものは特殊カード（ワイルド）。 */
export interface FieldCard {
  readonly id: CardId | null;
  /** ワイルドが何の数字の代わりか（通常カード・ワイルド1枚出しは null）。 */
  readonly as: number | null;
}

export interface FieldState {
  cards: FieldCard[];
  kind: ComboKind;
  size: number;
  strength: number;
  low: number | null;
  top: number | null;
  /** 最後に出した人（フェスタした人を含む）。 */
  owner: number;
}

export type LogKind = 'info' | 'build' | 'play' | 'festa' | 'special' | 'pass' | 'flow' | 'out' | 'round' | 'game';

export interface LogEntry {
  readonly seq: number;
  readonly round: number;
  readonly player: number | null;
  readonly kind: LogKind;
  readonly text: string;
}

export interface RoundResult {
  readonly roundNo: number;
  readonly loser: number;
  /** 上がった順（プレイヤー番号）。最後に残った人は含まない。 */
  readonly finishOrder: readonly number[];
  /** ラウンド終了後の各自のライフ。 */
  readonly lives: readonly number[];
  readonly gameOver: boolean;
}

export interface GameState {
  readonly options: RuleOptions;
  readonly players: PlayerState[];
  phase: Phase;
  roundNo: number;
  /** 親（手札構築の最初の人）。 */
  parent: number;
  /** 手番の人。 */
  turn: number;
  deck: CardId[];
  /** 捨て札の山。表向きだが、見えるのは一番上（末尾）だけ。 */
  discard: CardId[];
  /** 除外されたカード（大富豪フェーズで出して場が流れたもの）。 */
  removed: CardId[];
  field: FieldState | null;
  /** 最後に出されてから続いたパスの数。 */
  passCount: number;
  revolution: boolean;
  /** 革命を使った直後で、同じ手番が続いている。 */
  continuing: boolean;
  /** passDraw='swap' で引いたあと、1枚捨てる待ち。 */
  pendingSwap: boolean;
  finishOrder: number[];
  /** 大富豪フェーズの最初に出した人。 */
  leader: number | null;
  log: LogEntry[];
  lastRound: RoundResult | null;
  /** ゲームの負け（ライフが0になった人）。 */
  loser: number | null;
  /** 状態が変わるたびに増える番号（UIの再描画判定用）。 */
  version: number;
}
