<script setup lang="ts">
import type {
  KeySecretStatus,
  KubuddyUserKeySecret,
} from '#/api/core/user-key-secret';

/**
 * 访问密钥 tab（对应原版 /profile 的「访问密钥」面板，bundle \`index-uitWvxpb.js\`）。
 *
 * 上游版式：
 *   ① 安全性 alert：「如果访问密钥泄露，会带来数据泄露的风险，为了保证账号的安全性，
 *      建议您定期更换并妥善保存访问密钥。」
 *   ② 可用接口 alert：「通过访问密钥，可以使用您的用户身份访问系统提供的接口。请参考
 *      已发布的 接口文档」
 *   ③ 工具栏：新增访问密钥 ＋ 批量删除（**上游那个「批量删除」是空实现**，见文件末尾注记）
 *   ④ 表格：访问密钥编号（点击开「查看访问密钥」）/ 说明 / 创建时间 / 截止日期 / 状态 /
 *      操作（编辑 / 禁用·启用 / 删除），操作列宽 420
 *   ⑤ 行内状态切换用 popover 气泡确认，文案「禁用 {uid}」/「启用 {uid}」
 *
 * 后端契约（\`biz/service/user_key_secret.go\`）：
 *   - list 恒按当前登录用户过滤；uid/description 是 LIKE，status 是等值；
 *   - status 合法值 active | disabled | expired；expired 行既不显示「禁用」也不显示「启用」；
 *   - DELETE 是 \`?uid=a&uid=b\`，返回删除行数。
 */
import { computed, onMounted, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  deleteUserKeySecrets,
  getUserKeySecret,
  KEY_SECRET_STATUS_TAG,
  KEY_SECRET_STATUS_TEXT,
  listUserKeySecrets,
  updateUserKeySecretStatus,
} from '#/api/core/user-key-secret';

import KeySecretCreateDialog from './KeySecretCreateDialog.vue';
import KeySecretShowDialog from './KeySecretShowDialog.vue';
import McpConfigDialog from './McpConfigDialog.vue';

defineOptions({ name: 'UserKeySecretTab' });

const loading = ref(false);
const rows = ref<KubuddyUserKeySecret[]>([]);
const total = ref(0);

const query = ref({
  description: '',
  pageNum: 1,
  pageSize: 10,
  status: '' as '' | KeySecretStatus,
  uid: '',
});

const createVisible = ref(false);
/** 编辑时回灌的整条记录（PUT 要 metadata.resourceVersion）。 */
const editing = ref<KubuddyUserKeySecret | null>(null);
const showVisible = ref(false);
const showing = ref<KubuddyUserKeySecret | null>(null);
/** 「复制 MCP 配置」弹窗：上游入口在工具栏，可预选某把密钥。 */
const mcpVisible = ref(false);
const mcpUid = ref('');

const statusOptions: { label: string; value: KeySecretStatus }[] = [
  { label: KEY_SECRET_STATUS_TEXT.active, value: 'active' },
  { label: KEY_SECRET_STATUS_TEXT.disabled, value: 'disabled' },
  { label: KEY_SECRET_STATUS_TEXT.expired, value: 'expired' },
];

function dash(v: unknown): string {
  return v === undefined || v === null || v === '' ? '--' : String(v);
}

function statusOf(row: KubuddyUserKeySecret): KeySecretStatus {
  return (row?.status?.status ?? 'active') as KeySecretStatus;
}

const totalText = computed(() => `共 ${total.value} 条`);

async function load() {
  loading.value = true;
  try {
    const res = await listUserKeySecrets({
      description: query.value.description || undefined,
      pageNum: query.value.pageNum,
      pageSize: query.value.pageSize,
      status: query.value.status || undefined,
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
    status: '',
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

function openCreate() {
  editing.value = null;
  createVisible.value = true;
}

/** 工具栏入口：不预选密钥，进弹窗再挑。 */
function openMcpConfig() {
  mcpUid.value = '';
  mcpVisible.value = true;
}

/**
 * 编辑：**先取单条**再开对话框。
 *
 * 原因：PUT 用 \`metadata.resourceVersion\` 做乐观锁（后端 \`uksecResourceVersion\`），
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

onMounted(load);
</script>

<template>
  <div class="key-secret-tab">
    <el-alert
      class="hint"
      :closable="false"
      show-icon
      title="安全性"
      type="warning"
    >
      <template #default>
        如果访问密钥泄露，会带来数据泄露的风险，为了保证账号的安全性，建议您定期更换并妥善保存访问密钥。
      </template>
    </el-alert>

    <el-alert
      class="hint"
      :closable="false"
      show-icon
      title="可用接口"
      type="info"
    >
      <template #default>
        通过访问密钥，可以使用您的用户身份访问系统提供的接口。请在请求头中携带
        <code>Kb-Access-Key: &lt;访问密钥编号&gt;.&lt;访问密钥&gt;</code>。
      </template>
    </el-alert>

    <div class="toolbar">
      <el-button size="small" type="primary" @click="openCreate">
        新增访问密钥
      </el-button>
      <el-button size="small" :loading="loading" @click="load">刷新</el-button>
      <el-button size="small" @click="openMcpConfig">复制 MCP 配置</el-button>
      <span class="spacer"></span>
      <span class="total">{{ totalText }}</span>
    </div>

    <div class="filters">
      <span class="fl">访问密钥编号 :</span>
      <el-input
        v-model="query.uid"
        class="w-200"
        clearable
        placeholder="请输入访问密钥编号"
        size="small"
        @keyup.enter="onSearch"
      />
      <span class="fl">说明 :</span>
      <el-input
        v-model="query.description"
        class="w-200"
        clearable
        placeholder="请输入说明"
        size="small"
        @keyup.enter="onSearch"
      />
      <span class="fl">状态 :</span>
      <el-select
        v-model="query.status"
        class="w-140"
        clearable
        placeholder="请选择状态"
        size="small"
      >
        <el-option
          v-for="opt in statusOptions"
          :key="opt.value"
          :label="opt.label"
          :value="opt.value"
        />
      </el-select>
      <el-button size="small" type="primary" @click="onSearch">查询</el-button>
      <el-button size="small" @click="onReset">重置</el-button>
    </div>

    <el-table v-loading="loading" :data="rows" size="small" border>
      <el-table-column label="访问密钥编号" width="190">
        <template #default="{ row }">
          <span class="link mono" @click="openShow(row)">
            {{ dash(row?.metadata?.uid) }}
          </span>
        </template>
      </el-table-column>
      <el-table-column label="说明" min-width="180">
        <template #default="{ row }">
          {{ dash(row?.spec?.description) }}
        </template>
      </el-table-column>
      <el-table-column label="创建时间" width="180">
        <template #default="{ row }">
          {{ dash(row?.metadata?.createTime) }}
        </template>
      </el-table-column>
      <el-table-column label="截止日期" width="180">
        <template #default="{ row }">
          {{ dash(row?.spec?.expiryDate) }}
        </template>
      </el-table-column>
      <el-table-column label="状态" width="110">
        <template #default="{ row }">
          <el-tag
            size="small"
            :type="KEY_SECRET_STATUS_TAG[statusOf(row)] ?? 'info'"
          >
            {{ KEY_SECRET_STATUS_TEXT[statusOf(row)] ?? statusOf(row) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" width="260">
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
          <span class="link danger" @click="onDelete(row)">删除</span>
        </template>
      </el-table-column>
    </el-table>

    <el-pagination
      class="pager"
      :current-page="query.pageNum"
      :page-size="query.pageSize"
      :page-sizes="[10, 20, 50, 100]"
      layout="total, sizes, prev, pager, next"
      :total="total"
      @current-change="onPageChange"
      @size-change="onSizeChange"
    />

    <KeySecretCreateDialog
      v-model="createVisible"
      :record="editing"
      @saved="load"
    />
    <KeySecretShowDialog v-model="showVisible" :record="showing" />
    <McpConfigDialog v-model="mcpVisible" :preselect-uid="mcpUid" />
  </div>
</template>

<style scoped lang="scss">
.key-secret-tab {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.hint {
  align-items: flex-start;
}

.toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
}

.spacer {
  flex: 1;
}

.total {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.fl {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.w-140 {
  width: 140px;
}

.w-200 {
  width: 200px;
}

.mono {
  font-family: var(--el-font-family-mono, monospace);
}

.link {
  margin-right: 10px;
  color: var(--el-color-primary);
  cursor: pointer;

  &.danger {
    color: var(--el-color-danger);
  }
}

.pager {
  align-self: flex-end;
}
</style>
