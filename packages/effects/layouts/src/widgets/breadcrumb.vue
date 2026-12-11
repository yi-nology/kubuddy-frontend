<script lang="ts" setup>
import type { BreadcrumbStyleType } from '@kubuddy/types';

import type { IBreadcrumb } from '@kubuddy-core/shadcn-ui';

import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { House } from '@kubuddy/icons';
import { $t } from '@kubuddy/locales';

import { VbenBreadcrumbView } from '@kubuddy-core/shadcn-ui';

interface Props {
  hideWhenOnlyOne?: boolean;
  /**
   * 只显示**当前页**一项（原版 Kuboard 的顶栏语义）。
   *
   * 原版顶栏左侧是「汉堡 + 当前页名」（实测 /helm/releases/list 顶栏只有
   * 「Release 列表」），不是多级路径；打开它以后面包屑与上游形态一致。
   */
  onlyCurrent?: boolean;
  showHome?: boolean;
  showIcon?: boolean;
  type?: BreadcrumbStyleType;
}

const props = withDefaults(defineProps<Props>(), {
  onlyCurrent: false,
  showHome: false,
  showIcon: false,
  type: 'normal',
});

const route = useRoute();
const router = useRouter();

const breadcrumbs = computed((): IBreadcrumb[] => {
  const matched = route.matched;

  const resultBreadcrumb: IBreadcrumb[] = [];

  for (const match of matched) {
    const { meta, path } = match;
    const { hideChildrenInMenu, hideInBreadcrumb, icon, name, title } =
      meta || {};
    if (hideInBreadcrumb || hideChildrenInMenu || !path) {
      continue;
    }

    resultBreadcrumb.push({
      icon,
      path: path || route.path,
      title: title ? $t((title || name) as string) : '',
    });
  }
  if (props.showHome) {
    resultBreadcrumb.unshift({
      // ⚠️ 原先是 'mdi:home-outline'（iconify CDN ⇒ 内网空白），改用本地 lucide 组件。
      icon: House,
      isHome: true,
      path: '/',
    });
  }
  // 只要当前页：留下最后一项（父级只是路径前缀，原版顶栏不显示）。
  if (props.onlyCurrent) {
    const current = resultBreadcrumb.at(-1);
    return current ? [current] : [];
  }
  if (props.hideWhenOnlyOne && resultBreadcrumb.length === 1) {
    return [];
  }

  return resultBreadcrumb;
});

function handleSelect(path: string) {
  router.push(path);
}
</script>
<template>
  <VbenBreadcrumbView
    :breadcrumbs="breadcrumbs"
    :show-icon="showIcon"
    :style-type="type"
    class="ml-2"
    @select="handleSelect"
  />
</template>
