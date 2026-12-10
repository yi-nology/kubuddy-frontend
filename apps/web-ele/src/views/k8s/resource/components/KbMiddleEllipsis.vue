<script setup lang="ts">
/**
 * 名称「中段省略」—— 逐字复刻原版 \`KbMiddleEllipsis\`。
 *
 * 取证基准：原版 dist \`js/K8sObjectName-t1T7HMMO.js\`（Java Kuboard v4.3.7.1）：
 *
 *   const w = 18, O = 4;                  // tailMaxLen 默认 18，head 最小长度 4
 *   function R(e, l = w) {                // 拆分 head / tail
 *     if (!e) return { head: '', tail: '' };
 *     const t = Math.max(e.lastIndexOf('-'), e.lastIndexOf('.'));
 *     if (t <= 0) return { head: e, tail: '' };
 *     const a = e.slice(0, t), n = e.slice(t);   // tail **含**分隔符
 *     return a.length < O || n.length > l ? { head: e, tail: '' } : { head: a, tail: n };
 *   }
 *
 * 为什么拆两段：K8s 对象名多是 \`deployment-7d9f8c6b5-x2vqk\` 这种「可读前缀 + 随机后缀」，
 * 常规 \`text-overflow: ellipsis\` 会先吃掉后缀（用户最需要区分的那段）⇒ 原版把
 * **尾部固定不缩**、只让 head 段省略，于是「前缀…后缀」始终可见。
 *
 * 截断判定：head span 的 \`scrollWidth > clientWidth + 1\`（onMounted + ResizeObserver
 * + watch(text)），true 时才启用 el-tooltip（disabled=!truncated，show-after=300）。
 */
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue';

const props = withDefaults(
  defineProps<{
    /** tail 段最大长度（原版 tailMaxLen，默认 18）。 */
    tailMaxLen?: number;
    /** 完整对象名。 */
    text?: string;
  }>(),
  { text: '', tailMaxLen: 18 },
);

/** 原版常量：tailMaxLen 默认 18（w）、head 最小长度 4（O）。 */
const TAIL_MAX_LEN = 18;
const HEAD_MIN_LEN = 4;

/** 拆分 head / tail —— 与原版 \`R()\` 逐行等价（tail 含分隔符）。 */
function splitName(
  name: string,
  tailMaxLen: number = TAIL_MAX_LEN,
): { head: string; tail: string } {
  if (!name) return { head: '', tail: '' };
  const at = Math.max(name.lastIndexOf('-'), name.lastIndexOf('.'));
  if (at <= 0) return { head: name, tail: '' };
  const head = name.slice(0, at);
  const tail = name.slice(at);
  return head.length < HEAD_MIN_LEN || tail.length > tailMaxLen
    ? { head: name, tail: '' }
    : { head, tail };
}

const headRef = ref<HTMLElement>();
const truncated = ref(false);

const parts = computed(() =>
  splitName(props.text ?? '', props.tailMaxLen ?? TAIL_MAX_LEN),
);

/** 截断判定：用 head span 的实际内容宽 vs 可见宽（+1 消掉亚像素误差）。 */
function measure() {
  const el = headRef.value;
  truncated.value = !!el && el.scrollWidth > el.clientWidth + 1;
}

let observer: ResizeObserver | undefined;

onMounted(() => {
  measure();
  if (typeof ResizeObserver === 'undefined' || !headRef.value) return;
  observer = new ResizeObserver(measure);
  observer.observe(headRef.value);
});

onBeforeUnmount(() => observer?.disconnect());

watch(
  () => [props.text, props.tailMaxLen],
  () => {
    void nextTick(measure);
  },
);
</script>

<template>
  <el-tooltip
    :content="text"
    :disabled="!truncated"
    placement="top"
    :show-after="300"
  >
    <span class="kb-ellipsis-middle">
      <span ref="headRef" class="kb-ellipsis-middle__head">{{
        parts.head
      }}</span>
      <span v-if="parts.tail" class="kb-ellipsis-middle__tail">{{
        parts.tail
      }}</span>
    </span>
  </el-tooltip>
</template>

<style scoped>
/* 原版 css/K8sObjectName-Ci4jeIsr.css 的 .kb-ellipsis-middle* 三条，逐字。 */
.kb-ellipsis-middle {
  display: inline-flex;
  align-items: baseline;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  vertical-align: bottom;
  white-space: nowrap;
}

.kb-ellipsis-middle__head {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.kb-ellipsis-middle__tail {
  flex: 0 0 auto;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
