<script setup lang="ts">
/**
 * MFA 绑定页。
 *
 * 语义沿用原版：先 GET /login-mfa/enroll 取绑定信息；
 * 后端 412（管理员未启用 MFA）⇒ 提示并回个人中心。
 */
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

defineOptions({ name: 'ProfileMfa' });

const router = useRouter();
const loading = ref(false);
const submitting = ref(false);
const enroll = ref<any>(null);
const totpCode = ref('');
const currentPassword = ref('');

async function load() {
  loading.value = true;
  try {
    enroll.value = await requestClient.get<any>(
      '/api/login.kubuddy.cn/v4/login-mfa/enroll',
    );
  } catch (error: any) {
    if (error?.code === 412) {
      ElMessage.error('管理员未启用 MFA。');
      router.push('/profile');
      return;
    }
    ElMessage.error(error?.message ?? '获取 MFA 绑定信息失败');
  } finally {
    loading.value = false;
  }
}

async function bind() {
  submitting.value = true;
  try {
    await requestClient.post<any>('/api/login.kubuddy.cn/v4/login-mfa/enroll', {
      currentPassword: currentPassword.value,
      totpCode: totpCode.value,
    });
    ElMessage.success('MFA 绑定成功');
    router.push('/profile?tab=mfa');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '绑定失败');
  } finally {
    submitting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <template #header>绑定 MFA</template>
      <div v-if="enroll">
        <el-descriptions :column="1" border>
          <el-descriptions-item label="密钥">
            <code class="secret">{{
              enroll.secret ?? enroll.secretKey ?? '-'
            }}</code>
          </el-descriptions-item>
          <el-descriptions-item label="otpauth">
            <code class="secret">{{
              enroll.otpAuthUrl ?? enroll.url ?? '-'
            }}</code>
          </el-descriptions-item>
        </el-descriptions>
        <el-form class="form" label-width="140px">
          <el-form-item label="当前密码">
            <el-input v-model="currentPassword" type="password" />
          </el-form-item>
          <el-form-item label="TOTP 验证码">
            <el-input v-model="totpCode" placeholder="6 位验证码" />
          </el-form-item>
          <el-form-item>
            <el-button :loading="submitting" type="primary" @click="bind">
              绑定
            </el-button>
          </el-form-item>
        </el-form>
      </div>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.form {
  max-width: 520px;
  margin-top: 16px;
}

.secret {
  font-family: monospace;
  font-size: 12px;
  word-break: break-all;
}
</style>
