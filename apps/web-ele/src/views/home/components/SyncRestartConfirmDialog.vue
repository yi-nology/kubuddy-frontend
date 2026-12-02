<script setup lang="ts">
/**
 * 重启同步确认框（对齐上游 Kuboard v4.3.7.1 的 SyncRestartConfirmDialog）。
 *
 * 上游是对「选中的同步任务」逐个重启（并提示哪些会被跳过）；
 * 复刻端后端提供的是**集群级**重启动作
 *   POST /api/cluster.kuboard.cn/v4/cluster/{uid}/restart-full-sync
 * ⇒ 这里做同款确认交互（先看清影响再确认），作用对象是集群的全量同步。
 */
import { computed, ref } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { restartFullSync } from '#/api/core/cluster';

defineOptions({ name: 'SyncRestartConfirmDialog' });

const props = defineProps<{
  /** 集群 uid。 */
  clusterId: string;
  /** 集群名。 */
  clusterName?: string;
  modelValue: boolean;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

const submitting = ref(false);

/** 确认重启。 */
async function onConfirm() {
  if (!props.clusterId) return;
  submitting.value = true;
  try {
    const res: any = await restartFullSync(props.clusterId);
    const skipped = Number(res?.skippedCount ?? 0);
    const retried = Number(res?.retriedCount ?? 0);
    ElMessage.success(
      skipped > 0
        ? `已重启 ${retried} 个资源的同步，跳过 ${skipped} 个`
        : `已重启 ${retried || res?.requestedCount || 0} 个资源的同步`,
    );
    visible.value = false;
  } catch (error: any) {
    ElMessage.error(`重启失败：${error?.message ?? String(error)}`);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    title="确认重启集群同步？"
    width="480px"
    :close-on-click-modal="false"
  >
    <p>
      确定要重启集群
      <strong>{{ clusterName || clusterId }}</strong>
      的全量同步吗？
    </p>
    <ul class="restart-hints">
      <li>将重新拉取该集群的全部资源。</li>
      <li>重启期间该集群的缓存数据可能短暂陈旧。</li>
      <li>不影响其它集群的同步连接与缓存数据。</li>
    </ul>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="submitting" type="primary" @click="onConfirm">
        确认重启
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.restart-hints {
  padding-left: 18px;
  margin: 0;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
</style>
