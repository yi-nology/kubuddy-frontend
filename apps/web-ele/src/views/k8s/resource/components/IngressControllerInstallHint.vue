<script setup lang="ts">
import type { ResourceAvailabilityHint } from '#/api/core/cluster-cache-ext';

/**
 * Ingress 控制器安装提示（对齐上游 `IngressControllerInstallHint-BCzmtCz-.js`）。
 *
 * 上游逐字语义：
 *   - props：`{ clusterId, controllerName }`
 *   - watch(controllerName)：先 clearTimeout 上一次；`!name` ⇒ 清空 available/hint；
 *     否则置 loading 并 **300ms 防抖**后调
 *     `checkResourceAvailable({clusterId, apiGroup:'networking.k8s.io',
 *       resource:'ingressclasses/' + controllerName})`
 *     —— 注意 resource 传的是**带实例名的资源键**，后端据此反查该控制器是否已部署
 *     （kubuddy-service/biz/service/cluster_cache2.go:411 checkIngressControllerAvailable）；
 *   - 请求异常 ⇒ `available = true`（不能把网络错误说成「组件没装」）；
 *   - 只有 `!loading && available === false && hint != null` 才渲染提示：
 *     el-alert(warning, title = hint.componentName || controllerName)，
 *     内含只读输入框（installCommand + 复制）与 installDocUrl 链接。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { checkResourceAvailable } from '#/api/core/cluster-cache-ext';

defineOptions({ name: 'IngressControllerInstallHint' });

const props = defineProps<{
  /** 集群 uid。 */
  clusterId: string;
  /** 控制器标识（IngressClass.spec.controller）。 */
  controllerName: string;
}>();

/** 上游 `t`：请求进行中。 */
const loading = ref(false);
/** 上游 `a`：三态（null = 未查）。 */
const available = ref<boolean | null>(null);
/** 上游 `e`：安装提示。 */
const hint = ref<null | ResourceAvailabilityHint>(null);

/** 上游 `r`：防抖定时器。 */
let timer: null | ReturnType<typeof setTimeout> = null;

/** 上游 `h`：是否显示提示。 */
const showHint = computed(
  () => !loading.value && available.value === false && Boolean(hint.value),
);

/** 查一次可用性（对齐上游 `y`）。 */
async function check(name: string) {
  if (!name || !props.clusterId) {
    available.value = null;
    hint.value = null;
    return;
  }
  loading.value = true;
  try {
    const res = await checkResourceAvailable({
      apiGroup: 'networking.k8s.io',
      clusterId: props.clusterId,
      resource: `ingressclasses/${name}`,
    });
    available.value = res?.available ?? false;
    hint.value = res?.hint ?? null;
  } catch {
    // 上游：catch 里 available = true（异常不等于组件缺失）
    available.value = true;
    hint.value = null;
  } finally {
    loading.value = false;
  }
}

/** 复制安装命令。 */
async function copyCommand() {
  const command = hint.value?.installCommand ?? '';
  if (!command) return;
  try {
    await navigator.clipboard.writeText(command);
    ElMessage.success('已复制安装命令');
  } catch {
    ElMessage.error('复制失败，请手动选择命令文本');
  }
}

watch(
  () => props.controllerName,
  (name) => {
    if (timer) clearTimeout(timer);
    if (!name) {
      available.value = null;
      hint.value = null;
      return;
    }
    loading.value = true;
    timer = setTimeout(() => {
      check(name);
    }, 300);
  },
  { immediate: false },
);

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});
</script>

<template>
  <div v-if="showHint" class="install-hint">
    <el-alert
      :closable="false"
      :title="hint?.componentName || controllerName"
      show-icon
      type="warning"
    >
      <div class="install-hint__body">
        <div v-if="hint?.description" class="install-hint__desc">
          {{ hint.description }}
        </div>
        <div v-if="hint?.installCommand" class="install-hint__command">
          <el-input
            :model-value="hint.installCommand"
            class="install-hint__command-input"
            readonly
            size="small"
          >
            <template #append>
              <el-button size="small" @click="copyCommand">复制</el-button>
            </template>
          </el-input>
        </div>
        <div v-if="hint?.installDocUrl" class="install-hint__doc">
          <a :href="hint.installDocUrl" rel="noreferrer" target="_blank">
            {{ hint.installDocUrl }}
          </a>
        </div>
      </div>
    </el-alert>
  </div>
</template>

<style scoped>
.install-hint {
  margin-top: 8px;
}

.install-hint__body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.install-hint__desc {
  font-size: 12px;
}

.install-hint__command-input {
  font-family: monospace;
}

.install-hint__doc {
  font-size: 12px;
  word-break: break-all;
}
</style>
