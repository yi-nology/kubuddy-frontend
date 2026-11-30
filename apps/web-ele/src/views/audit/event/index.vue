<script setup lang="ts">
/**
 * 审计事件页（vben VxeGrid 版）。
 *
 * ⚠️ 后端返回的是 **Kuboard CRD 形态**（metadata/spec/status），不是扁平字段：
 *      spec.reqTime / spec.userName / spec.remoteIp / spec.scopeType /
 *      spec.apiGroup / spec.resource / spec.verb / spec.duration
 *      status.status
 *   按扁平字段取值会让整张表全是空单元格（行数对、内容全空 ⇒ 假绿）。
 *
 * 分页：后端 pageSize 上限 100，且真实 total 可能远大于单页能装下的行数
 *   ⇒ 必须服务端分页（total 取后端 total，翻页重新查询），对齐原版。
 *
 * 时间窗口：后端 audit-event **必填 startTime**，且按 startTime 所在月份查分表
 *   （kb_audit_event_YYYYMM）⇒ 默认窗口对齐原版「今天 00:00–23:59」。
 */
import { onMounted, ref } from 'vue';

import { useVbenVxeGrid } from '#/adapter/vxe-table';
import { listAuditEvents } from '#/api/core/audit';

defineOptions({ name: 'AuditEvent' });

const keyword = ref('');
const sessionId = ref('');
const userId = ref('');
const loading = ref(false);

const todayStart = new Date();
todayStart.setHours(0, 0, 0, 0);
const todayEnd = new Date();
todayEnd.setHours(23, 59, 59, 999);
const range = ref<[Date, Date]>([todayStart, todayEnd]);

/** 枚举文案对齐原版。 */
const verbText: Record<string, string> = {
  create: '创建',
  delete: '删除',
  get: '查看',
  list: '列表',
  update: '修改',
};
const scopeText: Record<string, string> = {
  cluster: '集群',
  kuboard: 'Kuboard',
  namespace: '名称空间',
};

const dash = (v: any) =>
  v === undefined || v === null || v === '' ? '--' : String(v);

/** CRD 形态 → 展示行。 */
function toRow(e: any) {
  const spec = e?.spec ?? {};
  const status = e?.status ?? {};
  return {
    client: dash(spec.clientName),
    cluster: dash(spec.clusterId),
    duration:
      spec.duration === null || spec.duration === undefined
        ? '--'
        : `${spec.duration}ms`,
    instance: dash(spec.instance),
    namespace: dash(spec.namespace),
    remoteIp: dash(spec.remoteIp),
    reqTime: dash(spec.reqTime),
    requestId: dash(spec.requestId),
    resourceGroup: spec.apiGroup === '' ? 'api' : dash(spec.apiGroup),
    resourceType: dash(spec.resource),
    scope: scopeText[spec.scopeType] ?? dash(spec.scopeType),
    status: dash(status.status),
    uid: dash(e?.metadata?.uid),
    userId: dash(spec.userId),
    userName: dash(spec.userName),
    verb: verbText[spec.verb] ?? dash(spec.verb),
  };
}

const [Grid, gridApi] = useVbenVxeGrid<Record<string, any>>({
  // 自己接管 pageChange ⇒ 服务端分页（适配层不做客户端切片）
  gridEvents: {
    pageChange: (params: any) => {
      load(
        Number(params?.currentPage ?? 1) || 1,
        Number(params?.pageSize ?? 20) || 20,
      );
    },
  },
  gridOptions: {
    columns: [
      { field: 'reqTime', title: '发起时间', width: 190 },
      { field: 'userName', title: '用户名', width: 120 },
      { field: 'userId', title: '用户 ID', width: 140 },
      { field: 'remoteIp', title: '客户端 IP', width: 130 },
      { field: 'scope', title: '作用域', width: 100 },
      { field: 'cluster', title: '集群', width: 140 },
      { field: 'namespace', title: '名称空间', width: 130 },
      { field: 'resourceGroup', title: '资源分组', width: 130 },
      { field: 'resourceType', title: '资源类型', width: 130 },
      { field: 'instance', title: 'ID/名称', width: 150 },
      { field: 'verb', title: '操作', width: 80 },
      { field: 'status', title: '状态码', width: 80 },
      { field: 'duration', title: '耗时', width: 90 },
      { field: 'requestId', title: '请求编号', width: 140 },
      { field: 'uid', title: '事件 ID', width: 130 },
      { field: 'client', title: '客户端', width: 100 },
    ],
    data: [],
    height: 'auto',
    pagerConfig: { pageSize: 20, pageSizes: [10, 20, 50, 100] },
  },
});

async function load(pageNum = 1, pageSize = 20) {
  loading.value = true;
  try {
    const res: any = await listAuditEvents({
      endTime: range.value?.[1]?.toISOString(),
      pageNum,
      pageSize,
      sessionId: sessionId.value.trim() || undefined,
      startTime: range.value?.[0]?.toISOString(),
      userId: userId.value.trim() || undefined,
    });
    const rows = (res?.list ?? []).map((item: any) => toRow(item));
    const kw = keyword.value.trim();
    // 关键字只作用于当前页（后端无按名过滤的入参），标题里已注明
    const data = kw
      ? rows.filter(
          (r: any) =>
            String(r.userName).includes(kw) ||
            String(r.instance).includes(kw) ||
            String(r.verb).includes(kw) ||
            String(r.resourceType).includes(kw),
        )
      : rows;
    gridApi.setGridOptions({
      data,
      // 服务端分页：currentPage 必须一起回传，否则分页器高亮还停在第 1 页
      pagerConfig: {
        currentPage: pageNum,
        pageSize,
        total: res?.total ?? data.length,
      },
    });
  } catch {
    gridApi.setGridOptions({
      data: [],
      pagerConfig: { currentPage: pageNum, pageSize, total: 0 },
    });
  } finally {
    loading.value = false;
  }
}

function onSearch() {
  load(1, 20);
}

function onReset() {
  keyword.value = '';
  sessionId.value = '';
  userId.value = '';
  load(1, 20);
}

onMounted(() => load(1, 20));
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="toolbar">
      <el-date-picker
        v-model="range"
        class="w-96"
        end-placeholder="结束时间"
        range-separator="至"
        start-placeholder="开始时间"
        type="datetimerange"
        @change="onSearch"
      />
      <el-input
        v-model="userId"
        class="w-48"
        clearable
        placeholder="用户 ID"
        @keyup.enter="onSearch"
      />
      <el-input
        v-model="sessionId"
        class="w-48"
        clearable
        placeholder="会话 ID"
        @keyup.enter="onSearch"
      />
      <el-input
        v-model="keyword"
        class="w-64"
        clearable
        placeholder="本页过滤：用户名 / 名称 / 操作"
        @keyup.enter="onSearch"
      />
      <el-button type="primary" @click="onSearch">查询</el-button>
      <el-button @click="onReset">重置</el-button>
    </div>
    <Grid />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.w-48 {
  width: 190px;
}

.w-64 {
  width: 260px;
}
</style>
