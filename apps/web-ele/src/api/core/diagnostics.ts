import { requestClient } from '#/api/request';

/** 平台健康诊断。 */
export interface Diagnostics {
  cacheResources?: any[];
  clusters?: any[];
  findings?: DiagnosticsFinding[];
  license?: Record<string, any>;
  platform?: Record<string, any>;
  proxy?: Record<string, any>;
  proxyProbe?: Record<string, any>;
  timestamp?: string;
  webSocket?: Record<string, any>;
}

export interface DiagnosticsFinding {
  action?: { kind: string; params?: Record<string, any> };
  evidence?: Record<string, any>;
  id: string;
  severity: string;
}

/** 拉取平台健康诊断。 */
export function getDiagnostics() {
  return requestClient.get<Diagnostics>(
    '/api/health.kubuddy.cn/v4/diagnostics',
  );
}
