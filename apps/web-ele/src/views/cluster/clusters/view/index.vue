<script setup lang="ts">
/**
 * 集群详情（结构对齐原版 v4.3.7.1 /cluster/clusters/:uid）。
 *
 * 版式：标题「Kubernetes 集群详情」+ 集群名 + 编辑 / 自动刷新；
 * 五个 tab：基本信息 / 同步状态 / 证书 / Kuboard 套件 / 扩展（集群级别）。
 * 基本信息里的 NodePort 端口范围可原地编辑（写回 spec.serviceNodePortRange）。
 */
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import dayjs from 'dayjs';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { getCluster } from '#/api/core/cluster';
import { requestClient } from '#/api/request';

import CapabilityPanel from './components/CapabilityPanel.vue';

defineOptions({ name: 'ClusterDetail' });

const route = useRoute();
const router = useRouter();
const loading = ref(false);
const error = ref('');
const detail = ref<any>(null);
const activeTab = ref('basic');
/** NodePort 端口范围原地编辑。 */
const nodePortEditing = ref(false);
const nodePortDraft = ref('');
/** 自动刷新。 */
const autoRefresh = ref(false);
let timer: null | ReturnType<typeof setInterval> = null;

const uid = computed(() => String(route.params.uid ?? ''));

/** 相对时间（原版「6 小时前」口径）。 */
function relTime(value?: string) {
  if (!value) return '-';
  const diff = Date.now() - new Date(value).getTime();
  if (Number.isNaN(diff)) return '-';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  return `${Math.floor(hours / 24)} 天前`;
}

const importTypeText = computed(() =>
  detail.value?.spec?.importType === 'token'
    ? 'Secret Token 导入'
    : 'kubeconfig 文件导入',
);
const importStatusText = computed(() => {
  const s = detail.value?.status?.importStatus;
  if (s === 'success') return '导入成功';
  if (s === 'failed') return '导入失败';
  return s ? String(s) : '-';
});
const healthText = computed(() => {
  const s = detail.value?.status?.status;
  if (s === 'ready') return '就绪';
  if (s === 'notReady') return '未就绪';
  return s ? String(s) : '-';
});
const nodePortText = computed(() => {
  const v = detail.value?.spec?.serviceNodePortRange;
  return v && String(v).trim() ? String(v) : '默认（30000-32767）';
});
const version = computed(() => detail.value?.status?.k8sVersion ?? {});

/** 构建时间：原版按 YYYY-MM-DD HH:mm:ss+08:00 渲染（后端给的是 RFC3339）。 */
const buildDateText = computed(() => {
  const v = version.value.buildDate;
  return v ? dayjs(v).format('YYYY-MM-DD HH:mm:ssZ') : '-';
});

async function load() {
  loading.value = true;
  error.value = '';
  try {
    detail.value = await getCluster(uid.value);
  } catch (error_: any) {
    error.value = error_?.message ?? '加载失败';
    detail.value = null;
  } finally {
    loading.value = false;
  }
}

/** 自动刷新（开 = 每 5 秒重拉）。 */
function toggleAutoRefresh() {
  autoRefresh.value = !autoRefresh.value;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (autoRefresh.value) {
    timer = setInterval(() => {
      void load();
    }, 5000);
  }
}

function startNodePortEdit() {
  nodePortDraft.value = detail.value?.spec?.serviceNodePortRange ?? '';
  nodePortEditing.value = true;
}

/**
 * 保存 NodePort 端口范围。
 *
 * 走部分更新端点 `PUT /cluster/:uid/config`（后端只改
 * description / timeZone / serviceNodePortRange，不碰导入凭据、不探活）；
 * 全量 PUT `/cluster/:uid` 强校验 importSecretInfo，而 GET 不回传凭据 ⇒ 恒 400。
 */
async function saveNodePort() {
  const value = nodePortDraft.value.trim();
  if (value && !/^\d+-\d+$/.test(value)) {
    ElMessage.warning('格式应为 起-止，例如 30000-32767');
    return;
  }
  try {
    await requestClient.put<any>(
      `/api/cluster.kubuddy.cn/v4/cluster/${encodeURIComponent(uid.value)}/config`,
      {
        description: detail.value?.spec?.description ?? null,
        serviceNodePortRange: value,
        timeZone: detail.value?.spec?.timeZone ?? null,
      },
    );
    ElMessage.success('已保存');
    nodePortEditing.value = false;
    await load();
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '保存失败');
  }
}

async function onDelete() {
  try {
    await ElMessageBox.confirm(
      `确认删除集群「${detail.value?.metadata?.name ?? uid.value}」吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await requestClient.delete<any>(
      `/api/cluster.kubuddy.cn/v4/cluster/${encodeURIComponent(uid.value)}`,
    );
    ElMessage.success('已删除');
    router.push('/cluster/clusters');
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '删除失败');
  }
}

onMounted(load);
onUnmounted(() => {
  if (timer) clearInterval(timer);
});
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="page-head">
      <span class="page-title">Kubernetes 集群详情</span>
      <span class="cluster-name">{{ detail?.metadata?.name ?? '' }}</span>
      <span class="head-gap"></span>
      <el-button @click="router.push(`/cluster/clusters/${uid}/edit`)">
        编辑
      </el-button>
      <el-button @click="toggleAutoRefresh">自动刷新</el-button>
    </div>

    <el-alert v-if="error" :closable="false" :title="error" type="error" />

    <el-tabs v-model="activeTab" class="detail-tabs">
      <el-tab-pane label="基本信息" name="basic">
        <el-card shadow="never">
          <template #header>
            <div class="card-head">
              <span>基本信息</span>
              <span>
                <el-button link type="primary" @click="load">刷新</el-button>
                <el-button link type="danger" @click="onDelete">删除</el-button>
              </span>
            </div>
          </template>

          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="编号">
              {{ detail?.metadata?.uid ?? '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="集群名称">
              {{ detail?.metadata?.name ?? '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="描述">
              {{ detail?.spec?.description || '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="所在时区">
              {{ detail?.spec?.timeZone || '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="apiServer">
              {{ detail?.spec?.apiServerUrl || '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="代理">
              {{ detail?.spec?.proxyUrl || '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="导入方式">
              {{ importTypeText }}
            </el-descriptions-item>
            <el-descriptions-item label="NodePort 端口范围">
              <template v-if="nodePortEditing">
                <el-input
                  v-model="nodePortDraft"
                  placeholder="如 30000-32767"
                  size="small"
                  style="width: 180px"
                />
                <el-button
                  link
                  size="small"
                  type="primary"
                  @click="saveNodePort"
                >
                  保存
                </el-button>
                <el-button link size="small" @click="nodePortEditing = false">
                  取消
                </el-button>
              </template>
              <template v-else>
                {{ nodePortText }}
                <el-button
                  link
                  size="small"
                  type="primary"
                  @click="startNodePortEdit"
                >
                  编辑
                </el-button>
              </template>
            </el-descriptions-item>
            <el-descriptions-item label="集群版本" />
            <el-descriptions-item label="导入时间">
              {{ relTime(detail?.metadata?.createTime) }}
            </el-descriptions-item>
          </el-descriptions>

          <p class="hint-text">
            kube-apiserver 为 NodePort 分配端口的范围，如 1-65535。留空使用
            Kubernetes 默认（30000-32767）。若集群通过 --service-node-port-range
            自定义了范围，请在此配置，否则 Service 表单无法填入对应的端口。
          </p>

          <el-descriptions :column="2" border size="small" class="mt12">
            <el-descriptions-item label="同步状态">
              {{ importStatusText }}
            </el-descriptions-item>
            <el-descriptions-item label="连通状态">
              {{ healthText }}
            </el-descriptions-item>
            <el-descriptions-item label="最近检查">
              {{ relTime(detail?.status?.healthStatusLastCheckTime) }}
            </el-descriptions-item>
            <el-descriptions-item label="集群版本">
              <div class="ver-table">
                <div>
                  <span>buildDate</span><span>{{ buildDateText }}</span>
                </div>
                <div>
                  <span>gitCommit</span
                  ><span>{{ version.gitCommit || '-' }}</span>
                </div>
                <div>
                  <span>gitVersion</span
                  ><span>{{ version.gitVersion || '-' }}</span>
                </div>
                <div>
                  <span>goVersion</span
                  ><span>{{ version.goVersion || '-' }}</span>
                </div>
                <div>
                  <span>platform</span
                  ><span>{{ version.platform || '-' }}</span>
                </div>
              </div>
            </el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-tab-pane>

      <el-tab-pane label="同步状态" name="sync" lazy>
        <el-card shadow="never">
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="同步状态">
              {{ importStatusText }}
            </el-descriptions-item>
            <el-descriptions-item label="连通状态">
              {{ healthText }}
            </el-descriptions-item>
            <el-descriptions-item label="健康原因">
              {{ detail?.status?.healthStatusReason || '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="最近检查">
              {{ relTime(detail?.status?.healthStatusLastCheckTime) }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-tab-pane>

      <el-tab-pane label="证书" name="cert" lazy>
        <el-card shadow="never">
          <p class="hint-text">
            证书信息由导入凭据决定（kubeconfig 的 CA / 客户端证书，或
            ServiceAccount Token）。
          </p>
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item label="导入方式">
              {{ importTypeText }}
            </el-descriptions-item>
            <el-descriptions-item label="apiServer">
              {{ detail?.spec?.apiServerUrl || '-' }}
            </el-descriptions-item>
            <el-descriptions-item label="跳过主机名校验">
              {{ detail?.spec?.apiServerSkipVerifyHostname ? '是' : '否' }}
            </el-descriptions-item>
          </el-descriptions>
        </el-card>
      </el-tab-pane>

      <el-tab-pane label="KuBuddy 套件" name="addon" lazy>
        <el-card shadow="never">
          <el-button
            link
            type="primary"
            @click="router.push('/cluster/kuboard-addon/market')"
          >
            前往套件市场
          </el-button>
        </el-card>
      </el-tab-pane>

      <el-tab-pane label="扩展（集群级别）" name="ext" lazy>
        <CapabilityPanel v-if="uid" :cluster-id="uid" />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
}

.page-head {
  display: flex;
  gap: 8px;
  align-items: center;
}

.page-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.cluster-name {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.head-gap {
  flex: 1;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.hint-text {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.mt12 {
  margin-top: 12px;
}

.ver-table {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ver-table > div {
  display: flex;
  gap: 12px;
}

.ver-table > div > span:first-child {
  width: 96px;
  color: var(--el-text-color-secondary);
}
</style>
