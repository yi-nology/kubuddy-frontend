<script setup lang="ts">
/**
 * Kuboard 详情页通用面板。
 *
 * 语义沿用原版「错误信息」面板（请求 Method / 请求 URL / 响应状态 / 错误消息）
 * + 正常态的字段描述表。
 */
import { computed } from 'vue';

defineOptions({ name: 'DetailPanel' });

const props = defineProps<{
  /** 错误消息。 */
  error?: string;
  /** 加载中。 */
  loading?: boolean;
  /** 请求 URL（出错时展示）。 */
  requestUrl?: string;
  /** 字段描述。 */
  rows?: { label: string; value: string }[];
}>();

const method = 'GET';

const errorRows = computed(() => [
  { label: '请求 Method', value: method },
  { label: '请求 URL', value: props.requestUrl ?? '' },
  { label: '响应状态', value: props.error ? 'error' : '' },
  { label: '错误消息', value: props.error ?? '' },
]);
</script>

<template>
  <div v-loading="loading" class="detail-panel">
    <el-alert
      v-if="error"
      class="mb-4"
      :closable="false"
      title="加载失败"
      type="error"
    >
      <el-descriptions :column="1" size="small">
        <el-descriptions-item
          v-for="row in errorRows"
          :key="row.label"
          :label="row.label"
        >
          {{ row.value }}
        </el-descriptions-item>
      </el-descriptions>
    </el-alert>

    <el-descriptions v-else :column="2" border>
      <el-descriptions-item
        v-for="row in rows ?? []"
        :key="row.label"
        :label="row.label"
      >
        <pre class="raw">{{ row.value }}</pre>
      </el-descriptions-item>
    </el-descriptions>
  </div>
</template>

<style scoped>
.detail-panel {
  padding: 12px;
}

.mb-4 {
  margin-bottom: 16px;
}

.raw {
  margin: 0;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}
</style>
