/**
 * 极简 Markdown → HTML（只覆盖 README 常见语法）。
 *
 * 为什么要有它：Helm Chart 的 README 来自**外部仓库**（任何人可以往公共
 * repository 里推一个 Chart），所以渲染路径必须按「不可信输入」处理。
 * 本仓不引 markdown-it + DOMPurify（两个依赖只为渲染一个 README 不划算），
 * 改用**先全量转义、再生成白名单标签**的写法：
 *
 *   - 输入的 `& < > " '` 全部转义 ⇒ 用户内容里不可能有可执行的 HTML；
 *   - 标签只由本文件生成（h1-h6 / p / ul / ol / li / blockquote / hr / pre / code /
 *     strong / em / a / img），没有透传；
 *   - 链接协议白名单（http/https/mailto/ftp/tel），`javascript:` / `data:` 退化成 `#`。
 *
 * ⚠️ 转义**必须包含引号**：只转 `& < >` 时，`![x" onerror="alert(1)](u)`
 *    会被拼成 `<img alt="x" onerror="alert(1)" ...>` —— 标签是白名单的，
 *    但**属性**被注入，等价于 XSS。这是本模块与早期实现的关键差异。
 *
 * 已知差异（相对原版 markdown-it + DOMPurify）：表格、脚注等语法退化为纯文本。
 */

/** HTML 转义；引号是属性注入的唯一入口，必须一起转。 */
export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** 只放行明确的安全协议；其余（含 javascript:/data:）一律退化成 '#'。 */
export function safeUrl(url: string): string {
  return /^(?:https?:|mailto:|ftp:|tel:)/i.test(url) ? url : '#';
}

/**
 * 围栏代码块的占位行（独占一行）。
 *
 * 哨兵用 \u0000 是刻意的：普通文本不可能含该字符，不会被用户内容撞上。
 */
// eslint-disable-next-line no-control-regex -- 与 renderMarkdown 的写入点同一约定
const BLOCK_SENTINEL_LINE = /^\u0000BLOCK\d+\u0000$/;

export function renderMarkdown(md: string): string {
  if (!md) return '';
  const blocks: string[] = [];
  let src = escapeHtml(md).replaceAll('\r\n', '\n');

  // 围栏代码块先抽出来占位，避免内部被当作 markdown
  src = src.replaceAll(
    /```([a-zA-Z0-9]*)\n([\s\S]*?)```/g,
    (_m, _lang, code) => {
      blocks.push(`<pre><code>${code.replace(/\n$/, '')}</code></pre>`);
      return `\u0000BLOCK${blocks.length - 1}\u0000`;
    },
  );

  const inline = (t: string): string =>
    t
      .replaceAll(
        /!\[([^\]]*)\]\(([^)\s]+)\)/g,
        (_m, alt, url) => `<img alt="${alt}" src="${safeUrl(url)}" />`,
      )
      .replaceAll(
        /\[([^\]]+)\]\(([^)\s]+)\)/g,
        (_m, text, url) =>
          `<a href="${safeUrl(url)}" target="_blank" rel="noopener noreferrer">${text}</a>`,
      )
      .replaceAll(/`([^`]+)`/g, '<code>$1</code>')
      .replaceAll(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replaceAll(/\*([^*]+)\*/g, '<em>$1</em>');

  const lines = src.split('\n');
  const out: string[] = [];
  let listType: '' | 'ol' | 'ul' = '';
  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = '';
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(line);
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (heading) {
      closeList();
      const level = (heading[1] ?? '1').length;
      out.push(`<h${level}>${inline(heading[2] ?? '')}</h${level}>`);
    } else if (ordered) {
      if (listType !== 'ol') {
        closeList();
        out.push('<ol>');
        listType = 'ol';
      }
      out.push(`<li>${inline(ordered[1] ?? '')}</li>`);
    } else if (bullet) {
      if (listType !== 'ul') {
        closeList();
        out.push('<ul>');
        listType = 'ul';
      }
      out.push(`<li>${inline(bullet[1] ?? '')}</li>`);
    } else if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      closeList();
      out.push('<hr />');
    } else if (/^\s*>\s?(.*)$/.test(line)) {
      closeList();
      out.push(
        `<blockquote>${inline(line.replace(/^\s*>\s?/, ''))}</blockquote>`,
      );
    } else if (line.trim() === '') {
      closeList();
    } else if (BLOCK_SENTINEL_LINE.test(line)) {
      // 占位符独占一行 ⇒ 直接作为块级节点输出。
      // ⚠️ 不能落到下面的 <p> 分支：<p><pre> 是非法嵌套，浏览器会强行闭合 <p>，
      //    DOM 结构与生成的 HTML 不一致（历史实现就踩了这个）。
      closeList();
      out.push(line);
    } else {
      closeList();
      out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();

  const html = out.join('\n');
  return html.replaceAll(
    // eslint-disable-next-line no-control-regex -- 哨兵用 \u0000 是刻意选的控制字符（与上方写入点同一约定）
    /\u0000BLOCK(\d+)\u0000/g,
    (_m, i) => blocks[Number(i)] ?? '',
  );
}
