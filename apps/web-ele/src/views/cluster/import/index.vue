<script setup lang="ts">
/**
 * 导入 K8S 对象。
 *
 * ⚠️ 这一页之前**放错了内容**：vben 化时把「导入 K8S 对象」当成「导入集群」
 *   ⇒ /cluster/import 直接跳转到 /cluster/clusters/create（实测菜单点进去是
 *   集群导入表单）。原版这一页是 **6 步向导**（原版
 *   /src/views/cluster/import/index.vue 及其 UploadFile / ImportObjects /
 *   Volume / NodePort / Ingress 子组件），页面结构（按原版运行态 DOM 还原）：
 *     页首：上一步 / 下一步 + 6 步步条
 *     步骤 1 选择导入文件：确定目标名称空间（集群/名称空间）+ 对象表（操作列：
 *       apply / create / delete）+ 上传文件（拖拽提示）+ 准备导入 / 依赖镜像
 *       （替换镜像标签 / 私有镜像仓库）
 *     步骤 2 选择导入对象 → 3 调整存储卷参数 → 4 调整 NodePort
 *     → 5 调整 Ingress 参数 → 6 确认（确认）
 *
 * 写入目标集群走 /k8s-api 代理（原样转发给 apiserver）：
 *   · apply  = 先 GET 对象：200 ⇒ 合并 resourceVersion 后 PUT 覆盖；
 *              404 ⇒ POST 集合路径创建；
 *   · create = POST 集合路径（已存在 409 ⇒ 报失败）；
 *   · delete = DELETE 对象路径。
 */
import { computed, onMounted, ref } from 'vue';

import { parseAllDocuments } from 'yaml';

import { ElMessage } from '#/adapter/element-plus';
import { listClusters, unwrapList } from '#/api/core/cluster';
import {
  k8sDeletePath,
  k8sGetPath,
  k8sPostPath,
  k8sPutPath,
} from '#/api/core/k8s';
import {
  collectionPath,
  isWorkload,
  kindInfo,
  objectPath,
} from '#/views/_shared/k8sKind';

defineOptions({ name: 'ClusterImportK8sObjects' });

interface K8sDoc {
  apiVersion: string;
  key: string;
  kind: string;
  name: string;
  namespace: string;
}

interface ApplyResult {
  msg: string;
  name: string;
  ok: boolean;
}

/** 导入操作类型（原版每个对象一列 apply / create / delete）。 */
type ImportOp = 'apply' | 'create' | 'delete';

/** 原始 YAML 对象（非响应式，避免 structuredClone 拿到 Proxy）。 */
const rawStore = new Map<string, any>();

const step = ref(1);
const clusters = ref<any[]>([]);
const clusterId = ref('');
// 原版初始为未选中（下拉文案「请选择」）
const namespace = ref('');
const namespaces = ref<string[]>([]);

const importDocs = ref<K8sDoc[]>([]);
/** 按 kind 汇总已解析对象（原版步骤 1 用 el-badge + el-tag 展示，不是表格）。 */
const docsByKind = computed(() => {
  const acc: Record<string, K8sDoc[]> = {};
  for (const doc of importDocs.value) {
    (acc[doc.kind] ??= []).push(doc);
  }
  return acc;
});
const deleteDocs = ref<K8sDoc[]>([]);
const importKeys = ref<string[]>([]);
const deleteKeys = ref<string[]>([]);
/** 每个对象的导入操作。 */
const operations = ref<Record<string, ImportOp>>({});
/** 全局操作（原版「操作」列表头）。 */
const globalOp = ref<ImportOp>('apply');
/** 替换镜像标签（准备导入 → 依赖镜像）。 */
const replaceTag = ref(false);
const privateRegistry = ref('');

/** 副本数调整（docKey ⇒ 副本数）。 */
const replicas = ref<Record<string, number>>({});
/** 存储卷参数调整（docKey|卷名 ⇒ { capacity, pvcName, storageClass }）。 */
const volumeEdits = ref<
  Record<string, { capacity: string; pvcName: string; storageClass: string }>
>({});
/** NodePort 调整（docKey|端口名 ⇒ 端口号）。 */
const nodePortEdits = ref<Record<string, number>>({});
/** Ingress 参数调整（docKey|host ⇒ { host, path }）。 */
const ingressEdits = ref<Record<string, { host: string; path: string }>>({});

const applying = ref(false);
const results = ref<ApplyResult[]>([]);
const finished = ref(false);

const STEP_TITLES = [
  '选择导入文件',
  '选择导入对象',
  '调整存储卷参数',
  '调整 NodePort',
  '调整 Ingress 参数',
  '确认',
];

const selectedImportDocs = computed(() =>
  importDocs.value.filter((d) => importKeys.value.includes(d.key)),
);
const selectedDeleteDocs = computed(() =>
  deleteDocs.value.filter((d) => deleteKeys.value.includes(d.key)),
);

/** 需要调整存储卷/副本数的工作负载。 */
const workloadDocs = computed(() =>
  selectedImportDocs.value.filter((d) => isWorkload(d.kind)),
);

/** 有 NodePort 的 Service。 */
const nodePortDocs = computed(() =>
  selectedImportDocs.value.filter((d) => {
    if (d.kind !== 'Service') return false;
    const ports = rawStore.get(d.key)?.spec?.ports ?? [];
    return ports.some(
      (p: any) => p.nodePort !== undefined && p.nodePort !== null,
    );
  }),
);

/** Ingress 对象。 */
const ingressDocs = computed(() =>
  selectedImportDocs.value.filter((d) => d.kind === 'Ingress'),
);

/** 待导入对象里有没有应用路由（没有 ⇒ 原版的空态文案）。 */
const hasIngressDoc = computed(() =>
  importDocs.value.some((d) => d.kind === 'Ingress'),
);

function docName(d: K8sDoc): string {
  return `${d.kind} ${d.name}`;
}

function opOf(doc: K8sDoc): ImportOp {
  return operations.value[doc.key] ?? globalOp.value;
}

/** 把某个操作应用到全部对象（原版「操作」列表头即全局操作）。 */
function applyOpToAll(op: ImportOp) {
  globalOp.value = op;
  const next: Record<string, ImportOp> = {};
  importDocs.value.forEach((d) => {
    next[d.key] = op;
  });
  operations.value = next;
}

function setOp(doc: K8sDoc, op: ImportOp) {
  operations.value = { ...operations.value, [doc.key]: op };
}

function parseYamlText(text: string, prefix: string): K8sDoc[] {
  const out: K8sDoc[] = [];
  const docs = parseAllDocuments(text);
  docs.forEach((d, i) => {
    let obj: any;
    try {
      obj = d.toJS();
    } catch {
      return;
    }
    if (!obj || typeof obj !== 'object') return;
    if (!obj.kind || !obj.metadata?.name) return;
    const key = `${prefix + i}:${obj.kind}/${obj.metadata.name}`;
    rawStore.set(key, obj);
    out.push({
      apiVersion: obj.apiVersion ?? '',
      key,
      kind: obj.kind,
      name: obj.metadata.name,
      namespace: obj.metadata.namespace ?? '',
    });
  });
  return out;
}

async function onImportFile(uploadFile: any) {
  const file = uploadFile?.raw;
  if (!file) return;
  const text = await file.text();
  const parsed = parseYamlText(text, 'imp:');
  if (parsed.length === 0) {
    ElMessage.warning('没有解析到可导入的 K8S 对象');
    return;
  }
  importDocs.value = parsed;
  importKeys.value = parsed.map((d) => d.key);
  const ops: Record<string, ImportOp> = {};
  parsed.forEach((d) => {
    ops[d.key] = 'apply';
  });
  operations.value = ops;
  ElMessage.success(`已解析 ${parsed.length} 个对象`);
}

async function onDeleteFile(uploadFile: any) {
  const file = uploadFile?.raw;
  if (!file) return;
  const text = await file.text();
  const parsed = parseYamlText(text, 'del:');
  if (parsed.length === 0) {
    ElMessage.warning('没有解析到可删除的 K8S 对象');
    return;
  }
  deleteDocs.value = parsed;
  deleteKeys.value = parsed.map((d) => d.key);
  ElMessage.success(`已解析 ${parsed.length} 个待删除对象`);
}

function toggleDelete(doc: K8sDoc) {
  const idx = deleteKeys.value.indexOf(doc.key);
  if (idx !== -1) {
    deleteKeys.value = deleteKeys.value.filter((k) => k !== doc.key);
    return;
  }
  deleteKeys.value = [...deleteKeys.value, doc.key];
}

function volumesOf(doc: K8sDoc): any[] {
  const raw = rawStore.get(doc.key);
  const spec = raw?.spec ?? {};
  // 独立 PVC 对象：自身就是一个卷（名称即对象名）。
  if (doc.kind === 'PersistentVolumeClaim') return [{ name: doc.name }];
  // StatefulSet 的 volumeClaimTemplates（名称在 metadata.name）。
  const claimTemplates = (
    Array.isArray(spec.volumeClaimTemplates) ? spec.volumeClaimTemplates : []
  ).map((tpl: any) => ({
    ...tpl,
    name: tpl?.metadata?.name ?? tpl?.name ?? '',
  }));
  const volumes = Array.isArray(spec.volumes) ? spec.volumes : [];
  const pvcTemplates = spec?.template?.spec?.volumes ?? [];
  return [...claimTemplates, ...volumes, ...pvcTemplates];
}

function volumeKey(docKey: string, volumeName: string): string {
  return `${docKey}|${volumeName}`;
}

function volumeEdit(
  docKey: string,
  volumeName: string,
): { capacity: string; pvcName: string; storageClass: string } {
  const key = volumeKey(docKey, volumeName);
  const cur = volumeEdits.value[key];
  if (cur) return cur;
  const fresh = { capacity: '', pvcName: volumeName, storageClass: '' };
  volumeEdits.value = { ...volumeEdits.value, [key]: fresh };
  return fresh;
}

/** 改一个存储卷参数（PVC 名称 / 存储类 / 容量）。 */
function setVolumeField(
  docKey: string,
  volumeName: string,
  field: 'capacity' | 'pvcName' | 'storageClass',
  value: string,
) {
  const cur = volumeEdit(docKey, volumeName);
  volumeEdits.value = {
    ...volumeEdits.value,
    [volumeKey(docKey, volumeName)]: { ...cur, [field]: value },
  };
}

function replicaOf(doc: K8sDoc): number {
  const v = replicas.value[doc.key];
  if (v !== undefined) return v;
  return rawStore.get(doc.key)?.spec?.replicas ?? 1;
}

function setReplicas(doc: K8sDoc, value: number) {
  replicas.value = { ...replicas.value, [doc.key]: value };
}

function setReplicasOne(doc: K8sDoc) {
  setReplicas(doc, 1);
}

function resetReplicas(doc: K8sDoc) {
  const next = { ...replicas.value };
  delete next[doc.key];
  replicas.value = next;
}

function nodePortOf(doc: K8sDoc, portName: string, fallback: number): number {
  const key = `${doc.key}|${portName}`;
  const v = nodePortEdits.value[key];
  return v === undefined ? fallback : v;
}

function setNodePort(doc: K8sDoc, portName: string, value: number) {
  nodePortEdits.value = {
    ...nodePortEdits.value,
    [`${doc.key}|${portName}`]: value,
  };
}

function ingressRuleOf(
  doc: K8sDoc,
  host: string,
  path: string,
): { host: string; path: string } {
  const key = `${doc.key}|${host}`;
  const cur = ingressEdits.value[key];
  if (cur) return cur;
  const fresh = { host, path };
  ingressEdits.value = { ...ingressEdits.value, [key]: fresh };
  return fresh;
}

/** 改一个 Ingress 参数（host / path）。 */
function setIngressField(
  docKey: string,
  host: string,
  field: 'host' | 'path',
  value: string,
) {
  const cur = ingressRuleOf({ key: docKey } as K8sDoc, host, '');
  ingressEdits.value = {
    ...ingressEdits.value,
    [`${docKey}|${host}`]: { ...cur, [field]: value },
  };
}

/** 把页面上做的调整写回对象副本。 */
function buildBody(doc: K8sDoc): any {
  const raw = rawStore.get(doc.key);
  const body = structuredClone(raw);
  const spec = body?.spec;
  if (!spec) return body;
  if (isWorkload(doc.kind) && replicas.value[doc.key] !== undefined) {
    spec.replicas = replicas.value[doc.key];
  }
  /** 把容量写入 resources.requests.storage。 */
  const applyCapacity = (target: any, capacity: string) => {
    target.resources = {
      ...target.resources,
      requests: {
        ...target.resources?.requests,
        storage: capacity,
      },
    };
  };
  const applyVolume = (list: any) => {
    if (!Array.isArray(list)) return;
    list.forEach((v: any) => {
      const edit = volumeEdits.value[volumeKey(doc.key, v.name)];
      if (!edit) return;
      if (v.persistentVolumeClaim) {
        v.persistentVolumeClaim.claimName =
          edit.pvcName || v.persistentVolumeClaim.claimName;
      }
      // 卷条目自带 storageClassName（CSI 内联卷等）时才写回；普通 PVC 卷没有该字段。
      if (v.storageClassName !== undefined && edit.storageClass) {
        v.storageClassName = edit.storageClass;
      }
    });
  };
  applyVolume(spec.volumes);
  applyVolume(spec?.template?.spec?.volumes);

  // 独立 PVC 对象：edits 写到 spec.storageClassName / spec.resources.requests.storage。
  if (doc.kind === 'PersistentVolumeClaim') {
    const edit = volumeEdits.value[volumeKey(doc.key, doc.name)];
    if (edit) {
      if (edit.storageClass) spec.storageClassName = edit.storageClass;
      if (edit.capacity) applyCapacity(spec, edit.capacity);
    }
  }

  // StatefulSet volumeClaimTemplates：容量 / 存储类写到模板的 spec 上。
  if (Array.isArray(spec.volumeClaimTemplates)) {
    spec.volumeClaimTemplates.forEach((tpl: any) => {
      const name = tpl?.metadata?.name ?? tpl?.name ?? '';
      const edit = volumeEdits.value[volumeKey(doc.key, name)];
      if (!edit) return;
      tpl.spec ??= {};
      if (edit.storageClass) tpl.spec.storageClassName = edit.storageClass;
      if (edit.capacity) applyCapacity(tpl.spec, edit.capacity);
    });
  }
  if (doc.kind === 'Service' && Array.isArray(spec.ports)) {
    spec.ports.forEach((p: any) => {
      const edit = nodePortEdits.value[`${doc.key}|${p.name ?? ''}`];
      if (edit !== undefined && p.nodePort !== undefined) p.nodePort = edit;
    });
  }
  if (doc.kind === 'Ingress' && Array.isArray(spec.rules)) {
    spec.rules.forEach((r: any) => {
      const edit = ingressEdits.value[`${doc.key}|${r.host ?? ''}`];
      if (!edit) return;
      r.host = edit.host;
      if (r.http && Array.isArray(r.http.paths) && r.http.paths.length > 0) {
        r.http.paths[0].path = edit.path;
      }
    });
  }
  return body;
}

function errorText(e: any): string {
  const msg = e?.message ?? String(e);
  return msg.length > 160 ? msg.slice(0, 160) : msg;
}

/** 取错误里的 HTTP 状态码（请求层可能放在 code / status / response.status）。 */
function errorStatusOf(error: any): number {
  const raw = Number(
    error?.code ?? error?.status ?? error?.response?.status ?? 0,
  );
  return Number.isFinite(raw) ? raw : 0;
}

/**
 * apply：先 GET 对象 —— 200 ⇒ 合并 resourceVersion 后 PUT；404 ⇒ POST 集合路径创建。
 *
 * Kubernetes 的 PUT 只能**更新已存在**的对象（不存在返回 404），不能直接拿 PUT 当
 * apply；导入向导的典型场景是把 YAML 导入新集群（对象大多不存在）。
 */
async function applyObject(
  doc: K8sDoc,
  info: NonNullable<ReturnType<typeof kindInfo>>,
  ns: string,
  body: any,
) {
  const target = objectPath(info, ns, doc.name);
  let existing: any = null;
  try {
    const res: any = await k8sGetPath(clusterId.value, target);
    existing = Array.isArray(res) ? res[0] : res;
  } catch (error: any) {
    // 404 = 对象不存在 ⇒ 走创建；其它错误（403 / 5xx）照原样抛出由上层报失败。
    if (errorStatusOf(error) !== 404) throw error;
  }
  if (existing) {
    const resourceVersion = existing?.metadata?.resourceVersion;
    if (resourceVersion) {
      body.metadata = { ...body.metadata, resourceVersion };
    }
    await k8sPutPath(clusterId.value, target, body);
    return;
  }
  await k8sPostPath(clusterId.value, collectionPath(info, ns), body);
}

/** 镜像替换：把容器镜像的 tag 换掉（准备导入 → 依赖镜像 → 替换镜像标签）。 */
function rewriteImageTag(body: any): void {
  if (!replaceTag.value) return;
  const walk = (list: any) => {
    if (!Array.isArray(list)) return;
    list.forEach((c: any) => {
      if (typeof c?.image !== 'string') return;
      const registry = privateRegistry.value.trim();
      let image = c.image;
      if (registry) {
        const slash = image.indexOf('/');
        const tail = slash === -1 ? image : image.slice(slash + 1);
        image = `${registry}/${tail}`;
      }
      const colon = image.lastIndexOf(':');
      const slash = image.lastIndexOf('/');
      c.image =
        colon > slash ? `${image.slice(0, colon)}:latest` : `${image}:latest`;
    });
  };
  walk(body?.spec?.containers);
  walk(body?.spec?.initContainers);
  walk(body?.spec?.template?.spec?.containers);
}

/** 导入 / 删除执行。 */
async function applyAll() {
  if (applying.value) return;
  applying.value = true;
  results.value = [];
  finished.value = false;
  for (const doc of selectedImportDocs.value) {
    const info = kindInfo(doc.kind);
    if (!info) {
      results.value = [
        ...results.value,
        {
          msg: `失败: 不支持的对象类型 ${doc.kind}`,
          name: docName(doc),
          ok: false,
        },
      ];
      continue;
    }
    const op = opOf(doc);
    if (op === 'delete') {
      await runDelete(doc, info);
      continue;
    }
    const ns = doc.namespace || namespace.value;
    const body = buildBody(doc);
    rewriteImageTag(body);
    try {
      if (op === 'apply') {
        await applyObject(doc, info, ns, body);
      } else {
        await k8sPostPath(clusterId.value, collectionPath(info, ns), body);
      }
      results.value = [
        ...results.value,
        { msg: '成功导入', name: docName(doc), ok: true },
      ];
    } catch (error: any) {
      const msg =
        op === 'create' && errorStatusOf(error) === 409
          ? '失败: 已存在（create 失败）'
          : `失败: ${errorText(error)}`;
      results.value = [
        ...results.value,
        { msg, name: docName(doc), ok: false },
      ];
    }
  }
  for (const doc of selectedDeleteDocs.value) {
    const info = kindInfo(doc.kind);
    if (!info) {
      results.value = [
        ...results.value,
        {
          msg: `失败: 不支持的对象类型 ${doc.kind}`,
          name: docName(doc),
          ok: false,
        },
      ];
      continue;
    }
    await runDelete(doc, info);
  }
  applying.value = false;
  finished.value = true;
  ElMessage.success('已完成');
}

async function runDelete(doc: K8sDoc, info: ReturnType<typeof kindInfo>) {
  if (!info) return;
  const ns = doc.namespace || namespace.value;
  try {
    await k8sDeletePath(clusterId.value, objectPath(info, ns, doc.name));
    results.value = [
      ...results.value,
      { msg: '删除 K8S 对象', name: docName(doc), ok: true },
    ];
  } catch (error: any) {
    results.value = [
      ...results.value,
      { msg: `失败: ${errorText(error)}`, name: docName(doc), ok: false },
    ];
  }
}

async function loadNamespaces() {
  namespaces.value = [];
  if (!clusterId.value) return;
  try {
    const res: any = await k8sGetPath(clusterId.value, '/api/v1/namespaces');
    const list = res?.items ?? [];
    namespaces.value = list
      .map((n: any) => n?.metadata?.name)
      .filter((n: unknown): n is string => typeof n === 'string');
    const first = namespaces.value[0];
    if (first && !namespaces.value.includes(namespace.value)) {
      namespace.value = first;
    }
  } catch {
    namespaces.value = [];
  }
}

function next() {
  if (step.value < STEP_TITLES.length) step.value += 1;
}

function prev() {
  if (step.value > 1) step.value -= 1;
}

onMounted(async () => {
  // ⚠️ 原版**不预选**集群/名称空间（实测下拉框文案是「请选择」）⇒ 这里只把集群列表拉好，
  //    选中交给用户。
  try {
    const res: any = await listClusters({ pageNum: 1, pageSize: 100 });
    clusters.value = unwrapList(res);
  } catch {
    clusters.value = [];
  }
});
</script>

<template>
  <!--
    页头与页内容按原版运行时 DOM 还原（实测原版 /cluster/import）：
      .width-full.kb-page
      ├─ .kb-page__title-row.width-full.flx-justify-between
      │   ├─ div[flex] > i.el-icon.kb-page-title-icon（下载图标） + span.kb-page__title「导入 K8S 对象」
      │   ├─ .kb-page__pre-buttons > span.el-tag--primary.is-round（当前全局操作 apply/create/delete）
      │   └─ .kb-page__buttons > .el-button-group.kb-page__buttons（上一步 / 下一步｜确认）
      └─ .kb-page__content[gap 12px]
          ├─ div.card（步骤条；原版 .el-step 同时渲染 __title 与 __description，文案相同）
          └─ .kb-page-main.card.height-full（步骤主体）
  -->
  <div v-loading="applying" class="width-full kb-page">
    <div class="kb-page__title-row width-full flx-justify-between">
      <div class="kb-page__title-left">
        <i class="el-icon kb-page-title-icon">
          <svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg">
            <path
              d="M160 832h704a32 32 0 1 1 0 64H160a32 32 0 1 1 0-64m384-253.696 236.288-236.352 45.248 45.248L508.8 704 192 387.2l45.248-45.248L480 584.704V128h64z"
              fill="currentColor"
            />
          </svg>
        </i>
        <span class="kb-page__title">导入 K8S 对象</span>
      </div>
      <div class="kb-page__pre-buttons">
        <span class="el-tag el-tag--primary is-round">
          <span class="el-tag__content">{{ globalOp }}</span>
        </span>
      </div>
      <div class="kb-page__buttons">
        <div class="el-button-group kb-page__buttons">
          <el-button :disabled="step <= 1" @click="prev">上一步</el-button>
          <el-button
            v-if="step < STEP_TITLES.length"
            type="primary"
            @click="next"
          >
            下一步
          </el-button>
          <el-button
            v-else
            :loading="applying"
            type="primary"
            @click="applyAll"
          >
            确认
          </el-button>
        </div>
      </div>
    </div>

    <div class="kb-page__content">
      <div class="card kb-steps-card">
        <!-- ⚠️ 本仓库 EP 的 el-steps：active 是**0 基**（实现里比较 active > index），
             原版传 0 时首步 is-process ⇒ 这里传 step - 1（step 本身是 1 基） -->
        <el-steps :active="step - 1" align-center finish-status="success">
          <el-step
            v-for="(t, i) in STEP_TITLES"
            :key="t"
            :description="i === STEP_TITLES.length - 1 ? '' : t"
            :title="t"
          />
        </el-steps>
      </div>

      <div class="kb-page-main card height-full">
        <!-- 步骤 1：选择导入文件 -->
        <div v-if="step === 1" class="kb-step-body">
          <div class="kb-title">确定目标名称空间</div>
          <el-form label-width="120px">
            <el-form-item label="集群">
              <el-select
                v-model="clusterId"
                class="w-64"
                placeholder="请选择"
                @change="loadNamespaces"
              >
                <el-option
                  v-for="c in clusters"
                  :key="c?.metadata?.uid"
                  :label="c?.metadata?.name"
                  :value="c?.metadata?.uid"
                />
              </el-select>
            </el-form-item>
            <el-form-item label="名称空间">
              <div class="ns-row">
                <el-select
                  v-model="namespace"
                  class="full-width"
                  placeholder="请选择"
                >
                  <el-option
                    v-for="ns in namespaces"
                    :key="ns"
                    :label="ns"
                    :value="ns"
                  />
                </el-select>
              </div>
            </el-form-item>
          </el-form>

          <!-- 操作：原版是 .kb-title + el-form-item(label=操作) 双层文案 + el-radio-button 组 -->
          <div class="kb-title">操作</div>
          <el-form label-width="120px">
            <el-form-item label="操作">
              <el-radio-group
                :model-value="globalOp"
                @update:model-value="(v: ImportOp) => applyOpToAll(v)"
              >
                <el-radio-button value="apply">apply</el-radio-button>
                <el-radio-button value="create">create</el-radio-button>
                <el-radio-button value="delete">delete</el-radio-button>
              </el-radio-group>
            </el-form-item>
          </el-form>

          <div class="kb-title">上传文件</div>
          <el-upload
            drag
            accept=".yaml,.yml"
            :auto-upload="false"
            :show-file-list="false"
            :on-change="onImportFile"
          >
            <i class="el-icon-upload"></i>
            <div class="el-upload__text">
              将文件拖到此处，或<em>点击上传</em>
            </div>
          </el-upload>

          <!-- 原版：选完文件后按 kind 汇总成 el-badge + el-tag（不是表格） -->
          <div style="margin-top: 10px">
            <div v-if="globalOp === 'delete'" class="kb-title">准备删除：</div>
            <div v-else class="kb-title">准备导入：</div>
            <span
              v-for="(list, kind) in docsByKind"
              :key="kind"
              class="kind-badge"
            >
              <el-badge :value="list.length">
                <el-tag effect="light" size="large" type="primary">
                  {{ kind }}
                </el-tag>
              </el-badge>
            </span>
            <div v-if="importDocs.length > 0 && !hasIngressDoc" class="hint">
              没有应用路由需要导入
            </div>
          </div>

          <template v-if="globalOp !== 'delete'">
            <el-divider />
            <div class="kb-title mb10">依赖镜像：</div>
            <div class="mb10">
              替换镜像标签
              <el-switch v-model="replaceTag" style="margin-left: 10px" />
            </div>
            <el-alert v-if="!replaceTag" :closable="false" title="私有镜像仓库">
              <el-input v-model="privateRegistry" class="mb10" />
              <li>如果您正在导入自己导出的 YAML 文件，请忽略此参数</li>
              <li>
                如果您正在内网环境安装 KuBuddy 套件，您极有可能需要 替换镜像标签
              </li>
            </el-alert>
          </template>

          <!-- 删除对象：原版走 method=delete 分支（整套步骤标题都不同），这里按其语义只在操作=delete 时出现 -->
          <template v-if="globalOp === 'delete'">
            <el-divider>删除对象</el-divider>
            <el-upload
              accept=".yaml,.yml"
              :auto-upload="false"
              :show-file-list="false"
              :on-change="onDeleteFile"
            >
              <el-button type="danger">选择删除文件</el-button>
            </el-upload>
            <el-table
              v-if="deleteDocs.length > 0"
              class="mt-4"
              :data="deleteDocs"
              size="small"
            >
              <el-table-column label="类型" prop="kind" width="160" />
              <el-table-column label="名称" prop="name" />
              <el-table-column label="名称空间" prop="namespace" width="140" />
              <el-table-column label="操作" width="140">
                <template #default="{ row }">
                  <el-button link type="primary" @click="toggleDelete(row)">
                    选择删除对象
                  </el-button>
                </template>
              </el-table-column>
            </el-table>
          </template>
        </div>

        <!-- 步骤 2：选择导入对象 -->
        <el-card v-else-if="step === 2" shadow="never">
          <template #header>选择导入对象</template>
          <el-table
            :data="importDocs"
            :selectable="() => true"
            size="small"
            @selection-change="
              (rows: any[]) => (importKeys = rows.map((r: any) => r.key))
            "
          >
            <el-table-column type="selection" width="50" />
            <el-table-column label="类型" prop="kind" width="160" />
            <el-table-column label="名称" prop="name" />
            <el-table-column label="名称空间" prop="namespace" width="140" />
            <el-table-column label="操作" width="260">
              <template #default="{ row }">
                <el-radio-group
                  :model-value="opOf(row)"
                  size="small"
                  @update:model-value="(v: ImportOp) => setOp(row, v)"
                >
                  <el-radio value="apply">apply</el-radio>
                  <el-radio value="create">create</el-radio>
                  <el-radio value="delete">delete</el-radio>
                </el-radio-group>
              </template>
            </el-table-column>
          </el-table>
          <el-alert
            v-if="selectedDeleteDocs.length > 0"
            class="mt-4"
            :closable="false"
            title="将要删除:"
            type="warning"
          >
            <div v-for="d in selectedDeleteDocs" :key="d.key">
              {{ docName(d) }}
            </div>
          </el-alert>
        </el-card>

        <!-- 步骤 3：调整存储卷参数 -->
        <el-card v-else-if="step === 3" shadow="never">
          <template #header>调整存储卷参数</template>
          <el-table :data="workloadDocs" size="small">
            <el-table-column label="对象" width="240">
              <template #default="{ row }">{{ docName(row) }}</template>
            </el-table-column>
            <el-table-column label="副本数" width="120">
              <template #default="{ row }">
                <el-input-number
                  :model-value="replicaOf(row)"
                  :min="0"
                  size="small"
                  @change="(v: number) => setReplicas(row, v)"
                />
              </template>
            </el-table-column>
            <el-table-column label="操作" width="220">
              <template #default="{ row }">
                <el-button link type="primary" @click="setReplicasOne(row)">
                  设置副本数为 1
                </el-button>
                <el-button link type="info" @click="resetReplicas(row)">
                  重置副本数
                </el-button>
              </template>
            </el-table-column>
          </el-table>
          <el-table class="mt-4" :data="workloadDocs" size="small">
            <el-table-column label="对象" width="240">
              <template #default="{ row }">{{ docName(row) }}</template>
            </el-table-column>
            <el-table-column label="卷名" width="200">
              <template #default="{ row }">
                <div v-for="v in volumesOf(row)" :key="v.name">
                  {{ v.name }}
                </div>
              </template>
            </el-table-column>
            <el-table-column label="PVC 名称" width="200">
              <template #default="{ row }">
                <el-input
                  v-for="v in volumesOf(row)"
                  :key="v.name"
                  class="mb-2"
                  :model-value="volumeEdit(row.key, v.name).pvcName"
                  size="small"
                  @update:model-value="
                    (val: string) =>
                      setVolumeField(row.key, v.name, 'pvcName', val)
                  "
                />
              </template>
            </el-table-column>
            <el-table-column label="存储类" width="180">
              <template #default="{ row }">
                <el-input
                  v-for="v in volumesOf(row)"
                  :key="v.name"
                  class="mb-2"
                  :model-value="volumeEdit(row.key, v.name).storageClass"
                  size="small"
                  @update:model-value="
                    (val: string) =>
                      setVolumeField(row.key, v.name, 'storageClass', val)
                  "
                />
              </template>
            </el-table-column>
            <el-table-column label="容量" width="140">
              <template #default="{ row }">
                <el-input
                  v-for="v in volumesOf(row)"
                  :key="v.name"
                  class="mb-2"
                  :model-value="volumeEdit(row.key, v.name).capacity"
                  size="small"
                  @update:model-value="
                    (val: string) =>
                      setVolumeField(row.key, v.name, 'capacity', val)
                  "
                />
              </template>
            </el-table-column>
          </el-table>
        </el-card>

        <!-- 步骤 4：调整 NodePort -->
        <el-card v-else-if="step === 4" shadow="never">
          <template #header>调整 NodePort</template>
          <el-table :data="nodePortDocs" size="small">
            <el-table-column label="对象" width="240">
              <template #default="{ row }">{{ docName(row) }}</template>
            </el-table-column>
            <el-table-column label="端口" width="200">
              <template #default="{ row }">
                <div
                  v-for="p in rawStore.get(row.key)?.spec?.ports ?? []"
                  :key="p.name ?? p.port"
                >
                  {{ p.name || p.port }}
                </div>
              </template>
            </el-table-column>
            <el-table-column label="NodePort" width="180">
              <template #default="{ row }">
                <el-input-number
                  v-for="p in rawStore.get(row.key)?.spec?.ports ?? []"
                  :key="p.name ?? p.port"
                  class="mb-2"
                  :model-value="nodePortOf(row, p.name ?? '', p.nodePort)"
                  size="small"
                  @change="(v: number) => setNodePort(row, p.name ?? '', v)"
                />
              </template>
            </el-table-column>
          </el-table>
        </el-card>

        <!-- 步骤 5：调整 Ingress 参数 -->
        <el-card v-else-if="step === 5" shadow="never">
          <template #header>调整 Ingress 参数</template>
          <el-table :data="ingressDocs" size="small">
            <el-table-column label="对象" width="240">
              <template #default="{ row }">{{ docName(row) }}</template>
            </el-table-column>
            <el-table-column label="host" width="240">
              <template #default="{ row }">
                <el-input
                  v-for="r in rawStore.get(row.key)?.spec?.rules ?? []"
                  :key="r.host ?? ''"
                  class="mb-2"
                  :model-value="
                    ingressRuleOf(
                      row,
                      r.host ?? '',
                      r.http?.paths?.[0]?.path ?? '/',
                    )
                  "
                  size="small"
                  @update:model-value="
                    (val: string) =>
                      setIngressField(row.key, r.host ?? '', 'host', val)
                  "
                />
              </template>
            </el-table-column>
            <el-table-column label="path" width="200">
              <template #default="{ row }">
                <el-input
                  v-for="r in rawStore.get(row.key)?.spec?.rules ?? []"
                  :key="r.host ?? ''"
                  class="mb-2"
                  :model-value="
                    ingressRuleOf(
                      row,
                      r.host ?? '',
                      r.http?.paths?.[0]?.path ?? '/',
                    )
                  "
                  size="small"
                  @update:model-value="
                    (val: string) =>
                      setIngressField(row.key, r.host ?? '', 'path', val)
                  "
                />
              </template>
            </el-table-column>
          </el-table>
          <el-empty
            v-if="ingressDocs.length === 0"
            description="没有应用路由需要导入"
          />
        </el-card>

        <!-- 步骤 6：确认 -->
        <el-card v-else shadow="never">
          <template #header>确认</template>
          <el-alert :closable="false" title="请核对表单" type="warning" />
          <div class="mt-4">将要导入:</div>
          <ul>
            <li v-for="d in selectedImportDocs" :key="d.key">
              {{ docName(d) }}（{{ opOf(d) }}）
            </li>
          </ul>
          <div>将要删除:</div>
          <ul>
            <li v-for="d in selectedDeleteDocs" :key="d.key">
              {{ docName(d) }}
            </li>
          </ul>
          <el-table
            v-if="results.length > 0"
            class="mt-4"
            :data="results"
            size="small"
          >
            <el-table-column label="对象" prop="name" />
            <el-table-column label="结果" prop="msg" />
          </el-table>
          <el-alert
            v-if="finished"
            class="mt-4"
            :closable="false"
            title="已完成"
            type="success"
          >
            已成功导入了应用程序，请检查其运行情况
          </el-alert>
        </el-card>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 页头/页内容（原版 .kb-page 结构，度量取自原版运行时实测） */
.kb-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 0 12px;
}

.kb-page__title-row {
  display: flex;
  align-items: center;
  padding: 12px 0;
}

.flx-justify-between {
  justify-content: space-between;
}

.kb-page__title-left {
  display: flex;
  gap: 6px;
  align-items: center;
}

.kb-page-title-icon {
  font-size: 16px;
  color: var(--el-text-color-regular);
}

.kb-page__title {
  font-size: 20px;
  font-weight: 600;
  color: var(--el-color-primary);
}

.kb-page__pre-buttons {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-right: 12px;
  margin-left: auto;
}

.kb-page__buttons {
  display: flex;
  align-items: center;
}

.kb-page__content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
}

.kb-steps-card {
  padding: 16px 12px;
}

.kb-page-main {
  padding: 12px;
  overflow: auto;
}

.kb-step-body {
  min-height: 200px;
}

.kb-title {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.ns-row {
  display: flex;
  gap: 12px;
  width: 100%;
}

.full-width {
  width: 100%;
}

.mb10 {
  margin-bottom: 10px;
}

.kind-badge {
  display: inline-block;
  margin-right: 20px;
  margin-bottom: 20px;
}

.hint {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.mb-2 {
  margin-bottom: 4px;
}

.mb-4 {
  margin-bottom: 16px;
}

.mt-2 {
  margin-top: 8px;
}

.mt-4 {
  margin-top: 16px;
}

.section-title {
  margin-bottom: 8px;
  font-weight: 600;
}

.w-64 {
  width: 260px;
}
</style>
