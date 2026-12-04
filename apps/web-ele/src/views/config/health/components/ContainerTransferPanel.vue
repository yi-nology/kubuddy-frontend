<script setup lang="ts">
/**
 * 「容器文件传输自检」面板（逐字移植原版 v4.3.7.1 `ContainerTransferPanel-DkYWugJz.js`）。
 *
 * 打的是 `POST /api/health.kubuddy.cn/v4/diagnostics/actions`，
 * `action = container-transfer-probe`；后端在 `biz/service/container_transfer_probe.go`
 * 里按原版 Java `ContainerTransferProbeService` 逐行移植（最多 5 次 exec 会话续传、
 * 默认 256KiB、dd / 目录 / 磁盘三类原因码）。
 *
 * 口径要点（原版行为，勿改）：
 *   · 级联取数：集群 ⇒ `selectNamespace`；名称空间 ⇒ 集群缓存 pods（pageSize 200）；
 *     容器组 ⇒ 取 `spec.containers / initContainers / ephemeralContainers` 去重；
 *     容器组不在前 200 条时走 `cluster-cache/direct` 直连补一次；
 *   · 改上游会清下游（改集群清名称空间 + 容器组 + 容器，改名称空间清容器组 + 容器，
 *     改容器组清容器），并用自增代号丢弃过期响应；
 *   · URL 预填 `transferCluster / transferNamespace / transferPod / transferContainer`；
 *   · 探测大小三档 64KB / 256KB / 1MB，默认 256KB；
 *   · 结论标签：OK 绿 / STREAM_UNSTABLE 黄 / 其余四类红 / 未知灰；
 *   · 「容器内有 dd」直接反映后端 `ddAvailable`，不参与判定。
 *
 * 与原版唯一的形态差异：原版从全局 store 读 `clusterNames`，这里改成由父页传
 * `clusters`（= 诊断响应里的 clusters，字段 uid / name），避免为一块面板引入新 store。
 */
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import {
  listClusterCache,
  listK8sObjectDirectly,
  selectNamespace,
  unwrapList,
} from '#/api/core/cluster';
import { runDiagnosticsAction } from '#/api/core/diagnostics';
import { formatBytes } from '#/utils/diagnostics-format';

defineOptions({ name: 'HealthContainerTransferPanel' });

const props = defineProps<{
  /** 诊断响应里的集群列表（字段 uid / name）。 */
  clusters?: { name?: string; uid?: string }[];
}>();

/** 容器组下拉一次取多少条（原版 200）。 */
const POD_PAGE_SIZE = 200;

/** 结论 → el-tag type（原版 `G`）。 */
const VERDICT_TAG: Record<string, string> = {
  OK: 'success',
  STREAM_UNSTABLE: 'warning',
  DD_MISSING: 'danger',
  NOT_WRITABLE: 'danger',
  DISK_FULL: 'danger',
  TARGET_NOT_FOUND: 'danger',
};

/** 结论文案（zh 语言包 `containerTransferVerdict*` 逐字）。 */
const VERDICT_TEXT: Record<string, string> = {
  OK: '可正常上传',
  STREAM_UNSTABLE: '集群 exec 通道不稳定',
  DD_MISSING: '镜像缺少 dd',
  NOT_WRITABLE: '目标目录不可写',
  DISK_FULL: '容器磁盘空间不足',
  TARGET_NOT_FOUND: '找不到目标容器',
  UNKNOWN: '自检未完成',
};

/** 结论建议（zh 语言包 `containerTransferHint*` 逐字；不存在 UNKNOWN 一条）。 */
const VERDICT_HINT: Record<string, string> = {
  OK: '该容器可正常接收文件。若用户仍反馈上传失败，请检查浏览器网络 / 反向代理。',
  STREAM_UNSTABLE:
    '现象与文件大小无关：每次 exec 会话只能写入有限字节。请检查集群 kubelet / containerd（或换集群验证）；Kuboard 会自动续传，但速度会变慢。',
  DD_MISSING:
    '该镜像没有 dd，文件浏览器无法上传；请更换镜像，或使用 kubectl cp。',
  DISK_FULL:
    '请检查目标目录权限 / 只读挂载 / 磁盘空间；换一个可写目录（如 /tmp）对比。',
  NOT_WRITABLE:
    '请检查目标目录权限 / 只读挂载 / 磁盘空间；换一个可写目录（如 /tmp）对比。',
  TARGET_NOT_FOUND:
    '请核对集群、命名空间、Pod、容器名称；容器组重启后名称会变化。',
};

const INTRO =
  '自检会向目标目录写入一个临时探测文件并删除，不读取业务文件；结论里会给出「一次 exec 会话能写入多少字节」，用于区分镜像 / 权限 / 集群问题。';

interface PodOption {
  containers: string[];
  name: string;
  phase?: string;
}

const route = useRoute();

/** 表单（原版默认值：/tmp + 256KiB）。 */
const form = reactive({
  clusterId: '',
  namespace: '',
  pod: '',
  container: '',
  dir: '/tmp',
  sizeBytes: 262_144,
});

const namespaces = ref<string[]>([]);
const pods = ref<PodOption[]>([]);
const containers = ref<string[]>([]);
const namespaceLoading = ref(false);
const podLoading = ref(false);
const running = ref(false);
const result = ref<null | Record<string, any>>(null);

/** 自增代号：只有最后一次发起的容器组 / 容器取数能落盘（原版 `U`）。 */
let generation = 0;

const clusterOptions = computed(() =>
  (props.clusters ?? [])
    .map((item) => ({
      id: String(item?.uid ?? ''),
      name: String(item?.name ?? ''),
    }))
    .filter((item) => item.id && item.name),
);

const verdictTagType = computed<string>(
  () => VERDICT_TAG[String(result.value?.verdict ?? '')] ?? 'info',
);

const verdictText = computed(
  () =>
    VERDICT_TEXT[String(result.value?.verdict ?? '')] ??
    VERDICT_TEXT.UNKNOWN ??
    '',
);

const verdictHint = computed(
  () => VERDICT_HINT[String(result.value?.verdict ?? '')] ?? '',
);

/** 清空容器组及之后的所有下游状态（原版 `M`）。 */
function resetBelowPod() {
  form.pod = '';
  form.container = '';
  pods.value = [];
  containers.value = [];
  podLoading.value = false;
  generation += 1;
}

/** 名称空间选项归一化（原版 `ve`）：去空白、去 `*`、去重、只收字符串 name。 */
function namespaceNames(raw: any): string[] {
  const list = Array.isArray(raw) ? raw : (raw?.data ?? []);
  const out: string[] = [];
  if (!Array.isArray(list)) {
    return out;
  }
  for (const item of list) {
    const name = item?.name;
    if (typeof name !== 'string') {
      continue;
    }
    const trimmed = name.trim();
    if (!trimmed || trimmed === '*' || out.includes(trimmed)) {
      continue;
    }
    out.push(trimmed);
  }
  return out;
}

/** 取容器名（原版 `H`）：containers / initContainers / ephemeralContainers 去重。 */
function containerNamesOf(object: any): string[] {
  const spec = object?.spec;
  const groups = [
    spec?.containers,
    spec?.initContainers,
    spec?.ephemeralContainers,
  ];
  const out: string[] = [];
  for (const group of groups) {
    if (!Array.isArray(group)) {
      continue;
    }
    for (const container of group) {
      const name =
        typeof container?.name === 'string' ? container.name.trim() : '';
      if (name && !out.includes(name)) {
        out.push(name);
      }
    }
  }
  return out;
}

/**
 * 容器组选项归一化（原版 `he`）。
 *
 * 缓存项形态是 `{ data: <k8s 对象> }`；直连端点可能直接给对象 ⇒ 两种都认。
 */
function podOptions(items: any[]): PodOption[] {
  const out: PodOption[] = [];
  for (const item of items) {
    const object = item?.data ?? item;
    const name = object?.metadata?.name;
    if (typeof name !== 'string' || !name) {
      continue;
    }
    const phase = object?.status?.phase;
    out.push({
      containers: containerNamesOf(object),
      name,
      phase: typeof phase === 'string' && phase ? phase : undefined,
    });
  }
  return out;
}

async function loadNamespaces() {
  const clusterId = form.clusterId;
  if (!clusterId) {
    namespaces.value = [];
    return;
  }
  namespaceLoading.value = true;
  try {
    const raw: any = await selectNamespace({ clusterId });
    if (form.clusterId !== clusterId) {
      return;
    }
    namespaces.value = namespaceNames(raw);
  } catch {
    if (form.clusterId === clusterId) {
      namespaces.value = [];
    }
  } finally {
    if (form.clusterId === clusterId) {
      namespaceLoading.value = false;
    }
  }
}

async function loadPods() {
  const clusterId = form.clusterId;
  const namespace = form.namespace;
  if (!clusterId || !namespace) {
    pods.value = [];
    return;
  }
  podLoading.value = true;
  try {
    const res: any = await listClusterCache({
      apiGroup: '',
      // ⚠️ 单范围用「逗号串」形态：本仓 axios 会把数组序列化成 `k[]=`，hertz 不认
      // （见 views/k8s/resource/scope.ts 的实测定论）。
      clusterIdNamespaces: `${clusterId}/${namespace}`,
      namespaced: true,
      orderBy: 'creationTimestamp',
      pageNum: 1,
      pageSize: POD_PAGE_SIZE,
      resource: 'pods',
    });
    if (form.clusterId !== clusterId || form.namespace !== namespace) {
      return;
    }
    pods.value = podOptions(unwrapList(res));
  } catch {
    if (form.clusterId === clusterId && form.namespace === namespace) {
      pods.value = [];
    }
  } finally {
    if (form.clusterId === clusterId && form.namespace === namespace) {
      podLoading.value = false;
    }
  }
}

async function loadContainers() {
  const token = ++generation;
  const { clusterId, namespace, pod } = form;
  containers.value = [];
  if (!clusterId || !namespace || !pod) {
    return;
  }
  const known = pods.value.find((item) => item.name === pod);
  if (known) {
    containers.value = known.containers;
    return;
  }
  try {
    const res: any = await listK8sObjectDirectly({
      apiVersion: 'v1',
      clusterId,
      name: pod,
      namespace,
      resource: 'pods',
    });
    if (token !== generation || form.pod !== pod) {
      return;
    }
    const list = unwrapList(res);
    const object =
      list.length > 0 ? (list[0]?.data ?? list[0]) : (res?.data ?? res);
    containers.value = containerNamesOf(object);
  } catch {
    // 直连失败就当没有可选容器（原版 ignoreError 同样吞掉）
  }
}

async function onClusterChange() {
  form.namespace = '';
  namespaces.value = [];
  resetBelowPod();
  await loadNamespaces();
}

async function onNamespaceChange() {
  resetBelowPod();
  await loadPods();
}

async function onPodChange() {
  form.container = '';
  await loadContainers();
}

/** URL 预填（原版 `Q`）：四个参数互不依赖，但只有非空字符串才采用。 */
function applyQueryPrefill() {
  const query = route.query;
  const pick = (key: string): string => {
    const value = query[key];
    return typeof value === 'string' && value ? value : '';
  };
  const cluster = pick('transferCluster');
  const namespace = pick('transferNamespace');
  const pod = pick('transferPod');
  const container = pick('transferContainer');
  if (cluster) {
    form.clusterId = cluster;
  }
  if (namespace) {
    form.namespace = namespace;
  }
  if (pod) {
    form.pod = pod;
  }
  if (container) {
    form.container = container;
  }
}

async function runProbe() {
  if (!form.clusterId) {
    ElMessage.warning('请先选择集群');
    return;
  }
  if (!form.namespace || !form.pod) {
    ElMessage.warning('请选择命名空间与容器组');
    return;
  }
  running.value = true;
  result.value = null;
  try {
    const response: any = await runDiagnosticsAction({
      action: 'container-transfer-probe',
      clusterId: form.clusterId,
      container: form.container || undefined,
      dir: form.dir.trim() || undefined,
      namespace: form.namespace,
      pod: form.pod,
      sizeBytes: form.sizeBytes,
    });
    // requestClient 已解包 ⇒ { action, success, message, data }；
    // 未解包形态是 { data: { … } }，两种都认。
    const envelope: any =
      response?.action === undefined && response?.data
        ? response.data
        : response;
    const report: Record<string, any> = envelope?.data ?? {};
    result.value = {
      ...report,
      message: envelope?.message || report?.message || '',
    };
  } catch (error: any) {
    // 原版是 `t instanceof Error ? t.message : String(t)`
    ElMessage.error(error instanceof Error ? error.message : String(error));
  } finally {
    running.value = false;
  }
}

onMounted(async () => {
  applyQueryPrefill();
  if (!form.clusterId) {
    return;
  }
  await loadNamespaces();
  if (!form.namespace) {
    return;
  }
  await loadPods();
  if (form.pod) {
    await loadContainers();
  }
});
</script>

<template>
  <div class="health-transfer" data-testid="health-container-transfer-panel">
    <el-alert
      class="health-transfer__intro"
      :closable="false"
      show-icon
      :title="INTRO"
      type="info"
    />

    <el-form class="health-transfer__form" inline @submit.prevent>
      <el-form-item label="集群">
        <el-select
          v-model="form.clusterId"
          data-testid="health-container-transfer-cluster"
          filterable
          placeholder="选择集群"
          style="width: 200px"
          @change="onClusterChange"
        >
          <el-option
            v-for="item in clusterOptions"
            :key="item.id"
            :label="item.name"
            :value="item.id"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="命名空间">
        <el-select
          v-model="form.namespace"
          allow-create
          data-testid="health-container-transfer-namespace"
          default-first-option
          :disabled="!form.clusterId"
          filterable
          :loading="namespaceLoading"
          placeholder="选择命名空间"
          style="width: 160px"
          @change="onNamespaceChange"
        >
          <el-option
            v-for="item in namespaces"
            :key="item"
            :label="item"
            :value="item"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="容器组">
        <el-select
          v-model="form.pod"
          allow-create
          data-testid="health-container-transfer-pod"
          default-first-option
          :disabled="!form.clusterId || !form.namespace"
          filterable
          :loading="podLoading"
          placeholder="选择容器组"
          style="width: 220px"
          @change="onPodChange"
        >
          <el-option
            v-for="item in pods"
            :key="item.name"
            :label="item.name"
            :value="item.name"
          >
            <span class="health-transfer__option-name">{{ item.name }}</span>
            <span v-if="item.phase" class="health-transfer__option-meta">{{
              item.phase
            }}</span>
          </el-option>
        </el-select>
      </el-form-item>

      <el-form-item label="容器">
        <el-select
          v-model="form.container"
          allow-create
          clearable
          data-testid="health-container-transfer-container"
          default-first-option
          :disabled="!form.pod"
          filterable
          placeholder="留空取默认容器"
          style="width: 180px"
        >
          <el-option
            v-for="item in containers"
            :key="item"
            :label="item"
            :value="item"
          />
        </el-select>
      </el-form-item>

      <el-form-item label="目标目录">
        <el-input v-model="form.dir" placeholder="/tmp" style="width: 150px" />
      </el-form-item>

      <el-form-item label="探测大小">
        <el-select v-model="form.sizeBytes" style="width: 120px">
          <el-option label="64 KB" :value="65536" />
          <el-option label="256 KB" :value="262144" />
          <el-option label="1 MB" :value="1048576" />
        </el-select>
      </el-form-item>

      <el-form-item>
        <el-button
          :loading="running"
          data-testid="health-container-transfer-btn"
          text
          @click="runProbe"
        >
          <!--
            原版按钮带 EP 的 Refresh 图标。必须走 #icon 插槽：EP 会把插槽内容包成
            <i class="el-icon"> 的**直接子节点**，从而吃到 `.el-button [class*=el-icon]+span
            {margin-left:6px}`；写在默认插槽里会被包进文本 <span>，间距丢失（宽 100 而非 108）。
          -->
          <template #icon>
            <svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
              <path
                fill="currentColor"
                d="M771.776 794.88A384 384 0 0 1 128 512h64a320 320 0 0 0 555.712 216.448H654.72a32 32 0 1 1 0-64h149.056a32 32 0 0 1 32 32v148.928a32 32 0 1 1-64 0v-50.56zM276.288 295.616h92.992a32 32 0 0 1 0 64H220.16a32 32 0 0 1-32-32V178.56a32 32 0 0 1 64 0v50.56A384 384 0 0 0 896.128 512h-64a320 320 0 0 0-555.776-216.384z"
              />
            </svg>
          </template>
          开始自检
        </el-button>
      </el-form-item>
    </el-form>

    <template v-if="result">
      <div class="health-transfer__result">
        <el-tag
          :type="verdictTagType as any"
          data-testid="health-container-transfer-verdict"
        >
          {{ verdictText }}
        </el-tag>
        <span class="health-transfer__desc">{{ result.message }}</span>
      </div>

      <el-descriptions :column="2" border class="health-transfer__detail">
        <el-descriptions-item label="首次尝试写入">
          {{ formatBytes(result.firstAttemptBytes) }}
        </el-descriptions-item>
        <el-descriptions-item label="最终写入">
          {{ formatBytes(result.bytesWritten) }} /
          {{ formatBytes(result.bytesRequested) }}
        </el-descriptions-item>
        <el-descriptions-item label="尝试次数">
          {{ result.attempts }}
        </el-descriptions-item>
        <el-descriptions-item label="耗时">
          {{ result.elapsedMs }} ms
        </el-descriptions-item>
        <el-descriptions-item label="原因码">
          {{ result.reason || '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="容器内有 dd">
          {{ result.ddAvailable ? '有' : '没有' }}
        </el-descriptions-item>
      </el-descriptions>

      <el-alert
        v-if="verdictHint"
        class="health-transfer__hint"
        :closable="false"
        show-icon
        :title="verdictHint"
        :type="verdictTagType === 'success' ? 'success' : 'warning'"
      />
    </template>
  </div>
</template>

<style scoped>
.health-transfer {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.health-transfer__form {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.health-transfer__result {
  display: flex;
  gap: 12px;
  align-items: center;
}

.health-transfer__desc {
  font-size: var(--el-font-size-base);
  color: var(--el-text-color-regular);
}

.health-transfer__option-name {
  font-family: var(--kb-font-family-mono, monospace);
}

.health-transfer__option-meta {
  float: right;
  margin-left: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
