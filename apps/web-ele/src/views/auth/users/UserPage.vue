<script setup lang="ts">
/**
 * 用户详情（对应原版 auth/users/UserPage，路由 /auth/users/:uid）。
 *
 * 原版版式：页头「选择自动刷新频率 + 重置密码 + 编辑 + 重置 MFA」；
 * 用户详情（编号 / 用户名 / 姓名 / Email / 用户状态 / 账号已锁定 / 更新时间）；
 * 「关联用户组」表（新增用户用户组绑定 / 批量删除用户用户组绑定）；
 * 「拥有权限」表（作用域类型 / 关联集群 / 关联名称空间 / 来源用户组 / 来源角色）。
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import dayjs from 'dayjs';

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
/** 「拥有权限」表：绑定变更后要主动重算（见 ReviewAccessRuleTable 的 defineExpose）。 */
const accessRef = ref<any>(null);
/** 原版的两个 card 型 tab：关联用户组（默认）/ 拥有权限。 */
const activeTab = ref('userGroup');
/** 绑定表分页（原版表带分页器）。 */
const pageNum = ref(1);
const pageSize = ref(20);
const pageBindings = computed(() => {
  const start = (pageNum.value - 1) * pageSize.value;
  return bindings.value.slice(start, start + pageSize.value);
});
/** 表格勾选行（原版的「批量删除」按钮在未选中时禁用）。 */
const selectedRows = ref<any[]>([]);

function onSelectionChange(rows: any[]) {
  selectedRows.value = rows;
}

/** 自动刷新：选中的档位里解析出间隔秒数，按间隔重拉。 */
const refreshChoice = ref('');
let refreshTimer: null | ReturnType<typeof setInterval> = null;

function applyRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer);
    refreshTimer = null;
  }
  const m = /每 (\d+) 秒/.exec(refreshChoice.value);
  if (!m) return;
  refreshTimer = setInterval(
    () => {
      void load();
    },
    Number(m[1]) * 1000,
  );
}

watch(refreshChoice, applyRefresh);
watch(bindings, () => {
  pageNum.value = 1;
});
onUnmounted(() => {
  if (refreshTimer) clearInterval(refreshTimer);
});

function reloadAccessRules() {
  accessRef.value?.reload?.();
}

function dash(v: any): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

/** 时间：原版格式 `YYYY-MM-DD HH:mm:ss+08:00`。 */
function fmtTime(v?: string): string {
  return v ? dayjs(v).format('YYYY-MM-DD HH:mm:ssZ') : '--';
}

/** 日期：原版只到天（失效日期 / 密码失效日期）。 */
function fmtDate(v?: string): string {
  return v ? dayjs(v).format('YYYY-MM-DD') : '--';
}

const STATUS_TEXT: Record<string, string> = {
  disabled: '已停用',
  enabled: '已启用',
};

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

/**
 * 重置密码（后端固定重置为 Kuboard123；文案照上游带出该口令）。
 *
 * 对齐原版 30895：详情页的「Reset Password」同样先弹确认框
 * （`Do you confirm to reset user [admin] passwrod to [Kuboard123]?`），确定后才发请求。
 */
async function onResetPassword() {
  try {
    await ElMessageBox.confirm(
      `确认将用户「${user.value?.metadata?.name ?? uid.value}」的密码重置为「Kuboard123」吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await resetUserPassword(uid.value, {});
    ElMessage.success(
      `重置【${user.value?.metadata?.name ?? uid.value}】用户密码为 【Kuboard123】`,
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '重置密码失败');
  }
  load();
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
  const ids = selectedRows.value.map((b) => b.id);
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
        v-model="refreshChoice"
        class="refresh-select"
        clearable
        placeholder="自动刷新"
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
        <el-descriptions-item label="用户状态">
          {{
            STATUS_TEXT[String(user?.status?.status ?? '')] ??
            dash(user?.status?.status)
          }}
        </el-descriptions-item>
        <el-descriptions-item label="失效日期">
          {{ fmtDate(user?.spec?.userExpiryDate) }}
        </el-descriptions-item>
        <el-descriptions-item label="最近登录时间">
          {{ fmtTime(user?.status?.lastLoginTime) }}
        </el-descriptions-item>
        <el-descriptions-item label="密码失效日期">
          {{ fmtDate(user?.status?.passwordExpiryDate) }}
        </el-descriptions-item>
        <el-descriptions-item label="密码尝试时间">
          {{ fmtTime(user?.status?.passwordTryTime) }}
        </el-descriptions-item>
        <el-descriptions-item label="尝试次数">
          {{ user?.status?.passwordTryCount ?? 0 }}
        </el-descriptions-item>
        <el-descriptions-item label="访问状态">
          {{ user?.status?.accountLocked ? '锁定' : '正常' }}
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">
          {{ fmtTime(user?.metadata?.createTime) }}
        </el-descriptions-item>
        <el-descriptions-item label="更新时间">
          {{ fmtTime(user?.metadata?.updateTime) }}
        </el-descriptions-item>
      </el-descriptions>
    </el-card>

    <!-- 原版是两个 card 型 tab：关联用户组 / 拥有权限（默认只展开第一个） -->
    <el-tabs v-model="activeTab" class="block" type="card">
      <el-tab-pane label="关联用户组" name="userGroup">
        <div class="table-head">
          <el-button type="primary" @click="openBind">
            新增用户用户组绑定
          </el-button>
          <el-button
            type="danger"
            :disabled="selectedRows.length === 0"
            @click="onBatchUnbind"
          >
            批量删除用户用户组绑定
          </el-button>
          <span class="table-head-hint">已有用户用户组绑定如下表所示：</span>
        </div>
        <el-table
          :data="pageBindings"
          border
          size="small"
          @selection-change="onSelectionChange"
        >
          <el-table-column type="selection" width="46" />
          <el-table-column label="用户组" prop="groupName" min-width="160" />
          <el-table-column label="用户组状态" width="120">
            <template #default="{ row }">
              {{ STATUS_TEXT[row.groupStatus] ?? dash(row.groupStatus) }}
            </template>
          </el-table-column>
          <el-table-column label="用户用户组绑定状态" width="160">
            <template #default="{ row }">
              {{ STATUS_TEXT[row.status] ?? dash(row.status) }}
            </template>
          </el-table-column>
          <el-table-column label="失效日期" width="130">
            <template #default="{ row }">
              {{ fmtDate(row.expiryDate) }}
            </template>
          </el-table-column>
          <el-table-column label="创建时间" width="200">
            <template #default="{ row }">
              {{ fmtTime(row.createTime) }}
            </template>
          </el-table-column>
          <el-table-column label="操作" width="120">
            <template #default="{ row }">
              <span class="link danger" @click="onUnbind(row)">删除</span>
            </template>
          </el-table-column>
        </el-table>
        <el-pagination
          v-model:current-page="pageNum"
          v-model:page-size="pageSize"
          class="table-pager"
          :page-sizes="[20, 50, 100]"
          :total="bindings.length"
          layout="total, sizes, prev, pager, next, jumper"
          small
        />
      </el-tab-pane>

      <el-tab-pane label="拥有权限" name="accessReview" lazy>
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
      </el-tab-pane>
    </el-tabs>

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
