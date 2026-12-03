<script setup lang="ts">
/**
 * KuBuddy Addon 详情页（含快捷链接）。
 *
 * 覆盖原版两个 chunk：
 *   AddonQuickLinks-Q9_g_NEv.js —— 把 addon.spec.quickLinks 渲染成「打开代理目标」的按钮；
 *   AddonConfig-Dm-XfMrg.js      —— addon 配置（写回走 k8s-api PUT，不属于缺口清单）。
 *
 * 数据源（与上游一致）：目标集群 CRD kuboard.cn/v1 的 kuboardaddons，
 * 经 /k8s-api 代理读取；CRD 不存在时上游是**失败态**（页头只剩定位信息），
 * 这里同样只渲染定位信息 + 说明。
 *
 * 快捷链接的打开方式：上游直接 window.open 代理 URL；本仓鉴权只认
 * Authorization 头（见 api/core/k8s-proxy.ts 顶部注释）⇒ 这里改为打开
 * 「端口代理」对话框并把链接 URL 作为初始子路径，由它带令牌发请求。
 */
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';

import { k8sGetPath } from '#/api/core/k8s';
import ServiceProxyDialog from '#/views/k8s/resource/components/ServiceProxyDialog.vue';

defineOptions({ name: 'KubuddyAddonDetail' });

const route = useRoute();

const info = computed(() => ({
  clusterId: String(route.params.clusterId ?? ''),
  name: String(route.params.name ?? ''),
  namespace: String(route.params.namespace ?? ''),
}));

const loading = ref(false);
const error = ref('');
const addon = ref<any>(null);

/** 快捷链接分组（addon.spec.quickLinks）。 */
interface QuickLinkGroup {
  kuboardProxy?: {
    namespace?: string;
    port?: number | string;
    protocol?: string;
    service?: string;
  };
  links?: { target?: string; text?: string; url?: string }[];
}

const groups = computed<QuickLinkGroup[]>(() =>
  Array.isArray(addon.value?.spec?.quickLinks) ? addon.value.spec.quickLinks : [],
);

/** 代理对话框的入参（点链接时填充）。 */
const proxyOpen = ref(false);
const proxyTarget = ref({
  initialPath: '/',
  name: '',
  namespace: '',
});

async function load() {
  if (!info.value.clusterId || !info.value.namespace || !info.value.name) {
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    const path =
      '/apis/kuboard.cn/v1/namespaces/' +
      encodeURIComponent(info.value.namespace) +
      '/kuboardaddons/' +
      encodeURIComponent(info.value.name);
    addon.value = await k8sGetPath(info.value.clusterId, path);
  } catch (error_: any) {
    // CRD 不存在 / addon 不存在 ⇒ 上游同为失败态
    addon.value = null;
    error.value = error_?.message ?? '读取 Addon 失败';
  } finally {
    loading.value = false;
  }
}

function openLink(group: QuickLinkGroup, link: { text?: string; url?: string }) {
  const proxy = group.kuboardProxy;
  if (!proxy?.service) {
    return;
  }
  proxyTarget.value = {
    initialPath: link.url || '/',
    name: proxy.service,
    namespace: proxy.namespace || info.value.namespace,
  };
  proxyOpen.value = true;
}

void load();
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <template #header>Addon 详情</template>
      <el-descriptions :column="2" border>
        <el-descriptions-item label="集群">
          {{ info.clusterId }}
        </el-descriptions-item>
        <el-descriptions-item label="名称空间">
          {{ info.namespace }}
        </el-descriptions-item>
        <el-descriptions-item label="名称">
          {{ info.name }}
        </el-descriptions-item>
        <el-descriptions-item label="版本">
          {{ addon?.spec?.version ?? '-' }}
        </el-descriptions-item>
      </el-descriptions>

      <el-alert
        v-if="error"
        :closable="false"
        :title="error"
        class="mt-4"
        type="warning"
      />
    </el-card>

    <el-card v-if="groups.length > 0" class="mt-4" shadow="never">
      <template #header>快捷链接</template>
      <div v-for="(g, i) in groups" :key="i" class="group">
        <div class="group-head">
          <span class="target">
            {{ g.kuboardProxy?.namespace }} / {{ g.kuboardProxy?.service }} :
            {{ g.kuboardProxy?.port }}
          </span>
          <el-tag size="small" type="info">
            {{ g.kuboardProxy?.protocol || 'http:' }}
          </el-tag>
        </div>
        <div class="links">
          <el-button
            v-for="(l, j) in g.links ?? []"
            :key="j"
            :data-testid="`quick-link-${ i }-${ j}`"
            size="small"
            @click="openLink(g, l)"
          >
            {{ l.text || l.url }}
          </el-button>
        </div>
      </div>
    </el-card>

    <ServiceProxyDialog
      v-model="proxyOpen"
      :cluster-id="info.clusterId"
      :initial-path="proxyTarget.initialPath"
      :name="proxyTarget.name"
      :namespace="proxyTarget.namespace"
      resource="services"
    />
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.mt-4 {
  margin-top: 16px;
}

.group {
  padding: 8px 0;
  border-bottom: 1px dashed var(--el-border-color);
}

.group-head {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}

.target {
  font-family: monospace;
  font-size: 12px;
}

.links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
