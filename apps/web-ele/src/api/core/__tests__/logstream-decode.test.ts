import { describe, expect, it } from 'vitest';

import { createLogDecoder } from '#/api/core/logstream';

/**
 * #83：字符编码下拉必须真正参与解码 —— GBK 选择不再按 UTF-8 解码。
 */
describe('createLogDecoder · 字符编码（#83）', () => {
  it('缺省 / UTF-8 ⇒ 按 UTF-8 解码', () => {
    // '中文' 的 UTF-8 字节（用十进制避免 oxfmt/eslint 对十六进制大小写相反的要求）
    const utf = new Uint8Array([228, 184, 173, 230, 150, 135]);
    expect(createLogDecoder().decode(utf)).toBe('中文');
    expect(createLogDecoder('utf8').decode(utf)).toBe('中文');
  });

  it('gbk ⇒ 按 GBK 解码（同字节串在 UTF-8 下会变成替换符）', () => {
    const gbk = new Uint8Array([214, 208, 206, 196]); // '中文' 的 GBK 字节
    expect(createLogDecoder('GBK').decode(gbk)).toBe('中文');
  });

  it('未知编码名 ⇒ 退回 UTF-8（不抛异常）', () => {
    const utf = new Uint8Array([228, 184, 173]); // '中' 的 UTF-8 字节
    expect(createLogDecoder('no-such-encoding').decode(utf)).toBe('中');
  });
});
