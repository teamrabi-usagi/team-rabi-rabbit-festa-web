/**
 * CPUの思考。考え方はシミュレーター（v3bsim.js）と同じ：
 * - 手札を「出す回数が少なく、強い組が残る」ように分ける（ビットDP）。
 * - 場が空なら一番弱い組から出す。場があるときは、出した後の手札の評価が上がる手だけ選ぶ（強いカードは温存されやすい）。
 * - 8切り・革命・ワイルド・オーバーフェスタは、使ったほうが手札の評価が上がるときに使う。
 * - パス後に引くのは、引いたほうが手札の評価が上がるときだけ（ふつうは引かない）。
 * CPUが見るのは自分の手札と公開情報（捨て札の山の一番上・除外されたカード・場）と、自分が捨て札の山に置いたカードの記憶だけ。
 * 捨て札の山の一番上より下は、自分が置いたカード以外は知らない前提で判断する。
 */

import type { Ability, CardId, Rng } from '../types.js';
import { DECK_SIZE, MAX_NUMBER, MIN_NUMBER, cardNumber, cardStar } from '../rules/cards.js';
import type { ComboKind } from '../rules/combos.js';
import { MAX_LEAD_SIZE, beats } from '../rules/combos.js';
import { canFesta, canKiri, handCount, overFestaOptions, playOptions, rabbitEightMatch, type Action } from './engine.js';
import type { GameState, PlayerState } from './state.js';

/** 手札の中の特殊カード（ワイルドとして扱う）を表す印。 */
const SP = -1;

interface Part {
  /** 通常カードのID（SP を含むことがある）。 */
  readonly tokens: readonly number[];
  readonly kind: ComboKind;
  readonly size: number;
  readonly str: number;
  /** 組の一番小さい数字（ワイルド1枚出しは null）。 */
  readonly lo: number | null;
  readonly wildAs: number | null;
}

interface DpResult {
  readonly val: number;
  readonly parts: readonly Part[];
  readonly all: readonly Part[];
}

interface Abilities {
  readonly W: boolean;
  readonly K: boolean;
  readonly R: boolean;
  readonly F: boolean;
}

const KIRI_LEAD_BONUS = 0.6;
const BUILD_MARGIN = 0.2;
const DP_MAX = 14;

function strOf(tokens: readonly number[]): number {
  let m = 0;
  for (const t of tokens) {
    if (t !== SP) {
      m = Math.max(m, cardStar(t));
    }
  }
  return m;
}

/** 手札から作れる組（引数の hand 内の位置をビットで持つ）。 */
function combos(hand: readonly number[]): { mask: number; part: Part }[] {
  const out: { mask: number; part: Part }[] = [];
  const byV: number[][] = Array.from({ length: MAX_NUMBER + 1 }, () => []);
  let w = -1;
  hand.forEach((t, i) => {
    if (t === SP) {
      w = i;
    } else {
      (byV[cardNumber(t)] as number[]).push(i);
    }
  });
  const add = (idx: number[], kind: ComboKind, lo: number | null, wildAs: number | null): void => {
    let mask = 0;
    for (const i of idx) {
      mask |= 1 << i;
    }
    const tokens = idx.map((i) => hand[i] as number);
    out.push({ mask, part: { tokens, kind, size: idx.length, str: strOf(tokens), lo, wildAs } });
  };
  // ワイルドは一番上の数字の代わりになれない：ワイルド1枚だけの組・ワイルドが階段の一番上になる組は作らない。
  hand.forEach((t, i) => {
    if (t !== SP) add([i], 'single', cardNumber(t), null);
  });
  for (let v = MIN_NUMBER; v <= MAX_NUMBER; v++) {
    const L = byV[v] as number[];
    for (let a = 0; a < L.length; a++) {
      const ia = L[a] as number;
      if (w >= 0) add([ia, w], 'same', v, v);
      for (let b = a + 1; b < L.length; b++) {
        const ib = L[b] as number;
        add([ia, ib], 'same', v, null);
        if (w >= 0) add([ia, ib, w], 'same', v, v);
        for (let c = b + 1; c < L.length; c++) add([ia, ib, L[c] as number], 'same', v, null);
      }
    }
  }
  const withW = (v: number): number[] => (byV[v] as number[]).concat(w >= 0 ? [w] : []);
  for (let v = MIN_NUMBER; v < MAX_NUMBER; v++) {
    for (const a of withW(v)) {
      for (const b of byV[v + 1] as number[]) {
        if (a === b) continue;
        const wildAs = a === w ? v : null;
        add([a, b], 'stairs', v, wildAs);
      }
    }
  }
  for (let v = MIN_NUMBER; v + 2 <= MAX_NUMBER; v++) {
    for (const a of withW(v)) {
      for (const b of withW(v + 1)) {
        for (const c of byV[v + 2] as number[]) {
          if (a === w && b === w) continue;
          const wildAs = a === w ? v : b === w ? v + 1 : null;
          add([a, b, c], 'stairs', v, wildAs);
        }
      }
    }
  }
  return out;
}

const sv = (str: number, rev: boolean): number => (rev ? (DECK_SIZE + 1 - str) / (DECK_SIZE + 1) : str / DECK_SIZE);
const cval = (p: Part, rev: boolean): number => -1 + 0.9 * sv(p.str, rev) ** 2;

const cache = new Map<string, DpResult>();

/** 手札の最適な分け方（評価値が高いほど良い）。 */
function dp(handIn: readonly number[], rev: boolean): DpResult {
  // 強い順（ID の大きい順。特殊カード SP は先頭）
  const hand = [...handIn].sort((a, b) => (a === SP ? -1 : b === SP ? 1 : b - a));
  const key = (rev ? 'r' : 'n') + hand.join(',');
  const hit = cache.get(key);
  if (hit !== undefined) {
    return hit;
  }
  let res: DpResult;
  if (hand.length > DP_MAX) {
    // 引きすぎた手札は概算：強いほうから DP_MAX 枚を分け、残りは1枚ずつ。
    const head = hand.slice(0, DP_MAX);
    const tail = hand.slice(DP_MAX);
    const d = dp(head, rev);
    const singles: Part[] = tail.map((t) => ({ tokens: [t], kind: 'single', size: 1, str: strOf([t]), lo: t === SP ? null : cardNumber(t), wildAs: null }));
    res = { val: d.val + singles.reduce((s, p) => s + cval(p, rev), 0), parts: [...d.parts, ...singles], all: d.all };
  } else {
    const n = hand.length;
    const cs = combos(hand);
    // 一番下のビットごとに、組のマスク・評価値・番号を平たい配列で持つ（内側のループを軽くする）。
    const byLow: number[][] = Array.from({ length: n }, () => []);
    const masks = new Int32Array(cs.length);
    const vals = new Float64Array(cs.length);
    cs.forEach((c, i) => {
      masks[i] = c.mask;
      vals[i] = cval(c.part, rev);
      (byLow[31 - Math.clz32(c.mask & -c.mask)] as number[]).push(i);
    });
    const size = 1 << n;
    const F = new Float64Array(size);
    const CH = new Int32Array(size);
    for (let m = 1; m < size; m++) {
      const list = byLow[31 - Math.clz32(m & -m)] as number[];
      let best = -Infinity;
      let bc = -1;
      for (let k = 0; k < list.length; k++) {
        const i = list[k] as number;
        const cm = masks[i] as number;
        if ((cm & m) === cm) {
          const v = (vals[i] as number) + (F[m ^ cm] as number);
          if (v > best) {
            best = v;
            bc = i;
          }
        }
      }
      F[m] = best;
      CH[m] = bc;
    }
    const parts: Part[] = [];
    // 分けられない手札（ワイルドを組に入れられない）は評価 -Infinity・分け方なし
    for (let m = F[size - 1] === -Infinity ? 0 : size - 1; m > 0; ) {
      const c = cs[CH[m] as number] as { mask: number; part: Part };
      parts.push(c.part);
      m ^= c.mask;
    }
    res = { val: n > 0 ? (F[size - 1] as number) : 0, parts, all: cs.map((c) => c.part) };
  }
  if (cache.size > 200000) {
    cache.clear();
  }
  cache.set(key, res);
  return res;
}

/** 手札の評価。h に SP（特殊カード）を含めてよい。 */
function hv(h: readonly number[], rev: boolean, A: Abilities): number {
  const nat = h.filter((x) => x !== SP);
  const base = dp(nat, rev).val;
  if (nat.length === h.length) {
    return base;
  }
  let best = base;
  if (A.W) best = Math.max(best, dp(h, rev).val);
  if (A.R) best = Math.max(best, dp(nat, !rev).val - 0.3);
  if (A.K) best = Math.max(best, base + 0.2);
  if (A.F) best = Math.max(best, base + 0.1);
  return best;
}

function abilitiesOf(state: GameState): Abilities {
  const a: readonly Ability[] = state.options.allowedAbilities;
  return { W: a.includes('wild'), K: a.includes('kiri'), R: a.includes('revolution'), F: a.includes('overFesta') };
}

function tokensOf(p: PlayerState): number[] {
  return p.special === 'held' ? [...p.hand, SP] : [...p.hand];
}

function without(h: readonly number[], ids: readonly number[]): number[] {
  const c = [...h];
  for (const id of ids) {
    const i = c.indexOf(id);
    if (i >= 0) c.splice(i, 1);
  }
  return c;
}

/**
 * 捨て札の山のうち、p が知っているカード（位置→カード）。一番上と、自分が置いたカードだけ。
 * 自分が置いたカードの位置は、山への出し入れがすべて公開の行動なので数えて分かる。
 */
function knownPile(state: GameState, p: PlayerState): Map<number, CardId> {
  const known = new Map<number, CardId>();
  const mine = new Set(p.ownDiscards);
  state.discard.forEach((id, i) => {
    if (i === state.discard.length - 1 || mine.has(id)) known.set(i, id);
  });
  return known;
}

/** 見えていないカード（山札の中身の推定に使う。捨て札の山の見えない部分も含む）。 */
function unseenCards(state: GameState, p: PlayerState): CardId[] {
  const seen = new Set<CardId>([...p.hand, ...knownPile(state, p).values(), ...state.removed]);
  if (state.field !== null) {
    for (const c of state.field.cards) {
      if (c.id !== null) seen.add(c.id);
    }
  }
  const out: CardId[] = [];
  for (let id = 0; id < DECK_SIZE; id++) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

function sample<T>(arr: readonly T[], rng: Rng): T {
  return arr[Math.floor(rng() * arr.length)] as T;
}

// ---------------------------------------------------------------- 手札構築

function decideBuild(state: GameState, p: PlayerState, rng: Rng): Action {
  const A = abilitiesOf(state);
  const h = tokensOf(p);
  const sc = (x: readonly number[]): number => hv(x, false, A);
  const base = sc(h);
  const keep = p.hand.map((id) => [base - sc(without(h, [id])), id] as const).sort((a, b) => a[0] - b[0]);
  const first = keep[0];
  if (first === undefined) {
    return { type: 'build', discard: [], fromDiscard: 0 };
  }
  const h0 = without(h, [first[1]]);
  const s0 = sc(h0);
  const pool = unseenCards(state, p);
  let E = 0;
  const ns = Math.min(8, pool.length);
  for (let k = 0; k < ns; k++) {
    E += sc(h0.concat([sample(pool, rng)])) - s0;
  }
  E = ns > 0 ? E / ns : 0;
  // 引いたカードは読めない分だけ割り引く（シミュレーターより慎重に。強い1枚を捨てすぎないように）。
  let D = keep.filter(([v]) => v < E - BUILD_MARGIN).map(([, id]) => id);
  const supply = state.deck.length + state.discard.length;
  D = D.slice(0, supply);
  if (D.length === 0) {
    return { type: 'build', discard: [], fromDiscard: 0 };
  }
  let cur = without(h, D);
  let need = D.length;
  let fromDiscard = 0;
  let deckLeft = state.deck.length;
  // 捨て札の山は、知っているカード（一番上・自分が置いたカード）だけを見て引くか決める。
  // 知らないカードは山札と同じく期待値 E で、山札が足りないときだけ引く。
  const known = knownPile(state, p);
  let pos = state.discard.length - 1;
  while (need > 0 && pos >= 0) {
    const card = known.get(pos);
    const worth = card !== undefined && sc(cur.concat([card])) - sc(cur) >= E;
    if (worth || need > deckLeft) {
      if (card !== undefined) cur = cur.concat([card]);
      pos--;
      fromDiscard++;
      need--;
    } else {
      break;
    }
  }
  deckLeft -= need;
  // 捨てる順はばらばら（一番上に何が来るかを読ませない）。
  const order = [...D];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j] as CardId, order[i] as CardId];
  }
  return { type: 'build', discard: order, fromDiscard };
}

// ---------------------------------------------------------------- 大富豪

interface Candidate {
  readonly action: Action;
  readonly g: number;
}

const BIG_COMBO_LIMIT = 400;

/**
 * 手札から作れる size 枚（4枚以上）の階段・同じ数字。hand に SP（ワイルド）を含めてよい（1つの組に1枚まで・一番上の数字には使わない）。
 * 数が多くなりすぎないよう BIG_COMBO_LIMIT 個で打ち切る。
 */
function bigCombos(hand: readonly number[], kind: ComboKind, size: number): Part[] {
  const out: Part[] = [];
  const hasW = hand.includes(SP);
  const byV: number[][] = Array.from({ length: MAX_NUMBER + 1 }, () => []);
  for (const t of hand) {
    if (t !== SP) (byV[cardNumber(t)] as number[]).push(t);
  }
  const push = (tokens: number[], lo: number, wildAs: number | null): boolean => {
    out.push({ tokens, kind, size, str: strOf(tokens), lo, wildAs });
    return out.length < BIG_COMBO_LIMIT;
  };
  if (kind === 'same') {
    for (let v = MIN_NUMBER; v <= MAX_NUMBER; v++) {
      const L = byV[v] as number[];
      // 本物のカード k 枚（k = size か、ワイルドを入れて size-1）を選ぶ
      for (const k of hasW ? [size, size - 1] : [size]) {
        if (k < 1 || L.length < k) continue;
        const pick = (start: number, acc: number[]): boolean => {
          if (acc.length === k) return push(k === size ? acc : [...acc, SP], v, k === size ? null : v);
          for (let i = start; i < L.length; i++) {
            if (!pick(i + 1, [...acc, L[i] as number])) return false;
          }
          return true;
        };
        if (!pick(0, [])) return out;
      }
    }
    return out;
  }
  if (kind === 'stairs') {
    for (let lo = MIN_NUMBER; lo + size - 1 <= MAX_NUMBER; lo++) {
      const top = lo + size - 1;
      const walk = (v: number, acc: number[], usedW: boolean, wildAs: number | null): boolean => {
        if (v > top) return push(acc, lo, wildAs);
        for (const t of byV[v] as number[]) {
          if (!walk(v + 1, [...acc, t], usedW, wildAs)) return false;
        }
        // ワイルドは1枚まで・一番上の数字には使わない
        if (hasW && !usedW && v !== top) {
          if (!walk(v + 1, [...acc, SP], true, v)) return false;
        }
        return true;
      };
      if (!walk(lo, [], false, null)) return out;
    }
  }
  return out;
}

function partToAction(part: Part): Action {
  const cards = part.tokens.filter((t) => t !== SP);
  const wild = part.tokens.includes(SP);
  return wild ? { type: 'play', cards, wild: true, kind: part.kind, wildAs: part.wildAs } : { type: 'play', cards, kind: part.kind };
}

function decidePlay(state: GameState, p: PlayerState, rng: Rng): Action {
  const A = abilitiesOf(state);
  const rev = state.revolution;
  const h = tokensOf(p);
  const hasSP = p.special === 'held';
  const nat = p.hand;
  const V0 = hv(h, rev, A);
  const field = state.field;

  if (field === null) {
    const dn = dp(nat, rev);
    if (hasSP && A.R && handCount(state, p) >= 2 && nat.length >= 1 && dp(nat, !rev).val > dn.val + 0.3) {
      return { type: 'special', ability: 'revolution' };
    }
    const useW = A.W && hasSP && dp(h, rev).val > dn.val;
    const d = useW ? dp(h, rev) : dn;
    const sorted = [...d.parts].sort((a, b) => sv(a.str, rev) - sv(b.str, rev) || b.size - a.size);
    const pick = sorted[0];
    if (pick !== undefined) {
      return partToAction(pick);
    }
    // 通常カードがない（specialInHand=true で特殊カードだけ残った）
    if (A.R) return { type: 'special', ability: 'revolution' };
    return { type: 'play', cards: [], wild: true };
  }

  const cand: Candidate[] = [];
  const src = A.W && hasSP ? h : nat;
  const d = dp(src, rev);
  for (const c of d.all) {
    if (c.kind !== field.kind || c.size !== field.size) continue;
    if (!beats({ kind: c.kind, size: c.size, strength: c.str }, field, rev)) continue;
    const after = without(h, c.tokens);
    cand.push({ action: partToAction(c), g: hv(after, rev, A) - V0 });
  }
  // オーバーフェスタで4枚以上になった場には、同じ型・同じ枚数の組を一度に出す
  if (field.size > MAX_LEAD_SIZE) {
    for (const c of bigCombos(src, field.kind, field.size)) {
      if (!beats({ kind: c.kind, size: c.size, strength: c.str }, field, rev)) continue;
      cand.push({ action: partToAction(c), g: hv(without(h, c.tokens), rev, A) - V0 });
    }
  }
  // フェスタ
  // フェスタ：足せるカード（連番・同じ数字。場を強くする向きだけ）をそれぞれ評価する
  for (const card of nat) {
    if (canFesta(state, p.index, card)) {
      cand.push({ action: { type: 'festa', card }, g: hv(without(h, [card]), rev, A) - V0 });
    }
  }
  if (hasSP) {
    // オーバーフェスタ：連番・同じ数字それぞれ、足す枚数（先頭から k 枚）ごとに評価する。
    const of = overFestaOptions(state, p);
    if (of !== null) {
      for (const list of [of.run, of.same]) {
        for (let k = 1; k <= list.length; k++) {
          const add = list.slice(0, k);
          cand.push({ action: { type: 'special', ability: 'overFesta', cards: add }, g: hv(without(h, [SP, ...add]), rev, A) - V0 });
        }
      }
    }
    if (canKiri(state, p)) {
      cand.push({ action: { type: 'special', ability: 'kiri' }, g: hv(without(h, [SP]), rev, A) - V0 + KIRI_LEAD_BONUS });
    }
    if (A.R && !state.continuing) {
      const after = without(h, [SP]);
      const g = hv(after, !rev, A) - hv(after, rev, A) - 0.3;
      if (g > 0) cand.push({ action: { type: 'special', ability: 'revolution' }, g });
    }
  }
  cand.sort((a, b) => b.g - a.g);
  const best = cand[0];
  if (best !== undefined && best.g > 0) {
    return best.action;
  }
  return { type: 'pass', draw: decidePassDraw(state, p, h, V0, rng) };
}

function decidePassDraw(state: GameState, p: PlayerState, h: readonly number[], V0: number, rng: Rng): 'none' | 'deck' | 'discard' {
  const rule = state.options.passDraw;
  if (rule === 'none') {
    return 'none';
  }
  const A = abilitiesOf(state);
  const rev = state.revolution;
  const top = state.discard[state.discard.length - 1];
  if (rule === 'swap' || rule === 'forced') {
    // 必ず引く：捨て札の山の一番上が役に立つならそれ、そうでなければ山札
    if (top !== undefined && hv(h.concat([top]), rev, A) > V0) return 'discard';
    return state.deck.length > 0 ? 'deck' : top !== undefined ? 'discard' : 'none';
  }
  if (top !== undefined && hv(h.concat([top]), rev, A) > V0) {
    return 'discard';
  }
  if (state.deck.length > 0) {
    const pool = unseenCards(state, p);
    let E = 0;
    const ns = Math.min(6, pool.length);
    for (let k = 0; k < ns; k++) {
      E += hv(h.concat([sample(pool, rng)]), rev, A);
    }
    if (ns > 0 && E / ns > V0) {
      return 'deck';
    }
  }
  return 'none';
}

function decideSwapDiscard(state: GameState, p: PlayerState): Action {
  const A = abilitiesOf(state);
  const h = tokensOf(p);
  let best: CardId = p.hand[0] as CardId;
  let bestV = -Infinity;
  for (const id of p.hand) {
    const v = hv(without(h, [id]), state.revolution, A);
    if (v > bestV) {
      bestV = v;
      best = id;
    }
  }
  return { type: 'swapDiscard', card: best };
}

/** CPU（または自動操作）の次の行動。手番の人について呼ぶ。 */
export function decideCpuAction(state: GameState, playerIndex: number, rng: Rng = Math.random): Action {
  const p = state.players[playerIndex];
  if (p === undefined) {
    throw new Error(`decideCpuAction(): no player ${playerIndex}`);
  }
  // ラビット8がそろっていれば、すぐ宣言して上がる
  if (rabbitEightMatch(state, playerIndex) !== null) {
    return { type: 'rabbitEight' };
  }
  if (state.phase === 'build') {
    return decideBuild(state, p, rng);
  }
  if (state.pendingSwap) {
    return decideSwapDiscard(state, p);
  }
  return decidePlay(state, p, rng);
}

/** CPUの行動が万一ルールに通らなかったときの安全な代わり（テストでは使われないことを確かめる）。 */
export function fallbackAction(state: GameState, playerIndex: number): Action {
  const p = state.players[playerIndex] as PlayerState;
  if (state.phase === 'build') {
    return { type: 'build', discard: [], fromDiscard: 0 };
  }
  if (state.pendingSwap) {
    return { type: 'swapDiscard', card: p.hand[0] as CardId };
  }
  if (state.field !== null) {
    return { type: 'pass', draw: 'none' };
  }
  for (const id of p.hand) {
    if (playOptions(state, playerIndex, [id], false).length > 0) {
      return { type: 'play', cards: [id] };
    }
  }
  return { type: 'play', cards: [], wild: true };
}

/** テスト用に内部の評価関数を公開する。 */
/**
 * ラビット8を今すぐ宣言するCPU（いなければ null）。CPUはそろった時点ですぐ宣言する。
 * 同時に2人以上が宣言できるときは、席順（今の手番の人から時計回り）で先の人から。
 * 人間のプレイヤーは画面のボタンで自分から宣言するので、ここでは見ない。
 */
export function cpuRabbitEightDeclarer(state: GameState): number | null {
  const n = state.players.length;
  for (let k = 0; k < n; k++) {
    const i = (state.turn + k) % n;
    const p = state.players[i];
    if (p !== undefined && p.isCpu && rabbitEightMatch(state, i) !== null) {
      return i;
    }
  }
  return null;
}

export const __cpuInternals = { dp, hv, SP };
