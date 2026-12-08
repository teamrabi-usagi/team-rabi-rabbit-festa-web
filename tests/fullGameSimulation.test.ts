import { describe, expect, it } from 'vitest';
import type { RuleOptions } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { runCpuGame, yieldToEventLoop } from './simHelpers.js';

const GAMES_PER_COUNT = 100;
const CHUNK = 25;

describe('CPUだけで最後まで遊ぶ（既定ルール）', () => {
  for (const n of [3, 4, 5]) {
    for (let start = 1; start <= GAMES_PER_COUNT; start += CHUNK) {
      it(`${n}人：ゲーム${start}〜${start + CHUNK - 1}が止まらずに終わる`, async () => {
        for (let seed = start; seed < start + CHUNK; seed++) {
          await yieldToEventLoop();
          const { state, stats } = runCpuGame(n, seed * 7919 + n);
          expect(state.phase).toBe('gameOver');
          expect(state.loser).not.toBeNull();
          expect(state.players[state.loser!]!.lives).toBe(0);
          expect(state.players.filter((p) => p.lives <= 0)).toHaveLength(1);
          // ライフ2なので最低2ラウンド
          expect(stats.rounds).toBeGreaterThanOrEqual(2);
          expect(state.lastRound?.gameOver).toBe(true);
        }
      }, 60_000);
    }
  }
});

describe('パスで引けるのは山札からだけ（既定 passDraw=forced）', () => {
  // 1つのテストに長くかけるとテストの通信がタイムアウトするので、人数ごとに分けて集計する
  const t = { deck: 0, none: 0, noneDiscardLeft: 0, rounds: 0, actions: 0, takeYes: 0, takeNo: 0, eightCut: 0 };
  const per: string[] = [];
  for (const n of [3, 4, 5]) {
    it(`${n}人・100ゲームで、山札があるのに引かないパスはなく、パスで捨て札の山から引くこともない`, async () => {
      const c = { rounds: 0, actions: 0 };
      for (let seed = 1; seed <= GAMES_PER_COUNT; seed++) {
        await yieldToEventLoop();
        const { stats } = runCpuGame(n, seed * 7919 + n);
        expect(stats.passNoneWithCards).toBe(0);
        t.deck += stats.passDeck;
        t.none += stats.passNone;
        t.noneDiscardLeft += stats.passNoneDiscardLeft;
        t.takeYes += stats.takeYes;
        t.takeNo += stats.takeNo;
        t.eightCut += stats.eightCut;
        c.rounds += stats.rounds;
        c.actions += stats.actions;
      }
      t.rounds += c.rounds;
      t.actions += c.actions;
      per.push(`${n}人 ${(c.actions / c.rounds).toFixed(1)}`);
    }, 120_000);
  }
  it('山札が尽きた後の引かないパスが実際に起きる。捨て札拾いの選択は既定では起きない。optional と1ラウンドの行動数を比べる', async () => {
    expect(t.deck).toBeGreaterThan(0);
    // 山札が尽きて、捨て札の山が残っているのに引かずにパスする場面が実際にある
    expect(t.noneDiscardLeft).toBeGreaterThan(0);
    // 捨て札拾い（takeField）は既定でなし。場にあったカードを加えるかの選択は起きない
    expect(t.takeYes).toBe(0);
    expect(t.takeNo).toBe(0);
    // 8切りつきの8は既定でなし
    expect(t.eightCut).toBe(0);
    const o = { rounds: 0, actions: 0 };
    for (const n of [3, 4, 5]) {
      for (let seed = 1; seed <= GAMES_PER_COUNT; seed += 3) {
        await yieldToEventLoop();
        const { stats } = runCpuGame(n, seed * 7919 + n, { ...DEFAULT_RULES, passDraw: 'optional' });
        o.rounds += stats.rounds;
        o.actions += stats.actions;
      }
    }
    console.log(
      `パスで山札から${t.deck}回・引かない${t.none}回（うち山札0枚で捨て札の山が残っていた${t.noneDiscardLeft}回）／1ラウンドの行動数 ${per.join('・')}（8切りつきの8で流した${t.eightCut}回）／forced ${(t.actions / t.rounds).toFixed(1)}（300ゲーム）・optional ${(o.actions / o.rounds).toFixed(1)}（102ゲーム）`,
    );
  }, 120_000);
});

describe('捨て札拾い（takeField=true にしたとき）', () => {
  it('3〜5人で最後まで止まらずに終わり、CPUは場にあったカードを加えることも、加えないこともある', async () => {
    let yes = 0;
    let no = 0;
    for (const n of [3, 4, 5]) {
      for (let seed = 1; seed <= 20; seed++) {
        await yieldToEventLoop();
        const { state, stats } = runCpuGame(n, seed * 7919 + n, { ...DEFAULT_RULES, takeField: true });
        expect(state.phase).toBe('gameOver');
        yes += stats.takeYes;
        no += stats.takeNo;
      }
    }
    expect(yes).toBeGreaterThan(0);
    expect(no).toBeGreaterThan(0);
    console.log(`捨て札拾いあり：加えた${yes}回・加えなかった${no}回（60ゲーム）`);
  }, 120_000);
});

describe('CPUが8切り・オーバーフェスタを実際に使う', () => {
  it('3〜5人の既定ルールで、8切りが使われ、オーバーフェスタで場が4枚以上になる（階段・同じ数字とも）', async () => {
    let kiri = 0;
    let overFesta = 0;
    let maxField = 0;
    let maxSame = 0;
    for (const n of [3, 4, 5]) {
      for (let seed = 1; seed <= 15; seed++) {
        await yieldToEventLoop();
        const { stats } = runCpuGame(n, seed * 31 + n);
        kiri += stats.kiri;
        overFesta += stats.overFesta;
        maxField = Math.max(maxField, stats.maxField);
        maxSame = Math.max(maxSame, stats.maxSame);
      }
    }
    expect(kiri).toBeGreaterThan(0);
    expect(overFesta).toBeGreaterThan(0);
    expect(maxField).toBeGreaterThanOrEqual(4);
    expect(maxSame).toBeGreaterThanOrEqual(4);
    console.log(`8切り${kiri}回・オーバーフェスタ${overFesta}回・場の最大${maxField}枚・同じ数字の場の最大${maxSame}枚（45ゲーム）`);
  }, 60_000);
});

describe('CPUが同じ数字の場へのフェスタを使う', () => {
  it('3〜5人の既定ルールで、通常のフェスタでペアの場に同じ数字を足す', async () => {
    let same = 0;
    let pair = 0;
    for (const n of [3, 4, 5]) {
      for (let seed = 1; seed <= 30; seed++) {
        await yieldToEventLoop();
        const { stats } = runCpuGame(n, seed * 31 + n);
        same += stats.festaSame;
        pair += stats.festaPair;
      }
    }
    expect(pair).toBeGreaterThan(0);
    expect(same).toBeGreaterThanOrEqual(pair);
    console.log(`同じ数字を足すフェスタ${same}回（うちペアの場に${pair}回）（90ゲーム）`);
  }, 60_000);
});

describe('ラビット8（CPUはそろったらすぐ宣言する）', () => {
  it('必要な枚数を少なくすると、手番以外・手札構築中の宣言も含めて最後まで止まらずに終わる', async () => {
    for (const rules of [{ rabbitEightCount: 4, rabbitEightStraight: false }, { rabbitEightCount: 4 }, { rabbitEightCount: 5, rabbitEightWild: false }]) {
      let declared = 0;
      for (const n of [3, 4, 5]) {
        for (let seed = 1; seed <= 20; seed++) {
          await yieldToEventLoop();
          const { state, stats } = runCpuGame(n, seed * 13 + n, { ...DEFAULT_RULES, ...rules });
          expect(state.phase).toBe('gameOver');
          declared += stats.rabbitEight;
        }
      }
      expect(declared).toBeGreaterThan(0);
      console.log(`ラビット8 ${JSON.stringify(rules)}：${declared}回（60ゲーム）`);
    }
  }, 120_000);

  it('既定（同じ数字8枚以上か、手札ちょうど8枚の連番）でのラビット8の回数（3〜5人・各100ゲーム）', async () => {
    const per: string[] = [];
    let declared = 0;
    for (const n of [3, 4, 5]) {
      let all = 0;
      let straight = 0;
      for (let seed = 1; seed <= 100; seed++) {
        await yieldToEventLoop();
        const { state, stats } = runCpuGame(n, seed * 7919 + n);
        expect(state.phase).toBe('gameOver');
        all += stats.rabbitEight;
        straight += stats.rabbitEightStraight;
      }
      declared += all;
      per.push(`${n}人 ${all}回（うち連番${straight}回）`);
    }
    console.log(`既定のラビット8：${per.join('・')}／合計${declared}回（300ゲーム）`);
  }, 120_000);
});

describe('CPUが4枚以上になった場に同じ枚数の組を出す', () => {
  it('3〜5人の既定ルールで、オーバーフェスタで4枚以上になった場を同じ枚数の組で上回ることがある', async () => {
    let bigPlays = 0;
    for (const n of [3, 4, 5]) {
      for (let seed = 1; seed <= 100; seed++) {
        await yieldToEventLoop();
        bigPlays += runCpuGame(n, seed * 7919 + n).stats.bigPlays;
      }
    }
    expect(bigPlays).toBeGreaterThan(0);
    console.log(`4枚以上の組を出した回数：${bigPlays}回（300ゲーム）`);
  }, 120_000);
});

describe('CPUだけで最後まで遊ぶ（オプションを変えて）', () => {
  const variants: Partial<RuleOptions>[] = [
    { specialInHand: true },
    { festaMaxField: 4 },
    { passDraw: 'optional' },
    { passDraw: 'none' },
    { passDraw: 'swap' },
    { eightCutCard: 'weakest' },
    { allowedAbilities: ['overFesta'] },
    { allowedAbilities: [] },
    { allowedAbilities: ['kiri'] },
    { specialInHand: true, allowedAbilities: ['overFesta'] },
  ];
  for (const v of variants) {
    it(`${JSON.stringify(v)} でも止まらずに終わる`, async () => {
      for (let seed = 1; seed <= 20; seed++) {
        await yieldToEventLoop();
        const { state } = runCpuGame(3 + (seed % 3), seed, { ...DEFAULT_RULES, ...v });
        expect(state.phase).toBe('gameOver');
      }
    }, 60_000);
  }
});
