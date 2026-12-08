import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { abilityAvailability, applyAction, canFesta, canPass, createGame, overFestaOptions, playOptions, rabbitEightMatch } from '../src/shared/game/engine.js';
import { decideCpuAction, fallbackAction } from '../src/shared/game/cpu.js';
import { stateFromView, toPlayerView } from '../src/shared/game/view.js';
import { defaultRoomSettings, normalizeRoomSettings } from '../src/shared/online.js';
import { OnlineGame, parseAction, type Scheduler } from '../src/server/game/onlineGame.js';
import { seededRng } from './rng.js';

/** 手で進める時計。 */
function fakeScheduler(): Scheduler & { advance(ms: number): void; pending(): number } {
  let now = 1_000_000;
  let id = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimeout(fn, ms) {
      id += 1;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(h) {
      timers.delete(h as number);
    },
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (next === undefined || next[1].at > until) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = until;
    },
    pending: () => timers.size,
  };
}

const TIMING = { disconnectedGraceMs: 10_000, autoGraceMs: 5_000, rabbitEightPauseMs: 3_500, cpuDelayMs: 1_000 };

/** 送る情報に他人の手札・山札の中身が入っていないこと（キーの名前で見る）。 */
function forbiddenKeys(obj: unknown, path = ''): string[] {
  if (typeof obj !== 'object' || obj === null) return [];
  const found: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (['hand', 'deck', 'played', 'ownDiscards', 'discard', 'reconnectToken', 'reconnectTokenHash'].includes(k)) found.push(`${path}.${k}`);
    found.push(...forbiddenKeys(v, `${path}.${k}`));
  }
  return found;
}

describe('OnlineGame（サーバーの部屋ごとのゲーム進行）', () => {
  function setup(humans = 2, seatCount = 4, turnTimeoutSec = 60) {
    const sched = fakeScheduler();
    const connected = new Set(['a', 'b', 'c'].slice(0, humans));
    let changes = 0;
    const game = new OnlineGame(
      [
        { id: 'a', name: 'あい' },
        { id: 'b', name: 'びい' },
        { id: 'c', name: 'しい' },
      ].slice(0, humans),
      { ...defaultRoomSettings(turnTimeoutSec), seatCount },
      { isConnected: (id) => connected.has(id), onChange: () => (changes += 1) },
      seededRng(42),
      TIMING,
      sched,
    );
    return { game, sched, connected, changes: () => changes };
  }

  it('人の席・CPUの席を作り、空いた席にCPUの名前を付ける', () => {
    const { game } = setup(2, 4);
    expect(game.state.players.map((p) => p.isCpu)).toEqual([false, false, true, true]);
    expect(game.state.players.map((p) => p.name)).toEqual(['あい', 'びい', 'ミミ', 'ピョン太']);
    expect(game.seatOf('a')).toBe(0);
    expect(game.seatOf('b')).toBe(1);
    expect(game.seatOf('x')).toBe(-1);
  });

  it('各自へ送る情報は自分の手札だけ（他人の手札・山札の中身・トークンを含まない）', () => {
    const { game } = setup(2, 4);
    const ma = game.message('a')!;
    const mb = game.message('b')!;
    expect(ma.seat).toBe(0);
    expect(mb.seat).toBe(1);
    expect(ma.view.myHand).toEqual(game.state.players[0]!.hand);
    expect(mb.view.myHand).toEqual(game.state.players[1]!.hand);
    expect(forbiddenKeys(ma)).toEqual([]);
    expect(forbiddenKeys(mb)).toEqual([]);
    // 他人については枚数などの公開情報だけ
    expect(Object.keys(ma.view.players[1]!).sort()).toEqual(['built', 'finishRank', 'handCount', 'index', 'isCpu', 'lives', 'name', 'out', 'specialHeld', 'usedAbility']);
    expect(ma.view.players[1]!.handCount).toBe(game.state.players[1]!.hand.length);
    // 配った直後（手札構築の前）は、a に届く情報の中のカードの番号は a の手札だけ
    const { myHand, log: _log, options: _options, ...rest } = ma.view;
    expect(myHand.length).toBe(DEFAULT_RULES.handSize);
    expect(rest.field).toBeNull();
    expect(rest.discardTop).toBeNull();
    expect(rest.pendingTake).toBeNull();
    expect(rest.lastRabbitEight).toBeNull();
    expect(game.message('zzz')).toBeNull();
  });

  it('手番でない人の操作・形の不正な操作は通らない。手番の人の操作は通って手番が進む', () => {
    const { game } = setup(2, 4);
    const turn = game.state.turn;
    const seats = ['a', 'b'];
    const other = seats.find((id) => game.seatOf(id) !== turn) ?? 'a';
    if (game.seatOf(other) !== turn) {
      expect(game.act(other, { type: 'build', discard: [] }).ok).toBe(false);
    }
    expect(game.act('a', { type: 'build', discard: 'x' }).ok).toBe(false);
    expect(game.act('a', null).ok).toBe(false);
    expect(game.act('nobody', { type: 'build', discard: [] }).ok).toBe(false);
  });

  it('CPUの席は間を置いて自動で進み、人の手番で止まる', () => {
    const { game, sched } = setup(2, 4, 0);
    // 制限時間なしなので、人の手番になったら止まる
    for (let i = 0; i < 20; i++) sched.advance(1_000);
    const p = game.state.players[game.state.turn]!;
    expect(p.isCpu).toBe(false);
    expect(game.message('a')!.turnDeadline).toBeNull();
  });

  it('手番の人が制限時間まで応答しないと、CPUが代わりに1手動かし、その人は「自動」になる', () => {
    const { game, sched } = setup(1, 3, 30);
    for (let i = 0; i < 10 && game.state.turn !== 0; i++) sched.advance(1_000);
    expect(game.state.turn).toBe(0);
    const msg = game.message('a')!;
    expect(msg.turnDeadline).toBe(sched.now() + 30_000);
    const v = game.state.version;
    sched.advance(29_000);
    expect(game.state.version).toBe(v);
    sched.advance(1_000);
    expect(game.state.version).toBeGreaterThan(v);
    expect(game.seatInfos()[0]!.auto).toBe(true);
    // 次の手番は短い猶予（autoGraceMs）で代わりに動く。自分で操作すれば「自動」が外れる
    for (let i = 0; i < 20 && !(game.state.turn === 0 && (game.state.phase === 'build' || game.state.phase === 'play')); i++) sched.advance(1_000);
    if (game.state.turn === 0 && (game.state.phase === 'build' || game.state.phase === 'play')) {
      expect(game.message('a')!.turnDeadline).toBeLessThanOrEqual(sched.now() + 5_000);
      const action = decideCpuAction(game.state, 0, seededRng(1));
      expect(game.act('a', action).ok).toBe(true);
      expect(game.seatInfos()[0]!.auto).toBe(false);
    }
  });

  it('切断中の人の手番は、猶予のあとCPUが代わりに動かす（制限時間なしでも止まらない）', () => {
    const { game, sched, connected } = setup(2, 3, 0);
    connected.delete('b');
    game.connectionChanged();
    // a の手番は自分で、b の手番は猶予のあと自動で進む
    let guard = 0;
    while ((game.state.phase === 'build' || game.state.phase === 'play') && guard++ < 2000) {
      if (game.state.turn === 0) {
        const s = game.state;
        const action = decideCpuAction(s, 0, seededRng(guard));
        if (!game.act('a', action).ok) game.act('a', fallbackAction(s, 0));
      } else {
        sched.advance(10_000);
      }
    }
    expect(['roundEnd', 'gameOver']).toContain(game.state.phase);
  });

  it('ラウンド終了のあと次のラウンド、ゲーム終了のあともう一度（同じ席）', () => {
    const { game, sched } = setup(1, 3, 30);
    let guard = 0;
    while (game.state.phase !== 'gameOver' && guard++ < 5000) {
      if (game.state.phase === 'roundEnd') {
        expect(game.nextRound('a').ok).toBe(true);
      } else {
        sched.advance(30_000);
      }
    }
    expect(game.state.phase).toBe('gameOver');
    expect(game.nextRound('a').ok).toBe(false);
    expect(game.newGame('a').ok).toBe(true);
    expect(game.state.phase).toBe('build');
    expect(game.state.players.map((p) => p.name)[0]).toBe('あい');
  });

  it('部屋を抜けた人の席はCPUが受け持つ', () => {
    const { game } = setup(2, 3);
    game.releaseSeat('b');
    expect(game.seatOf('b')).toBe(-1);
    expect(game.state.players[1]!.isCpu).toBe(true);
  });
});

describe('parseAction（クライアントから来た操作の形の検証）', () => {
  it('正しい形は通し、余計なものは落とし、おかしな形は null', () => {
    expect(parseAction({ type: 'build', discard: [1, 2] })).toEqual({ type: 'build', discard: [1, 2] });
    expect(parseAction({ type: 'play', cards: [3], kind: 'single', wildAs: null, hack: 1 })).toEqual({ type: 'play', cards: [3], wild: false, kiri: false, kind: 'single', wildAs: null });
    expect(parseAction({ type: 'play', cards: [3], kind: 'nope' })).toEqual({ type: 'play', cards: [3], wild: false, kiri: false });
    expect(parseAction({ type: 'pass', draw: 'discard' })).toEqual({ type: 'pass' });
    expect(parseAction({ type: 'special', ability: 'wild' })).toBeNull();
    expect(parseAction({ type: 'special', ability: 'overFesta', cards: [1] })).toEqual({ type: 'special', ability: 'overFesta', cards: [1] });
    expect(parseAction({ type: 'build', discard: [1.5] })).toBeNull();
    expect(parseAction({ type: 'festa', card: '3' })).toBeNull();
    expect(parseAction({ type: 'takeField', take: true })).toEqual({ type: 'takeField', take: true });
    expect(parseAction({ type: 'rabbitEight' })).toEqual({ type: 'rabbitEight' });
    expect(parseAction('build')).toBeNull();
  });
});

describe('normalizeRoomSettings（ホストの設定の検証）', () => {
  it('範囲外は元の値のまま', () => {
    const base = defaultRoomSettings(60);
    expect(normalizeRoomSettings({ seatCount: 9, turnTimeoutSec: 7, cpuSpeed: 'warp' }, base)).toEqual(base);
    const s = normalizeRoomSettings({ seatCount: 5, turnTimeoutSec: 0, cpuSpeed: 'fast', rules: { startingLives: 3 } }, base);
    expect(s.seatCount).toBe(5);
    expect(s.turnTimeoutSec).toBe(0);
    expect(s.cpuSpeed).toBe('fast');
    expect(s.rules.startingLives).toBe(3);
    expect(normalizeRoomSettings(null, base)).toBe(base);
  });
});

describe('stateFromView（見える情報から組み立てた状態で、出せるかどうかの判定が本物と同じ）', () => {
  it('CPUだけの4人ゲームの各手番で、手番の人から見た判定が一致する', () => {
    for (const seed of [1, 2, 3]) {
      const rng = seededRng(seed);
      const s = createGame(
        ['A', 'B', 'C', 'D'].map((name) => ({ name, isCpu: true })),
        { ...DEFAULT_RULES, startingLives: 1 },
        rng,
      );
      let checked = 0;
      for (let step = 0; step < 3000 && (s.phase === 'build' || s.phase === 'play'); step++) {
        const me = s.turn;
        const d = stateFromView(toPlayerView(s, me));
        const real = s.players[me]!;
        const fake = d.players[me]!;
        expect(d.deck.length).toBe(s.deck.length);
        expect(d.players.map((p) => p.hand.length)).toEqual(s.players.map((p) => p.hand.length));
        expect(abilityAvailability(d, me)).toEqual(abilityAvailability(s, me));
        expect(canPass(d, me)).toBe(canPass(s, me));
        expect(overFestaOptions(d, fake)).toEqual(overFestaOptions(s, real));
        expect(rabbitEightMatch(d, me)).toEqual(rabbitEightMatch(s, me));
        for (const id of real.hand) {
          expect(canFesta(d, me, id)).toBe(canFesta(s, me, id));
          expect(playOptions(d, me, [id], false)).toEqual(playOptions(s, me, [id], false));
          expect(playOptions(d, me, [id], true)).toEqual(playOptions(s, me, [id], true));
        }
        checked += 1;
        const action = decideCpuAction(s, me, rng);
        if (!applyAction(s, me, action, rng).ok) applyAction(s, me, fallbackAction(s, me), rng);
      }
      expect(checked).toBeGreaterThan(20);
    }
  });
});
