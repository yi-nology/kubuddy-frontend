<!--
  「失效时间」筛选控件（对齐原版 DeleteTimePicker）。

  原版口径（kuboard:v4.3.7.2 产物 DeleteTimePicker-Z_GS-tbp.js 反查）：
  · 存活 / 已失效 两态单选（后端 aliveType 只有 alive|dead，没有「全部」）；
  · 「已失效」带 tooltip「已经在 Kubernetes 集群中删除，但是缓存中仍然保留的对象」；
  · 右侧「失效时间:」+ datetimerange（value-format YYYY-MM-DD HH:mm:ss）；
  · 选「存活」时区间选择器禁用；
  · default-time = [2000-02-01 00:00:00, 2000-02-01 23:59:59]；
  · 快捷区间：过去一周 / 过去一个月 / 过去三个月 / 过去半年
    （起点＝那天 00:00:00，终点＝昨天 23:59:59）。
-->
<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  aliveType?: string;
  deleteTime?: string[];
}>();

const emit = defineEmits<{
  (e: 'update:aliveType', v: string): void;
  (e: 'update:deleteTime', v: string[]): void;
}>();

/** 区间起点：那天 00:00:00。 */
function dayStart(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0);
  return x;
}

/** 区间终点：昨天 23:59:59（原版口径：不含今天）。 */
function dayEndBeforeToday(): Date {
  const x = new Date();
  x.setDate(x.getDate() - 1);
  x.setHours(23, 59, 59);
  return x;
}

const shortcuts = computed(() => [
  {
    text: '过去一周',
    value: () => {
      const t = new Date();
      t.setDate(t.getDate() - 7);
      return [dayStart(t), dayEndBeforeToday()];
    },
  },
  {
    text: '过去一个月',
    value: () => {
      const t = new Date();
      t.setMonth(t.getMonth() - 1);
      return [dayStart(t), dayEndBeforeToday()];
    },
  },
  {
    text: '过去三个月',
    value: () => {
      const t = new Date();
      t.setMonth(t.getMonth() - 3);
      return [dayStart(t), dayEndBeforeToday()];
    },
  },
  {
    text: '过去半年',
    value: () => {
      const t = new Date();
      t.setMonth(t.getMonth() - 6);
      return [dayStart(t), dayEndBeforeToday()];
    },
  },
]);
</script>

<template>
  <div class="kb-delete-time">
    <el-radio-group
      :model-value="props.aliveType ?? 'alive'"
      @update:model-value="(v: any) => emit('update:aliveType', String(v))"
    >
      <el-radio value="alive" label="存活" style="margin-right: 10px" />
      <el-radio value="dead" style="margin-right: 10px">
        <el-tooltip
          content="已经在 Kubernetes 集群中删除，但是缓存中仍然保留的对象"
          placement="top"
        >
          <span>已失效</span>
        </el-tooltip>
      </el-radio>
    </el-radio-group>
    <span class="kb-delete-time__label">失效时间:</span>
    <el-date-picker
      :model-value="props.deleteTime ?? []"
      type="datetimerange"
      value-format="YYYY-MM-DD HH:mm:ss"
      :default-time="[
        new Date(2000, 1, 1, 0, 0, 0),
        new Date(2000, 1, 1, 23, 59, 59),
      ]"
      :shortcuts="shortcuts"
      :disabled="(props.aliveType ?? 'alive') === 'alive'"
      @update:model-value="(v: any) => emit('update:deleteTime', v ?? [])"
    />
  </div>
</template>

<style scoped>
.kb-delete-time {
  display: flex;
  gap: var(--kb-space-5);
  align-items: center;
}

.kb-delete-time__label {
  margin-left: var(--kb-space-5);
  color: var(--el-text-color-regular);
}
</style>
