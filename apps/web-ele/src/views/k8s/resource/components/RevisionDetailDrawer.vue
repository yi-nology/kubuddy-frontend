<script setup lang="ts">
/**
 * StatefulSet 版本详情抽屉（原版 `RevisionDetailDrawer-BYcKfp4o.js`，v4.3.7.3）。
 *
 * 43 原版实测（30895，点击「查看版本参数 ›」/「›」打开的 `.rev-drawer.el-drawer.rtl`）：
 *   · 宽度 420px（inline `style="width: 420px"`），`rtl` 右滑，overlay `rgba(0,0,0,.5)`；
 *   · 头部 `rev-drawer__head`：`rev-drawer__title`「版本 #2」+ 第二行（`el-tag` 当前/历史
 *     + `rev-drawer__name.kb-mono` 修订名）+ 右上 `rev-drawer__close` 文本按钮（14px 图标，
 *     无文字，`el-button is-text`）；
 *   · `el-descriptions` 三行：创建时间 / 该版本容器组数 / 发布版本（`#2` + `(7655c7)`）；
 *   · `rev-drawer__section`「容器镜像」→ 每个容器一张 `rev-image` 卡
 *     （`rev-image__line` 容器名 + `rev-image__value` 镜像全名）；
 *   · `rev-drawer__note` 说明段；
 *   · 底部 `rev-drawer__footer`（`el-drawer__footer`）：`关闭`（default）、
 *     `只看该版本的容器组`（primary plain）、`用此版本回滚（规划中）`（disabled，
 *     外包 `rev-drawer__rollback` 带 tooltip）。
 *
 * 交互（实测）：`Escape` / 点遮罩 / 点右上关闭按钮 / 点「关闭」都关闭；抽屉关闭后无残
 * 留 overlay。点「只看该版本的容器组」= 选中该版本并关闭抽屉（右栏变为
 * 「仅显示版本 #xxxxxx 的容器组 | 显示全部」）。
 *
 * ⚠️ 本仓版本：抽屉内容取自 `controllerrevisions`（`data.spec.template.spec`）——与原版
 *    同源；「用此版本回滚」按原版 disabled（StatefulSet 暂不支持原生回滚，tooltip
 *    文案逐字：StatefulSet 暂不支持原生回滚：把旧模板写回会再产生一个新版本，该能力仍在
 *    规划中。）。
 */
import { computed } from 'vue';

import DetailIcon from '#/components/DetailIcon.vue';
import { formatRelativeTime } from '#/utils/diagnostics-format';

interface RevisionDrawerRow {
  createdAt: string;
  hash: string;
  /** 容器（名 / 镜像全名）。 */
  images: { image: string; name: string }[];
  isCurrent: boolean;
  isUpdate: boolean;
  name: string;
  podCount: number;
  revision: number;
}

defineOptions({ name: 'RevisionDetailDrawer' });

const props = defineProps<{
  /** 是否打开。 */
  modelValue: boolean;
  /** 版本行；空 = 不渲染内容（原版 `rev-drawer__empty`）。 */
  revision: null | RevisionDrawerRow;
}>();

const emit = defineEmits<{
  /** 只看该版本的容器组（= 选中该版本并关闭抽屉）。 */
  onlyPods: [row: RevisionDrawerRow];
  'update:modelValue': [open: boolean];
}>();

const open = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const tagType = computed<'info' | 'primary' | 'success'>(() => {
  const row = props.revision;
  if (!row) return 'info';
  return row.isCurrent ? 'primary' : row.isUpdate ? 'success' : 'info';
});

const tagText = computed(() => {
  const row = props.revision;
  if (!row) return '';
  return row.isCurrent ? '当前' : row.isUpdate ? '最新' : '历史';
});

function close() {
  open.value = false;
}

function onOnlyPods() {
  if (!props.revision) return;
  emit('onlyPods', props.revision);
  close();
}

const ROLLBACK_TIP =
  'StatefulSet 暂不支持原生回滚：把旧模板写回会再产生一个新版本，该能力仍在规划中。';

const NOTE =
  '版本信息来自集群中的容器修订记录。「当前」是正在服务的版本，「最新」是本次滚动更新要到达的版本 —— 分批发布期间两者可能不同，这是正常状态。';
</script>

<template>
  <el-drawer
    v-model="open"
    class="rev-drawer"
    direction="rtl"
    :size="420"
    :with-header="false"
    destroy-on-close
  >
    <div v-if="revision" class="rev-drawer__body">
      <div class="rev-drawer__head">
        <div class="rev-drawer__heading">
          <span class="rev-drawer__title">版本 #{{ revision.revision }}</span>
          <div class="rev-drawer__sub">
            <el-tag effect="plain" size="small" :type="tagType">
              {{ tagText }}
            </el-tag>
            <span class="rev-drawer__name kb-mono" :title="revision.name">
              {{ revision.name }}
            </span>
          </div>
        </div>
        <el-button
          aria-label="关闭"
          class="rev-drawer__close"
          text
          title="关闭"
          @click="close"
        >
          <DetailIcon name="close" :size="14" />
        </el-button>
      </div>

      <el-descriptions class="rev-drawer__meta" :column="1" border>
        <el-descriptions-item label="创建时间">
          <span class="rev-drawer__time">{{
            formatRelativeTime(revision.createdAt)
          }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="该版本容器组数">
          <span class="kb-num">{{ revision.podCount }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="发布版本">
          <span class="kb-mono">#{{ revision.revision }}</span>
          <span class="rev-drawer__hash">({{ revision.hash }})</span>
        </el-descriptions-item>
      </el-descriptions>

      <div class="rev-drawer__section">容器镜像</div>
      <div class="rev-drawer__images">
        <div
          v-for="img in revision.images"
          :key="img.name + img.image"
          class="rev-image"
        >
          <div class="rev-image__line">
            <span class="rev-image__name">{{ img.name }}</span>
          </div>
          <div class="rev-image__value kb-mono" :title="img.image">
            {{ img.image }}
          </div>
        </div>
      </div>

      <div class="rev-drawer__note">{{ NOTE }}</div>
    </div>
    <div v-else class="rev-drawer__empty">未找到该版本的修订记录</div>

    <template #footer>
      <div class="rev-drawer__footer">
        <el-button @click="close">关闭</el-button>
        <el-button
          :disabled="!revision"
          plain
          type="primary"
          @click="onOnlyPods"
        >
          只看该版本的容器组
        </el-button>
        <el-tooltip :content="ROLLBACK_TIP" placement="top">
          <span class="rev-drawer__rollback">
            <el-button disabled>用此版本回滚（规划中）</el-button>
          </span>
        </el-tooltip>
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.rev-drawer__body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: 16px;
}

.rev-drawer__head {
  display: flex;
  gap: 8px;
  align-items: flex-start;
}

.rev-drawer__heading {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
}

.rev-drawer__title {
  font-size: 16px;
  font-weight: 600;
  line-height: normal;
  color: var(--el-text-color-primary);
}

.rev-drawer__sub {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.rev-drawer__name {
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

.rev-drawer__close {
  flex-shrink: 0;
  width: 44px;
  height: 32px;
  padding: 8px 15px;
  font-size: 14px;
  color: var(--el-text-color-regular);
}

.rev-drawer__hash {
  margin-left: 4px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.rev-drawer__section {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.rev-drawer__images {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rev-image {
  padding: 4px 8px;
  background-color: var(--el-fill-color-light);
  border-radius: 4px;
}

.rev-image__line {
  display: flex;
  gap: 4px;
  align-items: center;
}

.rev-image__name {
  font-size: 12px;
  color: var(--el-text-color-regular);
}

.rev-image__value {
  font-size: 12px;
  line-height: normal;
  color: var(--el-text-color-primary);
  word-break: break-all;
}

.rev-drawer__note {
  padding: 8px;
  font-size: 11px;
  line-height: 16.5px;
  color: var(--el-text-color-secondary);
  background-color: var(--el-fill-color);
  border-radius: 4px;
}

.rev-drawer__empty {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.rev-drawer__footer {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  justify-content: flex-end;
}

.rev-drawer__rollback {
  display: inline-flex;
}

.kb-mono {
  font-family: var(--el-font-family-monospace, ui-monospace, monospace);
  font-size: 12px;
}
</style>
