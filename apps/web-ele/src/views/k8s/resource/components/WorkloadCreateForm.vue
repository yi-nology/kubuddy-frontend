<script lang="ts" setup>
/**
 * 工作负载「从表单创建」页 —— 对齐原版 Kuboard v4.3.7.1 的创建向导。
 *
 * 上游真相源（实测，pod 内 WebDriver 逐项取证）：
 *
 *   页头  URL /k8s/{clusterId}/apps/v1/namespaces/{ns}/deployments
 *        标题「新增部署」（20px/600） + 官方文档/API 参考 外链 + 取消/保存（74x32，拼接圆角 8px）
 *   页签  基本信息 / 部署策略 / 容器组模板（40px 高，bg rgb(249,250,251)，激活色 rgb(57,90,143)）
 *   行    每行 = 120px 标签列（左侧 el-checkbox 兼作「是否启用」开关，必填项 disabled+checked）
 *               + 说明条（13px/700 白字，bg rgb(57,90,143)，高 28，padding 0 10px，行距 margin-bottom 12px）
 *               + 控件区；卡片 padding 20px、border 1px solid rgb(238,240,243)、下圆角 12px。
 *
 *   基本信息：名称空间（必填、只读 mono）/ 名称（必填、mono、placeholder "deployments name"）
 *             / 标签（说明「其他组件可以使用此标签检索当前控制器」+ 复选「同步修改 .spec.selector.matchLabels」默认勾选 + 新增）
 *             / 注解（新增）
 *   部署策略：标签选择器（必填；复选「始终与 .metadata.labels 保持一致」「同步修改 .spec.template.metadata.labels」默认勾选 + 新增）
 *             / 副本数（必填，默认 1）/ 更新策略（默认收起）/ 历史版本数（默认收起，默认 10）
 *             / 最小就绪时间（默认展开，0 + 「秒」）/ 截止时间（默认收起，默认 600）/ 暂停（默认关）
 *   容器组模板：「添加初始化容器」「添加工作容器」在外层页签内、内层页签上方（原版实测始终可见）；内层页签 基本信息 / 容器信息 / 数据卷 / 容器组，
 *             空态文案「请先选择一个容器」；容器字段 名称 / 镜像标签 / 镜像仓库密文 / 镜像拉取策略
 *             （Always / IfNotPresent / Never）。
 *
 * 与上游的**有意偏差**（报告中逐条登记）：
 *   ① 落点路由：上游在列表路由原地渲染向导，复刻落在隐藏路由 /k8s/resource/create（URL 不同，页面内容对齐）；
 *   ② 暂只开 deployments（其余工作负载 kind 仍走通用 YAML 创建页）；
 *   ③ 更新策略 / 历史版本数 / 截止时间 的**展开态**原版默认收起、未取到其内部控件 ⇒ 复刻按 K8s 语义补最小实现；
 *   ④ 「数据卷」页签原版内容未取到 ⇒ 明确标注未实现，不摆假控件；
 *   ⑤ 「从表单创建」的镜像仓库密文列表取当前名称空间的 Secrets（原版同样来源）。
 */
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

interface FormInfo {
  apiGroup: string;
  clusterId: string;
  namespace: string;
  resource: string;
  version: string;
}

const props = defineProps<{ info: FormInfo }>();

const router = useRouter();

/** 各类工作负载在向导里的文案/文档外链（只登记已取证项，其余 kind 不开表单）。 */
const KINDS: Record<
  string,
  { apiUrl: string; docUrl: string; kind: string; title: string }
> = {
  deployments: {
    docUrl:
      'https://kubernetes.io/zh-cn/docs/concepts/workloads/controllers/deployment/',
    apiUrl:
      'https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/workload-resources/deployment-v1/',
    kind: 'Deployment',
    title: '新增部署',
  },
};

const kindCfg = computed(
  () => KINDS[props.info.resource] ?? KINDS.deployments!,
);

const topTab = ref<'metadata' | 'strategy' | 'template'>('metadata');
const innerTab = ref<'basic' | 'container' | 'group' | 'volume'>('container');

/* ---------------- 基本信息 ---------------- */
const name = ref('');
const labelRows = ref<Array<{ key: string; value: string }>>([]);
const annotationRows = ref<Array<{ key: string; value: string }>>([]);
const syncSpecSelector = ref(true);

/* ---------------- 部署策略 ---------------- */
const selectorRows = ref<Array<{ key: string; value: string }>>([]);
const selectorKeepMeta = ref(true);
const selectorSyncTemplate = ref(true);
const replicas = ref(1);
const strategyOn = ref(false);
const strategyType = ref<'Recreate' | 'RollingUpdate'>('RollingUpdate');
const maxSurge = ref('25%');
const maxUnavailable = ref('25%');
const revisionHistoryOn = ref(false);
const revisionHistoryLimit = ref(10);
const minReadyOn = ref(true);
const minReadySeconds = ref(0);
const deadlineOn = ref(false);
const progressDeadlineSeconds = ref(600);
const paused = ref(false);

/* ---------------- 容器组模板 ---------------- */
interface ContainerRow {
  image: string;
  imagePullPolicy: 'Always' | 'IfNotPresent' | 'Never';
  imagePullSecret: string;
  key: number;
  kind: 'init' | 'work';
  name: string;
}

let seq = 0;
const containers = ref<ContainerRow[]>([]);
const activeKey = ref<null | number>(null);
const pullSecrets = ref<string[]>([]);
const podLabelRows = ref<Array<{ key: string; value: string }>>([]);
const podAnnotationRows = ref<Array<{ key: string; value: string }>>([]);

const activeContainer = computed(
  () => containers.value.find((c) => c.key === activeKey.value) ?? null,
);

function addContainer(kind: 'init' | 'work') {
  seq += 1;
  const row: ContainerRow = {
    image: '',
    imagePullPolicy: 'IfNotPresent',
    imagePullSecret: '',
    key: seq,
    kind,
    name: '',
  };
  containers.value.push(row);
  activeKey.value = row.key;
  innerTab.value = 'container';
}

function removeContainer(key: number) {
  containers.value = containers.value.filter((c) => c.key !== key);
  if (activeKey.value === key) activeKey.value = null;
}

/* ---------------- 通用小工具 ---------------- */
function addRow(rows: Array<{ key: string; value: string }>) {
  rows.push({ key: '', value: '' });
}

function dropRow(rows: Array<{ key: string; value: string }>, index: number) {
  rows.splice(index, 1);
}

function toMap(
  rows: Array<{ key: string; value: string }>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const k = (row.key ?? '').trim();
    if (k) out[k] = row.value ?? '';
  }
  return out;
}

/** 集合端点（POST 用），与原版同一套 /k8s-api 代理口径。 */
const collectionPath = computed(() => {
  const { apiGroup, clusterId, namespace, resource } = props.info;
  if (!clusterId || !resource) return '';
  const version = props.info.version || 'v1';
  const base = apiGroup
    ? '/apis/' + apiGroup + '/' + version
    : '/api/' + version;
  const ns = namespace ? '/namespaces/' + namespace : '';
  return '/k8s-api/' + clusterId + base + ns + '/' + resource;
});

const saving = ref(false);

/** DNS-1123 label（K8s 名称规则），原版也是这个规则。 */
const NAME_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

function validate(): boolean {
  const n = name.value.trim();
  if (!n) {
    ElMessage.warning('请填写名称');
    return false;
  }
  if (n.length > 63 || !NAME_RE.test(n)) {
    ElMessage.warning('名称需符合 DNS-1123：小写字母/数字/中划线，长度 ≤ 63');
    return false;
  }
  const work = containers.value.filter((c) => c.kind === 'work');
  if (work.length === 0) {
    ElMessage.warning('至少添加一个工作容器');
    return false;
  }
  for (const c of containers.value) {
    const cn = (c.name ?? '').trim();
    if (!cn) {
      ElMessage.warning('容器名称不能为空');
      return false;
    }
    if (cn.length > 63 || !NAME_RE.test(cn)) {
      ElMessage.warning('容器名称 ' + cn + ' 需符合 DNS-1123');
      return false;
    }
    if (!(c.image ?? '').trim()) {
      ElMessage.warning('容器 ' + cn + ' 的镜像标签不能为空');
      return false;
    }
  }
  const sel = selectorKeepMeta.value
    ? toMap(labelRows.value)
    : toMap(selectorRows.value);
  if (Object.keys(sel).length === 0) {
    ElMessage.warning(
      '标签选择器不能为空（或勾选「始终与 .metadata.labels 保持一致」并填写标签）',
    );
    return false;
  }
  return true;
}

function buildObject(): Record<string, any> {
  const metaLabels = toMap(labelRows.value);
  const selector = selectorKeepMeta.value
    ? { ...metaLabels }
    : toMap(selectorRows.value);
  const podLabels = selectorSyncTemplate.value
    ? { ...selector }
    : toMap(podLabelRows.value);

  const toContainer = (c: ContainerRow) => {
    const item: Record<string, any> = {
      name: c.name.trim(),
      image: c.image.trim(),
      imagePullPolicy: c.imagePullPolicy,
    };
    return item;
  };

  const spec: Record<string, any> = {
    replicas: replicas.value,
    selector: { matchLabels: selector },
    template: {
      metadata: {
        labels: podLabels,
        ...(Object.keys(toMap(podAnnotationRows.value)).length > 0
          ? { annotations: toMap(podAnnotationRows.value) }
          : {}),
      },
      spec: {
        containers: containers.value
          .filter((c) => c.kind === 'work')
          .map(toContainer),
        ...(containers.value.some((c) => c.kind === 'init')
          ? {
              initContainers: containers.value
                .filter((c) => c.kind === 'init')
                .map(toContainer),
            }
          : {}),
      },
    },
  };

  const secrets = containers.value
    .map((c) => (c.imagePullSecret ?? '').trim())
    .filter(Boolean);
  if (secrets.length > 0) {
    spec.template.spec.imagePullSecrets = [...new Set(secrets)].map(
      (s) => ({ name: s }),
    );
  }

  if (strategyOn.value) {
    spec.strategy =
      strategyType.value === 'Recreate'
        ? { type: 'Recreate' }
        : {
            type: 'RollingUpdate',
            rollingUpdate: {
              maxSurge: maxSurge.value,
              maxUnavailable: maxUnavailable.value,
            },
          };
  }
  if (revisionHistoryOn.value)
    spec.revisionHistoryLimit = revisionHistoryLimit.value;
  if (minReadyOn.value) spec.minReadySeconds = minReadySeconds.value;
  if (deadlineOn.value)
    spec.progressDeadlineSeconds = progressDeadlineSeconds.value;
  if (paused.value) spec.paused = true;

  return {
    apiVersion: props.info.apiGroup
      ? props.info.apiGroup + '/' + props.info.version
      : props.info.version,
    kind: kindCfg.value.kind,
    metadata: {
      name: name.value.trim(),
      ...(props.info.namespace ? { namespace: props.info.namespace } : {}),
      labels: metaLabels,
      ...(Object.keys(toMap(annotationRows.value)).length > 0
        ? { annotations: toMap(annotationRows.value) }
        : {}),
    },
    spec,
  };
}

async function submit() {
  if (!collectionPath.value) {
    ElMessage.warning('无法从路由解析出资源定位信息');
    return;
  }
  if (!validate()) return;
  saving.value = true;
  try {
    await requestClient.post<any>(collectionPath.value, buildObject());
    ElMessage.success('创建成功');
    router.back();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '创建失败');
  } finally {
    saving.value = false;
  }
}

function cancel() {
  router.back();
}

/** 镜像仓库密文候选：当前名称空间的 Secrets（取不到就只留空）。 */
async function loadPullSecrets() {
  const { clusterId, namespace } = props.info;
  if (!clusterId || !namespace) return;
  try {
    const res = await requestClient.get<any>(
      '/k8s-api/' + clusterId + '/api/v1/namespaces/' + namespace + '/secrets',
    );
    const items = res?.items ?? [];
    pullSecrets.value = items
      .filter((s: any) => s?.type === 'kubernetes.io/dockerconfigjson')
      .map((s: any) => String(s?.metadata?.name ?? ''))
      .filter(Boolean);
  } catch {
    pullSecrets.value = [];
  }
}

loadPullSecrets();
</script>

<template>
  <div class="wcf">
    <!-- 页头：标题 + 官方文档/API 参考 + 取消/保存（原版 74x32 拼接圆角） -->
    <div class="wcf-head">
      <span class="wcf-head__title">{{ kindCfg.title }}</span>
      <div class="wcf-head__right">
        <a
          class="wcf-link"
          :href="kindCfg.docUrl"
          rel="noreferrer"
          target="_blank"
          >官方文档</a
        >
        <a
          class="wcf-link"
          :href="kindCfg.apiUrl"
          rel="noreferrer"
          target="_blank"
          >API 参考</a
        >
        <div class="wcf-btns">
          <el-button class="wcf-btn-l" @click="cancel">取消</el-button>
          <el-button
            class="wcf-btn-r"
            :loading="saving"
            type="primary"
            @click="submit"
            >
保存
</el-button
          >
        </div>
      </div>
    </div>

    <el-tabs v-model="topTab" class="wcf-tabs">
      <!-- ============ 基本信息 ============ -->
      <el-tab-pane label="基本信息" name="metadata">
        <div class="wcf-card">
          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">名称</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">名称空间内不能重名</div>
              <div class="wcf-row__body">
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label is-required">名称空间</div>
                  <div class="wcf-form-item__content">
                    <span class="wcf-mono">{{
                      info.namespace || '（集群级）'
                    }}</span>
                  </div>
                </div>
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label is-required">名称</div>
                  <div class="wcf-form-item__content">
                    <el-input
                      v-model="name"
                      class="wcf-mono-input"
                      :placeholder="`${info.resource } name`"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">标签</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">其他组件可以使用此标签检索当前控制器</div>
              <div class="wcf-row__body">
                <el-checkbox v-model="syncSpecSelector"
                  >
同步修改 .spec.selector.matchLabels
</el-checkbox
                >
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in labelRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(labelRows, i)"
                      >
删除
</el-button
                    >
                  </div>
                  <el-button class="wcf-add" text @click="addRow(labelRows)"
                    >
新增
</el-button
                  >
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">注解</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">注解</div>
              <div class="wcf-row__body">
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in annotationRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(annotationRows, i)"
                      >
删除
</el-button
                    >
                  </div>
                  <el-button
                    class="wcf-add"
                    text
                    @click="addRow(annotationRows)"
                    >
新增
</el-button
                  >
                </div>
              </div>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- ============ 部署策略 ============ -->
      <el-tab-pane label="部署策略" name="strategy">
        <div class="wcf-card">
          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">标签选择器</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                匹配此标签选择器的容器组都将被认为是此控制器管理的容器组。
              </div>
              <div class="wcf-row__body">
                <el-checkbox v-model="selectorKeepMeta"
                  >
始终与 .metadata.labels 保持一致
</el-checkbox
                >
                <el-checkbox v-model="selectorSyncTemplate"
                  >
同步修改 .spec.template.metadata.labels
</el-checkbox
                >
                <div v-if="!selectorKeepMeta" class="wcf-kv">
                  <div
                    v-for="(row, i) in selectorRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(selectorRows, i)"
                      >
删除
</el-button
                    >
                  </div>
                  <el-button class="wcf-add" text @click="addRow(selectorRows)"
                    >
新增
</el-button
                  >
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">副本数</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">此部署期望的副本数。</div>
              <div class="wcf-row__body">
                <el-input-number v-model="replicas" :min="0" />
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox v-model="strategyOn">
                <span class="wcf-row__title">更新策略</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">版本更新时，替换已有容器组的策略</div>
              <div v-if="strategyOn" class="wcf-row__body">
                <el-radio-group v-model="strategyType">
                  <el-radio value="RollingUpdate">滚动更新</el-radio>
                  <el-radio value="Recreate">重新创建</el-radio>
                </el-radio-group>
                <div v-if="strategyType === 'RollingUpdate'" class="wcf-kv">
                  <div class="wcf-kv__row">
                    <span class="wcf-sub">最大峰值</span>
                    <el-input v-model="maxSurge" class="wcf-w120" />
                  </div>
                  <div class="wcf-kv__row">
                    <span class="wcf-sub">最大不可用</span>
                    <el-input v-model="maxUnavailable" class="wcf-w120" />
                  </div>
                </div>
              </div>
              <div v-else class="wcf-row__empty"></div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox v-model="revisionHistoryOn">
                <span class="wcf-row__title">历史版本数</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                保留历史 ReplicaSets 的数量，可用于回滚，默认为 10。
              </div>
              <div v-if="revisionHistoryOn" class="wcf-row__body">
                <el-input-number v-model="revisionHistoryLimit" :min="0" />
              </div>
              <div v-else class="wcf-row__empty"></div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox v-model="minReadyOn">
                <span class="wcf-row__title">最小就绪时间</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                新建容器组就绪后在此指定时间内未出现故障，则将其视为可用，默认为
                0。
              </div>
              <div v-if="minReadyOn" class="wcf-row__body">
                <el-input-number v-model="minReadySeconds" :min="0" />
                <span class="wcf-suffix">秒</span>
              </div>
              <div v-else class="wcf-row__empty"></div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox v-model="deadlineOn">
                <span class="wcf-row__title">截止时间</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                如果在此指定时间内，未能完成所有容器组的处理，则被认为处理失败，默认为
                600。
              </div>
              <div v-if="deadlineOn" class="wcf-row__body">
                <el-input-number v-model="progressDeadlineSeconds" :min="1" />
                <span class="wcf-suffix">秒</span>
              </div>
              <div v-else class="wcf-row__empty"></div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox v-model="paused">
                <span class="wcf-row__title">暂停</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                暂停后，对容器组模板的修改不会触发滚动更新；取消暂停时，累积的修改会一次性发布。
                常用于「先改配置、确认无误后再放量」的场景。
              </div>
              <div v-if="paused" class="wcf-row__body">
                <el-switch v-model="paused" />
              </div>
              <div v-else class="wcf-row__empty"></div>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- ============ 容器组模板 ============ -->
      <el-tab-pane label="容器组模板" name="template">
        <div class="wcf-card">
          <!-- 原版：这两个按钮在外层「容器组模板」页签内、内层页签之上，始终可见 -->
          <div class="wcf-toolbar">
            <el-button text @click="addContainer('init')"
              >
添加初始化容器
</el-button
            >
            <el-button text @click="addContainer('work')"
              >
添加工作容器
</el-button
            >
          </div>
          <el-tabs v-model="innerTab" class="wcf-tabs-inner">
            <el-tab-pane label="基本信息" name="basic">
              <div class="wcf-row">
                <div class="wcf-row__label">
                  <el-checkbox :model-value="true" disabled>
                    <span class="wcf-row__title">标签</span>
                  </el-checkbox>
                </div>
                <div class="wcf-row__content">
                  <div class="wcf-desc">
                    容器组的标签（.spec.template.metadata.labels）
                  </div>
                  <div class="wcf-row__body">
                    <div v-if="selectorSyncTemplate" class="wcf-mono">
                      与标签选择器保持一致
                    </div>
                    <div v-else class="wcf-kv">
                      <div
                        v-for="(row, i) in podLabelRows"
                        :key="i"
                        class="wcf-kv__row"
                      >
                        <el-input v-model="row.key" />
                        <el-input v-model="row.value" />
                        <el-button text @click="dropRow(podLabelRows, i)"
                          >
删除
</el-button
                        >
                      </div>
                      <el-button
                        class="wcf-add"
                        text
                        @click="addRow(podLabelRows)"
                        >
新增
</el-button
                      >
                    </div>
                  </div>
                </div>
              </div>
              <div class="wcf-row">
                <div class="wcf-row__label">
                  <el-checkbox :model-value="true" disabled>
                    <span class="wcf-row__title">注解</span>
                  </el-checkbox>
                </div>
                <div class="wcf-row__content">
                  <div class="wcf-desc">
                    容器组的注解（.spec.template.metadata.annotations）
                  </div>
                  <div class="wcf-row__body">
                    <div class="wcf-kv">
                      <div
                        v-for="(row, i) in podAnnotationRows"
                        :key="i"
                        class="wcf-kv__row"
                      >
                        <el-input v-model="row.key" />
                        <el-input v-model="row.value" />
                        <el-button text @click="dropRow(podAnnotationRows, i)"
                          >
删除
</el-button
                        >
                      </div>
                      <el-button
                        class="wcf-add"
                        text
                        @click="addRow(podAnnotationRows)"
                        >
新增
</el-button
                      >
                    </div>
                  </div>
                </div>
              </div>
            </el-tab-pane>

            <el-tab-pane label="容器信息" name="container">
              <div v-if="!activeContainer" class="wcf-empty">
                请先选择一个容器
              </div>
              <div v-else class="wcf-container">
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label is-required">名称</div>
                  <div class="wcf-form-item__content">
                    <el-input
                      v-model="activeContainer.name"
                      placeholder="请输入名称"
                    />
                  </div>
                </div>
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label is-required">镜像标签</div>
                  <div class="wcf-form-item__content">
                    <el-input
                      v-model="activeContainer.image"
                      placeholder="示例：busybox 或 nginx:1.25.4 或 my.registry.com/myrepo/myimage:v1.0.0"
                    />
                  </div>
                </div>
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label">镜像仓库密文</div>
                  <div class="wcf-form-item__content">
                    <el-select
                      v-model="activeContainer.imagePullSecret"
                      clearable
                      placeholder="如果对应镜像仓库为私有仓库，请选择对应的密文"
                    >
                      <el-option
                        v-for="s in pullSecrets"
                        :key="s"
                        :label="s"
                        :value="s"
                      />
                    </el-select>
                  </div>
                </div>
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label">镜像拉取策略</div>
                  <div class="wcf-form-item__content">
                    <el-radio-group v-model="activeContainer.imagePullPolicy">
                      <el-radio value="Always"
                        >
始终拉取新镜像（Always）
</el-radio
                      >
                      <el-radio value="IfNotPresent"
                        >
本地不存在时拉取镜像（IfNotPresent）
</el-radio
                      >
                      <el-radio value="Never">从不拉取镜像（Never）</el-radio>
                    </el-radio-group>
                  </div>
                </div>
              </div>
            </el-tab-pane>

            <el-tab-pane label="数据卷" name="volume">
              <div class="wcf-note">
                数据卷编辑尚未实现（原版此页签内容未取到，见对比报告
                §5.1）；需要数据卷时请用「从 YAML 创建」。
              </div>
            </el-tab-pane>

            <el-tab-pane label="容器组" name="group">
              <div v-if="containers.length === 0" class="wcf-empty">
                请先选择一个容器
              </div>
              <div v-else class="wcf-list">
                <div
                  v-for="c in containers"
                  :key="c.key"
                  class="wcf-list__item"
                  :class="{ 'is-active': c.key === activeKey }"
                  @click="activeKey = c.key"
                >
                  <span class="wcf-list__kind">
                    {{ c.kind === 'init' ? '初始化容器' : '工作容器' }}
                  </span>
                  <span class="wcf-mono">{{ c.name || '（未命名）' }}</span>
                  <span class="wcf-list__img">{{
                    c.image || '（未填镜像）'
                  }}</span>
                  <el-button text @click.stop="removeContainer(c.key)"
                    >
删除
</el-button
                  >
                </div>
              </div>
            </el-tab-pane>
          </el-tabs>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
/* 几何与配色均取自原版实测值（见文件头注释）。 */
.wcf {
  padding: 0 0 24px;
}

.wcf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
}

.wcf-head__title {
  font-size: 20px;
  font-weight: 600;
  color: rgb(31, 35, 41);
}

.wcf-head__right {
  display: flex;
  gap: 12px;
  align-items: center;
}

.wcf-link {
  font-size: 14px;
  color: rgb(57, 90, 143);
  text-decoration: none;
}

.wcf-btns {
  display: flex;
}

.wcf-btn-l {
  border-radius: 8px 0 0 8px;
}

.wcf-btn-r {
  border-radius: 0 8px 8px 0;
}

.wcf-tabs :deep(.el-tabs__header) {
  margin-bottom: 0;
}

.wcf-tabs :deep(.el-tabs__nav-wrap) {
  background: rgb(249, 250, 251);
}

.wcf-tabs :deep(.el-tabs__item) {
  height: 40px;
  padding: 0 20px;
  font-size: 14px;
  font-weight: 500;
}

.wcf-tabs :deep(.el-tabs__item.is-active) {
  color: rgb(57, 90, 143);
}

.wcf-tabs-inner :deep(.el-tabs__item) {
  height: 34px;
  padding: 0 16px;
}

.wcf-card {
  padding: 20px;
  background: #fff;
  border: 1px solid rgb(238, 240, 243);
  border-radius: 0 0 12px 12px;
}

.wcf-row {
  display: flex;
  margin-bottom: 12px;
}

.wcf-row__label {
  width: 120px;
  padding-right: 12px;
  font-size: 14px;
  color: rgb(75, 85, 99);
}

.wcf-row__title {
  font-weight: 500;
}

.wcf-row__content {
  flex: 1;
  min-width: 0;
}

.wcf-desc {
  display: flex;
  align-items: center;
  height: 28px;
  padding: 0 10px;
  font-size: 13px;
  font-weight: 700;
  color: #fff;
  background: rgb(57, 90, 143);
}

.wcf-row__body {
  margin-top: 10px;
}

.wcf-row__empty {
  height: 0;
}

.wcf-form-item {
  display: flex;
  align-items: flex-start;
  margin-top: 10px;
}

.wcf-form-item__label {
  width: 120px;
  padding-right: 12px;
  font-size: 14px;
  line-height: 32px;
  color: rgb(75, 85, 99);
}

.wcf-form-item__label.is-required::before {
  content: '*';
  margin-right: 4px;
  color: rgb(245, 108, 108);
}

.wcf-form-item__content {
  flex: 1;
  min-width: 0;
}

.wcf-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.wcf-mono-input :deep(input) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.wcf-kv {
  margin-top: 8px;
}

.wcf-kv__row {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}

.wcf-add {
  border: 1px dashed rgb(220, 223, 230);
}

.wcf-sub {
  width: 100px;
  font-size: 14px;
  color: rgb(75, 85, 99);
}

.wcf-w120 {
  width: 120px;
}

.wcf-suffix {
  margin-left: 8px;
  font-size: 14px;
  color: rgb(75, 85, 99);
}

.wcf-toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.wcf-empty {
  padding: 24px 0;
  font-size: 14px;
  color: rgb(140, 146, 158);
  text-align: center;
}

.wcf-note {
  padding: 12px 16px;
  font-size: 13px;
  line-height: 20px;
  color: rgb(75, 85, 99);
  background: rgb(254, 249, 232);
  border: 1px solid rgb(250, 236, 200);
  border-radius: 8px;
}

.wcf-list__item {
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 8px 12px;
  cursor: pointer;
  border: 1px solid rgb(238, 240, 243);
  border-radius: 8px;
}

.wcf-list__item + .wcf-list__item {
  margin-top: 8px;
}

.wcf-list__item.is-active {
  border-color: rgb(57, 90, 143);
}

.wcf-list__kind {
  font-size: 12px;
  color: rgb(57, 90, 143);
}

.wcf-list__img {
  margin-left: auto;
  font-size: 12px;
  color: rgb(140, 146, 158);
}

.wcf-container {
  padding-top: 4px;
}
</style>
