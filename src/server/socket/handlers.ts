/**
 * Socket.IO のイベント配線。
 *
 * 原則（サーバー権威）：
 * - クライアントから来た値はここ・RoomStore・OnlineGame（エンジン）で検証する。信用しない。
 * - ゲームの情報は人ごとに `toPlayerView`（自分の手札だけ）を個別の socket へ送る。部屋全体へは送らない。
 * - 再接続トークンは本人の socket にだけ送る。
 * - 1 socket = 1 部屋 = 1 人。
 */

import type { Server, Socket } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/online.js';
import { normalizeRoomSettings } from '../../shared/online.js';
import type { Rng } from '../../shared/types.js';
import { MAX_PLAYERS } from '../../shared/types.js';
import { type Entry, type Room, type RoomStore, type StoreResult } from '../rooms/roomStore.js';
import { DEFAULT_TIMING, OnlineGame, realScheduler, type GameTiming, type Scheduler } from '../game/onlineGame.js';

type AppServer = Server<ClientToServerEvents, ServerToClientEvents>;
type AppSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const NOT_IN_ROOM = { code: 'NOT_IN_ROOM', message: '部屋に入っていません' } as const;
const ALREADY_IN_ROOM = { code: 'ALREADY_IN_ROOM', message: 'すでに別の部屋に入っています' } as const;
const NO_GAME = { code: 'NO_GAME', message: 'ゲームが始まっていません' } as const;

export interface HandlerOptions {
  readonly rng?: Rng;
  readonly timing?: GameTiming;
  readonly scheduler?: Scheduler;
}

export interface GameRegistry {
  getGame(code: string): OnlineGame | undefined;
  /** 誰も接続していないまま長く経った部屋とゲームを片付ける。 */
  purgeStale(): void;
}

export function registerSocketHandlers(io: AppServer, store: RoomStore, opts: HandlerOptions = {}): GameRegistry {
  const games = new Map<string, OnlineGame>();

  function connected(room: Room, playerId: string): boolean {
    return room.players.some((p) => p.id === playerId && p.socketId !== null);
  }

  function broadcastRoom(room: Room): void {
    if (store.getRoom(room.code) === undefined) return;
    io.to(room.code).emit('room:state', store.toPublicRoomState(room));
  }

  /** 人ごとに、その人から見える情報だけを送る。 */
  function broadcastGame(room: Room): void {
    const game = games.get(room.code);
    if (game === undefined || store.getRoom(room.code) === undefined) return;
    for (const p of room.players) {
      if (p.socketId === null) continue;
      const msg = game.message(p.id);
      if (msg !== null) io.to(p.socketId).emit('game:state', msg);
    }
  }

  function purgeStale(): void {
    for (const code of store.purgeStaleRooms()) {
      games.get(code)?.dispose();
      games.delete(code);
    }
  }

  function endGame(room: Room): void {
    games.get(room.code)?.dispose();
    games.delete(room.code);
  }

  function startGame(room: Room): void {
    endGame(room);
    room.status = 'playing';
    const game = new OnlineGame(
      room.players.map((p) => ({ id: p.id, name: p.name })),
      room.settings,
      { isConnected: (id) => connected(room, id), onChange: () => broadcastGame(room) },
      opts.rng ?? Math.random,
      opts.timing ?? DEFAULT_TIMING,
      opts.scheduler ?? realScheduler,
    );
    games.set(room.code, game);
  }

  function handleEntry(socket: AppSocket, result: StoreResult<Entry>): void {
    if (!result.ok) {
      socket.emit('room:error', { code: result.code, message: result.message });
      return;
    }
    const { room, player, rawReconnectToken } = result.value;
    const { previousSocketId } = store.attachSocket(room, player, socket.id);
    void socket.join(room.code);
    if (previousSocketId !== null) {
      const prev = io.sockets.sockets.get(previousSocketId);
      if (prev !== undefined) {
        prev.emit('session:replaced', { message: '別のタブ・端末で同じ席に入り直しました' });
        prev.disconnect(true);
      }
    }
    socket.emit('room:joined', { self: { playerId: player.id, reconnectToken: rawReconnectToken }, room: store.toPublicRoomState(room) });
    broadcastRoom(room);
    games.get(room.code)?.connectionChanged();
    broadcastGame(room);
  }

  function withRoom(socket: AppSocket, fn: (room: Room, playerId: string, isHost: boolean) => void): void {
    const b = store.getBySocket(socket.id);
    if (b === null) {
      socket.emit('room:error', NOT_IN_ROOM);
      return;
    }
    fn(b.room, b.player.id, b.player.isHost);
  }

  function withGame(socket: AppSocket, fn: (game: OnlineGame, room: Room, playerId: string) => void): void {
    withRoom(socket, (room, playerId) => {
      const game = games.get(room.code);
      if (game === undefined) {
        socket.emit('game:error', NO_GAME);
        return;
      }
      fn(game, room, playerId);
    });
  }

  function isHostOf(room: Room, playerId: string): boolean {
    return room.players.some((p) => p.id === playerId && p.isHost);
  }

  function report(socket: AppSocket, r: { ok: true } | { ok: false; code: string; message: string }): void {
    if (!r.ok) socket.emit('game:error', { code: r.code, message: r.message });
  }

  io.on('connection', (socket: AppSocket) => {
    socket.on('room:create', (payload) => {
      if (store.isSocketBound(socket.id)) return void socket.emit('room:error', ALREADY_IN_ROOM);
      purgeStale();
      handleEntry(socket, store.createRoom(payload?.name));
    });

    socket.on('room:join', (payload) => {
      if (store.isSocketBound(socket.id)) return void socket.emit('room:error', ALREADY_IN_ROOM);
      handleEntry(socket, store.joinRoom(payload?.code, payload?.name));
    });

    socket.on('room:reconnect', (payload) => {
      if (store.isSocketBound(socket.id)) return void socket.emit('room:error', ALREADY_IN_ROOM);
      handleEntry(socket, store.reconnect(payload?.code, payload?.reconnectToken));
    });

    socket.on('room:check', (payload, ack) => {
      if (typeof ack !== 'function') return;
      ack(store.hasSeat(payload?.code, payload?.reconnectToken));
    });

    socket.on('room:leave', () => {
      const b = store.getBySocket(socket.id);
      if (b === null) return;
      const { room, player } = b;
      void socket.leave(room.code);
      // ゲーム中に抜けた人の席は、このゲームの終わりまでCPUが受け持つ
      games.get(room.code)?.releaseSeat(player.id);
      const deleted = store.leave(room, player);
      socket.emit('room:left');
      if (deleted) {
        endGame(room);
        return;
      }
      broadcastRoom(room);
    });

    socket.on('disconnect', () => {
      const left = store.detachSocket(socket.id);
      if (left === null) return;
      broadcastRoom(left.room);
      const game = games.get(left.room.code);
      if (game !== undefined) {
        game.connectionChanged();
        broadcastGame(left.room);
      }
    });

    socket.on('room:settings', (payload) => {
      withRoom(socket, (room, _id, isHost) => {
        if (!isHost) return void socket.emit('room:error', { code: 'NOT_HOST', message: '設定を変えられるのはホストだけです' });
        if (room.status !== 'lobby') return void socket.emit('room:error', { code: 'INVALID_PHASE', message: 'ゲーム中は設定を変えられません' });
        const next = normalizeRoomSettings(payload?.settings, room.settings);
        room.settings = { ...next, seatCount: Math.min(MAX_PLAYERS, Math.max(next.seatCount, room.players.length)) };
        broadcastRoom(room);
      });
    });

    socket.on('game:start', () => {
      withRoom(socket, (room, _id, isHost) => {
        if (!isHost) return void socket.emit('game:error', { code: 'NOT_HOST', message: 'ゲームを始められるのはホストだけです' });
        if (room.status !== 'lobby') return void socket.emit('game:error', { code: 'INVALID_PHASE', message: 'もうゲームを始めています' });
        startGame(room);
        broadcastRoom(room);
        broadcastGame(room);
      });
    });

    socket.on('game:action', (payload) => {
      withGame(socket, (game, _room, playerId) => report(socket, game.act(playerId, payload?.action)));
    });

    socket.on('game:nextRound', () => {
      withGame(socket, (game, _room, playerId) => {
        // 同時に何人か押しても、最初の1回だけ進める（あとの人はもう次のラウンド）
        if (game.state.phase !== 'roundEnd') return;
        report(socket, game.nextRound(playerId));
      });
    });

    socket.on('game:newGame', () => {
      withGame(socket, (game, room, playerId) => {
        if (!isHostOf(room, playerId)) return void socket.emit('game:error', { code: 'NOT_HOST', message: 'もう一度始められるのはホストだけです' });
        if (game.state.phase !== 'gameOver') return;
        report(socket, game.newGame(playerId));
      });
    });

    socket.on('game:backToLobby', () => {
      withRoom(socket, (room, _id, isHost) => {
        if (!isHost) return void socket.emit('game:error', { code: 'NOT_HOST', message: 'テーブルを作り直せるのはホストだけです' });
        if (room.status === 'lobby') return;
        // ゲームの途中でも終えて待合室へ（ホストが設定を選び直して、同じメンバーで始め直す）
        const game = games.get(room.code);
        const midGame = game !== undefined && game.state.phase !== 'gameOver';
        endGame(room);
        room.status = 'lobby';
        const host = room.players.find((p) => p.isHost)?.name ?? 'ホスト';
        io.to(room.code).emit('room:notice', {
          message: midGame ? `${host}さんがテーブルを作り直しました。いまのゲームは終わりです。` : `${host}さんが次のゲームの設定を選んでいます。`,
        });
        broadcastRoom(room);
      });
    });
  });

  return { getGame: (code) => games.get(code), purgeStale };
}
