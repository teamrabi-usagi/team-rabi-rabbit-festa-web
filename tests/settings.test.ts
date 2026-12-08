import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, settingsFromQuery, settingsToQuery } from '../src/client/ui/settings.js';
import { DEFAULT_RULES } from '../src/shared/types.js';

describe('URLの設定', () => {
  it('何も指定しなければ既定値（ルールは文書の太字）', () => {
    const s = settingsFromQuery('');
    expect(s.rules).toEqual(DEFAULT_RULES);
    expect(s.cpuCount).toBe(DEFAULT_SETTINGS.cpuCount);
    expect(s.autostart).toBe(false);
  });

  it('オプションをURLから切り替えられる', () => {
    const s = settingsFromQuery('?cpus=4&specialInHand=1&festaMax=4&passDraw=none&cut8=weakest&abilities=kiri,wild&lives=3&speed=fast&seed=42&autostart=1');
    expect(s.cpuCount).toBe(4);
    expect(s.rules).toMatchObject({ specialInHand: true, festaMaxField: 4, passDraw: 'none', eightCutCard: 'weakest', allowedAbilities: ['kiri', 'wild'], startingLives: 3 });
    expect(s.speed).toBe('fast');
    expect(s.seed).toBe(42);
    expect(s.autostart).toBe(true);
  });

  it('不正な値は既定値に戻す', () => {
    const s = settingsFromQuery('?cpus=9&festaMax=2&passDraw=foo&lives=0');
    expect(s.cpuCount).toBe(DEFAULT_SETTINGS.cpuCount);
    expect(s.rules).toEqual(DEFAULT_RULES);
  });

  it('ラビット8もURLで切り替えられる。なくした festaRev は無視する', () => {
    const s = settingsFromQuery('?r8=7&r8straight=1&r8wild=0&r8wildTop=0&festaRev=normal');
    expect(s.rules).toMatchObject({ rabbitEightCount: 7, rabbitEightStraight: true, rabbitEightWild: false, rabbitEightWildTop: false });
    expect(s.rules).not.toHaveProperty('festaRevolution');
    expect(settingsFromQuery(`?${settingsToQuery(s)}`)).toEqual(s);
  });

  it('往復しても同じ設定になる', () => {
    const s = settingsFromQuery('?cpus=2&passDraw=swap&abilities=none&seed=5');
    expect(settingsFromQuery(`?${settingsToQuery(s)}`)).toEqual(s);
    expect(s.rules.allowedAbilities).toEqual([]);
  });
});
