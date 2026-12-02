<script setup lang="ts">
import type { AccessRule } from '#/api/core/auth';

/**
 * 「拥有权限」树表（移植上游 \`ReviewAccessRule-BzPsudMM.js\`）。
 *
 * 上游语义：
 *   - user 模式调 \`GET /users/{uid}/review-access-rule?userSource=<spec.source>\`；
 *     group 模式调 \`GET /group/{uid}/review-access-rule\`；
 *   - 树表 row-key = \`scopeType/scopeCluster/scopeNamespace\`：**父行是作用域**，
 *     子行是该作用域下的一条条 \`{apiGroup, resource, verbs}\`；
 *   - 列：作用域类型（标签 + 集群名 + \`->\` 名称空间 + 派生来源提示）/
 *     apiGroup / resource / verbs（**只读** checkbox 组）；
 *   - user 模式的派生提示是「从以下用户组中获得：」，group 模式是「从以下角色中获得：」；
 *   - 来源名称显示 \`/\` 之后的部分（上游 \`substring(indexOf('/')+1)\`）。
 *
 * 后端返回的是**扁平数组**（\`biz/service/auth_authority.go:98/149\`），
 * 每个元素 = 一个作用域 + 它的 rules ⇒ 分组归并放在前端做（与上游一致）。
 */
import { computed, onMounted, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { getGroupAccessRules, getUserAccessRules } from '#/api/core/auth';

defineOptions({ name: 'ReviewAccessRuleTable' });

const props = defineProps<{
  /** 'user' ⇒ 用户视角；'group' ⇒ 用户组视角。 */
  mode: 'group' | 'user';
  /** 直接传入规则（个人中心「权限」tab 用，此时不发请求）。 */
  rules?: AccessRule[] | null;
  /** 作用域对象 uid（用户 / 用户组）。 */
  uid?: string;
  /** 用户来源（dao / webhook / oidc），仅 user 模式需要。 */
  userSource?: string;
}>();

const loading = ref(false);
const rows = ref<any[]>([]);

const SCOPE_TEXT: Record<string, string> = {
  cluster: '集群',
  kuboard: 'KuBuddy',
  namespace: '名称空间',
};

const SCOPE_TAG: Record<string, 'danger' | 'success' | 'warning'> = {
  cluster: 'warning',
  kuboard: 'danger',
  namespace: 'success',
};

/** 来源名显示 \`/\` 之后的部分（上游同款）。 */
function shortName(name?: string): string {
  if (!name) {
    return '';
  }
  const i = String(name).indexOf('/');
  return i === -1 ? String(name) : String(name).slice(i + 1);
}

function joinNames(list?: string[]): string {
  return (list ?? [])
    .map((n) => shortName(n))
    .filter(Boolean)
    .join('、');
}

/**
 * 扁平规则 ⇒ 作用域树。
 *
 * 归并键 = \`scopeType/scopeCluster/scopeNamespace\`（与上游 row-key 同口径）；
 * 派生来源（用户组 / 角色）在父行上取并集。
 */
function toTree(list: AccessRule[]): any[] {
  const parents = new Map<string, any>();
  for (const item of list) {
    const scopeType = item?.scopeType ?? '';
    const scopeCluster = item?.scopeCluster ?? '';
    const scopeNamespace = item?.scopeNamespace ?? '';
    const id = `${scopeType}/${scopeCluster}/${scopeNamespace}`;
    let parent = parents.get(id);
    if (!parent) {
      parent = {
        children: [],
        derivedFromGroup: new Set<string>(),
        derivedFromRole: new Set<string>(),
        id,
        scopeCluster,
        scopeClusterName: item?.scopeClusterName ?? '',
        scopeNamespace,
        scopeType,
      };
      parents.set(id, parent);
    }
    for (const g of item?.derivedFromGroup ?? []) {
      parent.derivedFromGroup.add(g);
    }
    for (const r of item?.derivedFromRole ?? []) {
      parent.derivedFromRole.add(r);
    }
    for (const rule of item?.rules ?? []) {
      const childId = `${id}/${rule?.apiGroup ?? ''}/${rule?.resource ?? ''}`;
      if (parent.children.some((c: any) => c.id === childId)) {
        continue;
      }
      parent.children.push({
        apiGroup: rule?.apiGroup ?? '',
        id: childId,
        resource: rule?.resource ?? '',
        verbs: rule?.verbs ?? [],
      });
    }
  }
  return [...parents.values()].map((p) => ({
    ...p,
    derivedFromGroup: [...p.derivedFromGroup],
    derivedFromRole: [...p.derivedFromRole],
  }));
}

const VERB_TEXT: Record<string, string> = {
  create: '创建',
  delete: '删除',
  get: '查看',
  list: '列表',
  update: '修改',
};

const VERB_ORDER = ['get', 'list', 'create', 'update', 'delete'];

function orderedVerbs(verbs?: string[]): string[] {
  const set = new Set(verbs);
  const known = VERB_ORDER.filter((v) => set.has(v));
  const unknown = (verbs ?? []).filter((v) => !VERB_ORDER.includes(v));
  return [...known, ...unknown];
}

async function load() {
  if (props.rules) {
    rows.value = toTree(props.rules);
    return;
  }
  if (!props.uid) {
    rows.value = [];
    return;
  }
  loading.value = true;
  try {
    const list =
      props.mode === 'group'
        ? await getGroupAccessRules(props.uid)
        : await getUserAccessRules(props.uid, props.userSource || 'dao');
    rows.value = toTree(list ?? []);
  } catch (error: any) {
    rows.value = [];
    ElMessage.error(error?.message ?? '查询访问规则失败');
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch(() => [props.uid, props.mode, props.userSource, props.rules], load, {
  deep: true,
});

/**
 * 供父页面主动重算。
 *
 * 为什么要这个：绑定变更（新增/删除用户-用户组绑定、用户组-角色绑定）会改变
 * 派生出来的权限集合，但本组件的 watch 只看 uid/mode/userSource/rules ——
 * 这三者不变时不会重新请求 ⇒ 表停在旧数据上（实测：新增 administrators 绑定后
 * 「拥有权限」仍显示「暂无数据」，手动刷新才出 3 个作用域）。
 */
defineExpose({ reload: load });

const derivedLabel = computed(() =>
  props.mode === 'group' ? '从以下角色中获得：' : '从以下用户组中获得：',
);
</script>

<template>
  <el-table
    v-loading="loading"
    :data="rows"
    default-expand-all
    empty-text="暂无数据"
    row-key="id"
    size="small"
    :tree-props="{ children: 'children' }"
  >
    <el-table-column label="作用域类型" width="300">
      <template #default="{ row }">
        <el-tag
          v-if="row.scopeType"
          size="small"
          :type="SCOPE_TAG[row.scopeType] ?? 'info'"
        >
          {{ SCOPE_TEXT[row.scopeType] ?? row.scopeType }}
        </el-tag>
        <span v-if="row.scopeClusterName || row.scopeNamespace" class="scope">
          {{ row.scopeClusterName || row.scopeCluster || '--' }}
          <template v-if="row.scopeNamespace">
            -&gt; {{ row.scopeNamespace }}
          </template>
        </span>
        <div
          v-if="
            mode === 'user'
              ? row.derivedFromGroup?.length
              : row.derivedFromRole?.length
          "
          class="derived"
        >
          {{ derivedLabel }}
          {{
            (mode === 'user'
              ? joinNames(row.derivedFromGroup)
              : joinNames(row.derivedFromRole)) || '--'
          }}
        </div>
      </template>
    </el-table-column>
    <el-table-column label="API 分组" min-width="180">
      <template #default="{ row }">
        {{ row.apiGroup || '--' }}
      </template>
    </el-table-column>
    <el-table-column label="资源" min-width="180">
      <template #default="{ row }">
        {{ row.resource || '--' }}
      </template>
    </el-table-column>
    <el-table-column label="授权操作" min-width="360">
      <template #default="{ row }">
        <el-checkbox-group v-if="row.verbs?.length" disabled>
          <el-checkbox
            v-for="verb in orderedVerbs(row.verbs)"
            :key="verb"
            :model-value="true"
          >
            {{ VERB_TEXT[verb] ?? verb }}
          </el-checkbox>
        </el-checkbox-group>
        <span v-else>--</span>
      </template>
    </el-table-column>
  </el-table>
</template>

<style scoped lang="scss">
.scope {
  margin-left: 6px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.derived {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
