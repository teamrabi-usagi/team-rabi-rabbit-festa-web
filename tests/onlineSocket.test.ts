import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ClientToServerEvents, OnlineGameMessage, PublicRoomState, SelfIdentity, ServerToClientEvents } from '../src/shared/online.js';
import { RoomStore } from '../src/server/rooms/roomStore.js';
import { registerSocketHandlers, type GameRegistry } from '../src/server/socket/handlers.js';
import { canPass, playOptions, type Action } from '../src/shared/game/engine.js';
import { stateFromView } from '../src/shared/game/view.js';
import { seededRng } from './rng.js';

type Client = ClientSocket<ServerToClientEvents, ClientToServerEvents>;
type Joined = { self: SelfIdentity; room: PublicRoomState };

function once<T>(c: Client, event: keyof ServerToClientEvents | 'connect'): Promise<T> {
  return new Promise((resolve) => c.once(event as never, resolve as never));
}

/** 条件に合う game:state が来るまで待つ（もう来ているならそれ）。 */
function waitState(c: Client, latest: Map<Client, OnlineGameMessage>, pred: (m: OnlineGameMessage) => boolean, ms = 8000): Promise<OnlineGameMessage> {
  const now = latest.get(c);
  if (now !== undefined && pred(now)) return Promise.resolve(now);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      c.off('game:state', on);
      reject(new Error('waitState timeout'));
    }, ms);
    const on = (m: OnlineGameMessage): void => {
      if (pred(m)) {
        clearTimeout(timer);
        c.off('game:state', on);
        resolve(m);
      }
    };
    c.on('game:state', on);
  });
}

/** 人の席の簡単な打ち方：構築はそのまま、出せるならいちばん弱い1枚、出せないならパス（見える情報だけで決める）。 */
function simpleAction(m: OnlineGameMessage): Action {
  const v = m.view;
  if (v.phase === 'build') return { type: 'build', discard: [] };
  if (v.pendingSwap) return { type: 'swapDiscard', card: v.myHand[0] as number };
  if (v.pendingTake !== null) return { type: 'takeField', take: false };
  const s = stateFromView(v);
  if (canPass(s, m.seat)) return { type: 'pass' };
  for (const id of v.myHand) {
    const opts = playOptions(s, m.seat, [id], false);
    if (opts.length > 0) return { type: 'play', cards: [id], kind: opts[0]!.kind };
  }
  return { type: 'play', cards: [], wild: true };
}

describe('オンライン対戦（Socket.IO）', () => {
  let httpServer: ReturnType<typeof createServer>;
  let io: Server<ClientToServerEvents, ServerToClientEvents>;
  let baseUrl: string;
  let clients: Client[] = [];
  let registry: GameRegistry;
  const latest = new Map<Client, OnlineGameMessage>();

  beforeEach(async () => {
    const store = new RoomStore(60);
    httpServer = createServer();
    io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer);
    registry = registerSocketHandlers(io, store, {
      rng: seededRng(7),
      timing: { disconnectedGraceMs: 50, autoGraceMs: 50, rabbitEightPauseMs: 0, cpuDelayMs: 0 },
    });
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    baseUrl = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    for (const c of clients) c.disconnect();
    clients = [];
    latest.clear();
    await new Promise<void>((resolve) => io.close(() => resolve()));
  });

  async function connect(): Promise<Client> {
    const c: Client = ioClient(baseUrl, { forceNew: true, reconnection: false });
    clients.push(c);
    c.on('game:state', (m) => latest.set(c, m));
    await once(c, 'connect');
    return c;
  }

  async function roomWith(names: string[]): Promise<{ cs: Client[]; joined: Joined[]; code: string }> {
    const host = await connect();
    host.emit('room:create', { name: names[0]! });
    const hj = await once<Joined>(host, 'room:joined');
    const cs = [host];
    const joined = [hj];
    for (const name of names.slice(1)) {
      const c = await connect();
      c.emit('room:join', { code: hj.room.code.toLowerCase(), name });
      joined.push(await once<Joined>(c, 'room:joined'));
      cs.push(c);
    }
    return { cs, joined, code: hj.room.code };
  }

  it('部屋を作ると4文字の合言葉。合言葉（小文字でも）で入れる。ないの合言葉・空の名前は断られる', async () => {
    const { joined, code } = await roomWith(['ホスト', 'ともだち']);
    expect(code).toMatch(/^[A-Z2-9]{4}$/);
    expect(joined[0]!.room.players[0]!.isHost).toBe(true);
    expect(joined[1]!.room.players.map((p) => p.name)).toEqual(['ホスト', 'ともだち']);
    expect(JSON.stringify(joined[1]!.room)).not.toContain(joined[0]!.self.reconnectToken);

    const x = await connect();
    x.emit('room:join', { code: 'ZZZZ', name: 'だれか' });
    expect((await once<{ code: string }>(x, 'room:error')).code).toBe('ROOM_NOT_FOUND');
    x.emit('room:join', { code, name: '  ' });
    expect((await once<{ code: string }>(x, 'room:error')).code).toBe('INVALID_NAME');
  });

  it('ホストだけが設定を変えて開始できる。開始すると各自に自分の席・自分の手札だけが届き、空いた席はCPU', async () => {
    const { cs, joined, code } = await roomWith(['ホスト', 'ともだち']);
    const [host, friend] = cs as [Client, Client];

    friend.emit('room:settings', { settings: { seatCount: 5 } });
    expect((await once<{ code: string }>(friend, 'room:error')).code).toBe('NOT_HOST');
    friend.emit('game:start');
    expect((await once<{ code: string }>(friend, 'game:error')).code).toBe('NOT_HOST');

    host.emit('room:settings', { settings: { seatCount: 3, turnTimeoutSec: 0, cpuSpeed: 'fast', rules: { startingLives: 1 } } });
    const st = await once<PublicRoomState>(friend, 'room:state');
    expect(st.settings.seatCount).toBe(3);
    expect(st.settings.rules.startingLives).toBe(1);

    const pa = once<OnlineGameMessage>(host, 'game:state');
    const pb = once<OnlineGameMessage>(friend, 'game:state');
    host.emit('game:start');
    const [ma, mb] = await Promise.all([pa, pb]);
    expect(ma.seat).toBe(0);
    expect(mb.seat).toBe(1);
    expect(ma.view.players.map((p) => p.isCpu)).toEqual([false, false, true]);
    expect(ma.seats.map((s) => s.playerId)).toEqual([joined[0]!.self.playerId, joined[1]!.self.playerId, null]);

    // サーバーの本当の手札と比べる：自分の手札だけが届き、他人の手札はどこにもない
    const game = registry.getGame(code)!;
    expect(ma.view.myHand).toEqual(game.state.players[0]!.hand);
    expect(mb.view.myHand).toEqual(game.state.players[1]!.hand);
    for (const m of [ma, mb]) {
      const text = JSON.stringify(m);
      for (const key of ['"hand"', '"deck"', '"played"', '"ownDiscards"', 'reconnectToken']) expect(text).not.toContain(key);
    }
    expect(JSON.stringify(ma)).not.toContain(JSON.stringify(game.state.players[1]!.hand));

    // 始まった部屋には入れない
    const late = await connect();
    late.emit('room:join', { code, name: 'おそい' });
    expect((await once<{ code: string }>(late, 'room:error')).code).toBe('ROOM_ALREADY_STARTED');
  });

  it('手番でない人の操作は断られ、手番の人の操作で手番が進む。再接続トークンで同じ席に戻れる', async () => {
    const { cs, joined, code } = await roomWith(['ホスト', 'ともだち']);
    const [host, friend] = cs as [Client, Client];
    host.emit('room:settings', { settings: { seatCount: 3, turnTimeoutSec: 0 } });
    await once(host, 'room:state');
    host.emit('game:start');
    const game = await (async () => {
      await waitState(host, latest, () => true);
      return registry.getGame(code)!;
    })();
    // CPUの手番なら、人の手番まで待つ
    const first = await waitState(host, latest, (m) => m.view.turn === 0 || m.view.turn === 1);
    const turnSeat = first.view.turn;
    const [mover, waiter] = turnSeat === 0 ? [host, friend] : [friend, host];
    waiter.emit('game:action', { action: { type: 'build', discard: [] } });
    expect((await once<{ code: string }>(waiter, 'game:error')).code).toBe('not_your_turn');
    const before = game.state.version;
    mover.emit('game:action', { action: { type: 'build', discard: [] } });
    const after = await waitState(waiter, latest, (m) => m.view.version > before);
    expect(after.view.players[turnSeat]!.built).toBe(true);

    // 友達が切断 → 同じトークンでつなぎ直すと同じ席・同じ手札
    const handBefore = game.state.players[1]!.hand.slice();
    friend.disconnect();
    const again = await connect();
    again.emit('room:reconnect', { code, reconnectToken: joined[1]!.self.reconnectToken });
    const rj = await once<Joined>(again, 'room:joined');
    expect(rj.self.playerId).toBe(joined[1]!.self.playerId);
    const back = await waitState(again, latest, () => true);
    expect(back.seat).toBe(1);
    if (game.state.players[1]!.hand.length === handBefore.length) expect(back.view.myHand).toEqual(game.state.players[1]!.hand);

    // でたらめなトークンでは戻れない
    const bad = await connect();
    bad.emit('room:reconnect', { code, reconnectToken: 'nope' });
    expect((await once<{ code: string }>(bad, 'room:error')).code).toBe('INVALID_TOKEN');
  });

  it('2人＋CPU1人で、人は見える情報だけで操作して、ゲーム終了まで進む', async () => {
    const { cs } = await roomWith(['ホスト', 'ともだち']);
    const [host, friend] = cs as [Client, Client];
    host.emit('room:settings', { settings: { seatCount: 3, turnTimeoutSec: 0, rules: { startingLives: 1 } } });
    await once(host, 'room:state');
    for (const c of [host, friend]) {
      c.on('game:state', (m) => {
        const v = m.view;
        if (v.turn === m.seat && (v.phase === 'build' || v.phase === 'play') && !v.players[m.seat]!.out) {
          c.emit('game:action', { action: simpleAction(m) });
        }
      });
    }
    host.emit('game:start');
    const end = await waitState(host, latest, (m) => m.view.phase === 'gameOver' || m.view.phase === 'roundEnd', 20_000);
    expect(end.view.phase).toBe('gameOver');
    expect(end.view.loser).not.toBeNull();
    const fend = await waitState(friend, latest, (m) => m.view.phase === 'gameOver');
    expect(fend.view.loser).toBe(end.view.loser);

    // もう一度（同じ席）
    friend.emit('game:newGame');
    const again = await waitState(host, latest, (m) => m.view.phase !== 'gameOver');
    expect(again.view.roundNo).toBe(1);
  }, 30_000);

  it('ゲーム中に部屋を出た人の席はCPUになり、ほかの人だけで続く。全員出ると部屋は消える', async () => {
    const { cs, code } = await roomWith(['ホスト', 'ともだち']);
    const [host, friend] = cs as [Client, Client];
    host.emit('room:settings', { settings: { seatCount: 3, turnTimeoutSec: 0 } });
    await once(host, 'room:state');
    host.emit('game:start');
    await waitState(host, latest, () => true);
    friend.emit('room:leave');
    await once(friend, 'room:left');
    const m = await waitState(host, latest, (x) => x.seats[1]!.playerId === null);
    expect(m.view.players[1]!.isCpu).toBe(true);
    host.emit('room:leave');
    await once(host, 'room:left');
    expect(registry.getGame(code)).toBeUndefined();
  });
});
