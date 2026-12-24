<script setup lang="ts">
/**
 * 用户组详情（对应原版 auth/groups/GroupPage，路由 /auth/groups/:uid）。
 *
 * 原版版式：页头「选择自动刷新频率」；用户组详情（编号 / 名称 / 描述 / 状态 / 更新时间）；
 * 「关联用户」表；「用户组角色绑定」表（作用域类型 / 关联集群 / 关联名称空间 / 绑定时间）
 * ＋ 新增用户组角色绑定 / 批量删除用户组角色绑定；「拥有权限」表。
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  bindUserGroup,
  getUserGroup,
  listGroupRoleBindings,
  listUserGroupBindings,
  listUsers,
  unbindGroupRole,
  unbindUserGroup,
} from '#/api/core/auth';
import { formatJacksonDate } from '#/utils/date-format';
import BindRoleToGroupDialog from '#/views/auth/components/BindRoleToGroupDialog.vue';
import ReviewAccessRuleTable from '#/views/auth/components/ReviewAccessRuleTable.vue';
import UserGroupBindingDialog from '#/views/auth/components/UserGroupBindingDialog.vue';

defineOptions({ name: 'AuthGroupPage' });

const route = useRoute();

const REFRESH_OPTIONS = [
  '1 分钟内，每 2 秒刷新',
  '3 分钟内，每 2 秒刷新',
  '5 分钟内，每 3 秒刷新',
  '10 分钟内，每 5 秒刷新',
  '10 分钟内，每 10 秒刷新',
];

const uid = computed(() => String(route.params.uid ?? ''));
const loading = ref(false);
const group = ref<any>(null);
const members = ref<any[]>([]);
const roleBindings = ref<any[]>([]);
/** 编辑用户-用户组绑定（PUT /user-group/{id}）。 */
const bindingVisible = ref(false);
const bindingRow = ref<any>(null);
const userOptions = ref<any[]>([]);
const bindUserOpen = ref(false);
const bindUserId = ref('');
/** 新增绑定的有效期（KubuddyUserGroupCreate.expiryDate 是 @NotNull）。 */
const bindExpiryDate = ref<Date | null>(null);
/** 「新增用户组角色绑定」对话框（作用域 + 角色，见 BindRoleToGroupDialog）。 */
const bindRoleOpen = ref(false);
/** 「拥有权限」表：角色绑定变更后要主动重算（见 ReviewAccessRuleTable 的 defineExpose）。 */
const accessRef = ref<any>(null);
/** 两张绑定表的勾选态（批量删除只删勾选项）。 */
const selectedMemberIds = ref<string[]>([]);
const selectedRoleBindingIds = ref<string[]>([]);

function onMemberSelection(rows: any[]) {
  selectedMemberIds.value = (rows ?? [])
    .map((r) => String(r?.id ?? ''))
    .filter(Boolean);
}

function onRoleBindingSelection(rows: any[]) {
  selectedRoleBindingIds.value = (rows ?? [])
    .map((r) => String(r?.id ?? ''))
    .filter(Boolean);
}

function reloadAccessRules() {
  accessRef.value?.reload?.();
}

/** 绑定行保存后：刷新绑定表 + 重算「拥有权限」（绑定状态/有效期都会改变派生权限）。 */
function onBindingSaved() {
  load();
  reloadAccessRules();
}

function openBindingEdit(row: any) {
  bindingRow.value = row;
  bindingVisible.value = true;
}

function dash(v: any): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function scopeText(s?: string): string {
  if (s === 'kuboard') return 'KuBuddy';
  if (s === 'cluster') return '集群';
  if (s === 'namespace') return '名称空间';
  return s ?? '--';
}

const USER_SOURCES = ['dao', 'oidc', 'webhook'] as const;

/**
 * 用户下拉数据源：`listUsers`（GET /v4/users），不是 `listUserGroups`。
 *
 * 后端 listUser 的 source 缺省按 dao 过滤（auth.go:1472）⇒ 三个来源各拉一次再按
 * metadata.uid 合并；每个来源失败时降级为空列表，不影响其余来源。
 */
async function loadUserOptions(): Promise<any[]> {
  const lists = await Promise.all(
    USER_SOURCES.map((source) =>
      listUsers({ pageNum: 1, pageSize: 1000, source })
        .then((res: any) => res?.list ?? [])
        .catch(() => []),
    ),
  );
  const seen = new Set<string>();
  const out: any[] = [];
  for (const user of lists.flat()) {
    const id = String(user?.metadata?.uid ?? '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(user);
  }
  return out;
}

async function load() {
  loading.value = true;
  try {
    const [detail, memberBinds, roleBinds, users]: any[] = await Promise.all([
      getUserGroup(uid.value),
      listUserGroupBindings({
        groupUid: uid.value,
        pageNum: 1,
        pageSize: 100,
      }),
      listGroupRoleBindings({
        groupUid: uid.value,
        pageNum: 1,
        pageSize: 100,
      }),
      loadUserOptions(),
    ]);
    group.value = detail ?? null;
    members.value = memberBinds?.list ?? [];
    roleBindings.value = roleBinds?.list ?? [];
    userOptions.value = users;
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
}

function openBindUser() {
  bindUserId.value = '';
  bindExpiryDate.value = null;
  bindUserOpen.value = true;
}

/**
 * 把用户绑定到当前用户组。
 *
 * body = 一层数组，键 `userId`/`groupId`/`userSource`/`expiryDate`
 * （`biz/service/auth.go:3029`，上游 `GroupUserAddUser-*.js` 同形）。
 * 成功文案对齐上游 zh 表：`bindUserToGroupSuccess` = 「绑定用户到用户组」+ 组名。
 */
/** 用户下拉展示名：非 dao 来源标出来源，避免同名混淆。 */
function userLabel(user: any): string {
  const name = String(user?.metadata?.name ?? '');
  const source = String(user?.spec?.source ?? 'dao');
  return source && source !== 'dao' ? `${name}（${source}）` : name;
}

/** 所选用户的来源（dao / oidc / webhook）——绑定体必须带对，否则后端按来源查不到用户。 */
function sourceOfUser(id: string): string {
  const hit = userOptions.value.find(
    (u: any) => String(u?.metadata?.uid ?? '') === id,
  );
  return String(hit?.spec?.source ?? 'dao');
}

async function onBindUser() {
  if (!bindUserId.value) {
    ElMessage.warning('请选择用户');
    return;
  }
  if (!bindExpiryDate.value) {
    ElMessage.warning('请指定有效期');
    return;
  }
  await bindUserGroup([
    {
      expiryDate: formatJacksonDate(bindExpiryDate.value),
      groupId: uid.value,
      userId: bindUserId.value,
      userSource: sourceOfUser(bindUserId.value),
    },
  ]);
  ElMessage.success(
    `绑定用户到用户组 ${group.value?.metadata?.name ?? uid.value}`,
  );
  bindUserOpen.value = false;
  load();
  reloadAccessRules();
}

function openBindRole() {
  bindRoleOpen.value = true;
}

/** 对话框自己负责提交与文案（含作用域拼数组），这里只做重载。 */
function onRoleBindingSaved() {
  bindRoleOpen.value = false;
  load();
  reloadAccessRules();
}

async function removeBinding(
  ids: string[],
  label: string,
  remove: (ids: string[]) => Promise<any>,
) {
  if (ids.length === 0) {
    ElMessage.warning(`请先选择要删除的${label}`);
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认删除选中的 ${ids.length} 条${label}吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await remove(ids);
  ElMessage.success('删除成功');
  load();
  reloadAccessRules();
}

onMounted(load);
</script>

<template>
  <div class="detail-page" v-loading="loading">
    <div class="page-actions">
      <el-select
        class="refresh-select"
        placeholder="选择自动刷新频率"
        size="small"
      >
        <el-option
          v-for="opt in REFRESH_OPTIONS"
          :key="opt"
          :label="opt"
          :value="opt"
        />
      </el-select>
    </div>

    <el-card class="block">
      <template #header>用户组详情</template>
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="编号">
          {{ dash(group?.metadata?.uid) }}
        </el-descriptions-item>
        <el-descriptions-item label="名称">
          {{ dash(group?.metadata?.name) }}
        </el-descriptions-item>
        <el-descriptions-item label="描述">
          {{ dash(group?.spec?.description) }}
        </el-descriptions-item>
        <el-descriptions-item label="状态">
          {{ dash(group?.status?.status) }}
        </el-descriptions-item>
        <el-descriptions-item label="更新时间">
          {{ dash(group?.metadata?.updateTime) }}
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">
          {{ dash(group?.metadata?.createTime) }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <el-card class="block">
      <template #header>
        <div class="block-head">
          <span>关联用户</span>
          <span>
            <el-button size="small" type="primary" @click="openBindUser">
              新增用户用户组绑定
            </el-button>
            <el-button
              size="small"
              type="danger"
              :disabled="selectedMemberIds.length === 0"
              @click="
                removeBinding(
                  selectedMemberIds,
                  '用户用户组绑定',
                  unbindUserGroup,
                )
              "
            >
              批量删除用户用户组绑定
            </el-button>
          </span>
        </div>
      </template>
      <el-table
        :data="members"
        size="small"
        @selection-change="onMemberSelection"
      >
        <el-table-column type="selection" width="48" />
        <el-table-column label="编号" prop="id" width="140" />
        <el-table-column label="用户名" prop="username" width="180" />
        <el-table-column label="姓名" prop="userFullName" width="160" />
        <el-table-column label="用户状态" prop="userStatus" width="120" />
        <el-table-column label="更新时间" prop="updateTime" width="200" />
        <el-table-column label="操作" width="140">
          <template #default="{ row }">
            <span class="link" @click="openBindingEdit(row)">编辑</span>
            <span
              class="link danger"
              @click="
                removeBinding([row.id], '用户用户组绑定', unbindUserGroup)
              "
            >
              删除
            </span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card class="block">
      <template #header>
        <div class="block-head">
          <span>用户组角色绑定</span>
          <span>
            <el-button size="small" type="primary" @click="openBindRole">
              新增用户组角色绑定
            </el-button>
            <el-button
              size="small"
              type="danger"
              :disabled="selectedRoleBindingIds.length === 0"
              @click="
                removeBinding(
                  selectedRoleBindingIds,
                  '用户组角色绑定',
                  unbindGroupRole,
                )
              "
            >
              批量删除用户组角色绑定
            </el-button>
          </span>
        </div>
      </template>
      <el-table
        :data="roleBindings"
        size="small"
        @selection-change="onRoleBindingSelection"
      >
        <el-table-column type="selection" width="48" />
        <el-table-column label="编号" prop="id" width="140" />
        <el-table-column label="作用域类型" width="130">
          <template #default="{ row }">
            {{ scopeText(row?.scopeType) }}
          </template>
        </el-table-column>
        <el-table-column label="关联集群" prop="scopeClusterName" width="170" />
        <el-table-column
          label="关联名称空间"
          prop="scopeNamespace"
          width="170"
        />
        <el-table-column label="角色名称" prop="roleName" width="200" />
        <el-table-column label="绑定时间" prop="createTime" width="200" />
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <span
              class="link danger"
              @click="
                removeBinding([row.id], '用户组角色绑定', unbindGroupRole)
              "
            >
              删除
            </span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card class="block">
      <template #header>拥有权限</template>
      <!-- 树表口径同用户详情：父行=作用域，子行=规则；group 模式的派生提示是「从以下角色中获得：」 -->
      <ReviewAccessRuleTable ref="accessRef" mode="group" :uid="uid" />
    </el-card>

    <UserGroupBindingDialog
      v-model="bindingVisible"
      :row="bindingRow"
      @saved="onBindingSaved"
    />

    <el-dialog v-model="bindUserOpen" title="新增用户用户组绑定">
      <el-form label-width="90px">
        <el-form-item label="用户">
          <el-select
            v-model="bindUserId"
            class="w-320"
            placeholder="请选择用户"
          >
            <el-option
              v-for="u in userOptions"
              :key="u?.metadata?.uid"
              :label="userLabel(u)"
              :value="u?.metadata?.uid"
            />
          </el-select>
        </el-form-item>
        <!-- 有效期：上游 GroupUserAddUser 的表单里 expiryDate 带 required 规则 -->
        <el-form-item label="有效期">
          <el-date-picker
            v-model="bindExpiryDate"
            class="w-320"
            format="YYYY-MM-DD HH:mm:ss"
            placeholder="请指定有效期"
            type="datetime"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="bindUserOpen = false">取消</el-button>
        <el-button type="primary" @click="onBindUser">确定</el-button>
      </template>
    </el-dialog>

    <BindRoleToGroupDialog
      v-model="bindRoleOpen"
      :group="group"
      @saved="onRoleBindingSaved"
    />
  </div>
</template>

<style scoped lang="scss">
.detail-page {
  padding: 12px;
}

.page-actions {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.refresh-select {
  width: 200px;
}

.block {
  margin-bottom: 12px;
}

.block-head {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}

.link {
  color: var(--el-color-primary);
  cursor: pointer;

  &.danger {
    color: var(--el-color-danger);
  }
}

.w-320 {
  width: 320px;
}
</style>
