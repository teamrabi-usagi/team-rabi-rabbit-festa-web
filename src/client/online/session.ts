/**
 * Socket.IO の接続と、席に戻るための情報（合言葉＋再接続トークン）の保存。
 *
 * サーバーのURLは直書きしない（dev は Vite の proxy、本番は同じ origin）。
 * 保存先はこのタブ（sessionStorage）と、この端末（localStorage）の両方。再読み込みならこのタブの情報ですぐ戻り、
 * ブラウザを閉じて開き直したときは、この端末の情報で「前の席に戻る」を選べる（同じブラウザの別タブで
 * 友達として入るときに、勝手に同じ席を奪わないよう、自動では戻らない）。トークンは本人の端末にだけ置き、サーバーが他の人へ送ることはない。
 */

import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '../../shared/online.js';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const STORAGE_KEY = 'rabbit-festa:session';
const NAME_KEY = 'rabbit-festa:name';

export interface StoredSession {
  readonly code: string;
  readonly reconnectToken: string;
  readonly name: string;
}

export function createSocket(): AppSocket {
  return io();
}

function parse(raw: string | null): StoredSession | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v === 'object' && v !== null && typeof (v as StoredSession).code === 'string' && typeof (v as StoredSession).reconnectToken === 'string') {
      const s = v as StoredSession;
      return { code: s.code, reconnectToken: s.reconnectToken, name: typeof s.name === 'string' ? s.name : '' };
    }
  } catch {
    // 壊れていたら使わない
  }
  return null;
}

export function saveSession(session: StoredSession): void {
  const raw = JSON.stringify(session);
  try {
    sessionStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // 書けない環境では席に戻れないだけ。進行は妨げない。
  }
  try {
    localStorage.setItem(STORAGE_KEY, raw);
  } catch {
    // 同上
  }
}

/** このタブの席（再読み込みならすぐ戻る）。 */
export function loadTabSession(): StoredSession | null {
  try {
    return parse(sessionStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** この端末で最後に入った席（ブラウザを開き直したとき、選んで戻る）。 */
export function loadDeviceSession(): StoredSession | null {
  try {
    return parse(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // 同上
  }
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 同上
  }
}

export function loadName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // 同上
  }
}
