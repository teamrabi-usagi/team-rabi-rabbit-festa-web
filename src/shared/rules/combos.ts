/**
 * 組の判定と強さ比較。
 * - 1枚出し / 階段（数字が連続した2〜3枚）/ 同じ数字（2枚か3枚）。
 * - オーバーフェスタで4枚以上になった場に合わせて出すときだけ、4枚以上の階段・同じ数字も出せる（maxSize で指定）。
 * - 強さは出したカードの中でふだん一番強いカードの★（small-strong では★の最小、ほかの構成では★の最大）。ワイルドの★は数えない。
 * - ワイルドは組の「一番強い数字」の代わりにはなれない（small-strong では階段の一番小さい数字、ほかは一番上の数字。ワイルド1枚だけでは出せない）。
 * - 同じ型・同じ枚数で、今の強さの向き（小さいうさぎコンテスト＝★が小さいほど強い／大きいうさぎコンテスト＝★が大きいほど強い）で場より強いものだけ出せる。
 */

import type { CardId } from '../types.js';
import { DECK_SIZE, MAX_NUMBER, MIN_NUMBER, bigStarStrong, cardNumber, cardStar, comboStrength, smallStrong } from './cards.js';

export type ComboKind = 'single' | 'stairs' | 'same';

export interface Combo {
  readonly kind: ComboKind;
  /** 組の枚数（ワイルドを含む）。 */
  readonly size: number;
  /** 強さ（ふだん一番強いカードの★。comboStrength を参照）。 */
  readonly strength: number;
  /** 組の一番小さい数字（ワイルド1枚出しは null）。 */
  readonly low: number | null;
  /** 組の一番大きい数字（ワイルド1枚出しは null）。 */
  readonly top: number | null;
  /** ワイルドが何の数字の代わりか（ワイルドなし・ワイルド1枚出しは null）。 */
  readonly wildAs: number | null;
  readonly wild: boolean;
}

/** 場の状態として比べるのに必要な部分。 */
export interface ComboShape {
  readonly kind: ComboKind;
  readonly size: number;
  readonly strength: number;
}

/** 何もない場に出せる枚数の上限（場に合わせて出すときは場の枚数まで）。 */
export const MAX_LEAD_SIZE = 3;

/**
 * ワイルド1枚出し（ふだんはどの1枚よりも弱い。small-strong では★79、ほかは★0として比べる）。
 * ルール上は出せない（ワイルドは一番強い数字の代わりになれない）。specialInHand=true で詰まないようにするときだけエンジンが使う。
 */
export function wildSingle(): Combo {
  return { kind: 'single', size: 1, strength: smallStrong() ? DECK_SIZE : 0, low: null, top: null, wildAs: null, wild: true };
}

export const KIND_LABELS: Readonly<Record<ComboKind, string>> = {
  single: '1枚出し',
  stairs: '階段',
  same: '同じ数字',
};

/**
 * 出そうとしているカード（通常カード + ワイルドを使うか）から、成り立つ組の解釈をすべて返す。
 * 成り立たなければ空配列。ワイルドを含むと複数の解釈がありうる（例：5+ワイルド → 5のペア／4-5の階段）。
 * maxSize は一度に出せる枚数の上限（何もない場には3枚。場に合わせて出すときは場の枚数）。
 */
export function interpretCombo(cards: readonly CardId[], wild: boolean, maxSize: number = MAX_LEAD_SIZE): Combo[] {
  if (new Set(cards).size !== cards.length) {
    return [];
  }
  const total = cards.length + (wild ? 1 : 0);
  if (total < 1 || total > Math.max(MAX_LEAD_SIZE, maxSize)) {
    return [];
  }
  if (cards.length === 0) {
    // ワイルド1枚だけは、ワイルド自体が一番強い数字になるので出せない
    return [];
  }
  const nums = cards.map(cardNumber);
  const strength = comboStrength(cards.map(cardStar));
  if (total === 1) {
    const v = nums[0] as number;
    return [{ kind: 'single', size: 1, strength, low: v, top: v, wildAs: null, wild: false }];
  }

  const out: Combo[] = [];
  const minN = Math.min(...nums);
  const maxN = Math.max(...nums);

  // 同じ数字
  if (minN === maxN) {
    out.push({ kind: 'same', size: total, strength, low: minN, top: minN, wildAs: wild ? minN : null, wild });
  }

  // 階段
  const distinct = new Set(nums).size === nums.length;
  if (distinct) {
    if (!wild) {
      if (maxN - minN === total - 1) {
        out.push({ kind: 'stairs', size: total, strength, low: minN, top: maxN, wildAs: null, wild: false });
      }
    } else {
      for (let low = Math.max(MIN_NUMBER, maxN - total + 1); low <= minN; low++) {
        const top = low + total - 1;
        if (top > MAX_NUMBER) {
          continue;
        }
        let missing: number | null = null;
        for (let v = low; v <= top; v++) {
          if (!nums.includes(v)) {
            missing = v;
          }
        }
        // ワイルドは一番強い数字（small-strong は一番小さい数字、ほかは一番上の数字）の代わりにはなれない
        if (missing !== null && missing !== (smallStrong() ? low : top)) {
          out.push({ kind: 'stairs', size: total, strength, low, top, wildAs: missing, wild: true });
        }
      }
    }
  }
  return out;
}

/** combo が場 field を上回るか。 */
export function beats(combo: ComboShape, field: ComboShape, revolution: boolean): boolean {
  if (combo.kind !== field.kind || combo.size !== field.size) {
    return false;
  }
  return bigStarStrong(revolution) ? combo.strength > field.strength : combo.strength < field.strength;
}

/** 表示用の名前（例：「5-6-7の階段」「8のペア」）。 */
export function describeCombo(c: Combo): string {
  if (c.low === null) {
    return 'ワイルド1枚出し（一番弱い1枚）';
  }
  if (c.kind === 'single') {
    return `${c.low}の1枚出し`;
  }
  if (c.kind === 'same') {
    return `${c.low}の${c.size === 2 ? 'ペア' : `${c.size}枚`}`;
  }
  const seq: number[] = [];
  for (let v = c.low; v <= (c.top as number); v++) {
    seq.push(v);
  }
  return `${seq.join('-')}の階段`;
}
