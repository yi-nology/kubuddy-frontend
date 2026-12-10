/**
 * MCP 客户端配置片段生成（对应原版访问密钥页的「复制 MCP 配置」）。
 *
 * 判据：原版 `index-B45zRMUi.js` 的 MCP 配置弹窗 —— 14 个 Agent 分 5 组
 * （desktop / ide / extension / cli / tool），每个 Agent 的字段名不同，
 * 但 url 与 headers 语义一致：
 *   - 桌面与多数 IDE：`{ mcpServers: { <name>: { url, headers } } }`
 *   - VS Code：`{ servers: { <name>: { type: "url", url, headers } } }`
 *   - Cline：`type: "streamableHttp"`；OpenClaw：`transport: "streamable-http"`
 *   - opencode：`{ mcp: { <name>: { type: "remote", url, headers } } }`
 *   - Continue / Goose / Hermes：YAML（字段名各不相同）
 *   - curl：可直接粘贴到终端的一条初始化请求
 *
 * 认证固定 `Authorization: Bearer <编号>.<密钥>` —— MCP 端点只认这种 AK 形式，不认 JWT。
 *
 * 服务名用品牌名 `kubuddy`（上游写的是 `kuboard`）：它只是客户端配置里的键名，
 * 不参与协议断言。
 */

export type McpAgentId =
  | 'claude-code'
  | 'claude-desktop'
  | 'cline'
  | 'continue'
  | 'curl'
  | 'cursor'
  | 'goose'
  | 'hermes'
  | 'openclaw'
  | 'opencode'
  | 'trae'
  | 'vscode'
  | 'windsurf'
  | 'zed';

export type McpAgentGroup = 'cli' | 'desktop' | 'extension' | 'ide' | 'tool';

export interface McpAgent {
  /** 官方文档（curl 没有）。 */
  docUrl: string;
  /** 分组：下拉框按组分节。 */
  group: McpAgentGroup;
  id: McpAgentId;
  label: string;
  /** 配置该放哪：原版的「Save to …」提示。 */
  path: string;
}

/** 服务名（出现在客户端配置里的 key）。 */
export const MCP_SERVER_NAME = 'kubuddy';

/** 分组顺序与文案（对齐原版 groupDesktop/groupId/…）。 */
export const MCP_AGENT_GROUPS: { group: McpAgentGroup; label: string }[] = [
  { group: 'desktop', label: '桌面端' },
  { group: 'ide', label: 'IDE' },
  { group: 'extension', label: '编辑器插件' },
  { group: 'cli', label: '命令行' },
  { group: 'tool', label: '工具' },
];

export const MCP_AGENTS: McpAgent[] = [
  {
    id: 'claude-desktop',
    label: 'Claude Desktop',
    path: '保存到 claude_desktop_config.json',
    docUrl: 'https://modelcontextprotocol.io/quickstart/user',
    group: 'desktop',
  },
  {
    id: 'cursor',
    label: 'Cursor',
    path: '保存到 .cursor/mcp.json',
    docUrl: 'https://docs.cursor.com/context/model-context-protocol',
    group: 'ide',
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    path: '保存到 .windsurf/mcp_config.json',
    docUrl:
      'https://docs.devin.ai/desktop/cascade/mcp#model-context-protocol-mcp',
    group: 'ide',
  },
  {
    id: 'zed',
    label: 'Zed',
    path: '保存到 ~/.config/zed/mcp.json',
    docUrl: 'https://zed.dev/docs/mcp',
    group: 'ide',
  },
  {
    id: 'vscode',
    label: 'VS Code',
    path: '保存到 .vscode/mcp.json',
    docUrl: 'https://code.visualstudio.com/docs/copilot/chat/mcp-servers',
    group: 'ide',
  },
  {
    id: 'trae',
    label: 'Trae',
    path: '保存到 .trae/mcp.json',
    docUrl: 'https://docs.trae.cn/ide_add-mcp-servers',
    group: 'ide',
  },
  {
    id: 'cline',
    label: 'Cline',
    path: '保存到 VS Code settings.json',
    docUrl: 'https://github.com/cline/cline/wiki/MCP-Server-Configuration',
    group: 'extension',
  },
  {
    id: 'continue',
    label: 'Continue',
    path: '保存到 ~/.continue/config.json',
    docUrl: 'https://docs.continue.dev/customize/mcp',
    group: 'extension',
  },
  {
    id: 'opencode',
    label: 'opencode',
    path: '保存到 opencode.jsonc',
    docUrl: 'https://opencode.ai/docs/zh-cn/mcp-servers/',
    group: 'cli',
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    path: '保存到 ~/.claude/settings.json',
    docUrl: 'https://docs.anthropic.com/en/docs/claude-code/mcp',
    group: 'cli',
  },
  {
    id: 'goose',
    label: 'Goose',
    path: '保存到 ~/.config/goose/config.yaml',
    docUrl: 'https://block.github.io/goose/v1/mcp/remote-servers',
    group: 'cli',
  },
  {
    id: 'openclaw',
    label: 'OpenClaw',
    path: '保存到 openclaw.json',
    docUrl: 'https://docs.openclaw.ai/tools/mcp/',
    group: 'cli',
  },
  {
    id: 'hermes',
    label: 'Hermes Agent',
    path: '保存到 hermes_config.yaml',
    docUrl:
      'https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp',
    group: 'cli',
  },
  {
    id: 'curl',
    label: 'curl',
    path: '在终端里直接运行',
    docUrl: '',
    group: 'tool',
  },
];

/** 按分组切好的 Agent（空组自动丢弃）。 */
export function groupedAgents(): {
  group: McpAgentGroup;
  items: McpAgent[];
  label: string;
}[] {
  return MCP_AGENT_GROUPS.map((g) => ({
    group: g.group,
    label: g.label,
    items: MCP_AGENTS.filter((a) => a.group === g.group),
  })).filter((g) => g.items.length > 0);
}

/** 生成可直接粘贴到客户端的配置文本；未知 Agent 返回空串。 */
export function buildMcpConfig(
  agent: McpAgentId,
  url: string,
  accessKey: string,
): string {
  const auth = `Bearer ${accessKey}`;
  const headers = { Authorization: auth };
  const plain = JSON.stringify(
    { mcpServers: { [MCP_SERVER_NAME]: { url, headers } } },
    null,
    2,
  );

  switch (agent) {
    case 'claude-code':
    case 'claude-desktop':
    case 'cursor':
    case 'trae':
    case 'windsurf':
    case 'zed': {
      return plain;
    }
    case 'cline': {
      return JSON.stringify(
        {
          mcpServers: {
            [MCP_SERVER_NAME]: { type: 'streamableHttp', url, headers },
          },
        },
        null,
        2,
      );
    }
    case 'continue': {
      return [
        'mcpServers:',
        `  - name: ${MCP_SERVER_NAME}`,
        '    type: streamableHttp',
        `    url: "${url}"`,
        '    headers:',
        `      Authorization: "${auth}"`,
      ].join('\n');
    }
    case 'curl': {
      return [
        `curl -X POST "${url}" \\`,
        '  -H "Content-Type: application/json" \\',
        '  -H "Accept: application/json, text/event-stream" \\',
        `  -H "Authorization: ${auth}" \\`,
        `  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1.0.0"}}}'`,
      ].join('\n');
    }
    case 'goose': {
      return [
        'mcp_servers:',
        `  ${MCP_SERVER_NAME}:`,
        '    type: "streamable_http"',
        `    uri: "${url}"`,
        '    headers:',
        `      Authorization: "${auth}"`,
      ].join('\n');
    }
    case 'hermes': {
      return [
        'mcp_servers:',
        `  ${MCP_SERVER_NAME}:`,
        `    url: "${url}"`,
        '    headers:',
        `      Authorization: "${auth}"`,
      ].join('\n');
    }
    case 'openclaw': {
      return JSON.stringify(
        {
          mcpServers: {
            [MCP_SERVER_NAME]: { transport: 'streamable-http', url, headers },
          },
        },
        null,
        2,
      );
    }
    case 'opencode': {
      return JSON.stringify(
        { mcp: { [MCP_SERVER_NAME]: { type: 'remote', url, headers } } },
        null,
        2,
      );
    }
    case 'vscode': {
      return JSON.stringify(
        { servers: { [MCP_SERVER_NAME]: { type: 'url', url, headers } } },
        null,
        2,
      );
    }
    default: {
      return '';
    }
  }
}
