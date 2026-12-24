<script setup lang="ts">
/**
 * 「新增 {kind}」对话框 —— 逐条对齐原版 create-Bc32Dxjm.js（Kuboard v4.3.7.1 实际运行包）。
 *
 * 上游源码摘要（本文件逐条实现，注释里保留原变量名）：
 *
 *   show(req, clusterId = '', namespace = '') {
 *     Object.assign(createRequest, req)
 *     form.clusterId = clusterId; form.namespace = namespace; dialogVisible = true
 *     showFormOption = meta.canCreateFromForm; showYamlOption = meta.canCreateFromYaml
 *     showFormOption && (form.approach = 'form')       // 有表单就默认表单
 *   }
 *   okDisabled = namespaced ? !form.namespace : !form.clusterId
 *   title = 创建 {resource} 对象，其中 resource = i18n（kind.{apiGroup||"api"}.{resource}）
 *
 * 确定（上游 D()）的三步与本文件一致：
 *   ① checkResourceAvailable —— 不可用 ⇒ 弹「资源不可用」提示并 return（不提交）；
 *   ② mapResourceNameToKind —— yaml 方式要用它给的 apiVersion/kind 拼预览内容；
 *   ③ approach=yaml ⇒ 交「从 YAML 创建」弹窗预览保存；approach=form ⇒ 跳表单创建页。
 *
 * 弹窗 DOM 也按实测对齐：width 800 / close-on-click-modal=false，
 * 表单项顺序 Api Group / Resource / 集群 ID / 名称空间（仅命名空间级）/ 创建方式，
 * 创建方式里是 el-radio-group + 「从已有对象复制」链接（.create-approach__copy），
 * 页脚 取消 / 确认。
 *
 * 与原版的差异（有意，逐条）：
 *   ① 「从已有对象复制」的可见性：原版还要过一遍前端权限（hasAuth + auth-scope-type）；
 *      本仓暂无等价的前端 scope 判定 ⇒ 只按「资源可复制 + 集群/名称空间已选」判可见；
 *   ② 「从表单创建」的落点：原版是 /k8s/{clusterId}/{apiVersion}[/namespaces/{ns}]/{resource}
 *      —— 那是每种资源各自的表单页；本仓只有一套通用创建页 ⇒ 跳 /k8s/resource/create
 *      （带 query），表单能力仍以 IngressClass 为准（见 create.vue）；
 *   ③ 可用性检查抛异常时原版什么都不做；本仓如实提示后允许继续。
 */
import type { ClusterKindInfo } from '#/api/core/cluster-cache-ext';

import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';

import { stringify } from 'yaml';

import { ElMessage } from '#/adapter/element-plus';
import { checkResourceAvailable } from '#/api/core/cluster-cache-ext';
import { k8sNamespaces } from '#/api/core/k8s';
import { useClusterStore } from '#/store/cluster';

import {
  createFormPath,
  fullApiVersion,
  hasCreateForm,
  resolveKindInfo,
} from '../helpers';
import { kindLabel } from '../kindNames';
import { isCopyable } from '../objectCopy';
import DuplicateObjectDialog from './DuplicateObjectDialog.vue';
import YamlCreateDialog from './YamlCreateDialog.vue';

defineOptions({ name: 'K8sCreateResourceDialog' });

const emit = defineEmits<{ refresh: [] }>();

/** 新建请求（原版 createRequest）。 */
export interface CreateRequest {
  apiGroup: string;
  /** 原版 meta.canCreateFromForm（后端由 hasCreatePage 映射而来）。 */
  canCreateFromForm?: boolean;
  /** 原版 meta.canCreateFromYaml（后端默认 true）。 */
  canCreateFromYaml?: boolean;
  namespaced: boolean;
  resource: string;
}

const router = useRouter();
const clusterStore = useClusterStore();

const visible = ref(false);
const request = reactive<CreateRequest>({
  apiGroup: '',
  canCreateFromForm: false,
  canCreateFromYaml: false,
  namespaced: false,
  resource: '',
});
const form = reactive<{
  approach: 'form' | 'yaml';
  clusterId: string;
  namespace: string;
}>({ approach: 'yaml', clusterId: '', namespace: '' });

const showFormOption = ref(false);
const showYamlOption = ref(false);
const submitting = ref(false);

/** 资源不可用提示（原版 ResourceUnavailableHintDialog）。 */
const hintVisible = ref(false);
const hint = ref<any>(null);

/** 权威 kind / apiVersion（resource-name-to-kind）。 */
const kindInfo = ref<ClusterKindInfo | null>(null);

/** 「从 YAML 创建」弹窗上下文（列表页新增、创建副本两种来源共用）。 */
const yamlVisible = ref(false);
const yamlText = ref('');
const yamlCtx = reactive({
  apiVersion: 'v1',
  clusterId: '',
  namespace: '',
});
const dupVisible = ref(false);

const clusterOptions = computed(() =>
  (clusterStore.clusters ?? [])
    .map((c: any) => ({
      // 集群标识是 metadata.uid（/k8s-api/:clusterId 只认 uid），显示名是 metadata.name
      id: String(c?.metadata?.uid ?? c?.uid ?? c?.id ?? ''),
      name: String(c?.metadata?.name ?? c?.name ?? ''),
      ready: c?.status?.importStatus === 'success',
    }))
    .filter((c) => c.id),
);

/** 集群下拉：原版 KbSelectCluster ready-status-only ⇒ 只列导入成功的集群。 */
const readyClusters = computed(() => {
  const ready = clusterOptions.value.filter((c) => c.ready);
  return ready.length > 0 ? ready : clusterOptions.value;
});

const namespaces = ref<string[]>([]);
const namespaceCache = new Map<string, string[]>();

const okDisabled = computed(() =>
  request.namespaced ? !form.namespace : !form.clusterId,
);

/**
 * 「从已有对象复制」是否可见（原版计算属性 $）。
 *
 * 原版判据：资源可复制（黑名单）&& 集群已选 &&（命名空间级时）名称空间已选 && 有创建权限。
 * 权限那条本仓暂时无等价物（见文件头差异 ①）。
 */
const canCopy = computed(() => {
  if (!request.resource || !isCopyable(request.resource) || !form.clusterId) {
    return false;
  }
  if (request.namespaced && !form.namespace) return false;
  return true;
});

/** 标题：创建 + kind 显示名 + 对象（前后各一个空格，与上游 i18n 模板一致）。 */
const dialogTitle = computed(
  () => `创建 ${kindLabel(request.apiGroup, request.resource)} 对象`,
);

async function loadNamespaces(clusterId: string): Promise<string[]> {
  if (!clusterId || !request.namespaced) return [];
  const cached = namespaceCache.get(clusterId);
  if (cached) return cached;
  try {
    const res: any = await k8sNamespaces(clusterId);
    const list = (res?.items ?? [])
      .map((item: any) => String(item?.metadata?.name ?? ''))
      .filter(Boolean)
      .toSorted((a: string, b: string) => a.localeCompare(b));
    namespaceCache.set(clusterId, list);
    return list;
  } catch {
    return [];
  }
}

watch(
  () => form.clusterId,
  async (clusterId) => {
    namespaces.value = await loadNamespaces(clusterId);
    // 换集群后原名称空间可能不存在 ⇒ 只有确实在列表里才保留
    if (
      request.namespaced &&
      form.namespace &&
      !namespaces.value.includes(form.namespace)
    ) {
      form.namespace = namespaces.value[0] ?? '';
    }
  },
);

/** 打开对话框（原版 exposed show）。 */
function show(req: CreateRequest, clusterId = '', namespace = '') {
  Object.assign(request, req);
  form.clusterId = clusterId || '';
  form.namespace = namespace || '';
  form.approach = 'yaml';
  visible.value = true;
  showFormOption.value = req.canCreateFromForm === true;
  showYamlOption.value = req.canCreateFromYaml !== false;
  // 有表单可用 ⇒ 默认落在表单（原版同款）
  if (showFormOption.value) form.approach = 'form';
  // 打开时就把权威 kind/apiVersion 取回来：创建副本要用它查对象列表，
  // 不能等到「确认」才解析（否则直接点「从已有对象复制」会拿不到 apiVersion）。
  kindInfo.value = null;
  resolveKindInfo(form.clusterId, request.apiGroup, request.resource).then(
    (info) => {
      if (visible.value) kindInfo.value = info;
    },
  );
  // 打开时补一次名称空间列表（watch 只在集群变化时触发，首次打开不会触发）
  loadNamespaces(form.clusterId).then((list) => {
    namespaces.value = list;
    // 名称空间级资源必须有一个默认值，否则「确认」恒 disabled（上游由列表页当前范围传进来）
    if (request.namespaced && !form.namespace) {
      form.namespace = list[0] ?? '';
    }
  });
}

/** 确定（原版 D()）。 */
async function onConfirm() {
  submitting.value = true;
  try {
    const res: any = await checkResourceAvailable({
      apiGroup: request.apiGroup,
      clusterId: form.clusterId,
      resource: request.resource,
    });
    if (res?.available === false) {
      hint.value = res.hint ?? null;
      hintVisible.value = true;
      return;
    }
  } catch {
    // 原版 catch 里直接 return（点了确定无反应）；本仓如实提示后继续
    ElMessage.warning('资源可用性检查失败，继续创建（接口会返回真实错误）');
  } finally {
    submitting.value = false;
  }

  const info = await resolveKindInfo(
    form.clusterId,
    request.apiGroup,
    request.resource,
  );
  kindInfo.value = info;
  if (!info) {
    ElMessage.error('无法解析该资源类型（resource-name-to-kind 失败）');
    return;
  }

  if (form.approach === 'yaml') {
    openYaml(info);
    return;
  }
  openForm(info);
}

/** YAML 方式：拼上游同款初始内容后交「从 YAML 创建」弹窗。 */
function openYaml(info: ClusterKindInfo) {
  const apiVersion = fullApiVersion(info, request.apiGroup, 'v1');
  const metadata: Record<string, any> = { name: '' };
  // 上游实测渲染顺序是 name 在前、namespace 在后（见 YamlCreateDialog 注释）
  if (request.namespaced && form.namespace) metadata.namespace = form.namespace;
  yamlText.value = stringify(
    { apiVersion, kind: info.kind, metadata },
    { lineWidth: 120 },
  );
  yamlCtx.apiVersion = apiVersion;
  yamlCtx.clusterId = form.clusterId;
  yamlCtx.namespace = request.namespaced ? form.namespace : '';
  yamlVisible.value = true;
}

/**
 * 表单方式：跳通用创建页。
 *
 * 上游：/k8s/{clusterId}/{apiGroup==''?'api/v1':apiVersion}[/namespaces/{ns}]/{resource}
 * （每种资源一个表单页）。本仓只有一套通用创建页 ⇒ 换成同语义的 query 落点。
 */
function openForm(info: ClusterKindInfo) {
  // 前端没有该资源的表单组件 ⇒ 回退「从 YAML 创建」弹窗（而不是跳到列表/空表单页）
  if (!hasCreateForm(info.resource || request.resource)) {
    visible.value = false;
    openYaml(info);
    return;
  }
  visible.value = false;
  const apiVersion = request.apiGroup ? (info.apiVersion ?? 'v1') : 'v1';
  const target = createFormPath({
    apiGroup: request.apiGroup,
    apiVersion,
    clusterId: form.clusterId,
    namespace: request.namespaced ? form.namespace : '',
    resource: info.resource || request.resource,
  });
  if (target) {
    router.push(target).catch(() => undefined);
    return;
  }
  // 上下文不完整时回退到隐藏创建页（保持旧行为）。
  router
    .push({
      path: '/k8s/resource/create',
      query: {
        apiGroup: request.apiGroup,
        apiVersion,
        clusterId: form.clusterId,
        namespace: request.namespaced ? form.namespace : '',
        resource: info.resource || request.resource,
      },
    })
    .catch(() => undefined);
}

/** 「从已有对象复制」：关掉本弹窗，打开创建副本弹窗（原版 A()）。 */
async function openCopy() {
  if (!kindInfo.value) {
    kindInfo.value = await resolveKindInfo(
      form.clusterId,
      request.apiGroup,
      request.resource,
    );
  }
  visible.value = false;
  dupVisible.value = true;
}

/** 创建副本 → 预览 YAML：目标集群/名称空间可能和源不同，改用目标上下文。 */
function onCopyPreview(payload: {
  clusterId: string;
  namespace: string;
  yaml: string;
}) {
  yamlText.value = payload.yaml;
  yamlCtx.clusterId = payload.clusterId;
  yamlCtx.namespace = payload.namespace;
  // 副本目标的 apiVersion 以对象自身为准（跨组复制时更准）
  const matched = payload.yaml.match(/^apiVersion:\s*(\S+)/m);
  yamlCtx.apiVersion = matched?.[1] ?? kindInfo.value?.apiVersion ?? 'v1';
  yamlVisible.value = true;
}

/** YAML 弹窗保存成功 ⇒ 关闭全部并刷新列表（原版 success 回调）。 */
function onSaved() {
  visible.value = false;
  yamlVisible.value = false;
  emit('refresh');
}

defineExpose({ show });
</script>

<template>
  <div>
    <el-dialog
      v-model="visible"
      :close-on-click-modal="false"
      :title="dialogTitle"
      width="800"
    >
      <el-form
        :model="form"
        class="kb-form"
        label-width="120px"
        @submit.prevent
      >
        <el-form-item label="Api Group">
          <span class="text-mono">{{ request.apiGroup }}</span>
        </el-form-item>
        <el-form-item label="Resource">
          <span class="text-mono">{{ request.resource }}</span>
        </el-form-item>
        <el-form-item label="集群 ID" prop="clusterId" required>
          <el-select
            v-model="form.clusterId"
            class="full-width text-mono"
            filterable
          >
            <el-option
              v-for="c in readyClusters"
              :key="c.id"
              :label="c.name"
              :value="c.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          v-if="request.namespaced"
          label="名称空间"
          prop="namespace"
          required
        >
          <el-select v-model="form.namespace" class="full-width" filterable>
            <el-option
              v-for="ns in namespaces"
              :key="ns"
              :label="ns"
              :value="ns"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="创建方式" prop="approach" required>
          <div class="create-approach">
            <el-radio-group v-model="form.approach">
              <el-radio v-if="showFormOption" value="form">从表单创建</el-radio>
              <el-radio v-if="showYamlOption" value="yaml">
                从 YAML 创建
              </el-radio>
            </el-radio-group>
            <el-button
              v-if="canCopy"
              class="create-approach__copy"
              data-testid="create-from-existing"
              link
              type="primary"
              @click="openCopy"
            >
              从已有对象复制
            </el-button>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <div>
          <el-button @click="visible = false">取消</el-button>
          <el-button
            :disabled="okDisabled"
            :loading="submitting"
            type="primary"
            @click="onConfirm"
          >
            确认
          </el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 资源不可用提示（原版 ResourceUnavailableHintDialog） -->
    <el-dialog
      v-model="hintVisible"
      :close-on-click-modal="false"
      :title="hint?.componentName || '资源不可用'"
      width="600"
    >
      <div class="kb-hint">
        <div v-if="hint?.description">{{ hint.description }}</div>
        <div v-if="hint?.installCommand" class="kb-hint__command">
          <el-input :model-value="hint.installCommand" readonly size="small" />
        </div>
        <div v-if="hint?.installDocUrl">
          <a :href="hint.installDocUrl" rel="noreferrer" target="_blank">
            {{ hint.installDocUrl }}
          </a>
        </div>
      </div>
      <template #footer>
        <div>
          <el-button type="primary" @click="hintVisible = false">
            确认
          </el-button>
        </div>
      </template>
    </el-dialog>

    <DuplicateObjectDialog
      v-model="dupVisible"
      :api-group="request.apiGroup"
      :api-version="
        kindInfo?.apiVersion ||
        (request.apiGroup ? `${request.apiGroup}/v1` : 'v1')
      "
      :cluster-id="form.clusterId"
      :namespace="form.namespace"
      :namespaced="request.namespaced"
      :resource="request.resource"
      @preview="onCopyPreview"
    />

    <YamlCreateDialog
      v-model="yamlVisible"
      :api-version="yamlCtx.apiVersion"
      :cluster-id="yamlCtx.clusterId"
      :namespace="yamlCtx.namespace"
      :namespaced="request.namespaced || Boolean(yamlCtx.namespace)"
      :resource="request.resource"
      :yaml="yamlText"
      @saved="onSaved"
    />
  </div>
</template>

<style scoped>
.create-approach {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  align-items: center;
}

.create-approach__copy {
  padding: 0;
}

.full-width {
  width: 100%;
}

.kb-hint {
  display: flex;
  flex-direction: column;
  gap: 8px;
  font-size: 12px;
}

.kb-hint__command {
  font-family: monospace;
}
</style>
