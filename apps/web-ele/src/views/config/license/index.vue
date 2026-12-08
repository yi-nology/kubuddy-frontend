<script setup lang="ts">
/**
 * 授权文件管理（菜单路由 /config/license；原版 dist `index--HR-oBe9.js`）。
 *
 * 结构（逐层照原版）：
 *   .table-box > el-tabs(type=card, height-full, license-tabs)
 *   ├─ tab「授权文件」(name=licenses)
 *   │   ├─ 搜索表单：编号 / 授权文件名称 + 查询 + 重置        （原版来自 ProTable 的 search）
 *   │   ├─ 表头行（浅黄底 .flx-align-left）：
 *   │   │     el-button[primary] 导入离线授权文件
 *   │   │     匹配 <el-tag 主机> 的有效授权文件数： <el-tag 计数>
 *   │   │     可管理的集群数量： <el-tag 计数>
 *   │   │     el-button[small,info,plain] 了解更多 → 查看授权信息 对话框
 *   │   ├─ 表格 8 列：编号 / 授权文件名称 / 授权 Kuboard 访问地址 / 生成日期 / 到期日期 /
 *   │   │   状态 / 导入时间 / 操作（查看 + 删除，fixed right 180）
 *   │   └─ 分页：共 N 条 / 10条/页 / … / 前往 页
 *   └─ tab「我的订单」(name=orders, lazy) → 用户中心 iframe + 提示
 *
 * 后端 API：
 *   GET    /api/license.kubuddy.cn/v4/license
 *   POST   /api/license.kubuddy.cn/v4/license
 *   DELETE /api/license.kubuddy.cn/v4/license/:uid
 *   GET    /api/health.kubuddy.cn/v4/diagnostics（主机名 / 可管理集群数）
 */
import { computed, nextTick, onMounted, ref } from 'vue';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';
import { patchSortAriaLabel } from '#/utils/vxe-a11y';

defineOptions({ name: 'ConfigLicense' });

/** 用户中心地址（原版 ucUrl：/public/home?tab=orderList&KUBOARD_EMBED=kuboard-v4）。 */
const UC_BASE = 'https://uc-v3.kuboard.cn';
const ucHomeUrl = `${UC_BASE}/public/home?tab=orderList&KUBOARD_EMBED=kuboard-v4`;

const activeTab = ref('licenses');

const rows = ref<any[]>([]);
const total = ref(0);
const pageNum = ref(1);
/** 每页条数 —— 与原版一致（原版 /config/license 分页器：共 0 条 20条/页 / 档位 10·20·50·100）。 */
const pageSize = ref(20);
const loading = ref(false);
/** 表格容器（排序表头 aria 补丁的 root；原版 el-table 自带 aria-label，此为其兜底）。 */
const tableBoxRef = ref<HTMLElement | null>(null);

const keywordUid = ref('');
const keywordName = ref('');

const host = ref('');
const clusterCount = ref<null | number>(null);

const dialogVisible = ref(false);
const importContent = ref('');
const importSign = ref('');
const importing = ref(false);

const rulesVisible = ref(false);

const tableRows = computed(() => {
  const uid = keywordUid.value.trim();
  const name = keywordName.value.trim();
  return rows.value.filter((r: any) => {
    if (uid && !String(r?.metadata?.uid ?? '').includes(uid)) return false;
    if (name && !String(r?.metadata?.name ?? '').includes(name)) return false;
    return true;
  });
});

/** 授权文件里声明的访问地址是否与当前访问地址一致（原版 sameSite / differentSite）。 */
function sameSite(endpoint: any): boolean {
  if (!endpoint) return false;
  try {
    return new URL(String(endpoint)).host === location.host;
  } catch {
    return String(endpoint) === location.host;
  }
}

/** 匹配当前地址的有效授权文件数（原版 licenseCountPerSite[host]）。 */
const matchedCount = computed(
  () =>
    rows.value.filter((r: any) =>
      sameSite(r?.status?.content?.kuboardAccessEndpoint),
    ).length,
);

/** 可管理的集群数 = 3 + 授权文件数（原版 LicenseCount 的规则文案）。 */
const licensedClusterCount = computed(() => 3 + matchedCount.value);

/**
 * 服务端排序（ISSUE-138）。原版 /config/license 抓包口径：
 * sortBy = name / validUntil / createTime（+ sortOrder=asc|desc）。
 */
const sortBy = ref('');
const sortDir = ref<'' | 'asc' | 'desc'>('');
// ⚠️ el-table 的 sort-change 回的是**列的 prop 全路径**（metadata.name /
// status.content.validUntil / metadata.createTime），不是短名。
const SORT_KEYS: Record<string, string> = {
  'metadata.createTime': 'createTime',
  'metadata.name': 'name',
  'status.content.validUntil': 'validUntil',
};

function onSortChange({ order, prop }: { order: null | string; prop: string }) {
  sortBy.value = order ? (SORT_KEYS[prop] ?? '') : '';
  sortDir.value = order ? (order === 'descending' ? 'desc' : 'asc') : '';
  pageNum.value = 1;
  load();
}

async function load() {
  loading.value = true;
  try {
    const res: any = await requestClient.get<any>(
      '/api/license.kubuddy.cn/v4/license',
      {
        params: {
          pageNum: pageNum.value,
          pageSize: pageSize.value,
          sortBy: sortBy.value || undefined,
          sortOrder: sortDir.value || undefined,
        },
      },
    );
    const list = res?.list ?? res?.data?.list ?? [];
    rows.value = Array.isArray(list) ? list : [];
    total.value = res?.total ?? rows.value.length;
  } catch {
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
    // 差异 C2：表格数据渲染完成后补一次排序表头 aria。
    // 注：本页是 el-table（非 vxe），EP 2.14 表头已原生输出
    // button.caret-wrapper[aria-label="按 {列名} 排序"]；此调用对 vxe 表格生效，
    // 对 el-table 是空转兜底，保留以与其它页口径一致。
    await nextTick();
    patchSortAriaLabel(tableBoxRef.value);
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

function reset() {
  keywordUid.value = '';
  keywordName.value = '';
  pageNum.value = 1;
  load();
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
  const name = row?.metadata?.name ?? row?.metadata?.uid ?? '';
  try {
    await ElMessageBox.confirm(`确认删除授权文件「${name}」？`, '删除确认', {
      type: 'warning',
    });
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
  <div ref="tableBoxRef" v-loading="loading" class="table-box">
    <el-tabs v-model="activeTab" class="height-full license-tabs" type="card">
      <el-tab-pane label="授权文件" name="licenses">
        <!-- 原版搜索表单（ProTable search）：编号 / 授权文件名称 + 查询 + 重置 -->
        <el-form :inline="true" class="license-search" @submit.prevent>
          <el-form-item label="编号">
            <el-input
              v-model="keywordUid"
              clearable
              placeholder="请输入编号"
              @keyup.enter="load"
            />
          </el-form-item>
          <el-form-item label="授权文件名称">
            <el-input
              v-model="keywordName"
              clearable
              placeholder="请输入授权文件名称"
              @keyup.enter="load"
            />
          </el-form-item>
          <el-form-item>
            <el-button type="primary" @click="load">查询</el-button>
            <el-button @click="reset">重置</el-button>
          </el-form-item>
        </el-form>

        <!-- 表头行：导入按钮 + 授权统计 + 了解更多（原版为浅黄底 tableHeader 插槽） -->
        <div class="license-header-bar">
          <el-button
            style="margin-bottom: 0"
            type="primary"
            @click="dialogVisible = true"
          >
            导入离线授权文件
          </el-button>
          <span>匹配</span>
          <el-tag class="text-mono tag-tight">{{ host || '-' }}</el-tag>
          <span>的有效授权文件数：</span>
          <el-tag class="count-tag" type="primary">{{ matchedCount }}</el-tag>
          <span>可管理的集群数量：</span>
          <el-tag class="count-tag" type="primary">
            {{ clusterCount ?? licensedClusterCount }}
          </el-tag>
          <el-button
            plain
            size="small"
            style="margin: 0 10px"
            type="info"
            @click="rulesVisible = true"
          >
            了解更多
          </el-button>
        </div>

        <el-table
          :data="tableRows"
          border
          :sort-orders="['ascending', 'descending', null]"
          @sort-change="onSortChange"
        >
          <el-table-column label="编号" prop="metadata.uid" width="150" />
          <el-table-column
            label="授权文件名称"
            min-width="150"
            prop="metadata.name"
            sortable="custom"
          />
          <el-table-column
            label="授权 Kuboard 访问地址"
            min-width="240"
            prop="status.content.kuboardAccessEndpoint"
          >
            <template #default="{ row }">
              <div class="endpoint-cell">
                <el-tag
                  :type="
                    sameSite(row?.status?.content?.kuboardAccessEndpoint)
                      ? 'success'
                      : 'danger'
                  "
                  class="text-mono"
                >
                  {{
                    sameSite(row?.status?.content?.kuboardAccessEndpoint)
                      ? '匹配当前地址'
                      : '不匹配当前地址'
                  }}
                </el-tag>
                <span class="endpoint-text">
                  {{ row?.status?.content?.kuboardAccessEndpoint ?? '-' }}
                </span>
              </div>
            </template>
          </el-table-column>
          <el-table-column
            label="生成日期"
            prop="status.content.issueDate"
            width="120"
          />
          <el-table-column
            label="到期日期"
            prop="status.content.validUntil"
            sortable="custom"
            width="120"
          />
          <el-table-column label="状态" prop="status.status" width="120" />
          <el-table-column
            label="导入时间"
            prop="metadata.createTime"
            sortable="custom"
            width="160"
          />
          <el-table-column fixed="right" label="操作" width="180">
            <template #default="{ row }">
              <!-- 差异 C6：间距对齐原版实测 12px（原版动作是 el-button.is-link，
                   间距来自 EP 的 .el-button + .el-button；本页已是 el-button ⇒ 由 EP 自身承担）。 -->
              <div class="kb-table-action-group">
                <el-button link type="primary">查看</el-button>
                <el-button link type="danger" @click="remove(row)">
                  删除
                </el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>

        <div class="pager">
          <el-pagination
            v-model:current-page="pageNum"
            v-model:page-size="pageSize"
            :page-sizes="[10, 20, 50, 100]"
            :total="total"
            layout="total, sizes, prev, pager, next, jumper"
            @current-change="load"
            @size-change="load"
          />
        </div>
      </el-tab-pane>

      <el-tab-pane label="我的订单" lazy name="orders">
        <div class="license-orders-pane">
          <el-alert class="mb10" :closable="false" show-icon type="info">
            用户中心使用手机号登录，与 Kuboard 账号无关。
          </el-alert>
          <iframe :src="ucHomeUrl" class="uc-frame" title="我的订单"></iframe>
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- 查看授权信息（原版 LicenseCount 组件） -->
    <el-dialog v-model="rulesVisible" title="查看授权信息" width="560px">
      <div class="rules-title">授权文件使用规则：</div>
      <ul class="rules-list">
        <li>每套 Kuboard 可以免费管理三套 K8S 集群</li>
        <li>
          每超过一套，需要导入一份 Kuboard 授权文件。例如，使用 Kuboard 管理 4
          套 K8S 集群，需要 1 份授权文件； 管理 5 套 K8S 集群，需要 2
          份授权文件；以此类推。
        </li>
        <li>
          Kuboard V3 版本时，已经获得的授权文件，可以用于 Kuboard V4 版本。
        </li>
      </ul>
      <div class="rules-extra">
        <span>可管理的集群</span>
        <el-tag type="primary">
          {{ clusterCount ?? licensedClusterCount }}
        </el-tag>
      </div>
      <template #footer>
        <el-button type="primary" @click="rulesVisible = false">确定</el-button>
      </template>
    </el-dialog>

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
          <el-input v-model="importSign" placeholder="粘贴签名数据" />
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
.table-box {
  height: 100%;
  padding: 12px;
}

.license-tabs {
  height: 100%;
}

/* 原版搜索区由 ProTable 的 search:{el:'input'} 渲染为 el-form(el-form--inline)
   + .el-form-item__label（编号 / 授权文件名称），单行横排。
   保持 EP 原生 inline 排布（项目间距沿用 EP 默认 32px），仅去掉行间 18px 底距。 */
.license-search {
  margin-bottom: 12px;
}

.license-search :deep(.el-form-item) {
  margin-bottom: 0;
}

.license-header-bar {
  display: flex;
  gap: 5px;
  align-items: center;
  padding: 8px 12px;
  margin-bottom: 12px;
  background-color: var(--el-color-warning-light-9);
}

.text-mono {
  font-family: 'JetBrains Mono', Menlo, Consolas, monospace;
}

.tag-tight {
  margin: 0 -10px;
}

.count-tag {
  margin: 0 -10px;
  font-size: 14px;
  font-weight: bolder;
}

.endpoint-cell {
  display: flex;
  gap: 5px;
  align-items: center;
}

/* 差异 C6：行内动作容器。本页动作已是 el-button，间距本源就是 EP 的 12px；
   这里额外兜一层 column-gap 不改变视觉（已把组内 el-button 的 margin 清零）。 */
.kb-table-action-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  column-gap: 12px;
}

.kb-table-action-group :deep(.el-button) {
  margin-right: 0;
  margin-left: 0;
}

.endpoint-text {
  word-break: break-all;
}

.pager {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.license-orders-pane {
  padding: 12px;
}

.uc-frame {
  width: 100%;
  height: calc(100vh - 260px);
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--kb-radius-sm);
}

.mb10 {
  margin-bottom: 10px;
}

.rules-title {
  margin-bottom: 8px;
  font-weight: 600;
}

.rules-list {
  padding-left: 20px;
  margin: 0 0 16px;
  font-size: 14px;
  line-height: 1.7;
}

.rules-extra {
  display: flex;
  gap: 8px;
  align-items: center;
}
</style>
