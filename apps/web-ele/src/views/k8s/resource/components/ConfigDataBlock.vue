<script setup lang="ts">
/**
 * ConfigMap / Secret 的条目区（原版 `configmap-tabs` / `secret-tabs` 的「条目模式」）。
 *
 * 原版实测（43，30895，ConfigMap `alert-platform-env` / Secret `alert-pg`）：
 *   一张卡里按行列出 `KEY = value`（键是 `text-mono`），Secret 的值是**解码后的明文**
 *   （`dsn = postgres://alert:…`）。原版另有「标签页模式」切换（el-tabs），
 *   复刻本轮先落「条目模式」这张卡。
 */
import { computed } from 'vue';

const props = defineProps<{
  /** 对象（ConfigMap / Secret 的原始 apiserver 响应）。 */
  object: any;
  /** 资源名（configmaps / secrets）。 */
  resource: string;
}>();

/** base64 → UTF-8 文本（Secret.data）。 */
function decode(value: string): string {
  try {
    const bin = atob(value);
    const bytes = Uint8Array.from(bin, (c) => c.codePointAt(0) ?? 0);
    return new TextDecoder().decode(bytes);
  } catch {
    return value;
  }
}

interface Entry {
  key: string;
  value: string;
}

/** 条目行（ConfigMap: data；Secret: data 解码；两者都带上 binaryData 的键名）。 */
const entries = computed<Entry[]>(() => {
  const out: Entry[] = [];
  const data = props.object?.data ?? {};
  for (const key of Object.keys(data).toSorted((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    const raw = String(data[key] ?? '');
    out.push({
      key,
      value: props.resource === 'secrets' ? decode(raw) : raw,
    });
  }
  const binary = props.object?.binaryData ?? {};
  for (const key of Object.keys(binary).toSorted((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    out.push({ key, value: '(binary)' });
  }
  return out;
});
</script>

<template>
  <section v-if="entries.length > 0" class="block config-data">
    <div v-for="entry in entries" :key="entry.key" class="config-data__row">
      <span class="config-data__key text-mono">{{ entry.key }}</span>
      <span class="config-data__eq text-mono"> = </span>
      <span class="config-data__value text-mono">{{ entry.value }}</span>
    </div>
  </section>
</template>

<style scoped>
.config-data {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.config-data__row {
  font-size: 13px;
  word-break: break-all;
}

.config-data__key {
  font-weight: 600;
}

.config-data__eq {
  color: var(--el-text-color-secondary);
}
</style>
