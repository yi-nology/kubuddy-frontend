<script setup lang="ts">
/**
 * CronJob 详情的「定时任务」区（原版 43 实测 30895，2026-12-18）。
 *
 * 原版逐字（30895，`argus/argus-pg-backup`）：
 *   「成功历史数 1  失败历史数 3
 *     定时任务 argus-pg-backup 的任务   已创建： 12 小时前 2026-12-18 03:30:00+08:00
 *     argus-pg-backup-29958930  1 / 1  0 秒  YAML 删除
 *     最大重试次数 1  并发容器组数 1  完成状态/时间 2026-12-18 03:30:14+08:00 True
 *     … 该 Job 的容器组（pods-root）」
 */
import { computed, ref, watch } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { k8sDeletePath, k8sGetPath } from '#/api/core/k8s';
import { formatRelativeTime } from '#/utils/diagnostics-format';

import { objectYaml } from '../detailHelpers';
import PodsRootCard from './PodsRootCard.vue';

defineOptions({ name: 'CronJobJobs' });

const props = defineProps<{
  clusterId: string;
  /** CronJob 对象。 */
  cronJob: any;
  namespace: string;
}>();

const emit = defineEmits<{
  debugPod: [payload: { pod: any }];
  removePod: [payload: { name: string; namespace: string }];
  viewYaml: [payload: { pod: any }];
}>();

const jobs = ref<any[]>([]);
const jobPods = ref<any[]>([]);
const loading = ref(false);
const selectedJobName = ref('');

async function loadJobs() {
  jobs.value = [];
  jobPods.value = [];
  if (!props.clusterId || !props.namespace) return;
  loading.value = true;
  try {
    const res: any = await k8sGetPath(
      props.clusterId,
      `/apis/batch/v1/namespaces/${props.namespace}/jobs`,
    );
    const name = String(props.cronJob?.metadata?.name ?? '');
    jobs.value = (res?.items ?? [])
      .filter(
        (j: any) =>
          String(j?.metadata?.ownerReferences?.[0]?.name ?? '') === name ||
          String(
            j?.metadata?.labels?.['cronjob.kubernetes.io/instance'] ??
              j?.metadata?.name ??
              '',
          ).startsWith(`${name}-`),
      )
      .toSorted((a: any, b: any) => {
        const ta = String(
          a?.status?.startTime ?? a?.metadata?.creationTimestamp ?? '',
        );
        const tb = String(
          b?.status?.startTime ?? b?.metadata?.creationTimestamp ?? '',
        );
        return tb.localeCompare(ta);
      });
  } catch {
    jobs.value = [];
  } finally {
    loading.value = false;
  }
  const first = jobs.value[0];
  selectedJobName.value = String(first?.metadata?.name ?? '');
  if (first) await loadJobPods(first);
}

async function loadJobPods(job: any) {
  jobPods.value = [];
  if (!job) return;
  const name = String(job?.metadata?.name ?? '');
  try {
    const res: any = await k8sGetPath(
      props.clusterId,
      `/api/v1/namespaces/${props.namespace}/pods?labelSelector=${encodeURIComponent(
        `job-name=${name}`,
      )}`,
    );
    jobPods.value = res?.items ?? [];
  } catch {
    jobPods.value = [];
  }
}

watch(
  () => [props.clusterId, props.namespace, props.cronJob?.metadata?.uid],
  () => {
    void loadJobs();
  },
  { immediate: true },
);

const selectedJob = computed<any>(
  () =>
    jobs.value.find((j) => j?.metadata?.name === selectedJobName.value) ?? null,
);

async function pickJob(job: any) {
  selectedJobName.value = String(job?.metadata?.name ?? '');
  await loadJobPods(job);
}

/** 任务耗时（秒）。 */
function duration(job: any): string {
  const start = job?.status?.startTime;
  const end = job?.status?.completionTime;
  if (!start || !end) return '-';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '-';
  return `${Math.round(ms / 1000)} 秒`;
}

/** 完成三元组：1 / 1 / 0 秒（原版：`成功 / 期望  耗时`）。 */
function ratio(job: any): string {
  const status = job?.status ?? {};
  const spec = job?.spec ?? {};
  const succeeded = Number(status.succeeded ?? 0);
  const completions = Number(spec.completions ?? 1);
  return `${succeeded} / ${completions}`;
}

/**
 * 成功 / 失败历史数：CronJob 的 `*JobsHistoryLimit` 在 `spec` 下（`status` 里没有
 * 这两个字段，读 status 恒 0），且这里的文案是「已保留的历史任务数」⇒ 按 jobs 列表统计。
 */
const succeededHistory = computed(
  () => jobs.value.filter((j) => Number(j?.status?.succeeded ?? 0) > 0).length,
);
const failedHistory = computed(
  () => jobs.value.filter((j) => Number(j?.status?.failed ?? 0) > 0).length,
);

/** 任务行「YAML」：只读弹窗展示该 Job 的 YAML。 */
const jobYaml = ref('');
const jobYamlVisible = ref(false);

function viewJobYaml(job: any) {
  jobYaml.value = objectYaml(job);
  jobYamlVisible.value = true;
}

/** 任务行「删除」：删掉该 Job（其 Pod 由 K8s GC 回收），成功后重载列表。 */
async function removeJob(job: any) {
  const name = String(job?.metadata?.name ?? '');
  if (!name || !props.clusterId || !props.namespace) return;
  try {
    await ElMessageBox.confirm(`确认删除任务「${name}」吗？`, '确认', {
      type: 'warning',
    });
  } catch {
    return;
  }
  try {
    await k8sDeletePath(
      props.clusterId,
      `/apis/batch/v1/namespaces/${encodeURIComponent(
        props.namespace,
      )}/jobs/${encodeURIComponent(name)}`,
    );
    ElMessage.success('任务已删除');
    await loadJobs();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '删除任务失败');
  }
}

/** 完成状态/时间（原版条件表：type / status / lastTransitionTime）。 */
const doneConds = computed<any[]>(() => {
  const job = selectedJob.value;
  const conds: any[] = job?.status?.conditions ?? [];
  return conds.filter((c) => c?.type === 'Complete' || c?.type === 'Failed');
});
</script>

<template>
  <div v-loading="loading" class="cronjob-jobs">
    <div class="cj-summary">
      <span>成功历史数 <b>{{ succeededHistory }}</b></span>
      <span>失败历史数 <b>{{ failedHistory }}</b></span>
    </div>

    <div class="cj-block__title">
      定时任务 {{ cronJob?.metadata?.name }} 的任务
    </div>

    <div class="cj-table">
      <div class="cj-table__head">
        <span>已创建：</span>
      </div>
      <div
        v-for="job in jobs"
        :key="job?.metadata?.uid || job?.metadata?.name"
        class="cj-row"
        :class="{ 'cj-row--active': job?.metadata?.name === selectedJobName }"
        @click="pickJob(job)"
      >
        <el-tag effect="plain" size="small" type="info">
          {{
            job?.status?.succeeded
              ? '已完成'
              : job?.status?.failed
                ? '失败'
                : '运行中'
          }}
        </el-tag>
        <span class="cj-row__name text-mono">{{ job?.metadata?.name }}</span>
        <span class="cj-row__ratio text-mono">{{ ratio(job) }}</span>
        <span class="cj-row__dur">{{ duration(job) }}</span>
        <span class="cj-row__time">
          {{
            formatRelativeTime(
              job?.status?.startTime || job?.metadata?.creationTimestamp,
            )
          }}
        </span>
        <span class="cj-row__time text-mono">
          {{ job?.status?.startTime || job?.metadata?.creationTimestamp }}
        </span>
        <el-button size="small" type="info" @click.stop="viewJobYaml(job)">
          YAML
        </el-button>
        <el-button size="small" type="danger" @click.stop="removeJob(job)">
          删除
        </el-button>
      </div>
    </div>

    <el-dialog v-model="jobYamlVisible" title="YAML" width="720px">
      <pre class="cj-yaml">{{ jobYaml }}</pre>
    </el-dialog>

    <template v-if="selectedJob">
      <el-descriptions :column="3" border size="small">
        <el-descriptions-item label="最大重试次数">
          {{ selectedJob?.spec?.backoffLimit ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="并发容器组数">
          {{ selectedJob?.spec?.parallelism ?? '-' }}
        </el-descriptions-item>
        <el-descriptions-item label="完成状态/时间">
          <span v-if="doneConds.length === 0">-</span>
          <span v-for="c in doneConds" :key="c.type" class="cj-cond">
            <span class="text-mono">{{ c.lastTransitionTime }}</span>
            <span>{{ c.status }}</span>
            <span class="text-mono">{{ c.lastTransitionTime }}</span>
          </span>
        </el-descriptions-item>
      </el-descriptions>

      <PodsRootCard
        :cluster-id="clusterId"
        :pods="jobPods"
        @debug-pod="emit('debugPod', $event)"
        @remove-pod="emit('removePod', $event)"
        @view-yaml="emit('viewYaml', $event)"
      />
    </template>
  </div>
</template>

<style scoped>
.cronjob-jobs {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cj-summary {
  display: flex;
  gap: 24px;
  font-size: 13px;
}

.cj-block__title {
  font-size: 14px;
  font-weight: 600;
}

.cj-table__head {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.cj-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  padding: 6px 8px;
  font-size: 13px;
  cursor: pointer;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.cj-row--active {
  background: var(--el-fill-color-light);
}

.cj-row__name {
  font-weight: 600;
}

.cj-row__time {
  color: var(--el-text-color-secondary);
}

.cj-row__buttons {
  margin-left: auto;
}

.cj-cond {
  display: inline-flex;
  gap: 6px;
  margin-right: 10px;
}

.cj-yaml {
  max-height: 60vh;
  margin: 0;
  overflow: auto;
  font-size: 12px;
  white-space: pre;
}
</style>
