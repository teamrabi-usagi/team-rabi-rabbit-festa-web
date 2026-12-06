// 特殊カードの能力の組み合わせを比べる、CPUだけのシミュレーション（4人）。
// 1回の実行で1条件（案 × 1人だけの能力の制限）を回し、結果を1行のJSONで results ファイルに足す。
// 1ゲームごとに集計して状態は捨てる（メモリを溜めない）。
//
// 使い方（Windows、1本ずつ順番に・優先度を下げて）:
//   start /b /wait /belownormal node node_modules\vite-node\vite-node.mjs scripts\ability-sim.ts -- run <案> <制限> [ゲーム数] [results]
//     案:   base（8切り・革命・ワイルド・オーバーフェスタ）／noKiri（8切りを外す）／noWild（ワイルドを外す）。ルールはどれも既定値（DEFAULT_RULES）で、選べる能力だけを変える
//           countEq（base と同じ能力で、カード構成を deckLayout='count-equals-number'＝数字0〜12・枚数は数字と同じ に替える）
//     （scripts/ability-sim-results-old-kiri.jsonl は、前の8切り＝場が1枚出しなら何にでも・★64の8切りつきの8が既定だったときの3案の結果）
//     制限: all（制限なし）／kiri・revolution・wild・overFesta（1人だけその能力に限る）／none（1人だけ特殊カードを使わない）
//     ゲーム数の既定は100、results の既定は scripts/ability-sim-results.jsonl
//   node node_modules\vite-node\vite-node.mjs scripts\ability-sim.ts -- report [results]   … 表にする
import { appendFileSync, readFileSync } from 'node:fs';
import { applyAction, createGame, startNextRound } from '../src/shared/game/engine.js';
import { cpuRabbitEightDeclarer, decideCpuAction } from '../src/shared/game/cpu.js';
import { MAX_NUMBER, cardNumber, cardStar } from '../src/shared/rules/cards.js';
import type { Ability, CardId, DeckLayout, RuleOptions } from '../src/shared/types.js';
import { ABILITY_LABELS, DEFAULT_RULES } from '../src/shared/types.js';
import { seededRng } from '../tests/rng.js';

const PLAYERS = 4;
const GUARD = 20000;

const SCHEMES: Record<string, { label: string; abilities: readonly Ability[]; deckLayout?: DeckLayout }> = {
  base: { label: '4択（8切り・革命・ワイルド・オーバーフェスタ）', abilities: ['kiri', 'revolution', 'wild', 'overFesta'] },
  noKiri: { label: '8切りを外す', abilities: ['revolution', 'wild', 'overFesta'] },
  noWild: { label: 'ワイルドを外す', abilities: ['kiri', 'revolution', 'overFesta'] },
  countEq: { label: 'B：数字0〜12・枚数＝数字（4択）', abilities: ['kiri', 'revolution', 'wild', 'overFesta'], deckLayout: 'count-equals-number' },
};

/** 配られた8枚（手札構築の前）の強さの測り方。 */
const HAND_METRICS = {
  starSum: (hand: readonly CardId[]): number => hand.reduce((a, id) => a + cardStar(id), 0),
  top3: (hand: readonly CardId[]): number => hand.filter((id) => cardNumber(id) > MAX_NUMBER - 3).length,
};
type HandMetric = keyof typeof HAND_METRICS;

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
  /** ラビット8の宣言の数（終わったゲームのうち）。 */
  rabbit8?: number;
  /**
   * 配られた手札の強さの順位（0＝一番強い）ごとの、そのラウンドの負けの数（終わったゲームの全ラウンド・全員）。
   * 同じ値の人は、またがる順位に負けを等分する。負けた人がいないラウンドはない。
   */
  rankLosses?: Record<HandMetric, number[]>;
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
    rabbit8: 0,
    rankLosses: { starSum: Array(PLAYERS).fill(0), top3: Array(PLAYERS).fill(0) },
  };
  for (let g = 0; g < games; g++) {
    // 席による差が出ないように、制限する席をゲームごとに回す
    const seat = g % PLAYERS;
    const rules: RuleOptions = {
      ...DEFAULT_RULES,
      allowedAbilities: sc.abilities,
      ...(sc.deckLayout === undefined ? {} : { deckLayout: sc.deckLayout }),
      ...(restricted === null ? {} : { playerAbilities: Array.from({ length: PLAYERS }, (_, i) => (i === seat ? restricted : null)) }),
    };
    const seed = 1000 + g;
    const rng = seededRng(seed);
    const s = createGame(Array.from({ length: PLAYERS }, (_, i) => ({ name: `CPU${i}`, isCpu: true })), rules, rng);
    let rounds = 0;
    let actions = 0;
    let wildR8 = 0;
    let r8 = 0;
    const uses: Record<Use, number> = { kiri: 0, revolution: 0, wild: 0, overFesta: 0, unused: 0 };
    const rankLosses: Record<HandMetric, number[]> = { starSum: Array(PLAYERS).fill(0), top3: Array(PLAYERS).fill(0) };
    let dealt: CardId[][] = s.players.map((p) => [...p.hand]);
    const tallyRound = (): void => {
      rounds++;
      const loser = s.lastRound?.loser;
      if (loser !== undefined) {
        for (const m of Object.keys(HAND_METRICS) as HandMetric[]) {
          const v = dealt.map((h) => HAND_METRICS[m](h));
          const lv = v[loser] as number;
          const above = v.filter((x) => x > lv).length;
          const tied = v.filter((x) => x === lv).length;
          for (let k = above; k < above + tied; k++) (rankLosses[m][k] as number) += 1 / tied;
        }
      }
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
          dealt = s.players.map((p) => [...p.hand]);
          continue;
        }
        const declarer = cpuRabbitEightDeclarer(s);
        if (declarer !== null) {
          const r = applyAction(s, declarer, { type: 'rabbitEight' }, rng);
          if (!r.ok) throw new Error(`rabbitEight rejected: ${r.code}`);
          r8++;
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
      res.rabbit8 = (res.rabbit8 ?? 0) + r8;
      for (const m of Object.keys(HAND_METRICS) as HandMetric[]) {
        for (let k = 0; k < PLAYERS; k++) ((res.rankLosses as Record<HandMetric, number[]>)[m][k] as number) += rankLosses[m][k] as number;
      }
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

  console.log('\n## ラビット8・革命（制限なし、1ラウンドあたり）\n');
  console.log('| 案 | ラビット8の宣言/ラウンド | 革命を使った人/ラウンド |');
  console.log('|---|---|---|');
  for (const k of schemes) {
    const r = byKey.get(`${k}/all`);
    if (r === undefined) continue;
    console.log(`| ${SCHEMES[k]?.label} | ${r.rabbit8 === undefined ? '—' : `${avg(r.rabbit8, r.rounds, 3)}（${r.rabbit8}回）`} | ${avg(r.uses.revolution, r.rounds, 3)}（${r.uses.revolution}回） |`);
  }

  console.log('\n## 配られた8枚の強さの順位ごとの、そのラウンドの負け率（制限なし、運だけなら25%）\n');
  console.log('starSum＝★の合計、top3＝上位3つの数字のカードの枚数。同じ値の人は順位をまたいで負けを等分。\n');
  console.log('| 案 | 測り方 | 1位（一番強い） | 2位 | 3位 | 4位（一番弱い） |');
  console.log('|---|---|---|---|---|---|');
  for (const k of schemes) {
    const r = byKey.get(`${k}/all`);
    if (r?.rankLosses === undefined) continue;
    for (const m of Object.keys(HAND_METRICS) as HandMetric[]) {
      console.log(`| ${SCHEMES[k]?.label} | ${m} | ${r.rankLosses[m].map((x) => pct(x, r.rounds)).join(' | ')} |`);
    }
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
  console.log('usage: ability-sim.ts run <base|noKiri|noWild|countEq> <all|kiri|revolution|wild|overFesta|none> [games<=100] [results] | report [results]');
}
