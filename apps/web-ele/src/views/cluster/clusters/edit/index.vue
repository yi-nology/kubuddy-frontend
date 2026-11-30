<script setup lang="ts">
/** 编辑集群信息。 */
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { getCluster } from '#/api/core/cluster';
import { requestClient } from '#/api/request';

defineOptions({ name: 'ClusterEdit' });

const route = useRoute();
const router = useRouter();
const loading = ref(false);
const submitting = ref(false);

const uid = computed(() => String(route.params.uid ?? ''));
const form = ref({
  description: '',
  timeZone: 'Asia/Shanghai',
});

async function load() {
  loading.value = true;
  try {
    const c: any = await getCluster(uid.value);
    form.value.description = c?.spec?.description ?? '';
    form.value.timeZone = c?.spec?.timeZone ?? 'Asia/Shanghai';
  } catch (error: any) {
    ElMessage.error(error?.message ?? '加载失败');
  } finally {
    loading.value = false;
  }
}

async function submit() {
  submitting.value = true;
  try {
    await requestClient.put<any>(
      `/api/cluster.kuboard.cn/v4/cluster/${encodeURIComponent(uid.value)}`,
      {
        metadata: { uid: uid.value },
        spec: {
          description: form.value.description,
          timeZone: form.value.timeZone,
        },
      },
    );
    ElMessage.success('保存成功');
    router.push(`/cluster/clusters/${uid.value}`);
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  } finally {
    submitting.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading" class="page">
    <el-card shadow="never">
      <el-form :model="form" label-width="140px">
        <el-form-item label="描述">
          <el-input v-model="form.description" />
        </el-form-item>
        <el-form-item label="时区">
          <el-input v-model="form.timeZone" />
        </el-form-item>
        <el-form-item>
          <el-button :loading="submitting" type="primary" @click="submit">
            保存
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
