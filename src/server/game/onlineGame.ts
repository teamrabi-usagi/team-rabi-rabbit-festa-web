/**
 * 1つの部屋のゲーム進行（サーバー側）。GameState を持ち、人の操作をエンジンで検証して反映し、
 * CPUの席と、応答のない人・切断中の人の手番を、少し間を置いて CPU の思考で進める。
 */

import type { Ability, CardId, Rng } from '../../shared/types.js';
import { ALL_ABILITIES } from '../../shared/types.js';
import { applyAction, createGame, startNextRound, type Action, type EngineResult } from '../../shared/game/engine.js';
import { cpuRabbitEightDeclarer, decideCpuAction, fallbackAction } from '../../shared/game/cpu.js';
import type { GameState } from '../../shared/game/state.js';
import { toPlayerView } from '../../shared/game/view.js';
import { CPU_NAMES, CPU_SPEED_MS, type OnlineGameMessage, type RoomSettings, type SeatInfo } from '../../shared/online.js';
import type { ComboKind } from '../../shared/rules/combos.js';

export interface GameTiming {
  /** 切断中の人の手番で、CPUが代わりに動かすまでの猶予（ms）。 */
  readonly disconnectedGraceMs: number;
  /** 時間切れが続いて「自動」になった人の手番で、代わりに動かすまでの猶予（ms）。 */
  readonly autoGraceMs: number;
  /** ラビット8の宣言のあと、次に進めるまで待つ時間（ms。各画面で演出を見せる）。 */
  readonly rabbitEightPauseMs: number;
  /** CPUの1手の間（ms）。省略すると部屋の設定 cpuSpeed から決める。 */
  readonly cpuDelayMs?: number;
}

export const DEFAULT_TIMING: GameTiming = { disconnectedGraceMs: 10_000, autoGraceMs: 5_000, rabbitEightPauseMs: 3_500 };

export interface Scheduler {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const realScheduler: Scheduler = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface SeatPlayer {
  readonly id: string;
  readonly name: string;
}

/** 他人の手札の量を除いても大きくなりすぎないよう、送るログは最後のこれだけ。 */
const LOG_LIMIT = 300;

export class OnlineGame {
  state: GameState;
  /** 席ごとの人の id（CPUの席は null）。 */
  private readonly seats: (string | null)[];
  /** 時間切れで代わりに動かした人の席（その人が自分で操作したら外す）。 */
  private readonly autoSeats = new Set<number>();
  private timer: unknown = null;
  private deadline: number | null = null;
  /** 演出の待ちを入れ終えたラビット8の宣言（seq）。 */
  private r8Seen = -1;
  private disposed = false;

  constructor(
    humans: readonly SeatPlayer[],
    private readonly settings: RoomSettings,
    private readonly hooks: { isConnected: (playerId: string) => boolean; onChange: () => void },
    private readonly rng: Rng = Math.random,
    private readonly timing: GameTiming = DEFAULT_TIMING,
    private readonly scheduler: Scheduler = realScheduler,
  ) {
    const seatCount = Math.max(settings.seatCount, humans.length);
    this.seats = Array.from({ length: seatCount }, (_, i) => humans[i]?.id ?? null);
    const names = this.seats.map((id, i) => (id === null ? CPU_NAMES[i - humans.length] ?? `CPU${i}` : (humans[i] as SeatPlayer).name));
    this.state = this.makeState(names);
    this.afterChange();
  }

  private makeState(names: readonly string[]): GameState {
    return createGame(
      names.map((name, i) => ({ name, isCpu: this.seats[i] === null })),
      this.settings.rules,
      this.rng,
    );
  }

  seatOf(playerId: string): number {
    return this.seats.indexOf(playerId);
  }

  /** 人の操作。エンジンが検証する（不正なら何も変えずに理由を返す）。 */
  act(playerId: string, rawAction: unknown): EngineResult {
    const seat = this.seatOf(playerId);
    if (seat < 0) return { ok: false, code: 'NOT_SEATED', message: 'このゲームに席がありません' };
    const action = parseAction(rawAction);
    if (action === null) return { ok: false, code: 'BAD_ACTION', message: '操作が不正です' };
    const r = applyAction(this.state, seat, action, this.rng);
    if (r.ok) {
      this.autoSeats.delete(seat);
      this.afterChange();
    }
    return r;
  }

  nextRound(playerId: string): EngineResult {
    if (this.seatOf(playerId) < 0) return { ok: false, code: 'NOT_SEATED', message: 'このゲームに席がありません' };
    const r = startNextRound(this.state, this.rng);
    if (r.ok) this.afterChange();
    return r;
  }

  newGame(playerId: string): EngineResult {
    if (this.seatOf(playerId) < 0) return { ok: false, code: 'NOT_SEATED', message: 'このゲームに席がありません' };
    if (this.state.phase !== 'gameOver') return { ok: false, code: 'bad_phase', message: 'ゲーム終了のあとだけ、もう一度遊べます' };
    this.autoSeats.clear();
    this.r8Seen = -1;
    this.state = this.makeState(this.state.players.map((p) => p.name));
    this.afterChange();
    return { ok: true };
  }

  /** 人が部屋から抜けた：その席はこのゲームの終わりまでCPUが受け持つ。 */
  releaseSeat(playerId: string): void {
    const seat = this.seatOf(playerId);
    if (seat < 0) return;
    this.seats[seat] = null;
    this.autoSeats.delete(seat);
    const p = this.state.players[seat];
    if (p !== undefined) (p as { isCpu: boolean }).isCpu = true;
    this.afterChange();
  }

  /** 接続の様子が変わったとき（猶予の時間を決め直す）。 */
  connectionChanged(): void {
    this.schedule();
  }

  message(playerId: string): OnlineGameMessage | null {
    const seat = this.seatOf(playerId);
    if (seat < 0) return null;
    const view = toPlayerView(this.state, seat);
    return {
      seat,
      view: { ...view, log: view.log.slice(-LOG_LIMIT) },
      seats: this.seatInfos(),
      turnDeadline: this.deadline,
      serverNow: this.scheduler.now(),
    };
  }

  seatInfos(): SeatInfo[] {
    return this.seats.map((id, seat) => ({
      seat,
      playerId: id,
      connected: id === null || this.hooks.isConnected(id),
      auto: this.autoSeats.has(seat),
    }));
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private afterChange(): void {
    // ラビット8：そろったCPUは手番に関係なくすぐ宣言する（席順で先の人から）
    for (let who = cpuRabbitEightDeclarer(this.state); who !== null; who = cpuRabbitEightDeclarer(this.state)) {
      if (!applyAction(this.state, who, { type: 'rabbitEight' }, this.rng).ok) break;
    }
    this.schedule();
    this.hooks.onChange();
  }

  private clearTimer(): void {
    if (this.timer !== null) this.scheduler.clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
  }

  private schedule(): void {
    this.clearTimer();
    if (this.disposed) return;
    const s = this.state;
    if (s.phase !== 'build' && s.phase !== 'play') return;
    const seat = s.turn;
    const playerId = this.seats[seat] ?? null;
    let pause = 0;
    const r8 = s.lastRabbitEight?.seq ?? -1;
    if (r8 > this.r8Seen) {
      this.r8Seen = r8;
      pause = this.timing.rabbitEightPauseMs;
    }
    const cpuDelay = this.timing.cpuDelayMs ?? CPU_SPEED_MS[this.settings.cpuSpeed];
    let delay: number;
    if (playerId === null) {
      delay = cpuDelay;
    } else if (!this.hooks.isConnected(playerId)) {
      delay = this.timing.disconnectedGraceMs;
    } else if (this.autoSeats.has(seat)) {
      delay = this.timing.autoGraceMs;
    } else if (this.settings.turnTimeoutSec > 0) {
      delay = this.settings.turnTimeoutSec * 1000;
    } else {
      return;
    }
    delay += pause;
    if (playerId !== null) this.deadline = this.scheduler.now() + delay;
    this.timer = this.scheduler.setTimeout(() => this.autoStep(seat), delay);
  }

  /** CPUの席、または時間切れ・切断中の人の手番を、CPUの思考で1手進める。 */
  private autoStep(seat: number): void {
    this.timer = null;
    this.deadline = null;
    const s = this.state;
    if (this.disposed || (s.phase !== 'build' && s.phase !== 'play') || s.turn !== seat) return;
    if (this.seats[seat] !== null) this.autoSeats.add(seat);
    const action = decideCpuAction(s, seat, this.rng);
    if (!applyAction(s, seat, action, this.rng).ok) {
      applyAction(s, seat, fallbackAction(s, seat), this.rng);
    }
    this.afterChange();
  }
}

const COMBO_KINDS: readonly ComboKind[] = ['single', 'same', 'stairs'];

function cardList(raw: unknown): CardId[] | null {
  if (!Array.isArray(raw) || raw.length > 20) return null;
  return raw.every((x) => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 200) ? (raw as CardId[]) : null;
}

/** クライアントから来た操作を検証して Action にする（形だけ。ルールに合うかはエンジンが見る）。 */
export function parseAction(raw: unknown): Action | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const a = raw as Record<string, unknown>;
  switch (a['type']) {
    case 'build': {
      const discard = cardList(a['discard']);
      return discard === null ? null : { type: 'build', discard };
    }
    case 'play': {
      const cards = cardList(a['cards']);
      if (cards === null) return null;
      const kind = a['kind'];
      const wildAs = a['wildAs'];
      return {
        type: 'play',
        cards,
        wild: a['wild'] === true,
        kiri: a['kiri'] === true,
        ...(typeof kind === 'string' && (COMBO_KINDS as readonly string[]).includes(kind) ? { kind: kind as ComboKind } : {}),
        ...(typeof wildAs === 'number' && Number.isInteger(wildAs) ? { wildAs } : wildAs === null ? { wildAs: null } : {}),
      };
    }
    case 'festa':
      return typeof a['card'] === 'number' && Number.isInteger(a['card']) ? { type: 'festa', card: a['card'] } : null;
    case 'special': {
      const ability = a['ability'];
      if (ability !== 'revolution' && ability !== 'overFesta') return null;
      if (!(ALL_ABILITIES as readonly Ability[]).includes(ability)) return null;
      if (a['cards'] === undefined) return { type: 'special', ability };
      const cards = cardList(a['cards']);
      return cards === null ? null : { type: 'special', ability, cards };
    }
    case 'pass': {
      const d = a['draw'];
      return d === 'deck' || d === 'none' ? { type: 'pass', draw: d } : { type: 'pass' };
    }
    case 'takeField':
      return typeof a['take'] === 'boolean' ? { type: 'takeField', take: a['take'] } : null;
    case 'swapDiscard':
      return typeof a['card'] === 'number' && Number.isInteger(a['card']) ? { type: 'swapDiscard', card: a['card'] } : null;
    case 'rabbitEight':
      return { type: 'rabbitEight' };
    default:
      return null;
  }
}
