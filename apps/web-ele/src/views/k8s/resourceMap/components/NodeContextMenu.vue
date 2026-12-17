<script setup lang="ts">
/**
 * 资源全景图 —— 节点右键菜单。
 *
 * 对齐原版 `views/k8s/resourceMap/components/NodeContextMenu.vue`：在画布节点上
 * 右键弹出动作列表，菜单项随 Kind 变化（实测原版 30895：ConfigMap/Secret 是
 * 「查看详情 / 编辑 YAML / 复制 YAML」，Pod 另有「查看日志 / 进入终端 /
 * Debug Container」）。
 *
 * 本组件只负责渲染与派发 key，动作由父组件按 Kind 组织并通过 items 传入 ——
 * 这样「哪些 Kind 有哪些动作」集中在一处（index.vue 的 ctxMenuItems），
 * 组件本身无需知道路由与 API。
 */
import { nextTick, ref, watch } from 'vue';

defineOptions({ name: 'ResourceMapNodeContextMenu' });

const props = defineProps<{
  /** 菜单项（key 由父组件解释；divider=true 时渲染为分隔线）。 */
  items: Array<{ divider?: boolean; key: string; label: string }>;
  /** 是否可见。 */
  visible: boolean;
  /** 视口坐标（px）。 */
  x: number;
  y: number;
}>();

const emit = defineEmits<{
  /** 点了某一项。 */
  select: [key: string];
}>();
const el = ref<HTMLElement | null>(null);
/** 收敛后的位置（默认跟手，越界时回收，对齐原版）。 */
const pos = ref({ x: 0, y: 0 });

/**
 * 越界收敛：菜单贴右边/下边右键时，原版会把它推到视口内，而不是让它被裁掉。
 * 这里同样处理（8px 边距），并在每次打开时重算。
 */
watch(
  () => [props.visible, props.x, props.y] as const,
  async ([visible, x, y]) => {
    pos.value = { x, y };
    if (!visible) return;
    await nextTick();
    const rect = el.value?.getBoundingClientRect();
    if (!rect) return;
    const maxX = window.innerWidth - rect.width - 8;
    const maxY = window.innerHeight - rect.height - 8;
    pos.value = {
      x: Math.max(8, Math.min(x, maxX)),
      y: Math.max(8, Math.min(y, maxY)),
    };
  },
  { immediate: true },
);
</script>

<template>
  <div
    v-if="visible"
    ref="el"
    class="rm-node-menu"
    :style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
    @click.stop
    @contextmenu.prevent.stop
  >
    <template v-for="item in items" :key="item.key">
      <div v-if="item.divider" class="rm-node-menu__divider"></div>
      <button
        v-else
        class="rm-node-menu__item"
        type="button"
        @click="emit('select', item.key)"
      >
        {{ item.label }}
      </button>
    </template>
  </div>
</template>

<style scoped>
.rm-node-menu {
  position: fixed;
  z-index: 30;
  min-width: 132px;
  padding: 4px 0;
  background: var(--kb-color-bg-overlay, #fff);
  border: 1px solid var(--el-border-color-light, #e4e7ed);
  border-radius: 6px;
  box-shadow: var(--kb-shadow-lg, 0 6px 20px rgb(0 0 0 / 12%));
}

.rm-node-menu__divider {
  height: 1px;
  margin: 4px 0;
  background: var(--el-border-color-lighter, #ebeef5);
}

.rm-node-menu__item {
  display: block;
  width: 100%;
  padding: 6px 14px;
  font-size: 13px;
  color: var(--el-text-color-regular, #606266);
  text-align: left;
  cursor: pointer;
  background: none;
  border: 0;
}

.rm-node-menu__item:hover {
  color: var(--el-color-primary, #409eff);
  background: var(--el-fill-color-light, #f5f7fa);
}

html.dark .rm-node-menu {
  box-shadow: var(--kb-shadow-lg);
}
</style>
