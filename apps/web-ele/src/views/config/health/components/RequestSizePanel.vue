<script setup lang="ts">
import { computed, ref } from 'vue';

/**
 * 反向代理「请求体大小预算」探测面板。
 *
 * 覆盖上游 2 条端点（原版 chunk RequestSizePanel-D0Dl24gv.js）：
 *   GET  /k8s-ws/request-size             —— 打一发带 pad 的请求，看网关放不放行
 *   POST /api/health.../request-size-probe —— 把测出来的上下界上报给诊断快照
 *
 * 为什么要测：Kuboard 的授权规则是**每命中一个命名空间算一条 scope**写在请求里，
 * 反代/网关对 URL 或请求头大小有限制时，命名空间一多就会莫名 400/413。
 * 后端给出的换算口径（diagnosticsApproxNamespaces）：
 *   可用字节 = requestBytes - 134（基础 query）- 1024（头开销），每个 scope 约 31 字节。
 *
 * 探测策略：二分开区间 [1KiB, 8MiB]，每次 pad 到目标字节数；
 * 200 ⇒ 接受，其它（413/400/网络错误）⇒ 拒绝。最多 16 轮。
 */
import { ElMessage } from 'element-plus';

import {
  probeRequestSize,
  reportRequestSizeProbe,
} from '#/api/core/diagnostics';

defineOptions({ name: 'RequestSizePanel' });

const LOW_START = 1024;
const HIGH_START = 8 * 1024 * 1024;
const MAX_ATTEMPTS = 16;

const running = ref(false);
/** 每次尝试的结论（按发生顺序）。 */
const tries = ref<{ bytes: number; note: string; ok: boolean }[]>([]);
/** 能接受的最大字节数（探测完成前为 null）。 */
const acceptedBytes = ref<null | number>(null);
/** 首次被拒的字节数。 */
const rejectedBytes = ref<null | number>(null);

/** 按后端公式估算可容纳的命名空间数。 */
const approxNamespaces = computed(() => {
  const n = acceptedBytes.value;
  if (n === null) {
    return null;
  }
  const usable = n - 134 - 1024;
  return usable <= 0 ? 0 : Math.floor(usable / 31);
});

function pad(n: number) {
  return 'x'.repeat(n);
}

/** 打一发，返回是否被接受。 */
async function attempt(bytes: number) {
  try {
    await probeRequestSize({ pad: pad(Math.max(bytes - 64, 1)) });
    tries.value.push({ bytes, note: 'accepted', ok: true });
    return true;
  } catch (error: any) {
    const status = error?.status ?? error?.code ?? 0;
    tries.value.push({
      bytes,
      note: 'rejected (' + String(status) + ') ' + (error?.message ?? ''),
      ok: false,
    });
    return false;
  }
}

async function run() {
  running.value = true;
  tries.value = [];
  acceptedBytes.value = null;
  rejectedBytes.value = null;
  try {
    let low = LOW_START;
    let high = HIGH_START;
    const lowOk = await attempt(low);
    if (!lowOk) {
      rejectedBytes.value = low;
      ElMessage.error('1KiB 请求都被拒绝，先排查反向代理/鉴权链路');
      return;
    }
    acceptedBytes.value = low;
    let sawReject = false;
    for (let i = 0; i < MAX_ATTEMPTS && high - low > 1024; i++) {
      const mid = Math.floor((low + high) / 2);
       
      const ok = await attempt(mid);
      if (ok) {
        low = mid;
        acceptedBytes.value = mid;
      } else {
        high = mid;
        rejectedBytes.value = mid;
        sawReject = true;
      }
    }
    if (!sawReject) {
      rejectedBytes.value = null;
    }
    await reportRequestSizeProbe({
      acceptedBytes: acceptedBytes.value ?? undefined,
      authIncluded: true,
      browserHost: window.location.host,
      path: '/k8s-ws/request-size',
      rejectedBytes: rejectedBytes.value ?? undefined,
      status: rejectedBytes.value === null ? 'ok' : 'bounded',
      timestamp: new Date().toISOString(),
    });
    ElMessage.success('探测完成，已上报诊断快照');
  } finally {
    running.value = false;
  }
}
</script>

<template>
  <el-card shadow="never">
    <template #header>
      <div class="head">
        <span>请求体大小预算</span>
        <el-button
          :loading="running"
          data-testid="btn-probe-request-size"
          size="small"
          type="primary"
          @click="run"
        >
          开始探测
        </el-button>
      </div>
    </template>

    <el-descriptions :column="3" border size="small">
      <el-descriptions-item label="最大可接受字节">
        {{ acceptedBytes === null ? '-' : acceptedBytes }}
      </el-descriptions-item>
      <el-descriptions-item label="首次被拒字节">
        {{ rejectedBytes === null ? '未触顶（8MiB 内）' : rejectedBytes }}
      </el-descriptions-item>
      <el-descriptions-item label="估算可容纳命名空间">
        {{ approxNamespaces === null ? '-' : approxNamespaces }}
      </el-descriptions-item>
    </el-descriptions>

    <el-table :data="tries" class="mt-3" max-height="240" size="small">
      <el-table-column label="字节数" prop="bytes" width="140" />
      <el-table-column label="结论" prop="note" />
    </el-table>
  </el-card>
</template>

<style scoped>
.head {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.mt-3 {
  margin-top: 12px;
}
</style>
