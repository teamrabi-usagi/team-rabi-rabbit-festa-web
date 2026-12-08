import { applyAction, createGame, startNextRound } from '../src/shared/game/engine.js';
import { cpuRabbitEightDeclarer, decideCpuAction } from '../src/shared/game/cpu.js';
import type { GameState } from '../src/shared/game/state.js';
import type { RuleOptions } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { DECK_SIZE } from '../src/shared/rules/cards.js';
import { seededRng } from './rng.js';

export interface SimStats {
  rounds: number;
  actions: number;
  /** 特殊カードの8切りが使われた回数（8を含む組と一緒に出した回数）。 */
  kiri: number;
  /** オーバーフェスタが使われた回数。 */
  overFesta: number;
  /** 場の枚数の最大（オーバーフェスタで4枚以上になる）。 */
  maxField: number;
  /** 同じ数字の場の枚数の最大（同じ数字のオーバーフェスタで4枚以上になる）。 */
  maxSame: number;
  /** オーバーフェスタで4枚以上になった場に、同じ枚数の組を出して上回った回数。 */
  bigPlays: number;
  /** 通常のフェスタで同じ数字を足した回数（1枚出し・ペアの場へ）。 */
  festaSame: number;
  /** そのうちペアの場に足して同じ数字3枚にした回数。 */
  festaPair: number;
  /** ラビット8の宣言の回数（手番以外・手札構築中を含む）。 */
  rabbitEight: number;
  /** そのうち連番（手札ちょうど8枚の連番）での宣言の回数。 */
  rabbitEightStraight: number;
  /** パスして山札から引いた／引かなかった回数（パスで引けるのは山札からだけ）。 */
  passDeck: number;
  passNone: number;
  /** 引かなかったパスのうち、山札にカードがあった回数。 */
  passNoneWithCards: number;
  /** 引かなかったパスのうち、山札が0枚で捨て札の山にはカードがあった回数。 */
  passNoneDiscardLeft: number;
  /** takeField：直前に場にあった組を手札に加えた／加えなかった回数、加えたカードの枚数。 */
  takeYes: number;
  takeNo: number;
  takeCards: number;
  /** 8切りつきの8で場が流れた回数。 */
  eightCut: number;
}

export function totalCards(s: GameState): number {
  return (
    s.deck.length +
    s.discard.length +
    // 今の場のカードは played に含まれる
    s.played.length +
    s.players.reduce((a, p) => a + p.hand.length, 0)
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
  const stats: SimStats = { rounds: 0, actions: 0, kiri: 0, overFesta: 0, maxField: 0, maxSame: 0, bigPlays: 0, festaSame: 0, festaPair: 0, rabbitEight: 0, rabbitEightStraight: 0, passDeck: 0, passNone: 0, passNoneWithCards: 0, passNoneDiscardLeft: 0, takeYes: 0, takeNo: 0, takeCards: 0, eightCut: 0 };
  let guard = 0;
  while (s.phase !== 'gameOver') {
    if (++guard > 20000) throw new Error(`game did not finish (n=${n}, seed=${seed})`);
    if (s.phase === 'roundEnd') {
      stats.rounds++;
      const r = startNextRound(s, rng);
      if (!r.ok) throw new Error(r.message);
      continue;
    }
    // ラビット8：そろったCPUは手番に関係なくすぐ宣言する
    const r8 = cpuRabbitEightDeclarer(s);
    if (r8 !== null) {
      const r = applyAction(s, r8, { type: 'rabbitEight' }, rng);
      if (!r.ok) throw new Error(`rabbitEight rejected (n=${n}, seed=${seed}): ${r.code}`);
      stats.rabbitEight++;
      if (s.lastRabbitEight?.kind === 'straight') stats.rabbitEightStraight++;
      continue;
    }
    const action = decideCpuAction(s, s.turn, rng);
    const deckBefore = s.deck.length;
    const roundBefore = s.roundNo;
    const deckLeft = s.deck.length > 0;
    const discardLeft = s.discard.length > 0;
    const discardBefore = s.discard.length;
    const takeN = s.pendingTake?.length ?? 0;
    const before = s.field === null ? null : { kind: s.field.kind, size: s.field.size };
    const r = applyAction(s, s.turn, action, rng);
    stats.actions++;
    if (!r.ok) {
      throw new Error(`CPU action rejected (n=${n}, seed=${seed}): ${r.code} ${JSON.stringify(action)}`);
    }
    if (action.type === 'pass') {
      const d = action.draw ?? 'none';
      if (d === 'deck') stats.passDeck++;
      else {
        stats.passNone++;
        if (deckLeft) stats.passNoneWithCards++;
        else if (discardLeft) stats.passNoneDiscardLeft++;
      }
      // パスで捨て札の山が減ることはない
      if (s.discard.length < discardBefore) throw new Error(`drew from discard on pass (n=${n}, seed=${seed})`);
    }
    if (action.type === 'takeField') {
      if (action.take) {
        stats.takeYes++;
        stats.takeCards += takeN;
      } else stats.takeNo++;
    }
    if (action.type === 'festa' && s.field?.kind === 'same') {
      stats.festaSame++;
      if (before?.kind === 'same' && before.size === 2) stats.festaPair++;
    }
    if (action.type === 'play' && action.kiri === true) stats.kiri++;
    if (action.type === 'special' && action.ability === 'overFesta') stats.overFesta++;
    if (action.type === 'play' && action.cards.length + (action.wild === true ? 1 : 0) >= 4) stats.bigPlays++;
    stats.maxField = Math.max(stats.maxField, s.field?.size ?? 0);
    if (s.field?.kind === 'same') stats.maxSame = Math.max(stats.maxSame, s.field.size);
    // 捨て札の山を山札にリシャッフルして戻すことはない（ラウンドの途中で山札は増えない）
    if (s.roundNo === roundBefore && s.deck.length > deckBefore) throw new Error(`deck grew (n=${n}, seed=${seed})`);
    if (totalCards(s) !== DECK_SIZE) throw new Error(`card count mismatch (n=${n}, seed=${seed})`);
  }
  stats.rounds++;
  stats.eightCut = s.log.filter((e) => e.text.includes('8切りつきの8で8切り')).length;
  return { state: s, stats };
}

/**
 * タイマー1回分だけイベントループに返す。CPUだけのゲームを続けて回すテストは同期処理が長いので、
 * 1ゲームごとにこれを await して vitest との通信（onTaskUpdate）が止まらないようにする。
 */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
