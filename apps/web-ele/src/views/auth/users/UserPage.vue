<script setup lang="ts">
/**
 * 用户详情（对应原版 auth/users/UserPage，路由 /auth/users/:uid）。
 *
 * 原版版式：页头「选择自动刷新频率 + 重置密码 + 编辑 + 重置 MFA」；
 * 用户详情（编号 / 用户名 / 姓名 / Email / 用户状态 / 账号已锁定 / 更新时间）；
 * 「关联用户组」表（新增用户用户组绑定 / 批量删除用户用户组绑定）；
 * 「拥有权限」表（作用域类型 / 关联集群 / 关联名称空间 / 来源用户组 / 来源角色）。
 */
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  bindUserGroup,
  getUser,
  listUserGroupBindings,
  listUserGroups,
  resetUserPassword,
  unbindUserGroup,
  unlockUser,
} from '#/api/core/auth';
import { formatJacksonDate } from '#/utils/date-format';
import ReviewAccessRuleTable from '#/views/auth/components/ReviewAccessRuleTable.vue';
import UserGroupBindingDialog from '#/views/auth/components/UserGroupBindingDialog.vue';

import UserFormDrawer from './components/UserFormDrawer.vue';
import UserMfaActions from './components/UserMfaActions.vue';

defineOptions({ name: 'AuthUserPage' });

const route = useRoute();

/** 自动刷新频率选项（原版 KbPage 头部下拉的候选项）。 */
const REFRESH_OPTIONS = [
  '1 分钟内，每 2 秒刷新',
  '3 分钟内，每 2 秒刷新',
  '5 分钟内，每 3 秒刷新',
  '10 分钟内，每 5 秒刷新',
  '10 分钟内，每 10 秒刷新',
];

const uid = computed(() => String(route.params.uid ?? ''));
const loading = ref(false);
const user = ref<any>(null);
const bindings = ref<any[]>([]);
const groupOptions = ref<any[]>([]);
const bindOpen = ref(false);
const bindGroupId = ref('');
/** 新增绑定的有效期（后端 KubuddyUserGroupCreate.expiryDate 是 @NotNull）。 */
const bindExpiryDate = ref<Date | null>(null);
/** 编辑用户抽屉。 */
const drawerVisible = ref(false);
/** 编辑用户-用户组绑定（PUT /user-group/{id}）。 */
const bindingVisible = ref(false);
const bindingRow = ref<any>(null);
/** 「拥有权限」表：绑定变更后要主动重算（见 ReviewAccessRuleTable 的 defineExpose）。 */
const accessRef = ref<any>(null);

function reloadAccessRules() {
  accessRef.value?.reload?.();
}

/** 绑定行保存后：刷新绑定表 + 重算「拥有权限」（绑定状态/有效期都会改变派生权限）。 */
function onBindingSaved() {
  load();
  reloadAccessRules();
}

function dash(v: any): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function openBindingEdit(row: any) {
  bindingRow.value = row;
  bindingVisible.value = true;
}

async function load() {
  loading.value = true;
  try {
    // 用户来源要先从详情里读出来（review-access-rule 的 userSource 用它）
    const detail: any = await getUser(uid.value, source.value);
    const [binds, groups]: any[] = await Promise.all([
      listUserGroupBindings({ pageNum: 1, pageSize: 100, userUid: uid.value }),
      listUserGroups({ pageNum: 1, pageSize: 100 }),
    ]);
    user.value = detail ?? null;
    bindings.value = binds?.list ?? [];
    groupOptions.value = groups?.list ?? [];
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
}

/** 用户来源（对齐上游：详情页会读 `?source=`，缺省 dao）。 */
const source = computed(() => {
  const s = String(route.query.source ?? 'dao');
  return s === 'oidc' || s === 'webhook' ? s : 'dao';
});

/** 重置密码（后端固定重置为 Kuboard123；文案照上游带出该口令）。 */
async function onResetPassword() {
  try {
    await resetUserPassword(uid.value, {});
    ElMessage.success(
      `重置【${user.value?.metadata?.name ?? uid.value}】用户密码为 【Kuboard123】`,
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '重置密码失败');
  }
}

/** 解锁账号（与列表页同一个端点，仅账号已锁定时才有意义）。 */
async function onUnlock() {
  try {
    await unlockUser(uid.value);
    ElMessage.success('解锁用户成功');
    load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '解锁失败');
  }
}

function openEdit() {
  drawerVisible.value = true;
}

function openBind() {
  bindGroupId.value = '';
  bindExpiryDate.value = null;
  bindOpen.value = true;
}

/**
 * 新增绑定。
 *
 * body 是一层数组、键是 `userId`/`groupId`（不是 `userUid`/`userGroupUid`），
 * 见 api/core/auth.ts 的 bindUserGroup 注记与 `biz/service/auth.go:3029`。
 * 成功文案对齐上游 zh 表：`bindGroupToUserSuccess` = 「绑定用户组到用户」+ 用户名。
 */
async function onBind() {
  if (!bindGroupId.value) {
    ElMessage.warning('请选择用户组');
    return;
  }
  if (!bindExpiryDate.value) {
    ElMessage.warning('请指定有效期');
    return;
  }
  await bindUserGroup([
    {
      expiryDate: formatJacksonDate(bindExpiryDate.value),
      groupId: bindGroupId.value,
      userId: uid.value,
      userSource: user.value?.spec?.source ?? 'dao',
    },
  ]);
  ElMessage.success(
    `绑定用户组到用户 ${user.value?.metadata?.name ?? uid.value}`,
  );
  bindOpen.value = false;
  load();
  reloadAccessRules();
}

async function onUnbind(row: any) {
  try {
    await ElMessageBox.confirm(
      `确认删除用户组绑定「${row.groupName ?? row.kbGroupId}」吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await unbindUserGroup([row.id]);
  ElMessage.success('删除成功');
  load();
  reloadAccessRules();
}

async function onBatchUnbind() {
  const ids = bindings.value.map((b) => b.id);
  if (ids.length === 0) {
    ElMessage.warning('请先选择要删除的绑定');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认删除选中的 ${ids.length} 条用户用户组绑定吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await unbindUserGroup(ids);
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
      <el-button @click="onResetPassword">重置密码</el-button>
      <el-button @click="openEdit">编辑</el-button>
      <!-- 解锁：仅账号已锁定时出现（对齐上游 UserPage 的 accountLocked 条件渲染） -->
      <el-popover
        v-if="user?.status?.accountLocked"
        placement="bottom-end"
        title="您是否确认解锁此用户？"
        trigger="click"
        width="240"
      >
        <template #reference>
          <el-button>解锁</el-button>
        </template>
        <el-button size="small" type="primary" @click="onUnlock">
          解锁
        </el-button>
      </el-popover>
      <UserMfaActions :user="user" @refresh="load" />
    </div>

    <el-card class="block">
      <template #header>用户详情</template>
      <el-descriptions :column="2" border size="small">
        <el-descriptions-item label="编号">
          {{ dash(user?.metadata?.uid) }}
        </el-descriptions-item>
        <el-descriptions-item label="用户名">
          {{ dash(user?.metadata?.name) }}
        </el-descriptions-item>
        <el-descriptions-item label="姓名">
          {{ dash(user?.spec?.fullName) }}
        </el-descriptions-item>
        <el-descriptions-item label="Email">
          {{ dash(user?.spec?.email) }}
        </el-descriptions-item>
        <el-descriptions-item label="用户状态">
          {{ dash(user?.status?.status) }}
        </el-descriptions-item>
        <el-descriptions-item label="账号已锁定">
          {{ user?.status?.accountLocked ? '是' : '否' }}
        </el-descriptions-item>
        <el-descriptions-item label="最近登录时间">
          {{ dash(user?.status?.lastLoginTime) }}
        </el-descriptions-item>
        <el-descriptions-item label="更新时间">
          {{ dash(user?.metadata?.updateTime) }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <el-card class="block">
      <template #header>
        <div class="block-head">
          <span>关联用户组</span>
          <span>
            <el-button size="small" type="primary" @click="openBind">
              新增用户用户组绑定
            </el-button>
            <el-button size="small" type="danger" @click="onBatchUnbind">
              批量删除用户用户组绑定
            </el-button>
          </span>
        </div>
      </template>
      <el-table :data="bindings" size="small">
        <el-table-column label="编号" prop="id" width="140" />
        <el-table-column label="用户组名称" prop="groupName" width="200" />
        <el-table-column label="状态" prop="groupStatus" width="110" />
        <el-table-column label="更新时间" prop="updateTime" width="200" />
        <el-table-column label="操作" width="140">
          <template #default="{ row }">
            <span class="link" @click="openBindingEdit(row)">编辑</span>
            <span class="link danger" @click="onUnbind(row)">删除</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card class="block">
      <template #header>拥有权限</template>
      <!--
        树表口径对齐上游 ReviewAccessRule：父行=作用域，子行=该作用域下的规则；
        userSource 取该用户自己的 spec.source（webhook/oidc 用户要解析外部分组）。
      -->
      <ReviewAccessRuleTable
        ref="accessRef"
        mode="user"
        :uid="uid"
        :user-source="user?.spec?.source || source"
      />
    </el-card>

    <UserGroupBindingDialog
      v-model="bindingVisible"
      :row="bindingRow"
      @saved="onBindingSaved"
    />

    <UserFormDrawer
      v-model="drawerVisible"
      :is-add="false"
      :uid="uid"
      :user-source="source"
      @saved="load"
    />

    <el-dialog v-model="bindOpen" title="新增用户用户组绑定">
      <el-form label-width="90px">
        <el-form-item label="用户组">
          <el-select
            v-model="bindGroupId"
            class="w-320"
            placeholder="请选择用户组"
          >
            <el-option
              v-for="g in groupOptions"
              :key="g?.metadata?.uid"
              :label="g?.metadata?.name"
              :value="g?.metadata?.uid"
            />
          </el-select>
        </el-form-item>
        <!-- 有效期：上游 GroupUserAddGroup 的表单里 expiryDate 带 required 规则 -->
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
        <el-button @click="bindOpen = false">取消</el-button>
        <el-button type="primary" @click="onBind">确定</el-button>
      </template>
    </el-dialog>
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
