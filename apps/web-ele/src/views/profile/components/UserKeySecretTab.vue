<script setup lang="ts">
import type {
  KeySecretStatus,
  KubuddyUserKeySecret,
} from '#/api/core/user-key-secret';

/**
 * 访问密钥 tab（对应原版 /profile 的「访问密钥」面板，bundle `index-uitWvxpb.js`）。
 *
 * 上游版式：
 *   ① .kb-title「访问密钥」 + 安全性 alert + 可用接口 alert（各包一层 .mb10）
 *   ② .table-box
 *      · .card.table-search：编号 / 描述 两个输入框 + 查询 / 重置（3 列网格）
 *      · .card.table-main：.table-header（新增访问密钥 + 批量删除 + 刷新/列设置圆钮）
 *        + 默认尺寸 border 表格（含勾选列）+ 背景分页器
 *
 * 后端契约（`biz/service/user_key_secret.go`）：
 *   - list 恒按当前登录用户过滤；uid/description 是 LIKE，status 是等值；
 *   - status 合法值 active | disabled | expired；expired 行既不显示「禁用」也不显示「启用」；
 *   - DELETE 是 `?uid=a&uid=b`，返回删除行数。
 */
import { onMounted, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  deleteUserKeySecrets,
  getUserKeySecret,
  KEY_SECRET_STATUS_TAG,
  KEY_SECRET_STATUS_TEXT,
  listUserKeySecrets,
  updateUserKeySecretStatus,
} from '#/api/core/user-key-secret';
import AuthIcon from '#/components/AuthIcon.vue';

import KeySecretCreateDialog from './KeySecretCreateDialog.vue';
import KeySecretShowDialog from './KeySecretShowDialog.vue';
import McpConfigDialog from './McpConfigDialog.vue';

defineOptions({ name: 'UserKeySecretTab' });

const loading = ref(false);
const showSearch = ref(true);
const rows = ref<KubuddyUserKeySecret[]>([]);
const total = ref(0);
/** 表格勾选行（批量删除按钮的可用性 & 目标 uid 都来自这里）。 */
const selectedRows = ref<KubuddyUserKeySecret[]>([]);

const query = ref({
  description: '',
  pageNum: 1,
  pageSize: 20,
  uid: '',
});

const createVisible = ref(false);
/** 编辑时回灌的整条记录（PUT 要 metadata.resourceVersion）。 */
const editing = ref<KubuddyUserKeySecret | null>(null);
const showVisible = ref(false);
const showing = ref<KubuddyUserKeySecret | null>(null);
/** 「复制 MCP 配置」弹窗：上游入口在访问密钥页（可预选某把密钥）。 */
const mcpVisible = ref(false);
const mcpUid = ref('');

function dash(v: unknown): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function statusOf(row: KubuddyUserKeySecret): KeySecretStatus {
  return (row?.status?.status ?? 'active') as KeySecretStatus;
}

async function load() {
  loading.value = true;
  try {
    const res = await listUserKeySecrets({
      description: query.value.description || undefined,
      pageNum: query.value.pageNum,
      pageSize: query.value.pageSize,
      uid: query.value.uid || undefined,
    });
    rows.value = res?.list ?? [];
    total.value = Number(res?.total ?? 0);
  } catch (error: any) {
    rows.value = [];
    total.value = 0;
    ElMessage.error(error?.message ?? '查询访问密钥失败');
  } finally {
    loading.value = false;
  }
}

function onSearch() {
  query.value.pageNum = 1;
  load();
}

function onReset() {
  query.value = {
    description: '',
    pageNum: 1,
    pageSize: query.value.pageSize,
    uid: '',
  };
  load();
}

function onPageChange(page: number) {
  query.value.pageNum = page;
  load();
}

function onSizeChange(size: number) {
  query.value.pageSize = size;
  query.value.pageNum = 1;
  load();
}

function onSelectionChange(selection: KubuddyUserKeySecret[]) {
  selectedRows.value = selection;
}

function toggleSearch() {
  showSearch.value = !showSearch.value;
}

function openCreate() {
  editing.value = null;
  createVisible.value = true;
}

/** 工具栏入口：不预选密钥，进弹窗再挑。 */
function openMcpConfig(row?: KubuddyUserKeySecret) {
  mcpUid.value = row?.metadata?.uid ?? '';
  mcpVisible.value = true;
}

/**
 * 编辑：**先取单条**再开对话框。
 *
 * 原因：PUT 用 `metadata.resourceVersion` 做乐观锁（后端 `uksecResourceVersion`），
 * 列表里的这份值可能已经被别的页签改过；读取最新的一份再提交，能避免
 * 500「数据已被其他操作修改」。
 */
async function openEdit(row: KubuddyUserKeySecret) {
  const uid = row?.metadata?.uid ?? '';
  if (!uid) {
    return;
  }
  try {
    editing.value = await getUserKeySecret(uid);
    createVisible.value = true;
  } catch (error: any) {
    ElMessage.error(error?.message ?? '读取访问密钥失败');
  }
}

async function openShow(row: KubuddyUserKeySecret) {
  const uid = row?.metadata?.uid ?? '';
  if (!uid) {
    return;
  }
  try {
    // ⚠️ 列表返回的 spec.secret 也是 Base64（后端 uksecOut 一视同仁），
    // 但上游「查看」走的是单条端点 ⇒ 这里保持一致，顺带确保拿到最新状态。
    showing.value = await getUserKeySecret(uid);
    showVisible.value = true;
  } catch (error: any) {
    ElMessage.error(error?.message ?? '读取访问密钥失败');
  }
}

async function onToggleStatus(
  row: KubuddyUserKeySecret,
  next: KeySecretStatus,
) {
  const uid = row?.metadata?.uid ?? '';
  const verb = next === 'disabled' ? '禁用' : '启用';
  try {
    await ElMessageBox.confirm(`${verb} ${uid} ？`, verb, {
      confirmButtonText: verb,
      type: 'warning',
    });
  } catch {
    return;
  }
  try {
    await updateUserKeySecretStatus(uid, next);
    ElMessage.success('保存成功');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  }
  load();
}

async function onDelete(row: KubuddyUserKeySecret) {
  const uid = row?.metadata?.uid ?? '';
  try {
    await ElMessageBox.confirm(`是否删除访问密钥 ${uid} ?`, '温馨提示', {
      confirmButtonText: '确定',
      type: 'warning',
    });
  } catch {
    return;
  }
  try {
    const count = await deleteUserKeySecrets([uid]);
    ElMessage.success('删除访问密钥成功！');
    if (count === 0) {
      ElMessage.warning('删除访问密钥成功！但服务端返回删除行数为 0');
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '删除失败');
  }
  load();
}

/** 批量删除（勾选行 → 二次确认 → 一次 DELETE 多个 uid）。 */
async function onBatchDelete() {
  const uids = selectedRows.value
    .map((row) => row?.metadata?.uid ?? '')
    .filter(Boolean);
  if (uids.length === 0) {
    return;
  }
  try {
    await ElMessageBox.confirm(
      `是否删除选中的 ${uids.length} 个访问密钥 ?`,
      '温馨提示',
      {
        confirmButtonText: '确定',
        type: 'warning',
      },
    );
  } catch {
    return;
  }
  try {
    const count = await deleteUserKeySecrets(uids);
    ElMessage.success('删除访问密钥成功！');
    if (count === 0) {
      ElMessage.warning('删除访问密钥成功！但服务端返回删除行数为 0');
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '删除失败');
  }
  load();
}

onMounted(load);
</script>

<template>
  <div class="key-secret-main">
    <div class="kb-title">访问密钥</div>
    <div class="mb10">
      <el-alert class="hint" :closable="false" title="安全性" type="warning">
        <template #default>
          如果访问密钥泄露，会带来数据泄露的风险，为了保证账号的安全性，建议您定期更换并妥善保存访问密钥。
        </template>
      </el-alert>
    </div>
    <div class="mb10">
      <el-alert class="hint" :closable="false" title="可用接口" type="info">
        <template #default>
          通过访问密钥，可以使用您的用户身份访问系统提供的接口。请在请求头中携带
          <code>Kb-Access-Key: &lt;访问密钥编号&gt;.&lt;访问密钥&gt;</code>。
        </template>
      </el-alert>
    </div>

    <div class="table-box">
      <div v-show="showSearch" class="card table-search">
        <el-form @submit.prevent>
          <div class="search-grid">
            <div class="search-cell">
              <el-form-item label="编号">
                <el-input
                  v-model="query.uid"
                  clearable
                  placeholder="请输入编号"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
            </div>
            <div class="search-cell">
              <el-form-item label="描述">
                <el-input
                  v-model="query.description"
                  clearable
                  placeholder="请输入描述"
                  @keyup.enter="onSearch"
                />
              </el-form-item>
            </div>
            <div class="search-cell search-actions">
              <el-button type="primary" @click="onSearch">查询</el-button>
              <el-button @click="onReset">重置</el-button>
            </div>
          </div>
        </el-form>
      </div>

      <div class="card table-main">
        <div class="table-header">
          <div class="header-button-lf">
            <el-button type="primary" @click="openCreate">
              <template #icon>
                <AuthIcon name="plusCircle" :size="14" />
              </template>
              新增访问密钥
            </el-button>
            <el-button
              :disabled="selectedRows.length === 0"
              type="danger"
              @click="onBatchDelete"
            >
              <template #icon>
                <AuthIcon name="delete" :size="14" />
              </template>
              批量删除
            </el-button>
          </div>
          <div class="header-button-ri">
            <el-button circle :loading="loading" @click="load">
              <AuthIcon name="refresh" :size="14" />
            </el-button>
            <el-button circle>
              <AuthIcon name="operation" :size="14" />
            </el-button>
            <el-button
              circle
              data-testid="kb-table-search-toggle"
              @click="toggleSearch"
            >
              <AuthIcon name="search" :size="14" />
            </el-button>
          </div>
        </div>

        <el-table
          v-loading="loading"
          :data="rows"
          border
          @selection-change="onSelectionChange"
        >
          <el-table-column type="selection" width="70" />
          <el-table-column label="编号" width="150">
            <template #default="{ row }">
              <span class="link mono" @click="openShow(row)">
                {{ dash(row?.metadata?.uid) }}
              </span>
            </template>
          </el-table-column>
          <el-table-column
            label="描述"
            show-overflow-tooltip
            sortable
            width="122"
          >
            <template #default="{ row }">
              {{ dash(row?.spec?.description) }}
            </template>
          </el-table-column>
          <el-table-column
            label="创建时间"
            show-overflow-tooltip
            sortable
            width="121"
          >
            <template #default="{ row }">
              {{ dash(row?.metadata?.createTime) }}
            </template>
          </el-table-column>
          <el-table-column
            label="截止日期"
            show-overflow-tooltip
            sortable
            width="121"
          >
            <template #default="{ row }">
              {{ dash(row?.spec?.expiryDate) }}
            </template>
          </el-table-column>
          <el-table-column label="状态" sortable width="121">
            <template #default="{ row }">
              <el-tag :type="KEY_SECRET_STATUS_TAG[statusOf(row)] ?? 'info'">
                {{ KEY_SECRET_STATUS_TEXT[statusOf(row)] ?? statusOf(row) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column fixed="right" label="操作" width="420">
            <template #default="{ row }">
              <span class="link" @click="openShow(row)">查看密钥</span>
              <span class="link" @click="openEdit(row)">编辑</span>
              <span
                v-if="statusOf(row) === 'active'"
                class="link"
                @click="onToggleStatus(row, 'disabled')"
              >
                禁用
              </span>
              <span
                v-else-if="statusOf(row) === 'disabled'"
                class="link"
                @click="onToggleStatus(row, 'active')"
              >
                启用
              </span>
              <span class="link" @click="openMcpConfig(row)">
                复制 MCP 配置
              </span>
              <span class="link danger" @click="onDelete(row)">删除</span>
            </template>
          </el-table-column>
          <template #empty>
            <div
              class="kb-empty kb-empty--neutral kb-empty--compact"
              data-testid="kb-empty-state"
              role="status"
            >
              <div aria-hidden="true" class="kb-empty__art">
                <svg
                  aria-hidden="true"
                  class="kb-empty__glyph"
                  fill="none"
                  viewBox="0 0 24 24"
                >
                  <path
                    d="M3.75 13.5h4l1.2 2.1h6.1l1.2-2.1h4"
                    stroke="currentColor"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="1.5"
                  />
                  <path
                    d="M5.6 13.5 7 6.2a1.8 1.8 0 0 1 1.77-1.45h6.46A1.8 1.8 0 0 1 17 6.2l1.4 7.3v4.05a1.7 1.7 0 0 1-1.7 1.7H7.3a1.7 1.7 0 0 1-1.7-1.7V13.5Z"
                    stroke="currentColor"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="1.5"
                  />
                  <path
                    d="M10 8.6h4"
                    opacity=".55"
                    stroke="currentColor"
                    stroke-linecap="round"
                    stroke-width="1.5"
                  />
                </svg>
              </div>
              <p class="kb-empty__title">暂无数据</p>
            </div>
          </template>
        </el-table>

        <el-pagination
          background
          class="table-pager"
          :current-page="query.pageNum"
          layout="total, sizes, prev, pager, next, jumper"
          :page-size="query.pageSize"
          :page-sizes="[10, 20, 50, 100]"
          :total="total"
          @current-change="onPageChange"
          @size-change="onSizeChange"
        />
      </div>
    </div>

    <KeySecretCreateDialog
      v-model="createVisible"
      :record="editing"
      @saved="load"
    />
    <KeySecretShowDialog v-model="showVisible" :record="showing" />
    <McpConfigDialog v-model="mcpVisible" :preselect-uid="mcpUid" />
  </div>
</template>

<style scoped>
.key-secret-main {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.kb-title {
  padding: 10px 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--kb-current-primary-text);
}

.mb10 {
  margin-bottom: 10px;
  line-height: 20px;
}

.hint {
  align-items: flex-start;
}

.table-box {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.table-search,
.table-main {
  background-color: var(--kb-color-bg-elevated);
  border: 1px solid var(--kb-surface-raised-border);
  border-radius: 12px;
  box-shadow: var(--kb-shadow-raised), var(--kb-surface-raised-highlight);
}

.table-search {
  padding: 18px 18px 0;
  margin-bottom: 10px;
  overflow: hidden auto;
}

.search-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0 20px;
}

.search-cell {
  min-width: 0;
}

.search-cell :deep(.el-form-item) {
  /* 全局 bootstrap.css 对 .el-form-item 有 margin-bottom:16px !important
     （原版搜索区表单行距 18px）⇒ 用更高优先级 + !important 还原。 */
  margin-bottom: 18px !important;
}

.search-cell :deep(.el-form-item__content) {
  min-width: 0;
}

.search-cell :deep(.el-input) {
  width: 100%;
}

.search-actions {
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
}

.search-actions .el-button + .el-button {
  margin-left: 12px;
}

.table-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  padding: 20px;
  overflow: hidden auto;
}

.table-header {
  display: flex;
  flex: none;
  gap: 12px;
  align-items: flex-start;
  justify-content: space-between;
}

.header-button-lf {
  flex: 1;
  min-width: 0;
}

.header-button-ri {
  flex: none;
}

.table-header .el-button {
  margin-bottom: 15px;
}

.header-button-lf .el-button + .el-button {
  margin-left: 12px;
}

.header-button-ri .el-button + .el-button {
  margin-left: 12px;
}

.table-main :deep(.el-table) {
  flex: 1;
}

.table-main :deep(.el-table .el-table__header th) {
  height: 40px;
  padding: 6px 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--kb-color-text-regular);
  background: var(--kb-color-bg-subtle);
}

.table-main :deep(.el-table .el-table__row) {
  height: 44px;
  font-size: 14px;
}

.table-main :deep(.el-table .el-table__header .el-table__cell > .cell) {
  padding: 0 12px;
  font-size: 13px;
  line-height: 1.4;
  white-space: normal;
}

.table-main :deep(.el-table .el-table__body .el-table__cell > .cell) {
  padding: 0 12px;
  font-size: 14px;
  white-space: nowrap;
}

.table-pager {
  display: flex;
  flex: none;
  justify-content: flex-end;
  margin-top: 20px;
}

.kb-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 24px 16px;
  text-align: center;
}

.kb-empty--compact {
  min-height: 120px;
  padding: 16px;
}

.kb-empty__art {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  margin-bottom: 8px;
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
  border-radius: 9999px;
}

.kb-empty__glyph {
  width: 24px;
  height: 24px;
}

.kb-empty__title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
  color: #1f2329;
}

.mono {
  font-family: var(--kb-font-family-mono, monospace);
}

.link {
  margin-right: 10px;
  color: var(--kb-current-primary-text);
  cursor: pointer;

  &.danger {
    color: var(--el-color-danger);
  }
}
</style>
