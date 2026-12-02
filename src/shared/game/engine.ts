/**
 * GameState を書き換える状態遷移関数群。入力（Action）はここで検証する。
 * 典拠: docs/rules-v3.md（末尾「実装で決めたこと」を含む）。
 */

import type { Ability, CardId, Rng, RuleOptions } from '../types.js';
import { ABILITY_LABELS, DEFAULT_RULES, MAX_PLAYERS, MIN_PLAYERS } from '../types.js';
import { KIRI_STAR_LIMIT, MAX_NUMBER, allCardIds, cardNumber, cardStar, shuffleInPlace } from '../rules/cards.js';
import { beats, describeCombo, interpretCombo, type Combo, type ComboKind } from '../rules/combos.js';
import type { FieldCard, GameState, LogKind, PlayerState } from './state.js';

export type DrawSource = 'none' | 'deck' | 'discard';

export type Action =
  /** 手札構築：discard を捨て（配列の最後が捨て札の山の一番上になる）、捨て札の山の上から fromDiscard 枚・残りを山札から引く。 */
  | { readonly type: 'build'; readonly discard: readonly CardId[]; readonly fromDiscard: number }
  /** カードを出す。wild=true なら特殊カードをワイルドとして組に含める。kind / wildAs で解釈を指定（省略時は既定の解釈）。 */
  | { readonly type: 'play'; readonly cards: readonly CardId[]; readonly wild?: boolean; readonly kind?: ComboKind; readonly wildAs?: number | null }
  | { readonly type: 'festa'; readonly card: CardId }
  /** 特殊カード（ワイルド以外）。doubleFesta の cards は省略すると★の低いものを自動で選ぶ。 */
  | { readonly type: 'special'; readonly ability: Exclude<Ability, 'wild'>; readonly cards?: readonly CardId[] }
  | { readonly type: 'pass'; readonly draw?: DrawSource }
  /** passDraw='swap' のとき、引いた後に捨てる1枚。 */
  | { readonly type: 'swapDiscard'; readonly card: CardId };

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
    removed: [],
    field: null,
    passCount: 0,
    revolution: false,
    continuing: false,
    pendingSwap: false,
    finishOrder: [],
    leader: null,
    log: [],
    lastRound: null,
    loser: null,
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
  }
  state.discard = cards.splice(cards.length - options.initialDiscard, options.initialDiscard);
  state.deck = cards;
  state.removed = [];
  state.field = null;
  state.passCount = 0;
  state.revolution = false;
  state.continuing = false;
  state.pendingSwap = false;
  state.finishOrder = [];
  state.leader = null;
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
  return p.special === 'held' && state.options.allowedAbilities.includes(ability);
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
 */
export function playOptions(state: GameState, playerIndex: number, cards: readonly CardId[], wild: boolean): Combo[] {
  if (state.phase !== 'play' || state.turn !== playerIndex || state.pendingSwap) {
    return [];
  }
  const p = state.players[playerIndex];
  if (p === undefined || p.out) {
    return [];
  }
  if (!cards.every((id) => p.hand.includes(id))) {
    return [];
  }
  if (wild && !canPlayWild(state, p)) {
    return [];
  }
  const combos = interpretCombo(cards, wild);
  const field = state.field;
  if (field === null) {
    return combos;
  }
  return combos.filter((c) => beats(c, field, state.revolution));
}

function canPlayWild(state: GameState, p: PlayerState): boolean {
  if (canUseAbility(state, p, 'wild')) {
    return true;
  }
  // 実装で決めたこと：specialInHand=true で手札が特殊カードだけ・場が空・ワイルドも革命も選べない設定のときは、
  // 詰まないようにワイルド1枚出しを認める。
  return (
    state.options.specialInHand &&
    p.special === 'held' &&
    p.hand.length === 0 &&
    state.field === null &&
    !state.options.allowedAbilities.includes('revolution')
  );
}

/** 既定の解釈：同じ数字を優先、階段ならワイルドをなるべく上の数字として使う。 */
function pickDefaultCombo(options: readonly Combo[]): Combo | undefined {
  const same = options.find((c) => c.kind === 'same');
  if (same !== undefined) {
    return same;
  }
  return [...options].sort((a, b) => (b.top ?? -1) - (a.top ?? -1))[0];
}

/** フェスタで足せる数字（足せない場なら null）。手札の条件は見ない。 */
export function festaTarget(state: GameState): number | null {
  const f = state.field;
  if (f === null || f.low === null || f.top === null) {
    return null;
  }
  if (f.kind === 'same') {
    return null;
  }
  if (f.size >= state.options.festaMaxField || f.top >= MAX_NUMBER) {
    return null;
  }
  return f.top + 1;
}

export function canFesta(state: GameState, playerIndex: number, card: CardId): boolean {
  if (state.phase !== 'play' || state.turn !== playerIndex || state.pendingSwap) {
    return false;
  }
  const p = state.players[playerIndex];
  if (p === undefined || p.out || !p.hand.includes(card)) {
    return false;
  }
  const target = festaTarget(state);
  return target !== null && cardNumber(card) === target && handCount(state, p) >= 2;
}

export function canKiri(state: GameState, p: PlayerState): boolean {
  const f = state.field;
  if (!canUseAbility(state, p, 'kiri') || f === null) {
    return false;
  }
  if (state.options.kiriRule === 'any') {
    return true;
  }
  return f.kind === 'single' && f.size === 1 && f.strength < KIRI_STAR_LIMIT;
}

/** ダブルフェスタで足す2枚の候補（★の低い順に選ぶ）。使えなければ null。 */
export function doubleFestaCards(state: GameState, p: PlayerState): [CardId, CardId] | null {
  const f = state.field;
  if (!canUseAbility(state, p, 'doubleFesta') || f === null || f.size !== 1 || f.top === null || f.low === null) {
    return null;
  }
  if (state.options.festaMaxField < 3 || f.top + 2 > MAX_NUMBER) {
    return null;
  }
  const pick = (v: number): CardId | undefined => p.hand.filter((id) => cardNumber(id) === v).sort((a, b) => cardStar(a) - cardStar(b))[0];
  const a = pick(f.top + 1);
  const b = pick(f.top + 2);
  return a !== undefined && b !== undefined ? [a, b] : null;
}

export function canPass(state: GameState, playerIndex: number): boolean {
  return state.phase === 'play' && state.turn === playerIndex && !state.pendingSwap && state.field !== null;
}

export interface AbilityAvailability {
  readonly kiri: boolean;
  readonly revolution: boolean;
  readonly wild: boolean;
  readonly doubleFesta: boolean;
}

/** 手番の人が今使える特殊能力（ワイルドは「組に使える可能性がある」かどうか）。 */
export function abilityAvailability(state: GameState, playerIndex: number): AbilityAvailability {
  const p = state.players[playerIndex];
  const myTurn = state.phase === 'play' && state.turn === playerIndex && !state.pendingSwap && p !== undefined && !p.out;
  if (!myTurn || p === undefined) {
    return { kiri: false, revolution: false, wild: false, doubleFesta: false };
  }
  return {
    kiri: canKiri(state, p),
    revolution: canUseAbility(state, p, 'revolution'),
    wild: canPlayWild(state, p),
    doubleFesta: doubleFestaCards(state, p) !== null,
  };
}

// ---------------------------------------------------------------- 行動

export function applyAction(state: GameState, playerIndex: number, action: Action, rng: Rng = Math.random): EngineResult {
  const p = state.players[playerIndex];
  if (p === undefined) {
    return fail('bad_player', 'プレイヤーが見つかりません');
  }
  if (state.turn !== playerIndex) {
    return fail('not_your_turn', 'あなたの手番ではありません');
  }
  switch (action.type) {
    case 'build':
      return doBuild(state, p, action.discard, action.fromDiscard, rng);
    case 'play':
      return doPlay(state, p, action.cards, action.wild === true, action.kind, action.wildAs);
    case 'festa':
      return doFesta(state, p, action.card);
    case 'special':
      return doSpecial(state, p, action.ability, action.cards);
    case 'pass':
      return doPass(state, p, action.draw ?? 'none');
    case 'swapDiscard':
      return doSwapDiscard(state, p, action.card);
    default:
      return fail('bad_action', '不明な行動です');
  }
}

function doBuild(state: GameState, p: PlayerState, discard: readonly CardId[], fromDiscard: number, rng: Rng): EngineResult {
  if (state.phase !== 'build' || p.built) {
    return fail('bad_phase', '手札構築フェーズではありません');
  }
  if (new Set(discard).size !== discard.length || !discard.every((id) => p.hand.includes(id))) {
    return fail('bad_cards', '捨てるカードが手札にありません');
  }
  const k = discard.length;
  if (!Number.isInteger(fromDiscard) || fromDiscard < 0 || fromDiscard > k) {
    return fail('bad_draw', '捨て札の山から引けるのは捨てた枚数までです');
  }
  if (fromDiscard > state.discard.length || k - fromDiscard > state.deck.length) {
    return fail('bad_draw', '山札または捨て札の山の枚数が足りません');
  }
  const drawn: CardId[] = [];
  for (let i = 0; i < fromDiscard; i++) {
    drawn.push(state.discard.pop() as CardId);
  }
  for (let i = 0; i < k - fromDiscard; i++) {
    drawn.push(state.deck.pop() as CardId);
  }
  p.hand = p.hand.filter((id) => !discard.includes(id)).concat(drawn);
  // 引いた後に、捨てたカードを捨て札の山に置く（配列の最後が一番上）。
  state.discard.push(...discard);
  p.built = true;
  if (k === 0) {
    log(state, p.index, 'build', `${p.name}：手札をそのまま残した`);
  } else {
    const src = fromDiscard === 0 ? `山札から${k}枚` : fromDiscard === k ? `捨て札の山から${k}枚` : `捨て札の山から${fromDiscard}枚・山札から${k - fromDiscard}枚`;
    log(state, p.index, 'build', `${p.name}：${k}枚捨てて（${discard.map(cardLabel).join('・')}）、${src}引いた`);
  }
  if (state.players.every((q) => q.built)) {
    state.phase = 'play';
    state.leader = Math.floor(rng() * state.players.length);
    state.turn = state.leader;
    log(state, null, 'info', `大富豪フェーズ開始。最初に出すのは${p.index === state.leader ? p.name : name(state, state.leader)}`);
  } else {
    state.turn = (p.index + 1) % state.players.length;
  }
  bump(state);
  return OK;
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
  return null;
}

function doPlay(
  state: GameState,
  p: PlayerState,
  cards: readonly CardId[],
  wild: boolean,
  kind: ComboKind | undefined,
  wildAs: number | null | undefined,
): EngineResult {
  const bad = requirePlayTurn(state, p);
  if (bad) {
    return bad;
  }
  const options = playOptions(state, p.index, cards, wild);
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
  removeField(state);
  state.field = {
    cards: fieldCardsFromCombo(cards, chosen),
    kind: chosen.kind,
    size: chosen.size,
    strength: chosen.strength,
    low: chosen.low,
    top: chosen.top,
    owner: p.index,
  };
  state.passCount = 0;
  state.continuing = false;
  log(state, p.index, 'play', `${p.name}：${describeCombo(chosen)}を出した（★${chosen.strength}${wild ? '・ワイルド使用' : ''}）`);
  afterAct(state, p);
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
  p.hand = p.hand.filter((id) => id !== card);
  f.cards.push({ id: card, as: null });
  f.kind = 'stairs';
  f.size += 1;
  f.top += 1;
  f.owner = p.index;
  state.passCount = 0;
  state.continuing = false;
  log(state, p.index, 'festa', `${p.name}：フェスタ！ ${cardLabel(card)}を足して${f.low}〜${f.top}の階段に`);
  afterAct(state, p);
  return OK;
}

function doSpecial(state: GameState, p: PlayerState, ability: Exclude<Ability, 'wild'>, cards: readonly CardId[] | undefined): EngineResult {
  const bad = requirePlayTurn(state, p);
  if (bad) {
    return bad;
  }
  if (!canUseAbility(state, p, ability)) {
    return fail('cannot_special', '特殊カードを使えません');
  }
  if (ability === 'kiri') {
    if (!canKiri(state, p)) {
      return fail('cannot_kiri', state.field === null ? '場にカードがありません' : `8切りは場が1枚出しで★${KIRI_STAR_LIMIT - 1}以下のときだけ使えます`);
    }
    useSpecial(p, 'kiri');
    log(state, p.index, 'special', `${p.name}：特殊カードで8切り！ 場を流した`);
    removeField(state);
    state.field = null;
    state.passCount = 0;
    state.continuing = false;
    if (handCount(state, p) === 0) {
      goOut(state, p);
      if (checkRoundEnd(state)) {
        return OK;
      }
      state.turn = nextActive(state, p.index);
    } else {
      state.turn = p.index;
    }
    bump(state);
    return OK;
  }
  if (ability === 'revolution') {
    useSpecial(p, 'revolution');
    state.revolution = !state.revolution;
    log(state, p.index, 'special', `${p.name}：特殊カードで革命！ ${state.revolution ? '★が低いほど強くなった' : '強さが元に戻った'}`);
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
  // doubleFesta
  const auto = doubleFestaCards(state, p);
  const f = state.field;
  if (auto === null || f === null || f.top === null) {
    return fail('cannot_double_festa', 'ダブルフェスタは場が1枚で、次とさらに次の数字のカードがあるときだけ使えます');
  }
  let pair: readonly CardId[] = auto;
  if (cards !== undefined) {
    const ok =
      cards.length === 2 &&
      p.hand.includes(cards[0] as CardId) &&
      p.hand.includes(cards[1] as CardId) &&
      cardNumber(cards[0] as CardId) === f.top + 1 &&
      cardNumber(cards[1] as CardId) === f.top + 2;
    if (!ok) {
      return fail('cannot_double_festa', 'ダブルフェスタで足すカードが正しくありません');
    }
    pair = cards;
  }
  useSpecial(p, 'doubleFesta');
  p.hand = p.hand.filter((id) => !pair.includes(id));
  for (const id of pair) {
    f.cards.push({ id, as: null });
  }
  f.kind = 'stairs';
  f.size += 2;
  f.top += 2;
  f.owner = p.index;
  state.passCount = 0;
  state.continuing = false;
  log(state, p.index, 'special', `${p.name}：特殊カードでダブルフェスタ！ ${pair.map(cardLabel).join('・')}を足して${f.low}〜${f.top}の階段に`);
  afterAct(state, p);
  return OK;
}

function doPass(state: GameState, p: PlayerState, draw: DrawSource): EngineResult {
  const bad = requirePlayTurn(state, p);
  if (bad) {
    return bad;
  }
  if (state.field === null) {
    return fail('cannot_pass', '場にカードがないときはパスできません（出す番です）');
  }
  const rule = state.options.passDraw;
  if (draw !== 'none') {
    if (rule === 'none') {
      return fail('cannot_draw', 'この設定ではパスしても引けません');
    }
    const src = draw === 'deck' ? state.deck : state.discard;
    if (src.length === 0) {
      return fail('cannot_draw', draw === 'deck' ? '山札がありません' : '捨て札の山がありません');
    }
  } else if (rule === 'swap' && (state.deck.length > 0 || state.discard.length > 0)) {
    return fail('must_draw', 'この設定ではパスしたら1枚引いて1枚捨てます');
  }
  state.continuing = false;
  state.passCount += 1;
  if (draw === 'none') {
    log(state, p.index, 'pass', `${p.name}：パス`);
  } else {
    const card = (draw === 'deck' ? state.deck : state.discard).pop() as CardId;
    p.hand.push(card);
    log(state, p.index, 'pass', draw === 'deck' ? `${p.name}：パスして山札から1枚引いた` : `${p.name}：パスして捨て札の山から${cardLabel(card)}を引いた`);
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
  state.pendingSwap = false;
  log(state, p.index, 'pass', `${p.name}：${cardLabel(card)}を捨て札の山に置いた`);
  advanceAfterPass(state, p);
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
  removeField(state);
  state.field = null;
  state.passCount = 0;
  log(state, null, 'flow', '全員パスで場が流れた');
}

/** 場のカードを除外する（捨て札の山には入れない）。 */
function removeField(state: GameState): void {
  if (state.field === null) {
    return;
  }
  for (const c of state.field.cards) {
    if (c.id !== null) {
      state.removed.push(c.id);
    }
  }
}

/** 出す・フェスタ・ダブルフェスタの後。 */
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
  removeField(state);
  state.field = null;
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
