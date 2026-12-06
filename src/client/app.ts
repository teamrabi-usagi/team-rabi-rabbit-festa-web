/**
 * ローカル対戦の進行役。GameState を持ち、人間の操作をエンジンへ渡し、CPUの手番を少し間を置いて進める。
 */

import type { CardId, Rng } from '../shared/types.js';
import {
  abilityAvailability,
  applyAction,
  canFesta,
  canPass,
  createGame,
  festaKind,
  isEight,
  overFestaOptions,
  playOptions,
  rabbitEightMatch,
  startNextRound,
  type Action,
} from '../shared/game/engine.js';
import { cpuRabbitEightDeclarer, decideCpuAction, fallbackAction } from '../shared/game/cpu.js';
import type { GameState } from '../shared/game/state.js';
import { toPlayerView } from '../shared/game/view.js';
import { seededRng } from '../shared/rules/rng.js';
import { MAX_LEAD_SIZE } from '../shared/rules/combos.js';
import { eightCutCardId } from '../shared/rules/cards.js';
import { setEightCutCard } from './ui/cardArt.js';
import { pendingRabbitEight, renderGame, skipDirectionFlip, type Controls, type UiState } from './ui/gameView.js';
import { CPU_NAMES, SPEED_MS, type AppSettings, type Speed } from './ui/settings.js';

const HUMAN = 0;

export interface GameApp {
  destroy(): void;
}

export function startGameApp(root: HTMLElement, settings: AppSettings, onExit: () => void): GameApp {
  const rng: Rng = settings.seed !== null ? seededRng(settings.seed) : Math.random;
  const cpuRng: Rng = settings.seed !== null ? seededRng(settings.seed + 1) : Math.random;
  const makeState = (): GameState =>
    createGame(
      [{ name: settings.playerName, isCpu: false }, ...CPU_NAMES.slice(0, settings.cpuCount).map((name) => ({ name, isCpu: true }))],
      settings.rules,
      rng,
    );
  setEightCutCard(eightCutCardId(settings.rules.eightCutCard));
  let state = makeState();
  const ui: UiState = { selected: [], wildMode: false, kiriMode: false, dialog: null, flash: null, speed: settings.speed, skipping: false, rabbitShown: -1, summaryBack: false };
  let timer: ReturnType<typeof setTimeout> | null = null;

  // デバッグ・確認用（Playwright などから状態を読む）
  (window as unknown as { __rabbit8?: unknown }).__rabbit8 = { get state() { return state; } };

  function isMyTurn(): boolean {
    const me = state.players[HUMAN];
    return (state.phase === 'build' || state.phase === 'play') && state.turn === HUMAN && me !== undefined && !me.out;
  }

  /** 一度に選べる枚数（何もない場には3枚まで。場に合わせて出すときは場の枚数まで）。 */
  function maxSelect(): number {
    return Math.max(MAX_LEAD_SIZE, state.field?.size ?? 0);
  }

  function hasAnyPlay(): boolean {
    const hand = state.players[HUMAN]?.hand ?? [];
    const n = hand.length;
    const max = maxSelect();
    const pick = (start: number, acc: CardId[]): boolean => {
      if (acc.length > 0 && playOptions(state, HUMAN, acc, false).length) return true;
      if (acc.length >= max) return false;
      for (let i = start; i < n; i++) {
        if (pick(i + 1, [...acc, hand[i] as CardId])) return true;
      }
      return false;
    };
    return pick(0, []);
  }

  function controls(): Controls {
    const myTurn = isMyTurn();
    const me = state.players[HUMAN];
    const k = ui.selected.length;
    const playChoices = myTurn && state.phase === 'play' && (ui.selected.length > 0 || ui.wildMode) ? playOptions(state, HUMAN, ui.selected, ui.wildMode, ui.kiriMode) : [];
    // 8を含む組を選んでいれば、特殊カードで8切りにして出す解釈も（モード中は playChoices が8切り）
    const kiriChoices = myTurn && state.phase === 'play' && !ui.wildMode && !ui.kiriMode && ui.selected.some(isEight) ? playOptions(state, HUMAN, ui.selected, false, true) : [];
    // フェスタで足せる手札（1枚出しの場では連番と同じ数字の両方がありうる）
    const festaCards = myTurn && state.phase === 'play' && me !== undefined ? me.hand.filter((id) => canFesta(state, HUMAN, id)) : [];
    const festaSel = myTurn && !ui.wildMode && !ui.kiriMode && ui.selected.length === 1 && canFesta(state, HUMAN, ui.selected[0] as CardId) ? festaKind(state, ui.selected[0] as CardId) : null;
    const rule = state.options.passDraw;
    const passOk = myTurn && canPass(state, HUMAN);
    return {
      myTurn,
      // 引けるのは山札からだけなので、捨てられるのは山札の枚数まで
      buildValid: myTurn && state.phase === 'build' && k <= state.deck.length,
      playChoices,
      kiriChoices,
      canFesta: festaSel !== null,
      festaSelKind: festaSel,
      festaCards,
      abilities: abilityAvailability(state, HUMAN),
      overFesta: myTurn && me !== undefined && state.phase === 'play' ? overFestaOptions(state, me) : null,
      canPass: passOk,
      passDraw: {
        // 引けるのは山札からだけ（山札がなくなったら引かない）
        none: passOk && !((rule === 'swap' || rule === 'forced') && state.deck.length > 0),
        deck: passOk && rule !== 'none' && state.deck.length > 0,
      },
      rabbitEight: rabbitEightMatch(state, HUMAN),
      anyPlay: myTurn && state.phase === 'play' ? hasAnyPlay() : false,
    };
  }

  function render(): void {
    renderGame(root, toPlayerView(state, HUMAN), ui, controls());
  }

  function resetSelection(): void {
    ui.selected = [];
    ui.wildMode = false;
    ui.kiriMode = false;
    ui.dialog = null;
  }

  function human(action: Action): void {
    const r = applyAction(state, HUMAN, action, rng);
    if (!r.ok) {
      ui.flash = r.message;
      render();
      return;
    }
    ui.flash = null;
    resetSelection();
    afterChange();
  }

  function afterChange(): void {
    // ラビット8：そろったCPUは手番に関係なくすぐ宣言する（席順で先の人から）
    for (let who = cpuRabbitEightDeclarer(state); who !== null; who = cpuRabbitEightDeclarer(state)) {
      if (!applyAction(state, who, { type: 'rabbitEight' }, rng).ok) break;
    }
    if (isMyTurn() || state.phase === 'roundEnd' || state.phase === 'gameOver') {
      ui.skipping = false;
    }
    render();
    schedule();
  }

  function schedule(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    // ラビット8の演出中はCPUを止める（OK を押すか、しばらくすると閉じる）
    if (pendingRabbitEight(toPlayerView(state, HUMAN), ui)) {
      const seq = state.lastRabbitEight?.seq ?? -1;
      timer = setTimeout(() => {
        timer = null;
        if (state.lastRabbitEight?.seq === seq) closeRabbitEight();
      }, ui.skipping ? 1200 : 4000);
      return;
    }
    if (state.phase !== 'build' && state.phase !== 'play') return;
    const p = state.players[state.turn];
    if (p === undefined || !p.isCpu) return;
    timer = setTimeout(cpuStep, ui.skipping ? 0 : SPEED_MS[ui.speed]);
  }

  function closeRabbitEight(): void {
    ui.rabbitShown = state.lastRabbitEight?.seq ?? -1;
    afterChange();
  }

  function cpuStep(): void {
    timer = null;
    if (state.phase !== 'build' && state.phase !== 'play') return;
    const p = state.turn;
    if (!(state.players[p]?.isCpu ?? false)) return;
    const action = decideCpuAction(state, p, cpuRng);
    const r = applyAction(state, p, action, rng);
    if (!r.ok) {
      console.warn('CPU action rejected', r, action);
      applyAction(state, p, fallbackAction(state, p), rng);
    }
    afterChange();
  }

  function onClick(ev: MouseEvent): void {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (el === null || (el as HTMLButtonElement).disabled) return;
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
        human({ type: 'rabbitEight' });
        return;
      case 'rabbit8-close':
        closeRabbitEight();
        return;
      case 'clear-sel':
        ui.selected = [];
        render();
        return;
      case 'build-confirm':
        human({ type: 'build', discard: ui.selected });
        return;
      case 'play': {
        const ctl = controls();
        const kiri = ui.kiriMode || el.dataset.kiri === '1';
        const c = (el.dataset.kiri === '1' ? ctl.kiriChoices : ctl.playChoices)[Number(el.dataset.idx)];
        if (c === undefined) return;
        human(kiri ? { type: 'play', cards: ui.selected, kind: c.kind, kiri: true } : { type: 'play', cards: ui.selected, wild: ui.wildMode, kind: c.kind, wildAs: c.wildAs });
        return;
      }
      case 'festa':
        human({ type: 'festa', card: ui.selected[0] as CardId });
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
          human({ type: 'special', ability: a });
        } else if (a === 'overFesta') {
          // data-from＝連番（run）か同じ数字（same）、data-n＝足す枚数（先頭から n 枚）
          const of = controls().overFesta;
          const list = of === null ? [] : el.dataset.from === 'same' ? of.same : of.run;
          const n = Number(el.dataset.n);
          if (Number.isInteger(n) && n >= 1 && n <= list.length) {
            human({ type: 'special', ability: 'overFesta', cards: list.slice(0, n) });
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
        human(d === 'deck' || d === 'none' ? { type: 'pass', draw: d } : { type: 'pass' });
        return;
      }
      case 'take':
        human({ type: 'takeField', take: el.dataset.take === '1' });
        return;
      case 'swap':
        human({ type: 'swapDiscard', card: ui.selected[0] as CardId });
        return;
      case 'close':
        ui.dialog = null;
        render();
        return;
      case 'speed':
        ui.speed = (el.dataset.speed as Speed) ?? 'normal';
        render();
        schedule();
        return;
      case 'skip':
        ui.skipping = true;
        render();
        schedule();
        return;
      case 'next-round':
        startNextRound(state, rng);
        resetSelection();
        afterChange();
        return;
      case 'new-game':
        state = makeState();
        resetSelection();
        afterChange();
        return;
      case 'to-start':
        destroy();
        onExit();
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
    if (timer !== null) clearTimeout(timer);
    root.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onKey);
  }

  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKey);
  afterChange();
  return { destroy };
}
