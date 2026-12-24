<script setup lang="ts">
/**
 * 个人中心。
 *
 * tab 键名沿用原版：profile / password / mfa / groups / authorities / keySecrets
 * （写入 ?tab=xxx，支持直接深链）。
 *
 * 版式对齐原版 v4.3.7.3：
 *   .kb-page（标题行：用户图标 + 20px/600 主色标题）
 *   └ .kb-page__content
 *     └ .kb-page-main.card（卡片：20px 内边距 / 圆角 12 / 边框 + 内阴影）
 *       └ el-tabs（左侧 border-card，高度 calc(100% - 2px)）
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import dayjs from 'dayjs';

import { ElMessage } from '#/adapter/element-plus';
import { updateUserPasswordApi } from '#/api/core/account';
import { getKubuddyProfileApi } from '#/api/core/user';
import { requestClient } from '#/api/request';
import AuthIcon from '#/components/AuthIcon.vue';
import { useMenuStore } from '#/store/menu';

import RegenerateRecoveryCodesDialog from './components/RegenerateRecoveryCodesDialog.vue';
import UserKeySecretTab from './components/UserKeySecretTab.vue';

defineOptions({ name: 'Profile' });

const TABS = [
  { key: 'profile', label: '基本信息' },
  { key: 'password', label: '修改密码' },
  { key: 'mfa', label: 'MFA 认证' },
  { key: 'groups', label: '所属分组' },
  { key: 'authorities', label: '权限信息' },
  { key: 'keySecrets', label: '访问密钥' },
];

const route = useRoute();
const router = useRouter();
const menuStore = useMenuStore();

const profile = ref<any>(null);
const groups = ref<any[]>([]);
const groupTotal = ref(0);
const groupPage = ref(1);
const groupPageSize = ref(20);
const loading = ref(false);
/** 「重新生成恢复码」对话框（仅 mfaEnabled 时可开）。 */
const regenerateVisible = ref(false);

const tab = computed(() => {
  const t = String(route.query.tab ?? 'profile');
  return TABS.some((x) => x.key === t) ? t : 'profile';
});

/** MFA tab 仅在管理员启用 MFA 时显示（对齐原版）。 */
const showMfa = computed(() => menuStore.enableMfa);

/**
 * 修改密码表单。
 *
 * ⚠️ 只有「新密码 / 确认密码」两个字段：后端
 * `POST /api/login.kubuddy.cn/v4/login-update-password` 只接**一个** query 参数
 * `password`（Base64），没有任何「当前密码」入参（原版 `LoginServiceUserInfo`
 * 也是直接按登录态改）。
 */
const passwordForm = ref({
  confirmPassword: '',
  newPassword: '',
});

const editForm = ref({ email: '', fullName: '' });
/** 编辑对话框（原版「编辑」按钮打开的入口）。 */
const editVisible = ref(false);

/** 来源文案（原版「来源 / 内建用户库」）。 */
const SOURCE_TEXT: Record<string, string> = {
  dao: '内建用户库',
  oidc: 'OIDC',
  webhook: 'Webhook',
};

const sourceText = computed(
  () =>
    SOURCE_TEXT[String(profile.value?.spec?.source ?? '')] ??
    (profile.value?.spec?.source || '-'),
);
/**
 * 「内建用户库」来源判定（原版 isDao：spec.source === 'dao'）。
 *
 * 原版用它门控两处：①「编号」表单项；②「修改密码」页签。
 */
const isDao = computed(() => profile.value?.spec?.source === 'dao');

const statusText = computed(() =>
  profile.value?.status?.status === 'enabled' ? '已启用' : '已停用',
);
const statusTagType = computed(() =>
  profile.value?.status?.status === 'enabled' ? 'success' : 'danger',
);

/** 时间：原版格式 `YYYY-MM-DD HH:mm:ss+08:00`。 */
function fmtTime(value?: string): string {
  return value ? dayjs(value).format('YYYY-MM-DD HH:mm:ssZ') : '-';
}

/** 日期：原版只显示到天（失效日期 2099-12-31）。 */
function fmtDate(value?: string): string {
  return value ? dayjs(value).format('YYYY-MM-DD') : '-';
}

/** 用户组状态文案 / 标签色（原版 is-round 标签：已启用 / 已停用）。 */
function groupStatusText(status?: string): string {
  return status === 'enabled' ? '已启用' : '已停用';
}
function groupStatusTag(status?: string): 'danger' | 'success' {
  return status === 'enabled' ? 'success' : 'danger';
}

/** 失效日期颜色（原版：1 年内 info / 3 月内 warning / 1 月内或已过期 danger）。 */
function expiryType(value?: string): 'danger' | 'info' | 'success' | 'warning' {
  if (!value) {
    return 'info';
  }
  const expiry = dayjs(value);
  if (!expiry.isValid()) {
    return 'info';
  }
  const now = dayjs();
  if (now.isAfter(expiry.subtract(1, 'month'))) {
    return 'danger';
  }
  if (now.isAfter(expiry.subtract(3, 'month'))) {
    return 'warning';
  }
  if (now.isAfter(expiry.subtract(1, 'year'))) {
    return 'info';
  }
  return 'success';
}

/**
 * 「权限」tab 的数据源 = 后端 login-menu 下发的 accessRules，
 * 与原版同构：作用域分组（Kuboard / 集群 / 名称空间）→ 规则行
 * （资源分组 / 资源名称 / 授权操作标签）。
 */
const VERB_TAGS: Record<
  string,
  { label: string; type: 'danger' | 'success' | 'warning' }
> = {
  create: { label: '创建', type: 'warning' },
  delete: { label: '删除', type: 'danger' },
  get: { label: '查看', type: 'success' },
  list: { label: '列表', type: 'success' },
  update: { label: '修改', type: 'warning' },
};
const VERB_ORDER = ['get', 'list', 'create', 'update', 'delete'];

const SCOPE_META: Record<
  string,
  { label: string; tag: 'danger' | 'success' | 'warning' }
> = {
  cluster: { label: '集群', tag: 'warning' },
  kuboard: { label: 'KuBuddy', tag: 'danger' },
  namespace: { label: '名称空间', tag: 'success' },
};

const authorityTree = computed(() => {
  const rules = (menuStore.accessRules ?? []) as any[];
  return rules.map((rule: any, index: number) => {
    const scopeType = String(rule?.scopeType ?? '');
    const meta = SCOPE_META[scopeType] ?? {
      label: scopeType || '-',
      tag: 'success' as const,
    };
    const scopeCluster = String(
      rule?.scopeClusterName || rule?.scopeCluster || '',
    );
    const scopeNamespace = String(rule?.scopeNamespace || '');
    let scopeSuffix = '';
    if (scopeType === 'cluster') {
      scopeSuffix = scopeCluster || '*';
    } else if (scopeType === 'namespace') {
      scopeSuffix = `${scopeCluster || '*'} -> ${scopeNamespace || '*'}`;
    }
    return {
      children: ((rule?.rules ?? []) as any[]).map(
        (r: any, ruleIndex: number) => {
          const verbs = new Set((r?.verbs ?? []).map(String));
          return {
            apiGroup: r?.apiGroup || '*',
            id: `scope-${index}-rule-${ruleIndex}`,
            isGroup: false,
            resource: r?.resource || '*',
            verbTags: VERB_ORDER.filter((v) => verbs.has(v)).map((v) => ({
              value: v,
              ...VERB_TAGS[v],
            })),
          };
        },
      ),
      id: `scope-${index}`,
      isGroup: true,
      scopeLabel: meta.label,
      scopeSuffix,
      scopeTagType: meta.tag,
    };
  });
});

async function load() {
  loading.value = true;
  try {
    profile.value = await getKubuddyProfileApi();
    editForm.value.email = profile.value?.spec?.email ?? '';
    editForm.value.fullName = profile.value?.spec?.fullName ?? '';
  } catch {
    profile.value = null;
  } finally {
    loading.value = false;
  }
}

async function loadGroups() {
  try {
    const res: any = await requestClient.get<any>(
      '/api/login.kubuddy.cn/v4/login-list-user-group',
      {
        params: {
          pageNum: groupPage.value,
          pageSize: groupPageSize.value,
        },
      },
    );
    groups.value = res?.list ?? [];
    groupTotal.value = Number(res?.total ?? groups.value.length);
  } catch {
    groups.value = [];
    groupTotal.value = 0;
  }
}

function onGroupPageChange(page: number) {
  groupPage.value = page;
  loadGroups();
}

function onGroupSizeChange(size: number) {
  groupPageSize.value = size;
  groupPage.value = 1;
  loadGroups();
}

async function saveProfile() {
  try {
    await requestClient.post<any>(
      '/api/login.kubuddy.cn/v4/login-update-profile',
      {
        email: editForm.value.email,
        fullName: editForm.value.fullName,
      },
    );
    ElMessage.success('保存成功');
    load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  }
}

async function changePassword() {
  if (passwordForm.value.newPassword !== passwordForm.value.confirmPassword) {
    ElMessage.warning('两次输入的新密码不一致');
    return;
  }
  if (!passwordForm.value.newPassword) {
    ElMessage.warning('请输入新密码');
    return;
  }
  try {
    // 密码策略（长度 / 大小写 / 数字 / 特殊字符 / 历史密码 / 默认密码）全部由后端判，
    // 文案也是后端的中文原文 ⇒ 前端不重复实现一遍规则（避免两套口径漂移）。
    await updateUserPasswordApi(passwordForm.value.newPassword);
    ElMessage.success('已更新密码');
    passwordForm.value = { confirmPassword: '', newPassword: '' };
    load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '修改失败');
  }
}

function resetPasswordForm() {
  passwordForm.value = { confirmPassword: '', newPassword: '' };
}

/** 权限树：作用域分组行跨 4 列（原版分组行 tag + 作用域文本不换行）。 */
function authoritySpanMethod({ columnIndex, row }: any) {
  if (row?.isGroup) {
    return columnIndex === 0 ? [1, 4] : [0, 0];
  }
  return [1, 1];
}

function switchTab(key: string) {
  router.replace({ query: { tab: key } });
}

watch(
  tab,
  (t) => {
    if (t === 'groups') loadGroups();
  },
  { immediate: true },
);

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="kb-page profile-page">
    <div class="kb-page__title-row width-full flx-justify-between">
      <div class="kb-page__title-left">
        <i class="el-icon kb-page-title-icon">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
            <path
              fill="currentColor"
              d="M512 512a192 192 0 1 0 0-384 192 192 0 0 0 0 384m0 64a256 256 0 1 1 0-512 256 256 0 0 1 0 512m320 320v-96a96 96 0 0 0-96-96H288a96 96 0 0 0-96 96v96a32 32 0 1 1-64 0v-96a160 160 0 0 1 160-160h448a160 160 0 0 1 160 160v96a32 32 0 1 1-64 0"
            />
          </svg>
        </i>
        <span class="kb-page__title sle">个人信息</span>
      </div>
      <div class="kb-page__pre-buttons"></div>
      <div class="kb-page__buttons"></div>
    </div>

    <div class="kb-page__content">
      <div class="kb-page-main card">
        <el-tabs
          :model-value="tab"
          tab-position="left"
          type="border-card"
          class="height-full"
          style="height: 100%"
          @tab-change="(k: any) => switchTab(k)"
        >
          <el-tab-pane label="基本信息" name="profile">
            <el-form
              v-if="tab === 'profile'"
              :model="profile ?? {}"
              class="kb-form profile-form"
              label-width="150px"
            >
              <div class="kb-header">
                <div class="kb-header__title">基本信息</div>
                <div class="kb-header__extra"></div>
              </div>
              <el-form-item label="来源">
                <el-tag type="success">{{ sourceText }}</el-tag>
              </el-form-item>
              <el-form-item v-if="isDao" label="编号">
                <span class="text-mono">{{
                  profile?.metadata?.uid ?? '-'
                }}</span>
              </el-form-item>
              <el-form-item label="用户名">
                <span class="text-mono">{{
                  profile?.metadata?.name ?? '-'
                }}</span>
              </el-form-item>
              <el-form-item label="姓名" required>
                <span>{{ profile?.spec?.fullName ?? '-' }}</span>
              </el-form-item>
              <el-form-item label="Email" required>
                <span>{{ profile?.spec?.email }}</span>
              </el-form-item>
              <div class="mb20 form-actions">
                <el-button type="primary" @click="editVisible = true">
                  <template #icon>
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 1024 1024"
                    >
                      <path
                        fill="currentColor"
                        d="M832 512a32 32 0 1 1 64 0v352a32 32 0 0 1-32 32H160a32 32 0 0 1-32-32V160a32 32 0 0 1 32-32h352a32 32 0 0 1 0 64H192v640h640z"
                      />
                      <path
                        fill="currentColor"
                        d="m469.952 554.24 52.8-7.552L847.104 222.4a32 32 0 1 0-45.248-45.248L477.44 501.44l-7.552 52.8zm422.4-422.4a96 96 0 0 1 0 135.808l-331.84 331.84a32 32 0 0 1-18.112 9.088L436.8 623.68a32 32 0 0 1-36.224-36.224l15.104-105.6a32 32 0 0 1 9.024-18.112l331.904-331.84a96 96 0 0 1 135.744 0z"
                      />
                    </svg>
                  </template>
                  编辑
                </el-button>
              </div>

              <div class="kb-header">
                <div class="kb-header__title">状态信息</div>
                <div class="kb-header__extra"></div>
              </div>
              <el-form-item label="状态">
                <el-tag :type="statusTagType as any">{{ statusText }}</el-tag>
              </el-form-item>
              <el-form-item label="失效日期">
                <span>{{ fmtDate(profile?.spec?.userExpiryDate) }}</span>
              </el-form-item>
              <el-form-item label="最近登录时间">
                <span>{{ fmtTime(profile?.status?.lastLoginTime) }}</span>
              </el-form-item>
              <el-form-item label="创建时间">
                <span>{{ fmtTime(profile?.metadata?.createTime) }}</span>
              </el-form-item>
              <el-form-item label="更新时间">
                <span>{{ fmtTime(profile?.metadata?.updateTime) }}</span>
              </el-form-item>
            </el-form>
          </el-tab-pane>

          <el-tab-pane v-if="isDao" label="修改密码" name="password">
            <el-form
              v-if="tab === 'password'"
              :model="passwordForm"
              class="kb-form password-form"
              label-width="160px"
            >
              <div class="kb-header">
                <div class="kb-header__title">密码有效期</div>
                <div class="kb-header__extra"></div>
              </div>
              <el-form-item label="编号">
                <span class="text-mono">{{
                  profile?.metadata?.uid ?? '-'
                }}</span>
              </el-form-item>
              <el-form-item label="用户名">
                <span class="text-mono">{{
                  profile?.metadata?.name ?? '-'
                }}</span>
              </el-form-item>
              <el-form-item label="密码有效期">
                <span class="text-mono">{{
                  fmtDate(profile?.status?.passwordExpiryDate)
                }}</span>
              </el-form-item>
              <div class="kb-header">
                <div class="kb-header__title">修改密码</div>
                <div class="kb-header__extra"></div>
              </div>
              <el-form-item label="新密码" required>
                <el-input
                  v-model="passwordForm.newPassword"
                  placeholder="请输入新密码"
                  type="password"
                />
              </el-form-item>
              <el-form-item label="确认密码" required>
                <el-input
                  v-model="passwordForm.confirmPassword"
                  placeholder="请再次输入密码"
                  type="password"
                />
              </el-form-item>
              <el-form-item>
                <el-button @click="resetPasswordForm">取消</el-button>
                <el-button type="primary" @click="changePassword">
                  保存
                </el-button>
              </el-form-item>
            </el-form>
          </el-tab-pane>

          <el-tab-pane v-if="showMfa" label="MFA 认证" name="mfa">
            <div v-if="tab === 'mfa'" class="mfa-pane">
              <p>
                状态：{{ profile?.status?.mfaEnabled ? '已开启' : '未开启' }}
              </p>
              <div class="mfa-actions">
                <el-button type="primary" @click="router.push('/profile/mfa')">
                  {{ profile?.status?.mfaEnabled ? '解绑 MFA' : '绑定 MFA' }}
                </el-button>
                <el-button
                  v-if="profile?.status?.mfaEnabled"
                  @click="regenerateVisible = true"
                >
                  重新生成恢复码
                </el-button>
              </div>
            </div>
          </el-tab-pane>

          <el-tab-pane label="所属分组" name="groups">
            <div v-if="tab === 'groups'" class="table-box height-full">
              <div class="card table-main">
                <div class="table-header">
                  <div class="header-button-lf">
                    <div class="header-space">
                      <div class="mb15">
                        <span class="header-hint"
                          >已有用户用户组绑定如下表所示：</span
                        >
                      </div>
                    </div>
                  </div>
                  <div class="header-button-ri">
                    <el-button circle @click="loadGroups">
                      <AuthIcon name="refresh" :size="14" />
                    </el-button>
                    <el-button circle>
                      <AuthIcon name="operation" :size="14" />
                    </el-button>
                  </div>
                </div>
                <el-table
                  :data="groups"
                  border
                  style="border-radius: var(--kb-radius-sm)"
                >
                  <el-table-column label="用户组" min-width="293" sortable>
                    <template #default="{ row }">
                      <span>{{ row.groupName ?? '-' }}</span>
                    </template>
                  </el-table-column>
                  <el-table-column label="用户组状态" min-width="292" sortable>
                    <template #default="{ row }">
                      <el-tag
                        :type="groupStatusTag(row.groupStatus) as any"
                        round
                      >
                        {{ groupStatusText(row.groupStatus) }}
                      </el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column
                    label="用户用户组绑定状态"
                    min-width="160"
                    sortable
                  >
                    <template #default="{ row }">
                      <el-tag :type="groupStatusTag(row.status) as any" round>
                        {{ groupStatusText(row.status) }}
                      </el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column label="失效日期" min-width="190" sortable>
                    <template #default="{ row }">
                      <span
                        :class="`text-mono text-${expiryType(row.expiryDate)}`"
                        >{{ fmtDate(row.expiryDate) }}</span
                      >
                    </template>
                  </el-table-column>
                  <el-table-column label="创建时间" min-width="190" sortable>
                    <template #default="{ row }">
                      <span class="text-mono text-color-secondary">{{
                        fmtTime(row.createTime)
                      }}</span>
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
                  :current-page="groupPage"
                  layout="total, sizes, prev, pager, next, jumper"
                  :page-size="groupPageSize"
                  :page-sizes="[10, 20, 50, 100]"
                  :total="groupTotal"
                  @current-change="onGroupPageChange"
                  @size-change="onGroupSizeChange"
                />
              </div>
            </div>
          </el-tab-pane>

          <el-tab-pane label="权限信息" name="authorities">
            <div
              v-if="tab === 'authorities'"
              class="table-box card authorities-box"
            >
              <el-table
                :data="authorityTree"
                :tree-props="{ children: 'children' }"
                border
                default-expand-all
                row-key="id"
                :span-method="authoritySpanMethod"
                style="width: 100%"
              >
                <el-table-column label="作用域类型" min-width="195">
                  <template #default="{ row }">
                    <template v-if="row.isGroup">
                      <div class="scope-space">
                        <el-tag
                          :type="row.scopeTagType as any"
                          class="scope-tag"
                        >
                          {{ row.scopeLabel }}
                        </el-tag>
                        <span v-if="row.scopeSuffix" class="text-mono">{{
                          row.scopeSuffix
                        }}</span>
                        <i class="el-icon kb-hint-icon">
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 1024 1024"
                          >
                            <path
                              fill="currentColor"
                              d="M512 64a448 448 0 1 1 0 896 448 448 0 0 1 0-896m23.744 191.488c-52.096 0-92.928 14.784-123.2 44.352-30.976 29.568-45.76 70.4-45.76 122.496h80.256c0-29.568 5.632-52.8 17.6-68.992 13.376-19.712 35.2-28.864 66.176-28.864 23.936 0 42.944 6.336 56.32 19.712 12.672 13.376 19.712 31.68 19.712 54.912 0 17.6-6.336 34.496-19.008 49.984l-8.448 9.856c-45.76 40.832-73.216 70.4-82.368 89.408-9.856 19.008-14.08 42.24-14.08 68.992v9.856h80.96v-9.856c0-16.896 3.52-31.68 10.56-45.76 6.336-12.672 15.488-24.64 28.16-35.2 33.792-29.568 54.208-48.576 60.544-55.616 16.896-22.528 26.048-51.392 26.048-86.592q0-64.416-42.24-101.376c-28.16-25.344-65.472-37.312-111.232-37.312m-12.672 406.208a54.27 54.27 0 0 0-38.72 14.784 49.4 49.4 0 0 0-15.488 38.016c0 15.488 4.928 28.16 15.488 38.016A54.85 54.85 0 0 0 523.072 768c15.488 0 28.16-4.928 38.72-14.784a51.52 51.52 0 0 0 16.192-38.72 51.97 51.97 0 0 0-15.488-38.016 55.94 55.94 0 0 0-39.424-14.784"
                            />
                          </svg>
                        </i>
                      </div>
                    </template>
                  </template>
                </el-table-column>
                <el-table-column label="资源分组" min-width="195">
                  <template #default="{ row }">
                    <span v-if="!row.isGroup" class="text-mono">{{
                      row.apiGroup
                    }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="资源名称" min-width="195">
                  <template #default="{ row }">
                    <span v-if="!row.isGroup" class="text-mono">{{
                      row.resource
                    }}</span>
                  </template>
                </el-table-column>
                <el-table-column label="授权操作" min-width="540">
                  <template #default="{ row }">
                    <div v-if="!row.isGroup" class="verb-list">
                      <el-checkbox
                        v-for="v in row.verbTags"
                        :key="v.value"
                        :model-value="true"
                        disabled
                      >
                        <el-tag :type="v.type as any">{{ v.label }}</el-tag>
                      </el-checkbox>
                    </div>
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </el-tab-pane>

          <el-tab-pane label="访问密钥" name="keySecrets">
            <UserKeySecretTab v-if="tab === 'keySecrets'" />
          </el-tab-pane>
        </el-tabs>
      </div>
    </div>

    <el-dialog
      v-model="editVisible"
      append-to-body
      title="编辑基本信息"
      width="480px"
    >
      <el-form :model="editForm" label-width="80px">
        <el-form-item label="姓名">
          <el-input v-model="editForm.fullName" />
        </el-form-item>
        <el-form-item label="Email">
          <el-input v-model="editForm.email" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="editVisible = false">取消</el-button>
        <el-button
          type="primary"
          @click="
            editVisible = false;
            saveProfile();
          "
        >
          保存
        </el-button>
      </template>
    </el-dialog>

    <RegenerateRecoveryCodesDialog
      v-model="regenerateVisible"
      @generated="load"
    />
  </div>
</template>

<style scoped>
.kb-page {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 24px 20px 8px;
}

.kb-page__title-row {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  height: 25px;
  margin-bottom: 12px;
}

.kb-page__title-left {
  display: flex;
  align-items: center;
}

.kb-page-title-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-right: 8px;
  font-size: 16px;
  color: var(--kb-current-primary-text);
}

.kb-page__title {
  margin-right: 12px;
  font-size: 20px;
  font-weight: 600;
  line-height: 25px;
  color: var(--kb-current-primary-text);
}

.kb-page__pre-buttons {
  margin-left: auto;
}

.kb-page__content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
  min-height: 0;
  overflow: auto;
}

.kb-page-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 320px;
  padding: 20px;
  overflow: hidden auto;
  background-color: var(--kb-color-bg-elevated);
  border: 1px solid var(--kb-surface-raised-border);
  border-radius: 12px;
  box-shadow: var(--kb-shadow-raised), var(--kb-surface-raised-highlight);
}

.kb-page-main :deep(.el-tabs__content) {
  overflow: hidden auto;
}

.kb-page-main :deep(.el-tabs__content > .el-tab-pane) {
  height: 100%;
}

.kb-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 22px;
  margin: 0 0 16px;
}

.kb-header__title {
  font-size: 16px;
  font-weight: 700;
  color: var(--kb-color-text-primary);
}

.kb-header__extra {
  font-size: 14px;
  font-weight: 400;
  line-height: normal;
  color: var(--kb-color-text-primary);
}

.profile-form {
  width: 400px;
  padding-bottom: 50px;
}

.password-form {
  width: 600px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
}

.mb20 {
  margin-bottom: 20px;
}

.text-mono {
  font-family: var(--kb-font-family-mono, monospace);
}

.text-color-secondary {
  color: var(--kb-color-text-secondary);
}

.text-success {
  color: var(--kb-color-success);
}

.text-info {
  color: var(--kb-color-info);
}

.text-warning {
  color: var(--kb-color-warning);
}

.text-danger {
  color: var(--kb-color-danger);
}

.table-box {
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  height: 100%;
}

.table-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  padding: 20px;
  overflow: hidden auto;
  background-color: var(--kb-color-bg-elevated);
  border: 1px solid var(--kb-surface-raised-border);
  border-radius: 12px;
  box-shadow: var(--kb-shadow-raised), var(--kb-surface-raised-highlight);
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

.header-button-ri .el-button + .el-button {
  margin-left: 12px;
}

.header-space {
  display: flex;
  gap: 12px;
  align-items: center;
}

.mb15 {
  margin-bottom: 15px;
}

.header-hint {
  font-size: 14px;
  color: #909399;
}

.table-box :deep(.el-table) {
  flex: 1;
}

.table-box :deep(.el-table .el-table__header th) {
  height: 40px;
  padding: 6px 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--kb-color-text-regular);
  background: var(--kb-color-bg-subtle);
}

.table-box :deep(.el-table .el-table__row) {
  height: 44px;
  font-size: 14px;
}

.table-box :deep(.el-table .el-table__header .el-table__cell > .cell) {
  padding: 0 12px;
  font-size: 13px;
  line-height: 1.4;
  white-space: normal;
}

.table-box :deep(.el-table .el-table__body .el-table__cell > .cell) {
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

.authorities-box {
  padding: 20px;
  overflow: hidden auto;
  background-color: var(--kb-color-bg-elevated);
  border: 1px solid var(--kb-surface-raised-border);
  border-radius: 12px;
  box-shadow: var(--kb-shadow-raised), var(--kb-surface-raised-highlight);
}

.scope-space {
  display: inline-flex;
  gap: 12px;
  align-items: center;
}

.scope-tag {
  justify-content: center;
  width: 80px;
}

.kb-hint-icon {
  color: var(--kb-color-text-secondary);
}

.verb-list :deep(.el-checkbox) {
  display: inline-block;
  height: 32px;
  padding: 0 5px;
  margin: 0 5px;
  line-height: 0;
}

.verb-list :deep(.el-checkbox__label) {
  display: inline-block;
  padding-left: 8px;
  line-height: 30px;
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

.mfa-pane {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mfa-actions {
  display: flex;
  gap: 8px;
}
</style>
