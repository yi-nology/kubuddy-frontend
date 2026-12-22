import type { HelmEvent, HelmSubmitResponse } from '#/api/core/helm';

export type ReleaseAction = 'install' | 'rollback' | 'uninstall' | 'upgrade';

export function releaseSessionRoute(
  clusterId: string,
  namespace: string,
  name: string,
  action: ReleaseAction,
  response: HelmSubmitResponse,
) {
  const path = `/helm/releases/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/view`;
  const sessionId = response?.sessionId;
  return { path, query: sessionId ? { action, sessionId } : {} };
}

export function releaseOutcome(event: HelmEvent, type: string) {
  const state = event.type || type;
  if (state === 'error') return '会话不可用';
  if (state === 'CANCELED') return '操作已取消';
  if (state === 'FAILED') return '操作失败';
  if (state === 'COMPLETED') return event.exitCode ? '操作失败' : '操作成功';
  return event.terminated ? '操作已结束' : '';
}
