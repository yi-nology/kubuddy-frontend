<script setup lang="ts">
/**
 * 列表「名称」单元格 —— 逐字复刻原版 \`K8sObjectName\`（差异 C9 + C5）。
 *
 * 取证基准：原版 dist \`js/K8sObjectName-t1T7HMMO.js\` + \`css/K8sObjectName-Ci4jeIsr.css\`
 * （Java Kuboard v4.3.7.1）：
 *
 *   span.kb-object-name (+ .kb-deleting-row 当 deleting)
 *     · deleting 时：el-icon.kb-object-name__spinner > ElIconLoading
 *     · link=true：el-button(type = deleting ? 'danger' : 'primary', link,
 *                  class="text-mono kb-object-name__link",
 *                  style = deleting ? 'text-decoration-line: line-through' : undefined,
 *                  onClick → emit('open')) > KbMiddleEllipsis(text=name)
 *     · link=false：span.text-mono.kb-object-name__text > KbMiddleEllipsis(text=name)
 *
 * 与复刻前的差别（原缺陷）：名称是裸 \`<a class="row-name-link">\`，既没有中段省略
 * （长名只靠单元格 ellipsis 吃掉尾部随机串）、也没有删除中的 spinner / 删除线。
 *
 * ⚠️ 本仓没有 \`@element-plus/icons-vue\` 依赖 ⇒ spinner 用内联 svg（同 expand/panels/PanelIcon.vue
 * 的做法），不引入新依赖。
 */
import KbMiddleEllipsis from './KbMiddleEllipsis.vue';

withDefaults(
  defineProps<{
    /** 该行正在删除中（spinner + danger + 删除线）。 */
    deleting?: boolean;
    /** 是否渲染成可点（原版默认 false；列表页传 true）。 */
    link?: boolean;
    /** 对象名。 */
    name?: string;
  }>(),
  { name: '', link: false, deleting: false },
);

const emit = defineEmits<{ open: [] }>();
</script>

<template>
  <span class="kb-object-name" :class="{ 'kb-deleting-row': deleting }">
    <el-icon v-if="deleting" class="kb-object-name__spinner">
      <svg aria-hidden="true" fill="none" viewBox="0 0 24 24">
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          stroke-opacity="0.25"
          stroke-width="2.4"
        />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          stroke-linecap="round"
          stroke-width="2.4"
        />
      </svg>
    </el-icon>
    <el-button
      v-if="link"
      :type="deleting ? 'danger' : 'primary'"
      link
      class="text-mono kb-object-name__link"
      :style="deleting ? 'text-decoration-line: line-through' : undefined"
      @click="emit('open')"
    >
      <KbMiddleEllipsis :text="name" />
    </el-button>
    <span v-else class="text-mono kb-object-name__text">
      <KbMiddleEllipsis :text="name" />
    </span>
  </span>
</template>

<style scoped>
/* 原版 css/K8sObjectName-Ci4jeIsr.css 逐字（含 spinner 动画）。 */
.kb-object-name {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
}

.kb-object-name__link {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
}

.kb-object-name__link > span {
  min-width: 0;
  overflow: hidden;
}

.kb-object-name__text {
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
}

.kb-object-name__spinner {
  flex: none;
  margin-right: 5px;
  margin-bottom: 3px;
  animation: kb-object-name-spin 1.8s linear infinite;
}

@keyframes kb-object-name-spin {
  0% {
    transform: rotate(0deg);
  }

  100% {
    transform: rotate(360deg);
  }
}

/* 原版全局 .kb-deleting-row（行列在删除中：红字 + 删除线）。
   原版挂在列表页 scoped 样式里，这里落在组件根 span 上，效果等价。 */
.kb-deleting-row {
  color: var(--el-color-danger);
  text-decoration: line-through;
}
</style>
