/**
 * 開始画面とURLの設定。DOM非依存（URLSearchParams だけ使う）なのでテストできる。
 * URL例: ?cpus=3&name=あなた&specialInHand=1&festaMax=4&passDraw=none&kiri=any&abilities=kiri,revolution&lives=3&speed=fast&seed=42&autostart=1
 */

import type { Ability, RuleOptions } from '../../shared/types.js';
import { ALL_ABILITIES, DEFAULT_RULES, normalizeRules } from '../../shared/types.js';

export type Speed = 'slow' | 'normal' | 'fast';

export const SPEED_MS: Readonly<Record<Speed, number>> = { slow: 1200, normal: 800, fast: 300 };

export interface AppSettings {
  readonly playerName: string;
  readonly cpuCount: number;
  readonly rules: RuleOptions;
  readonly speed: Speed;
  readonly seed: number | null;
  readonly autostart: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  playerName: 'あなた',
  cpuCount: 3,
  rules: DEFAULT_RULES,
  speed: 'normal',
  seed: null,
  autostart: false,
};

export function settingsFromQuery(query: string): AppSettings {
  const q = new URLSearchParams(query);
  const cpus = Number(q.get('cpus'));
  const partial: Partial<Record<keyof RuleOptions, unknown>> = {};
  const sih = q.get('specialInHand');
  if (sih !== null) partial.specialInHand = sih === '1' || sih === 'true';
  const fm = q.get('festaMax');
  if (fm !== null) partial.festaMaxField = Number(fm);
  const fr = q.get('festaRev');
  if (fr !== null) partial.festaRevolution = fr;
  const r8 = q.get('r8');
  if (r8 !== null) partial.rabbitEightCount = Number(r8);
  for (const [key, opt] of [['r8straight', 'rabbitEightStraight'], ['r8wild', 'rabbitEightWild'], ['r8wildTop', 'rabbitEightWildTop'], ['takeField', 'takeField']] as const) {
    const x = q.get(key);
    if (x !== null) partial[opt] = x === '1' || x === 'true';
  }
  const pd = q.get('passDraw');
  if (pd !== null) partial.passDraw = pd;
  const kiri = q.get('kiri');
  if (kiri !== null) partial.kiriRule = kiri;
  const cut8 = q.get('cut8');
  if (cut8 !== null) partial.eightCutCard = cut8;
  const ab = q.get('abilities');
  if (ab !== null) partial.allowedAbilities = ab === '' || ab === 'none' ? [] : ab.split(',');
  const lives = q.get('lives');
  if (lives !== null) partial.startingLives = Number(lives);
  const speed = q.get('speed');
  const seed = q.get('seed');
  const name = q.get('name');
  return {
    playerName: name !== null && name.trim() !== '' ? name.trim().slice(0, 12) : DEFAULT_SETTINGS.playerName,
    cpuCount: Number.isInteger(cpus) && cpus >= 2 && cpus <= 4 ? cpus : DEFAULT_SETTINGS.cpuCount,
    rules: normalizeRules(partial),
    speed: speed === 'slow' || speed === 'fast' || speed === 'normal' ? speed : DEFAULT_SETTINGS.speed,
    seed: seed !== null && seed !== '' && Number.isFinite(Number(seed)) ? Number(seed) : null,
    autostart: q.get('autostart') === '1',
  };
}

export function settingsToQuery(s: AppSettings): string {
  const q = new URLSearchParams();
  q.set('cpus', String(s.cpuCount));
  if (s.playerName !== DEFAULT_SETTINGS.playerName) q.set('name', s.playerName);
  const r = s.rules;
  if (r.specialInHand !== DEFAULT_RULES.specialInHand) q.set('specialInHand', r.specialInHand ? '1' : '0');
  if (r.festaMaxField !== DEFAULT_RULES.festaMaxField) q.set('festaMax', String(r.festaMaxField));
  if (r.festaRevolution !== DEFAULT_RULES.festaRevolution) q.set('festaRev', r.festaRevolution);
  if (r.rabbitEightCount !== DEFAULT_RULES.rabbitEightCount) q.set('r8', String(r.rabbitEightCount));
  if (r.rabbitEightStraight !== DEFAULT_RULES.rabbitEightStraight) q.set('r8straight', r.rabbitEightStraight ? '1' : '0');
  if (r.rabbitEightWild !== DEFAULT_RULES.rabbitEightWild) q.set('r8wild', r.rabbitEightWild ? '1' : '0');
  if (r.rabbitEightWildTop !== DEFAULT_RULES.rabbitEightWildTop) q.set('r8wildTop', r.rabbitEightWildTop ? '1' : '0');
  if (r.passDraw !== DEFAULT_RULES.passDraw) q.set('passDraw', r.passDraw);
  if (r.takeField !== DEFAULT_RULES.takeField) q.set('takeField', r.takeField ? '1' : '0');
  if (r.kiriRule !== DEFAULT_RULES.kiriRule) q.set('kiri', r.kiriRule);
  if (r.eightCutCard !== DEFAULT_RULES.eightCutCard) q.set('cut8', r.eightCutCard);
  if (r.allowedAbilities.length !== ALL_ABILITIES.length) q.set('abilities', r.allowedAbilities.length === 0 ? 'none' : r.allowedAbilities.join(','));
  if (r.startingLives !== DEFAULT_RULES.startingLives) q.set('lives', String(r.startingLives));
  if (s.speed !== DEFAULT_SETTINGS.speed) q.set('speed', s.speed);
  if (s.seed !== null) q.set('seed', String(s.seed));
  return q.toString();
}

export const CPU_NAMES: readonly string[] = ['ミミ', 'ピョン太', 'ラビ子', 'しろまる'];

export function abilityList(r: RuleOptions): readonly Ability[] {
  return r.allowedAbilities;
}
