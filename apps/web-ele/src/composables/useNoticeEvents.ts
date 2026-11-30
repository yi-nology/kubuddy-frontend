import { computed, onMounted, onUnmounted, ref } from 'vue';

import { listClusterCache, unwrapList } from '#/api/core/cluster';
import { requestClient } from '#/api/request';

export interface NoticeTodo {
  description: string;
  type: string;
}

export interface NoticeEvent {
  clusterName: string;
  kind: string;
  message: string;
  name: string;
  namespace: string;
  reason: string;
  time: string;
}

/** 相对时间（事件列表用）。 */
function relTime(raw: string): string {
  if (!raw) return '';
  const t = new Date(raw).getTime();
  if (!Number.isFinite(t)) return raw;
  const diff = Math.max(0, Date.now() - t);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return '刚刚';
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  return `${Math.floor(hour / 24)} 天前`;
}

/**
 * 通知浮层数据源（事件 + 待办）。
 *
 * 语义沿用原版：
 *  - 事件：30s 轮询 cluster-cache 的 Warning 事件，会话内**累积合并**（滚动窗口 20 条）；
 *  - 待办：login-todo-list；待办里出现 modifyPassword / bindMfa ⇒
 *    **自动展开通知浮层并切到「待办」页签**（原版 index-B2288723.js 的行为）。
 */
export function useNoticeEvents() {
  const noticeEvents = ref<NoticeEvent[]>([]);
  const todos = ref<NoticeTodo[]>([]);
  /** 浮层是否展开。 */
  const noticeOpen = ref(false);
  /** 当前页签。 */
  const noticeTab = ref<'events' | 'todos'>('events');

  const todoCount = computed(() => todos.value.length);
  const eventCount = computed(() => noticeEvents.value.length);

  async function loadNoticeEvents() {
    try {
      const res: any = await listClusterCache({
        apiGroup: '',
        column1: 'Warning',
        namespaced: 'true',
        orderBy: 'creationTimestamp',
        pageSize: 50,
        resource: 'events',
      });
      const incoming = unwrapList(res)
        .filter((it: any) => it?.data?.type !== 'Normal')
        .map((it: any) => {
          const d = it?.data ?? {};
          const meta = d?.metadata ?? {};
          const involved = d?.involvedObject ?? {};
          return {
            clusterName: it?.clusterName ?? '',
            kind: involved?.kind || d?.kind || '',
            message: d?.message || '',
            name: involved?.name || meta?.name || '',
            namespace: meta?.namespace || '',
            reason: d?.reason || '',
            time: relTime(d?.lastTimestamp || meta?.creationTimestamp || ''),
          } satisfies NoticeEvent;
        })
        .filter((e: NoticeEvent) => e.kind || e.reason);

      // 累积合并：去重后新事件在前，滚动窗口 20 条
      const seen = new Set(
        incoming.map(
          (e: NoticeEvent) =>
            `${e.kind}|${e.clusterName}|${e.namespace}|${e.name}|${e.message}`,
        ),
      );
      const kept = noticeEvents.value.filter(
        (e: NoticeEvent) =>
          !seen.has(
            `${e.kind}|${e.clusterName}|${e.namespace}|${e.name}|${e.message}`,
          ),
      );
      noticeEvents.value = [...incoming, ...kept].slice(0, 20);
    } catch {
      // 拉取失败保留现有列表（累积不因单次失败清空）
    }
  }

  async function loadTodos() {
    try {
      const res: any = await requestClient.get<any>(
        '/api/login.kubuddy.cn/v4/login-todo-list',
      );
      const list: NoticeTodo[] = Array.isArray(res)
        ? res
        : (res?.list ?? res?.data ?? []);
      todos.value = list;
      if (
        list.some((t) => t?.type === 'modifyPassword' || t?.type === 'bindMfa')
      ) {
        noticeOpen.value = true;
        noticeTab.value = 'todos';
      }
    } catch {
      todos.value = [];
    }
  }

  let timer: null | ReturnType<typeof setInterval> = null;

  onMounted(() => {
    loadNoticeEvents();
    loadTodos();
    timer = setInterval(loadNoticeEvents, 30_000);
  });

  onUnmounted(() => {
    if (timer) clearInterval(timer);
  });

  return {
    eventCount,
    loadNoticeEvents,
    loadTodos,
    noticeEvents,
    noticeOpen,
    noticeTab,
    todoCount,
    todos,
  };
}
