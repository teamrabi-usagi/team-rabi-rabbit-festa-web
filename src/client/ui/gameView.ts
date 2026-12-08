/**
 * ゲーム画面のHTMLを組み立てる。状態は持たない（app.ts が PlayerView・操作可否・UI状態を渡す）。
 * ボタンやカードには data-act を付け、app.ts がイベント委譲で受ける。
 */

import type { Ability, CardId } from '../../shared/types.js';
import { ABILITY_LABELS } from '../../shared/types.js';
import { bigStarStrong, cardNumber, cardStar, comboStrength, contestName, eightCutCardId } from '../../shared/rules/cards.js';
import { describeCombo, KIND_LABELS, type Combo } from '../../shared/rules/combos.js';
import type { PlayerView, PublicPlayerView } from '../../shared/game/view.js';
import type { AbilityAvailability, OverFestaOptions, RabbitEightMatch } from '../../shared/game/engine.js';
import type { FieldState, LogEntry } from '../../shared/game/state.js';
import { cardBackSvg, cardFaceSvg, directionCardSvg, directionSide, specialCardSvg, summaryCardSvg, wildFaceSvg } from './cardArt.js';
import type { Speed } from './settings.js';

/** quit＝やめる（オフラインは開始画面へ・オンラインは部屋を出る）の確認、rebuild＝テーブルを作り直す（ホスト）の確認。 */
export type Dialog = null | 'special' | 'pass' | 'summary' | 'quit' | 'rebuild';

/** オンライン対戦のときだけ渡す、部屋と席の情報。 */
export interface OnlineInfo {
  readonly code: string;
  readonly isHost: boolean;
  /** 席ごとの印（'CPU'・'切断中'・'自動' など。なければ null）。 */
  readonly seatTags: readonly (string | null)[];
  /** 今の手番の人の残り秒数（制限なしなら null）。 */
  readonly secondsLeft: number | null;
}

/** renderGame の間だけ使う（オフラインなら null）。 */
let online: OnlineInfo | null = null;

function seatTag(index: number): string {
  const t = online?.seatTags[index] ?? null;
  return t === null ? '' : `<span class="tag seat-tag" data-testid="seat-tag-${index}">${esc(t)}</span>`;
}

function turnTimer(v: PlayerView, index: number): string {
  if (online === null || online.secondsLeft === null || v.turn !== index || (v.phase !== 'build' && v.phase !== 'play')) return '';
  const s = Math.max(0, online.secondsLeft);
  return `<span class="tag timer-tag ${s <= 10 ? 'hurry' : ''}" data-testid="turn-timer">⏱ ${s}秒</span>`;
}

export interface UiState {
  selected: CardId[];
  wildMode: boolean;
  /** 特殊カードを8切りとして使うモード（8を含む組を選んで出す）。 */
  kiriMode: boolean;
  dialog: Dialog;
  flash: string | null;
  speed: Speed;
  skipping: boolean;
  /** 演出を見終えたラビット8の宣言（RabbitEightDeclaration.seq）。 */
  rabbitShown: number;
  /** サマリーカードの大きな表示で裏を見ている。 */
  summaryBack: boolean;
}

export interface Controls {
  readonly myTurn: boolean;
  readonly buildValid: boolean;
  readonly playChoices: readonly Combo[];
  /** 選んだカード（8を含む）を、特殊カードの8切りとして出せる解釈（8切りモードでないとき。モード中は playChoices が8切り）。 */
  readonly kiriChoices: readonly Combo[];
  readonly canFesta: boolean;
  /** 選んだカードでフェスタしたときの場の型（フェスタできないなら null）。 */
  readonly festaSelKind: 'stairs' | 'same' | null;
  /** フェスタで足せる手札。 */
  readonly festaCards: readonly CardId[];
  readonly abilities: AbilityAvailability;
  /** オーバーフェスタで足せるカード（連番・同じ数字それぞれ先頭から n 枚を選ぶ）。使えなければ null。 */
  readonly overFesta: OverFestaOptions | null;
  readonly canPass: boolean;
  /** passDraw='optional' のダイアログで、山札から引ける／引かずにパスできるか。 */
  readonly passDraw: { readonly deck: boolean; readonly none: boolean };
  readonly anyPlay: boolean;
  /** あなたが今ラビット8を宣言できるなら、その成り立ち方（手番・フェーズに関係なく）。 */
  readonly rabbitEight: RabbitEightMatch | null;
}

const PLAYER_COLORS = ['#e67e22', '#3498db', '#9b59b6', '#16a085', '#c0392b'];

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

function hearts(lives: number, max: number): string {
  let s = '';
  for (let i = 0; i < Math.max(max, lives); i++) {
    s += `<span class="heart ${i < lives ? 'full' : 'empty'}">${i < lives ? '♥' : '♡'}</span>`;
  }
  return `<span class="hearts" title="ライフ${lives}">${s}</span>`;
}

function specialBadge(p: PublicPlayerView): string {
  if (p.specialHeld) {
    return `<span class="sp-badge held" title="特殊カードを手元に持っている">特殊カード：未使用</span>`;
  }
  return `<span class="sp-badge used" title="特殊カードを使った">特殊：${p.usedAbility ? ABILITY_LABELS[p.usedAbility] : '使用済'}</span>`;
}

function statusOf(v: PlayerView, p: PublicPlayerView): string {
  if (p.finishRank !== null) return `<span class="status out">${p.finishRank}番目に上がり</span>`;
  if (v.phase === 'build') return p.built ? `<span class="status">構築済み</span>` : `<span class="status">構築待ち</span>`;
  return '';
}

function opponent(v: PlayerView, p: PublicPlayerView): string {
  const backs = Array.from({ length: Math.min(p.handCount, 12) }, () => `<span class="mini-back">${cardBackSvg()}</span>`).join('');
  const turn = v.turn === p.index && (v.phase === 'build' || v.phase === 'play');
  return `
    <div class="opp ${turn ? 'turn' : ''} ${p.out ? 'is-out' : ''}" style="--pc:${PLAYER_COLORS[p.index % 5]}" data-testid="opp-${p.index}">
      <div class="opp-head">
        <span class="pname">${esc(p.name)}</span>
        ${v.parent === p.index ? '<span class="tag parent">親</span>' : ''}
        ${turn ? '<span class="tag turn-tag">手番</span>' : ''}
        ${seatTag(p.index)}${turnTimer(v, p.index)}
      </div>
      <div class="opp-row">${hearts(p.lives, v.options.startingLives)} <span class="count">手札 <b>${p.handCount}</b>枚</span></div>
      <div class="mini-hand">${backs}</div>
      <div class="opp-row">${specialBadge(p)} ${statusOf(v, p)}</div>
    </div>`;
}

function fieldView(v: PlayerView): string {
  const f = v.field;
  if (f === null) {
    const leader = v.players[v.turn];
    const text = v.phase === 'play' ? `場は空です。${leader ? esc(leader.name) : ''}が出す番` : v.phase === 'build' ? '手札構築フェーズ' : '';
    return `<div class="field empty"><div class="field-label">${text}</div></div>`;
  }
  const cards = f.cards.map((c) => `<div class="card on-field">${c.id === null ? wildFaceSvg(c.as) : cardFaceSvg(c.id)}</div>`).join('');
  const owner = v.players[f.owner];
  const desc =
    f.low === null
      ? 'ワイルド1枚出し'
      : f.kind === 'single'
        ? `${f.low}の1枚出し`
        : f.kind === 'same'
          ? `${f.low}の${f.size === 2 ? 'ペア' : `${f.size}枚`}`
          : `${f.low}〜${f.top}の階段（${f.size}枚）`;
  return `
    <div class="field">
      <div class="field-cards ${f.cards.length > 3 ? 'many' : ''} ${f.cards.length > 7 ? 'huge' : ''}" data-testid="field-cards">${cards}</div>
      <div class="field-label"><b>${desc}</b>　強さ ★${f.strength}　<span class="muted">出した人：${owner ? esc(owner.name) : ''}・パス${v.passCount}</span></div>
    </div>`;
}

/** 今の強さの向きで強い★の言い方（「★が小さい」「★が大きい」）。 */
function strongerWord(revolution: boolean): string {
  return bigStarStrong(revolution) ? '★が大きい' : '★が小さい';
}

/** 強さの向きカードの裏返しの長さ（ミリ秒）。 */
export const DIRECTION_FLIP_MS = 600;
/** 最後に描いた強さの向き（null＝まだ描いていない）と、裏返しが始まった時刻。 */
let shownRevolution: boolean | null = null;
let flipStartedAt = 0;

/** 強さの向きカードの裏返しを飛ばす（カードをクリックしたとき）。 */
export function skipDirectionFlip(): void {
  flipStartedAt = 0;
}

/**
 * 場のそばの「強さの向きカード」。革命で裏返り、もう一度の革命・次のラウンドで表に戻る。
 * 向きが変わったら短い裏返しの動きを付ける。描き直しても動きが途中から続くよう、経過時間だけ animation-delay を負にする。
 */
function directionView(v: PlayerView): string {
  const now = Date.now();
  if (shownRevolution !== null && shownRevolution !== v.revolution) flipStartedAt = now;
  shownRevolution = v.revolution;
  const elapsed = now - flipStartedAt;
  const flipping = elapsed < DIRECTION_FLIP_MS;
  const side = directionSide(v.revolution);
  return `
    <div class="direction">
      <button class="card direction-card ${flipping ? 'flipping' : ''}" data-act="direction-skip" data-testid="direction-card" data-side="${side}" ${flipping ? `style="animation-delay:-${elapsed}ms"` : ''} title="強さの向きカード：${v.revolution ? '裏（革命中）' : '表（ふだん）'}。${contestName(v.revolution)}（${strongerWord(v.revolution)}ほど強い）">${directionCardSvg(side)}</button>
      <div class="pile-label">${v.revolution ? '<b class="rev-text">裏：革命中</b>' : '表：ふだん'}</div>
      <div class="pile-label" data-testid="direction-contest">${contestName(v.revolution)}</div>
    </div>`;
}

function pileView(v: PlayerView): string {
  const top = v.discardTop;
  return `
    <div class="piles">
      <div class="pile">
        <div class="card pile-card">${cardBackSvg()}</div>
        <div class="pile-label">山札 <b data-testid="deck-count">${v.deckCount}</b>枚</div>${v.deckCount === 0 ? '<div class="pile-label muted" data-testid="deck-empty-note">パスしても引けない</div>' : ''}
      </div>
      <div class="pile">
        <div class="card pile-card">${top !== null ? cardFaceSvg(top) : '<div class="empty-slot">なし</div>'}</div>
        <div class="pile-label" title="捨て札の山は一番上だけが見えます。場が流れたら場のカードもここに重なります">捨て札 <b data-testid="discard-count">${v.discardCount}</b>枚</div>
      </div>
    </div>`;
}

function logView(log: readonly LogEntry[], v: PlayerView): string {
  const items = log
    .slice(-250)
    .map((e) => {
      const color = e.player !== null ? PLAYER_COLORS[e.player % 5] : '#8d6e63';
      return `<li class="log-${e.kind}" style="--pc:${color}">${esc(e.text)}</li>`;
    })
    .join('');
  return `<aside class="log"><h3>ログ <span class="muted">第${v.roundNo}ラウンド</span></h3><ol id="log-list">${items}</ol></aside>`;
}

function handView(v: PlayerView, ui: UiState, c: Controls): string {
  const sorted = [...v.myHand].sort((a, b) => a - b);
  const sel = new Set(ui.selected);
  const cards = sorted
    .map((id) => {
      const order = ui.selected.indexOf(id);
      const festaHint = c.myTurn && c.festaCards.includes(id) && v.phase === 'play';
      return `<button class="card in-hand ${sel.has(id) ? 'selected' : ''} ${festaHint ? 'festa-hint' : ''}" data-act="card" data-id="${id}" title="${cardNumber(id)}（★${cardStar(id)}）">
        ${cardFaceSvg(id)}${v.phase === 'build' && order >= 0 ? `<span class="sel-order">${order + 1}</span>` : ''}
      </button>`;
    })
    .join('');
  return `<div class="hand" data-testid="hand">${cards || '<div class="muted">手札なし</div>'}</div>`;
}

/** 手元のサマリーカード（クリックで大きく表示）。 */
function mySummary(): string {
  return `<div class="my-summary">
    <button class="card small" data-act="summary-open" data-testid="summary-btn" title="サマリーカード（クリックで大きく表示）">${summaryCardSvg('front')}</button>
    <div class="muted">サマリー</div>
  </div>`;
}

/** サマリーカードを大きく表示する。カードか「裏返す」で表と裏を切りかえる。 */
function summaryDialog(v: PlayerView, ui: UiState): string {
  const side = ui.summaryBack ? 'back' : 'front';
  return modal(
    `<h2>サマリーカード <span class="muted">${ui.summaryBack ? `裏：手番でできること・ラビット8${eightCutCardId(v.options.eightCutCard) === null ? '' : '・8切りつきの8'}${v.options.takeField ? '・捨て札拾い' : ''}` : '表：特殊カードの4つの能力'}</span></h2>
     <button class="card summary-big" data-act="summary-flip" data-testid="summary-big" data-side="${side}" title="クリックで裏返す">${summaryCardSvg(side, { takeField: v.options.takeField })}</button>
     <div class="action-row"><button class="primary" data-act="summary-flip" data-testid="summary-flip">裏返す（${ui.summaryBack ? '表' : '裏'}を見る）</button><button data-act="close" data-testid="summary-close">閉じる</button></div>`,
    'summary-dialog',
  );
}

function mySpecial(v: PlayerView, me: PublicPlayerView, c: Controls, ui: UiState): string {
  if (!me.specialHeld) {
    return `<div class="my-special used"><div class="card small dim">${specialCardSvg('使用済み')}</div><div class="muted">特殊：${me.usedAbility ? ABILITY_LABELS[me.usedAbility] : '使用済'}</div></div>`;
  }
  const usable = c.myTurn && v.phase === 'play' && (c.abilities.kiri || c.abilities.revolution || c.abilities.wild || c.abilities.overFesta);
  return `<div class="my-special ${ui.wildMode || ui.kiriMode ? 'wild-on' : ''}">
    <button class="card small ${usable ? 'usable' : ''}" data-act="special-open" ${usable ? '' : 'disabled'} title="特殊カード（手元）">${specialCardSvg(ui.wildMode ? 'ワイルドで使う' : ui.kiriMode ? '8切りで使う' : '手元の特殊カード')}</button>
    <div class="muted">${v.options.specialInHand ? '手札に数える' : '手元（出し切り不要）'}</div>
  </div>`;
}

function buildControls(v: PlayerView, ui: UiState, c: Controls): string {
  if (!c.myTurn) {
    const p = v.players[v.turn];
    return `<div class="hint">${p ? esc(p.name) : ''}が手札構築中…</div>`;
  }
  const k = ui.selected.length;
  const over = k > v.deckCount ? `<span class="warn">山札が${v.deckCount}枚なので、捨てられるのは${v.deckCount}枚までです</span>` : '';
  return `
    <div class="hint">手札構築：捨てるカードを選んでください（0枚も可）。捨てた枚数だけ山札から引きます（捨て札の山からは引けません）。選んだ順に捨て札の山へ置き、最後に選んだカードが一番上になります。</div>
    <div class="build-row">
      <span>捨てる：<b>${k}</b>枚 → 山札から <b>${k}</b>枚引く</span>${over}
      <button class="primary" data-act="build-confirm" ${c.buildValid ? '' : 'disabled'}>確定（${k === 0 ? '交換しない' : `${k}枚捨てて${k}枚引く`}）</button>
      ${k > 0 ? '<button data-act="clear-sel">選択を解除</button>' : ''}
    </div>`;
}

/** フェスタで t を足したときの説明（例：「4を足して4〜5の階段」「10を足して10が3枚」）。 */
function festaTargetText(f: Readonly<FieldState>, t: number): string {
  if (f.kind !== 'stairs' && t === f.low) return `${t}を足して${t}が${f.size + 1}枚`;
  return f.low !== null && t < f.low ? `${t}を足して${t}〜${f.top}の階段` : `${t}を足して${f.low}〜${t}の階段`;
}

function festaButtonText(v: PlayerView, ui: UiState, c: Controls): string {
  const f = v.field;
  if (f === null) return '';
  const sel = ui.selected[0];
  if (c.festaSelKind !== null && sel !== undefined) {
    return `（${c.festaSelKind === 'stairs' ? '連番' : '同じ数字'}：${festaTargetText(f, cardNumber(sel))}）`;
  }
  const nums = [...new Set(c.festaCards.map(cardNumber))];
  return nums.length > 0 ? `（${nums.join('か')}を足せる）` : '';
}

function playControls(v: PlayerView, ui: UiState, c: Controls): string {
  if (!c.myTurn) {
    const p = v.players[v.turn];
    return `<div class="hint">${p ? esc(p.name) : ''}の番です…</div>`;
  }
  if (v.pendingTake !== null) {
    const cards = v.pendingTake.map((id) => `<span class="card tiny">${cardFaceSvg(id)}</span>`).join('');
    return `<div class="hint">場を上回りました。直前に場にあったカードを手札に加えますか？（全部加えるか、加えないか）</div>
      <div class="action-row take-row">
        <span class="take-cards" data-testid="take-cards">${cards}</span>
        <button class="primary" data-act="take" data-take="1" data-testid="take-yes">場にあったカードを手札に加える</button>
        <button data-act="take" data-take="0" data-testid="take-no">加えない</button>
      </div>`;
  }
  if (v.pendingSwap) {
    return `<div class="hint">捨てるカードを1枚選んでください。</div>
      <div class="action-row"><button class="primary" data-act="swap" ${ui.selected.length === 1 ? '' : 'disabled'}>このカードを捨てる</button></div>`;
  }
  // 8切りつきの8を含めて出すと、場を流して続けて出せる
  const cutId = eightCutCardId(v.options.eightCutCard);
  const cutNote = ui.kiriMode ? '（特殊カードで8切り）' : cutId !== null && ui.selected.includes(cutId) ? '（8切り）' : '';
  const playButtons =
    c.playChoices.length <= 1
      ? `<button class="primary" data-act="play" data-idx="0" ${c.playChoices.length === 1 ? '' : 'disabled'} data-testid="play-btn">${c.playChoices.length === 1 ? `出す：${describeCombo(c.playChoices[0] as Combo)}${cutNote}` : '出す'}</button>`
      : c.playChoices.map((combo, i) => `<button class="primary" data-act="play" data-idx="${i}">出す：${describeCombo(combo)}${cutNote}</button>`).join('');
  // 8を含む組を選んでいれば、特殊カードで8切りにして出すボタンも並べる
  const kiriButtons = c.kiriChoices
    .map((combo, i) => `<button class="primary kiri-btn" data-act="play" data-kiri="1" data-idx="${i}" data-testid="kiri-play-btn-${i}">特殊カードで8切りにして出す：${describeCombo(combo)}</button>`)
    .join('');
  const f = v.field;
  let need: string;
  if (f === null) {
    need = v.continuing ? '革命を使いました。続けて出してください。' : 'あなたが出す番です（場は空）。1枚出し・階段（2〜3枚）・同じ数字（2〜3枚）から選んで出してください。';
  } else {
    need = `場：${KIND_LABELS[f.kind]}${f.size}枚・★${f.strength}。${bigStarStrong(v.revolution) ? '★がより大きい' : '★がより小さい'}同じ型・同じ枚数（${f.size}枚）の組なら出せます。`;
    if (!c.anyPlay) need += ' 出せる組がありません。';
    const festaNums = [...new Set(c.festaCards.map(cardNumber))];
    if (festaNums.length > 0) need += ` フェスタ：${festaNums.map((t) => festaTargetText(f, t)).join('か、')}にできます（光っているカードを選ぶ）。`;
    if (v.continuing) need = '革命を使いました。続けて出すか、パスしてください。 ' + need;
  }
  return `
    <div class="hint">${ui.wildMode ? '<b class="wild-note">ワイルドを使うモード：</b>一緒に出すカードを選んで「出す」（ワイルドは一番強い数字の代わりにはなれません）。 ' : ''}${ui.kiriMode ? '<b class="wild-note">8切りを使うモード：</b>8を含む組を選んで「出す」。出した後に場を流して、あなたが続けて出します。 ' : ''}${need}</div>
    <div class="action-row">
      ${playButtons}
      ${kiriButtons}
      <button data-act="festa" ${c.canFesta ? '' : 'disabled'} data-testid="festa-btn">フェスタ${festaButtonText(v, ui, c)}</button>
      <button class="special-btn" data-act="special-open" ${c.abilities.kiri || c.abilities.revolution || c.abilities.wild || c.abilities.overFesta ? '' : 'disabled'} data-testid="special-btn">特殊カード</button>
      ${ui.wildMode ? '<button data-act="wild-cancel">ワイルドをやめる</button>' : ''}
      ${ui.kiriMode ? '<button data-act="kiri-cancel" data-testid="kiri-cancel">8切りをやめる</button>' : ''}
      ${passButton(v, c)}
      ${ui.selected.length > 0 ? '<button data-act="clear-sel">選択を解除</button>' : ''}
    </div>`;
}

function abilityHelp(a: Ability, v: PlayerView): string {
  switch (a) {
    case 'kiri':
      return '手札の8を1枚、1回だけ8切りにする。8を含む組（1枚出し・ペア・階段の一部でも）をふつうに出せるときに一緒に使うと、出した後に場を流してあなたが続けて出す。何もない場への切り出しでも使える。8がないと選べない。';
    case 'revolution':
      return `このラウンドの間、強さの向きが逆になる（${contestName(v.revolution)} → ${contestName(!v.revolution)}：${strongerWord(!v.revolution)}ほど強い）。使った後も続けて出せる。`;
    case 'wild':
      return bigStarStrong(false)
        ? '組（階段・同じ数字）の一部として、ほかのカードの代わりになる。一番強い数字（一番上の数字）の代わりにはなれない（階段の一番上には置けない・1枚だけでは出せない）。'
        : '組（階段・同じ数字）の一部として、ほかのカードの代わりになる。一番強い数字（一番小さい数字）の代わりにはなれない（階段の一番小さい数字には置けない・1枚だけでは出せない）。';
    case 'overFesta':
      return overFestaHelp();
  }
}

/** オーバーフェスタの説明。足す向きはどちらでもよい（場が強くならなくてもよい）。 */
function overFestaHelp(): string {
  const strength = bigStarStrong(false) ? '強さは足したカードを含めた組の強さ（★の最大）' : '強さは足したカードを含めた組の強さ（★の最小）';
  return `場の枚数の上限（3枚）を超えて何枚でも足す。1枚出し・階段の場には一番上の次の数字から上へ、または一番下の前の数字から下へ連番（一度に片側へ）、1枚出し・同じ数字の場には同じ数字（★に関係なく）。場が強くならなくても足してよい。${strength}。これで上がってもよい。`;
}

const ABILITY_ICON: Readonly<Record<Ability, string>> = { kiri: '✂8', revolution: '⟲', wild: '？', overFesta: '+∞' };

/** オーバーフェスタ：足し方（上側の連番・下側の連番・同じ数字）と枚数ごとのボタン。 */
function overFestaChoices(v: PlayerView, of: OverFestaOptions): string {
  const f = v.field;
  if (f === null || f.low === null || f.top === null) return '';
  const low = f.low;
  const top = f.top;
  const runButtons = (list: readonly CardId[], up: boolean): string =>
    list
      .map((_, i) => {
        const n = i + 1;
        const nums = up ? `${top + 1}${n > 1 ? `〜${top + n}` : ''}` : `${low - 1}${n > 1 ? `〜${low - n}` : ''}`;
        const range = up ? `${low}〜${top + n}` : `${low - n}〜${top}`;
        const star = comboStrength([f.strength, ...list.slice(0, n).map(cardStar)]);
        const from = up ? 'up' : 'down';
        return `<button class="primary mini" data-act="ability" data-ability="overFesta" data-from="${from}" data-n="${n}" data-result="${f.size + n}" data-testid="over-festa-${from}-${n}">連番${n}枚（${nums}）→ ${range}の階段${f.size + n}枚・★${star}</button>`;
      })
      .join('');
  const same = of.same
    .map((_, i) => {
      const n = i + 1;
      const star = comboStrength([f.strength, ...of.same.slice(0, n).map(cardStar)]);
      return `<button class="primary mini" data-act="ability" data-ability="overFesta" data-from="same" data-n="${n}" data-result="${f.size + n}" data-testid="over-festa-same-${n}">同じ数字${n}枚（${low}）→ ${low}が${f.size + n}枚・★${star}</button>`;
    })
    .join('');
  return runButtons(of.runUp, true) + runButtons(of.runDown, false) + same;
}

function specialDialog(v: PlayerView, c: Controls): string {
  const allowed = v.options.allowedAbilities;
  const items = (['kiri', 'revolution', 'wild', 'overFesta'] as const)
    .map((a) => {
      const ok = c.abilities[a];
      const reason = !allowed.includes(a) ? '（この設定では使えません）' : ok ? '' : '（いまは使えません）';
      const body = `<span class="ab-icon">${ABILITY_ICON[a]}</span>
        <span class="ab-text"><b>${ABILITY_LABELS[a]}</b> ${reason}<br><small>${abilityHelp(a, v)}</small></span>`;
      if (a === 'overFesta' && ok && c.overFesta !== null) {
        // 枚数を選ぶボタンを中に並べる（ボタンの入れ子はできないので div にする）
        return `<div class="ability ability-${a} has-choices" data-testid="ability-${a}">${body}<span class="ab-choices">${overFestaChoices(v, c.overFesta)}</span></div>`;
      }
      return `<button class="ability ability-${a}" data-act="ability" data-ability="${a}" ${ok ? '' : 'disabled'} data-testid="ability-${a}">${body}</button>`;
    })
    .join('');
  return modal(
    `<h2>特殊カード：能力を1つ選ぶ</h2>
     <div class="special-layout"><div class="card big">${specialCardSvg('能力を1つ選ぶ')}</div><div class="abilities">${items}</div></div>
     <div class="action-row"><button data-act="close">やめる</button></div>`,
    'special-dialog',
  );
}

/** passDraw='optional' のときだけ出す：山札から1枚引くか、引かないか。 */
function passDialog(v: PlayerView, c: Controls): string {
  const note = v.deckCount === 0 ? '（山札がなくなったので引けません。捨て札の山からは引けません）' : '（引くのは山札からだけ。引かなくてもよい）';
  return modal(
    `<h2>パス：山札から1枚引きますか？</h2><p class="muted">${note}</p>
     <div class="pass-options">
       <button data-act="pass" data-draw="none" ${c.passDraw.none ? '' : 'disabled'} data-testid="pass-none">引かない</button>
       <button data-act="pass" data-draw="deck" ${c.passDraw.deck ? '' : 'disabled'} data-testid="pass-deck"><span class="card tiny">${cardBackSvg()}</span>山札から引く</button>
     </div>
     <div class="action-row"><button data-act="close">やめる</button></div>`,
    'pass-dialog',
  );
}

/** パスのボタン。引けるのは山札からだけなので、optional 以外は押したらそのままパスする（必ず引く設定では山札から自動で1枚引く）。 */
function passButton(v: PlayerView, c: Controls): string {
  const rule = v.options.passDraw;
  const dis = c.canPass ? '' : 'disabled';
  if (rule === 'optional') {
    return `<button class="pass-btn" data-act="pass-open" ${dis} data-testid="pass-btn">パス</button>`;
  }
  const label =
    rule === 'none'
      ? 'パス'
      : v.deckCount === 0
        ? 'パス（山札がないので引かない）'
        : rule === 'swap'
          ? 'パス（山札から1枚引いて1枚捨てる）'
          : 'パス（山札から1枚引く）';
  return `<button class="pass-btn" data-act="pass" ${dis} data-testid="pass-btn">${label}</button>`;
}

/** ラビット8のボタン（宣言できるときだけ。手番・フェーズに関係なく押せる）。 */
function rabbitEightButton(v: PlayerView, c: Controls): string {
  const m = c.rabbitEight;
  if (m === null) return '';
  const need = v.options.rabbitEightCount;
  const shape = m.kind === 'same' ? `${m.low}が${m.wild ? `${need - 1}枚＋ワイルド` : `${need}枚以上`}` : `${m.low}〜${m.top}の連番${m.wild ? '（ワイルドで埋める）' : ''}`;
  return `<button class="rabbit8-btn" data-act="rabbit8" data-testid="rabbit8-btn" title="いつでも宣言して上がれます">🐰 ラビット8！<small>${shape}</small></button>`;
}

/** まだ演出を見ていないラビット8の宣言があるか。 */
export function pendingRabbitEight(v: PlayerView, ui: UiState): boolean {
  return v.lastRabbitEight !== null && v.lastRabbitEight.seq !== ui.rabbitShown;
}

function rabbitEightDialog(v: PlayerView): string {
  const d = v.lastRabbitEight;
  if (d === null) return '';
  const who = v.players[d.player];
  const inShape = (id: CardId): boolean => (d.kind === 'same' ? cardNumber(id) === d.low : cardNumber(id) >= d.low && cardNumber(id) <= d.top);
  const n = d.kind === 'same' ? d.cards.filter(inShape).length + (d.wild ? 1 : 0) : d.top - d.low + 1;
  const shape = d.kind === 'same' ? `${d.low}が${n}枚` : `${d.low}〜${d.top}の${n}枚の連番`;
  const cards = d.cards.map((id) => `<div class="card r8-card ${inShape(id) ? 'hit' : ''}">${cardFaceSvg(id)}</div>`).join('');
  const wild = d.wild ? `<div class="card r8-card hit">${wildFaceSvg(d.wildAs)}</div>` : '';
  return `<div class="overlay r8-overlay"><div class="modal r8-dialog" data-testid="rabbit8-dialog">
      <div class="r8-burst">🐰</div>
      <h2 class="r8-title">ラビット8！</h2>
      <p class="big-msg"><b style="color:${PLAYER_COLORS[d.player % 5]}">${who ? esc(who.name) : ''}</b> が手札を公開して上がり！（${shape}${d.wild ? `・ワイルドを${d.wildAs}の代わりに` : ''}）</p>
      <div class="r8-cards">${cards}${wild}</div>
      <div class="action-row"><button class="primary" data-act="rabbit8-close" data-testid="rabbit8-close">OK</button></div>
    </div></div>`;
}

function modal(inner: string, cls: string): string {
  return `<div class="overlay"><div class="modal ${cls}">${inner}</div></div>`;
}

function livesTable(v: PlayerView): string {
  const rows = v.players
    .map((p) => {
      const isLoser = v.lastRound?.loser === p.index;
      const rank = v.lastRound?.finishOrder.indexOf(p.index) ?? -1;
      return `<tr class="${isLoser ? 'loser' : ''}"><td style="color:${PLAYER_COLORS[p.index % 5]}"><b>${esc(p.name)}</b></td><td>${rank >= 0 ? `${rank + 1}番目に上がり` : '最後まで残った'}</td><td>${hearts(p.lives, v.options.startingLives)}</td></tr>`;
    })
    .join('');
  return `<table class="result-table"><thead><tr><th>プレイヤー</th><th>このラウンド</th><th>ライフ</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function roundResultDialog(v: PlayerView): string {
  const r = v.lastRound;
  if (r === null) return '';
  const loser = v.players[r.loser];
  return modal(
    `<h2>第${r.roundNo}ラウンド 結果</h2>
     <p class="big-msg"><b>${loser ? esc(loser.name) : ''}</b> が最後まで残り、ライフを1つ失いました。</p>
     ${livesTable(v)}
     <p class="muted">次のラウンドは ${loser ? esc(loser.name) : ''} が親です。</p>
     <div class="action-row"><button class="primary" data-act="next-round" data-testid="next-round">次のラウンドへ</button></div>
     ${online !== null ? '<p class="muted">だれか1人が押すと、全員の次のラウンドが始まります。</p>' : ''}
     <div class="action-row sub-actions">${quitButtons()}</div>`,
    'round-dialog',
  );
}

/** ゲームの途中でやめる・作り直すボタン（上のバーとラウンド結果に出す）。 */
function quitButtons(): string {
  if (online === null) return '<button class="mini" data-act="quit-open" data-testid="quit-open">やめて開始画面へ</button>';
  return `${online.isHost ? '<button class="mini" data-act="rebuild-open" data-testid="rebuild-open">テーブルを作り直す</button>' : ''}<button class="mini" data-act="quit-open" data-testid="quit-open">部屋を出る</button>`;
}

function quitDialog(): string {
  const body =
    online === null
      ? `<h2>ゲームをやめますか？</h2><p>このゲームは終わりです。開始画面で設定を選び直して、もう一度始められます。</p>
         <div class="action-row"><button class="primary" data-act="to-start" data-testid="quit-confirm">やめて開始画面へ</button><button data-act="close">続ける</button></div>`
      : `<h2>部屋を出ますか？</h2><p>あなたの席はこのゲームの終わりまでCPUが受け持ちます。${online.isHost ? 'ホストは次の人に代わります。' : ''}出たあとは、新しく部屋を作ったり、ほかの部屋に入ったりできます。</p>
         <div class="action-row"><button class="primary" data-act="to-start" data-testid="quit-confirm">部屋を出る</button><button data-act="close">続ける</button></div>`;
  return modal(body, 'confirm-dialog');
}

function rebuildDialog(): string {
  return modal(
    `<h2>テーブルを作り直しますか？</h2><p>いまのゲームを終えて、全員を待合室に戻します。ルールや人数を選び直して、同じメンバーで始め直せます。</p>
     <p class="muted">ほかの人の画面にも「テーブルを作り直しました」と出ます。</p>
     <div class="action-row"><button class="primary" data-act="to-lobby" data-testid="rebuild-confirm">作り直す</button><button data-act="close">続ける</button></div>`,
    'confirm-dialog',
  );
}

function gameOverDialog(v: PlayerView): string {
  const loser = v.loser !== null ? v.players[v.loser] : undefined;
  const me = v.players[v.viewer];
  const iWon = v.loser !== v.viewer;
  const winners = v.players.filter((p) => p.index !== v.loser).map((p) => esc(p.name)).join('・');
  return modal(
    `<div class="game-over ${iWon ? 'win' : 'lose'}">
      <h2>ゲーム終了</h2>
      <div class="go-rabbit">${iWon ? '🎉' : '💧'}</div>
      <p class="big-msg">${loser ? esc(loser.name) : ''} のライフが0になりました。<br><b>${iWon ? `${me ? esc(me.name) : ''}の勝ち！` : `${me ? esc(me.name) : ''}の負け…`}</b></p>
      <p>勝ち：${winners}</p>
      ${livesTable(v)}
      <p class="muted">全${v.roundNo}ラウンド</p>
      ${
        online === null
          ? '<div class="action-row"><button class="primary" data-act="new-game" data-testid="new-game">同じ設定でもう一度</button><button data-act="to-start" data-testid="to-start">開始画面へ</button></div>'
          : online.isHost
            ? `<div class="action-row"><button class="primary" data-act="to-lobby" data-testid="play-again">同じメンバーでもう一度（設定を選び直す）</button><button data-act="new-game" data-testid="new-game">同じ設定ですぐ始める</button><button data-act="to-start" data-testid="leave-room">部屋を出る</button></div>`
            : `<p class="muted" data-testid="wait-host">ホストが「同じメンバーでもう一度」を押すと、この部屋のまま次のゲームの準備に移ります。</p><div class="action-row"><button data-act="to-start" data-testid="leave-room">部屋を出る</button></div>`
      }
    </div>`,
    'gameover-dialog',
  );
}

export function renderGame(root: HTMLElement, v: PlayerView, ui: UiState, c: Controls, onlineInfo: OnlineInfo | null = null): void {
  online = onlineInfo;
  const me = v.players[v.viewer] as PublicPlayerView;
  const opps = v.players.filter((p) => p.index !== v.viewer);
  const phaseLabel = v.phase === 'build' ? '手札構築フェーズ' : v.phase === 'play' ? '大富豪フェーズ' : v.phase === 'roundEnd' ? 'ラウンド終了' : 'ゲーム終了';
  const controls = v.phase === 'build' ? buildControls(v, ui, c) : v.phase === 'play' ? playControls(v, ui, c) : '';
  let dialog = '';
  if (ui.dialog === 'quit' && v.phase !== 'gameOver') dialog = quitDialog();
  else if (ui.dialog === 'rebuild' && online?.isHost === true && v.phase !== 'gameOver') dialog = rebuildDialog();
  else if (pendingRabbitEight(v, ui)) dialog = rabbitEightDialog(v);
  else if (v.phase === 'roundEnd') dialog = roundResultDialog(v);
  else if (v.phase === 'gameOver') dialog = gameOverDialog(v);
  else if (ui.dialog === 'special') dialog = specialDialog(v, c);
  else if (ui.dialog === 'pass') dialog = passDialog(v, c);
  else if (ui.dialog === 'summary') dialog = summaryDialog(v, ui);

  root.innerHTML = `
  <div class="table ${v.revolution ? 'revolution' : ''}">
    <header class="topbar">
      <div class="title">ラビットフェスタ <span class="muted">第${v.roundNo}ラウンド・${phaseLabel}</span>${v.options.takeField ? ' <span class="tag rule-tag" data-testid="rule-tag-take-field" title="場を上回ったら、直前の組を手札に加えてもよい">捨て札拾いあり</span>' : ''}</div>
      <div class="contest-banner ${v.revolution ? 'rev-banner' : ''}" data-testid="${v.revolution ? 'rev-banner' : 'contest-banner'}">${contestName(v.revolution)} <small>${strongerWord(v.revolution)}ほど強い</small></div>
      ${
        online !== null
          ? `<div class="room-badge" data-testid="room-badge">オンライン対戦・合言葉 <b>${esc(online.code)}</b></div><div class="top-actions">${quitButtons()}</div>`
          : `<div class="speed">CPUの速さ：
        ${(['slow', 'normal', 'fast'] as const).map((s) => `<button class="mini ${ui.speed === s ? 'on' : ''}" data-act="speed" data-speed="${s}">${s === 'slow' ? 'ゆっくり' : s === 'normal' ? 'ふつう' : 'はやい'}</button>`).join('')}
        <button class="mini" data-act="skip" ${c.myTurn ? 'disabled' : ''} title="自分の番までCPUを一気に進める">⏩ スキップ</button>
      </div><div class="top-actions">${quitButtons()}</div>`
      }
    </header>
    <section class="opponents">${opps.map((p) => opponent(v, p)).join('')}</section>
    <section class="center">
      ${pileView(v)}
      ${fieldView(v)}
      ${directionView(v)}
    </section>
    ${logView(v.log, v)}
    <section class="me ${c.myTurn ? 'turn' : ''}" style="--pc:${PLAYER_COLORS[me.index % 5]}">
      <div class="me-info">
        <div class="pname">${esc(me.name)} ${v.parent === me.index ? '<span class="tag parent">親</span>' : ''} ${c.myTurn ? '<span class="tag turn-tag">あなたの番</span>' : ''} ${seatTag(me.index)}${turnTimer(v, me.index)}</div>
        <div>${hearts(me.lives, v.options.startingLives)} 手札 <b>${me.handCount}</b>枚 ${statusOf(v, me)}</div>
        <div class="my-cards">${mySpecial(v, me, c, ui)}${mySummary()}</div>
        ${rabbitEightButton(v, c)}
      </div>
      <div class="me-main">
        <div class="controls">${controls}${ui.flash ? `<div class="flash">${esc(ui.flash)}</div>` : ''}</div>
        ${handView(v, ui, c)}
      </div>
    </section>
    ${dialog}
  </div>`;
  const list = root.querySelector('#log-list');
  if (list) list.scrollTop = list.scrollHeight;
}
