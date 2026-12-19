<script setup lang="ts">
import type { AccessState } from '../userAccessState';

import type { KubuddyUser } from '#/api/core/auth';
import type { AuthColumn } from '#/components/auth-column';

/**
 * 用户列表（对应原版 auth/users/index.vue）。
 *
 * 原版版式：过滤卡（来源 / 编号 / 用户名 / 用户状态 / 创建时间）+ 查询 / 重置 / 展开；
 * 工具栏：新增用户 / 批量删除用户；表格列：来源 | 编号 | 用户名 | 姓名 | 邮箱 |
 * 用户状态 | MFA | 创建时间 | 操作（编辑 / 重置密码 / 重置 MFA / 删除）；
 * 列设置里还有「账号设置 ▸ 失效日期」与「登录与安全 ▸ 最近登录时间 / 密码尝试时间 /
 * 尝试次数 / 密码失效日期」等可开关列。
 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { Plus } from '@kubuddy/icons';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  deleteUsers,
  listUsers,
  resetUserPassword,
  unlockUser,
} from '#/api/core/auth';
import { getLoginConfig } from '#/api/core/oidc';
import AuthIcon from '#/components/AuthIcon.vue';
import AuthListPage from '#/components/AuthListPage.vue';
import KbRowAction from '#/components/KbRowAction.vue';
import { OIDC_PREBIND_BUTTON } from '#/constants/oidc';

import {
  AUTH_PAGE_SIZE_DEFAULT,
  buildAuthQuery,
  buildAuthTimeRange,
  clampAuthPage,
  resolveAuthTotal,
} from '../query';
import { formatAuthDate, formatAuthTime } from '../time';
import { accessStateMeta, accessStateOf } from '../userAccessState';
import PrebindOidcUserDialog from './components/PrebindOidcUserDialog.vue';
import UserFormDrawer from './components/UserFormDrawer.vue';
import UserMfaActions from './components/UserMfaActions.vue';

defineOptions({ name: 'AuthUsers' });

const router = useRouter();

const source = ref('dao');
const uid = ref('');
const username = ref('');
const status = ref('');
const createRange = ref<any>([]);
const rows = ref<any[]>([]);
const total = ref(0);
const loading = ref(false);
/** 服务端分页：页码与每页条数由本页持有（记录数 > 100 时客户端切片会出现空页）。 */
const pageNum = ref(1);
const pageSize = ref(AUTH_PAGE_SIZE_DEFAULT);

/** 「+ 预创建 OIDC 用户」入口是否可用（OIDC 已启用才有意义）。 */
const oidcEnabled = ref(false);
/**
 * 「仅看不可用」（原版 /auth/users 表格头部左侧的开关，原版实现在服务端：
 * 请求带 `accessState=unavailable` ⇒ 只列当前**无法登录**的账号
 * —— 被禁用 / 账号已过期 / 口令已过期 / 被锁定）。
 */
const onlyUnavailable = ref(false);
/** 预创建对话框是否显示。 */
const prebindVisible = ref(false);

/** 用户新增/编辑抽屉。 */
const drawerVisible = ref(false);
const drawerIsAdd = ref(false);
const drawerUid = ref('');
const drawerSource = ref('dao');

const columns: AuthColumn[] = [
  // 列宽对齐原版 /auth/users（探测宽度：剩余 1453 = 固定 1173 + 弹性最小 120/80/80）。
  { field: 'source', title: '来源', width: 120 },
  // 编号列走 slot 渲染成 el-link（对齐原版 renderMetadataUid）。
  { field: 'uid', slot: 'uid', title: '编号', width: 140 },
  // 原版在用户名后给「从未登录」的账号加一个 warning 标签。
  { field: 'name', flexMinWidth: 120, slot: 'name', title: '用户名' },
  { field: 'fullName', flexMinWidth: 80, title: '姓名' },
  { field: 'email', flexMinWidth: 80, title: '邮箱' },
  // 原版「用户状态」= 状态标签 + UserAccessStateCell（健康时显示 `-`）；MFA = 对勾/叉图标。
  { field: 'status', slot: 'status', title: '用户状态', width: 205 },
  { field: 'mfa', slot: 'mfa', title: 'MFA', width: 80 },
  // 原版列表到 MFA 就结束（失效日期 / 最近登录 / 密码尝试等只在编辑抽屉里）
  { field: 'createdAt', title: '创建时间', width: 190 },
];

/** 空值占位（对齐原版「--」）。 */
function dash(v: any): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function sourceText(s?: string): string {
  if (s === 'dao') return '内建用户库';
  if (s === 'oidc') return 'OIDC';
  return s ?? '--';
}

function statusText(s?: string): string {
  if (s === 'enabled') return '已启用';
  if (s === 'disabled') return '已禁用';
  if (s === 'not_login') return '未登录';
  return s ?? '--';
}

function statusTagType(s: string): 'danger' | 'info' | 'success' | 'warning' {
  if (s === '已启用') return 'success';
  if (s === '已禁用') return 'info';
  return 'warning';
}

function toRow(u: KubuddyUser) {
  const meta = u?.metadata ?? {};
  const spec = u?.spec ?? {};
  const st = u?.status ?? {};
  const accessInput = {
    accountLocked: st.accountLocked === true,
    passwordExpiryDate: st.passwordExpiryDate,
    userExpiryDate: spec.userExpiryDate,
  };
  // 原版这一格直接吃接口的 status.accessState / accessStateDetail；
  // 只有接口没给（老后端 / 其它来源）时才回落到本地推导。
  const accessState =
    (st.accessState as AccessState | undefined) ?? accessStateOf(accessInput);
  const access = accessStateMeta(
    accessState,
    st.accessStateDetail,
    formatAuthTime,
    // 到期类原因原版只显示到天 ⇒ 复用同一个格式化后截断。
    (v: unknown) => formatAuthTime(v).slice(0, 10),
  );
  return {
    __raw: u,
    accessLabel: access.label,
    accessReason: access.reason,
    accessState,
    accessTag: access.tag,
    accountLocked: st.accountLocked === true,
    createdAt: formatAuthTime(meta.createTime),
    // 原版邮箱列没有空值占位（直接渲染空串），这里不再补 "--"。
    email: spec.email ?? '',
    // 展开块里原版只显示到天（表格/面板仍用表格口径）：
    //   失效日期 2099-12-31、密码失效日期 2027-03-08
    expiryDate: dash(spec.userExpiryDate),
    expiryDateText: formatAuthDate(spec.userExpiryDate),
    fullName: dash(spec.fullName),
    lastLoginTime: formatAuthTime(st.lastLoginTime),
    mfa: st.mfaEnabled ? '已绑定' : '未绑定',
    mfaBound: st.mfaEnabled === true,
    name: dash(meta.name),
    /** 原版判定：没有 lastLoginTime ⇒ 从未登录，用户名后挂「未登录」标签。 */
    neverLoggedIn: !st.lastLoginTime,
    passwordExpiryDate: formatAuthTime(st.passwordExpiryDate),
    passwordExpiryDateText: formatAuthDate(st.passwordExpiryDate),
    passwordTryCount: dash(st.passwordTryCount),
    passwordTryTime: formatAuthTime(st.passwordTryTime),
    source: sourceText(spec.source),
    status: statusText(st.status),
    statusTag: statusTagType(statusText(st.status)),
    uid: dash(meta.uid),
  };
}

/**
 * 服务端排序（ISSUE-138）。字段名 → 原版 sortBy 参数（43 抓包）：
 * username / fullName / email / status / createTime。
 */
const sortBy = ref('');
const sortDir = ref<'' | 'asc' | 'desc'>('');
const SORT_KEYS: Record<string, string> = {
  createdAt: 'createTime',
  email: 'email',
  fullName: 'fullName',
  // 列 field 是 name（表头「用户名」），后端参数名是 username
  name: 'username',
  status: 'status',
};

function onSort({ field, dir }: { dir: '' | 'asc' | 'desc'; field: string }) {
  sortBy.value = dir ? (SORT_KEYS[field] ?? '') : '';
  sortDir.value = sortBy.value ? dir : '';
  pageNum.value = 1;
  void load();
}

async function load() {
  loading.value = true;
  try {
    const res: any = await listUsers(
      buildAuthQuery(
        {
          name: username.value,
          source: source.value,
          status: status.value,
          uid: uid.value,
          sortBy: sortBy.value || undefined,
          sortOrder: sortDir.value || undefined,
          accessState: onlyUnavailable.value ? 'unavailable' : undefined,
          ...buildAuthTimeRange(createRange.value),
        },
        { pageNum: pageNum.value, pageSize: pageSize.value },
      ),
    );
    const list = (res?.list ?? []) as KubuddyUser[];
    rows.value = list.map((u) => toRow(u));
    total.value = resolveAuthTotal(
      res?.total,
      pageNum.value,
      pageSize.value,
      list.length,
    );
    // 删掉最后一页的最后一行后当前页会越界 ⇒ 回到最后一页重取。
    const fixed = clampAuthPage(pageNum.value, pageSize.value, total.value);
    if (fixed !== pageNum.value) {
      pageNum.value = fixed;
      await load();
    }
  } catch {
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

/** 「查询」：筛选条件变了 ⇒ 回第 1 页。 */
function onQuery() {
  pageNum.value = 1;
  load();
}

function onPageChange(next: number) {
  pageNum.value = Number(next) || 1;
  load();
}

function onPageSizeChange(size: number) {
  pageSize.value = Number(size) || AUTH_PAGE_SIZE_DEFAULT;
  pageNum.value = 1;
  load();
}

function onReset() {
  source.value = 'dao';
  uid.value = '';
  username.value = '';
  status.value = '';
  createRange.value = [];
  pageNum.value = 1;
  load();
}

async function onBatchDelete(records: any[]) {
  if (!records?.length) {
    ElMessage.warning('请先选择要删除的用户');
    return;
  }
  try {
    await ElMessageBox.confirm(
      `确认删除选中的 ${records.length} 个用户吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  await deleteUsers(records.map((r) => r.uid));
  ElMessage.success('删除成功');
  load();
}

async function onDelete(row: any) {
  try {
    await ElMessageBox.confirm(`确认删除用户「${row.name}」吗？`, '确认', {
      type: 'warning',
    });
  } catch {
    return;
  }
  await deleteUsers([row.uid]);
  ElMessage.success('删除成功');
  load();
}

/**
 * 重置密码（后端固定重置为 Kuboard123，文案照上游带出这个口令）。
 *
 * 对齐原版 30895：点「重置密码」先在确认框里二次确认
 * （原版标题 `Please confirm`，正文 `Do you confirm to reset user [admin] passwrod to [Kuboard123]?`），
 * 点确定后才发 POST .../reset-password。复刻此前缺这一步 ⇒ 一点就重置，属真实差异。
 */
async function onResetPassword(row: any) {
  try {
    await ElMessageBox.confirm(
      `确认将用户「${row.name}」的密码重置为「Kuboard123」吗？`,
      '确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await resetUserPassword(row.uid, {});
    ElMessage.success(`重置【${row.name}】用户密码为 【Kuboard123】`);
  } catch (error: any) {
    ElMessage.error(error?.message ?? '重置密码失败');
  }
  load();
}

/** 解锁账号（后端清 password_try_count / password_lock_count）。 */
async function onUnlock(row: any) {
  try {
    await unlockUser(row.uid);
    ElMessage.success('解锁用户成功');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '解锁失败');
  }
  load();
}

function openCreate() {
  drawerIsAdd.value = true;
  drawerUid.value = '';
  drawerSource.value = source.value || 'dao';
  drawerVisible.value = true;
}

function openEdit(row: any) {
  drawerIsAdd.value = false;
  drawerUid.value = row.uid;
  drawerSource.value = source.value || 'dao';
  drawerVisible.value = true;
}

/**
 * 编号列跳详情页（对齐原版 renderMetadataUid：点编号 → /auth/users/:uid）。
 *
 * 原版是 el-link（primary + text-mono），点击 push(location.pathname + '/' + uid)。
 */
function goUserDetail(row: any) {
  router.push(`/auth/users/${row.uid}`);
}

function onDrawerSaved(uid: string, isAdd: boolean) {
  if (isAdd && uid) {
    // 上游新增成功后直接跳到新用户详情页
    router.push(`/auth/users/${uid}`);
    return;
  }
  load();
}

/**
 * 预创建成功 ⇒ 切到 OIDC 来源并刷新（新建的是 oidc 用户；停在 dao 列表里看不到）。
 */
function onPrebindCreated(uid: string, email: string) {
  source.value = 'oidc';
  load();
  ElMessage.success(`已预创建 OIDC 占位用户【${email}】（uid=${uid}）`);
}

onMounted(async () => {
  await load();
  try {
    const cfg = await getLoginConfig();
    oidcEnabled.value = Boolean(cfg?.enableOidc);
  } catch {
    oidcEnabled.value = false;
  }
});
</script>

<template>
  <AuthListPage
    :action-width="320"
    add-text="新增用户"
    :sortable-fields="['name', 'fullName', 'email', 'status', 'createdAt']"
    @sort-change="onSort"
    batch-delete-text="批量删除用户"
    :columns="columns"
    :data="rows"
    :loading="loading"
    :page-num="pageNum"
    :page-size="pageSize"
    :total="total"
    @add="openCreate"
    @batch-delete="onBatchDelete"
    @delete="onDelete"
    @edit="openEdit"
    @page-change="onPageChange"
    @page-size-change="onPageSizeChange"
    @refresh="onQuery"
    @reset="onReset"
  >
    <template #toolbar-extra>
      <!--
        「仅看不可用」开关（原版 /auth/users 表格头部左侧，排在「批量删除用户」之后）：
        打开后只列当前无法登录的账号（禁用 / 过期 / 口令过期 / 锁定），服务端过滤。
      -->
      <el-tooltip
        content="Show only accounts that cannot sign in now (disabled / expired / password expired / locked)"
        placement="top"
      >
        <label class="only-unavailable">
          <el-switch
            v-model="onlyUnavailable"
            data-testid="kb-users-only-unavailable"
            size="small"
            @change="onQuery"
          />
          <span>仅看不可用</span>
        </label>
      </el-tooltip>
      <el-button
        v-if="oidcEnabled"
        :icon="Plus"
        data-testid="btn-prebind-oidc-user"
        size="small"
        type="primary"
        @click="prebindVisible = true"
      >
        {{ OIDC_PREBIND_BUTTON }}
      </el-button>
    </template>

    <template #filters>
      <el-form-item label="编号">
        <el-input
          v-model="uid"
          class="w-220"
          placeholder="请输入编号"
          size="small"
        />
      </el-form-item>
      <el-form-item label="用户名">
        <el-input
          v-model="username"
          class="w-220"
          placeholder="请输入用户名"
          size="small"
        />
      </el-form-item>
    </template>

    <!--
      原版默认只露「编号 / 用户名」，其余筛选在「展开」里（实测 .el-form-item__label 可见集）：
      所以来源、用户状态、创建时间都放折叠区，别再摆回首行。
    -->
    <template #filters-extra>
      <!-- 来源筛选只在启用 OIDC 时出现（43 原版实测：enableOidc=false 的首屏没有该筛选项）。 -->
      <el-form-item v-if="oidcEnabled" label="来源">
        <el-select v-model="source" class="w-200" size="small">
          <el-option label="内建用户库" value="dao" />
          <el-option label="OIDC" value="oidc" />
        </el-select>
      </el-form-item>
      <el-form-item label="用户状态">
        <!--
          只保留后端认的枚举（authParseEnumParam 允许 enabled / disabled）。
          「未登录」（userNeverLoggedInLabel）在原版是**渲染标签**（OIDC 占位行），
          拿它当筛选值会被后端按非法枚举拒成 400 —— 之前的 not_login 选项就是这样。
        -->
        <el-select
          v-model="status"
          class="w-180"
          placeholder="请选择用户状态"
          size="small"
        >
          <el-option label="已启用" value="enabled" />
          <el-option label="已禁用" value="disabled" />
        </el-select>
      </el-form-item>
      <el-form-item data-kb-span="2" label="创建时间">
        <el-date-picker
          v-model="createRange"
          class="w-300"
          end-placeholder="结束日期"
          range-separator="至"
          start-placeholder="开始日期"
          size="small"
          type="datetimerange"
        />
      </el-form-item>
    </template>

    <!--
      行操作对齐上游 ListDao-CWbq8DTc.js 的 operation 列：
        编辑（开抽屉）/ 重置密码 / **解锁（仅 status.accountLocked 为真时出现）** /
        重置 MFA（子组件，未绑定 MFA 时置灰）/ 删除
      上游的「解锁」是 KbPopconfirm（底层 el-popover，title=unLockTip
      「您是否确认解锁此用户？」）⇒ 这里用同样形态的 el-popover。
    -->
    <template #action="{ row }">
      <!--
        差异 C6：原版行内动作是 button.el-button.is-link，容器 div.kb-op-actions，
        间距来自 EP 的 .el-button + .el-button{margin-left:12px}（容器上没有 gap）。
        这里改用 KbRowAction（el-button link + 内联 svg）⇒ 元素类型、间距来源
        与原版同构（原版「重置密码」是 el-button--warning）。
      -->
      <div class="kb-op-actions">
        <KbRowAction icon="edit" label="编辑" @click.stop="openEdit(row)" />
        <KbRowAction
          icon="key"
          label="重置密码"
          type="warning"
          @click.stop="onResetPassword(row)"
        />
        <el-popover
          v-if="row.accountLocked"
          placement="bottom-end"
          trigger="click"
          title="您是否确认解锁此用户？"
          width="240"
        >
          <template #reference>
            <KbRowAction icon="key" label="解锁" @click.stop />
          </template>
          <el-button size="small" type="primary" @click="onUnlock(row)">
            解锁
          </el-button>
        </el-popover>
        <UserMfaActions :user="row.__raw" @refresh="load" />
        <!--
          原版「删除」被包在别的元素里（编辑 / 重置密码 是相邻的裸 .el-button）
          ⇒ EP 的 `.el-button + .el-button{margin-left:12px}` 匹配不到它
          ⇒ 原版实测「重置密码 → 删除」间距为 **0**、「编辑 → 重置密码」为 12px。
          这里用 wrapper 复现同一结构。
        -->
        <KbRowAction
          icon="delete"
          label="删除"
          type="danger"
          wrapper
          @click.stop="onDelete(row)"
        />
      </div>
    </template>

    <!-- 展开行：对齐原版 el-table type=expand 的三块（账号设置 / 登录与安全 / 访问状态）。 -->
    <template #expand="{ row }">
      <div class="expand-detail">
        <el-descriptions :column="1" border size="small" title="账号设置">
          <el-descriptions-item label="失效日期">
            {{ row.expiryDateText }}
          </el-descriptions-item>
        </el-descriptions>
        <el-descriptions :column="1" border size="small" title="登录与安全">
          <el-descriptions-item label="最近登录时间">
            {{ row.lastLoginTime }}
          </el-descriptions-item>
          <el-descriptions-item label="密码尝试时间">
            {{ row.passwordTryTime }}
          </el-descriptions-item>
          <el-descriptions-item label="尝试次数">
            {{ row.passwordTryCount }}
          </el-descriptions-item>
          <el-descriptions-item label="密码失效日期">
            {{ row.passwordExpiryDateText }}
          </el-descriptions-item>
        </el-descriptions>
        <div class="expand-access-state">
          <span class="expand-access-state__label">访问状态</span>
          <span class="expand-access-state__value">
            {{ row.accessState === 'enabled' ? '-' : row.accessLabel }}
          </span>
        </div>
      </div>
    </template>

    <!--
      编号列：对齐原版 renderMetadataUid —— el-link（primary + text-mono），
      点编号跳详情页 /auth/users/:uid（原版是 push(location.pathname + '/' + uid)）。
    -->
    <template #uid="{ row }">
      <el-link class="text-mono" type="primary" @click.stop="goUserDetail(row)">
        {{ row.uid }}
      </el-link>
    </template>

    <!-- 用户名：原版在名字后给「从未登录」的账号加 warning 标签。 -->
    <template #name="{ row }">
      <span class="user-name-cell">
        <span class="text-mono">{{ row.name }}</span>
        <el-tag v-if="row.neverLoggedIn" size="small" type="warning">
          未登录
        </el-tag>
      </span>
    </template>

    <!-- MFA：原版是 check（绿）/ close（红）图标，无文案。 -->
    <template #mfa="{ row }">
      <span class="mfa-cell">
        <AuthIcon
          v-if="row.mfaBound"
          color="var(--el-color-success)"
          name="check"
        />
        <AuthIcon v-else color="var(--el-color-danger)" name="close" />
      </span>
    </template>

    <!-- 用户状态：状态标签 + 账号可用性（健康时原版显示 `-`）。 -->
    <template #status="{ row }">
      <span class="user-status-cell">
        <el-tag :type="row.statusTag" size="small">{{ row.status }}</el-tag>
        <span class="user-access-state">
          <span
            v-if="row.accessState === 'enabled'"
            class="text-color-secondary"
          >
            -
          </span>
          <template v-else>
            <el-tag :type="row.accessTag" effect="plain" size="small">
              {{ row.accessLabel }}
            </el-tag>
            <span class="user-access-state__reason-text">
              {{ row.accessReason }}
            </span>
          </template>
        </span>
      </span>
    </template>

    <template #detail="{ row }">
      <el-descriptions :column="1" border size="small">
        <el-descriptions-item label="用户名">
          {{ row?.name ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="姓名">
          {{ row?.fullName ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="邮箱">
          {{ row?.email ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="用户状态">
          {{ row?.status ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="MFA">
          {{ row?.mfa ?? '--' }}
        </el-descriptions-item>
        <el-descriptions-item label="创建时间">
          {{ row?.createdAt ?? '--' }}
        </el-descriptions-item>
      </el-descriptions>
    </template>
  </AuthListPage>

  <PrebindOidcUserDialog v-model="prebindVisible" @created="onPrebindCreated" />

  <UserFormDrawer
    v-model="drawerVisible"
    :is-add="drawerIsAdd"
    :uid="drawerUid"
    :user-source="drawerSource"
    @saved="onDrawerSaved"
  />
</template>

<style scoped lang="scss">
.fl {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.w-180 {
  width: 180px;
}

.w-200 {
  width: 200px;
}

.w-220 {
  width: 220px;
}

.w-300 {
  width: 300px;
}

.expand-access-state {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 8px 0;
  font-size: 13px;
}

.expand-access-state__label {
  color: var(--el-text-color-secondary);
}

.user-name-cell {
  display: flex;
  gap: 6px;
  align-items: center;
}

.mfa-cell {
  display: flex;
  align-items: center;
  justify-content: center;
}

.user-status-cell {
  display: flex;
  gap: 4px;
  align-items: center;
}

.user-access-state {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  font-size: 12px;
}

.user-access-state__reason-text {
  color: var(--el-text-color-secondary);
}

/*
 * 行内动作容器（差异 C6）：间距数字对齐原版实测 12px。
 *
 * 原版动作是 `button.el-button.is-link`，间距由 EP 的
 * `.el-button + .el-button { margin-left: 12px }` 提供（实测 margin-right 全 0px）。
 * 本仓动作是行内 `span.link` ⇒ 用 flex + column-gap:12px 复现同一视觉间距，
 * 并去掉旧的 `margin-right: 10px`（否则 10+12 翻倍）。
 */
.kb-op-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
}

.link {
  color: var(--el-color-primary);
  cursor: pointer;

  /* 原版「重置密码」是 el-button--warning（见模板注释）。 */
  &.warning {
    color: var(--el-color-warning);
  }

  &.danger {
    color: var(--el-color-danger);
  }
}

/*
 * 编号列（el-link）的等宽字体。
 *
 * 原版 .text-mono 是**全局**规则（--kb-font-family-mono），复刻这边没有全局
 * .text-mono ⇒ 只给编号链接补上（计算栈与 clusters 页 .cluster-info__value--mono 同口径；
 * EP 未定义 --el-font-family-monospace）。
 */
.el-link.text-mono {
  font-family:
    ui-monospace, sfmono-regular, 'SF Mono', 'JetBrains Mono', menlo, consolas,
    'Liberation Mono', monospace;
}

/* 「仅看不可用」开关：开关 + 文案同行（原版表格头部左侧的形态）。 */
.only-unavailable {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
}
</style>
