<script setup lang="ts">
import type { KuboardProxyDiscovery, ProxyMethod } from '#/api/core/k8s-proxy';

import { computed, ref, watch } from 'vue';

/**
 * KuboardProxy 端口代理对话框。
 *
 * 覆盖上游 6 条端点：
 *   GET …/proxy-discover/{port}  （取签名与代理配置）
 *   GET/POST/PUT/PATCH/DELETE …/{protocol}:{name}:{port}/proxy/{*path}
 *
 * 原版对应 chunk：KuboardProxy-4sR22e5z.js（对话框）、
 * kuboard-proxy-DP7Y9RI7.js（客户端 lib，负责 discover + 写 cookie）。
 *
 * ⚠️ 为什么不直接 window.open 代理 URL：
 *   转发路由在命名空间级鉴权里读 auth context（Bearer 令牌），而浏览器
 *   **导航请求带不了自定义头**（本仓 pkg/auth 只认 Authorization，不认
 *   cookie / query 传令牌）⇒ 直接导航必然 401。所以这里统一走 requestClient，
 *   需要「像页面一样看」时再拿 Blob 造一个同源 URL 交给 window.open。
 */
import { ElMessage } from '#/adapter/element-plus';
import { k8sGetPath } from '#/api/core/k8s';
import {
  buildProxyPath,
  callProxy,
  clearProxyCookie,
  proxyDiscover,
  setProxyCookie,
} from '#/api/core/k8s-proxy';

defineOptions({ name: 'ServiceProxyDialog' });

const props = defineProps<{
  clusterId: string;
  /**
   * 打开时的初始子路径（Addon 快捷链接会把链接 URL 直接带进来）。
   * 例：'/grafana/login'。
   */
  initialPath?: string;
  /** 打开时预选的端口（行级「访问」按所选端口直达）。 */
  initialPort?: number;
  modelValue: boolean;
  name: string;
  namespace: string;
  /** services 或 pods。 */
  resource: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

const loading = ref(false);
const error = ref('');
const ports = ref<{ label: string; value: number }[]>([]);
const port = ref<null | number>(null);
const discovery = ref<KuboardProxyDiscovery | null>(null);
const discovering = ref(false);

const method = ref<ProxyMethod>('GET');
const subPath = ref('/');
const body = ref('');
const calling = ref(false);
const result = ref<null | { body: string; status: number; type: string }>(null);

/** 从对象里取端口清单（Service 取 spec.ports，Pod 取 containers[].ports）。 */
function extractPorts(obj: any): { label: string; value: number }[] {
  if (props.resource === 'services') {
    return (obj?.spec?.ports ?? []).map((p: any) => ({
      label: `${(p.name ? `${p.name} / ` : '') + p.port}/${p.protocol ?? 'TCP'}`,
      value: Number(p.port),
    }));
  }
  const out: { label: string; value: number }[] = [];
  for (const c of obj?.spec?.containers ?? []) {
    for (const p of c?.ports ?? []) {
      out.push({
        label: `${(c.name ?? '') + (p.name ? ` / ${p.name}` : '')} : ${
          p.containerPort
        }`,
        value: Number(p.containerPort),
      });
    }
  }
  return out;
}

async function loadPorts() {
  loading.value = true;
  error.value = '';
  try {
    const path = `/api/v1/namespaces/${encodeURIComponent(props.namespace)}/${
      props.resource
    }/${encodeURIComponent(props.name)}`;
    const obj = await k8sGetPath(props.clusterId, path);
    ports.value = extractPorts(obj);
    port.value = props.initialPort ?? ports.value[0]?.value ?? null;
  } catch (error_: any) {
    error.value = error_?.message ?? '读取端口失败';
  } finally {
    loading.value = false;
  }
}

async function discover() {
  if (port.value === null) {
    ElMessage.warning('请选择端口');
    return;
  }
  discovering.value = true;
  error.value = '';
  try {
    const res = await proxyDiscover({
      clusterId: props.clusterId,
      name: props.name,
      namespace: props.namespace,
      port: port.value,
      resource: props.resource,
    });
    discovery.value = res;
    // 签名必须落到 cookie，转发路由会校验它（含 TTL 与 HMAC）
    setProxyCookie(res?.sign ?? '');
  } catch (error_: any) {
    discovery.value = null;
    error.value = error_?.message ?? '服务发现失败';
  } finally {
    discovering.value = false;
  }
}

/** 拼一次完整的转发路径。 */
function proxyPath() {
  const cluster = discovery.value?.clusterName || props.clusterId;
  return buildProxyPath({
    cluster,
    name: props.name,
    namespace: props.namespace,
    path: subPath.value,
    port: port.value ?? 0,
    protocol: 'http',
    resource: props.resource,
  });
}

/** 把响应体转成可展示文本（Blob / 对象 / 字符串都兜住）。 */
async function renderBody(raw: any): Promise<string> {
  if (raw === undefined || raw === null) {
    return '';
  }
  if (typeof raw === 'string') {
    return raw;
  }
  if (raw instanceof Blob) {
    return await raw.text();
  }
  try {
    return JSON.stringify(raw, null, 2);
  } catch {
    return String(raw);
  }
}

async function send() {
  if (!discovery.value) {
    ElMessage.warning('先做一次服务发现');
    return;
  }
  calling.value = true;
  result.value = null;
  try {
    const res = await callProxy({
      body: method.value === 'GET' ? undefined : body.value,
      method: method.value,
      path: proxyPath(),
    });
    const text = await renderBody(res.body);
    result.value = {
      body: text.length > 4000 ? `${text.slice(0, 4000)}…` : text,
      status: res.status,
      type: res.contentType,
    };
  } catch (error_: any) {
    result.value = {
      body: String(error_?.message ?? error_),
      status: Number(error_?.status ?? 0),
      type: 'error',
    };
  } finally {
    calling.value = false;
  }
}

/** 用 Blob 造同源 URL 在新窗口渲染（适合 HTML/文本响应）。 */
async function openInWindow() {
  if (!discovery.value) {
    ElMessage.warning('先做一次服务发现');
    return;
  }
  try {
    const res = await callProxy({ method: 'GET', path: proxyPath() });
    const blob =
      res.body instanceof Blob
        ? res.body
        : new Blob([await renderBody(res.body)], {
            type: res.contentType || 'text/plain',
          });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error_: any) {
    ElMessage.error(`打开失败：${error_?.message ?? '未知错误'}`);
  }
}

watch(visible, (open) => {
  if (open) {
    result.value = null;
    discovery.value = null;
    subPath.value = props.initialPath || '/';
    body.value = '';
    method.value = 'GET';
    void loadPorts();
  } else {
    clearProxyCookie();
  }
});
</script>

<template>
  <el-dialog v-model="visible" append-to-body title="端口代理" width="720px">
    <el-alert
      :closable="false"
      show-icon
      title="容器内应用必须能处理所选协议；签名带 TTL，过期后需重新服务发现"
      type="info"
    />

    <el-alert
      v-if="error"
      :closable="false"
      :title="error"
      class="mt-3"
      type="error"
    />

    <el-form class="mt-3" label-width="96px">
      <el-form-item label="端口">
        <el-select v-model="port" :loading="loading" placeholder="选择端口">
          <el-option
            v-for="p in ports"
            :key="p.value"
            :label="p.label"
            :value="p.value"
          />
        </el-select>
        <el-button :loading="discovering" class="ml-2" @click="discover">
          服务发现
        </el-button>
      </el-form-item>
    </el-form>

    <el-descriptions v-if="discovery" :column="2" border size="small">
      <el-descriptions-item label="目标 IP">
        {{ discovery.clusterIP || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="集群名">
        {{ discovery.clusterName || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="用户 Header">
        {{ discovery.userHeader || '未设置' }}
      </el-descriptions-item>
      <el-descriptions-item label="组 Header">
        {{ discovery.groupsHeader || '未设置' }}
      </el-descriptions-item>
      <el-descriptions-item label="Cookie TTL">
        {{ discovery.cookieTTL || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="禁用 Rebase">
        {{ discovery.disableRebase || 'false' }}
      </el-descriptions-item>
    </el-descriptions>

    <el-divider content-position="left">代理请求</el-divider>
    <div class="row">
      <el-select v-model="method" style="width: 110px">
        <el-option label="GET" value="GET" />
        <el-option label="POST" value="POST" />
        <el-option label="PUT" value="PUT" />
        <el-option label="PATCH" value="PATCH" />
        <el-option label="DELETE" value="DELETE" />
      </el-select>
      <el-input v-model="subPath" placeholder="/" />
      <el-button
        :loading="calling"
        data-testid="btn-proxy-send"
        type="primary"
        @click="send"
      >
        发送
      </el-button>
      <el-button @click="openInWindow">新窗口打开</el-button>
    </div>
    <el-input
      v-if="method !== 'GET'"
      v-model="body"
      :rows="4"
      class="mt-2"
      placeholder="请求体（JSON）"
      type="textarea"
    />

    <div v-if="result" class="mt-3">
      <el-alert
        :closable="false"
        :title="`HTTP ${result.status} ${result.type}`"
        type="success"
      />
      <pre class="raw">{{ result.body }}</pre>
    </div>
  </el-dialog>
</template>

<style scoped>
.row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.mt-2 {
  margin-top: 8px;
}

.mt-3 {
  margin-top: 12px;
}

.ml-2 {
  margin-left: 8px;
}

.raw {
  padding: 8px;
  margin: 8px 0 0;
  overflow: auto;
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
  background: var(--el-fill-color-light);
}
</style>
