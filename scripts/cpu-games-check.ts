// CPUだけのゲームが最後まで終わるかを、人数ごとに何ゲームも回して確かめる（既定のルール＝カード構成 small-strong）。
// CPUの行動がルールに通らない・止まる・カードの枚数が合わないときは runCpuGame が例外を投げる。
//
// 使い方（Windows、1本ずつ・優先度を下げて）:
//   start /b /wait /belownormal node node_modules\vite-node\vite-node.mjs scripts\cpu-games-check.ts -- <人数> [ゲーム数]
import { DEFAULT_RULES } from '../src/shared/types.js';
import { runCpuGame } from '../tests/simHelpers.js';

const args = process.argv.slice(2).filter((a) => a !== '--');
const n = Number(args[0] ?? 4);
const games = Number(args[1] ?? 100);
const t0 = Date.now();
let rounds = 0;
let actions = 0;
let rabbitEight = 0;
let revolutions = 0;
const losers = new Array<number>(n).fill(0);
for (let seed = 1; seed <= games; seed++) {
  const { state, stats } = runCpuGame(n, seed * 7919 + n, DEFAULT_RULES);
  if (state.phase !== 'gameOver' || state.loser === null) throw new Error(`not finished (seed=${seed})`);
  rounds += stats.rounds;
  actions += stats.actions;
  rabbitEight += stats.rabbitEight;
  revolutions += state.log.filter((e) => e.text.includes('特殊カードで革命')).length;
  losers[state.loser]! += 1;
}
console.log(JSON.stringify({ players: n, games, finished: games, rounds, actions, rabbitEight, revolutions, losers, seconds: (Date.now() - t0) / 1000 }));
