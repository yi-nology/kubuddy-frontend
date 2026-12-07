<script lang="ts" setup>
/**
 * 服务「从表单创建」页 —— 对齐原版 Kuboard v4.3.7.1。
 *
 *   创建页 URL  /k8s/{clusterId}/api/v1/namespaces/{namespace}/services
 *   页签        基本信息 / 基本配置 / 高级配置
 *
 * 真相源：原版 Service-uBKCeRBR.js、ServicePortsTab-d3buh5QA.js、
 * ServiceAdvancedTab-DzbtyBXl.js、K8sMetadataEditPane-BGSRCTi6.js、
 * zh-CX6afaZK.js（中文文案）+ prod-home 实测 DOM（2026-12-06）。
 *
 * 与上游的差异（有意）：原版「从 Pod 导入」按需拉取 Pod 列表；本页进入时一次拉取，
 * 导入时合并选中 Pod 的标签并跳过控制器维护的标签（pod-template-hash / controller-uid 等）。
 */
import type { PortRow, ServiceState, ServiceType } from '../createForms';

import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

import { buildServiceObject, validateService } from '../createForms';

interface FormInfo {
  apiGroup: string;
  clusterId: string;
  namespace: string;
  resource: string;
  version: string;
}

interface KvRow {
  key: string;
  value: string;
}

interface PodOption {
  labels: Record<string, string>;
  name: string;
}

const props = defineProps<{ info: FormInfo }>();
const router = useRouter();

const tab = ref('metadata');

// 原版「基本信息」三行都是折叠分区，且默认全部展开（实测 content 134/98/98）。
const metaState = reactive<Record<string, boolean>>({});
const metaIsOpen = (key: string) => metaState[key] !== false;
const metaToggle = (key: string) => {
  metaState[key] = !metaIsOpen(key);
};
const name = ref('');
const labelRows = ref<KvRow[]>([]);
const annotationRows = ref<KvRow[]>([]);
const selectorRows = ref<KvRow[]>([]);
const type = ref<ServiceType>('ClusterIP');
const headless = ref(false);
const ports = ref<PortRow[]>([emptyPort()]);
const externalName = ref('');
const externalTrafficPolicy = ref<'' | 'Cluster' | 'Local'>('');
const internalTrafficPolicy = ref<'' | 'Cluster' | 'Local'>('');
const publishNotReadyAddresses = ref(false);
const externalIPs = ref('');
const ipFamilyPolicy = ref<
  '' | 'PreferDualStack' | 'RequireDualStack' | 'SingleStack'
>('');
const trafficDistribution = ref<
  '' | 'PreferClose' | 'PreferSameNode' | 'PreferSameZone'
>('');
const sessionAffinity = ref<'ClientIP' | 'None'>('None');
const sessionAffinityTimeoutSeconds = ref<number>();
const loadBalancerIP = ref('');
const loadBalancerSourceRanges = ref('');
const loadBalancerClass = ref('');
const allocateLoadBalancerNodePorts = ref(true);
const healthCheckNodePort = ref<number>();
const pods = ref<PodOption[]>([]);
const importPod = ref('');
const saving = ref(false);

function emptyPort(): PortRow {
  return {
    appProtocol: '',
    name: '',
    nodePort: '',
    port: 80,
    protocol: 'TCP',
    targetPort: 80,
  };
}

const isExternalName = computed(() => type.value === 'ExternalName');
const showNodePort = computed(
  () =>
    !headless.value &&
    (type.value === 'NodePort' || type.value === 'LoadBalancer'),
);
const showLoadBalancer = computed(() => type.value === 'LoadBalancer');
const showExternalTraffic = computed(
  () => type.value === 'NodePort' || type.value === 'LoadBalancer',
);
const clusterIPText = computed(() => (headless.value ? 'None' : '自动分配'));

const collectionPath = computed(() => {
  const { clusterId, namespace } = props.info;
  if (!clusterId) return '';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s-api/${clusterId}/api/v1${ns}/services`;
});

function addRow(rows: KvRow[]) {
  rows.push({ key: '', value: '' });
}

function dropRow(rows: KvRow[], index: number) {
  rows.splice(index, 1);
}

function addPort() {
  ports.value.push(emptyPort());
}

function removePort(index: number) {
  if (ports.value.length <= 1) return;
  ports.value.splice(index, 1);
}

function formState(): ServiceState {
  return {
    allocateLoadBalancerNodePorts: allocateLoadBalancerNodePorts.value,
    annotations: annotationRows.value,
    externalName: externalName.value,
    externalTrafficPolicy: externalTrafficPolicy.value,
    externalIPs: externalIPs.value,
    headless: headless.value,
    healthCheckNodePort: healthCheckNodePort.value ?? undefined,
    internalTrafficPolicy: internalTrafficPolicy.value,
    ipFamilyPolicy: ipFamilyPolicy.value,
    labels: labelRows.value,
    loadBalancerClass: loadBalancerClass.value,
    loadBalancerIP: loadBalancerIP.value,
    loadBalancerSourceRanges: loadBalancerSourceRanges.value,
    name: name.value,
    namespace: props.info.namespace,
    ports: ports.value,
    publishNotReadyAddresses: publishNotReadyAddresses.value,
    selectorRows: selectorRows.value,
    sessionAffinity: sessionAffinity.value,
    sessionAffinityTimeoutSeconds:
      sessionAffinityTimeoutSeconds.value ?? undefined,
    trafficDistribution: trafficDistribution.value,
    type: type.value,
  };
}

async function submit() {
  const error = validateService(formState());
  if (error) {
    ElMessage.warning(error);
    return;
  }
  if (!collectionPath.value) {
    ElMessage.warning('无法从路由解析出资源定位信息');
    return;
  }
  saving.value = true;
  try {
    await requestClient.post<any>(
      collectionPath.value,
      buildServiceObject(formState()),
    );
    ElMessage.success('创建成功');
    router.back();
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '创建失败');
  } finally {
    saving.value = false;
  }
}

/** 控制器维护的标签：不参与「从 Pod 导入」。 */
const CONTROLLER_LABEL_RE =
  /^(apps\.kubernetes\.io\/|batch\.kubernetes\.io\/|controller-revision-hash|controller-uid|job-name|k8s\.kuboard\.cn\/|pod-template-hash|statefulset\.kubernetes\.io\/)/;

function importLabels() {
  const pod = pods.value.find((item) => item.name === importPod.value);
  if (!pod) {
    ElMessage.warning('请先选择一个容器组');
    return;
  }
  for (const [key, value] of Object.entries(pod.labels)) {
    if (CONTROLLER_LABEL_RE.test(key)) continue;
    const row = selectorRows.value.find((item) => item.key === key);
    if (row) row.value = value;
    else selectorRows.value.push({ key, value });
  }
  ElMessage.success('已合并选中容器组的标签');
}

async function loadPods() {
  const { clusterId, namespace } = props.info;
  if (!clusterId || !namespace) return;
  try {
    const res = await requestClient.get<any>(
      `/k8s-api/${clusterId}/api/v1/namespaces/${namespace}/pods`,
    );
    const items = res?.items ?? [];
    pods.value = items
      .map((item: any) => ({
        labels: (item?.metadata?.labels ?? {}) as Record<string, string>,
        name: String(item?.metadata?.name ?? ''),
      }))
      .filter((item: PodOption) => item.name);
  } catch {
    pods.value = [];
  }
}

onMounted(loadPods);
</script>

<template>
  <div class="wcf">
    <div class="wcf-head">
      <span class="wcf-head__title">新增服务</span>
      <div class="wcf-head__right">
        <a
          class="wcf-link"
          href="https://kubernetes.io/zh-cn/docs/concepts/services-networking/service/"
          rel="noreferrer"
          target="_blank"
          >官方文档</a
        >
        <a
          class="wcf-link"
          href="https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/service-resources/service-v1/"
          rel="noreferrer"
          target="_blank"
          >API 参考</a
        >
        <div class="wcf-btns">
          <el-button class="wcf-btn-l" @click="router.back()">取消</el-button>
          <el-button
            class="wcf-btn-r"
            :loading="saving"
            type="primary"
            @click="submit"
          >
            保存
          </el-button>
        </div>
      </div>
    </div>

    <el-tabs v-model="tab" class="wcf-tabs" type="card">
      <el-tab-pane label="基本信息" name="metadata">
        <div class="wcf-card wcf-secs wcf-card--inset">
          <div class="wcf-row wcf-row--sec">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">名称</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div
                class="wcf-desc"
                :class="{ 'wcf-desc--pill': metaIsOpen('名称') }"
                @click="metaToggle('名称')"
              >
                <span>名称空间内不能重名</span>
              </div>
              <div v-if="metaIsOpen('名称')" class="wcf-row__body">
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
                      placeholder="services名称"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row wcf-row--sec">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">标签</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div
                class="wcf-desc"
                :class="{ 'wcf-desc--pill': metaIsOpen('标签') }"
                @click="metaToggle('标签')"
              >
                <span>标签</span>
              </div>
              <div v-if="metaIsOpen('标签')" class="wcf-row__body">
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in labelRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(labelRows, i)">
                      删除
                    </el-button>
                  </div>
                  <el-button class="wcf-add" text @click="addRow(labelRows)">
                    新增
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row wcf-row--sec">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">注解</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div
                class="wcf-desc"
                :class="{ 'wcf-desc--pill': metaIsOpen('注解') }"
                @click="metaToggle('注解')"
              >
                <span>注解</span>
              </div>
              <div v-if="metaIsOpen('注解')" class="wcf-row__body">
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in annotationRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(annotationRows, i)">
                      删除
                    </el-button>
                  </div>
                  <el-button
                    class="wcf-add"
                    text
                    @click="addRow(annotationRows)"
                  >
                    新增
                  </el-button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="基本配置" name="spec">
        <div class="wcf-card wcf-card--inset">
          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">选择器</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span
                  >选择此服务路由流量到的容器组。容器组上的标签必须匹配选择器中的所有键值对。留空表示无选择器的服务（需自行管理
                  Endpoints）。</span
                >
              </div>
              <div class="wcf-row__body">
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in selectorRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input
                      v-model="row.key"
                      placeholder="标签 key（如 app、role）"
                    />
                    <el-input v-model="row.value" placeholder="标签 value" />
                    <el-button text @click="dropRow(selectorRows, i)">
                      删除
                    </el-button>
                  </div>
                  <el-button
                    class="wcf-add wcf-add--sm"
                    text
                    @click="addRow(selectorRows)"
                  >
                    添加标签
                  </el-button>
                  <div class="wcf-kv__row">
                    <el-select
                      v-model="importPod"
                      clearable
                      filterable
                      placeholder="选择一个 Pod"
                      style="width: 240px"
                    >
                      <el-option
                        v-for="pod in pods"
                        :key="pod.name"
                        :label="pod.name"
                        :value="pod.name"
                      />
                    </el-select>
                    <el-button @click="importLabels">导入</el-button>
                  </div>
                  <div class="wcf-hint">
                    将选中容器组的标签合并到选择器；控制器维护的标签（pod-template-hash、controller-uid
                    等）会被跳过。
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">服务类型</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span
                  >ClusterIP（默认）仅集群内暴露；NodePort
                  在每个节点固定端口暴露；LoadBalancer
                  创建云负载均衡；ExternalName 映射到外部 DNS 名称。</span
                >
              </div>
              <div class="wcf-row__body">
                <el-select v-model="type" style="width: 100%">
                  <el-option label="ClusterIP" value="ClusterIP" />
                  <el-option label="NodePort" value="NodePort" />
                  <el-option label="LoadBalancer" value="LoadBalancer" />
                  <el-option label="ExternalName" value="ExternalName" />
                </el-select>
              </div>
            </div>
          </div>

          <div v-if="isExternalName" class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">外部名称</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span>此服务映射到的 DNS 名称（例如 example.com）。</span>
              </div>
              <div class="wcf-row__body">
                <el-input
                  v-model="externalName"
                  class="wcf-mono-input"
                  placeholder="example.com"
                />
              </div>
            </div>
          </div>

          <div v-else class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">集群 IP</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span>由 apiserver 分配，创建后不可修改。</span>
              </div>
              <div class="wcf-row__body">
                <div class="wcf-kv__row">
                  <span class="wcf-mono">{{ clusterIPText }}</span>
                  <el-checkbox v-model="headless">Headless Service</el-checkbox>
                </div>
              </div>
            </div>
          </div>

          <div v-if="!isExternalName" class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">端口</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span
                  >定义此服务暴露的端口。每个端口可以有名称、协议、端口号、目标端口，以及可选的节点端口。</span
                >
              </div>
              <div class="wcf-row__body">
                <div v-for="(port, i) in ports" :key="i" class="wcf-port">
                  <div class="wcf-port__head">
                    <span>端口 {{ i + 1 }}</span>
                    <el-button
                      text
                      :disabled="ports.length <= 1"
                      @click="removePort(i)"
                    >
                      删除
                    </el-button>
                  </div>
                  <div class="wcf-port__grid">
                    <label>
                      <span>名称</span>
                      <el-input v-model="port.name" placeholder="auto" />
                    </label>
                    <label>
                      <span>协议</span>
                      <el-select v-model="port.protocol">
                        <el-option label="TCP" value="TCP" />
                        <el-option label="UDP" value="UDP" />
                        <el-option label="SCTP" value="SCTP" />
                      </el-select>
                    </label>
                    <label>
                      <span>端口</span>
                      <el-input-number
                        v-model="port.port"
                        :min="1"
                        :max="65535"
                      />
                    </label>
                    <label>
                      <span>目标端口</span>
                      <el-input
                        v-model="port.targetPort"
                        placeholder="8080 / http"
                      />
                    </label>
                    <label>
                      <span>应用协议</span>
                      <el-input v-model="port.appProtocol" placeholder="http" />
                    </label>
                    <label v-if="showNodePort">
                      <span>节点端口</span>
                      <el-input
                        v-model="port.nodePort"
                        placeholder="留空则由 apiserver 自动分配"
                      />
                    </label>
                  </div>
                </div>
                <el-button text type="primary" @click="addPort">
                  添加端口
                </el-button>
              </div>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="高级配置" name="advanced">
        <div class="wcf-card wcf-card--inset">
          <div v-if="showExternalTraffic" class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">外部流量策略</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span
                  >Cluster 将流量路由到所有端点。Local 保留客户端源 IP
                  并避免第二跳，但可能导致流量分布不均匀。</span
                >
              </div>
              <div class="wcf-row__body">
                <el-select
                  v-model="externalTrafficPolicy"
                  clearable
                  placeholder="请选择"
                  style="width: 100%"
                >
                  <el-option label="Cluster" value="Cluster" />
                  <el-option label="Local" value="Local" />
                </el-select>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">内部流量策略</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span
                  >Cluster 将流量路由到所有端点。Local 保留客户端源 IP
                  并避免第二跳，但可能导致流量分布不均匀。</span
                >
              </div>
              <div class="wcf-row__body">
                <el-select
                  v-model="internalTrafficPolicy"
                  clearable
                  placeholder="请选择"
                  style="width: 100%"
                >
                  <el-option label="Cluster" value="Cluster" />
                  <el-option label="Local" value="Local" />
                </el-select>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">发布未就绪地址</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span
                  >如果启用，未就绪的端点也将被发布。这允许您实现自定义的健康检查逻辑。</span
                >
              </div>
              <div class="wcf-row__body">
                <el-switch v-model="publishNotReadyAddresses" />
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">额外对外 IP</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span>额外接受此 Service 流量的 IP 地址，每行一个。</span>
              </div>
              <div class="wcf-row__body">
                <el-input v-model="externalIPs" :rows="3" type="textarea" />
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">IP 族策略</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span
                  >SingleStack 使用单一 IP 族；PreferDualStack
                  在集群支持时优先双栈；RequireDualStack 要求双栈。</span
                >
              </div>
              <div class="wcf-row__body">
                <el-select
                  v-model="ipFamilyPolicy"
                  clearable
                  placeholder="请选择"
                  style="width: 100%"
                >
                  <el-option label="SingleStack（单栈）" value="SingleStack" />
                  <el-option
                    label="PreferDualStack（优先双栈）"
                    value="PreferDualStack"
                  />
                  <el-option
                    label="RequireDualStack（必须双栈）"
                    value="RequireDualStack"
                  />
                </el-select>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">流量分发偏好</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span>向 kube-proxy 提示应如何在端点之间分发流量。</span>
              </div>
              <div class="wcf-row__body">
                <el-select
                  v-model="trafficDistribution"
                  clearable
                  placeholder="请选择"
                  style="width: 100%"
                >
                  <el-option label="PreferClose（就近）" value="PreferClose" />
                  <el-option
                    label="PreferSameZone（同可用区）"
                    value="PreferSameZone"
                  />
                  <el-option
                    label="PreferSameNode（同节点）"
                    value="PreferSameNode"
                  />
                </el-select>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">会话亲和性</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc">
                <span
                  >None（默认）表示没有会话亲和性，请求可能发送到任意
                  Pod。ClientIP 将来自同一客户端 IP 的所有请求发送到同一个
                  Pod。</span
                >
              </div>
              <div class="wcf-row__body">
                <el-select v-model="sessionAffinity" style="width: 100%">
                  <el-option label="None" value="None" />
                  <el-option label="ClientIP" value="ClientIP" />
                </el-select>
                <div
                  v-if="sessionAffinity === 'ClientIP'"
                  class="wcf-form-item"
                >
                  <div class="wcf-form-item__label">会话亲和性超时时间</div>
                  <div class="wcf-form-item__content">
                    <el-input-number
                      v-model="sessionAffinityTimeoutSeconds"
                      :min="0"
                    />
                    <span class="wcf-suffix">秒</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <template v-if="showLoadBalancer">
            <div class="wcf-row">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">负载均衡器 IP</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div class="wcf-desc">
                  <span
                    >请求负载均衡器的特定静态 IP。如果未指定，将分配临时
                    IP。</span
                  >
                </div>
                <div class="wcf-row__body">
                  <el-input v-model="loadBalancerIP" placeholder="0.0.0.0" />
                </div>
              </div>
            </div>

            <div class="wcf-row">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">负载均衡器源范围</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div class="wcf-desc">
                  <span
                    >限制哪些客户端 IP 可以访问负载均衡器。指定 CIDR 范围，如
                    192.168.1.0/24，每行一个。</span
                  >
                </div>
                <div class="wcf-row__body">
                  <el-input
                    v-model="loadBalancerSourceRanges"
                    :rows="3"
                    type="textarea"
                  />
                </div>
              </div>
            </div>

            <div class="wcf-row">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">分配节点端口</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div class="wcf-desc">
                  <span
                    >关闭后，负载均衡器类型的 Service 不再分配
                    NodePort，只能通过负载均衡器地址访问。</span
                  >
                </div>
                <div class="wcf-row__body">
                  <el-switch v-model="allocateLoadBalancerNodePorts" />
                </div>
              </div>
            </div>

            <div class="wcf-row">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">负载均衡器实现类</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div class="wcf-desc">
                  <span
                    >负载均衡器实现类的名称，例如
                    service.k8s.io/nop-lb。留空则使用云厂商默认实现。</span
                  >
                </div>
                <div class="wcf-row__body">
                  <el-input v-model="loadBalancerClass" />
                </div>
              </div>
            </div>

            <div v-if="externalTrafficPolicy === 'Local'" class="wcf-row">
              <div class="wcf-row__label">
                <el-checkbox :model-value="true" disabled>
                  <span class="wcf-row__title">健康检查节点端口</span>
                </el-checkbox>
              </div>
              <div class="wcf-row__content">
                <div class="wcf-desc">
                  <span
                    >接收负载均衡器健康检查的节点端口。外部流量策略为 Local
                    时必须配置。</span
                  >
                </div>
                <div class="wcf-row__body">
                  <el-input-number
                    v-model="healthCheckNodePort"
                    :min="1"
                    :max="65535"
                  />
                </div>
              </div>
            </div>
          </template>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style src="../styles/create-form.css"></style>
