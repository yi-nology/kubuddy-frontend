<script lang="ts" setup>
import type { MenuItemProps } from '../types';

import { computed, defineComponent, h } from 'vue';

import { useNamespace } from '@kubuddy-core/composables';
import { VbenIcon } from '@kubuddy-core/shadcn-ui';

import { useMenuContext } from '../hooks';

interface Props extends MenuItemProps {
  isMenuMore?: boolean;
  isTopLevelMenuSubmenu: boolean;
  level?: number;
}

defineOptions({ name: 'SubMenuContent' });

const props = withDefaults(defineProps<Props>(), {
  isMenuMore: false,
  level: 0,
});

const rootMenu = useMenuContext();
const { b, e, is } = useNamespace('sub-menu-content');
const nsMenu = useNamespace('menu');

const opened = computed(() => {
  return rootMenu?.openedMenus.includes(props.path);
});

const collapse = computed(() => {
  return rootMenu.props.collapse;
});

const isFirstLevel = computed(() => {
  return props.level === 1;
});

const getCollapseShowTitle = computed(() => {
  return (
    rootMenu.props.collapseShowTitle && isFirstLevel.value && collapse.value
  );
});

const mode = computed(() => {
  return rootMenu?.props.mode;
});

const showArrowIcon = computed(() => {
  return mode.value === 'horizontal' || !(isFirstLevel.value && collapse.value);
});

const hiddenTitle = computed(() => {
  return (
    mode.value === 'vertical' &&
    isFirstLevel.value &&
    collapse.value &&
    !getCollapseShowTitle.value
  );
});

/**
 * 原版侧栏展开箭头字形：Element Plus ArrowDown（1024 viewBox 实心 path，
 * 逐字取自 30895 DOM）。vben 原先用 lucide ChevronDown（24 viewBox 描边），
 * 字形与尺寸（16px vs 原版 12px）都不同。
 */
const MenuArrowDown = defineComponent({
  name: 'KbMenuArrowDown',
  setup() {
    return () =>
      h(
        'svg',
        {
          xmlns: 'http://www.w3.org/2000/svg',
          viewBox: '0 0 1024 1024',
        },
        [
          h('path', {
            d: 'M831.872 340.864 512 652.672 192.128 340.864a30.59 30.59 0 0 0-42.752 0 29.12 29.12 0 0 0 0 41.6L489.664 714.24a32 32 0 0 0 44.672 0l340.288-331.712a29.12 29.12 0 0 0 0-41.728 30.59 30.59 0 0 0-42.752 0z',
            fill: 'currentColor',
          }),
        ],
      );
  },
});

const iconArrowStyle = computed(() => {
  return opened.value
    ? { transform: 'rotateZ(180deg)' }
    : { transform: 'none' };
});
</script>
<template>
  <div
    :class="[
      b(),
      is('collapse-show-title', getCollapseShowTitle),
      is('more', isMenuMore),
    ]"
  >
    <slot />

    <VbenIcon
      v-if="!isMenuMore && icon"
      :class="nsMenu.e('icon')"
      :icon="icon"
    />

    <div v-if="!hiddenTitle" :class="[e('title')]">
      <slot name="title" />
    </div>

    <MenuArrowDown
      v-if="!isMenuMore"
      v-show="showArrowIcon"
      :class="[e('icon-arrow')]"
      :style="iconArrowStyle"
    />
  </div>
</template>
