<script setup lang="ts">
/**
 * 通用 K8s 资源编辑页（YAML 编辑器）。
 *
 * 路由来源（后端菜单动态生成，biz/service/menu.go）：
 *   /k8s/:clusterId/{api|apiGroup}/:version[/namespaces/:namespace]/{resource}/:name/edit
 * ⇒ vue-router 直接把 clusterId / version / namespace / resource / name 解析进 route.params。
 *
 * 取数与保存都走 /k8s-api/:clusterId/*path 代理（后端支持 GET/PUT/PATCH/DELETE）。
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { parse, stringify } from 'yaml';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

defineOptions({ name: 'K8sResourceEdit' });

const route = useRoute();
const router = useRouter();

const yamlText = ref('');
const loading = ref(false);
const saving = ref(false);
const obj = ref<any>(null);

/** 资源定位信息（params 优先，path 兜底）。 */
const info = computed(() => {
  const p = route.params as Record<string, string>;
  const segs = route.path.split('/').filter(Boolean);
  // /k8s/{group|api}/{version}[/namespaces/{ns}]/{resource}/{name}/edit
  const groupSeg = p.group ?? segs[1] ?? 'api';
  const apiGroup = groupSeg === 'api' ? '' : groupSeg;
  const version = p.version ?? segs[2] ?? 'v1';
  const ns = p.namespace ?? '';
  const resource = p.resource ?? segs[segs.length - 3] ?? '';
  const name = p.name ?? segs[segs.length - 2] ?? '';
  const clusterId = p.clusterId ?? segs[0] ?? '';
  return { apiGroup, clusterId, name, namespace: ns, resource, version };
});

/** 对象在 apiserver 里的绝对路径（不含 /k8s-api 前缀）。 */
const objectPath = computed(() => {
  const { apiGroup, clusterId, name, namespace, resource, version } =
    info.value;
  if (!clusterId || !resource || !name) return '';
  const base = apiGroup ? `/apis/${apiGroup}/${version}` : `/api/${version}`;
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s-api/${clusterId}${base}${ns}/${resource}/${name}`;
});

async function load() {
  if (!objectPath.value) {
    ElMessage.warning('无法从路由解析出资源定位信息');
    return;
  }
  loading.value = true;
  try {
    // ⚠️ 必须走 requestClient：裸 fetch 不会带 Bearer 头，后端会 401。
    const res: any = await requestClient.get<any>(objectPath.value);
    obj.value = res;
    yamlText.value = stringify(res, { lineWidth: 120 });
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载对象失败');
  } finally {
    loading.value = false;
  }
}

async function save() {
  if (!objectPath.value) return;
  let payload: any;
  try {
    payload = parse(yamlText.value);
  } catch (error: any) {
    ElMessage.error(`YAML 解析失败：${error?.message ?? error}`);
    return;
  }
  saving.value = true;
  try {
    await requestClient.put<any>(objectPath.value, payload);
    ElMessage.success('保存成功');
    await load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="resource-edit">
    <el-descriptions :column="4" border size="small">
      <el-descriptions-item label="集群">
        {{ info.clusterId }}
      </el-descriptions-item>
      <el-descriptions-item label="资源分组">
        {{ info.apiGroup || '（核心组）' }}
      </el-descriptions-item>
      <el-descriptions-item label="资源">
        {{ info.resource }}
      </el-descriptions-item>
      <el-descriptions-item label="名称">{{ info.name }}</el-descriptions-item>
      <el-descriptions-item label="命名空间">
        {{ info.namespace || '（集群级）' }}
      </el-descriptions-item>
      <el-descriptions-item label="版本">
        {{ info.version }}
      </el-descriptions-item>
      <el-descriptions-item label="API 路径" :span="2">
        {{ objectPath }}
      </el-descriptions-item>
    </el-descriptions>

    <div class="toolbar">
      <el-button @click="load">重新加载</el-button>
      <el-button :disabled="loading" type="primary" @click="save">
        保存
      </el-button>
      <el-button @click="router.back()">返回</el-button>
      <span class="tip">直接编辑 YAML，保存时 PUT 回 apiserver</span>
    </div>

    <el-input
      v-model="yamlText"
      class="yaml-input"
      :rows="28"
      type="textarea"
    />
  </div>
</template>

<style scoped>
.resource-edit {
  padding: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 12px 0;
}

.tip {
  margin-left: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.yaml-input :deep(textarea) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px;
  line-height: 1.5;
}
</style>
