<script setup lang="ts">
/**
 * 个人中心。
 *
 * tab 键名沿用原版：profile / password / mfa / groups / authorities / keySecrets
 * （写入 ?tab=xxx，支持直接深链）。
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import dayjs from 'dayjs';

import { ElMessage } from '#/adapter/element-plus';
import { updateUserPasswordApi } from '#/api/core/account';
import { getKubuddyProfileApi } from '#/api/core/user';
import { requestClient } from '#/api/request';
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
 * ⚠️ 只有「新密码 / 确认新密码」两个字段：后端
 * `POST /api/login.kubuddy.cn/v4/login-update-password` 只接**一个** query 参数
 * `password`（Base64），没有任何「当前密码」入参（原版 `LoginServiceUserInfo`
 * 也是直接按登录态改）。此前复刻端发 JSON `{currentPassword,newPassword}` ⇒
 * 后端两个字段都不认 ⇒ 恒 400「Required parameter 'password' is not present.」。
 */
const passwordForm = ref({
  newPassword: '',
  confirmPassword: '',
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

/** 时间：原版格式 `YYYY-MM-DD HH:mm:ss+08:00`。 */
function fmtTime(value?: string): string {
  return value ? dayjs(value).format('YYYY-MM-DD HH:mm:ssZ') : '-';
}

/** 日期：原版只显示到天（失效日期 2099-12-31）。 */
function fmtDate(value?: string): string {
  return value ? dayjs(value).format('YYYY-MM-DD') : '-';
}

/**
 * 「权限」tab 的数据源 = 后端 login-menu 下发的 accessRules
 * （与原版 PermissionsTab 同口径：作用域类型 / 资源分组 / 资源名称 / 授权操作）。
 */
const VERB_MAP: Record<string, string> = {
  create: '创建',
  delete: '删除',
  get: '查看',
  list: '列表',
  update: '修改',
};
const VERB_ORDER = ['查看', '列表', '创建', '修改', '删除'];

const SCOPE_MAP: Record<string, string> = {
  cluster: '集群',
  kuboard: 'KuBuddy',
  namespace: '名称空间',
};

const authorities = computed(() => {
  const rows: any[] = [];
  const rules = (menuStore.accessRules ?? []) as any[];
  for (const rule of rules) {
    const scopeType = String(rule?.scopeType ?? '');
    const scopeName = String(
      rule?.clusterName ?? rule?.namespace ?? rule?.name ?? '',
    );
    for (const r of rule?.rules ?? []) {
      const verbs = new Set<string>();
      for (const v of r?.verbs ?? []) {
        const name = VERB_MAP[String(v)];
        if (name) verbs.add(name);
      }
      rows.push({
        apiGroup: r?.apiGroup || '*',
        resource: r?.resource || '*',
        scopeName: scopeName || '-',
        scopeType: SCOPE_MAP[scopeType] ?? (scopeType || '-'),
        verbs: VERB_ORDER.filter((v) => verbs.has(v)).join('、'),
      });
    }
  }
  return rows;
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
    );
    groups.value = res?.list ?? [];
  } catch {
    groups.value = [];
  }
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
  <div v-loading="loading" class="page">
    <div class="page-head"><span class="page-title">个人信息</span></div>
    <!--
      原版（index-BvChVQpY.js）：
        <el-tabs v-model="tab" tab-position="left" type="border-card"
                  class="height-full" style="height: calc(100% - 2px)">
      ⇒ 左侧标签栏 + 卡片边框；复刻此前是默认（顶部）标签栏，结构与原版不一致。
    -->
    <el-tabs
      :model-value="tab"
      tab-position="left"
      type="border-card"
      class="height-full"
      style="height: calc(100% - 2px)"
      @tab-change="(k: any) => switchTab(k)"
    >
      <el-tab-pane label="基本信息" name="profile">
        <!-- 原版是 el-form.kb-form（label-width=150px）+ el-form-item 承载
             「基本信息 / 状态信息」两块只读字段 + 一个「编辑」入口；
             编辑仍走对话框（原版是行内切换编辑，本轮不改交互）。 -->
        <!--
          原版：每个页签的内容是**按当前 tab 条件渲染**的
          （index-BvChVQpY.js：`o.value === "profile" ? <Profile/> : ""`，其余页签同理）
          ⇒ 非激活页签的内容根本不在 DOM 里。
          复刻此前靠 Element Plus 的页签显隐把「访问密钥」表格一并渲染出来，
          于是它的分页器出现在首屏（原版没有）⇒ 对拍差异表 /profile 的 pager 行。
        -->
        <el-form
          v-if="tab === 'profile'"
          :model="profile ?? {}"
          class="kb-form profile-form"
          label-width="150px"
        >
          <div class="sec-title">基本信息</div>
          <el-form-item label="来源">
            <span>{{ sourceText }}</span>
          </el-form-item>
          <!--
            原版：「编号」只在 user.spec.source == dao 时渲染
            （index-BvChVQpY.js → Profile-1qzY5EYw.js 的 `_.value ? (编号) : ""`，
            `_` = isDao = spec.source === dao）。OIDC/Webhook 来源不显示该行。
          -->
          <el-form-item v-if="isDao" label="编号">
            <span>{{ profile?.metadata?.uid ?? '-' }}</span>
          </el-form-item>
          <el-form-item label="用户名">
            <span>{{ profile?.metadata?.name ?? '-' }}</span>
          </el-form-item>
          <el-form-item label="姓名">
            <span>{{ profile?.spec?.fullName ?? '-' }}</span>
          </el-form-item>
          <el-form-item label="Email">
            <span>{{ profile?.spec?.email }}</span>
          </el-form-item>
          <div class="form-actions">
            <el-button link type="primary" @click="editVisible = true">
              编辑
            </el-button>
          </div>

          <div class="sec-title">状态信息</div>
          <el-form-item label="状态">
            <span>{{ statusText }}</span>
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

      <!--
        原版：修改密码页签整体只在 source == dao 时存在
        （index-BvChVQpY.js：`c.user.spec.source == dao ? (modifyPassword 页签) : ""`）。
      -->
      <el-tab-pane v-if="isDao" label="修改密码" name="password">
        <el-form
          v-if="tab === 'password'"
          :model="passwordForm"
          label-width="120px"
          class="form"
        >
          <el-form-item label="新密码">
            <el-input v-model="passwordForm.newPassword" type="password" />
          </el-form-item>
          <el-form-item label="确认新密码">
            <el-input v-model="passwordForm.confirmPassword" type="password" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="changePassword">
              修改密码
            </el-button>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane v-if="showMfa" label="MFA 认证" name="mfa">
        <div v-if="tab === 'mfa'" class="form">
          <p>状态：{{ profile?.status?.mfaEnabled ? '已开启' : '未开启' }}</p>
          <div class="mfa-actions">
            <el-button type="primary" @click="router.push('/profile/mfa')">
              {{ profile?.status?.mfaEnabled ? '解绑 MFA' : '绑定 MFA' }}
            </el-button>
            <!--
              上游「重新生成恢复码」卡片只在 mfaEnabled === true 时出现
              （原版 ProfileMfa-C-WPceEI.js）⇒ 这里同样条件渲染。
            -->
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
        <el-table
          v-if="tab === 'groups'"
          :data="groups"
          empty-text="暂无数据"
          size="small"
        >
          <el-table-column label="用户组 ID" prop="kbGroupId" width="200" />
          <el-table-column label="状态" prop="status" width="120" />
          <el-table-column label="用户名称" prop="username" width="200" />
        </el-table>
      </el-tab-pane>

      <el-tab-pane label="权限信息" name="authorities">
        <el-table
          v-if="tab === 'authorities'"
          :data="authorities"
          border
          empty-text="暂无权限条目"
          size="small"
        >
          <el-table-column label="作用域类型" prop="scopeType" width="130" />
          <el-table-column label="作用域" prop="scopeName" width="180" />
          <el-table-column label="资源分组" prop="apiGroup" width="180" />
          <el-table-column label="资源名称" prop="resource" width="220" />
          <el-table-column label="授权操作" prop="verbs" />
        </el-table>
      </el-tab-pane>

      <el-tab-pane label="访问密钥" name="keySecrets">
        <!--
          访问密钥页签的内容按当前 tab 条件渲染（原版同理）⇒ 首屏不渲染它的分页器。
        -->
        <UserKeySecretTab v-if="tab === 'keySecrets'" />
      </el-tab-pane>
    </el-tabs>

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
.page-head {
  margin-bottom: 8px;
}

.page-title {
  font-size: 16px;
  font-weight: 600;
}

.sec-title {
  margin: 4px 0 8px;
  font-weight: 600;
}

/* 原版 Profile-1qzY5EYw.js：el-form.kb-form label-width=150px
   style="width:400px; padding-bottom:50px"。 */
.profile-form {
  width: 400px;
  padding-bottom: 50px;
}

/* 原版「编辑 / 取消 / 保存」按钮区靠右（class="mb20"）；本轮保留复刻的
   单「编辑」入口（对话框编辑），只对齐靠右位置。 */
.form-actions {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 20px;
}

.page {
  padding: 12px;
}

.form {
  max-width: 520px;
}

.mfa-actions {
  display: flex;
  gap: 8px;
}
</style>
