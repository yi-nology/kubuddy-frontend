<script setup lang="ts">
/**
 * Ingress 详情的两块（原版 `el-card is-never-shadow` 两张卡，43 实测 30895，2026-12-18）。
 *
 * 原版逐字（30895，`deepflow-ingress-demo/demo-web`）：
 *   「基本信息 / 元数据 / 名称 demo-web / 命名空间 deepflow-ingress-demo / 标签 - / 注解 …」
 *   「详细信息 / 路由规则 / Rule 1 ingress-demo.local / 路径 路径类型 服务名称 服务端口 /
 *     / Prefix demo-web 80 / TLS 配置 无 TLS 配置 / 默认后端 无默认后端 / 状态 / 入口地址 10.43.141.192」
 */
import { computed } from 'vue';

defineOptions({ name: 'IngressDetailBlocks' });

const props = defineProps<{
  /** Ingress 对象（networking.k8s.io/v1）。 */
  ingress: any;
}>();

interface RuleRow {
  host: string;
  path: string;
  pathType: string;
  port: string;
  rule: string;
  service: string;
}

const rules = computed<RuleRow[]>(() => {
  const out: RuleRow[] = [];
  const list: any[] = props.ingress?.spec?.rules ?? [];
  list.forEach((r, index) => {
    const paths: any[] = r?.http?.paths ?? [];
    for (const p of paths) {
      const backend = p?.backend?.service ?? {};
      const port =
        backend?.port?.number === undefined
          ? String(backend?.port?.name ?? '-')
          : String(backend.port.number);
      out.push({
        host: String(r?.host ?? '-'),
        path: String(p?.path ?? '-'),
        pathType: String(p?.pathType ?? '-'),
        port,
        rule: `Rule ${index + 1}`,
        service: String(backend?.name ?? '-'),
      });
    }
  });
  return out;
});

const tls = computed<string>(() => {
  const list: any[] = props.ingress?.spec?.tls ?? [];
  if (list.length === 0) return '无 TLS 配置';
  return list
    .map(
      (t) => `${(t?.hosts ?? []).join(', ') || '*'} → ${t?.secretName ?? '-'}`,
    )
    .join('；');
});

const defaultBackend = computed<string>(() => {
  const b = props.ingress?.spec?.defaultBackend;
  if (!b) return '无默认后端';
  const svc = b?.service ?? {};
  return svc?.name
    ? `${svc.name}:${svc?.port?.number ?? svc?.port?.name ?? '-'}`
    : '-';
});

const annotations = computed<{ key: string; value: string }[]>(() => {
  const raw = props.ingress?.metadata?.annotations ?? {};
  return Object.keys(raw)
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => ({ key, value: String(raw[key] ?? '') }));
});

const labels = computed<{ key: string; value: string }[]>(() => {
  const raw = props.ingress?.metadata?.labels ?? {};
  return Object.keys(raw)
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => ({ key, value: String(raw[key] ?? '') }));
});

const loadBalancer = computed<string>(() => {
  const ing: any[] = props.ingress?.status?.loadBalancer?.ingress ?? [];
  const ips = ing.map((i) => i?.ip ?? i?.hostname).filter(Boolean);
  return ips.length > 0 ? ips.join(', ') : '-';
});
</script>

<template>
  <div class="ingress-detail">
    <section class="ing-card">
      <div class="ing-card__title">基本信息</div>
      <div class="ing-card__sub">元数据</div>
      <el-descriptions :column="1" border size="small">
        <el-descriptions-item label="名称">
          <span class="text-mono">{{ ingress?.metadata?.name }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="命名空间">
          <span class="text-mono">{{ ingress?.metadata?.namespace }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="标签">
          <template v-if="labels.length > 0">
            <div v-for="kv in labels" :key="kv.key" class="ing-kv text-mono">
              {{ kv.key }}: {{ kv.value }}
            </div>
          </template>
          <template v-else>-</template>
        </el-descriptions-item>
        <el-descriptions-item label="注解">
          <template v-if="annotations.length > 0">
            <div
              v-for="kv in annotations"
              :key="kv.key"
              class="ing-kv text-mono"
            >
              {{ kv.key }}: {{ kv.value }}
            </div>
          </template>
          <template v-else>-</template>
        </el-descriptions-item>
      </el-descriptions>
    </section>

    <section class="ing-card">
      <div class="ing-card__title">详细信息</div>
      <div class="ing-card__sub">路由规则</div>
      <div v-for="(r, index) in rules" :key="index" class="ing-rule">
        <div class="ing-rule__head">
          <span class="ing-rule__name">{{ r.rule }}</span>
          <span class="text-mono">{{ r.host }}</span>
        </div>
        <el-table :data="[r]" border size="small">
          <el-table-column label="路径" prop="path" width="120" />
          <el-table-column label="路径类型" prop="pathType" width="120" />
          <el-table-column label="服务名称" prop="service" />
          <el-table-column label="服务端口" prop="port" width="110" />
        </el-table>
      </div>

      <el-descriptions class="mt-3" :column="1" border size="small">
        <el-descriptions-item label="TLS 配置">
          {{ tls }}
        </el-descriptions-item>
        <el-descriptions-item label="默认后端">
          {{ defaultBackend }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          入口地址
          <span class="text-mono">{{ loadBalancer }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </section>
  </div>
</template>

<style scoped>
.ingress-detail {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ing-card {
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 4px;
}

.ing-card__title {
  margin-bottom: 4px;
  font-size: 14px;
  font-weight: 600;
}

.ing-card__sub {
  margin-bottom: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.ing-kv {
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}

.ing-rule {
  margin-bottom: 10px;
}

.ing-rule__head {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin-bottom: 4px;
  font-size: 13px;
}

.ing-rule__name {
  font-weight: 600;
}
</style>
