<script setup lang="ts">
/**
 * 个人中心。
 *
 * tab 键名沿用原版：profile / password / mfa / groups / authorities / keySecrets
 * （写入 ?tab=xxx，支持直接深链）。
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { getKuboardProfileApi } from '#/api/core/user';
import { requestClient } from '#/api/request';
import { useMenuStore } from '#/store/menu';

defineOptions({ name: 'Profile' });

const TABS = [
  { key: 'profile', label: '基本信息' },
  { key: 'password', label: '修改密码' },
  { key: 'mfa', label: 'MFA 认证' },
  { key: 'groups', label: '用户组' },
  { key: 'authorities', label: '权限' },
  { key: 'keySecrets', label: '访问密钥' },
];

const route = useRoute();
const router = useRouter();
const menuStore = useMenuStore();

const profile = ref<any>(null);
const groups = ref<any[]>([]);
const keySecrets = ref<any[]>([]);
const loading = ref(false);

const tab = computed(() => {
  const t = String(route.query.tab ?? 'profile');
  return TABS.some((x) => x.key === t) ? t : 'profile';
});

/** MFA tab 仅在管理员启用 MFA 时显示（对齐原版）。 */
const showMfa = computed(() => menuStore.enableMfa);

const passwordForm = ref({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});

const editForm = ref({ email: '', fullName: '' });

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
    profile.value = await getKuboardProfileApi();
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

async function loadKeySecrets() {
  try {
    const res: any = await requestClient.get<any>(
      '/api/login.kubuddy.cn/v4/user-key-secret',
    );
    keySecrets.value = res?.list ?? res?.data?.list ?? [];
  } catch {
    keySecrets.value = [];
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
  try {
    await requestClient.post<any>(
      '/api/login.kubuddy.cn/v4/login-update-password',
      {
        currentPassword: passwordForm.value.currentPassword,
        newPassword: passwordForm.value.newPassword,
      },
    );
    ElMessage.success('密码已更新');
    passwordForm.value = {
      confirmPassword: '',
      currentPassword: '',
      newPassword: '',
    };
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
    if (t === 'keySecrets') loadKeySecrets();
  },
  { immediate: true },
);

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-tabs :model-value="tab" @tab-change="(k: any) => switchTab(k)">
      <el-tab-pane label="基本信息" name="profile">
        <el-form :model="editForm" label-width="120px" class="form">
          <el-form-item label="用户名">
            <el-input :model-value="profile?.metadata?.name" disabled />
          </el-form-item>
          <el-form-item label="姓名">
            <el-input v-model="editForm.fullName" />
          </el-form-item>
          <el-form-item label="邮箱">
            <el-input v-model="editForm.email" />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="saveProfile">保存</el-button>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane label="修改密码" name="password">
        <el-form :model="passwordForm" label-width="120px" class="form">
          <el-form-item label="当前密码">
            <el-input v-model="passwordForm.currentPassword" type="password" />
          </el-form-item>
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
        <div class="form">
          <p>状态：{{ profile?.status?.mfaEnabled ? '已开启' : '未开启' }}</p>
          <el-button type="primary" @click="router.push('/profile/mfa')">
            {{ profile?.status?.mfaEnabled ? '解绑 MFA' : '绑定 MFA' }}
          </el-button>
        </div>
      </el-tab-pane>

      <el-tab-pane label="用户组" name="groups">
        <el-table :data="groups" empty-text="暂无数据" size="small">
          <el-table-column label="用户组 ID" prop="kbGroupId" width="200" />
          <el-table-column label="状态" prop="status" width="120" />
          <el-table-column label="用户名称" prop="username" width="200" />
        </el-table>
      </el-tab-pane>

      <el-tab-pane label="权限" name="authorities">
        <el-table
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
        <el-table :data="keySecrets" empty-text="暂无访问密钥" size="small">
          <el-table-column label="名称" prop="metadata.name" width="200" />
          <el-table-column label="状态" prop="status.status" width="140" />
          <el-table-column
            label="创建时间"
            prop="metadata.createTime"
            width="220"
          />
        </el-table>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.form {
  max-width: 520px;
}
</style>
