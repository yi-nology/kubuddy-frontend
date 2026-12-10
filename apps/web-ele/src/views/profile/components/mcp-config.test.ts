import { describe, expect, it } from 'vitest';

import { buildMcpConfig, groupedAgents, MCP_AGENTS } from './mcp-config';

const URL = 'https://kb.example.com/mcp';
const AK = 'ak1.sk1';
const AUTH = 'Bearer ak1.sk1';

function parse(agent: Parameters<typeof buildMcpConfig>[0]) {
  return JSON.parse(buildMcpConfig(agent, URL, AK));
}

describe('buildMcpConfig', () => {
  it('claude desktop / cursor / zed 等用裸 mcpServers（不带 type）', () => {
    for (const agent of [
      'claude-desktop',
      'cursor',
      'zed',
      'windsurf',
      'trae',
      'claude-code',
    ] as const) {
      expect(parse(agent).mcpServers.kubuddy).toEqual({
        url: URL,
        headers: { Authorization: AUTH },
      });
    }
  });

  it('vscode 用 servers + type=url', () => {
    expect(parse('vscode').servers.kubuddy).toEqual({
      type: 'url',
      url: URL,
      headers: { Authorization: AUTH },
    });
  });

  it('cline 用 type=streamableHttp，openclaw 用 transport=streamable-http', () => {
    expect(parse('cline').mcpServers.kubuddy).toEqual({
      type: 'streamableHttp',
      url: URL,
      headers: { Authorization: AUTH },
    });
    expect(parse('openclaw').mcpServers.kubuddy).toEqual({
      transport: 'streamable-http',
      url: URL,
      headers: { Authorization: AUTH },
    });
  });

  it('opencode 用 mcp + type=remote', () => {
    expect(parse('opencode').mcp.kubuddy).toEqual({
      type: 'remote',
      url: URL,
      headers: { Authorization: AUTH },
    });
  });

  it('yaml 三兄弟（continue / goose / hermes）都带端点与凭据', () => {
    for (const agent of ['continue', 'goose', 'hermes'] as const) {
      const text = buildMcpConfig(agent, URL, AK);
      expect(text).toContain(URL);
      expect(text).toContain(AUTH);
      expect(text.startsWith('mcp')).toBe(true);
    }
  });

  it('curl 是终端命令而非 JSON', () => {
    const text = buildMcpConfig('curl', URL, AK);
    expect(text.startsWith('curl -X POST')).toBe(true);
    expect(text).toContain(AUTH);
    expect(() => JSON.parse(text)).toThrow(/JSON|Unexpected/i);
  });

  it('14 个 Agent 全部产出带凭据的非空片段', () => {
    for (const agent of MCP_AGENTS) {
      const text = buildMcpConfig(agent.id, URL, AK);
      expect(text.length).toBeGreaterThan(0);
      expect(text).toContain(AUTH);
    }
  });

  it('分组覆盖全部 Agent，且每组非空', () => {
    const groups = groupedAgents();
    const total = groups.reduce((sum, g) => sum + g.items.length, 0);
    expect(total).toBe(MCP_AGENTS.length);
    expect(groups.every((g) => g.items.length > 0)).toBe(true);
  });

  it('未知 Agent 返回空串', () => {
    expect(buildMcpConfig('nope' as any, URL, AK)).toBe('');
  });
});
