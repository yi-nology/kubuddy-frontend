import { describe, expect, it } from 'vitest';

import { escapeHtml, renderMarkdown, safeUrl } from '../markdown-lite';

describe('escapeHtml', () => {
  it('转义 HTML 元字符与引号', () => {
    expect(escapeHtml('<a href="x">')).toBe('&lt;a href=&quot;x&quot;&gt;');
    expect(escapeHtml("it's")).toBe('it&#39;s');
  });
});

describe('safeUrl', () => {
  it('放行常见协议', () => {
    for (const url of [
      'https://example.com/a.png',
      'http://example.com',
      'mailto:a@b.c',
      'ftp://example.com',
      'tel:12345',
    ]) {
      expect(safeUrl(url)).toBe(url);
    }
  });

  it('拦下 javascript:/data: 等危险协议', () => {
    for (const url of [
      'javascript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD4=',
      'vbscript:msgbox',
      '//evil.example.com/x',
    ]) {
      expect(safeUrl(url)).toBe('#');
    }
  });
});

describe('renderMarkdown', () => {
  it('用户 HTML 不会被执行（标签被转义）', () => {
    const html = renderMarkdown('<script>alert(1)</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('图片 alt / 链接文本无法闭合属性（引号已转义）', () => {
    const html = renderMarkdown('![x" onerror="alert(1)](https://a.b/c.png)');
    // 关键判定：不存在能开启新属性的裸引号
    expect(html).not.toContain('onerror="');
    expect(html).toContain('&quot;');
    // 仍然是一次合法的 img 标签
    expect(html.startsWith('<p><img alt="')).toBe(true);
  });

  it('链接协议被白名单约束', () => {
    expect(renderMarkdown('[点我](javascript:alert(1))')).toContain('href="#"');
    expect(renderMarkdown('[点我](https://ok.example.com)')).toContain(
      'href="https://ok.example.com"',
    );
  });

  it('基础语法仍正常渲染', () => {
    expect(renderMarkdown('# 标题')).toBe('<h1>标题</h1>');
    expect(renderMarkdown('**粗** 与 *斜*')).toBe(
      '<p><strong>粗</strong> 与 <em>斜</em></p>',
    );
    expect(renderMarkdown('- a\n- b')).toBe(
      '<ul>\n<li>a</li>\n<li>b</li>\n</ul>',
    );
  });

  it('围栏代码块原样保留且不被当作 markdown', () => {
    const html = renderMarkdown(
      '\u0060\u0060\u0060\n# not a heading\n\u0060\u0060\u0060',
    );
    expect(html).toBe('<pre><code># not a heading</code></pre>');
  });

  it('空输入返回空串', () => {
    expect(renderMarkdown('')).toBe('');
  });
});
