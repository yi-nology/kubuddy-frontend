<script setup lang="ts">
/**
 * 调整镜像版本（ISSUE-093 修复）。
 *
 * 原版真相源：/assets/js/index-RBWEiq0q.js（v4.3.3.0 前端 chunk，8641B）
 *   · 菜单节点 name=ModifyK8sVersion、meta.title=「调整镜像版本 / Modify Image Tag」；
 *   · 表单：集群名 / 类型（Deployment·StatefulSet·DaemonSet）/ 命名空间 / 搜索；
 *   · 列表：经 k8s 代理列 workload（apps/v1），列＝类型/名称/创建时间/副本数/镜像 tag；
 *   · 每行可改**容器与 initContainer 的镜像 tag**（可改副本数 1..50）；
 *   · 「执行变更」＝把改过的 workload 逐个 PUT（K8sMethodEnum.put）。
 *
 * ⚠️ 此前复刻该路由做的是「平台版本信息」页，还去调原版**不存在**的
 *    /api/health.kubuddy.cn/v4/health ⇒ 菜单名与页面内容对不上（见台账 ISSUE-093）。
 */
import { computed, onMounted, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { k8sList, k8sNamespaces, k8sUpdate } from '#/api/core/k8s';
import { useClusterStore } from '#/store/cluster';

defineOptions({ name: 'ModifyVersion' });

const clusterStore = useClusterStore();

/** 可调整的工作负载类型（与原版下拉一致）。 */
const RESOURCE_TYPES = [
  { label: 'Deployment', value: 'deployments' },
  { label: 'StatefulSet', value: 'statefulsets' },
  { label: 'DaemonSet', value: 'daemonsets' },
];

const form = ref({ clusterId: '', resource: '', namespace: '' });
const namespaces = ref<{ name: string }[]>([]);
const rows = ref<any[]>([]);
const loading = ref(false);
const applying = ref(false);

const clusters = computed(() => clusterStore.clusters);

/** 待调整的工作负载数量（原版表头「N 个工作负载待调整」）。 */
const modifiedCount = computed(
  () => rows.value.filter((r) => r.imageModified === true).length,
);

/**
 * 拆镜像串：image=version（原版 h()）。
 *  3 段（host:repo:tag）⇒ image=host:repo；1 段 ⇒ version=latest。
 */
function parseImage(image: string) {
  const parts = String(image ?? '').split(':');
  let base = parts[0] ?? '';
  if (parts.length === 3) base = `${parts[0]}:${parts[1]}`;
  const lastPart = parts[parts.length - 1];
  const tag =
    parts.length === 1 || lastPart === undefined ? 'latest' : lastPart;
  return { base, tag };
}

/**
 * 记录原镜像（原版 q()：imageVersionOld）。
 * 用**复制**而不是原地改（eslint unicorn/no-immediate-mutation）。
 */
function withOriginalImages(item: any) {
  const spec = item?.spec?.template?.spec ?? {};
  const mark = (list: any[]) =>
    (list ?? []).map((c: any) => ({ ...c, imageVersionOld: c.image }));
  return {
    ...item,
    spec: {
      ...item?.spec,
      template: {
        ...item?.spec?.template,
        spec: {
          ...spec,
          initContainers: mark(spec.initContainers),
          containers: mark(spec.containers),
        },
      },
    },
  };
}

/** 该行的容器清单（initContainers 在前，与原版渲染顺序一致）。 */
function containersOf(row: any) {
  const spec = row?.spec?.template?.spec ?? {};
  return [...(spec.initContainers ?? []), ...(spec.containers ?? [])];
}

async function loadNamespaces() {
  const cid = form.value.clusterId;
  namespaces.value = [];
  if (!cid) return;
  try {
    const res: any = await k8sNamespaces(cid);
    const items = res?.items ?? res?.data?.items ?? [];
    namespaces.value = items
      .map((it: any) => ({ name: it?.metadata?.name ?? '' }))
      .filter((x: any) => x.name);
  } catch {
    namespaces.value = [];
  }
}

async function search() {
  const { clusterId, resource, namespace } = form.value;
  rows.value = [];
  if (!clusterId || !resource || !namespace) {
    ElMessage.warning('请选择集群、类型与命名空间');
    return;
  }
  loading.value = true;
  try {
    const res: any = await k8sList(clusterId, 'apps', resource, namespace);
    const items = res?.items ?? res?.data?.items ?? [];
    rows.value = items.map((it: any) => {
      const marked = withOriginalImages(it);
      return {
        ...marked,
        kind:
          RESOURCE_TYPES.find((t) => t.value === resource)?.label ?? resource,
        apiVersion: 'apps/v1',
        imageModified: false,
      };
    });
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
}

/** 进入编辑：填入新 tag。 */
function setTag(row: any, container: any, value: string) {
  container.imageVersionNew = value;
  row.imageModified = true;
}

/** 取消该行的镜像修改（还原原镜像）。 */
function cancelRow(row: any) {
  for (const c of containersOf(row)) {
    delete c.imageVersionNew;
    if (c.imageVersionOld) c.image = c.imageVersionOld;
  }
  row.imageModified = false;
}

/** 执行变更：把改过的 workload 逐个 PUT（对齐原版）。 */
async function apply() {
  const targets = rows.value.filter((r) => r.imageModified === true);
  if (targets.length === 0) return;
  applying.value = true;
  let ok = 0;
  const failed: string[] = [];
  for (const row of targets) {
    // ⚠️ 不能用 structuredClone：rows 是 ref ⇒ row 是 Vue 的 reactive Proxy
    //    ⇒ structuredClone(proxy) 抛 DataCloneError（proxy 不可克隆）⇒ 退回 JSON 深拷贝。
    // eslint-disable-next-line unicorn/prefer-structured-clone
    const body = JSON.parse(JSON.stringify(row));
    const spec = body?.spec?.template?.spec ?? {};
    for (const list of [spec.initContainers ?? [], spec.containers ?? []]) {
      for (const c of list) {
        if (c.imageVersionNew) {
          const { base } = parseImage(c.imageVersionOld ?? c.image);
          c.image = `${base}:${c.imageVersionNew}`;
        }
        delete c.imageVersionNew;
        delete c.imageVersionOld;
      }
    }
    delete body.kind;
    delete body.apiVersion;
    delete body.imageModified;
    try {
      await k8sUpdate(
        form.value.clusterId,
        'apps',
        form.value.resource,
        form.value.namespace,
        body?.metadata?.name,
        body,
      );
      ok += 1;
    } catch (error: any) {
      failed.push(
        `${String(body?.metadata?.name)}：${error?.message ?? '失败'}`,
      );
    }
  }
  applying.value = false;
  if (failed.length > 0) {
    ElMessage.error(
      `执行变更失败 ${failed.length} 个：${failed.slice(0, 3).join('；')}`,
    );
  }
  if (ok > 0) ElMessage.success(`已提交 ${ok} 个工作负载的镜像变更`);
  await search();
}

onMounted(async () => {
  await clusterStore.load();
  if (!form.value.clusterId) {
    form.value.clusterId = await clusterStore.ensureClusterId();
  }
  await loadNamespaces();
});

watch(
  () => form.value.clusterId,
  () => {
    form.value.namespace = '';
    void loadNamespaces();
  },
);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never" class="search-card">
      <el-form :inline="true" :model="form">
        <el-form-item label="集群名称">
          <el-select
            v-model="form.clusterId"
            filterable
            placeholder="请选择"
            style="width: 220px"
          >
            <el-option
              v-for="c in clusters"
              :key="String(c?.metadata?.uid ?? c?.uid ?? '')"
              :label="String(c?.metadata?.name ?? c?.name ?? '')"
              :value="String(c?.metadata?.uid ?? c?.uid ?? '')"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="类型">
          <el-select
            v-model="form.resource"
            placeholder="请选择"
            style="width: 180px"
          >
            <el-option
              v-for="t in RESOURCE_TYPES"
              :key="t.value"
              :label="t.label"
              :value="t.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="名称空间">
          <el-select
            v-model="form.namespace"
            placeholder="请选择"
            style="width: 200px"
            :disabled="!form.resource || !form.clusterId"
          >
            <el-option
              v-for="ns in namespaces"
              :key="ns.name"
              :label="ns.name"
              :value="ns.name"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="search">查询</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card shadow="never">
      <template #header>
        <div class="table-header">
          <span class="count">{{ modifiedCount }} 个工作负载待调整</span>
          <el-button
            type="primary"
            :disabled="modifiedCount === 0"
            :loading="applying"
            @click="apply"
          >
            执行变更
          </el-button>
        </div>
      </template>

      <!--
        列属性对齐原版（产物 index-fldTmccB.js 反查）：
          · 类型/名称/创建时间/副本数：header-align="center" align="center"；
          · 名称：prop="metadata.name" width="200" **sortable**（客户端按名称排序）；
          · 创建时间：width="120"；镜像版本：header-align="center"。
      -->
      <el-table :data="rows" border stripe>
        <el-table-column
          prop="kind"
          label="类型"
          width="120"
          align="center"
          header-align="center"
        />
        <el-table-column
          prop="metadata.name"
          label="名称"
          width="200"
          sortable
          align="center"
          header-align="center"
        >
          <template #default="{ row }">
            <span class="text-mono">{{ row?.metadata?.name }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="创建时间"
          width="120"
          align="center"
          header-align="center"
        >
          <template #default="{ row }">
            {{ row?.metadata?.creationTimestamp }}
          </template>
        </el-table-column>
        <el-table-column
          label="副本数"
          width="150"
          align="center"
          header-align="center"
        >
          <template #default="{ row }">
            <el-input-number
              v-if="row?.imageModified === true"
              v-model="row.spec.replicas"
              :min="1"
              :max="50"
              size="small"
            />
            <span v-else class="text-mono">
              {{ row?.status?.readyReplicas ?? 0 }} /
              {{ row?.status?.replicas }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="镜像版本" min-width="320" header-align="center">
          <template #default="{ row }">
            <div
              v-for="c in containersOf(row)"
              :key="c.name"
              class="container-row"
            >
              <el-tag type="success" size="small">{{ c.name }}</el-tag>
              <span class="text-mono image-name">
                {{ parseImage(c.imageVersionOld ?? c.image).base }}:
              </span>
              <template v-if="row?.imageModified === true">
                <el-input
                  v-model="c.imageVersionNew"
                  :placeholder="parseImage(c.imageVersionOld ?? c.image).tag"
                  size="small"
                  style="width: 140px"
                  @input="setTag(row, c, c.imageVersionNew)"
                />
                <el-button
                  link
                  type="info"
                  size="small"
                  @click="cancelRow(row)"
                >
                  取消
                </el-button>
              </template>
              <span v-else class="text-mono">
                {{ parseImage(c.imageVersionOld ?? c.image).tag }}
              </span>
            </div>
          </template>
        </el-table-column>
      </el-table>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.search-card {
  margin-bottom: 12px;
}

.table-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.count {
  font-weight: 600;
}

.text-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.image-name {
  margin: 0 4px;
}

.container-row {
  display: flex;
  gap: 4px;
  align-items: center;
  padding: 2px 0;
}
</style>
