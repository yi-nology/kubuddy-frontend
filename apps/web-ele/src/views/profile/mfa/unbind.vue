<script setup lang="ts">
/**
 * MFA 解绑页。
 *
 * 原版真相源：/assets/js/unbind-Ck6_BzNQ.js（src/views/profile/mfa/unbind.vue）
 *   —— 原版这个组件是**弹窗**（el-dialog + expose({show})），被当作路由页直接打开时
 *      对话框是关着的 ⇒ 路由页上没有任何表单（实测 formLabels=[] / 工具栏空）。
 *      原版真正能解绑的入口在 /profile 的 MFA 区块（ProfileMfa.vue 里的
 *      unbind-confirm-dialog，字段标签是「密码」）。
 *
 * 复刻本页是**独立可用的解绑页**（有真实 DELETE 请求），故保留表单，但按
 * 「当前账号是否真的绑定了 MFA」**条件渲染**：未绑定时不渲染表单与按钮
 * （与原版路由页的观感一致：没有表单、没有工具栏按钮）。
 *
 * 绑定态来源：GET /api/login.kubuddy.cn/v4/login-get-profile ⇒ status.mfaEnabled
 *   （后端 biz/service/auth.go:1241 —— status.mfaEnabled = MFASecret != nil）。
 *   复用既有 api/core/user.ts 的 getKubuddyProfileApi，不需要新接口。
 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { getKubuddyProfileApi } from '#/api/core/user';
import { requestClient } from '#/api/request';

defineOptions({ name: 'ProfileMfaUnbind' });

const router = useRouter();
const submitting = ref(false);
const currentPassword = ref('');

/**
 * 绑定态：true=已绑定（渲染表单）/ false=未绑定（不渲染表单）/ null=未知
 * （资料接口失败 ⇒ 保守按「已绑定」处理，保证解绑功能不被一次抖动挡掉）。
 */
const mfaBound = ref<boolean | null>(null);
const loading = ref(true);

async function loadBoundState() {
  loading.value = true;
  try {
    const profile = await getKubuddyProfileApi();
    mfaBound.value = profile?.status?.mfaEnabled === true;
  } catch {
    // 取不到绑定态时不拦死用户：按已绑定处理，交给后端 DELETE 兜底判定。
    mfaBound.value = true;
  } finally {
    loading.value = false;
  }
}

async function unbind() {
  submitting.value = true;
  try {
    await requestClient.delete<any>(
      '/api/login.kubuddy.cn/v4/login-mfa/enroll',
      { data: { currentPassword: currentPassword.value } },
    );
    ElMessage.success('解绑成功');
    router.push('/profile?tab=mfa');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '解绑失败');
  } finally {
    submitting.value = false;
  }
}

onMounted(loadBoundState);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <template #header>解绑 MFA</template>
      <!--
        未绑定 MFA ⇒ 不渲染表单（也无按钮）：与原版该路由页的观感一致。
      -->
      <el-alert
        v-if="mfaBound === false"
        type="info"
        show-icon
        :closable="false"
        title="当前账号未绑定 MFA，无需解绑。"
      />
      <el-form v-else class="form" label-width="140px">
        <el-form-item label="当前密码">
          <el-input
            v-model="currentPassword"
            type="password"
            placeholder="请输入当前密码以确认"
          />
        </el-form-item>
        <el-form-item>
          <el-button :loading="submitting" type="danger" @click="unbind">
            解绑
          </el-button>
          <el-button @click="router.push('/profile?tab=mfa')">取消</el-button>
        </el-form-item>
      </el-form>
    </el-card>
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
