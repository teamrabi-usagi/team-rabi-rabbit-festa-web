import { beforeEach } from 'vitest';
import type { RuleOptions } from '../src/shared/types.js';
import { DEFAULT_RULES } from '../src/shared/types.js';
import { setDeckLayout } from '../src/shared/rules/cards.js';

/**
 * 旧既定のカード構成 'rare-strong'（数字1〜13・★が大きいほど強い）で書いたテスト用。
 * これを読み込んだテストファイルは、読み込んだ時点と各テストの前にカード構成を rare-strong にする。
 * 既定の 'small-strong'（0が最強）のテストは smallStrong.test.ts などにある。
 */
export const RS_RULES: RuleOptions = { ...DEFAULT_RULES, deckLayout: 'rare-strong' };

setDeckLayout('rare-strong');
beforeEach(() => setDeckLayout('rare-strong'));
