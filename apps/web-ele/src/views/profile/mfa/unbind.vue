<script setup lang="ts">
/** MFA 解绑页。 */
import { ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

defineOptions({ name: 'ProfileMfaUnbind' });

const router = useRouter();
const submitting = ref(false);
const currentPassword = ref('');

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
</script>

<template>
  <div class="page">
    <el-card shadow="never">
      <template #header>解绑 MFA</template>
      <el-form class="form" label-width="140px">
        <el-form-item label="当前密码">
          <el-input v-model="currentPassword" type="password" />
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
