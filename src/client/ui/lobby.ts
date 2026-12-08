/**
 * オンライン対戦の入口（部屋を作る・合言葉で入る）と、部屋の待合室（メンバー・招待URL・ホストの設定）。
 */

import { MAX_PLAYERS, MIN_PLAYERS } from '../../shared/types.js';
import { CPU_NAMES, TURN_TIMEOUT_CHOICES, type CpuSpeed, type PublicRoomState, type RoomSettings } from '../../shared/online.js';
import { rulesSummary } from './settings.js';
import { readRules, rulesFieldset } from './startScreen.js';

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export interface EntryHandlers {
  onCreate(name: string): void;
  onJoin(code: string, name: string): void;
  /** この端末で前に入っていた席に戻る（なければ null）。 */
  onResume: (() => void) | null;
}

export interface EntryOptions {
  readonly name: string;
  readonly code: string;
  readonly error: string | null;
  /** 前に入っていた席の説明（「合言葉 ABCD・名前 X」）。 */
  readonly resumeLabel: string | null;
}

export function renderEntry(root: HTMLElement, o: EntryOptions, h: EntryHandlers): void {
  root.innerHTML = `
  <div class="start">
    <h1>ラビットフェスタ <small>オンライン対戦</small></h1>
    ${o.error !== null ? `<div class="lobby-error" data-testid="entry-error">${esc(o.error)}</div>` : ''}
    ${
      o.resumeLabel !== null
        ? `<div class="lobby-panel"><h2>前の席に戻る</h2><p>${esc(o.resumeLabel)}</p><div class="action-row"><button class="primary" data-testid="resume-btn" id="resume-btn">この席に戻る</button></div></div>`
        : ''
    }
    <form class="lobby-panel" id="entry-form">
      <h2>あなたの名前</h2>
      <div class="entry-row"><input name="name" maxlength="12" required value="${esc(o.name)}" placeholder="名前" data-testid="entry-name"></div>
      <h2>部屋を作る</h2>
      <div class="entry-row"><button class="primary" type="submit" name="mode" value="create" data-testid="create-room">部屋を作る（あなたがホスト）</button></div>
      <h2>合言葉で入る</h2>
      <div class="entry-row">
        <input name="code" maxlength="4" value="${esc(o.code)}" placeholder="ABCD" autocomplete="off" data-testid="entry-code">
        <button type="submit" name="mode" value="join" data-testid="join-room">入る</button>
      </div>
    </form>
    <p><a class="button" href="./">← ひとりで遊ぶ（CPU対戦）へ</a></p>
  </div>`;
  const form = root.querySelector<HTMLFormElement>('#entry-form');
  form?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const fd = new FormData(form);
    const name = String(fd.get('name') ?? '').trim();
    if (name === '') return;
    const mode = (ev.submitter as HTMLButtonElement | null)?.value ?? 'create';
    if (mode === 'join') {
      const code = String(fd.get('code') ?? '').trim().toUpperCase();
      if (code !== '') h.onJoin(code, name);
    } else {
      h.onCreate(name);
    }
  });
  if (h.onResume !== null) {
    const resume = h.onResume;
    root.querySelector('#resume-btn')?.addEventListener('click', () => resume());
  }
}

export function renderMessage(root: HTMLElement, title: string, text: string, button: { label: string; onClick: () => void } | null): void {
  root.innerHTML = `
  <div class="start">
    <h1>ラビットフェスタ <small>オンライン対戦</small></h1>
    <div class="lobby-panel" data-testid="online-message"><h2>${esc(title)}</h2><p>${esc(text)}</p>
    ${button !== null ? `<div class="action-row"><button class="primary" id="msg-btn">${esc(button.label)}</button></div>` : ''}</div>
  </div>`;
  if (button !== null) root.querySelector('#msg-btn')?.addEventListener('click', () => button.onClick());
}

export interface LobbyHandlers {
  onSettings(settings: RoomSettings): void;
  onStart(): void;
  onLeave(): void;
}

function speedLabel(s: CpuSpeed): string {
  return s === 'slow' ? 'ゆっくり' : s === 'normal' ? 'ふつう' : 'はやい';
}

function membersHtml(room: PublicRoomState, selfId: string): string {
  const humans = room.players.map(
    (p) =>
      `<li data-testid="member">${esc(p.name)}${p.isHost ? ' <span class="tag parent">ホスト</span>' : ''}${p.id === selfId ? ' （あなた）' : ''}${p.connected ? '' : ' <span class="tag seat-tag">切断中</span>'}</li>`,
  );
  const cpus = Math.max(0, room.settings.seatCount - room.players.length);
  const cpuItems = Array.from({ length: cpus }, (_, i) => `<li class="cpu">${esc(CPU_NAMES[i] ?? `CPU${i + 1}`)}（CPU）</li>`);
  return `<ul class="lobby-players">${humans.join('')}${cpuItems.join('')}</ul>
    <p class="muted">人 ${room.players.length}人＋CPU ${cpus}人（合計${room.settings.seatCount}人）。人は${MAX_PLAYERS}人まで入れます。</p>`;
}

function settingsSummary(s: RoomSettings): string {
  return `${s.seatCount}人で遊ぶ・手番の制限時間 ${s.turnTimeoutSec === 0 ? 'なし' : `${s.turnTimeoutSec}秒`}・CPUの速さ ${speedLabel(s.cpuSpeed)}・ライフ ${s.rules.startingLives}`;
}

function hostSettingsForm(room: PublicRoomState): string {
  const s = room.settings;
  const minSeats = Math.max(MIN_PLAYERS, room.players.length);
  const seats = [3, 4, 5].filter((n) => n <= MAX_PLAYERS);
  return `
    <form id="room-settings" class="start-form">
      <fieldset>
        <legend>部屋の設定</legend>
        <div class="radio-row">人数（空いた席はCPU）：
          ${seats.map((n) => `<label><input type="radio" name="seatCount" value="${n}" ${s.seatCount === n ? 'checked' : ''} ${n < minSeats ? 'disabled' : ''}> ${n}人</label>`).join('')}
        </div>
        <label>手番の制限時間（過ぎるとCPUが代わりに1手動かす）
          <select name="turnTimeoutSec">${TURN_TIMEOUT_CHOICES.map((t) => `<option value="${t}" ${s.turnTimeoutSec === t ? 'selected' : ''}>${t === 0 ? 'なし（切断中の人だけCPUが代わりに動かす）' : `${t}秒`}</option>`).join('')}</select></label>
        <div class="radio-row">CPUの速さ：
          ${(['slow', 'normal', 'fast'] as CpuSpeed[]).map((sp) => `<label><input type="radio" name="cpuSpeed" value="${sp}" ${s.cpuSpeed === sp ? 'checked' : ''}> ${speedLabel(sp)}</label>`).join('')}
        </div>
      </fieldset>
      ${rulesFieldset(s.rules)}
    </form>`;
}

/**
 * 待合室。ホストの設定フォームは、ホストが入力している途中で消えないよう、初めの1回だけ作る。
 */
export function renderLobby(root: HTMLElement, room: PublicRoomState, selfId: string, notice: string | null, h: LobbyHandlers): void {
  const me = room.players.find((p) => p.id === selfId);
  const isHost = me?.isHost ?? false;
  const url = `${location.origin}${location.pathname}?room=${room.code}`;
  const shell = root.querySelector<HTMLElement>('#lobby');
  if (shell === null || shell.dataset.host !== String(isHost)) {
    root.innerHTML = `
    <div class="start" id="lobby" data-host="${isHost}">
      <h1>ラビットフェスタ <small>オンライン対戦・部屋</small></h1>
      <div id="lobby-notice"></div>
      <div class="lobby-panel">
        <h2>合言葉</h2>
        <div class="lobby-code" data-testid="room-code">${esc(room.code)}</div>
        <div class="lobby-url"><input readonly value="${esc(url)}" data-testid="room-url"><button type="button" id="copy-url">URLをコピー</button></div>
        <p class="muted">友達にはこの合言葉かURLを送ってください。</p>
      </div>
      <div class="lobby-panel"><h2>メンバー</h2><div id="lobby-members"></div></div>
      <div class="lobby-panel"><div id="lobby-settings"></div></div>
      <div class="action-row" id="lobby-actions"></div>
    </div>`;

    root.querySelector('#copy-url')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(url).catch(() => undefined);
    });
    if (isHost) {
      const box = root.querySelector('#lobby-settings') as HTMLElement;
      box.innerHTML = hostSettingsForm(room);
      const form = box.querySelector<HTMLFormElement>('#room-settings') as HTMLFormElement;
      form.addEventListener('change', () => {
        const fd = new FormData(form);
        h.onSettings({
          seatCount: Number(fd.get('seatCount')) || room.settings.seatCount,
          turnTimeoutSec: Number(fd.get('turnTimeoutSec')),
          cpuSpeed: (fd.get('cpuSpeed') as CpuSpeed) ?? 'normal',
          rules: readRules(fd),
        });
      });
      form.addEventListener('submit', (ev) => ev.preventDefault());
    }
  }
  (root.querySelector('#lobby-notice') as HTMLElement).innerHTML = notice !== null ? `<div class="lobby-notice" data-testid="lobby-notice">${esc(notice)}</div>` : '';
  (root.querySelector('#lobby-members') as HTMLElement).innerHTML = membersHtml(room, selfId);
  if (isHost) {
    // 人が増えて選べなくなった人数を消す
    const minSeats = Math.max(MIN_PLAYERS, room.players.length);
    root.querySelectorAll<HTMLInputElement>('#room-settings input[name="seatCount"]').forEach((el) => {
      el.disabled = Number(el.value) < minSeats;
      el.checked = Number(el.value) === room.settings.seatCount;
    });
  } else {
    (root.querySelector('#lobby-settings') as HTMLElement).innerHTML = `<h2>ホストの設定</h2><p data-testid="settings-summary">${esc(settingsSummary(room.settings))}</p><p data-testid="rules-summary">ルール：${esc(rulesSummary(room.settings.rules))}</p><p class="muted">ホストがゲームを始めるのを待っています…</p>`;
  }
  const actions = root.querySelector('#lobby-actions') as HTMLElement;
  actions.innerHTML = `${isHost ? '<button class="primary big" data-testid="start-online" id="start-online">ゲーム開始</button>' : ''}<button id="leave-room" data-testid="leave-lobby">部屋を出る</button>`;
  actions.querySelector('#start-online')?.addEventListener('click', () => h.onStart());
  actions.querySelector('#leave-room')?.addEventListener('click', () => h.onLeave());
}
