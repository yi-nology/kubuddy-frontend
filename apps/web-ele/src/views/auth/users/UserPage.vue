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
  getUserAccessRules,
  listUserGroupBindings,
  listUserGroups,
  resetUserMfa,
  resetUserPassword,
  unbindUserGroup,
} from '#/api/core/auth';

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
const accessRules = ref<any[]>([]);
const groupOptions = ref<any[]>([]);
const bindOpen = ref(false);
const bindGroupId = ref('');

function dash(v: any): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function scopeText(s?: string): string {
  if (s === 'kuboard') return 'KuBuddy';
  if (s === 'cluster') return '集群';
  if (s === 'namespace') return '名称空间';
  return s ?? '--';
}

async function load() {
  loading.value = true;
  try {
    const [detail, binds, rules, groups]: any[] = await Promise.all([
      getUser(uid.value),
      listUserGroupBindings({ pageNum: 1, pageSize: 100, userId: uid.value }),
      getUserAccessRules(uid.value),
      listUserGroups({ pageNum: 1, pageSize: 100 }),
    ]);
    user.value = detail ?? null;
    bindings.value = binds?.list ?? [];
    accessRules.value = rules ?? [];
    groupOptions.value = groups?.list ?? [];
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
}

async function onResetPassword() {
  await resetUserPassword(uid.value, {});
  ElMessage.success('重置密码成功');
}

async function onResetMfa() {
  await resetUserMfa(uid.value);
  ElMessage.success('重置 MFA 成功');
}

function openBind() {
  bindGroupId.value = '';
  bindOpen.value = true;
}

async function onBind() {
  if (!bindGroupId.value) {
    ElMessage.warning('请选择用户组');
    return;
  }
  await bindUserGroup({
    kbGroupId: bindGroupId.value,
    kbUserId: uid.value,
    kbUserSource: user.value?.spec?.source ?? 'dao',
  });
  ElMessage.success('新增用户用户组绑定成功');
  bindOpen.value = false;
  load();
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
      <el-button>编辑</el-button>
      <el-button @click="onResetMfa">重置 MFA</el-button>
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
        <el-table-column label="操作" width="100">
          <template #default="{ row }">
            <span class="link danger" @click="onUnbind(row)">删除</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card class="block">
      <template #header>拥有权限</template>
      <el-table :data="accessRules" size="small">
        <el-table-column label="作用域类型" width="130">
          <template #default="{ row }">
            {{ scopeText(row?.scopeType) }}
          </template>
        </el-table-column>
        <el-table-column label="关联集群" prop="scopeClusterName" width="160" />
        <el-table-column
          label="关联名称空间"
          prop="scopeNamespace"
          width="160"
        />
        <el-table-column label="来源用户组" width="220">
          <template #default="{ row }">
            {{ (row?.derivedFromGroup ?? []).join('、') || '--' }}
          </template>
        </el-table-column>
        <el-table-column label="来源角色" width="220">
          <template #default="{ row }">
            {{ (row?.derivedFromRole ?? []).join('、') || '--' }}
          </template>
        </el-table-column>
        <el-table-column label="权限规则" min-width="260">
          <template #default="{ row }">
            {{
              (row?.rules ?? []).map((r: any) => r.resource).join('、') || '--'
            }}
          </template>
        </el-table-column>
      </el-table>
    </el-card>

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
