// 特殊カードの能力の組み合わせを比べる、CPUだけのシミュレーション（4人）。
// 1回の実行で1条件（案 × 1人だけの能力の制限）を回し、結果を1行のJSONで results ファイルに足す。
// 1ゲームごとに集計して状態は捨てる（メモリを溜めない）。
//
// 使い方（Windows、1本ずつ順番に・優先度を下げて）:
//   start /b /wait /belownormal node node_modules\vite-node\vite-node.mjs scripts\ability-sim.ts -- run <案> <制限> [ゲーム数] [results]
//     案:   base（8切り・革命・ワイルド・オーバーフェスタ）／noKiri（8切りを外す）／noWild（ワイルドを外す）。ルールはどれも既定値（DEFAULT_RULES）で、選べる能力だけを変える
//     （scripts/ability-sim-results-old-kiri.jsonl は、前の8切り＝場が1枚出しなら何にでも・★64の8切りつきの8が既定だったときの3案の結果）
//     制限: all（制限なし）／kiri・revolution・wild・overFesta（1人だけその能力に限る）／none（1人だけ特殊カードを使わない）
//     ゲーム数の既定は100、results の既定は scripts/ability-sim-results.jsonl
//   node node_modules\vite-node\vite-node.mjs scripts\ability-sim.ts -- report [results]   … 表にする
import { appendFileSync, readFileSync } from 'node:fs';
import { applyAction, createGame, startNextRound } from '../src/shared/game/engine.js';
import { cpuRabbitEightDeclarer, decideCpuAction } from '../src/shared/game/cpu.js';
import type { Ability, RuleOptions } from '../src/shared/types.js';
import { ABILITY_LABELS, DEFAULT_RULES } from '../src/shared/types.js';
import { seededRng } from '../tests/rng.js';

const PLAYERS = 4;
const GUARD = 20000;

const SCHEMES: Record<string, { label: string; abilities: readonly Ability[] }> = {
  base: { label: '4択（8切り・革命・ワイルド・オーバーフェスタ）', abilities: ['kiri', 'revolution', 'wild', 'overFesta'] },
  noKiri: { label: '8切りを外す', abilities: ['revolution', 'wild', 'overFesta'] },
  noWild: { label: 'ワイルドを外す', abilities: ['kiri', 'revolution', 'overFesta'] },
};

type Use = Ability | 'unused';

interface Result {
  scheme: string;
  restrict: string;
  games: number;
  finished: number;
  stuck: number;
  errors: number;
  /** 制限した席の負け数（finished のうち）。 */
  restrictedLosses: number;
  rounds: number;
  actions: number;
  eightCut: number;
  /** 特殊カードの使われ方（人×ラウンドの数）。restrict=all のとき全員、それ以外は制限していない3人だけ。 */
  uses: Record<Use, number>;
  /** ワイルドのうちラビット8で1枚分に数えたもの。 */
  wildRabbit8: number;
}

function runCondition(scheme: string, restrict: string, games: number): Result {
  const sc = SCHEMES[scheme];
  if (sc === undefined) throw new Error(`unknown scheme: ${scheme}`);
  const restricted: readonly Ability[] | null = restrict === 'all' ? null : restrict === 'none' ? [] : [restrict as Ability];
  if (restricted !== null && restricted.length === 1 && !sc.abilities.includes(restricted[0] as Ability)) {
    throw new Error(`${restrict} is not in scheme ${scheme}`);
  }
  const res: Result = {
    scheme,
    restrict,
    games,
    finished: 0,
    stuck: 0,
    errors: 0,
    restrictedLosses: 0,
    rounds: 0,
    actions: 0,
    eightCut: 0,
    uses: { kiri: 0, revolution: 0, wild: 0, overFesta: 0, unused: 0 },
    wildRabbit8: 0,
  };
  for (let g = 0; g < games; g++) {
    // 席による差が出ないように、制限する席をゲームごとに回す
    const seat = g % PLAYERS;
    const rules: RuleOptions = {
      ...DEFAULT_RULES,
      allowedAbilities: sc.abilities,
      ...(restricted === null ? {} : { playerAbilities: Array.from({ length: PLAYERS }, (_, i) => (i === seat ? restricted : null)) }),
    };
    const seed = 1000 + g;
    const rng = seededRng(seed);
    const s = createGame(Array.from({ length: PLAYERS }, (_, i) => ({ name: `CPU${i}`, isCpu: true })), rules, rng);
    let rounds = 0;
    let actions = 0;
    let wildR8 = 0;
    const uses: Record<Use, number> = { kiri: 0, revolution: 0, wild: 0, overFesta: 0, unused: 0 };
    const tallyRound = (): void => {
      rounds++;
      for (const p of s.players) {
        if (restricted !== null && p.index === seat) continue;
        uses[p.usedAbility ?? 'unused']++;
      }
    };
    let outcome: 'finished' | 'stuck' | 'error' = 'finished';
    try {
      let guard = 0;
      while (s.phase !== 'gameOver') {
        if (++guard > GUARD) {
          outcome = 'stuck';
          break;
        }
        if (s.phase === 'roundEnd') {
          tallyRound();
          const r = startNextRound(s, rng);
          if (!r.ok) throw new Error(r.message);
          continue;
        }
        const r8 = cpuRabbitEightDeclarer(s);
        if (r8 !== null) {
          const r = applyAction(s, r8, { type: 'rabbitEight' }, rng);
          if (!r.ok) throw new Error(`rabbitEight rejected: ${r.code}`);
          if (s.lastRabbitEight?.wild === true) wildR8++;
          continue;
        }
        const action = decideCpuAction(s, s.turn, rng);
        const r = applyAction(s, s.turn, action, rng);
        actions++;
        if (!r.ok) throw new Error(`CPU action rejected: ${r.code} ${JSON.stringify(action)}`);
      }
      if (outcome === 'finished') tallyRound();
    } catch (e) {
      outcome = 'error';
      console.error(`seed=${seed}: ${String(e)}`);
    }
    if (outcome === 'finished') {
      res.finished++;
      res.rounds += rounds;
      res.actions += actions;
      res.eightCut += s.log.filter((e) => e.text.includes('8切りつきの8で8切り')).length;
      res.wildRabbit8 += wildR8;
      for (const k of Object.keys(uses) as Use[]) res.uses[k] += uses[k];
      if (restricted !== null && s.loser === seat) res.restrictedLosses++;
    } else if (outcome === 'stuck') res.stuck++;
    else res.errors++;
  }
  return res;
}

const pct = (a: number, b: number): string => (b === 0 ? '-' : `${((100 * a) / b).toFixed(1)}%`);
const avg = (a: number, b: number, d = 2): string => (b === 0 ? '-' : (a / b).toFixed(d));

function report(file: string): void {
  const all: Result[] = readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '')
    .map((l) => JSON.parse(l) as Result);
  // 同じ条件が複数あれば最後のものを使う
  const byKey = new Map<string, Result>();
  for (const r of all) byKey.set(`${r.scheme}/${r.restrict}`, r);
  const schemes = Object.keys(SCHEMES).filter((k) => byKey.has(`${k}/all`) || [...byKey.keys()].some((x) => x.startsWith(`${k}/`)));

  console.log('## 特殊カードの使われ方（制限なし、人×ラウンドごと）\n');
  console.log('| 案 | 8切り | 革命 | ワイルド（うちラビット8） | オーバーフェスタ | 使わずに終わった | 人×ラウンド |');
  console.log('|---|---|---|---|---|---|---|');
  for (const k of schemes) {
    const r = byKey.get(`${k}/all`);
    if (r === undefined) continue;
    const n = Object.values(r.uses).reduce((a, b) => a + b, 0);
    const u = r.uses;
    const has = (a: Ability): boolean => (SCHEMES[k] as { abilities: readonly Ability[] }).abilities.includes(a);
    const cell = (a: Ability): string => (has(a) ? pct(u[a], n) : '—');
    const wild = has('wild') ? `${pct(u.wild, n)}（${pct(r.wildRabbit8, n)}）` : '—';
    console.log(`| ${SCHEMES[k]?.label} | ${cell('kiri')} | ${cell('revolution')} | ${wild} | ${cell('overFesta')} | ${pct(u.unused, n)} | ${n} |`);
  }

  console.log('\n## ゲームの長さ・詰み・8切りつきの8の8切り（制限なし）\n');
  console.log('| 案 | ゲーム | 終わった | 詰み | エラー | ラウンド/ゲーム | 行動/ラウンド | 8切りつきの8/ラウンド |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const k of schemes) {
    const r = byKey.get(`${k}/all`);
    if (r === undefined) continue;
    console.log(`| ${SCHEMES[k]?.label} | ${r.games} | ${r.finished} | ${r.stuck} | ${r.errors} | ${avg(r.rounds, r.finished)} | ${avg(r.actions, r.rounds, 1)} | ${avg(r.eightCut, r.rounds, 3)} |`);
  }

  console.log('\n## 1人だけ能力を1つに限ったときの、その人のゲーム負け率（運だけなら25%）\n');
  const restricts = ['kiri', 'revolution', 'wild', 'overFesta', 'none'];
  console.log(`| 案 | ${restricts.map((x) => (x === 'none' ? '特殊カードを使わない' : `${ABILITY_LABELS[x as Ability]}だけ`)).join(' | ')} |`);
  console.log(`|---|${restricts.map(() => '---').join('|')}|`);
  for (const k of schemes) {
    const cells = restricts.map((x) => {
      const r = byKey.get(`${k}/${x}`);
      if (r === undefined) return '—';
      const extra = r.stuck + r.errors > 0 ? `、詰み${r.stuck}・エラー${r.errors}` : '';
      return `${pct(r.restrictedLosses, r.finished)}（${r.restrictedLosses}/${r.finished}${extra}）`;
    });
    console.log(`| ${SCHEMES[k]?.label} | ${cells.join(' | ')} |`);
  }
  const stuckAll = [...byKey.values()].reduce((a, r) => a + r.stuck, 0);
  const errAll = [...byKey.values()].reduce((a, r) => a + r.errors, 0);
  const gamesAll = [...byKey.values()].reduce((a, r) => a + r.games, 0);
  console.log(`\n全条件の合計：${gamesAll}ゲーム、詰み ${stuckAll}、エラー ${errAll}`);
}

const args = process.argv.slice(2).filter((a) => a !== '--');
const DEFAULT_FILE = 'scripts/ability-sim-results.jsonl';
if (args[0] === 'run') {
  const [, scheme = 'base', restrict = 'all', gamesArg = '100', file = DEFAULT_FILE] = args;
  const games = Number(gamesArg);
  if (!Number.isInteger(games) || games < 1 || games > 100) throw new Error('games must be 1-100');
  const t0 = Date.now();
  const r = runCondition(scheme, restrict, games);
  appendFileSync(file, `${JSON.stringify(r)}\n`);
  console.log(`${scheme}/${restrict}: ${r.finished}/${r.games} finished, stuck ${r.stuck}, errors ${r.errors}, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
} else if (args[0] === 'report') {
  report(args[1] ?? DEFAULT_FILE);
} else {
  console.log('usage: ability-sim.ts run <base|noKiri|noWild> <all|kiri|revolution|wild|overFesta|none> [games<=100] [results] | report [results]');
}
