import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  clearLogs,
  createLogger,
  describeError,
  dumpLogs,
  getLogLevel,
  setLogLevel,
} from '../logger';

const log = createLogger('test');

describe('logger', () => {
  beforeEach(() => {
    clearLogs();
    setLogLevel('debug');
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearLogs();
    setLogLevel('debug');
  });

  it('按级别过滤输出，但缓冲始终记录', () => {
    setLogLevel('warn');
    log.debug('不会输出');
    log.info('也不会输出');
    log.warn('会输出');
    log.error('会输出');

    expect(console.debug).not.toHaveBeenCalled();
    expect(console.info).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledTimes(1);

    // 缓冲里四条都在，便于现场还原
    expect(dumpLogs()).toHaveLength(4);
  });

  it('输出带作用域前缀', () => {
    createLogger('api.request').warn('慢请求');
    expect(vi.mocked(console.warn).mock.calls[0]?.[0]).toBe(
      '[kb:api.request] 慢请求',
    );
  });

  it('脱敏敏感键名（大小写不敏感、含 set-cookie）', () => {
    log.error('请求失败', {
      config: {
        headers: {
          Authorization: 'Bearer abc.def',
          'Accept-Language': 'zh-CN',
          'set-cookie': 'sid=1',
        },
      },
      data: { password: 'p@ss', username: 'zhangyi' },
      token: 'raw-token',
      kubeconfig: 'apiVersion: v1',
    });

    const detail = dumpLogs()[0]?.detail as any;
    expect(detail.token).toBe('[REDACTED]');
    expect(detail.kubeconfig).toBe('[REDACTED]');
    expect(detail.config.headers.Authorization).toBe('[REDACTED]');
    expect(detail.config.headers['set-cookie']).toBe('[REDACTED]');
    expect(detail.data.password).toBe('[REDACTED]');
    // 非敏感字段保留原值
    expect(detail.data.username).toBe('zhangyi');
    expect(detail.config.headers['Accept-Language']).toBe('zh-CN');
  });

  it('脱敏覆盖 accessToken / refreshToken / idToken（驼峰）', () => {
    log.error('令牌', {
      accessToken: 'a.b.c',
      idToken: 'd.e.f',
      refreshToken: 'g.h.i',
    });
    const detail = dumpLogs()[0]?.detail as any;
    expect(detail.accessToken).toBe('[REDACTED]');
    expect(detail.refreshToken).toBe('[REDACTED]');
    expect(detail.idToken).toBe('[REDACTED]');
  });

  it('k8s Secret 的 data/stringData 整体脱敏（键名保留）', () => {
    log.error('对象', {
      kind: 'Secret',
      metadata: { name: 'db-cred' },
      data: { 'tls.crt': 'LS0tLS1CRUdJTi', foo: 'YmFy' },
      stringData: { 'config.yaml': 'password: p@ss' },
    });
    const detail = dumpLogs()[0]?.detail as any;
    expect(detail.data).toEqual({ 'tls.crt': '[REDACTED]', foo: '[REDACTED]' });
    expect(detail.stringData).toEqual({ 'config.yaml': '[REDACTED]' });
    // 非敏感元数据保留，便于定位是哪个 Secret
    expect(detail.metadata).toEqual({ name: 'db-cred' });
  });

  it('同一对象被两个兄弟字段引用不算循环（只在祖先链上判重）', () => {
    const shared = { id: 1 };
    log.info('共享引用', { first: shared, second: shared });
    const detail = dumpLogs()[0]?.detail as any;
    expect(detail.first).toEqual({ id: 1 });
    expect(detail.second).toEqual({ id: 1 });
  });

  it('循环引用不抛异常', () => {
    const node: any = { name: 'a' };
    node.self = node;
    expect(() => log.warn('环', node)).not.toThrow();
    const detail = dumpLogs()[0]?.detail as any;
    expect(detail.self).toBe('[Circular]');
  });

  it('超长字符串与超长数组被截断', () => {
    log.info('大对象', {
      big: 'x'.repeat(2000),
      list: Array.from({ length: 50 }, (_, i) => i),
    });
    const detail = dumpLogs()[0]?.detail as any;
    expect(detail.big.length).toBeLessThan(600);
    // 截到 500 字符 + 「…(+ 1500)」
    expect(detail.big).toContain('+ 1500');
    expect(detail.list).toHaveLength(21);
  });

  it('超过容量的旧日志被淘汰', () => {
    for (let i = 0; i < 260; i += 1) log.debug(`第 ${i} 条`);
    const records = dumpLogs();
    expect(records).toHaveLength(200);
    expect(records[0]?.message).toBe('第 60 条');
    expect(records[records.length - 1]?.message).toBe('第 259 条');
  });

  it('dump 返回副本，外部修改不影响缓冲', () => {
    log.info('原始');
    const snapshot = dumpLogs();
    const first = snapshot[0];
    if (first) first.message = '被篡改';
    expect(dumpLogs()[0]?.message).toBe('原始');
  });

  it('setLogLevel 可读写并可静默', () => {
    setLogLevel('silent');
    log.error('静默');
    expect(console.error).not.toHaveBeenCalled();
    expect(getLogLevel()).toBe('silent');
  });

  it('describeError 归一 Error / 字符串 / 未知值', () => {
    expect(describeError(new TypeError('boom'))).toEqual({
      message: 'boom',
      name: 'TypeError',
    });
    expect(describeError('挂了')).toEqual({ message: '挂了', name: 'string' });
    expect(describeError({ message: '后端原文' })).toEqual({
      message: '后端原文',
      name: 'unknown',
    });
  });
});
