<script setup lang="ts">
/**
 * 工作负载的「副本集与容器组」列表（原版 ReplicaSets 的 PodsItem 形态）。
 *
 * 原版实测（43，Deployment 详情，2026-12-08）：
 *   「名称  副本集 fuxi-artifact-fc7bf587c  对应的容器组
 *     未就绪 fuxi-artifact-fc7bf587c-g8d6g  14 小时前  C 10.42.218.225  H 10.60.226.43
 *     失败   fuxi-artifact-fc7bf587c-vq7lk  6 天前     H 10.60.226.43」
 *   → 容器组行带「删除容器组」动作。
 *
 * 数据：副本集列表（父组件传入）→ 每个副本集按 selector 找它的容器组。
 */
import { computed } from 'vue';

const props = defineProps<{
  /** 命名空间下的容器组列表（原始 apiserver 响应）。 */
  pods: any[];
  /** 容器组行内动作（删除容器组）。 */
  removePod?: (payload: { name: string; namespace: string }) => void;
  /** 副本集列表（原始 apiserver 响应）。 */
  replicaSets: any[];
}>();

/** 一个副本集 + 它的容器组。 */
interface RsGroup {
  /** 该副本集下的容器组。 */
  pods: any[];
  /** 副本集名。 */
  name: string;
  /** 版本号。 */
  revision: null | number;
}

/** 副本集选择器匹配容器组（原版 labelsMatch 口径：选择器的每个键都要在容器组标签里取到相同值）。 */
function selectorMatches(
  selector: Record<string, string>,
  labels: Record<string, string>,
): boolean {
  const keys = Object.keys(selector ?? {});
  if (keys.length === 0) return false;
  return keys.every((k) => labels?.[k] === selector[k]);
}

/** 分组：副本集 ⇒ 容器组。 */
const groups = computed<RsGroup[]>(() => {
  const podList = Array.isArray(props.pods) ? props.pods : [];
  const out: RsGroup[] = [];
  for (const rs of props.replicaSets ?? []) {
    const selector = rs?.spec?.selector?.matchLabels ?? {};
    const owned = podList.filter((pod: any) =>
      selectorMatches(selector, pod?.metadata?.labels ?? {}),
    );
    if (owned.length === 0 && (rs?.status?.replicas ?? 0) === 0) continue;
    out.push({
      name: String(rs?.metadata?.name ?? ''),
      pods: owned,
      revision: rs?.metadata?.annotations?.['deployment.kubernetes.io/revision']
        ? Number(rs.metadata.annotations['deployment.kubernetes.io/revision'])
        : null,
    });
  }
  return out;
});

/** 容器组状态标签（原版「未就绪」/「失败」）。 */
function podState(pod: any): {
  text: string;
  type: 'danger' | 'success' | 'warning';
} {
  const phase = String(pod?.status?.phase ?? '');
  if (phase === 'Failed') return { text: '失败', type: 'danger' };
  const ready = (pod?.status?.containerStatuses ?? []).every(
    (c: any) => c?.ready === true,
  );
  if (phase === 'Running' && !ready) return { text: '未就绪', type: 'warning' };
  if (phase === 'Running') return { text: '就绪', type: 'success' };
  return { text: phase || '-', type: 'warning' };
}

/** 容器组的节点 IP 列表（原版展示 C / H 两列：C=容器组 IP，H=节点 IP）。 */
function podIps(pod: any): { container: string; node: string } {
  const nodeIp =
    pod?.status?.hostIP ??
    pod?.status?.hostIPs?.find((h: any) => h?.type === 'InternalIP')?.address ??
    '';
  return { container: String(pod?.status?.podIP ?? ''), node: String(nodeIp) };
}

/** 相对时间。 */
function relativeTime(iso: string): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const minutes = Math.floor((Date.now() - then) / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} 个月前`;
  return `${Math.floor(months / 12)} 年前`;
}
</script>

<template>
  <section class="block">
    <el-empty
      v-if="groups.length === 0"
      description="没有副本集"
      :image-size="60"
    />

    <div v-for="g in groups" :key="g.name" class="rs">
      <!-- 原版分组标题：「名称 副本集 <rs> 对应的容器组」（43 实测 30895） -->
      <div class="rs__head">
        <span class="rs__label">名称</span>
        <span class="rs__label">副本集</span>
        <span class="rs__name text-mono">{{ g.name }}</span>
        <span class="rs__label">对应的容器组</span>
      </div>

      <el-table :data="g.pods" border size="small" class="rs__pods">
        <el-table-column label="名称" min-width="220">
          <template #default="{ row }">
            <span class="text-mono">{{ row?.metadata?.name }}</span>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag :type="podState(row).type" size="small">
              {{ podState(row).text }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="时间" width="130">
          <template #default="{ row }">
            {{ relativeTime(row?.metadata?.creationTimestamp) }}
          </template>
        </el-table-column>
        <el-table-column label="C" width="140">
          <template #default="{ row }">
            <span class="text-mono">{{ podIps(row).container }}</span>
          </template>
        </el-table-column>
        <el-table-column label="H" width="140">
          <template #default="{ row }">
            <span class="text-mono">{{ podIps(row).node }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="removePod" label="操作" width="110">
          <template #default="{ row }">
            <el-button
              type="danger"
              plain
              size="small"
              @click="
                removePod?.({
                  name: row?.metadata?.name,
                  namespace: row?.metadata?.namespace,
                })
              "
            >
              删除容器组
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>
  </section>
</template>

<style scoped>
.block {
  margin-top: 16px;
}

.block__title {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}

.block__count {
  font-weight: 400;
  color: var(--el-text-color-secondary);
}

.rs {
  margin-bottom: 12px;
}

.rs__head {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 6px;
}

.rs__name {
  font-weight: 600;
}

.rs__label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rs__rev {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rs__pods {
  width: 100%;
}
</style>
