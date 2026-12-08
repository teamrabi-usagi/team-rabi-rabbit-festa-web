/**
 * オンライン対戦の進行役（クライアント側）。サーバーから届く自分用の情報（OnlineGameMessage）で画面を描き、
 * 操作はサーバーへ送るだけ（ルールの判定はサーバー）。出せるかどうかの表示は、見える情報から組み立てた状態で判定する。
 */

import type { Action } from '../../shared/game/engine.js';
import { stateFromView } from '../../shared/game/view.js';
import type { GameState } from '../../shared/game/state.js';
import type { OnlineGameMessage, PublicRoomState, SelfIdentity } from '../../shared/online.js';
import { eightCutCardId, setDeckLayout } from '../../shared/rules/cards.js';
import { setEightCutCard } from '../ui/cardArt.js';
import type { OnlineInfo } from '../ui/gameView.js';
import { renderEntry, renderLobby, renderMessage } from '../ui/lobby.js';
import { createTable, type Table } from '../table.js';
import { clearSession, createSocket, loadDeviceSession, loadName, loadTabSession, saveName, saveSession, type AppSocket } from './session.js';

export function startOnlineApp(root: HTMLElement, initialCode: string): void {
  const socket: AppSocket = createSocket();
  let self: SelfIdentity | null = null;
  let myName = loadName();
  let room: PublicRoomState | null = null;
  let msg: OnlineGameMessage | null = null;
  let derived: GameState | null = null;
  /** サーバーの時計との差（サーバー − 手元）。 */
  let clockSkew = 0;
  let table: Table | null = null;
  let entryError: string | null = null;
  let entryCode = initialCode.toUpperCase();
  /** 自分で部屋を出た・別のタブに席を渡した（自動で入り直さない）。 */
  let stopped = false;
  /** 待合室に出すお知らせ（ホストがテーブルを作り直した など）。 */
  let notice: string | null = null;
  /** この端末の席が使えるか確かめた結果（合言葉＋トークン → 使える）。 */
  const checked = new Map<string, boolean>();

  // デバッグ・確認用（Playwright などから読む。自分に見える情報だけ）
  (window as unknown as { __rabbitOnline?: unknown }).__rabbitOnline = {
    get message() {
      return msg;
    },
    get room() {
      return room;
    },
    get self() {
      return self === null ? null : { playerId: self.playerId };
    },
  };

  function setUrl(code: string | null): void {
    history.replaceState(null, '', code === null ? '?online=1' : `?room=${code}`);
  }

  function dropTable(): void {
    table?.destroy();
    table = null;
  }

  function showEntry(): void {
    dropTable();
    const device = loadDeviceSession();
    let resumable = device !== null && (entryCode === '' || entryCode === device.code) ? device : null;
    if (resumable !== null) {
      const key = `${resumable.code}:${resumable.reconnectToken}`;
      const known = checked.get(key);
      if (known === undefined) {
        // 部屋がもう消えていないか、サーバーに確かめてから「前の席に戻る」を出す
        const r = resumable;
        socket.emit('room:check', { code: r.code, reconnectToken: r.reconnectToken }, (valid) => {
          checked.set(key, valid);
          if (!valid) forgetStaleSeat(r.code);
          if (self === null && !stopped) showEntry();
        });
        resumable = null;
      } else if (!known) {
        resumable = null;
      }
    }
    renderEntry(
      root,
      {
        name: myName,
        code: entryCode,
        error: entryError,
        resumeLabel: resumable === null ? null : `合言葉 ${resumable.code}${resumable.name !== '' ? `・名前「${resumable.name}」` : ''}`,
      },
      {
        onCreate(name) {
          remember(name);
          socket.emit('room:create', { name });
        },
        onJoin(code, name) {
          remember(name);
          entryCode = code;
          socket.emit('room:join', { code, name });
        },
        onResume:
          resumable === null
            ? null
            : () => {
                myName = resumable.name;
                socket.emit('room:reconnect', { code: resumable.code, reconnectToken: resumable.reconnectToken });
              },
      },
    );
  }

  /** 保存していた席の部屋が消えていた：席の情報を捨てて、入口（新しく作る・合言葉で入る）に戻す。 */
  function forgetStaleSeat(code: string): void {
    clearSession();
    if (entryCode === code) entryCode = '';
    setUrl(null);
  }

  function remember(name: string): void {
    myName = name;
    saveName(name);
  }

  function onlineInfo(): OnlineInfo | null {
    if (msg === null || room === null || self === null) return null;
    const me = room.players.find((p) => p.id === self?.playerId);
    const tags = msg.seats.map((s) => (s.playerId === null ? 'CPU' : !s.connected ? '切断中' : s.auto ? '自動' : null));
    return { code: room.code, isHost: me?.isHost ?? false, seatTags: tags, secondsLeft: secondsLeft() };
  }

  function secondsLeft(): number | null {
    if (msg === null || msg.turnDeadline === null) return null;
    return Math.ceil((msg.turnDeadline - (Date.now() + clockSkew)) / 1000);
  }

  function ensureTable(): Table {
    if (table !== null) return table;
    table = createTable(
      root,
      {
        seat: () => msg?.seat ?? 0,
        state: () => derived as GameState,
        view: () => (msg as OnlineGameMessage).view,
        act(action: Action) {
          socket.emit('game:action', { action });
          return null;
        },
        nextRound: () => socket.emit('game:nextRound'),
        newGame: () => socket.emit('game:newGame'),
        toLobby: () => socket.emit('game:backToLobby'),
        exit: () => leave(),
        online: onlineInfo,
      },
      'normal',
    );
    return table;
  }

  function leave(): void {
    stopped = true;
    socket.emit('room:leave');
    clearSession();
    self = null;
    room = null;
    msg = null;
    dropTable();
    renderMessage(root, '部屋を出ています…', '', null);
    // サーバーが席を片付けてから（room:left）開始画面へ。返事がなくても少し待って移る。
    const go = (): void => {
      location.href = './';
    };
    socket.once('room:left', go);
    setTimeout(go, 1500);
  }

  function render(): void {
    if (self === null || room === null) return;
    if (room.status === 'lobby') {
      msg = null;
      dropTable();
      renderLobby(root, room, self.playerId, notice, {
        onSettings: (settings) => socket.emit('room:settings', { settings }),
        onStart: () => socket.emit('game:start'),
        onLeave: () => leave(),
      });
      return;
    }
    if (msg === null) {
      renderMessage(root, 'ゲームを準備しています…', '少しお待ちください。', null);
      return;
    }
    ensureTable().render();
  }

  socket.on('connect', () => {
    if (stopped) return;
    const tab = loadTabSession();
    if (tab !== null && (entryCode === '' || entryCode === tab.code)) {
      renderMessage(root, '席に戻っています…', `合言葉 ${tab.code}`, null);
      myName = tab.name || myName;
      socket.emit('room:reconnect', { code: tab.code, reconnectToken: tab.reconnectToken });
      return;
    }
    if (self === null) showEntry();
  });

  socket.on('disconnect', () => {
    if (stopped || self === null) return;
    // socket.io が自動でつなぎ直す。つながったら connect でこのタブの席に戻る。
    self = null;
    dropTable();
    renderMessage(root, '接続が切れました', 'つなぎ直しています…', null);
  });

  socket.on('room:joined', (payload) => {
    self = payload.self;
    room = payload.room;
    entryError = null;
    entryCode = payload.room.code;
    const me = payload.room.players.find((p) => p.id === payload.self.playerId);
    saveSession({ code: payload.room.code, reconnectToken: payload.self.reconnectToken, name: me?.name ?? myName });
    setUrl(payload.room.code);
    render();
  });

  socket.on('room:state', (next) => {
    if (room !== null && room.status === 'lobby' && next.status === 'playing') notice = null;
    room = next;
    render();
  });

  socket.on('room:notice', (payload) => {
    notice = payload.message;
    if (table !== null) table.setFlash(payload.message);
  });

  socket.on('game:state', (next) => {
    const prev = msg;
    msg = next;
    clockSkew = next.serverNow - Date.now();
    setDeckLayout(next.view.options.deckLayout ?? 'small-strong');
    setEightCutCard(eightCutCardId(next.view.options.eightCutCard));
    derived = stateFromView(next.view);
    if (table !== null) {
      const wasMyTurn = prev !== null && prev.view.turn === prev.seat && (prev.view.phase === 'build' || prev.view.phase === 'play');
      const isMyTurn = next.view.turn === next.seat && (next.view.phase === 'build' || next.view.phase === 'play');
      const hand = new Set(next.view.myHand);
      // 手番が移った・ラウンドが変わったら選択を消す。手札から消えたカードは選択から外す。
      if ((wasMyTurn && !isMyTurn) || prev?.view.roundNo !== next.view.roundNo || prev?.view.phase !== next.view.phase) {
        table.resetSelection();
      }
      table.ui.selected = table.ui.selected.filter((id) => hand.has(id));
    }
    if (self !== null && room !== null && room.status === 'playing') render();
  });

  socket.on('game:error', (err) => {
    if (table === null) return;
    table.setFlash(err.message);
    table.render();
  });

  socket.on('room:error', (err) => {
    if (self === null) {
      // 入る・戻るのに失敗した：保存した席は使えないので消して、入口へ
      if (err.code === 'ROOM_NOT_FOUND' || err.code === 'INVALID_TOKEN') {
        const stale = loadTabSession() ?? loadDeviceSession();
        forgetStaleSeat(stale?.code ?? entryCode);
        entryCode = '';
        entryError = `${err.message}。新しく部屋を作るか、合言葉で入ってください。`;
        showEntry();
        return;
      }
      entryError = err.message;
      showEntry();
    } else {
      console.warn('[room:error]', err);
    }
  });

  socket.on('session:replaced', (payload) => {
    stopped = true;
    self = null;
    dropTable();
    renderMessage(root, 'ほかのタブで開かれました', payload.message, {
      label: 'このタブで続ける',
      onClick: () => location.reload(),
    });
  });

  // 手番の残り時間の表示だけを1秒ごとに書き換える（画面全体は描き直さない）
  setInterval(() => {
    const el = root.querySelector<HTMLElement>('[data-testid="turn-timer"]');
    const s = secondsLeft();
    if (el === null || s === null) return;
    const v = Math.max(0, s);
    el.textContent = `⏱ ${v}秒`;
    el.classList.toggle('hurry', v <= 10);
  }, 1000);

  showConnecting();
  function showConnecting(): void {
    renderMessage(root, 'サーバーにつないでいます…', '少しお待ちください。', null);
  }
}
