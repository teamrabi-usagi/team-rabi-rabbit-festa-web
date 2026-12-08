/**
 * カードの絵（インラインSVG文字列）。外部画像なし、すべてコードで描く。うさぎモチーフ。
 * - 通常カード：左上と右下（180度回転）に「数字＋★（中に点数）」。中央に数字ごとに色と表情の違ううさぎ。
 *   一番強い数字（既定の small-strong では0）は金の枠と後光、王冠のうさぎ。
 *   上端の真ん中と下端の真ん中（180度回転）に、その数字のカードが何枚あるかを小さな●の数で示す。
 * - 特殊カード：金と紫の枠で通常カードと見分けやすく、4つの能力のアイコン入り。
 * - 裏面：うさぎの紋章と小さなうさぎの模様。
 */

import { DECK_SIZE, MAX_NUMBER, MIN_NUMBER, bigStarStrong, cardNumber, cardStar, countOfNumber, eightCutCardId, smallStrong } from '../../shared/rules/cards.js';
import type { CardId } from '../../shared/types.js';
import { DEFAULT_RULES } from '../../shared/types.js';

const W = 100;
const H = 140;
const VIEWBOX = `0 0 ${W} ${H}`;

type Eyes = 'dot' | 'happy' | 'wink' | 'sparkle' | 'sleepy' | 'surprised' | 'heart' | 'cool';
type Mouth = 'w' | 'smile' | 'o' | 'tongue' | 'flat' | 'grin';
type Ears = 'up' | 'floppy' | 'oneDown' | 'wide';

interface Look {
  readonly bg: string;
  readonly ink: string;
  readonly fur: string;
  readonly inner: string;
  readonly eyes: Eyes;
  readonly mouth: Mouth;
  readonly ears: Ears;
  readonly prop?: 'crown' | 'bow' | 'carrot' | 'flower' | 'star' | 'note' | 'leaf';
}

/** 見た目（背景色・うさぎの毛色・表情・小物）。ふだん弱い数字から強い数字の順（最後が一番強い数字で金色の王冠）。lookOf を参照。 */
const LOOKS: readonly Look[] = [
  { bg: '#ece6df', ink: '#3e2723', fur: '#6d5446', inner: '#c49a85', eyes: 'happy', mouth: 'tongue', ears: 'wide' }, // 一番弱い（small-strong の12）
  { bg: '#e0f2f1', ink: '#37474f', fur: '#9e9e9e', inner: '#e0c3c3', eyes: 'wink', mouth: 'smile', ears: 'up', prop: 'flower' }, // 2
  { bg: '#e3e8ee', ink: '#455a64', fur: '#cfd8dc', inner: '#f8bbd0', eyes: 'sleepy', mouth: 'flat', ears: 'floppy' }, // 3
  { bg: '#f3e5d8', ink: '#795548', fur: '#d7b899', inner: '#f2c6a0', eyes: 'dot', mouth: 'w', ears: 'oneDown' }, // 4
  { bg: '#ffd9d9', ink: '#c62828', fur: '#ffffff', inner: '#ef9a9a', eyes: 'cool', mouth: 'grin', ears: 'wide', prop: 'bow' }, // 5
  { bg: '#e8e3ff', ink: '#5e35b1', fur: '#fbf9ff', inner: '#b39ddb', eyes: 'sleepy', mouth: 'w', ears: 'floppy', prop: 'note' }, // 6
  { bg: '#dcefff', ink: '#1565c0', fur: '#ffffff', inner: '#90caf9', eyes: 'surprised', mouth: 'o', ears: 'up' }, // 7
  { bg: '#d9f5ef', ink: '#00796b', fur: '#f4fffc', inner: '#80cbc4', eyes: 'happy', mouth: 'smile', ears: 'floppy' }, // 8
  { bg: '#e6f7d9', ink: '#4f8a2b', fur: '#ffffff', inner: '#c5e1a5', eyes: 'wink', mouth: 'tongue', ears: 'oneDown', prop: 'leaf' }, // 9
  { bg: '#fff9c4', ink: '#9e8600', fur: '#fffdf2', inner: '#ffcc80', eyes: 'dot', mouth: 'o', ears: 'up' }, // 10
  { bg: '#ffe4cc', ink: '#d2601a', fur: '#fff8f0', inner: '#ffab91', eyes: 'happy', mouth: 'w', ears: 'wide', prop: 'carrot' }, // 11
  { bg: '#ffe0e6', ink: '#c2185b', fur: '#ffffff', inner: '#ff8fab', eyes: 'heart', mouth: 'smile', ears: 'up', prop: 'star' }, // 12
  { bg: '#fff3c4', ink: '#b8860b', fur: '#ffffff', inner: '#ffb3c1', eyes: 'sparkle', mouth: 'grin', ears: 'up', prop: 'crown' }, // 一番強い（small-strong の0）
];

let uid = 0;
function nextId(prefix: string): string {
  uid += 1;
  return `${prefix}${uid}`;
}

function svg(body: string, cls: string): string {
  return `<svg class="card-svg ${cls}" viewBox="${VIEWBOX}" xmlns="http://www.w3.org/2000/svg" role="img">${body}</svg>`;
}

function starPath(cx: number, cy: number, R: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const rad = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? R : r;
    pts.push(`${(cx + rr * Math.cos(rad)).toFixed(2)},${(cy + rr * Math.sin(rad)).toFixed(2)}`);
  }
  return `M${pts.join('L')}Z`;
}

/** 左上の「数字＋★（中に点数）」。右下はこれを180度回転して使う。 */
function corner(num: number, star: number, look: Look): string {
  return `
    <text x="${num >= 10 ? 16 : 14}" y="24" text-anchor="middle" font-size="${num >= 10 ? 18 : 22}" ${num >= 10 ? 'textLength="22" lengthAdjust="spacingAndGlyphs"' : ''} font-weight="900" fill="${look.ink}" font-family="'Arial Rounded MT Bold','Hiragino Maru Gothic ProN',sans-serif">${num}</text>
    <path d="${starPath(14.5, 40, 13, 6.3)}" fill="#ffd54f" stroke="${look.ink}" stroke-width="1.2" stroke-linejoin="round"/>
    <text x="14.5" y="43.6" text-anchor="middle" font-size="${star >= 10 ? 10 : 11}" font-weight="900" fill="#4e342e" font-family="Arial,sans-serif">${star}</text>
  `;
}

const PIP_R = 2.1;
const PIP_STEP = 5.6;
/** 3個ごとのすき間（3個ずつのまとまりで数えやすくする）。 */
const PIP_GAP = 2.4;
const PIPS_PER_ROW = 6;

function pipX(k: number): number {
  return k * PIP_STEP + Math.floor(k / 3) * PIP_GAP;
}

/**
 * 上端の真ん中の「枚数の●」。6個までは1段、7個以上は2段（上の段に6個、下の段に残りを左そろえ）。
 * 段の中は3個ごとに少しすき間をあけるので、12枚は「3・3／3・3」に見える。下端はこれを180度回転して使う。
 */
function countPips(n: number, look: Look): string {
  const rows = n <= PIPS_PER_ROW ? [n] : [PIPS_PER_ROW, n - PIPS_PER_ROW];
  const x0 = W / 2 - pipX((rows[0] as number) - 1) / 2;
  const y0 = rows.length === 1 ? 12 : 10;
  const dots = rows
    .flatMap((len, r) => Array.from({ length: len }, (_, k) => `<circle class="pip" cx="${(x0 + pipX(k)).toFixed(2)}" cy="${(y0 + r * PIP_STEP).toFixed(2)}" r="${PIP_R}"/>`))
    .join('');
  return `<g class="count-pips" fill="${look.ink}" opacity="0.62">${dots}</g>`;
}

function ears(look: Look): string {
  const { fur, inner, ink } = look;
  const ear = (cx: number, cy: number, rot: number): string => `
    <g transform="rotate(${rot} ${cx} ${cy + 18})">
      <ellipse cx="${cx}" cy="${cy}" rx="7.5" ry="19" fill="${fur}" stroke="${ink}" stroke-width="1.6"/>
      <ellipse cx="${cx}" cy="${cy + 2}" rx="3.6" ry="13" fill="${inner}"/>
    </g>`;
  switch (look.ears) {
    case 'floppy':
      return ear(38, 50, -62) + ear(62, 50, 62);
    case 'oneDown':
      return ear(41, 42, -8) + ear(60, 50, 58);
    case 'wide':
      return ear(39, 44, -24) + ear(61, 44, 24);
    default:
      return ear(41, 42, -8) + ear(59, 42, 8);
  }
}

function eyes(look: Look): string {
  const c = '#3b2a2a';
  const L = 42;
  const R = 58;
  const y = 74;
  switch (look.eyes) {
    case 'happy':
      return `<path d="M${L - 4} ${y + 1}q4 -5 8 0M${R - 4} ${y + 1}q4 -5 8 0" stroke="${c}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    case 'wink':
      return `<circle cx="${L}" cy="${y}" r="3" fill="${c}"/><circle cx="${L + 1}" cy="${y - 1}" r="1" fill="#fff"/><path d="M${R - 4} ${y}h8" stroke="${c}" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'sparkle':
      return [L, R]
        .map((x) => `<circle cx="${x}" cy="${y}" r="4" fill="${c}"/><path d="${starPath(x + 1, y - 1, 2.2, 1)}" fill="#fff"/>`)
        .join('');
    case 'sleepy':
      return `<path d="M${L - 4} ${y - 1}q4 4 8 0M${R - 4} ${y - 1}q4 4 8 0" stroke="${c}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    case 'surprised':
      return [L, R].map((x) => `<circle cx="${x}" cy="${y}" r="4.2" fill="#fff" stroke="${c}" stroke-width="1.6"/><circle cx="${x}" cy="${y}" r="2" fill="${c}"/>`).join('');
    case 'heart':
      return [L, R]
        .map((x) => `<path d="M${x} ${y + 3.5}l-4 -4a2.3 2.3 0 0 1 4 -2.6a2.3 2.3 0 0 1 4 2.6z" fill="#e91e63"/>`)
        .join('');
    case 'cool':
      return `<rect x="${L - 7}" y="${y - 4}" width="13" height="7" rx="3" fill="#212121"/><rect x="${R - 6}" y="${y - 4}" width="13" height="7" rx="3" fill="#212121"/><path d="M${L + 6} ${y - 1}h5" stroke="#212121" stroke-width="2"/><path d="M${L - 4} ${y - 2}l3 0" stroke="#fff" stroke-width="1.2"/>`;
    default:
      return [L, R].map((x) => `<circle cx="${x}" cy="${y}" r="3.2" fill="${c}"/><circle cx="${x + 1}" cy="${y - 1}" r="1.1" fill="#fff"/>`).join('');
  }
}

function mouth(look: Look): string {
  const c = '#3b2a2a';
  const nose = `<path d="M47.5 81.5h5l-2.5 3z" fill="#f06292"/>`;
  let m: string;
  switch (look.mouth) {
    case 'smile':
      m = `<path d="M44 86q6 6 12 0" stroke="${c}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
      break;
    case 'o':
      m = `<ellipse cx="50" cy="89" rx="2.8" ry="3.4" fill="#8d3b3b"/>`;
      break;
    case 'tongue':
      m = `<path d="M44 86q6 6 12 0" stroke="${c}" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M48 88.5q2 4 4 0z" fill="#ef5350"/>`;
      break;
    case 'flat':
      m = `<path d="M46 88h8" stroke="${c}" stroke-width="1.8" stroke-linecap="round"/>`;
      break;
    case 'grin':
      m = `<path d="M43.5 86h13q-6.5 9 -13 0z" fill="#8d3b3b" stroke="${c}" stroke-width="1.2" stroke-linejoin="round"/><rect x="48.2" y="86" width="3.6" height="2.6" fill="#fff"/>`;
      break;
    default:
      m = `<path d="M50 84.5v2.5M50 87q-3 3 -5.5 0M50 87q3 3 5.5 0" stroke="${c}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  }
  return nose + m;
}

function prop(look: Look): string {
  switch (look.prop) {
    case 'crown':
      return `<path d="M39 50l3 -10l5 6l3 -9l3 9l5 -6l3 10z" fill="#ffca28" stroke="#b8860b" stroke-width="1.2" stroke-linejoin="round"/><circle cx="50" cy="45" r="1.5" fill="#e53935"/>`;
    case 'bow':
      return `<path d="M50 56l-11 -6v12zM50 56l11 -6v12z" fill="#e53935" stroke="#8e0000" stroke-width="1"/><circle cx="50" cy="56" r="3" fill="#ff7043" stroke="#8e0000" stroke-width="1"/>`;
    case 'carrot':
      return `<g transform="translate(68 92) rotate(30)"><path d="M0 0l4 18l4 -18z" fill="#ff8a00" stroke="#c45f00" stroke-width="0.8"/><path d="M4 0l-3 -6M4 0l0 -7M4 0l3 -6" stroke="#43a047" stroke-width="1.8" stroke-linecap="round"/></g>`;
    case 'flower':
      return `<g transform="translate(36 56)">${[0, 72, 144, 216, 288].map((r) => `<ellipse cx="0" cy="-3.2" rx="2.2" ry="3.2" fill="#f48fb1" transform="rotate(${r})"/>`).join('')}<circle r="1.8" fill="#ffeb3b"/></g>`;
    case 'star':
      return `<path d="${starPath(64, 56, 5, 2.2)}" fill="#ffd54f" stroke="#c2185b" stroke-width="0.8"/>`;
    case 'note':
      return `<g fill="#5e35b1"><ellipse cx="69" cy="62" rx="3" ry="2.2"/><path d="M71.6 62v-11l4 2v3l-3 -1.4v7.4z"/></g>`;
    case 'leaf':
      return `<path d="M62 54q8 -6 12 2q-8 4 -12 -2z" fill="#66bb6a" stroke="#2e7d32" stroke-width="0.8"/>`;
    default:
      return '';
  }
}

/** 中央のうさぎ（顔）。 */
function rabbit(look: Look): string {
  return `
    ${ears(look)}
    <ellipse cx="50" cy="79" rx="21" ry="18.5" fill="${look.fur}" stroke="${look.ink}" stroke-width="1.8"/>
    <ellipse cx="38.5" cy="83" rx="4" ry="2.6" fill="#ff8fab" opacity="0.55"/>
    <ellipse cx="61.5" cy="83" rx="4" ry="2.6" fill="#ff8fab" opacity="0.55"/>
    ${eyes(look)}
    ${mouth(look)}
    ${prop(look)}
  `;
}

/** 数字の見た目。small-strong は数字が小さいほど強いので、0 が王冠（LOOKS の最後）、12 が LOOKS の先頭。 */
export function lookOf(num: number): Look {
  return LOOKS[smallStrong() ? MAX_NUMBER - num : num - MIN_NUMBER] as Look;
}

/** ふだん一番強い数字か（small-strong は0、ほかは一番大きい数字）。 */
function isChampion(num: number): boolean {
  return num === (smallStrong() ? MIN_NUMBER : MAX_NUMBER);
}

/** 一番強い数字のカードの後光（うさぎの後ろの放射状の光）ときらきら。 */
function championGlow(): string {
  const clip = nextId('cg');
  const rays = Array.from({ length: 12 }, (_, i) => {
    const a0 = (i / 12) * Math.PI * 2;
    const a1 = a0 + Math.PI / 12;
    const p = (a: number): string => `${(50 + 90 * Math.cos(a)).toFixed(1)},${(72 + 90 * Math.sin(a)).toFixed(1)}`;
    return `<polygon points="50,72 ${p(a0)} ${p(a1)}"/>`;
  }).join('');
  return `<defs><clipPath id="${clip}"><rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="6"/></clipPath></defs>
    <g class="champion-glow" clip-path="url(#${clip})" fill="#ffe082" opacity="0.75">${rays}</g>
    <path d="${starPath(80, 62, 4.2, 1.7)}" fill="#fff" stroke="#f9a825" stroke-width="0.8"/>
    <path d="${starPath(20, 98, 3.6, 1.5)}" fill="#fff" stroke="#f9a825" stroke-width="0.8"/>`;
}

/** 8切りつきの8のカード（設定 eightCutCard で変わる。既定はなし＝null。ゲーム開始時・カード一覧で setEightCutCard する）。 */
let eightCutId: CardId | null = eightCutCardId(DEFAULT_RULES.eightCutCard);

export function setEightCutCard(id: CardId | null): void {
  eightCutId = id;
}

/** 8切りつきの8の印：特殊カードの8切りと同じアイコンと「8切り」の文字（右上と、180度回した左下）。 */
function eightCutBadge(): string {
  return `<g class="eight-cut-badge">
    <rect x="71" y="16" width="26" height="38" rx="6" fill="#fff8e1" stroke="#ef6c00" stroke-width="1.6"/>
    <g transform="translate(84 30) scale(1.05) translate(-84 -30)">${iconKiri(84, 30)}</g>
    <text x="84" y="50" text-anchor="middle" font-size="8" font-weight="900" fill="#e65100" font-family="'Hiragino Sans','Yu Gothic',sans-serif">8切り</text>
  </g>`;
}

/** 通常カードの表面。 */
export function cardFaceSvg(id: CardId): string {
  const num = cardNumber(id);
  const star = cardStar(id);
  const look = lookOf(num);
  const cut = id === eightCutId;
  const c = corner(num, star, look) + (cut ? eightCutBadge() : '');
  const pips = countPips(countOfNumber(num), look);
  const champ = isChampion(num);
  const frame = cut ? '#ef6c00' : champ ? '#c79100' : '#5d4037';
  return svg(
    `
    <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="9" fill="${champ ? '#ffe9a8' : '#fffdf8'}" stroke="${frame}" stroke-width="${cut || champ ? 3 : 2}"/>
    <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="6" fill="${look.bg}" ${champ ? 'stroke="#ffca28" stroke-width="1.5"' : ''}/>
    ${champ ? championGlow() : ''}
    <circle cx="50" cy="72" r="33" fill="#ffffff" opacity="0.55"/>
    ${rabbit(look)}
    <g>${c}${pips}</g>
    <g transform="rotate(180 ${W / 2} ${H / 2})">${c}${pips}</g>
  `,
    'card-face',
  );
}

/** ワイルドの代わりに場に置いた特殊カード（as は代わりの数字）。 */
export function wildFaceSvg(as: number | null): string {
  const label = as === null ? '最弱' : String(as);
  const badge = `<rect x="56" y="5" width="39" height="25" rx="8" fill="#fff8e1" stroke="#ff8f00" stroke-width="2"/><text x="75.5" y="23.5" text-anchor="middle" font-size="${as === null ? 13 : 19}" font-weight="900" fill="#6a1b9a" font-family="'Hiragino Sans','Yu Gothic',Arial,sans-serif">${label}</text>`;
  return specialCardSvg(as === null ? 'ワイルド1枚出し' : `ワイルド（${as}の代わり）`, badge);
}

function iconKiri(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><circle r="10" fill="#fff3e0" stroke="#ef6c00" stroke-width="1.5"/><text y="5" text-anchor="middle" font-size="15" font-weight="900" fill="#e65100" font-family="Arial,sans-serif">8</text><path d="M-8 7L8 -7" stroke="#d50000" stroke-width="2.4" stroke-linecap="round"/></g>`;
}
function iconRevolution(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><circle r="10" fill="#fce4ec" stroke="#c2185b" stroke-width="1.5"/><path d="M-5.5 -2a6 6 0 0 1 10 -3M5.5 2a6 6 0 0 1 -10 3" stroke="#ad1457" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M4.8 -8.2l0.6 4l-4 0.2z M-4.8 8.2l-0.6 -4l4 -0.2z" fill="#ad1457"/></g>`;
}
function iconWild(x: number, y: number): string {
  const colors = ['#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa'];
  const seg = colors
    .map((col, i) => {
      const a0 = (i / 6) * Math.PI * 2;
      const a1 = ((i + 1) / 6) * Math.PI * 2;
      return `<path d="M0 0L${(10 * Math.cos(a0)).toFixed(2)} ${(10 * Math.sin(a0)).toFixed(2)}A10 10 0 0 1 ${(10 * Math.cos(a1)).toFixed(2)} ${(10 * Math.sin(a1)).toFixed(2)}z" fill="${col}"/>`;
    })
    .join('');
  return `<g transform="translate(${x} ${y})">${seg}<circle r="5.6" fill="#fff"/><text y="4" text-anchor="middle" font-size="10" font-weight="900" fill="#4a148c" font-family="Arial,sans-serif">?</text></g>`;
}
/** オーバーフェスタ：上限の線（点線）を超えて伸びる4段の階段と上向きの矢印。 */
function iconOverFesta(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><circle r="10" fill="#e8f5e9" stroke="#2e7d32" stroke-width="1.5"/><rect x="-8" y="3" width="3.2" height="3" fill="#43a047"/><rect x="-4.2" y="0" width="3.2" height="6" fill="#4caf50"/><rect x="-0.4" y="-3" width="3.2" height="9" fill="#66bb6a"/><rect x="3.4" y="-6.5" width="3.2" height="12.5" fill="#ff7043"/><line x1="-8.5" y1="-3" x2="8.5" y2="-3" stroke="#1b5e20" stroke-width="0.8" stroke-dasharray="1.4 1"/><path d="M5 -7.5l-2.4 2.6h1.6v2h1.6v-2h1.6z" fill="#bf360c" transform="translate(0 -1.4)"/></g>`;
}

/** 特殊カードの表面（通常カードとは枠も色も違う）。 */
export function specialCardSvg(caption = 'SPECIAL', overlay = ''): string {
  const g = nextId('spg');
  return svg(
    `
    <defs>
      <linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#4a148c"/>
        <stop offset="0.55" stop-color="#6a1b9a"/>
        <stop offset="1" stop-color="#283593"/>
      </linearGradient>
    </defs>
    <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="9" fill="url(#${g})" stroke="#ffca28" stroke-width="3"/>
    <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="6" fill="none" stroke="#ffe082" stroke-width="1" stroke-dasharray="3 2"/>
    <path d="${starPath(15, 15, 6, 2.6)}" fill="#ffd54f"/>
    <path d="${starPath(85, 15, 6, 2.6)}" fill="#ffd54f"/>
    <g transform="translate(13.5 -12) scale(0.73)">
      <ellipse cx="42" cy="44" rx="6" ry="15" fill="#fff8e1" stroke="#ffca28" stroke-width="1.5" transform="rotate(-12 42 58)"/>
      <ellipse cx="58" cy="44" rx="6" ry="15" fill="#fff8e1" stroke="#ffca28" stroke-width="1.5" transform="rotate(12 58 58)"/>
      <ellipse cx="50" cy="66" rx="16" ry="13.5" fill="#fff8e1" stroke="#ffca28" stroke-width="1.5"/>
      <path d="M39 51l3 -8l4 5l4 -8l4 8l4 -5l3 8z" fill="#ffca28" stroke="#ff8f00" stroke-width="1"/>
      <path d="${starPath(44, 64, 3.2, 1.4)}" fill="#7b1fa2"/>
      <path d="${starPath(56, 64, 3.2, 1.4)}" fill="#7b1fa2"/>
      <path d="M46 71q4 4 8 0" stroke="#7b1fa2" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    </g>
    <g transform="translate(30 68) scale(1.15) translate(-30 -68)">${iconKiri(30, 68)}</g><g transform="translate(70 68) scale(1.15) translate(-70 -68)">${iconRevolution(70, 68)}</g><g transform="translate(30 101) scale(1.15) translate(-30 -101)">${iconWild(30, 101)}</g><g transform="translate(70 101) scale(1.15) translate(-70 -101)">${iconOverFesta(70, 101)}</g>
    <g font-family="'Hiragino Sans','Yu Gothic',sans-serif" font-size="7" font-weight="700" fill="#fff8e1" text-anchor="middle">
      <text x="30" y="88">8切り</text><text x="70" y="88">革命</text>
      <text x="30" y="121">ワイルド</text><text x="70" y="121" textLength="38" lengthAdjust="spacingAndGlyphs">オーバーフェスタ</text>
    </g>
    <text x="50" y="133.5" text-anchor="middle" font-size="7" font-weight="900" fill="#ffd54f" font-family="'Hiragino Sans','Yu Gothic',sans-serif">${caption}</text>
    ${overlay}
  `,
    'card-special',
  );
}

/** カードの裏面。 */
export function cardBackSvg(): string {
  const p = nextId('bk');
  const mini = (x: number, y: number): string =>
    `<g transform="translate(${x} ${y})" fill="#7986cb" opacity="0.55"><ellipse cx="-2.2" cy="-5" rx="1.5" ry="4"/><ellipse cx="2.2" cy="-5" rx="1.5" ry="4"/><circle r="3.6"/></g>`;
  return svg(
    `
    <defs>
      <pattern id="${p}" width="20" height="20" patternUnits="userSpaceOnUse">
        ${mini(5, 8)}${mini(15, 18)}
      </pattern>
    </defs>
    <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="9" fill="#1a237e" stroke="#c5cae9" stroke-width="2.5"/>
    <rect x="7" y="7" width="${W - 14}" height="${H - 14}" rx="6" fill="url(#${p})" stroke="#9fa8da" stroke-width="1"/>
    <circle cx="50" cy="70" r="25" fill="#283593" stroke="#ffd54f" stroke-width="2"/>
    <ellipse cx="44" cy="55" rx="4.5" ry="12" fill="#ffffff" transform="rotate(-10 44 64)"/>
    <ellipse cx="56" cy="55" rx="4.5" ry="12" fill="#ffffff" transform="rotate(10 56 64)"/>
    <ellipse cx="50" cy="74" rx="12" ry="10.5" fill="#ffffff"/>
    <circle cx="45.5" cy="72" r="1.8" fill="#1a237e"/><circle cx="54.5" cy="72" r="1.8" fill="#1a237e"/>
    <path d="M48.5 76h3l-1.5 2z" fill="#f06292"/>
    <rect x="15" y="99" width="70" height="15" rx="7" fill="#1a237e" stroke="#ffd54f" stroke-width="1"/><text x="50" y="109.6" text-anchor="middle" font-size="8" font-weight="900" fill="#ffd54f" font-family="Arial,sans-serif" letter-spacing="0.5" textLength="60" lengthAdjust="spacingAndGlyphs">RABBIT FESTA</text>
  `,
    'card-back',
  );
}

/** 強さの向きカードの向き。表＝ふだん（小さいうさぎコンテスト）、裏＝革命中（大きいうさぎコンテスト）。 */
export type DirectionSide = 'front' | 'back';

export function directionSide(revolution: boolean): DirectionSide {
  return revolution ? 'back' : 'front';
}

/** 強さの向きカードのうさぎ（s は大きさ。crown なら王冠をかぶる）。 */
function directionRabbit(x: number, y: number, s: number, fur: string, ink: string, crown: boolean): string {
  return `<g class="dir-rabbit${crown ? ' crowned' : ''}" transform="translate(${x} ${y}) scale(${s})">
    <ellipse cx="-5" cy="-15" rx="3.6" ry="9.5" fill="${fur}" stroke="${ink}" stroke-width="1.4" transform="rotate(-10 -5 -7)"/>
    <ellipse cx="5" cy="-15" rx="3.6" ry="9.5" fill="${fur}" stroke="${ink}" stroke-width="1.4" transform="rotate(10 5 -7)"/>
    <ellipse cx="0" cy="0" rx="11" ry="9.5" fill="${fur}" stroke="${ink}" stroke-width="1.4"/>
    <ellipse cx="-6.5" cy="3" rx="2.2" ry="1.4" fill="#ff8fab" opacity="0.6"/><ellipse cx="6.5" cy="3" rx="2.2" ry="1.4" fill="#ff8fab" opacity="0.6"/>
    <circle cx="-4" cy="-1" r="1.6" fill="#3b2a2a"/><circle cx="4" cy="-1" r="1.6" fill="#3b2a2a"/>
    <path d="M-1.5 2.5h3l-1.5 1.8z" fill="#f06292"/>
    ${crown ? '<path class="dir-crown" d="M-8 -13l2 -7l3 4l3 -6l3 6l3 -4l2 7z" fill="#ffca28" stroke="#b8860b" stroke-width="0.9" stroke-linejoin="round"/><circle cx="0" cy="-16" r="1" fill="#e53935"/>' : ''}
  </g>`;
}

/**
 * 強さの向きカード（1枚・裏表）。今どちらの向きに強いかを★（点数）とうさぎで示す。右側がいつも強い側で、矢印（＞）は強い側を指す。
 * - 表（ふだん）：「小さいうさぎコンテスト！」。左に★78・右に★0（★が小さいほど強い）。小さいうさぎが王冠をかぶる。明るいミントの緑。
 * - 裏（革命中）：「大きいうさぎコンテスト！」。左に★0・右に★78（★が大きいほど強い）。大きいうさぎが王冠をかぶる。夕焼けの赤紫。
 * （ほかのカード構成では、ふだんが「大きいうさぎコンテスト！」の向きになる。）
 */
export function directionCardSvg(side: DirectionSide): string {
  const revolution = side === 'back';
  const big = bigStarStrong(revolution);
  const lo = cardStar(0);
  const hi = cardStar(DECK_SIZE - 1);
  const [weak, strong] = big ? [lo, hi] : [hi, lo];
  const g = nextId('dir');
  const c = revolution
    ? { from: '#ff7043', mid: '#d81b60', to: '#4a148c', frame: '#ffca28', ink: '#fff8e1', sub: '#ffe082', chev: '#ffd54f', fur: '#fff3e0', plate: 'rgba(0,0,0,0.24)', star: '#4a148c' }
    : { from: '#f1fff8', mid: '#c8f2df', to: '#8fd9bd', frame: '#00695c', ink: '#004d40', sub: '#00796b', chev: '#00897b', fur: '#ffffff', plate: 'rgba(255,255,255,0.7)', star: '#004d40' };
  const jp = `font-family="'Hiragino Sans','Yu Gothic',sans-serif"`;
  const chevron = (x: number): string => `<path d="M${x} 44l6 7l-6 7" fill="none" stroke="${c.chev}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
  /** 通常カードの左上と同じ「★（中に数字）」。R は星の大きさ（通常カードは13）。 */
  const star = (x: number, y: number, R: number, n: number): string =>
    `<path d="${starPath(x, y, R, R * 0.485)}" fill="#ffd54f" stroke="${c.star}" stroke-width="${((1.2 * R) / 13).toFixed(2)}" stroke-linejoin="round"/>` +
    `<text class="dir-star" x="${x}" y="${(y + (3.6 * R) / 13).toFixed(2)}" text-anchor="middle" font-size="${(((n >= 10 ? 10 : 11) * R) / 13).toFixed(2)}" font-weight="900" fill="#4e342e" font-family="Arial,sans-serif">${n}</text>`;
  // 弱い側（左）と強い側（右）のうさぎ。★の大きい側に大きいうさぎ、強い側だけが王冠をかぶる。
  const weakRabbit = big ? directionRabbit(20, 101, 0.62, c.fur, c.frame, false) : directionRabbit(21, 97, 1.05, c.fur, c.frame, false);
  const strongRabbit = big ? directionRabbit(78, 97, 1.12, c.fur, c.frame, true) : directionRabbit(79, 101, 0.66, c.fur, c.frame, true);
  return svg(
    `
    <defs>
      <linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${c.from}"/>
        <stop offset="0.5" stop-color="${c.mid}"/>
        <stop offset="1" stop-color="${c.to}"/>
      </linearGradient>
    </defs>
    <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="9" fill="url(#${g})" stroke="${c.frame}" stroke-width="3"/>
    <rect x="6" y="6" width="${W - 12}" height="${H - 12}" rx="6" fill="none" stroke="${c.frame}" stroke-width="1" stroke-dasharray="3 2" opacity="0.7"/>
    <text class="dir-title" x="50" y="20" text-anchor="middle" font-size="12" font-weight="900" fill="${c.ink}" ${jp}>${big ? '大きい' : '小さい'}うさぎ</text>
    <text x="50" y="33" text-anchor="middle" font-size="10.5" font-weight="900" fill="${c.ink}" ${jp}>コンテスト！</text>
    <rect x="7" y="38" width="86" height="27" rx="8" fill="${c.plate}"/>
    ${star(20, 51, 12, weak)}
    ${chevron(37)}${chevron(46)}${chevron(55)}
    ${star(79, 51, 13.5, strong)}
    ${weakRabbit}
    ${strongRabbit}
    <text x="20" y="118" text-anchor="middle" font-size="6.5" font-weight="700" fill="${c.sub}" ${jp}>よわい</text>
    <text x="79" y="118" text-anchor="middle" font-size="7.5" font-weight="900" fill="${c.ink}" ${jp}>つよい！</text>
    <text x="50" y="130" text-anchor="middle" font-size="7" font-weight="900" fill="${c.sub}" ${jp}>★が${big ? '大きい' : '小さい'}ほど強い</text>
  `,
    `card-direction direction-${side}`,
  );
}

/** サマリーカードの面。表＝特殊カードの4つの能力、裏＝手番でできること・ラビット8（・設定で8切りつきの8があるときはそれも）。 */
export type SummarySide = 'front' | 'back';

const SUMMARY_JP = `font-family="'Hiragino Sans','Yu Gothic',sans-serif"`;
const SUMMARY_INK = '#311b92';

/** 説明文（1行ずつ）。 */
function summaryLines(x: number, y: number, lines: readonly string[], size = 4.9, step = 6.1, fill = SUMMARY_INK): string {
  return lines.map((t, i) => `<text x="${x}" y="${(y + i * step).toFixed(2)}" font-size="${size}" font-weight="700" fill="${fill}" ${SUMMARY_JP}>${t}</text>`).join('');
}

/** 1項目：薄い紫の板に、アイコン・見出し・説明。h は板の高さ。compact は項目が多いときの詰めた書き方（字を少し小さく）。 */
function summaryRow(y: number, h: number, icon: string, title: string, lines: readonly string[], compact = false): string {
  return `
    <rect x="6" y="${y}" width="88" height="${h}" rx="4" fill="#f3e5f5" stroke="#ce93d8" stroke-width="0.6"/>
    <g transform="translate(12.5 ${y + 6}) scale(${compact ? 0.42 : 0.5}) translate(-12.5 ${-(y + 6)})">${icon}</g>
    <text x="20" y="${y + (compact ? 7.2 : 8.2)}" font-size="${compact ? 6 : 6.6}" font-weight="900" fill="#6a1b9a" ${SUMMARY_JP}>${title}</text>
    ${compact ? summaryLines(9, y + 12.6, lines, 4.5, 5.2) : summaryLines(9, y + 14.6, lines)}`;
}

/** サマリーカードの小さなうさぎ（王冠つき。特殊カードと同じ顔）。 */
function summaryRabbit(x: number, y: number): string {
  return `<g transform="translate(${x} ${y}) scale(0.34) translate(-50 -60)">
      <ellipse cx="42" cy="44" rx="6" ry="15" fill="#fff8e1" stroke="#ffca28" stroke-width="1.5" transform="rotate(-12 42 58)"/>
      <ellipse cx="58" cy="44" rx="6" ry="15" fill="#fff8e1" stroke="#ffca28" stroke-width="1.5" transform="rotate(12 58 58)"/>
      <ellipse cx="50" cy="66" rx="16" ry="13.5" fill="#fff8e1" stroke="#ffca28" stroke-width="1.5"/>
      <path d="M39 51l3 -8l4 5l4 -8l4 8l4 -5l3 8z" fill="#ffca28" stroke="#ff8f00" stroke-width="1"/>
      <path d="${starPath(44, 64, 3.2, 1.4)}" fill="#7b1fa2"/>
      <path d="${starPath(56, 64, 3.2, 1.4)}" fill="#7b1fa2"/>
      <path d="M46 71q4 4 8 0" stroke="#7b1fa2" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    </g>`;
}

/** 番号つきの丸（裏の「手番でできること」）。 */
function summaryNumber(n: number, x: number, y: number): string {
  return `<circle cx="${x}" cy="${y}" r="3.1" fill="#7b1fa2"/><text x="${x}" y="${y + 1.8}" text-anchor="middle" font-size="4.6" font-weight="900" fill="#fff" font-family="Arial,sans-serif">${n}</text>`;
}

/** ラビット8のアイコン：うさぎの顔に「8」。 */
function iconRabbitEight(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><circle r="10" fill="#fff3e0" stroke="#ef6c00" stroke-width="1.5"/><ellipse cx="-3.4" cy="-6" rx="2.2" ry="5" fill="#fff" stroke="#ef6c00" stroke-width="1"/><ellipse cx="3.4" cy="-6" rx="2.2" ry="5" fill="#fff" stroke="#ef6c00" stroke-width="1"/><circle cy="2" r="5.6" fill="#fff" stroke="#ef6c00" stroke-width="1"/><text y="4.6" text-anchor="middle" font-size="8" font-weight="900" fill="#e65100" font-family="Arial,sans-serif">8</text></g>`;
}

/** 捨て札拾いのアイコン：2枚のカードと、手札へ引き寄せる矢印。 */
function iconTakeField(x: number, y: number): string {
  return `<g transform="translate(${x} ${y})"><circle r="10" fill="#e8f5e9" stroke="#2e7d32" stroke-width="1.5"/><rect x="-6.5" y="-6.5" width="7" height="10" rx="1.2" fill="#fff" stroke="#2e7d32" stroke-width="1" transform="rotate(-12 -3 -1.5)"/><rect x="-1.5" y="-5" width="7" height="10" rx="1.2" fill="#fff" stroke="#2e7d32" stroke-width="1" transform="rotate(10 2 0)"/><path d="M-5 6.5q5 3 10 0" fill="none" stroke="#1b5e20" stroke-width="1.6" stroke-linecap="round"/><path d="M5 6.5l-2.6 -1.8M5 6.5l-0.6 2.8" stroke="#1b5e20" stroke-width="1.4" stroke-linecap="round"/></g>`;
}

/** サマリーカードの裏の下の項目：ラビット8と、設定であるときだけ8切りつきの8・捨て札拾い。3つ並ぶときは詰めて書く。 */
function summaryBackRows(takeField: boolean): string {
  const rows: { icon: (x: number, y: number) => string; title: string; lines: string[]; short?: string[] }[] = [
    { icon: iconRabbitEight, title: 'ラビット8', lines: ['同じ数字8枚以上か、ちょうど8枚の', '連番で、いつでも宣言して上がり。'] },
  ];
  if (eightCutId !== null) {
    const which = eightCutId === eightCutCardId('weakest') ? '一番弱い' : '一番強い';
    rows.push({ icon: iconKiri, title: '8切りつきの8', lines: [`${which}8（★${cardStar(eightCutId)}）。出すと場を`, '流して自分から出す。'], short: [`${which}8（★${cardStar(eightCutId)}）。場を流す。`] });
  }
  if (takeField) {
    rows.push({ icon: iconTakeField, title: '捨て札拾い', lines: ['場を上回ったら、直前の組を', '手札に加えてもよい。'], short: ['上回ったら直前の組を手札に加えてよい'] });
  }
  if (rows.length === 1) {
    return summaryRow(96, 22, iconRabbitEight(12.5, 102), 'ラビット8', rows[0]!.lines);
  }
  if (rows.length === 2) {
    return rows.map((r, i) => summaryRow(84 + i * 24, 22, r.icon(12.5, 90 + i * 24), r.title, r.lines)).join('');
  }
  // 3つ：ラビット8は2行、ほかは1行に詰める
  let y = 83;
  return rows
    .map((r, i) => {
      const h = i === 0 ? 19 : 15;
      const row = summaryRow(y, h, r.icon(12.5, y + 6), r.title, r.short ?? r.lines, true);
      y += h + 1;
      return row;
    })
    .join('');
}

/**
 * サマリーカード（1人1枚、手元に置く）。特殊カードと同じ紫と金の枠。小さくても読めるよう、説明は薄い紫の板に濃い字で書く。
 * - 表：特殊カードの4つの能力（アイコンは特殊カードと同じ）と共通の決まり。
 * - 裏：手番でできること・ラビット8。8切りつきの8（設定 eightCutCard）と捨て札拾い（設定 takeField）は、あるときだけその項目も（どちらも既定はなし）。
 */
export function summaryCardSvg(side: SummarySide, opts: { readonly takeField?: boolean } = {}): string {
  const g = nextId('sum');
  const head = side === 'front' ? 'サマリー　特殊カード' : 'サマリー　手番と役';
  const frame = `
    <defs>
      <linearGradient id="${g}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="#4a148c"/>
        <stop offset="0.55" stop-color="#6a1b9a"/>
        <stop offset="1" stop-color="#283593"/>
      </linearGradient>
    </defs>
    <rect x="1.5" y="1.5" width="${W - 3}" height="${H - 3}" rx="9" fill="url(#${g})" stroke="#ffca28" stroke-width="3"/>
    ${summaryRabbit(13, 15.5)}
    <text x="56" y="15" text-anchor="middle" font-size="7.2" font-weight="900" fill="#ffd54f" ${SUMMARY_JP}>${head}</text>`;
  if (side === 'front') {
    return svg(
      `${frame}
      ${summaryRow(20, 22, iconKiri(12.5, 26), '8切り', ['手札の8を含む組と一緒に使う。', '出したら場を流して自分から出す。'])}
      ${summaryRow(44, 22, iconRevolution(12.5, 50), '革命', ['小さい⇔大きいうさぎコンテストを', '入れかえる。続けて出してもよい。'])}
      ${summaryRow(68, 28, iconWild(12.5, 74), 'ワイルド', ['どのカードの代わりにもなる。', '組の一番強い数字の代わりは', '不可。1枚だけでは出せない。'])}
      ${summaryRow(98, 22, iconOverFesta(12.5, 104), 'オーバーフェスタ', ['連番（上下どちらへも）か', '同じ数字を何枚でも足せる。'])}
      ${summaryLines(50, 127, ['1人1回、使うときに1つ選ぶ。', 'どれで上がってもよい。'], 5, 5.8, '#fff8e1').replace(/<text /g, '<text text-anchor="middle" ')}
    `,
      'card-summary summary-front',
    );
  }
  return svg(
    `${frame}
    <rect x="6" y="20" width="88" height="62" rx="4" fill="#f3e5f5" stroke="#ce93d8" stroke-width="0.6"/>
    <text x="9" y="27" font-size="6.4" font-weight="900" fill="#6a1b9a" ${SUMMARY_JP}>手番でできること（1つ）</text>
    ${summaryNumber(1, 12, 31.5)}${summaryLines(17, 33.2, ['出す：場を上回る組を出す', '（同じ型・同じ枚数）'], 4.9, 5.6)}
    ${summaryNumber(2, 12, 43)}${summaryLines(17, 44.7, ['フェスタ：場に1枚足す', '（場が3枚未満のとき）', '手札が1枚のときはできない', '（フェスタでは上がれない）'], 4.9, 5.6)}
    ${summaryNumber(3, 12, 65.4)}${summaryLines(17, 67.1, ['特殊カード：表を見る', '（オーバーフェスタは上がれる）'], 4.9, 5.6)}
    ${summaryNumber(4, 12, 76.6)}${summaryLines(17, 78.3, ['パス：山札から1枚引く'], 4.9, 5.6)}
    ${summaryBackRows(opts.takeField === true)}
  `,
    'card-summary summary-back',
  );
}
