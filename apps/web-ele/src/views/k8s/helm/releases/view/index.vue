<script setup lang="ts">
/**
 * Helm Release 详情（菜单路由 /helm/releases/:clusterId/:namespace/:name/view）。
 *
 * 取数：
 *   · 详情    GET  /api/helm.kuboard.cn/v4/{clusterId}/namespaces/{ns}/releases/{name}
 *   · 资源    GET  .../releases/{name}/managed-resources
 *   · 版本    GET  .../releases/{name}/revisions
 *   · 清单/说明/配置
 *            GET  .../releases/{name}/revisions/{revision}/manifest|notes|values
 *   · 事件    SSE  .../releases/{name}/events?sessionId=...
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listClusters } from '#/api/core/cluster';
import {
  getManagedResources,
  getRelease,
  getReleaseManifest,
  getReleaseNotes,
  getReleaseValues,
  listRevisions,
  streamReleaseEvents,
  uninstallRelease,
} from '#/api/core/helm';

defineOptions({ name: 'HelmReleaseView' });

const route = useRoute();
const router = useRouter();

const clusterId = computed(() => String(route.params.clusterId ?? ''));
const namespace = computed(() => String(route.params.namespace ?? ''));
const releaseName = computed(() => String(route.params.name ?? ''));

const detail = ref<any>({});
const clusterName = ref('');
const loading = ref(false);
const uninstalling = ref(false);

const [ResourceGrid, resourceGridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'kind', title: '类型', width: 150 },
      { field: 'name', title: '名称', width: 240 },
      { field: 'namespace', title: '命名空间', width: 150 },
      { field: 'status', title: '状态', width: 120 },
      { field: 'ready', title: '就绪', width: 100 },
      { field: 'message', title: '信息', minWidth: 220 },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

const [RevisionGrid, revisionGridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'revision', title: '修订号', width: 90 },
      { field: 'updated', title: '更新时间', width: 220 },
      { field: 'status', title: '状态', width: 110 },
      { field: 'chart', title: 'Chart', width: 200 },
      { field: 'description', title: '描述', minWidth: 200 },
      {
        field: 'action',
        slots: { default: 'action' },
        title: '操作',
        width: 220,
      },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

const [EventGrid, eventGridApi] = useVbenVxeGrid<Record<string, any>>({
  gridOptions: {
    columns: [
      { field: 'time', title: '时间', width: 200 },
      { field: 'type', title: '类型', width: 120 },
      { field: 'action', title: '操作', width: 110 },
      { field: 'exitCode', title: '退出码', width: 90 },
      { field: 'message', title: '消息', minWidth: 320 },
    ],
    data: [],
    height: 'auto',
  },
});

/** 事件流：会话 id（从路由 query 取，或手工填写）。 */
const sessionId = ref(String(route.query.sessionId ?? ''));
const eventRows = ref<Record<string, any>[]>([]);
const connected = ref(false);
let stopStream: (() => void) | null = null;

const dialogVisible = ref(false);
const dialogTitle = ref('');
const dialogContent = ref('');

async function loadClusterName() {
  if (!clusterId.value) return;
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 1000 });
    const list = res?.list ?? [];
    const hit = list.find((c: any) => c?.metadata?.uid === clusterId.value);
    clusterName.value = hit?.metadata?.name ?? clusterId.value;
  } catch {
    clusterName.value = clusterId.value;
  }
}

async function loadDetail() {
  loading.value = true;
  try {
    detail.value = (await getRelease(
      clusterId.value,
      namespace.value,
      releaseName.value,
    )) as any;
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载 Release 详情失败');
  } finally {
    loading.value = false;
  }
}

async function loadResources() {
  try {
    const list = await getManagedResources(
      clusterId.value,
      namespace.value,
      releaseName.value,
    );
    resourceGridApi.setGridOptions({
      data: (list ?? []).map((item: any) => ({
        kind: item.kind ?? '',
        message: item.message ?? (item.missing ? '资源已不存在' : ''),
        name: item.name ?? '',
        namespace: item.namespace ?? '',
        ready: `${item.readyReplicas ?? 0}/${item.replicas ?? 0}`,
        status: item.status ?? '',
      })),
    });
  } catch {
    resourceGridApi.setGridOptions({ data: [] });
  }
}

async function loadRevisions() {
  try {
    const list = await listRevisions(
      clusterId.value,
      namespace.value,
      releaseName.value,
    );
    revisionGridApi.setGridOptions({
      data: (list ?? []).map((item: any) => ({
        chart: item.chart ?? '',
        description: item.description ?? '',
        revision: item.revision ?? 0,
        status: item.status ?? '',
        updated: item.updated ?? '',
      })),
    });
  } catch {
    revisionGridApi.setGridOptions({ data: [] });
  }
}

/** 打开某个修订号的内容（清单 / 说明 / 配置）。 */
async function openRevisionContent(
  row: any,
  kind: 'manifest' | 'notes' | 'values',
) {
  const revision = Number(row?.revision ?? 0);
  const titleMap = { manifest: '清单', notes: '说明', values: '配置' };
  try {
    let text = '';
    if (kind === 'manifest') {
      text = await getReleaseManifest(
        clusterId.value,
        namespace.value,
        releaseName.value,
        revision,
      );
    } else if (kind === 'notes') {
      text = await getReleaseNotes(
        clusterId.value,
        namespace.value,
        releaseName.value,
        revision,
      );
    } else {
      text = await getReleaseValues(
        clusterId.value,
        namespace.value,
        releaseName.value,
        revision,
      );
    }
    dialogTitle.value = `修订 ${revision} · ${titleMap[kind]}`;
    dialogContent.value = text ?? '';
    dialogVisible.value = true;
  } catch (error: any) {
    ElMessage.error(error?.message ?? `加载${titleMap[kind]}失败`);
  }
}

function disconnect() {
  stopStream?.();
  stopStream = null;
  connected.value = false;
}

/** 连接操作事件流（SSE）。 */
function connectEvents() {
  if (!sessionId.value) {
    ElMessage.warning('请填写会话 ID');
    return;
  }
  disconnect();
  eventRows.value = [];
  eventGridApi.setGridOptions({ data: [] });
  stopStream = streamReleaseEvents(
    clusterId.value,
    namespace.value,
    releaseName.value,
    sessionId.value,
    {
      onEnd: () => {
        connected.value = false;
      },
      onError: (error: any) => {
        connected.value = false;
        ElMessage.error(error?.message ?? '事件流连接失败');
      },
      onEvent: (event: any) => {
        eventRows.value = [
          ...eventRows.value,
          {
            action: event.action ?? '',
            exitCode: event.exitCode ?? '',
            message: event.logLine ?? '',
            time: new Date().toLocaleString(),
            type: event.type ?? '',
          },
        ];
        eventGridApi.setGridOptions({ data: eventRows.value });
      },
    },
  );
  connected.value = true;
}

async function onUninstall() {
  try {
    await ElMessageBox.confirm(
      `确认卸载 Release ${releaseName.value}（命名空间 ${namespace.value}）？`,
      '卸载确认',
      { confirmButtonText: '卸载', type: 'warning' },
    );
  } catch {
    return;
  }
  uninstalling.value = true;
  try {
    const res: any = await uninstallRelease(
      clusterId.value,
      namespace.value,
      releaseName.value,
    );
    ElMessage.success(
      `卸载已提交${res?.sessionId ? `（会话 ${res.sessionId}）` : ''}`,
    );
    router.push('/helm/releases/list');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '卸载失败');
  } finally {
    uninstalling.value = false;
  }
}

onMounted(async () => {
  await loadClusterName();
  await loadDetail();
  await loadResources();
  await loadRevisions();
  if (sessionId.value) connectEvents();
});

onUnmounted(() => {
  disconnect();
});
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="breadcrumb">
      <span>{{ clusterName || clusterId }}</span>
      <span class="sep">/</span>
      <span>{{ namespace }}</span>
      <span class="sep">/</span>
      <span>{{ releaseName }}</span>
    </div>

    <div class="head">
      <h3 class="title">Release 详情</h3>
      <div class="actions">
        <el-button
          type="primary"
          @click="
            router.push(
              `/helm/releases/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(releaseName)}/upgrade`,
            )
          "
        >
          升级
        </el-button>
        <el-button
          @click="
            router.push(
              `/helm/releases/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(releaseName)}/rollback`,
            )
          "
        >
          回滚
        </el-button>
        <el-button
          @click="
            router.push(
              `/helm/events/${encodeURIComponent(clusterId)}/${encodeURIComponent(namespace)}/${encodeURIComponent(releaseName)}`,
            )
          "
        >
          操作事件
        </el-button>
        <el-button
          :loading="uninstalling"
          type="danger"
          plain
          @click="onUninstall"
        >
          卸载
        </el-button>
      </div>
    </div>

    <el-descriptions :column="3" border class="info">
      <el-descriptions-item label="集群">
        {{ clusterName || clusterId }}
      </el-descriptions-item>
      <el-descriptions-item label="命名空间">
        {{ namespace }}
      </el-descriptions-item>
      <el-descriptions-item label="名称">
        {{ detail?.name ?? releaseName }}
      </el-descriptions-item>
      <el-descriptions-item label="Chart">
        {{ detail?.chart ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="Chart 版本">
        {{ detail?.chartVersion ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="应用版本">
        {{ detail?.appVersion ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="修订号">
        {{ detail?.revision ?? 0 }}
      </el-descriptions-item>
      <el-descriptions-item label="状态">
        {{ detail?.status ?? '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="更新时间">
        {{ detail?.updated ?? '-' }}
      </el-descriptions-item>
    </el-descriptions>

    <el-tabs class="tabs">
      <el-tab-pane label="K8S 资源">
        <ResourceGrid />
      </el-tab-pane>

      <el-tab-pane label="版本历史">
        <RevisionGrid>
          <template #action="{ row }">
            <a
              class="row-action"
              @click.stop="openRevisionContent(row, 'manifest')"
            >
              清单
            </a>
            <a
              class="row-action"
              @click.stop="openRevisionContent(row, 'notes')"
            >
              说明
            </a>
            <a
              class="row-action"
              @click.stop="openRevisionContent(row, 'values')"
            >
              配置
            </a>
          </template>
        </RevisionGrid>
      </el-tab-pane>

      <el-tab-pane label="操作事件">
        <div class="event-bar">
          <el-input
            v-model="sessionId"
            class="w-64"
            placeholder="请输入会话 ID（提交操作后返回）"
          />
          <el-button type="primary" @click="connectEvents">连接</el-button>
          <el-button @click="disconnect">断开</el-button>
          <el-tag :type="connected ? 'success' : 'info'">
            {{ connected ? '已连接' : '未连接' }}
          </el-tag>
        </div>
        <EventGrid />
      </el-tab-pane>
    </el-tabs>

    <el-dialog v-model="dialogVisible" :title="dialogTitle" width="70%">
      <pre class="code">{{ dialogContent }}</pre>
    </el-dialog>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.breadcrumb {
  display: flex;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.sep {
  margin: 0 4px;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.title {
  margin: 0;
}

.actions {
  display: flex;
  gap: 8px;
}

.info {
  margin-bottom: 12px;
}

.tabs {
  background: var(--el-bg-color);
}

.event-bar {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 10px;
}

.w-64 {
  width: 360px;
}

.row-action {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;
}

.code {
  max-height: 60vh;
  padding: 12px;
  overflow: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}
</style>
