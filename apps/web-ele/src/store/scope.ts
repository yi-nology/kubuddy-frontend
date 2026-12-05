import { ref } from 'vue';

import { defineStore } from 'pinia';

/** 范围模式：tree = 多范围，search = 单范围。 */
export type ScopeMode = 'search' | 'tree';

/**
 * 范围（scope）状态 —— 逐字段对齐上游全局 store 的 `treeActiveNodes` + `listPageMode`
 * （`k8sList-BDZsbdvn.js`、`kbCachedList-D2Uy69XJ.js` 两个列表组件**共用同一份状态**）。
 *
 * 为什么是这四个字段（照抄上游，别合并）：
 *   - `singleNodeClusterLevel / singleNodeNamespaceLevel`：单范围的两个下拉，
 *     同时就是「树里当前选中的那个节点」——切模式时两边读写同一份值，
 *     所以「多范围 → 单范围 → 返回多范围」选中项不会丢；
 *   - `multiNodesNamespaceLevel / multiNodesClusterLevel`：多范围的勾选结果，
 *     按「名称空间级资源 / 集群级资源」**分桶记忆**。上游 setup 里就是
 *     `namespaced ? multiNodesNamespaceLevel : multiNodesClusterLevel`。
 *     ⇒ 名称空间级页面里选过的范围不会污染集群级页面（反之亦然），
 *     这也是原版「同一个会话里有的列表页首屏有数据、有的首屏为空」的成因
 *     （2026-12-05 对 `/k8s/api/namespaces` 与 `/k8s/api/pods` 实测取证）。
 *   - `listPageMode`：模式本身也是全局的，跨页保持。
 *
 * 记忆只在内存（与上游一致）；刷新页面由 URL `?scopes=` 恢复（见 index.vue 的 onMounted）。
 */
const STORAGE_KEY = 'kb-scope-state';

/** 会话快照（读失败一律当空，绝不因为存储异常影响页面）。 */
interface ScopeSnapshot {
  listPageMode?: ScopeMode;
  multiNodesClusterLevel?: string[];
  multiNodesNamespaceLevel?: string[];
  singleNodeClusterLevel?: string;
  singleNodeNamespaceLevel?: string;
}

function readSnapshot(): ScopeSnapshot {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ScopeSnapshot;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export const useScopeStore = defineStore('kb-scope', () => {
  const saved = readSnapshot();
  /** 模式：默认多范围（上游 listPageMode 默认 "tree"）。 */
  const listPageMode = ref<ScopeMode>(
    saved.listPageMode === 'search' ? 'search' : 'tree',
  );
  /** 单范围 / 树上当前节点的集群。 */
  const singleNodeClusterLevel = ref(saved.singleNodeClusterLevel ?? '');
  /** 单范围 / 树上当前节点的名称空间（'*' = 整个集群）。 */
  const singleNodeNamespaceLevel = ref(saved.singleNodeNamespaceLevel || '*');
  /** 名称空间级资源的多范围勾选（`cid/*` 或 `cid/ns`）。 */
  const multiNodesNamespaceLevel = ref<string[]>(
    Array.isArray(saved.multiNodesNamespaceLevel)
      ? saved.multiNodesNamespaceLevel
      : [],
  );
  /** 集群级资源的多范围勾选（`cid/*`）。 */
  const multiNodesClusterLevel = ref<string[]>(
    Array.isArray(saved.multiNodesClusterLevel)
      ? saved.multiNodesClusterLevel
      : [],
  );

  /** 落盘（会话级）：刷新页面仍回到同一范围，见 index.vue 的 persistScope 注释。 */
  function persist(): void {
    try {
      globalThis.sessionStorage?.setItem(
        STORAGE_KEY,
        JSON.stringify({
          listPageMode: listPageMode.value,
          multiNodesClusterLevel: multiNodesClusterLevel.value,
          multiNodesNamespaceLevel: multiNodesNamespaceLevel.value,
          singleNodeClusterLevel: singleNodeClusterLevel.value,
          singleNodeNamespaceLevel: singleNodeNamespaceLevel.value,
        } satisfies ScopeSnapshot),
      );
    } catch {
      // 存储不可用（隐私模式 / 配额满）⇒ 退化成纯内存记忆，不影响使用
    }
  }

  /** 取某一类资源的多范围勾选（上游 `namespaced ? … : …`）。 */
  function treeScopesOf(namespaced: boolean): string[] {
    return namespaced
      ? multiNodesNamespaceLevel.value
      : multiNodesClusterLevel.value;
  }

  /** 写某一类资源的多范围勾选。 */
  function setTreeScopes(namespaced: boolean, next: string[]): void {
    if (namespaced) multiNodesNamespaceLevel.value = next;
    else multiNodesClusterLevel.value = next;
    persist();
  }

  /** 写单范围的两个级别（同时就是树上当前节点）。 */
  function setSingleNode(clusterId: string, namespace = '*'): void {
    singleNodeClusterLevel.value = clusterId;
    singleNodeNamespaceLevel.value = namespace || '*';
    persist();
  }

  /** 切模式（上游 setMode 的落库部分）。 */
  function setMode(mode: ScopeMode): void {
    listPageMode.value = mode;
    persist();
  }

  return {
    listPageMode,
    multiNodesClusterLevel,
    multiNodesNamespaceLevel,
    persist,
    setMode,
    setSingleNode,
    setTreeScopes,
    singleNodeClusterLevel,
    singleNodeNamespaceLevel,
    treeScopesOf,
  };
});
