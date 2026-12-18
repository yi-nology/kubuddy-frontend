<script setup lang="ts">
/**
 * Pod 详情的「容器」卡片区（原版 `kb-view-container-details` 形态）。
 *
 * 原版实测（43，30895，Pod `alert-platform-api-69886c7b65-lp7xm`，2026-12-17）：
 *   左侧图标（docker 标 + 状态点 + 重启次数）
 *   右侧：`容器` 标签 + 容器名；右侧状态标签 `running`
 *        `镜像抓取策略` 值 / `镜像` 值
 *        `当前状态` Started Ready running  `StartedAt 5 天前`
 *        动作：文件浏览器 / 下载日志 / 追踪日志 / bash（分裂下拉）/ 批量执行
 *        端口列表：`8080 TCP`（带代理图标）
 *   Pod 级按钮「调试容器」在卡片区下方。
 *
 * 复刻以前是「容器」表格（名称/类别/镜像/端口/就绪/重启次数 + 操作列），
 * 表单形态与原版不同 ⇒ 改为卡片。
 */
import { computed } from 'vue';

import { formatRelativeTime } from '#/utils/diagnostics-format';

const props = defineProps<{
  /** 批量执行可用（Pod 所属工作负载解析成功）。 */
  onBatch?: (row: any) => void;
  onDownloadLogs?: (row: any) => void;
  onFiles?: (row: any) => void;
  onLogs?: (row: any) => void;
  onTail?: (row: any) => void;
  onTerminal?: (row: any, shell: string) => void;
  /** Pod 对象（原始 apiserver 响应）。 */
  pod: any;
}>();

const SHELLS = ['bash', 'sh', 'cmd', 'powershell'];

interface CardRow {
  category: string;
  image: string;
  imagePullPolicy: string;
  name: string;
  ports: { port: string; protocol: string }[];
  ready: boolean;
  restarts: number;
  startedAt: string;
  state: string;
  stateTags: string[];
}

/** 状态标签（原版：Started / Ready ＋ 状态名）。 */
function stateTagsOf(status: any, ready: boolean): string[] {
  const tags: string[] = [];
  if (status?.state?.running) tags.push('Started');
  if (ready) tags.push('Ready');
  return tags;
}

/** 状态名（running / terminated / waiting）。 */
function stateOf(status: any): string {
  const state = status?.state ?? {};
  if (state.running) return 'running';
  if (state.terminated) return 'terminated';
  if (state.waiting) return 'waiting';
  return '-';
}

/** 卡片行（主容器 → 初始化容器 → 临时容器）。 */
const rows = computed<CardRow[]>(() => {
  const spec = props.pod?.spec ?? {};
  const status = props.pod?.status ?? {};
  const groups: [string, any[], any[] | undefined][] = [
    ['容器', spec.containers ?? [], status.containerStatuses],
    ['初始化容器', spec.initContainers ?? [], status.initContainerStatuses],
    [
      '临时容器',
      spec.ephemeralContainers ?? [],
      status.ephemeralContainerStatuses,
    ],
  ];
  const out: CardRow[] = [];
  for (const [category, list, statuses] of groups) {
    for (const c of list ?? []) {
      const st = (statuses ?? []).find((s: any) => s?.name === c?.name);
      const ports = (c?.ports ?? []).map((p: any) => ({
        port: String(p?.containerPort ?? ''),
        protocol: String(p?.protocol ?? 'TCP'),
      }));
      const state = stateOf(st);
      out.push({
        category,
        image: String(c?.image ?? ''),
        imagePullPolicy: String(c?.imagePullPolicy ?? '-'),
        name: String(c?.name ?? ''),
        ports,
        ready: st?.ready === true,
        restarts: Number(st?.restartCount ?? 0),
        startedAt: String(st?.state?.running?.startedAt ?? ''),
        state,
        stateTags: stateTagsOf(st, st?.ready === true),
      });
    }
  }
  return out;
});

/** 状态名对应的标签颜色（原版 running = success）。 */
function stateType(state: string): 'danger' | 'info' | 'success' | 'warning' {
  if (state === 'running') return 'success';
  if (state === 'terminated') return 'info';
  if (state === 'waiting') return 'warning';
  return 'info';
}
</script>

<template>
  <div class="containers">
    <el-card
      v-for="row in rows"
      :key="row.name"
      class="kb-container-card"
      shadow="never"
    >
      <div class="kb-container-card__body">
        <div class="kb-container-card__icon">
          <span class="kb-container-card__dot" :class="row.state"></span>
          <span class="kb-container-card__restart" title="重启次数">
            {{ row.restarts }}
          </span>
        </div>

        <div class="kb-container-card__content">
          <div class="kb-container-card__title">
            <el-tag effect="dark" type="primary">{{ row.category }}</el-tag>
            <span class="container-title text-mono">{{ row.name }}</span>
          </div>

          <div class="image">
            <div class="policy">
              <span class="imageLabel">镜像抓取策略</span>
              <span class="text-mono">{{ row.imagePullPolicy }}</span>
            </div>
            <span class="imageLabel">镜像</span>
            <span class="text-mono kb-mono">{{ row.image }}</span>
          </div>

          <div class="kb-container-card__status text-mono">
            <span class="kb-container-card__status-label">当前状态</span>
            <el-tag
              v-for="tag in row.stateTags"
              :key="tag"
              size="small"
              type="success"
            >
              {{ tag }}
            </el-tag>
            <el-tag
              v-if="row.state !== '-'"
              class="text-mono"
              size="small"
              :type="stateType(row.state)"
            >
              {{ row.state }}
            </el-tag>
            <span v-if="row.startedAt" class="kb-container-card__started">
              <span class="kb-info-item--key text-mono">StartedAt</span>
              <span class="kb-info-item--value text-mono">{{
                formatRelativeTime(row.startedAt)
              }}</span>
            </span>
          </div>

          <div class="container-actions">
            <div class="el-button-group container-actions__group">
              <el-button
                aria-label="文件浏览器"
                plain
                size="small"
                type="primary"
                title="文件浏览器"
                @click="onFiles?.(row)"
              >
                <svg
                  fill="currentColor"
                  viewBox="0 0 1024 1024"
                  width="14"
                  height="14"
                >
                  <path d="M128 192h768v640H128zm64 64v512h640V256z" />
                  <path d="M224 352h576v64H224zm0 160h448v64H224z" />
                </svg>
              </el-button>
              <el-button
                aria-label="下载日志"
                plain
                size="small"
                type="primary"
                title="下载日志"
                @click="onDownloadLogs?.(row)"
              >
                <svg
                  fill="currentColor"
                  viewBox="0 0 1024 1024"
                  width="14"
                  height="14"
                >
                  <path
                    d="M480 128h64v448l128-128 45 45-205 205-205-205 45-45 128 128z"
                  />
                  <path d="M192 768h640v64H192z" />
                </svg>
              </el-button>
              <el-button
                aria-label="追踪日志"
                plain
                size="small"
                type="primary"
                title="追踪日志"
                @click="onTail?.(row)"
              >
                <svg
                  fill="currentColor"
                  viewBox="0 0 1024 1024"
                  width="14"
                  height="14"
                >
                  <path
                    d="M128 640h64v128h-64zm160-192h64v320h-64zm160-192h64v512h-64zm160 128h64v384h-64zm160 192h64v192h-64z"
                  />
                </svg>
              </el-button>
              <el-dropdown
                split-button
                type="primary"
                size="small"
                @command="(cmd: string) => onTerminal?.(row, cmd)"
                @click="onTerminal?.(row, 'bash')"
              >
                {{ SHELLS[0] }}
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item
                      v-for="shell in SHELLS"
                      :key="shell"
                      :command="shell"
                    >
                      {{ shell }}
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
              <el-button
                aria-label="批量执行"
                plain
                size="small"
                type="primary"
                title="批量执行"
                @click="onBatch?.(row)"
              >
                <svg
                  fill="currentColor"
                  viewBox="0 0 1024 1024"
                  width="14"
                  height="14"
                >
                  <path
                    d="M128 192h576v64H128zm0 224h576v64H128zm0 224h384v64H128zm640-64 192 112-192 112z"
                  />
                </svg>
              </el-button>
            </div>
          </div>

          <div v-if="row.ports.length > 0" class="container-details-ports">
            <div class="ports-list app_text_mono">
              <div
                v-for="p in row.ports"
                :key="`${p.port}/${p.protocol}`"
                class="port"
              >
                <span class="containerPort">{{ p.port }}</span>
                <span class="protocol">{{ p.protocol }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </el-card>
  </div>
</template>

<style scoped>
.containers {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 12px;
}

.kb-container-card__body {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.kb-container-card__icon {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: center;
  min-width: 36px;
}

.kb-container-card__dot {
  width: 10px;
  height: 10px;
  background: var(--el-color-info);
  border-radius: 50%;
}

.kb-container-card__dot.running {
  background: var(--el-color-success);
}

.kb-container-card__dot.terminated {
  background: var(--el-text-color-secondary);
}

.kb-container-card__dot.waiting {
  background: var(--el-color-warning);
}

.kb-container-card__restart {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.kb-container-card__content {
  flex: 1 1 auto;
  min-width: 0;
}

.kb-container-card__title {
  display: flex;
  gap: 8px;
  align-items: center;
}

.container-title {
  font-weight: 600;
}

.image {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 6px;
  font-size: 13px;
}

.imageLabel {
  color: var(--el-text-color-secondary);
}

.policy {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}

.kb-container-card__status {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  margin-top: 6px;
  font-size: 12px;
}

.kb-container-card__status-label {
  color: var(--el-text-color-secondary);
}

.kb-container-card__started {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  margin-left: 8px;
}

.container-actions {
  margin-top: 8px;
}

.container-actions__group {
  display: inline-flex;
  gap: 4px;
  align-items: center;
}

.container-details-ports {
  margin-top: 8px;
}

.ports-list {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.port {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  padding: 2px 8px;
  font-size: 12px;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}

.protocol {
  color: var(--el-text-color-secondary);
}
</style>
