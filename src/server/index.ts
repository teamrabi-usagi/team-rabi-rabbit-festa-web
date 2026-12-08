/**
 * Express + Socket.IO のエントリポイント（GOTOJAIL! と同じ「1 Web Service」構成）。
 *
 * dev: Vite が :5173 でクライアントを配り、`/socket.io` を :3000 のこのサーバーへ proxy する。
 * prod: `npm run build` のあと、このサーバーが dist/client を同じ場所から配る。
 * 部屋とゲームはプロセス内のメモリだけに置く（再起動・再デプロイで消える）。
 */

import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '../shared/online.js';
import { DEFAULT_TURN_TIMEOUT_SEC, TURN_TIMEOUT_CHOICES } from '../shared/online.js';
import { RoomStore } from './rooms/roomStore.js';
import { registerSocketHandlers } from './socket/handlers.js';
import { DEFAULT_TIMING } from './game/onlineGame.js';

const PORT = Number(process.env['PORT'] ?? 3000);

/** 手番の制限時間の既定値（秒）。部屋ごとにホストが変えられる。 */
const envTimeout = Number(process.env['TURN_TIMEOUT_SEC']);
const defaultTurnTimeoutSec = TURN_TIMEOUT_CHOICES.includes(envTimeout) ? envTimeout : DEFAULT_TURN_TIMEOUT_SEC;
/** 切断中の人の手番で、CPUが代わりに動かすまでの猶予（秒）。 */
const envGrace = Number(process.env['DISCONNECT_GRACE_SEC']);
const disconnectedGraceMs = Number.isFinite(envGrace) && envGrace >= 0 ? envGrace * 1000 : DEFAULT_TIMING.disconnectedGraceMs;

// dev は <repo>/src/server、prod は <repo>/dist/server から動くので、どちらも ../../dist/client がビルド済みクライアント。
const here = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(here, '../../dist/client');

const app = express();
const httpServer = createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer);

const store = new RoomStore(defaultTurnTimeoutSec);
const registry = registerSocketHandlers(io, store, { timing: { ...DEFAULT_TIMING, disconnectedGraceMs } });

// 誰も接続していない部屋を定期的に片付ける。
setInterval(() => registry.purgeStale(), 10 * 60 * 1000).unref();

app.get('/healthz', (_req, res) => {
  res.json({ ok: true, rooms: store.roomCount() });
});

app.use(express.static(clientDist));

httpServer.listen(PORT, () => {
  console.log(`[rabbit-festa-web] server listening on http://localhost:${PORT} (rooms are in-memory only)`);
});
