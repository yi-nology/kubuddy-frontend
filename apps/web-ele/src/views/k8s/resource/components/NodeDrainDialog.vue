<script setup lang="ts">
import { computed, ref, watch } from 'vue';

/**
 * 节点「清空节点」（排空节点）对话框（原版实测 30895，2026-12-18，外部 DOM/网络）：
 *
 *   标题：排空节点（宽 60%）
 *   表单项：
 *     · Force（el-switch，默认关）
 *     · Grace period（el-radio-group）：
 *         - 使用 Pod .spec.terminationGracePeriodSeconds 字段值（默认）
 *         - 使用自定义值 ⇒ 出现 el-input（后置「秒」）
 *   底部：取消 / 确认
 *   点「确认」⇒ ElMessageBox「提示 / 此操作将排空节点上所有的 Pod, 是否继续? / 取消 · 确定」
 *   点「确定」⇒ ① PATCH 节点 [{op:add,path:/spec/unschedulable,value:true}]
 *              ② 逐个 POST /api/v1/namespaces/<ns>/pods/<name>/eviction
 *                 deleteOptions：Force ⇒ propagationPolicy=Orphan；
 *                                自定义宽限 ⇒ gracePeriodSeconds=N；
 *                                默认 ⇒ {}（由 Pod 自己 spec 决定）
 *              ③ 成功逐条 ElMessage「已成功驱逐容器组 <ns> / <name>.」
 */
import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { k8sEvictPod, k8sGetPath, k8sJsonPatchPath } from '#/api/core/k8s';

defineOptions({ name: 'NodeDrainDialog' });

const props = defineProps<{
  clusterId: string;
  modelValue: boolean;
  nodeName: string;
}>();

const emit = defineEmits<{
  done: [];
  'update:modelValue': [boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

const force = ref(false);
const graceMode = ref<'default' | 'specified'>('default');
const graceSeconds = ref('');
const busy = ref(false);

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      force.value = false;
      graceMode.value = 'default';
      graceSeconds.value = '';
      busy.value = false;
    }
  },
);

/** 组装 Eviction 的 deleteOptions（原版实测三种组合）。 */
function deleteOptions(): Record<string, unknown> {
  const options: Record<string, unknown> = {};
  if (force.value) options.propagationPolicy = 'Orphan';
  if (graceMode.value === 'specified') {
    const n = Number.parseInt(graceSeconds.value, 10);
    options.gracePeriodSeconds = Number.isFinite(n) ? n : 0;
  }
  return options;
}

async function confirm() {
  if (busy.value) return;
  try {
    await ElMessageBox.confirm(
      '此操作将排空节点上所有的 Pod, 是否继续?',
      '提示',
      { confirmButtonText: '确定', cancelButtonText: '取消', type: 'warning' },
    );
  } catch {
    return;
  }
  busy.value = true;
  const { clusterId, nodeName } = props;
  try {
    // ① 封禁节点：JSON Patch（原版 Content-Type application/json-patch+json）。
    await k8sJsonPatchPath(
      clusterId,
      `/api/v1/nodes/${encodeURIComponent(nodeName)}`,
      [{ op: 'add', path: '/spec/unschedulable', value: true }],
    );
    // ② 该节点上的全部容器组（原版不区分归属控制器，DaemonSet 的也发 eviction）。
    const list = await k8sGetPath(
      clusterId,
      `/api/v1/pods?fieldSelector=${encodeURIComponent(`spec.nodeName=${nodeName}`)}`,
    );
    const pods: any[] = list?.items ?? [];
    const options = deleteOptions();
    for (const pod of pods) {
      const ns = pod.metadata?.namespace;
      const name = pod.metadata?.name;
      if (!ns || !name) continue;
      try {
        await k8sEvictPod(clusterId, ns, name, options);
        ElMessage.success(`已成功驱逐容器组 ${ns} / ${name}.`);
      } catch (error_: any) {
        ElMessage.error(
          `驱逐容器组 ${ns} / ${name}. 失败：${error_?.message ?? '未知错误'}`,
        );
      }
    }
    visible.value = false;
    emit('done');
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '排空节点失败');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="排空节点" width="60%">
    <el-form label-width="100px">
      <el-form-item label="Force">
        <el-switch v-model="force" />
      </el-form-item>
      <el-form-item label="Grace period">
        <el-radio-group v-model="graceMode">
          <p class="node-drain__option node-drain__option--first">
            <el-radio value="default">
              使用 Pod .spec.terminationGracePeriodSeconds 字段值
            </el-radio>
          </p>
          <p class="node-drain__option">
            <el-radio value="specified">使用自定义值</el-radio>
          </p>
        </el-radio-group>
        <el-input
          v-if="graceMode === 'specified'"
          v-model="graceSeconds"
          class="node-drain__grace"
          type="text"
        >
          <template #append>秒</template>
        </el-input>
      </el-form-item>
    </el-form>
    <template #footer>
      <div>
        <el-button @click="visible = false">取消</el-button>
        <el-button :loading="busy" type="primary" @click="confirm">
          确认
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<style scoped>
.node-drain__grace {
  width: 160px;
  margin-left: 12px;
}

.node-drain__option {
  margin-bottom: 8px;
}

.node-drain__option--first {
  margin-right: 20px;
}
</style>
