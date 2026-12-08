/**
 * ゲーム画面の操作役（オフラインのCPU対戦とオンライン対戦で共通）。
 * 選択中のカードなどの画面の状態を持ち、クリックを Action にして TableSource へ渡す。
 * 出せるかどうかの判定はエンジンの関数をそのまま使う（オンラインでは stateFromView で組み立てた状態に対して）。
 */

import type { CardId } from '../shared/types.js';
import { abilityAvailability, canFesta, canPass, festaKind, isEight, overFestaOptions, playOptions, rabbitEightMatch, type Action } from '../shared/game/engine.js';
import type { GameState } from '../shared/game/state.js';
import type { PlayerView } from '../shared/game/view.js';
import { MAX_LEAD_SIZE } from '../shared/rules/combos.js';
import { pendingRabbitEight, renderGame, skipDirectionFlip, type Controls, type OnlineInfo, type UiState } from './ui/gameView.js';
import type { Speed } from './ui/settings.js';

export interface TableSource {
  /** 自分の席。 */
  seat(): number;
  /** 出せるかどうかの判定に使う状態（オフラインは本物、オンラインは見える情報から組み立てたもの）。 */
  state(): GameState;
  view(): PlayerView;
  /** 操作を送る。すぐ分かる失敗ならその理由を返す（オンラインは結果があとで届くので null）。 */
  act(action: Action): string | null;
  nextRound(): void;
  newGame(): void;
  exit(): void;
  /** オンラインのホストが部屋の設定に戻る。 */
  toLobby?(): void;
  /** ラビット8の演出を見終えた（オフラインはCPUを再開する）。 */
  rabbitEightClosed?(): void;
  /** CPUの速さ・スキップが変わった（オフラインだけ）。 */
  speedChanged?(): void;
  online?(): OnlineInfo | null;
}

export interface Table {
  readonly ui: UiState;
  render(): void;
  /** 操作が通ったあと・状態が変わったあとに、選択を消して描き直す。 */
  resetSelection(): void;
  setFlash(message: string | null): void;
  destroy(): void;
}

export function createTable(root: HTMLElement, src: TableSource, speed: Speed): Table {
  const ui: UiState = { selected: [], wildMode: false, kiriMode: false, dialog: null, flash: null, speed, skipping: false, rabbitShown: -1, summaryBack: false };
  let r8Timer: ReturnType<typeof setTimeout> | null = null;

  function isMyTurn(): boolean {
    const state = src.state();
    const me = state.players[src.seat()];
    return (state.phase === 'build' || state.phase === 'play') && state.turn === src.seat() && me !== undefined && !me.out;
  }

  /** 一度に選べる枚数（何もない場には3枚まで。場に合わせて出すときは場の枚数まで）。 */
  function maxSelect(): number {
    return Math.max(MAX_LEAD_SIZE, src.state().field?.size ?? 0);
  }

  function hasAnyPlay(): boolean {
    const state = src.state();
    const seat = src.seat();
    const hand = state.players[seat]?.hand ?? [];
    const n = hand.length;
    const max = maxSelect();
    const pick = (start: number, acc: CardId[]): boolean => {
      if (acc.length > 0 && playOptions(state, seat, acc, false).length) return true;
      if (acc.length >= max) return false;
      for (let i = start; i < n; i++) {
        if (pick(i + 1, [...acc, hand[i] as CardId])) return true;
      }
      return false;
    };
    return pick(0, []);
  }

  function controls(): Controls {
    const state = src.state();
    const seat = src.seat();
    const myTurn = isMyTurn();
    const me = state.players[seat];
    const k = ui.selected.length;
    const playChoices = myTurn && state.phase === 'play' && (ui.selected.length > 0 || ui.wildMode) ? playOptions(state, seat, ui.selected, ui.wildMode, ui.kiriMode) : [];
    // 8を含む組を選んでいれば、特殊カードで8切りにして出す解釈も（モード中は playChoices が8切り）
    const kiriChoices = myTurn && state.phase === 'play' && !ui.wildMode && !ui.kiriMode && ui.selected.some(isEight) ? playOptions(state, seat, ui.selected, false, true) : [];
    // フェスタで足せる手札（1枚出しの場では連番と同じ数字の両方がありうる）
    const festaCards = myTurn && state.phase === 'play' && me !== undefined ? me.hand.filter((id) => canFesta(state, seat, id)) : [];
    const festaSel = myTurn && !ui.wildMode && !ui.kiriMode && ui.selected.length === 1 && canFesta(state, seat, ui.selected[0] as CardId) ? festaKind(state, ui.selected[0] as CardId) : null;
    const rule = state.options.passDraw;
    const passOk = myTurn && canPass(state, seat);
    return {
      myTurn,
      // 引けるのは山札からだけなので、捨てられるのは山札の枚数まで
      buildValid: myTurn && state.phase === 'build' && k <= state.deck.length,
      playChoices,
      kiriChoices,
      canFesta: festaSel !== null,
      festaSelKind: festaSel,
      festaCards,
      abilities: abilityAvailability(state, seat),
      overFesta: myTurn && me !== undefined && state.phase === 'play' ? overFestaOptions(state, me) : null,
      canPass: passOk,
      passDraw: {
        // 引けるのは山札からだけ（山札がなくなったら引かない）
        none: passOk && !((rule === 'swap' || rule === 'forced') && state.deck.length > 0),
        deck: passOk && rule !== 'none' && state.deck.length > 0,
      },
      rabbitEight: rabbitEightMatch(state, seat),
      anyPlay: myTurn && state.phase === 'play' ? hasAnyPlay() : false,
    };
  }

  function render(): void {
    const view = src.view();
    renderGame(root, view, ui, controls(), src.online?.() ?? null);
    // ラビット8の演出は OK を押すか、しばらくすると閉じる
    if (pendingRabbitEight(view, ui) && r8Timer === null) {
      const seq = view.lastRabbitEight?.seq ?? -1;
      r8Timer = setTimeout(() => {
        r8Timer = null;
        if (src.view().lastRabbitEight?.seq === seq) closeRabbitEight();
      }, ui.skipping ? 1200 : 4000);
    }
  }

  function resetSelection(): void {
    ui.selected = [];
    ui.wildMode = false;
    ui.kiriMode = false;
    ui.dialog = null;
  }

  function send(action: Action): void {
    const err = src.act(action);
    if (err !== null) {
      ui.flash = err;
      render();
      return;
    }
    ui.flash = null;
    resetSelection();
    render();
  }

  function closeRabbitEight(): void {
    if (r8Timer !== null) clearTimeout(r8Timer);
    r8Timer = null;
    ui.rabbitShown = src.view().lastRabbitEight?.seq ?? -1;
    render();
    src.rabbitEightClosed?.();
  }

  function onClick(ev: MouseEvent): void {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (el === null || (el as HTMLButtonElement).disabled) return;
    const state = src.state();
    const act = el.dataset.act;
    switch (act) {
      case 'direction-skip':
        skipDirectionFlip();
        render();
        return;
      case 'card': {
        if (!isMyTurn()) return;
        const id = Number(el.dataset.id);
        if (state.pendingTake !== null) return;
        if (state.pendingSwap) {
          ui.selected = ui.selected[0] === id ? [] : [id];
        } else if (ui.selected.includes(id)) {
          ui.selected = ui.selected.filter((x) => x !== id);
        } else if (state.phase === 'build' || ui.selected.length < maxSelect()) {
          ui.selected = [...ui.selected, id];
        } else {
          ui.flash = state.field === null ? '何もない場に出せるのは3枚までです' : `この場に出せるのは${state.field.size}枚までです`;
        }
        if (state.phase === 'play' && ui.flash !== null && ui.flash.endsWith('枚までです') && ui.selected.length < maxSelect()) ui.flash = null;
        render();
        return;
      }
      case 'rabbit8':
        send({ type: 'rabbitEight' });
        return;
      case 'rabbit8-close':
        closeRabbitEight();
        return;
      case 'clear-sel':
        ui.selected = [];
        render();
        return;
      case 'build-confirm':
        send({ type: 'build', discard: ui.selected });
        return;
      case 'play': {
        const ctl = controls();
        const kiri = ui.kiriMode || el.dataset.kiri === '1';
        const c = (el.dataset.kiri === '1' ? ctl.kiriChoices : ctl.playChoices)[Number(el.dataset.idx)];
        if (c === undefined) return;
        send(kiri ? { type: 'play', cards: ui.selected, kind: c.kind, kiri: true } : { type: 'play', cards: ui.selected, wild: ui.wildMode, kind: c.kind, wildAs: c.wildAs });
        return;
      }
      case 'festa':
        send({ type: 'festa', card: ui.selected[0] as CardId });
        return;
      case 'summary-open':
        ui.dialog = 'summary';
        ui.summaryBack = false;
        render();
        return;
      case 'summary-flip':
        ui.summaryBack = !ui.summaryBack;
        render();
        return;
      case 'special-open':
        ui.dialog = 'special';
        render();
        return;
      case 'ability': {
        const a = el.dataset.ability;
        if (a === 'wild' || a === 'kiri') {
          // ワイルド・8切りは組と一緒に使う：モードにして、出すカードを選んでもらう
          ui.wildMode = a === 'wild';
          ui.kiriMode = a === 'kiri';
          ui.dialog = null;
          ui.flash = null;
          render();
        } else if (a === 'revolution') {
          send({ type: 'special', ability: a });
        } else if (a === 'overFesta') {
          // data-from＝上側の連番（up）・下側の連番（down）・同じ数字（same）、data-n＝足す枚数（先頭から n 枚）
          const of = controls().overFesta;
          const list = of === null ? [] : el.dataset.from === 'same' ? of.same : el.dataset.from === 'down' ? of.runDown : of.runUp;
          const n = Number(el.dataset.n);
          if (Number.isInteger(n) && n >= 1 && n <= list.length) {
            send({ type: 'special', ability: 'overFesta', cards: list.slice(0, n) });
          }
        }
        return;
      }
      case 'wild-cancel':
        ui.wildMode = false;
        render();
        return;
      case 'kiri-cancel':
        ui.kiriMode = false;
        render();
        return;
      case 'pass-open':
        ui.dialog = 'pass';
        render();
        return;
      case 'pass': {
        const d = el.dataset.draw;
        // data-draw がなければ、エンジンが設定どおりに決める（必ず引く設定なら山札から1枚）
        send(d === 'deck' || d === 'none' ? { type: 'pass', draw: d } : { type: 'pass' });
        return;
      }
      case 'take':
        send({ type: 'takeField', take: el.dataset.take === '1' });
        return;
      case 'swap':
        send({ type: 'swapDiscard', card: ui.selected[0] as CardId });
        return;
      case 'close':
        ui.dialog = null;
        render();
        return;
      case 'speed':
        ui.speed = (el.dataset.speed as Speed) ?? 'normal';
        render();
        src.speedChanged?.();
        return;
      case 'skip':
        ui.skipping = true;
        render();
        src.speedChanged?.();
        return;
      case 'next-round':
        resetSelection();
        src.nextRound();
        return;
      case 'new-game':
        resetSelection();
        src.newGame();
        return;
      case 'quit-open':
        ui.dialog = 'quit';
        render();
        return;
      case 'rebuild-open':
        ui.dialog = 'rebuild';
        render();
        return;
      case 'to-lobby':
        ui.dialog = null;
        src.toLobby?.();
        return;
      case 'to-start':
        destroy();
        src.exit();
        return;
      default:
    }
  }

  function onKey(ev: KeyboardEvent): void {
    if (ev.key === 'Escape' && ui.dialog !== null) {
      ui.dialog = null;
      render();
    }
  }

  function destroy(): void {
    if (r8Timer !== null) clearTimeout(r8Timer);
    r8Timer = null;
    root.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onKey);
  }

  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKey);
  return {
    ui,
    render,
    resetSelection,
    setFlash(message) {
      ui.flash = message;
    },
    destroy,
  };
}
