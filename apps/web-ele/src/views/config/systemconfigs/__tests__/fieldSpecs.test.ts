import { describe, expect, it } from 'vitest';

import { CONFIG_FIELD_SPECS } from '../components/fieldSpecs';

describe('系统设置字段规格（#99/#100）', () => {
  it('oidcAllowedOrigins 用 string-list（写回 string[]）', () => {
    const spec = CONFIG_FIELD_SPECS.ConfigLogin?.find(
      (f) => f.key === 'oidcAllowedOrigins',
    );
    expect(spec?.kind).toBe('string-list');
  });

  it('不再展示后端不存在的 oidcBackchannelLogoutUrl', () => {
    const keys = (CONFIG_FIELD_SPECS.ConfigLogin ?? []).map((f) => f.key);
    expect(keys).not.toContain('oidcBackchannelLogoutUrl');
  });

  it('configBranding 主题字段都在 terminalTheme 下', () => {
    const keys = (CONFIG_FIELD_SPECS.ConfigBranding ?? []).map((f) => f.key);
    for (const key of [
      'fontSize',
      'lineHeight',
      'terminalTailLines',
      'themeType',
      'themeName',
    ]) {
      expect(keys).not.toContain(key);
      expect(keys).toContain(`terminalTheme.${key}`);
    }
  });
});
