/**
 * オンライン対戦の通信の型と設定値（サーバーとクライアントで共有する）。DOM / Node への依存禁止。
 *
 * 原則：ルールの判定はサーバーが行う。各プレイヤーへ送るのは `toPlayerView`（自分の手札だけ。
 * 他人の手札・山札の中身は入らない）と、部屋の公開情報だけ。
 */

import type { RuleOptions } from './types.js';
import { MAX_PLAYERS, MIN_PLAYERS, normalizeRules } from './types.js';
import type { Action } from './game/engine.js';
import type { PlayerView } from './game/view.js';

export const CPU_NAMES: readonly string[] = ['ミミ', 'ピョン太', 'ラビ子', 'しろまる'];

/** 手番の制限時間の選択肢（秒。0＝制限なし）。 */
export const TURN_TIMEOUT_CHOICES: readonly number[] = [30, 60, 90, 180, 0];
export const DEFAULT_TURN_TIMEOUT_SEC = 60;

export type CpuSpeed = 'slow' | 'normal' | 'fast';
export const CPU_SPEED_MS: Readonly<Record<CpuSpeed, number>> = { slow: 1500, normal: 1000, fast: 450 };

/** ホストが決める部屋の設定。 */
export interface RoomSettings {
  /** 席の数（3〜5）。人が足りない席はCPUが埋める。 */
  readonly seatCount: number;
  readonly rules: RuleOptions;
  /** 手番の制限時間（秒）。過ぎるとCPUが代わりに1手動かす。0＝制限なし（切断中の人だけ代わりに動かす）。 */
  readonly turnTimeoutSec: number;
  readonly cpuSpeed: CpuSpeed;
}

export function defaultRoomSettings(turnTimeoutSec: number = DEFAULT_TURN_TIMEOUT_SEC): RoomSettings {
  return { seatCount: 4, rules: normalizeRules({}), turnTimeoutSec, cpuSpeed: 'normal' };
}

/** クライアントから来た部屋の設定を検証する。不正な値は fallback の値のまま。 */
export function normalizeRoomSettings(raw: unknown, fallback: RoomSettings): RoomSettings {
  if (typeof raw !== 'object' || raw === null) return fallback;
  const r = raw as Record<string, unknown>;
  const seatCount = typeof r['seatCount'] === 'number' && Number.isInteger(r['seatCount']) && r['seatCount'] >= MIN_PLAYERS && r['seatCount'] <= MAX_PLAYERS ? r['seatCount'] : fallback.seatCount;
  const rules = typeof r['rules'] === 'object' && r['rules'] !== null ? normalizeRules(r['rules'] as Partial<Record<keyof RuleOptions, unknown>>) : fallback.rules;
  const t = r['turnTimeoutSec'];
  const turnTimeoutSec = typeof t === 'number' && TURN_TIMEOUT_CHOICES.includes(t) ? t : fallback.turnTimeoutSec;
  const s = r['cpuSpeed'];
  const cpuSpeed = s === 'slow' || s === 'normal' || s === 'fast' ? s : fallback.cpuSpeed;
  return { seatCount, rules, turnTimeoutSec, cpuSpeed };
}

export interface PublicRoomPlayer {
  readonly id: string;
  readonly name: string;
  readonly isHost: boolean;
  readonly connected: boolean;
}

export type RoomStatus = 'lobby' | 'playing';

/** 部屋の公開情報（全員へ配ってよい形。再接続トークンは入らない）。 */
export interface PublicRoomState {
  readonly code: string;
  readonly status: RoomStatus;
  readonly players: readonly PublicRoomPlayer[];
  readonly settings: RoomSettings;
  readonly minPlayers: number;
  readonly maxPlayers: number;
}

/** 席の様子（画面の表示用）。 */
export interface SeatInfo {
  readonly seat: number;
  /** 人の席ならその人の id。CPUの席は null。 */
  readonly playerId: string | null;
  readonly connected: boolean;
  /** 応答がないため、いまCPUが代わりに動かしている。 */
  readonly auto: boolean;
}

/** 1人に送るゲームの情報。view は `toPlayerView(state, seat)`。 */
export interface OnlineGameMessage {
  readonly seat: number;
  readonly view: PlayerView;
  readonly seats: readonly SeatInfo[];
  /** 今の手番の人の持ち時間が切れる時刻（ms。制限なし・CPUの手番なら null）。 */
  readonly turnDeadline: number | null;
  /** サーバーの現在時刻（時計のずれを補正する）。 */
  readonly serverNow: number;
}

export interface SelfIdentity {
  readonly playerId: string;
  readonly reconnectToken: string;
}

export interface ErrorPayload {
  readonly code: string;
  readonly message: string;
}

export interface ServerToClientEvents {
  'room:joined': (payload: { self: SelfIdentity; room: PublicRoomState }) => void;
  'room:state': (room: PublicRoomState) => void;
  'room:error': (err: ErrorPayload) => void;
  'room:left': () => void;
  'game:state': (msg: OnlineGameMessage) => void;
  'game:error': (err: ErrorPayload) => void;
  'session:replaced': (payload: { message: string }) => void;
  /** 部屋の全員へのお知らせ（ホストがテーブルを作り直した など）。 */
  'room:notice': (payload: { message: string }) => void;
}

export interface ClientToServerEvents {
  'room:create': (payload: { name: string }) => void;
  'room:join': (payload: { code: string; name: string }) => void;
  'room:reconnect': (payload: { code: string; reconnectToken: string }) => void;
  'room:leave': () => void;
  /** 保存している席（合言葉＋トークン）がまだ使えるか（部屋が消えていれば false）。席には入らない。 */
  'room:check': (payload: { code: string; reconnectToken: string }, ack: (valid: boolean) => void) => void;
  'room:settings': (payload: { settings: unknown }) => void;
  'game:start': () => void;
  'game:action': (payload: { action: Action }) => void;
  'game:nextRound': () => void;
  'game:newGame': () => void;
  /** ホストだけ。ゲームを（途中でも）終えて待合室に戻し、設定を選び直す（テーブルを作り直す）。 */
  'game:backToLobby': () => void;
}
