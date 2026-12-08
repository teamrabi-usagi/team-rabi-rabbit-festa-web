/**
 * 部屋の管理（作成・参加・再接続・退出）。GOTOJAIL! の roomStore.ts と同じ流儀。
 *
 * - 部屋はプロセス内の Map だけに置く（in-memory。再起動で消える）。
 * - 再接続トークンは SHA-256 の hash だけを持つ（raw のトークンは作った瞬間に本人へ返すだけ）。
 * - 1 socket = 1 部屋 = 1 人。
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { MAX_PLAYERS, MIN_PLAYERS } from '../../shared/types.js';
import { defaultRoomSettings, type PublicRoomState, type RoomSettings, type RoomStatus } from '../../shared/online.js';

export const MAX_NAME_LENGTH = 12;

/** 合言葉の文字集合。0/O・1/I/L のような紛らわしい文字を除く。 */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 4;

/** 誰も接続していない部屋を消すまでの猶予。 */
export const EMPTY_ROOM_TTL_MS = 60 * 60 * 1000;

export interface RoomPlayer {
  readonly id: string;
  name: string;
  isHost: boolean;
  readonly reconnectTokenHash: string;
  socketId: string | null;
}

export interface Room {
  readonly code: string;
  status: RoomStatus;
  players: RoomPlayer[];
  settings: RoomSettings;
  /** 全員が切断された時刻。誰かが接続中なら null。 */
  emptySince: number | null;
}

export type StoreResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: string; readonly message: string };

export type Entry = { room: Room; player: RoomPlayer; rawReconnectToken: string };

function fail<T>(code: string, message: string): StoreResult<T> {
  return { ok: false, code, message };
}

export function hashReconnectToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function normalizeName(raw: unknown): StoreResult<string> {
  if (typeof raw !== 'string') return fail('INVALID_NAME', '名前が不正です');
  const name = raw.trim();
  if (name.length === 0) return fail('INVALID_NAME', '名前を入力してください');
  if (name.length > MAX_NAME_LENGTH) return fail('INVALID_NAME', `名前は${MAX_NAME_LENGTH}文字以内にしてください`);
  return { ok: true, value: name };
}

export function normalizeCode(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toUpperCase() : '';
}

export class RoomStore {
  private readonly rooms = new Map<string, Room>();
  private readonly socketBindings = new Map<string, { code: string; playerId: string }>();

  constructor(
    private readonly defaultTurnTimeoutSec: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  createRoom(rawName: unknown): StoreResult<Entry> {
    const name = normalizeName(rawName);
    if (!name.ok) return fail(name.code, name.message);
    const code = this.generateCode();
    if (code === null) return fail('ROOM_CODE_EXHAUSTED', '部屋を作れませんでした。時間をおいてもう一度試してください');
    const { player, rawToken } = this.createPlayer(name.value, true);
    const room: Room = { code, status: 'lobby', players: [player], settings: defaultRoomSettings(this.defaultTurnTimeoutSec), emptySince: null };
    this.rooms.set(code, room);
    return { ok: true, value: { room, player, rawReconnectToken: rawToken } };
  }

  joinRoom(rawCode: unknown, rawName: unknown): StoreResult<Entry> {
    const name = normalizeName(rawName);
    if (!name.ok) return fail(name.code, name.message);
    const room = this.rooms.get(normalizeCode(rawCode));
    if (room === undefined) return fail('ROOM_NOT_FOUND', 'その合言葉の部屋は見つかりません');
    if (room.status !== 'lobby') return fail('ROOM_ALREADY_STARTED', 'その部屋はもうゲームを始めています');
    if (room.players.length >= MAX_PLAYERS) return fail('ROOM_FULL', `部屋の定員（${MAX_PLAYERS}人）に達しています`);
    const { player, rawToken } = this.createPlayer(name.value, false);
    room.players.push(player);
    // 人が席の数より多くなったら、席を増やす
    if (room.players.length > room.settings.seatCount) {
      room.settings = { ...room.settings, seatCount: Math.max(MIN_PLAYERS, room.players.length) };
    }
    room.emptySince = null;
    return { ok: true, value: { room, player, rawReconnectToken: rawToken } };
  }

  reconnect(rawCode: unknown, rawToken: unknown): StoreResult<Entry> {
    const room = this.rooms.get(normalizeCode(rawCode));
    if (room === undefined) return fail('ROOM_NOT_FOUND', 'その部屋はもうありません');
    if (typeof rawToken !== 'string' || rawToken.length === 0) return fail('INVALID_TOKEN', '再接続の情報が不正です');
    const hash = hashReconnectToken(rawToken);
    const player = room.players.find((p) => p.reconnectTokenHash === hash);
    if (player === undefined) return fail('INVALID_TOKEN', '席に戻れませんでした。合言葉から参加し直してください');
    room.emptySince = null;
    return { ok: true, value: { room, player, rawReconnectToken: rawToken } };
  }

  /** その合言葉の部屋に、このトークンの席がまだあるか（席には入らない）。 */
  hasSeat(rawCode: unknown, rawToken: unknown): boolean {
    const room = this.rooms.get(normalizeCode(rawCode));
    if (room === undefined || typeof rawToken !== 'string' || rawToken.length === 0) return false;
    const hash = hashReconnectToken(rawToken);
    return room.players.some((p) => p.reconnectTokenHash === hash);
  }

  getRoom(code: string): Room | undefined {
    return this.rooms.get(normalizeCode(code));
  }

  isSocketBound(socketId: string): boolean {
    return this.socketBindings.has(socketId);
  }

  getBySocket(socketId: string): { room: Room; player: RoomPlayer } | null {
    const b = this.socketBindings.get(socketId);
    if (b === undefined) return null;
    const room = this.rooms.get(b.code);
    const player = room?.players.find((p) => p.id === b.playerId);
    return room !== undefined && player !== undefined ? { room, player } : null;
  }

  attachSocket(room: Room, player: RoomPlayer, socketId: string): { previousSocketId: string | null } {
    const previous = player.socketId;
    if (previous !== null && previous !== socketId) this.socketBindings.delete(previous);
    player.socketId = socketId;
    this.socketBindings.set(socketId, { code: room.code, playerId: player.id });
    room.emptySince = null;
    return { previousSocketId: previous !== socketId ? previous : null };
  }

  detachSocket(socketId: string): { room: Room; player: RoomPlayer } | null {
    const found = this.getBySocket(socketId);
    this.socketBindings.delete(socketId);
    if (found === null) return null;
    if (found.player.socketId === socketId) found.player.socketId = null;
    this.refreshEmptySince(found.room);
    return found;
  }

  /** 部屋から抜ける（席は残さない）。部屋に誰もいなくなったら部屋を消して true を返す。 */
  leave(room: Room, player: RoomPlayer): boolean {
    if (player.socketId !== null) {
      this.socketBindings.delete(player.socketId);
      player.socketId = null;
    }
    room.players = room.players.filter((p) => p.id !== player.id);
    if (room.players.length === 0) {
      this.rooms.delete(room.code);
      return true;
    }
    if (player.isHost) {
      const next = room.players.find((p) => p.socketId !== null) ?? room.players[0];
      if (next !== undefined) next.isHost = true;
    }
    this.refreshEmptySince(room);
    return false;
  }

  deleteRoom(code: string): void {
    this.rooms.delete(code);
  }

  toPublicRoomState(room: Room): PublicRoomState {
    return {
      code: room.code,
      status: room.status,
      players: room.players.map((p) => ({ id: p.id, name: p.name, isHost: p.isHost, connected: p.socketId !== null })),
      settings: room.settings,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
    };
  }

  roomCount(): number {
    return this.rooms.size;
  }

  /** 誰も接続していないまま TTL を過ぎた部屋の合言葉（消したもの）。 */
  purgeStaleRooms(): string[] {
    const limit = this.now() - EMPTY_ROOM_TTL_MS;
    const purged: string[] = [];
    for (const [code, room] of this.rooms) {
      if (room.emptySince !== null && room.emptySince < limit) {
        this.rooms.delete(code);
        purged.push(code);
      }
    }
    return purged;
  }

  private createPlayer(name: string, isHost: boolean): { player: RoomPlayer; rawToken: string } {
    const rawToken = randomBytes(24).toString('base64url');
    return { player: { id: randomUUID(), name, isHost, reconnectTokenHash: hashReconnectToken(rawToken), socketId: null }, rawToken };
  }

  private refreshEmptySince(room: Room): void {
    room.emptySince = room.players.some((p) => p.socketId !== null) ? null : this.now();
  }

  private generateCode(): string | null {
    for (let attempt = 0; attempt < 100; attempt++) {
      const bytes = randomBytes(CODE_LENGTH);
      let code = '';
      for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[(bytes[i] as number) % CODE_ALPHABET.length];
      if (!this.rooms.has(code)) return code;
    }
    return null;
  }
}
