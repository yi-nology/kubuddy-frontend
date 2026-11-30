<script setup lang="ts">
/**
 * 授权文件管理（菜单路由 /config/license，后端 component /config/license/index）。
 *
 * 后端 API：
 *   GET    /api/license.kubuddy.cn/v4/license?pageNum&pageSize   列表
 *   GET    /api/license.kubuddy.cn/v4/license/:uid                详情
 *   POST   /api/license.kubuddy.cn/v4/license                     导入（body: { spec: { content, signData } }）
 *   DELETE /api/license.kubuddy.cn/v4/license/:uid                删除
 *   GET    /api/health.kubuddy.cn/v4/diagnostics                   授权数量 / 可管理集群数
 */
import { onMounted, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

defineOptions({ name: 'ConfigLicense' });

const rows = ref<any[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(20);
const loading = ref(false);
const keyword = ref('');

const host = ref('');
const clusterCount = ref<null | number>(null);
const validCount = ref(0);

const dialogVisible = ref(false);
const importContent = ref('');
const importSign = ref('');
const importing = ref(false);

async function load() {
  loading.value = true;
  try {
    const res: any = await requestClient.get<any>(
      '/api/license.kubuddy.cn/v4/license',
      { params: { pageNum: pageNum.value, pageSize: pageSize.value } },
    );
    const list = res?.list ?? res?.data?.list ?? [];
    rows.value = Array.isArray(list) ? list : [];
    total.value = res?.total ?? rows.value.length;
    const kw = keyword.value.trim();
    if (kw) {
      rows.value = rows.value.filter(
        (r: any) =>
          String(r?.metadata?.name ?? '').includes(kw) ||
          String(r?.metadata?.uid ?? '').includes(kw),
      );
    }
    validCount.value = rows.value.filter(
      (r: any) => r?.status?.status === 'valid' || r?.status?.content,
    ).length;
  } catch {
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

async function loadDiagnostics() {
  try {
    const diag: any = await requestClient.get<any>(
      '/api/health.kubuddy.cn/v4/diagnostics',
    );
    host.value = diag?.proxy?.host ?? location.host;
    const c = diag?.license?.clusterCount;
    clusterCount.value = typeof c === 'number' ? c : null;
  } catch {
    host.value = location.host;
    clusterCount.value = null;
  }
}

async function importLicense() {
  if (!importContent.value.trim()) {
    ElMessage.warning('请粘贴授权文件内容');
    return;
  }
  importing.value = true;
  try {
    await requestClient.post<any>('/api/license.kubuddy.cn/v4/license', {
      spec: {
        content: importContent.value.trim(),
        signData: importSign.value.trim(),
      },
    });
    ElMessage.success('导入成功');
    dialogVisible.value = false;
    importContent.value = '';
    importSign.value = '';
    load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '导入失败');
  } finally {
    importing.value = false;
  }
}

async function remove(row: any) {
  try {
    await ElMessageBox.confirm(
      `确认删除授权文件「${row?.metadata?.name ?? row?.metadata?.uid}」？`,
      '删除确认',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await requestClient.delete<any>(
      `/api/license.kubuddy.cn/v4/license/${encodeURIComponent(row?.metadata?.uid ?? '')}`,
    );
    ElMessage.success('已删除');
    load();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '删除失败');
  }
}

onMounted(() => {
  load();
  loadDiagnostics();
});
</script>

<template>
  <div v-loading="loading" class="page">
    <div class="toolbar">
      <el-input
        v-model="keyword"
        class="w-64"
        clearable
        placeholder="编号 / 授权文件名称"
        @keyup.enter="load"
      />
      <el-button type="primary" @click="load">查询</el-button>
      <el-button
        @click="
          keyword = '';
          load();
        "
      >
        重置
      </el-button>
      <el-button type="success" @click="dialogVisible = true">
        导入离线授权文件
      </el-button>
    </div>

    <el-descriptions :column="3" border class="mb-4">
      <el-descriptions-item label="访问地址">
        {{ host || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="有效授权文件数">
        {{ validCount }}
      </el-descriptions-item>
      <el-descriptions-item label="可管理的集群数量">
        {{ clusterCount ?? '-' }}
      </el-descriptions-item>
    </el-descriptions>

    <el-table :data="rows" border empty-text="暂无授权文件">
      <el-table-column label="编号" prop="metadata.uid" width="220" />
      <el-table-column label="授权文件名称" prop="metadata.name" width="240" />
      <el-table-column
        label="生成日期"
        prop="status.content.generatedAt"
        width="180"
      />
      <el-table-column
        label="到期日期"
        prop="status.content.validUntil"
        width="180"
      />
      <el-table-column label="状态" prop="status.status" width="120" />
      <el-table-column
        label="导入时间"
        prop="metadata.createTime"
        width="200"
      />
      <el-table-column label="操作" width="110">
        <template #default="{ row }">
          <el-button link type="danger" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="pager">
      <span>共 {{ total }} 条</span>
      <el-pagination
        v-model:current-page="pageNum"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50, 100]"
        :total="total"
        layout="sizes, prev, pager, next"
        @current-change="load"
        @size-change="load"
      />
    </div>

    <el-dialog v-model="dialogVisible" title="导入离线授权文件" width="620px">
      <el-form label-width="90px">
        <el-form-item label="授权内容">
          <el-input
            v-model="importContent"
            :rows="10"
            placeholder="粘贴授权文件内容"
            type="textarea"
          />
        </el-form-item>
        <el-form-item label="签名数据">
          <el-input
            v-model="importSign"
            placeholder="（可选）授权文件签名数据"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button :loading="importing" type="primary" @click="importLicense">
          导入
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.toolbar {
  display: flex;
  gap: 8px;
  align-items: center;
  margin-bottom: 12px;
}

.mb-4 {
  margin-bottom: 16px;
}

.pager {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: flex-end;
  margin-top: 12px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
