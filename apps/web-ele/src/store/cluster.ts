import { computed, ref } from 'vue';

import { defineStore } from 'pinia';

import { listClusters } from '#/api/core/cluster';
import { setClusterNames } from '#/utils/cluster-names';

const STORAGE_KEY = 'kubuddy-current-cluster';

export interface ClusterItem {
  metadata?: { name?: string; uid?: string };
  status?: { importStatus?: string; status?: string };
  [key: string]: any;
}

/**
 * 当前集群（KuBuddy 视角的「选中集群」）。
 *
 * ⚠ 集群的**标识是 metadata.uid**（不是 name）：后端 /k8s-api/:clusterId/... 只认 uid。
 */
export const useClusterStore = defineStore('kubuddy-cluster', () => {
  const clusters = ref<ClusterItem[]>([]);
  /** 当前集群 uid（不是 name）。 */
  const currentId = ref('');
  const loaded = ref(false);
  const loading = ref(false);
  let pending: null | Promise<void> = null;

  const uidOf = (c: any): string => c?.metadata?.uid ?? c?.uid ?? c?.id ?? '';
  const nameOf = (c: any): string => c?.metadata?.name ?? c?.name ?? '';

  const current = computed(
    () => clusters.value.find((c) => uidOf(c) === currentId.value) ?? null,
  );

  async function load(force = false): Promise<void> {
    if (loaded.value && !force) return;
    if (pending) return pending;
    pending = (async () => {
      loading.value = true;
      try {
        const res: any = await listClusters({ pageNum: 1, pageSize: 100 });
        const list: ClusterItem[] = res?.list ?? res?.data?.list ?? [];
        clusters.value = Array.isArray(list) ? list : [];
        // 403 权限提示要用「集群 uid → 名称」（原版读全局 store 的 clusterNames）。
        setClusterNames(clusters.value);
        loaded.value = true;
        if (!currentId.value) {
          const saved = localStorage.getItem(STORAGE_KEY) ?? '';
          const picked =
            clusters.value.find((c) => uidOf(c) === saved) ??
            clusters.value.find((c) => c?.status?.importStatus === 'success') ??
            clusters.value[0];
          if (picked) currentId.value = uidOf(picked);
        }
      } catch {
        clusters.value = [];
      } finally {
        loading.value = false;
        pending = null;
      }
    })();
    return pending;
  }

  /** 取当前集群 uid；没有就拉集群列表并挑一个（导入成功优先，其次上次选择）。 */
  async function ensureClusterId(explicit?: string): Promise<string> {
    if (explicit) {
      select(explicit);
      return currentId.value;
    }
    if (!currentId.value) await load();
    return currentId.value;
  }

  function select(id: string) {
    currentId.value = id ?? '';
    try {
      localStorage.setItem(STORAGE_KEY, currentId.value);
    } catch {
      /* localStorage 不可用时忽略 */
    }
  }

  return {
    clusters,
    current,
    currentId,
    ensureClusterId,
    load,
    loaded,
    loading,
    nameOf,
    select,
    uidOf,
  };
});
