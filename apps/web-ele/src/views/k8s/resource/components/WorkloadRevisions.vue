<script setup lang="ts">
/**
 * 工作负载「发布版本」列表（原版 ReplicaSets 的等价实现）。
 *
 * 原版真相源：kuboard v4.3.7.1 的 `ReplicaSets-CzMvrres.js`（列表与取数）
 * ＋ `ReplicaSetsItem-BucRr5r5.js`（单条目 + 回滚体构造）。
 *
 * 原版实测（43，Deployment 详情，2026-12-08）：
 *   「发布版本  11  #17 6 天前 当前  #16 7 天前  #15 7 天前 …」
 *   每条带「查看副本集 YAML」「删除副本集」「回滚到 #N」。
 *
 * ⚠️ 取数口径（原版逐字）：
 *   GET apps/v1 replicasets?labelSelector=<workload 的 selector>
 *   → 再按 ownerReferences 里的 workload uid 过滤（只看得到自己的版本）。
 */
import { computed } from 'vue';

import {
  buildRollbackBody,
  pickRevisions,
  revisionHealth,
  revisionHealthText,
} from '../workloadRelations';

const props = defineProps<{
  /** 该命名空间下的副本集列表（原始 apiserver 响应）。 */
  replicaSets: any[];
  /** 回滚中（禁用按钮用）。 */
  rollingBack?: boolean;
  /** 工作负载对象。 */
  workload: any;
}>();

const emit = defineEmits<{
  /** 删除某个版本的副本集。 */
  remove: [payload: { name: string }];
  /** 请求回滚到某个版本（携带请求体）。 */
  rollback: [payload: { body: any; revision: number }];
  /** 查看副本集 YAML。 */
  viewYaml: [payload: { replicaSet: any }];
}>();

/** 版本列表（倒序，当前版本最前）。 */
const revisions = computed(() =>
  pickRevisions(props.replicaSets, props.workload),
);

/** 版本数（原版标题右侧的计数）。 */
const total = computed(() => revisions.value.length);

/** 相对时间（原版用「N 天前」形态）。 */
function relativeTime(iso: string): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = Date.now() - then;
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} 个月前`;
  return `${Math.floor(months / 12)} 年前`;
}

/** 健康度（原版 ft() 口径）。 */
function healthOf(row: any): 'danger' | 'info' | 'success' | 'warning' {
  return revisionHealth(row.replicaSet);
}

/** 期望 / 就绪副本数（原版 `期望: n` `就绪: n`）。 */
function replicaCount(rs: any): { desired: number; ready: number } {
  return {
    desired: Number(rs?.status?.replicas ?? rs?.spec?.replicas ?? 0),
    ready: Number(rs?.status?.readyReplicas ?? 0),
  };
}

/** 最大历史版本数（spec.revisionHistoryLimit；缺省不显示）。 */
const historyLimit = computed(() => {
  const raw = props.workload?.spec?.revisionHistoryLimit;
  return raw === null || raw === undefined ? null : Number(raw);
});

/** 回滚：构造请求体后上抛（由父组件真正发 PUT）。 */
function onRollback(row: any) {
  emit('rollback', {
    body: buildRollbackBody(props.workload, row.replicaSet),
    revision: row.revision,
  });
}
</script>

<template>
  <section class="block">
    <div class="revisions__head">
      <h3 class="block__title">发布版本</h3>
      <el-tag
        v-if="historyLimit !== null"
        class="revisions__limit"
        effect="plain"
        size="small"
        type="info"
      >
        最大历史版本数 {{ historyLimit }}
      </el-tag>
    </div>

    <el-empty v-if="total === 0" description="没有发布版本" :image-size="60" />

    <ul v-else class="revisions">
      <li v-for="row in revisions" :key="row.revision" class="revision">
        <div class="revision__meta">
          <span class="revision__created"
            >已创建<span class="revision__time">{{
              relativeTime(row.creationTimestamp)
            }}</span></span
          >
          <el-tag
            v-if="!row.isCurrent"
            class="revision__tag"
            effect="plain"
            size="small"
            type="info"
          >
            #{{ row.revision }} 非当前版本
          </el-tag>
        </div>

        <div class="revision__head">
          <span class="revision__rs text-mono">{{ row.replicaSetName }}</span>
          <span class="revision__no text-mono">#{{ row.revision }}</span>
        </div>

        <div class="revision__counts text-mono">
          <span>期望: {{ replicaCount(row.replicaSet).desired }}</span>
          <span>就绪: {{ replicaCount(row.replicaSet).ready }}</span>
          <span
            class="revision__status"
            :class="[`revision__status--${healthOf(row)}`]"
          >
            {{ revisionHealthText(healthOf(row)) }}
          </span>
        </div>

        <div class="revision__actions">
          <el-button
            v-if="!row.isCurrent"
            type="warning"
            size="small"
            :loading="rollingBack"
            @click="onRollback(row)"
          >
            回滚
          </el-button>
          <el-button
            plain
            size="small"
            type="info"
            @click="emit('viewYaml', { replicaSet: row.replicaSet })"
          >
            YAML
          </el-button>
          <el-button
            plain
            size="small"
            type="danger"
            @click="emit('remove', { name: row.replicaSetName })"
          >
            删除
          </el-button>
        </div>

        <div v-if="row.images.length > 0" class="revision__images">
          <span
            v-for="img in row.images"
            :key="img.name"
            class="revision__image text-mono"
            :title="img.image"
          >
            {{ img.image }}
            <span v-if="img.digest" class="revision__digest">{{
              img.digest
            }}</span>
          </span>
        </div>

        <!--
          发布版本条目内嵌事件区（原版 .rs-timeline__events）：
          表头「原因 / 时间 / 次数 / 信息」，无事件时文案
          「没有与 <副本集名> 关联的事件」。只有**当前版本**条目带这块
          （43 实测 30895：仅 #46 那条有，历史版本没有）。
        -->
        <div v-if="row.isCurrent" class="rs-timeline__events">
          <div class="event__header content text-mono">
            <span class="event__reason">原因</span>
            <span class="event__time">时间</span>
            <span class="event__count">次数</span>
            <span class="event__message">信息</span>
          </div>
          <el-empty
            class="kb-events-empty"
            :description="`没有与 ${row.replicaSetName} 关联的事件`"
            :image-size="40"
          />
        </div>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.block {
  margin-top: 16px;
}

.block__title {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
}

.revisions__head {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 8px;
}

.revisions__head .block__title {
  margin: 0;
}

.revisions__limit {
  font-weight: 400;
}

.revisions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.revision {
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
}

.revision__meta {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.revision__head {
  display: flex;
  gap: 8px;
  align-items: center;
}

.revision__counts {
  display: flex;
  gap: 10px;
  align-items: center;
  margin-top: 4px;
  font-size: 12px;
}

.revision__status--success {
  color: var(--el-color-success);
}

.revision__status--info,
.revision__status--warning,
.revision__status--danger {
  color: var(--el-text-color-secondary);
}

.revision__no {
  font-weight: 600;
}

.revision__time {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.revision__images {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.revision__digest {
  opacity: 0.7;
}

.revision__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.rs-timeline__events {
  margin-top: 10px;
}

.event__header {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 4px 0;
  font-size: 12px;
  font-weight: 700;
  color: var(--el-text-color-secondary);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.event__reason {
  width: 120px;
}

.event__time {
  width: 120px;
}

.event__count {
  width: 50px;
  text-align: center;
}

.event__message {
  flex: 1 1 auto;
}

.kb-events-empty {
  padding: 4px 0;
}
</style>
