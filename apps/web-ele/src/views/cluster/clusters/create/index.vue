<script setup lang="ts">
/** 导入 Kubernetes 集群。 */
import { ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

defineOptions({ name: 'ClusterCreate' });

const router = useRouter();
const submitting = ref(false);

const form = ref({
  apiServerSkipVerifyHostname: false,
  apiServerUrl: '',
  description: '',
  kubeConfig: '',
  timeZone: 'Asia/Shanghai',
});

async function submit() {
  if (!form.value.apiServerUrl) {
    ElMessage.warning('请填写 API Server 地址');
    return;
  }
  submitting.value = true;
  try {
    await requestClient.post<any>('/api/cluster.kuboard.cn/v4/cluster', {
      spec: {
        apiServerSkipVerifyHostname: form.value.apiServerSkipVerifyHostname,
        apiServerUrl: form.value.apiServerUrl,
        description: form.value.description,
        kubeConfig: form.value.kubeConfig,
        timeZone: form.value.timeZone,
      },
    });
    ElMessage.success('导入成功');
    router.push('/cluster/clusters');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '导入失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="page">
    <el-card shadow="never">
      <el-form :model="form" label-width="140px">
        <el-form-item label="API Server 地址">
          <el-input
            v-model="form.apiServerUrl"
            placeholder="https://10.0.0.1:6443"
          />
        </el-form-item>
        <el-form-item label="kubeconfig 内容">
          <el-input v-model="form.kubeConfig" :rows="8" type="textarea" />
        </el-form-item>
        <el-form-item label="跳过主机名校验">
          <el-switch v-model="form.apiServerSkipVerifyHostname" />
        </el-form-item>
        <el-form-item label="时区">
          <el-input v-model="form.timeZone" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="form.description" />
        </el-form-item>
        <el-form-item>
          <el-button :loading="submitting" type="primary" @click="submit">
            导入
          </el-button>
          <el-button @click="router.back()">取消</el-button>
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}
</style>
