<script setup lang="ts">
/**
 * 行内动作按钮 —— 对齐原版 `button.el-button.is-link`（差异 C6 残差：元素形态与间距来源）。
 *
 * 原版实测（20 环境 + 原版 dist）：
 *   · 行内动作容器 = `div.flx-center.kb-op-actions`（flex-wrap: wrap）；
 *   · 动作元素 = `button.el-button.is-link`，颜色语义：
 *       日志/终端 · 访问 → success；编辑 · YAML · 创建副本 · 查看 → primary；
 *       重置密码 → warning；删除 → danger；
 *   · 间距**不是**容器上的 gap，而是 Element Plus 自带的
 *     `.el-button + .el-button { margin-left: 12px }`。
 *
 * ⚠️ 本仓没有 `@element-plus/icons-vue` ⇒ 图标用内联 svg（与 expand/panels/PanelIcon.vue 同思路）。
 * ⚠️ 用 `el-button link` 而不是 `a`/`span`：元素类型与原版一致，
 *    间距与盒宽（按钮盒宽大于文本 ⇒ 与原版 auth 页「重置密码→删除」间距为 0 同源）
 *    都会随之对齐，而不是靠手工设 margin 模拟。
 */
import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    /** 图标名（见 ICON_PATHS）。 */
    icon?: string;
    /** 按钮文案（紧凑形态下原版隐藏文字、只留图标）。 */
    label?: string;
    /** 紧凑形态：原版此时 title 为空（只留图标）。 */
    noTitle?: boolean;
    /** 原版非紧凑形态下的 title 提示（紧凑形态下原版 title 为空）。 */
    title?: string;
    /** 颜色语义（对齐原版 el-button 的 type）。 */
    type?: 'danger' | 'primary' | 'success' | 'warning';
    /**
     * 外层再包一层（对齐原版的独立按钮组件）。
     *
     * ⚠️ 原版「重置密码」用的是 KbButtonRefresh 组件（不是裸 el-button）⇒ EP 的
     *    `.el-button + .el-button{margin-left:12px}` **匹配不到**它后面的按钮
     *    ⇒ 原版实测「重置密码 → 删除」间距为 **0**。这里用同样的结构复现。
     */
    wrapper?: boolean;
  }>(),
  { icon: '', label: '', title: '', type: 'primary' },
);

/** 24×24 视框的描边图标（单 path）。 */
const ICON_PATHS: Record<string, string> = {
  copy: 'M9 9h10v10H9zM5 15H4V4h11v1',
  delete: 'M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13M10 11v6M14 11v6',
  document: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  eye: 'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6zM12 9a3 3 0 100 6 3 3 0 000-6z',
  key: 'M8 12a3 3 0 100 6 3 3 0 000-6zM11 12h9M17 12v3M20 12v2',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7L11.5 7M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7L12.5 17',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  terminal: 'M4 5h16v14H4zM7 10l2 2-2 2M12 14h5',
};

const path = computed(() => (props.icon ? (ICON_PATHS[props.icon] ?? '') : ''));

/** 悬停提示：默认取文案；紧凑形态（noTitle）下按原版置空。 */
const titleText = computed(() => {
  if (props.noTitle) return undefined;
  return props.title ?? props.label ?? undefined;
});
</script>

<template>
  <span v-if="wrapper" class="kb-row-action-wrap">
    <el-button class="kb-row-action" link :type="type" :title="titleText">
      <svg
        v-if="icon"
        aria-hidden="true"
        class="kb-row-action__icon"
        fill="none"
        viewBox="0 0 24 24"
      >
        <path
          :d="path"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-linejoin="round"
          stroke-width="1.8"
        />
      </svg>
      <span v-if="label" class="kb-row-action__label">{{ label }}</span>
    </el-button>
  </span>
  <el-button v-else class="kb-row-action" link :type="type" :title="titleText">
    <svg
      v-if="icon"
      aria-hidden="true"
      class="kb-row-action__icon"
      fill="none"
      viewBox="0 0 24 24"
    >
      <path
        :d="path"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="1.8"
      />
    </svg>
    <span v-if="label" class="kb-row-action__label">{{ label }}</span>
  </el-button>
</template>

<style scoped>
.kb-row-action {
  padding: 0;
  vertical-align: middle;
}

.kb-row-action__icon {
  flex: none;

  /* 固定 px（不用 1em）：紧凑形态下父级是 font-size:0 ⇒ 1em 会算成 0，图标会被压没。 */
  width: 14px;
  height: 14px;
  margin-right: 2px;
  vertical-align: -0.125em;
}
</style>
