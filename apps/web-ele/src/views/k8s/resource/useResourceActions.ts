import type { CopyIssue } from './objectCopy';
import type { ResourceTarget } from './resourceTarget';

import { h, ref, shallowRef } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { deleteClusterCacheItems } from '#/api/core/cluster-cache-ext';
import { k8sDeletePath, k8sPatchPath, k8sPostPath } from '#/api/core/k8s';
import { restartWorkload } from '#/api/core/k8s-ops';

import { labelPatchBody, parseLabelLines } from './labelBatch';
import {
  buildCopyObject,
  defaultCopyName,
  isCopyable,
  resolveKind,
} from './objectCopy';
import { scaleRequest } from './resourceTarget';

interface Selection {
  cacheId: string;
  deleted: boolean;
  raw: Record<string, any>;
  target: ResourceTarget;
}

// 收集目标后再弹框。弹框期间自动刷新、切换范围都不能改变正在确认的目标。
function selection(rows: Record<string, any>[], verb: string): Selection[] {
  if (rows.length === 0) {
    ElMessage.warning(`请先选择要${verb}的对象`);
    return [];
  }
  const result: Selection[] = [];
  for (const row of rows) {
    const target: ResourceTarget | undefined = row.__target;
    if (!target || !target.clusterId || row.__clusterId !== target.clusterId) {
      ElMessage.warning('缺少可靠的集群或对象信息，请刷新列表后重试');
      return [];
    }
    if (row.deleteTime && (verb !== '删除' || !row.__cacheId)) {
      ElMessage.warning('已删除的资源仅支持清理缓存');
      return [];
    }
    if (verb === '删除' && !row.deleteTime && !target.uid) {
      ElMessage.warning('缺少对象 UID，请刷新列表后重试');
      return [];
    }
    result.push({
      cacheId: row.__cacheId,
      deleted: Boolean(row.deleteTime),
      raw: row.__raw,
      target,
    });
  }
  return result;
}

async function deleteOne({ cacheId, deleted, target }: Selection) {
  if (deleted) {
    const count = await deleteClusterCacheItems([cacheId]);
    if (!(count > 0)) throw new Error('未删除任何缓存项');
    return;
  }
  await k8sDeletePath(target.clusterId, target.path, target.uid);
}

/**
 * 复制单个对象：统一走 objectCopy.buildCopyObject（服务端字段清理、selector/模板标签改名、
 * Service clusterIP/nodePort 清理、Job/PVC/PV 专项清理、名称截断）——与原版同一套语义。
 */
async function copyOneObject({ target, raw }: Selection) {
  if (!isCopyable(target.resource)) {
    throw new Error('该资源不支持创建副本');
  }
  const { name } = defaultCopyName(target.name);
  const issues: CopyIssue[] = [];
  const body = buildCopyObject(raw, {
    annotateSource: true,
    apiVersion: target.apiVersion,
    clusterId: target.clusterId,
    issues,
    kind: resolveKind(raw, target.resource),
    resource: target.resource,
    sourceClusterId: target.clusterId,
    sourceName: target.name,
    sourceNamespace: target.namespace,
    targetName: name,
    targetNamespace: target.namespace || undefined,
  });
  await k8sPostPath(target.clusterId, target.collection, body);
}

function confirmation(items: Selection[], text: string) {
  return h('div', [
    h('p', text),
    h(
      'ul',
      {
        style: {
          maxHeight: '30vh',
          overflow: 'auto',
          overflowWrap: 'anywhere',
        },
      },
      items.map(({ target, deleted }) =>
        h('li', `${target.label}${deleted ? '（仅清理缓存）' : ''}`),
      ),
    ),
  ]);
}

export function useResourceActions(
  pickedRows: () => Record<string, any>[],
  refresh: () => Promise<void>,
) {
  const batchRunning = ref(false);
  const batchLabelVisible = ref(false);
  const batchLabelText = ref('');
  const batchLabelRunning = ref(false);
  const deleting = shallowRef<null | ResourceTarget>(null);
  const labelItems = shallowRef<Selection[]>([]);

  async function runBatch(
    items: Selection[],
    verb: string,
    action: (item: Selection) => Promise<unknown>,
  ) {
    if (batchRunning.value) return;
    batchRunning.value = true;
    const failed: string[] = [];
    try {
      for (const item of items) {
        try {
          await action(item);
        } catch {
          failed.push(item.target.label);
        }
      }
      if (failed.length > 0) {
        ElMessage.warning(
          `成功 ${items.length - failed.length} 个，失败 ${failed.length} 个：${failed.join('、')}`,
        );
      } else {
        ElMessage.success(`已${verb} ${items.length} 个对象`);
      }
      await refresh();
    } finally {
      batchRunning.value = false;
    }
  }

  async function confirmBatch(
    verb: string,
    action: (item: Selection) => Promise<unknown>,
  ) {
    const items = selection(pickedRows(), verb);
    if (items.length === 0) return;
    try {
      await ElMessageBox.confirm(
        confirmation(
          items,
          `确定要对以下 ${items.length} 个对象执行${verb}吗？`,
        ),
        `批量${verb}`,
        { cancelButtonText: '取消', confirmButtonText: verb, type: 'warning' },
      );
    } catch {
      return;
    }
    await runBatch(items, verb, action);
  }

  const batchDelete = () => confirmBatch('删除', deleteOne);
  const batchCopy = () => confirmBatch('创建副本', copyOneObject);
  const batchRestart = () =>
    confirmBatch('重启', ({ target }) =>
      restartWorkload({
        cluster: target.clusterId,
        kind: target.resource,
        name: target.name,
        namespace: target.namespace,
      }),
    );

  async function batchScale() {
    const items = selection(pickedRows(), '伸缩');
    if (items.length === 0) return;
    let replicas: number;
    try {
      const { value } = await ElMessageBox.prompt(
        confirmation(items, '请输入以下工作负载的目标副本数'),
        '批量伸缩',
        {
          cancelButtonText: '取消',
          confirmButtonText: '确定',
          inputErrorMessage: '请输入非负整数',
          inputPattern: /^\d+$/,
        },
      );
      replicas = Number(value);
    } catch {
      return;
    }
    await runBatch(items, '伸缩', ({ target }) => {
      const { clusterId, path, body } = scaleRequest(target, replicas);
      return k8sPatchPath(clusterId, path, body);
    });
  }

  function openBatchLabel() {
    labelItems.value = selection(pickedRows(), '打标签');
    if (labelItems.value.length === 0) return;
    batchLabelText.value = '';
    batchLabelVisible.value = true;
  }

  async function submitBatchLabel() {
    const { errors, labels } = parseLabelLines(batchLabelText.value);
    if (errors.length > 0) {
      ElMessage.error(`以下行格式不对（要 键=值）：${errors.join('、')}`);
      return;
    }
    if (Object.keys(labels).length === 0) {
      ElMessage.warning('请至少输入一个 键=值');
      return;
    }
    batchLabelVisible.value = false;
    batchLabelRunning.value = true;
    try {
      await runBatch(labelItems.value, '打标签', ({ target }) =>
        k8sPatchPath(target.clusterId, target.path, labelPatchBody(labels)),
      );
    } finally {
      batchLabelRunning.value = false;
      labelItems.value = [];
    }
  }

  async function removeRow(row: Record<string, any>) {
    const [item] = selection([row], '删除');
    if (!item || deleting.value) return;
    try {
      await ElMessageBox.confirm(
        confirmation(
          [item],
          item.deleted
            ? '该对象已在 Kubernetes 侧删除，确定清理缓存项吗？'
            : '确定要删除以下对象吗？',
        ),
        item.deleted ? '删除缓存项' : '删除对象',
        {
          cancelButtonText: '取消',
          confirmButtonText: '删除',
          type: 'warning',
        },
      );
    } catch {
      return;
    }
    deleting.value = item.target;
    try {
      await deleteOne(item);
      ElMessage.success(item.deleted ? '已删除缓存项' : '已提交删除');
      await refresh();
    } catch (error: any) {
      ElMessage.error(error?.message ?? '删除失败');
    } finally {
      deleting.value = null;
    }
  }

  async function copyOne(row: Record<string, any>) {
    const [item] = selection([row], '创建副本');
    if (!item) return;
    try {
      await ElMessageBox.confirm(
        confirmation(
          [item],
          `确定创建副本「${defaultCopyName(item.target.name).name}」吗？`,
        ),
        '创建副本',
        { cancelButtonText: '取消', confirmButtonText: '创建' },
      );
    } catch {
      return;
    }
    try {
      await copyOneObject(item);
      ElMessage.success('已提交创建副本');
      await refresh();
    } catch (error: any) {
      ElMessage.error(error?.message ?? '创建副本失败');
    }
  }

  return {
    batchCopy,
    batchDelete,
    batchLabelRunning,
    batchLabelText,
    batchLabelVisible,
    batchRestart,
    batchRunning,
    batchScale,
    copyOne,
    deleting,
    labelItems,
    openBatchLabel,
    removeRow,
    submitBatchLabel,
  };
}
