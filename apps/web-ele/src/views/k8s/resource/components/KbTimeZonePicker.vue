<script setup lang="ts">
/**
 * 「时区」下拉 —— 对齐原版 KbTimeZonePicker：
 * 分组（亚洲/欧洲/美洲/大洋洲/其他）+ 每项「偏移 + 中文名」，可搜索，占位「选择时区」。
 */
import { TIMEZONE_GROUPS } from '../timeRange';

defineOptions({ name: 'KbTimeZonePicker' });

defineProps<{ modelValue?: string }>();

const emit = defineEmits<{ 'update:modelValue': [value: string] }>();

function onChange(value: string) {
  emit('update:modelValue', value);
}
</script>

<template>
  <el-select
    :model-value="modelValue"
    filterable
    placeholder="选择时区"
    style="width: 100%"
    @update:model-value="onChange"
  >
    <el-option-group
      v-for="group in TIMEZONE_GROUPS"
      :key="group.label"
      :label="group.label"
    >
      <el-option
        v-for="tz in group.timezones"
        :key="tz.value"
        :label="`${tz.offset} ${tz.label}`"
        :value="tz.value"
      >
        <span class="tz-offset">{{ tz.offset }}</span>
        <span class="tz-label">{{ tz.label }}</span>
      </el-option>
    </el-option-group>
  </el-select>
</template>

<style scoped>
.tz-offset {
  margin-right: 8px;
  color: var(--el-text-color-secondary);
}

.tz-label {
  color: var(--el-text-color-primary);
}
</style>
