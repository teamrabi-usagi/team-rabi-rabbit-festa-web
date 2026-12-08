/**
 * ローカル対戦（オフライン・1人＋CPU）の進行役。GameState を持ち、人間の操作をエンジンへ渡し、CPUの手番を少し間を置いて進める。
 * 画面の操作は table.ts（オンライン対戦と共通）。
 */

import type { Rng } from '../shared/types.js';
import { applyAction, createGame, startNextRound, type Action } from '../shared/game/engine.js';
import { cpuRabbitEightDeclarer, decideCpuAction, fallbackAction } from '../shared/game/cpu.js';
import type { GameState } from '../shared/game/state.js';
import { toPlayerView } from '../shared/game/view.js';
import { seededRng } from '../shared/rules/rng.js';
import { eightCutCardId } from '../shared/rules/cards.js';
import { setEightCutCard } from './ui/cardArt.js';
import { pendingRabbitEight } from './ui/gameView.js';
import { CPU_NAMES, SPEED_MS, type AppSettings } from './ui/settings.js';
import { createTable } from './table.js';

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
  let timer: ReturnType<typeof setTimeout> | null = null;

  // デバッグ・確認用（Playwright などから状態を読む）
  (window as unknown as { __rabbit8?: unknown }).__rabbit8 = { get state() { return state; } };

  const table = createTable(
    root,
    {
      seat: () => HUMAN,
      state: () => state,
      view: () => toPlayerView(state, HUMAN),
      act(action: Action) {
        const r = applyAction(state, HUMAN, action, rng);
        if (!r.ok) return r.message;
        afterChange();
        return null;
      },
      nextRound() {
        startNextRound(state, rng);
        afterChange();
      },
      newGame() {
        state = makeState();
        afterChange();
      },
      exit() {
        destroy();
        onExit();
      },
      rabbitEightClosed: () => afterChange(),
      speedChanged: () => schedule(),
    },
    settings.speed,
  );
  const ui = table.ui;

  function isMyTurn(): boolean {
    const me = state.players[HUMAN];
    return (state.phase === 'build' || state.phase === 'play') && state.turn === HUMAN && me !== undefined && !me.out;
  }

  function afterChange(): void {
    // ラビット8：そろったCPUは手番に関係なくすぐ宣言する（席順で先の人から）
    for (let who = cpuRabbitEightDeclarer(state); who !== null; who = cpuRabbitEightDeclarer(state)) {
      if (!applyAction(state, who, { type: 'rabbitEight' }, rng).ok) break;
    }
    if (isMyTurn() || state.phase === 'roundEnd' || state.phase === 'gameOver') {
      ui.skipping = false;
    }
    table.render();
    schedule();
  }

  function schedule(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    // ラビット8の演出中はCPUを止める（OK を押すか、しばらくすると閉じる。閉じたら afterChange が呼ばれる）
    if (pendingRabbitEight(toPlayerView(state, HUMAN), ui)) return;
    if (state.phase !== 'build' && state.phase !== 'play') return;
    const p = state.players[state.turn];
    if (p === undefined || !p.isCpu) return;
    timer = setTimeout(cpuStep, ui.skipping ? 0 : SPEED_MS[ui.speed]);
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

  function destroy(): void {
    if (timer !== null) clearTimeout(timer);
    table.destroy();
  }

  afterChange();
  return { destroy };
}
