import type { MenuNode } from '#/api/core/menu';

import { computed, ref } from 'vue';

import { defineStore } from 'pinia';

/**
 * Kuboard 菜单 store。
 *
 * 持有后端下发的原始菜单树 + 全局开关（globalSettings）+ 访问规则（accessRules），
 * 供布局（面包屑/集群选择/全局开关）与页面（按 globalSettings 渲染 tab）使用。
 */
export const useMenuStore = defineStore('kuboard-menu', () => {
  const menus = ref<MenuNode[]>([]);
  const globalSettings = ref<Record<string, unknown>>({});
  const accessRules = ref<unknown[]>([]);
  const loaded = ref(false);

  function setMenuData(
    menuNodes: MenuNode[],
    settings: Record<string, unknown>,
    rules: unknown[],
  ) {
    menus.value = menuNodes;
    globalSettings.value = settings;
    accessRules.value = rules;
    loaded.value = true;
  }

  function reset() {
    menus.value = [];
    globalSettings.value = {};
    accessRules.value = [];
    loaded.value = false;
  }

  /** 递归展开所有节点。 */
  function flatten(nodes: MenuNode[] = menus.value, acc: MenuNode[] = []) {
    for (const n of nodes) {
      acc.push(n);
      if (n.children?.length) {
        flatten(n.children, acc);
      }
    }
    return acc;
  }

  /** 后端是否开启了 MFA。 */
  const enableMfa = computed(() => globalSettings.value.enableMfa === true);
  /** 后端是否强制绑定 MFA。 */
  const mfaBindRequired = computed(
    () => globalSettings.value.mfaBindRequired === true,
  );
  /** 后端是否开启 OIDC。 */
  const enableOidc = computed(() => globalSettings.value.enableOidc === true);

  return {
    accessRules,
    enableMfa,
    enableOidc,
    flatten,
    globalSettings,
    loaded,
    mfaBindRequired,
    menus,
    reset,
    setMenuData,
  };
});
