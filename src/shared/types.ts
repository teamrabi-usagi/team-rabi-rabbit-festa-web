/**
 * 共有の型とルール設定値。DOM / Node への依存禁止（ルールエンジンは純粋ロジック）。
 * 典拠: docs/rules-v3.md。
 */

/** 0以上1未満を返す乱数源。テストではシード固定のものに差し替える。 */
export type Rng = () => number;

/** 通常カードのID（0〜78）。ID昇順＝数字昇順＝★昇順。 */
export type CardId = number;

export type Ability = 'kiri' | 'revolution' | 'wild' | 'overFesta';

export const ALL_ABILITIES: readonly Ability[] = ['kiri', 'revolution', 'wild', 'overFesta'];

export const ABILITY_LABELS: Readonly<Record<Ability, string>> = {
  kiri: '8切り',
  revolution: '革命',
  wild: 'ワイルド',
  overFesta: 'オーバーフェスタ',
};

/** 'forced'＝必ず1枚引く（山札か捨て札の山の一番上を選ぶ）／'optional'＝引かなくてもよい／'none'＝引かない／'swap'＝引いて1枚捨てる。 */
export type PassDrawRule = 'forced' | 'optional' | 'none' | 'swap';
/** 8切りつきの8：8の中でふだん一番弱いカード（'weakest'）か一番強いカード（'strongest'）に8切りの能力を付ける。'off'（既定）は付けない。 */
export type EightCutRule = 'weakest' | 'strongest' | 'off';

/**
 * カード構成。'small-strong'＝数字0〜12、枚数は数字と同じ、ふだん★が小さいほど強い（0が最強。既定）／
 * 'count-equals-number'＝同じカードで、ふだん★が大きいほど強い／'rare-strong'＝数字1〜13、強いカードほど少ない（旧既定）。
 */
export type DeckLayout = 'small-strong' | 'rare-strong' | 'count-equals-number';

/** 革命中のフェスタ（通常・オーバー）の向き。'reverse'＝ふだんと逆（革命中に強くなる向きに足す）／'normal'＝ふだんと同じ向き。 */
export type FestaRevolutionRule = 'reverse' | 'normal';

/**
 * 【オプション】のルール設定値（1か所にまとめる）。既定値は docs/rules-v3.md の太字。
 */
export interface RuleOptions {
  /** false＝特殊カードは手札に数えず手元に置く（出し切る必要はない）。 */
  readonly specialInHand: boolean;
  /** フェスタで足せる場の最大枚数（3＝3枚の場には足せない）。オーバーフェスタには関係しない。 */
  readonly festaMaxField: 3 | 4;
  /** 革命中にフェスタで足す向き。 */
  readonly festaRevolution: FestaRevolutionRule;
  /** ラビット8に必要な枚数（同じ数字・連番）。 */
  readonly rabbitEightCount: number;
  /** ラビット8で、同じ数字だけでなく連番（数字が1ずつ続く必要枚数）も認めるか。 */
  readonly rabbitEightStraight: boolean;
  /** ラビット8で、手元の未使用の特殊カードをワイルドとして1枚分に数えるか。 */
  readonly rabbitEightWild: boolean;
  /** ラビット8の連番で、ワイルドが一番上の数字の代わりにもなれるか（false＝組と同じく一番上にはなれない）。 */
  readonly rabbitEightWildTop: boolean;
  /** パス後の引き方。 */
  readonly passDraw: PassDrawRule;
  /** 8切りつきの8をどのカードにするか。 */
  readonly eightCutCard: EightCutRule;
  /** 特殊カードで選べる能力。 */
  readonly allowedAbilities: readonly Ability[];
  /**
   * 席ごとに選べる能力を上書きする（シミュレーション用。画面・URLからは指定しない）。
   * playerAbilities[i] が配列なら、席 i は allowedAbilities の代わりにそれを使う。null・省略は allowedAbilities のまま。
   */
  readonly playerAbilities?: readonly (readonly Ability[] | null)[];
  /** ゲーム開始時のライフ。 */
  readonly startingLives: number;
  /** 配る手札の枚数。 */
  readonly handSize: number;
  /** カード構成（シミュレーション用。画面・URLからは指定しない。省略は 'small-strong'）。 */
  readonly deckLayout?: DeckLayout;
  /** 場を上回って出した人が、直前に場にあった組を手札に加えるかどうかを選べる。 */
  readonly takeField: boolean;
}

export const DEFAULT_RULES: RuleOptions = {
  specialInHand: false,
  festaMaxField: 3,
  festaRevolution: 'reverse',
  rabbitEightCount: 8,
  rabbitEightStraight: false,
  rabbitEightWild: true,
  rabbitEightWildTop: true,
  passDraw: 'forced',
  eightCutCard: 'off',
  allowedAbilities: ALL_ABILITIES,
  startingLives: 2,
  handSize: 8,
  takeField: true,
};

/** 席 playerIndex の人が特殊カードで選べる能力（playerAbilities の上書きを反映）。 */
export function abilitiesFor(options: RuleOptions, playerIndex: number): readonly Ability[] {
  return options.playerAbilities?.[playerIndex] ?? options.allowedAbilities;
}

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 5;

/** 部分指定（URLや開始画面から）を既定値と合わせて正規化する。不正な値は既定値に戻す。 */
export function normalizeRules(partial: Partial<Record<keyof RuleOptions, unknown>>): RuleOptions {
  const r: { -readonly [K in keyof RuleOptions]: RuleOptions[K] } = { ...DEFAULT_RULES };
  if (typeof partial.specialInHand === 'boolean') r.specialInHand = partial.specialInHand;
  if (partial.festaMaxField === 3 || partial.festaMaxField === 4) r.festaMaxField = partial.festaMaxField;
  if (partial.festaRevolution === 'reverse' || partial.festaRevolution === 'normal') r.festaRevolution = partial.festaRevolution;
  if (typeof partial.rabbitEightCount === 'number' && Number.isInteger(partial.rabbitEightCount) && partial.rabbitEightCount >= 4 && partial.rabbitEightCount <= 12) {
    r.rabbitEightCount = partial.rabbitEightCount;
  }
  if (typeof partial.rabbitEightStraight === 'boolean') r.rabbitEightStraight = partial.rabbitEightStraight;
  if (typeof partial.rabbitEightWild === 'boolean') r.rabbitEightWild = partial.rabbitEightWild;
  if (typeof partial.rabbitEightWildTop === 'boolean') r.rabbitEightWildTop = partial.rabbitEightWildTop;
  if (partial.passDraw === 'forced' || partial.passDraw === 'optional' || partial.passDraw === 'none' || partial.passDraw === 'swap') r.passDraw = partial.passDraw;
  if (partial.eightCutCard === 'weakest' || partial.eightCutCard === 'strongest' || partial.eightCutCard === 'off') r.eightCutCard = partial.eightCutCard;
  if (Array.isArray(partial.allowedAbilities)) {
    r.allowedAbilities = ALL_ABILITIES.filter((a) => (partial.allowedAbilities as unknown[]).includes(a));
  }
  if (typeof partial.takeField === 'boolean') r.takeField = partial.takeField;
  if (typeof partial.startingLives === 'number' && Number.isInteger(partial.startingLives) && partial.startingLives >= 1 && partial.startingLives <= 9) {
    r.startingLives = partial.startingLives;
  }
  return r;
}
