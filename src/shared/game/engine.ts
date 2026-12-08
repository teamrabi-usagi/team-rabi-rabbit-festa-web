/**
 * GameState を書き換える状態遷移関数群。入力（Action）はここで検証する。
 * 典拠: docs/rules-v3.md（末尾「実装で決めたこと」を含む）。
 */

import type { Ability, CardId, Rng, RuleOptions } from '../types.js';
import { abilitiesFor } from '../types.js';
import { ABILITY_LABELS, DEFAULT_RULES, MAX_PLAYERS, MIN_PLAYERS } from '../types.js';
import { MAX_NUMBER, MIN_NUMBER, allCardIds, cardNumber, cardStar, comboStrength, contestName, eightCutCardId, setDeckLayout, shuffleInPlace, smallStrong } from '../rules/cards.js';
import { beats, wildSingle, describeCombo, interpretCombo, type Combo, type ComboKind } from '../rules/combos.js';
import type { FieldCard, FieldState, GameState, LogKind, PlayerState, RabbitEightDeclaration } from './state.js';

/** パスで引くか（引けるのは山札からだけ。捨て札の山からは引けない）。 */
export type DrawSource = 'none' | 'deck';

export type Action =
  /** 手札構築：discard を捨て（配列の最後が捨て札の山の一番上になる）、同じ枚数を山札から引く（捨て札の山からは引けない）。 */
  | { readonly type: 'build'; readonly discard: readonly CardId[] }
  /**
   * カードを出す。wild=true なら特殊カードをワイルドとして組に含める。kind / wildAs で解釈を指定（省略時は既定の解釈）。
   * kiri=true なら特殊カードを8切りとして使う（組に8が入っていること。出した後に場を流して続けて出す）。wild と一緒には使えない。
   */
  | { readonly type: 'play'; readonly cards: readonly CardId[]; readonly wild?: boolean; readonly kind?: ComboKind; readonly wildAs?: number | null; readonly kiri?: boolean }
  | { readonly type: 'festa'; readonly card: CardId }
  /**
   * 特殊カード（ワイルド以外）。overFesta の cards は、場の上か下へ続く連番（足す順）の通常カードか、場と同じ数字の通常カード（1枚以上）。
   * 省略すると足せるだけ全部（連番を優先）を足す。
   */
  | { readonly type: 'special'; readonly ability: Exclude<Ability, 'wild' | 'kiri'>; readonly cards?: readonly CardId[] }
  /** パス。draw を省略すると、必ず引く設定（forced・swap）では山札があれば山札から1枚引き、それ以外は引かない。 */
  | { readonly type: 'pass'; readonly draw?: DrawSource }
  /** takeField：場を上回って出した後、直前に場にあった組を手札に加える（true）か加えない（false）か。 */
  | { readonly type: 'takeField'; readonly take: boolean }
  /** passDraw='swap' のとき、引いた後に捨てる1枚。 */
  | { readonly type: 'swapDiscard'; readonly card: CardId }
  /** ラビット8を宣言して上がる。自分の手番でなくても、手札構築フェーズ中でもよい。 */
  | { readonly type: 'rabbitEight' };

interface Failure {
  readonly ok: false;
  readonly code: string;
  readonly message: string;
}

export type EngineResult = { readonly ok: true } | Failure;

const OK: EngineResult = { ok: true };

function fail(code: string, message: string): Failure {
  return { ok: false, code, message };
}

export interface PlayerSetup {
  readonly name: string;
  readonly isCpu: boolean;
}

// ---------------------------------------------------------------- 準備

export function createGame(setup: readonly PlayerSetup[], options: RuleOptions = DEFAULT_RULES, rng: Rng = Math.random): GameState {
  if (setup.length < MIN_PLAYERS || setup.length > MAX_PLAYERS) {
    throw new Error(`createGame(): player count must be ${MIN_PLAYERS}-${MAX_PLAYERS}, got ${setup.length}`);
  }
  setDeckLayout(options.deckLayout ?? 'small-strong');
  const players: PlayerState[] = setup.map((s, index) => ({
    index,
    name: s.name,
    isCpu: s.isCpu,
    lives: options.startingLives,
    hand: [],
    special: 'held',
    usedAbility: null,
    out: false,
    built: false,
    ownDiscards: [],
  }));
  const state: GameState = {
    options,
    players,
    phase: 'build',
    roundNo: 0,
    parent: Math.floor(rng() * players.length),
    turn: 0,
    deck: [],
    discard: [],
    played: [],
    field: null,
    passCount: 0,
    revolution: false,
    continuing: false,
    pendingSwap: false,
    pendingTake: null,
    finishOrder: [],
    leader: null,
    log: [],
    lastRound: null,
    loser: null,
    lastRabbitEight: null,
    version: 0,
  };
  log(state, null, 'game', `ゲーム開始（${players.length}人・ライフ${options.startingLives}）`);
  startRound(state, rng);
  return state;
}

function startRound(state: GameState, rng: Rng): void {
  const { options } = state;
  state.roundNo += 1;
  const cards = shuffleInPlace(allCardIds(), rng);
  for (const p of state.players) {
    p.hand = cards.splice(cards.length - options.handSize, options.handSize);
    p.special = 'held';
    p.usedAbility = null;
    p.out = false;
    p.built = false;
    p.ownDiscards = [];
  }
  // 捨て札の山は空から始まる（手札構築で捨てたカードと、流れた場のカードが入る）
  state.discard = [];
  state.deck = cards;
  state.played = [];
  state.field = null;
  state.passCount = 0;
  state.revolution = false;
  state.continuing = false;
  state.pendingSwap = false;
  state.pendingTake = null;
  state.finishOrder = [];
  state.leader = null;
  state.lastRabbitEight = null;
  state.phase = 'build';
  state.turn = state.parent;
  log(state, null, 'round', `第${state.roundNo}ラウンド開始。親は${name(state, state.parent)}`);
  bump(state);
}

/** ラウンド結果の画面のあとに呼ぶ。 */
export function startNextRound(state: GameState, rng: Rng = Math.random): EngineResult {
  if (state.phase !== 'roundEnd') {
    return fail('bad_phase', 'ラウンド終了時だけ次のラウンドを始められます');
  }
  startRound(state, rng);
  return OK;
}

// ---------------------------------------------------------------- 参照ヘルパー

export function name(state: GameState, index: number): string {
  return state.players[index]?.name ?? `P${index}`;
}

/** ルール上の手札の枚数（specialInHand=true なら未使用の特殊カードを数える）。 */
export function handCount(state: GameState, p: PlayerState): number {
  return p.hand.length + (state.options.specialInHand && p.special === 'held' ? 1 : 0);
}

export function activePlayers(state: GameState): PlayerState[] {
  return state.players.filter((p) => !p.out);
}

function nextActive(state: GameState, from: number): number {
  const n = state.players.length;
  for (let k = 1; k <= n; k++) {
    const q = (from + k) % n;
    if (!(state.players[q] as PlayerState).out) {
      return q;
    }
  }
  return from;
}

export function canUseAbility(state: GameState, p: PlayerState, ability: Ability): boolean {
  return p.special === 'held' && abilitiesFor(state.options, p.index).includes(ability);
}

/** 場のカードから表示用のカード列（数字の昇順）を返す。 */
function fieldCardsFromCombo(cards: readonly CardId[], combo: Combo): FieldCard[] {
  const list: FieldCard[] = cards.map((id) => ({ id, as: null }));
  if (combo.wild) {
    list.push({ id: null, as: combo.wildAs });
  }
  const num = (c: FieldCard): number => (c.id !== null ? cardNumber(c.id) : (c.as ?? -1));
  return list.sort((a, b) => num(a) - num(b) || (a.id ?? 99) - (b.id ?? 99));
}

/**
 * 手番の人が cards（+ワイルド）を出すときに、場に対して出せる解釈の一覧。空なら出せない。
 * kiri=true（特殊カードを8切りとして使う）は、組に8が入っていて、8切りを使えるときだけ（ワイルドとは一緒に使えない）。
 */
export function playOptions(state: GameState, playerIndex: number, cards: readonly CardId[], wild: boolean, kiri = false): Combo[] {
  if (state.phase !== 'play' || state.turn !== playerIndex || waiting(state)) {
    return [];
  }
  const p = state.players[playerIndex];
  if (p === undefined || p.out) {
    return [];
  }
  if (!cards.every((id) => p.hand.includes(id))) {
    return [];
  }
  if (kiri && (wild || !canKiri(state, p) || !cards.some(isEight))) {
    return [];
  }
  if (wild && cards.length === 0) {
    return wildSingleFallback(state, p) ? [wildSingle()] : [];
  }
  if (wild && !canUseAbility(state, p, 'wild')) {
    return [];
  }
  const field = state.field;
  if (field === null) {
    // 何もない場への切り出しは3枚まで
    return interpretCombo(cards, wild);
  }
  // 場に合わせて出すときは、場と同じ枚数まで（オーバーフェスタで4枚以上になった場にも同じ枚数で出せる）
  return interpretCombo(cards, wild, field.size).filter((c) => beats(c, field, state.revolution));
}

function canPlayWild(state: GameState, p: PlayerState): boolean {
  return (canUseAbility(state, p, 'wild') && p.hand.length > 0) || wildSingleFallback(state, p);
}

/**
 * ワイルドは一番強い数字の代わりになれないので、ワイルド1枚だけでは出せない。
 * 実装で決めたこと：specialInHand=true で手札が特殊カードだけ・場が空・革命を選べない設定のときだけは、
 * 詰まないようにワイルド1枚出し（どの1枚よりも弱い）を認める。
 */
function wildSingleFallback(state: GameState, p: PlayerState): boolean {
  return (
    state.options.specialInHand &&
    p.special === 'held' &&
    p.hand.length === 0 &&
    state.field === null &&
    !abilitiesFor(state.options, p.index).includes('revolution')
  );
}

/** 既定の解釈：同じ数字を優先、階段ならふだんの向きで一番強い側の数字が強い解釈（small-strong は一番小さい数字が小さいもの）。 */
function pickDefaultCombo(options: readonly Combo[]): Combo | undefined {
  const same = options.find((c) => c.kind === 'same');
  if (same !== undefined) {
    return same;
  }
  if (smallStrong()) {
    return [...options].sort((a, b) => (a.low ?? Infinity) - (b.low ?? Infinity))[0];
  }
  return [...options].sort((a, b) => (b.top ?? -1) - (a.top ?? -1))[0];
}

/** 連番で足す数字（足す順）。up なら場の一番上の数字+1から大きい方へ、そうでなければ一番下の数字-1から小さい方へ。1枚出し・階段の場だけ。 */
function festaRunNumbers(f: FieldState, up: boolean): number[] {
  if (f.kind === 'same' || f.low === null || f.top === null) {
    return [];
  }
  const out: number[] = [];
  if (up) {
    for (let v = f.top + 1; v <= MAX_NUMBER; v++) out.push(v);
  } else {
    for (let v = f.low - 1; v >= MIN_NUMBER; v--) out.push(v);
  }
  return out;
}

/** card を同じ数字として足せるか：場と同じ数字なら★に関係なく足せる（オーナー決定）。1枚出し・同じ数字の場だけ。 */
function festaSameOk(f: FieldState, card: CardId): boolean {
  return f.kind !== 'stairs' && f.low !== null && cardNumber(card) === f.low;
}

/** フェスタで足したときの場の型と、連番を足す側。 */
type FestaShape = { readonly kind: 'stairs'; readonly up: boolean } | { readonly kind: 'same' };

/**
 * フェスタで足せる数字（足せない場なら空）。手札の条件は見ない。
 * フェスタは場が強くならなくても足してよい（オーナー決定）。階段・1枚出しの場には一番上の次の数字か一番下の前の数字（連番）、
 * 同じ数字・1枚出しの場には場と同じ数字（★に関係なく）を足せる。1枚出しの場ではどれも足せる（どれにするかは足すカードで決まる）。
 */
export function festaTargets(state: GameState): number[] {
  const f = state.field;
  if (f === null || f.low === null || f.top === null || f.size >= state.options.festaMaxField) {
    return [];
  }
  const out: number[] = [];
  for (const up of [false, true]) {
    const run = festaRunNumbers(f, up)[0];
    if (run !== undefined) {
      out.push(run);
    }
  }
  if (f.kind !== 'stairs') {
    out.push(f.low);
  }
  return out.sort((a, b) => a - b);
}

function festaShape(state: GameState, card: CardId): FestaShape | null {
  const f = state.field;
  if (f === null || f.low === null || f.top === null || f.size >= state.options.festaMaxField) {
    return null;
  }
  for (const up of [true, false]) {
    if (cardNumber(card) === festaRunNumbers(f, up)[0]) {
      return { kind: 'stairs', up };
    }
  }
  return festaSameOk(f, card) ? { kind: 'same' } : null;
}

/** card をフェスタで足したときの場の型（足せないカードなら null）。 */
export function festaKind(state: GameState, card: CardId): 'stairs' | 'same' | null {
  return festaShape(state, card)?.kind ?? null;
}

export function canFesta(state: GameState, playerIndex: number, card: CardId): boolean {
  if (state.phase !== 'play' || state.turn !== playerIndex || waiting(state)) {
    return false;
  }
  const p = state.players[playerIndex];
  if (p === undefined || p.out || !p.hand.includes(card)) {
    return false;
  }
  return festaKind(state, card) !== null && handCount(state, p) >= 2;
}

/** 8切りの力を持たせられる数字。 */
export const KIRI_NUMBER = 8;

export function isEight(id: CardId): boolean {
  return cardNumber(id) === KIRI_NUMBER;
}

/**
 * 特殊カードを8切りとして使えるか（手札に8があること）。8切りは、8を含む組を出すときに特殊カードを一緒に使い、
 * 出した後に場を流して続けて出す。出せる条件はふつうと同じ（場を上回れるとき・何もない場への切り出し）。
 */
export function canKiri(state: GameState, p: PlayerState): boolean {
  return canUseAbility(state, p, 'kiri') && p.hand.some(isEight);
}

/** オーバーフェスタで足せるカード。どれも先頭から k 枚が「k 枚足すとき」のカード。 */
export interface OverFestaOptions {
  /** 一番上の次の数字から大きい方への連番（足す順。各数字はふだん一番弱いカード）。1枚出しか階段の場のとき。 */
  readonly runUp: readonly CardId[];
  /** 一番下の前の数字から小さい方への連番（足す順。各数字はふだん一番弱いカード）。1枚出しか階段の場のとき。 */
  readonly runDown: readonly CardId[];
  /** 場と同じ数字のカード（★に関係なく足せる。ふだん弱い順）。1枚出しか同じ数字の場のとき。 */
  readonly same: readonly CardId[];
}

/** 手札から、各数字のふだん一番弱いカードで作る連番（足す順）。 */
function overFestaRun(f: FieldState, p: PlayerState, up: boolean): CardId[] {
  const run: CardId[] = [];
  for (const v of festaRunNumbers(f, up)) {
    const id = p.hand.filter((c) => cardNumber(c) === v).sort((a, b) => (smallStrong() ? cardStar(b) - cardStar(a) : cardStar(a) - cardStar(b)))[0];
    if (id === undefined) break;
    run.push(id);
  }
  return run;
}

/**
 * オーバーフェスタで足せるカード（場の枚数の上限はない）。使えなければ null。
 * 足す向きは通常のフェスタと同じくどちらでもよい（場が強くならなくてもよい）。連番は一度に片側へ続けて足す。
 * 1枚出しの場には、連番を足して階段にするか、同じ数字を足して同じ数字の組にするかを選べる。
 */
export function overFestaOptions(state: GameState, p: PlayerState): OverFestaOptions | null {
  const f = state.field;
  if (!canUseAbility(state, p, 'overFesta') || f === null || f.top === null || f.low === null) {
    return null;
  }
  const runUp = overFestaRun(f, p, true);
  const runDown = overFestaRun(f, p, false);
  const same = p.hand.filter((c) => festaSameOk(f, c)).sort((a, b) => (smallStrong() ? cardStar(b) - cardStar(a) : cardStar(a) - cardStar(b)));
  return runUp.length > 0 || runDown.length > 0 || same.length > 0 ? { runUp, runDown, same } : null;
}

/** cards がオーバーフェスタで足せる組なら、足した後の場の型（と連番を足す側）を返す。 */
function overFestaShape(f: FieldState, p: PlayerState, cards: readonly CardId[]): FestaShape | null {
  if (f.top === null || f.low === null || cards.length === 0 || new Set(cards).size !== cards.length || !cards.every((id) => p.hand.includes(id))) {
    return null;
  }
  for (const up of [true, false]) {
    const run = festaRunNumbers(f, up);
    if (cards.every((id, i) => cardNumber(id) === run[i])) {
      return { kind: 'stairs', up };
    }
  }
  if (cards.every((id) => festaSameOk(f, id))) {
    return { kind: 'same' };
  }
  return null;
}

/**
 * フェスタ（通常・オーバー）で cards を場に足す（足す順に並んだ連番、または同じ数字）。
 * 場の強さは足したカードを含めた組の強さ comboStrength（small-strong は★の最小、ほかは★の最大）で計算し直す。
 * 弱いカードを足しても強さは変わらず、強いカードを足せば強くなる（オーナー決定）。
 */
function addToField(f: FieldState, shape: FestaShape, cards: readonly CardId[], state: GameState): void {
  const added = cards.map((id) => ({ id, as: null }));
  state.played.push(...cards);
  if (shape.kind === 'stairs' && !shape.up) {
    // 小さい数字の側に足すので、場の並び（数字の小さい順）の先頭へ
    f.cards.unshift(...added.reverse());
    f.low = (f.low as number) - cards.length;
  } else {
    f.cards.push(...added);
    if (shape.kind === 'stairs') {
      f.top = (f.top as number) + cards.length;
    }
  }
  f.kind = shape.kind;
  f.size += cards.length;
  f.strength = comboStrength([f.strength, ...cards.map(cardStar)]);
}

export function canPass(state: GameState, playerIndex: number): boolean {
  return state.phase === 'play' && state.turn === playerIndex && !waiting(state) && state.field !== null;
}

export interface AbilityAvailability {
  readonly kiri: boolean;
  readonly revolution: boolean;
  readonly wild: boolean;
  readonly overFesta: boolean;
}

/** 手番の人が今使える特殊能力（ワイルドは「組に使える可能性がある」かどうか）。 */
export function abilityAvailability(state: GameState, playerIndex: number): AbilityAvailability {
  const p = state.players[playerIndex];
  const myTurn = state.phase === 'play' && state.turn === playerIndex && !waiting(state) && p !== undefined && !p.out;
  if (!myTurn || p === undefined) {
    return { kiri: false, revolution: false, wild: false, overFesta: false };
  }
  return {
    kiri: canKiri(state, p),
    revolution: canUseAbility(state, p, 'revolution'),
    wild: canPlayWild(state, p),
    overFesta: overFestaOptions(state, p) !== null,
  };
}

// ---------------------------------------------------------------- 行動

export function applyAction(state: GameState, playerIndex: number, action: Action, rng: Rng = Math.random): EngineResult {
  const p = state.players[playerIndex];
  if (p === undefined) {
    return fail('bad_player', 'プレイヤーが見つかりません');
  }
  if (action.type === 'rabbitEight') {
    // ラビット8は手番に関係なく宣言できる
    return doRabbitEight(state, p, rng);
  }
  if (state.turn !== playerIndex) {
    return fail('not_your_turn', 'あなたの手番ではありません');
  }
  switch (action.type) {
    case 'build':
      return doBuild(state, p, action.discard, rng);
    case 'play':
      return doPlay(state, p, action.cards, action.wild === true, action.kind, action.wildAs, action.kiri === true);
    case 'festa':
      return doFesta(state, p, action.card);
    case 'special':
      return doSpecial(state, p, action.ability, action.cards);
    case 'pass':
      return doPass(state, p, action.draw);
    case 'takeField':
      return doTakeField(state, p, action.take);
    case 'swapDiscard':
      return doSwapDiscard(state, p, action.card);
    default:
      return fail('bad_action', '不明な行動です');
  }
}

function doBuild(state: GameState, p: PlayerState, discard: readonly CardId[], rng: Rng): EngineResult {
  if (state.phase !== 'build' || p.built) {
    return fail('bad_phase', '手札構築フェーズではありません');
  }
  if (new Set(discard).size !== discard.length || !discard.every((id) => p.hand.includes(id))) {
    return fail('bad_cards', '捨てるカードが手札にありません');
  }
  const k = discard.length;
  // 引けるのは山札からだけなので、捨てられるのは山札の枚数まで
  if (k > state.deck.length) {
    return fail('bad_draw', `山札が${state.deck.length}枚なので、捨てられるのは${state.deck.length}枚までです`);
  }
  const drawn = state.deck.splice(state.deck.length - k, k).reverse();
  p.hand = p.hand.filter((id) => !discard.includes(id)).concat(drawn);
  // 引いた後に、捨てたカードを捨て札の山に置く（配列の最後が一番上）。
  state.discard.push(...discard);
  p.ownDiscards.push(...discard);
  p.built = true;
  if (k === 0) {
    log(state, p.index, 'build', `${p.name}：手札をそのまま残した`);
  } else {
    // 捨て札の山は一番上しか見えないので、ログにも捨てたカードの中身は書かない（一番上は画面で見える）。
    log(state, p.index, 'build', `${p.name}：${k}枚捨てて、山札から${k}枚引いた`);
  }
  advanceBuild(state, p.index, rng);
  bump(state);
  return OK;
}

/** 手札構築で次の人へ（ラビット8で上がった人は構築を終えた扱いで飛ばす）。全員終えたら大富豪フェーズへ。 */
function advanceBuild(state: GameState, from: number, rng: Rng): void {
  const n = state.players.length;
  if (state.players.every((q) => q.built)) {
    state.phase = 'play';
    const pick = Math.floor(rng() * n);
    state.leader = (state.players[pick] as PlayerState).out ? nextActive(state, pick) : pick;
    state.turn = state.leader;
    log(state, null, 'info', `大富豪フェーズ開始。最初に出すのは${name(state, state.leader)}`);
    return;
  }
  for (let k = 1; k <= n; k++) {
    const q = (from + k) % n;
    if (!(state.players[q] as PlayerState).built) {
      state.turn = q;
      return;
    }
  }
}

function requirePlayTurn(state: GameState, p: PlayerState): Failure | null {
  if (state.phase !== 'play') {
    return fail('bad_phase', '大富豪フェーズではありません');
  }
  if (p.out) {
    return fail('already_out', 'すでに上がっています');
  }
  if (state.pendingSwap) {
    return fail('pending_swap', '先に捨てるカードを選んでください');
  }
  if (state.pendingTake !== null) {
    return fail('pending_take', '先に、場にあったカードを手札に加えるか選んでください');
  }
  return null;
}

/** 手番の人の選択待ち（swap で捨てる1枚・takeField で加えるか）。 */
function waiting(state: GameState): boolean {
  return state.pendingSwap || state.pendingTake !== null;
}

function doPlay(
  state: GameState,
  p: PlayerState,
  cards: readonly CardId[],
  wild: boolean,
  kind: ComboKind | undefined,
  wildAs: number | null | undefined,
  kiri: boolean,
): EngineResult {
  const bad = requirePlayTurn(state, p);
  if (bad) {
    return bad;
  }
  if (kiri) {
    if (wild) {
      return fail('cannot_kiri', '特殊カードはワイルドか8切りのどちらか1つにしか使えません');
    }
    if (!canUseAbility(state, p, 'kiri')) {
      return fail('cannot_special', '特殊カードを8切りとして使えません');
    }
    if (!cards.some(isEight)) {
      return fail('cannot_kiri', '8切りは8を含む組を出すときに使えます');
    }
  }
  const options = playOptions(state, p.index, cards, wild, kiri);
  if (options.length === 0) {
    return fail('cannot_play', state.field === null ? 'その組は出せません' : '場を上回る組ではありません');
  }
  const chosen =
    kind === undefined && wildAs === undefined
      ? pickDefaultCombo(options)
      : options.find((c) => (kind === undefined || c.kind === kind) && (wildAs === undefined || c.wildAs === wildAs));
  if (chosen === undefined) {
    return fail('cannot_play', '指定した組の解釈では出せません');
  }
  p.hand = p.hand.filter((id) => !cards.includes(id));
  if (wild) {
    useSpecial(p, 'wild');
  }
  if (kiri) {
    useSpecial(p, 'kiri');
  }
  // 上回って出したときの直前の組（フェスタで足したカードを含む。特殊カードは入らない）
  const beaten = state.field === null ? [] : state.field.cards.flatMap((c) => (c.id === null ? [] : [c.id]));
  const fieldCards = fieldCardsFromCombo(cards, chosen);
  state.played.push(...fieldCards.flatMap((c) => (c.id === null ? [] : [c.id])));
  state.field = {
    cards: fieldCards,
    kind: chosen.kind,
    size: chosen.size,
    strength: chosen.strength,
    low: chosen.low,
    top: chosen.top,
    owner: p.index,
    ...(kiri ? { kiri: true } : {}),
  };
  state.passCount = 0;
  state.continuing = false;
  log(state, p.index, 'play', `${p.name}：${describeCombo(chosen)}を出した（★${chosen.strength}${wild ? '・ワイルド使用' : ''}${kiri ? '・特殊カードで8切り' : ''}）`);
  // 上がるときは選ばない（加えると上がれなくなるだけなので）
  if (state.options.takeField && beaten.length > 0 && handCount(state, p) > 0) {
    state.pendingTake = beaten;
    bump(state);
    return OK;
  }
  afterPlay(state, p);
  return OK;
}

/** この組に8切りつきの8が入っているか（1枚出しでも組の一部でも）。 */
export function hasEightCutCard(state: GameState, cards: readonly CardId[]): boolean {
  const id = eightCutCardId(state.options.eightCutCard);
  return id !== null && cards.includes(id);
}

/** 出した後（takeField を選んだ後）。特殊カードの8切りで出したか、8切りつきの8を出していれば、場を流して同じ人が続けて出す。 */
function afterPlay(state: GameState, p: PlayerState): void {
  const f = state.field;
  const kiri = f?.kiri === true;
  if (f === null || (!kiri && !hasEightCutCard(state, f.cards.flatMap((c) => (c.id === null ? [] : [c.id]))))) {
    afterAct(state, p);
    return;
  }
  log(state, p.index, 'special', kiri ? `${p.name}：特殊カードで8切り！ 8で場を流した` : `${p.name}：8切りつきの8で8切り！ 場を流した`);
  discardField(state);
  state.passCount = 0;
  state.continuing = false;
  if (handCount(state, p) === 0) {
    goOut(state, p);
    if (checkRoundEnd(state)) {
      return;
    }
    state.turn = nextActive(state, p.index);
  } else {
    state.turn = p.index;
  }
  bump(state);
}

/** takeField：直前に場にあった組を、全部手札に加えるか、加えないか。 */
function doTakeField(state: GameState, p: PlayerState, take: boolean): EngineResult {
  const cards = state.pendingTake;
  if (state.phase !== 'play' || cards === null) {
    return fail('bad_phase', '場にあったカードを手札に加える場面ではありません');
  }
  state.pendingTake = null;
  if (take) {
    p.hand.push(...cards);
    state.played = state.played.filter((id) => !cards.includes(id));
    log(state, p.index, 'take', `${p.name}：場にあった${cards.map(cardLabel).join('・')}を手札に加えた`);
  } else {
    log(state, p.index, 'take', `${p.name}：場にあったカードは手札に加えなかった`);
  }
  afterPlay(state, p);
  return OK;
}

function doFesta(state: GameState, p: PlayerState, card: CardId): EngineResult {
  const bad = requirePlayTurn(state, p);
  if (bad) {
    return bad;
  }
  if (!canFesta(state, p.index, card)) {
    return fail('cannot_festa', 'フェスタできません');
  }
  const f = state.field;
  if (f === null || f.top === null) {
    return fail('cannot_festa', 'フェスタできません');
  }
  const how = festaShape(state, card) as FestaShape;
  const kind = how.kind;
  p.hand = p.hand.filter((id) => id !== card);
  addToField(f, how, [card], state);
  f.owner = p.index;
  state.passCount = 0;
  state.continuing = false;
  const shape = `${kind === 'stairs' ? `${f.low}〜${f.top}の階段` : `${f.low}の${f.size}枚`}に（★${f.strength}）`;
  log(state, p.index, 'festa', `${p.name}：フェスタ！ ${cardLabel(card)}を足して${shape}`);
  afterAct(state, p);
  return OK;
}

function doSpecial(state: GameState, p: PlayerState, ability: Exclude<Ability, 'wild' | 'kiri'>, cards: readonly CardId[] | undefined): EngineResult {
  const bad = requirePlayTurn(state, p);
  if (bad) {
    return bad;
  }
  if (ability !== 'revolution' && ability !== 'overFesta') {
    // ワイルド・8切りは組と一緒に使う（play の wild / kiri）
    return fail('bad_action', 'その能力は、カードを出すときに一緒に使います');
  }
  if (!canUseAbility(state, p, ability)) {
    return fail('cannot_special', '特殊カードを使えません');
  }
  if (ability === 'revolution') {
    useSpecial(p, 'revolution');
    state.revolution = !state.revolution;
    log(state, p.index, 'special', `${p.name}：特殊カードで革命！ ${contestName(state.revolution)}（★が${state.revolution === smallStrong() ? '大きい' : '小さい'}ほど強い）`);
    if (handCount(state, p) === 0) {
      goOut(state, p);
      if (checkRoundEnd(state)) {
        return OK;
      }
      state.continuing = false;
      advanceAfterOut(state, p);
    } else {
      state.continuing = true;
    }
    bump(state);
    return OK;
  }
  // overFesta
  const opts = overFestaOptions(state, p);
  const f = state.field;
  if (opts === null || f === null || f.top === null) {
    return fail('cannot_over_festa', 'オーバーフェスタは、場に連番か同じ数字で足せるカードがあるときだけ使えます');
  }
  // cards を省略したら足せるだけ全部（一番長いもの。同じ長さなら上側の連番・下側の連番・同じ数字の順）
  const add: readonly CardId[] = cards ?? [opts.runUp, opts.runDown, opts.same].reduce((a, b) => (b.length > a.length ? b : a));
  const how = overFestaShape(f, p, add);
  if (how === null) {
    return fail('cannot_over_festa', 'オーバーフェスタで足すカードは、場の上か下へ続く連番か、場と同じ数字にしてください');
  }
  const kind = how.kind;
  useSpecial(p, 'overFesta');
  p.hand = p.hand.filter((id) => !add.includes(id));
  addToField(f, how, add, state);
  f.owner = p.index;
  state.passCount = 0;
  state.continuing = false;
  const shape = kind === 'stairs' ? `${f.low}〜${f.top}の階段（${f.size}枚）` : `${f.low}の${f.size}枚`;
  log(state, p.index, 'special', `${p.name}：特殊カードでオーバーフェスタ！ ${add.map(cardLabel).join('・')}を足して${shape}に（★${f.strength}）`);
  afterAct(state, p);
  return OK;
}

function doPass(state: GameState, p: PlayerState, requested: DrawSource | undefined): EngineResult {
  const bad = requirePlayTurn(state, p);
  if (bad) {
    return bad;
  }
  if (state.field === null) {
    return fail('cannot_pass', '場にカードがないときはパスできません（出す番です）');
  }
  const rule = state.options.passDraw;
  // パスで引けるのは山札からだけ。山札がなくなったら引かない（捨て札の山からは引けない。オーナー決定）
  const must = (rule === 'forced' || rule === 'swap') && state.deck.length > 0;
  const draw: DrawSource = requested ?? (must ? 'deck' : 'none');
  if (draw === 'deck') {
    if (rule === 'none') {
      return fail('cannot_draw', 'この設定ではパスしても引けません');
    }
    if (state.deck.length === 0) {
      return fail('cannot_draw', '山札がなくなったので、パスしても引けません');
    }
  } else if (draw !== 'none') {
    return fail('cannot_draw', 'パスで引けるのは山札からだけです');
  } else if (must) {
    return fail('must_draw', rule === 'swap' ? 'この設定ではパスしたら1枚引いて1枚捨てます' : 'パスしたら山札から1枚引きます');
  }
  state.continuing = false;
  state.passCount += 1;
  if (draw === 'none') {
    log(state, p.index, 'pass', `${p.name}：パス`);
  } else {
    p.hand.push(state.deck.pop() as CardId);
    log(state, p.index, 'pass', `${p.name}：パスして山札から1枚引いた`);
    if (rule === 'swap') {
      state.pendingSwap = true;
      bump(state);
      return OK;
    }
  }
  advanceAfterPass(state, p);
  bump(state);
  return OK;
}

function doSwapDiscard(state: GameState, p: PlayerState, card: CardId): EngineResult {
  if (state.phase !== 'play' || !state.pendingSwap) {
    return fail('bad_phase', '捨てるカードを選ぶ場面ではありません');
  }
  if (!p.hand.includes(card)) {
    return fail('bad_cards', 'そのカードは手札にありません');
  }
  p.hand = p.hand.filter((id) => id !== card);
  state.discard.push(card);
  p.ownDiscards.push(card);
  state.pendingSwap = false;
  log(state, p.index, 'pass', `${p.name}：${cardLabel(card)}を捨て札の山に置いた`);
  advanceAfterPass(state, p);
  bump(state);
  return OK;
}

// ---------------------------------------------------------------- ラビット8

/** ラビット8の成り立ち方。 */
export interface RabbitEightMatch {
  readonly kind: 'same' | 'straight';
  /** 同じ数字ならその数字、連番なら一番下の数字。 */
  readonly low: number;
  /** 同じ数字ならその数字、連番なら一番上の数字。 */
  readonly top: number;
  /** 手元の特殊カードをワイルドとして数えるか。 */
  readonly wild: boolean;
  /** ワイルドが代わりをする数字（使わないなら null）。 */
  readonly wildAs: number | null;
}

/**
 * ラビット8を宣言できるなら、その成り立ち方を返す（できなければ null）。
 * 手札の通常カードに、同じ数字が rabbitEightCount 枚以上ある。
 * rabbitEightStraight=true なら、手札がちょうど rabbitEightCount 枚で、その全部が数字の連番（1ずつ続く）のときもよい。
 * rabbitEightWild=true なら、同じ数字のほうで手元の未使用の特殊カード（ワイルドを選べる設定のとき）を1枚分に数えてよい。
 * 連番のほうでワイルドを数えるのは rabbitEightStraightWild=true のときだけ（通常カードが1枚少ない手札＋ワイルドで連番）。
 * ワイルドを使わずに成り立つなら、そちらを選ぶ。手番やフェーズ（手札構築・大富豪）、革命・場の状況には関係ない。
 */
export function rabbitEightMatch(state: GameState, playerIndex: number): RabbitEightMatch | null {
  const p = state.players[playerIndex];
  if ((state.phase !== 'build' && state.phase !== 'play') || p === undefined || p.out) {
    return null;
  }
  const { rabbitEightCount: need, rabbitEightStraight: straightOk, rabbitEightWild, rabbitEightStraightWild, rabbitEightWildTop } = state.options;
  const count = new Map<number, number>();
  for (const id of p.hand) {
    count.set(cardNumber(id), (count.get(cardNumber(id)) ?? 0) + 1);
  }
  const canWild = canUseAbility(state, p, 'wild');
  // 連番は手札の全部で作るので、通常カードの数字が全部ちがうときだけ
  const distinct = count.size === p.hand.length;
  for (const useWild of [false, true]) {
    // 同じ数字（数字が大きい方を優先）
    if (!useWild || (rabbitEightWild && canWild)) {
      const extra = useWild ? 1 : 0;
      for (let v = MAX_NUMBER; v >= MIN_NUMBER; v--) {
        if ((count.get(v) ?? 0) + extra >= need && (count.get(v) ?? 0) >= 1) {
          return { kind: 'same', low: v, top: v, wild: useWild && (count.get(v) ?? 0) < need, wildAs: useWild && (count.get(v) ?? 0) < need ? v : null };
        }
      }
    }
    if (!straightOk || !distinct) {
      continue;
    }
    // 連番は手札ちょうど need 枚（ワイルドを数えるなら、通常カード need-1 枚＋ワイルド）
    const sizeOk = useWild ? rabbitEightStraightWild && canWild && p.hand.length + 1 === need : handCount(state, p) === need;
    if (!sizeOk) {
      continue;
    }
    // 連番（一番大きい数字の次は一番小さい数字に戻らない。一番上が大きい方を優先）
    for (let low = MAX_NUMBER - need + 1; low >= MIN_NUMBER; low--) {
      const top = low + need - 1;
      const missing: number[] = [];
      for (let v = low; v <= top; v++) {
        if ((count.get(v) ?? 0) === 0) missing.push(v);
      }
      if (missing.length === 0) {
        return { kind: 'straight', low, top, wild: false, wildAs: null };
      }
      // rabbitEightWildTop=false なら、組と同じく一番強い数字（small-strong は一番下、ほかは一番上）にはワイルドを使わない
      if (useWild && missing.length === 1 && (rabbitEightWildTop || missing[0] !== (smallStrong() ? low : top))) {
        return { kind: 'straight', low, top, wild: true, wildAs: missing[0] as number };
      }
    }
  }
  return null;
}

/** ラビット8：手札を全部公開して、その時点で上がる（公開した手札は捨て札の山の上へ）。 */
function doRabbitEight(state: GameState, p: PlayerState, rng: Rng): EngineResult {
  const m = rabbitEightMatch(state, p.index);
  if (m === null) {
    const need = state.options.rabbitEightCount;
    return fail('cannot_rabbit_eight', `ラビット8は、手札に同じ数字が${need}枚以上あるとき${state.options.rabbitEightStraight ? `か、手札ちょうど${need}枚が連番のとき` : ''}だけ宣言できます`);
  }
  const wasTurn = state.turn === p.index;
  const cards = [...p.hand].sort((a, b) => a - b);
  if (m.wild) {
    useSpecial(p, 'wild');
  }
  state.discard.push(...cards);
  p.hand = [];
  const n = m.kind === 'same' ? cards.filter((id) => cardNumber(id) === m.low).length + (m.wild ? 1 : 0) : 0;
  const shape = m.kind === 'same' ? `${m.low}が${n}枚` : `${m.low}〜${m.top}の連番`;
  log(state, p.index, 'rabbit8', `${p.name}：ラビット8！（${shape}${m.wild ? `・ワイルドを${m.wildAs}の代わりに` : ''}） 手札を公開：${cards.map(cardLabel).join(' ')}`);
  const decl: RabbitEightDeclaration = { seq: state.log.length - 1, player: p.index, cards, kind: m.kind, low: m.low, top: m.top, wild: m.wild, wildAs: m.wildAs };
  state.lastRabbitEight = decl;
  goOut(state, p);
  if (checkRoundEnd(state)) {
    return OK;
  }
  if (state.phase === 'build') {
    p.built = true;
    if (wasTurn || state.players.every((q) => q.built)) {
      advanceBuild(state, p.index, rng);
    }
  } else if (wasTurn) {
    state.pendingSwap = false;
    state.pendingTake = null;
    state.continuing = false;
    advanceAfterOut(state, p);
  }
  bump(state);
  return OK;
}

// ---------------------------------------------------------------- 進行

function advanceAfterPass(state: GameState, p: PlayerState): void {
  const f = state.field;
  if (f !== null) {
    const owner = state.players[f.owner] as PlayerState;
    const active = activePlayers(state).length;
    const needed = owner.out ? active : active - 1;
    if (state.passCount >= needed) {
      flowField(state);
      state.turn = owner.out ? nextActive(state, owner.index) : owner.index;
      return;
    }
  }
  state.turn = nextActive(state, p.index);
}

function flowField(state: GameState): void {
  discardField(state);
  state.passCount = 0;
  log(state, null, 'flow', '全員パスで場が流れた');
}

/** 場を流す：この場に出したカードを出した順に捨て札の山の上へ置く（最後に出したカードが一番上）。 */
function discardField(state: GameState): void {
  state.discard.push(...state.played);
  state.played = [];
  state.field = null;
}

/** 出す・フェスタ・オーバーフェスタの後。 */
function afterAct(state: GameState, p: PlayerState): void {
  if (handCount(state, p) === 0) {
    goOut(state, p);
    if (checkRoundEnd(state)) {
      return;
    }
  }
  state.turn = nextActive(state, p.index);
  bump(state);
}

/** 革命で上がったときなど、場に出さずに抜けた人の次へ。 */
function advanceAfterOut(state: GameState, p: PlayerState): void {
  if (state.field !== null) {
    const owner = state.players[state.field.owner] as PlayerState;
    const active = activePlayers(state).length;
    if (state.passCount >= (owner.out ? active : active - 1)) {
      flowField(state);
      state.turn = owner.out ? nextActive(state, owner.index) : owner.index;
      return;
    }
  }
  state.turn = nextActive(state, p.index);
}

function goOut(state: GameState, p: PlayerState): void {
  p.out = true;
  state.finishOrder.push(p.index);
  log(state, p.index, 'out', `${p.name}：上がり！（${state.finishOrder.length}番目）`);
}

function checkRoundEnd(state: GameState): boolean {
  const rest = activePlayers(state);
  if (rest.length > 1) {
    return false;
  }
  const loser = rest[0] as PlayerState;
  discardField(state);
  loser.lives -= 1;
  const gameOver = loser.lives <= 0;
  state.lastRound = {
    roundNo: state.roundNo,
    loser: loser.index,
    finishOrder: [...state.finishOrder],
    lives: state.players.map((q) => q.lives),
    gameOver,
  };
  log(state, loser.index, 'round', `第${state.roundNo}ラウンド終了：${loser.name}が最後まで残り、ライフを1つ失った（残り${loser.lives}）`);
  state.parent = loser.index;
  state.continuing = false;
  state.pendingTake = null;
  if (gameOver) {
    state.phase = 'gameOver';
    state.loser = loser.index;
    log(state, loser.index, 'game', `ゲーム終了：${loser.name}のライフが0になった。${loser.name}の負け、ほかの全員の勝ち！`);
  } else {
    state.phase = 'roundEnd';
  }
  bump(state);
  return true;
}

function useSpecial(p: PlayerState, ability: Ability): void {
  p.special = 'used';
  p.usedAbility = ability;
}

function log(state: GameState, player: number | null, kind: LogKind, text: string): void {
  state.log.push({ seq: state.log.length, round: state.roundNo, player, kind, text });
}

function bump(state: GameState): void {
  state.version += 1;
}

export function cardLabel(id: CardId): string {
  return `${cardNumber(id)}(★${cardStar(id)})`;
}

export function abilityLabel(a: Ability): string {
  return ABILITY_LABELS[a];
}
