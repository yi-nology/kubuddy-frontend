<script setup lang="ts">
/**
 * 配置备份（路由 /config/backup）。
 *
 * 上游真相源：
 *   - cn/kuboard/backup/BackupController.java（GET 导出 / POST 导入）；
 *   - KubuddyConfigSnapshot：metadata.sections / options / excludedSecrets，
 *     spec 下按 section 各存一份数据；
 *   - 导入请求体 {snapshot, mode, dryRun, overwrite}：
 *     **差异预检 = dryRun:true**，落库 = dryRun:false。
 *
 * 原版版式（实测正文 DOM，45 段）：说明块 → 导出配置快照（上次导出 / 包含内容 /
 *   敏感信息 / 导出格式 / 导出按钮）→ 导入配置快照（选择文件 / 差异预检结果）。
 *
 * ⚠️ 原版把「静音备份提醒」放在铃铛通知里，不在本页 —— 本页不再渲染提醒卡片，
 *    静音入口改挂到顶栏通知（KubuddyNotice）。
 */
import { computed, onMounted, ref } from 'vue';

import dayjs from 'dayjs';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';
import { parseSnapshotText, toYaml } from '#/utils/yaml-lite';

defineOptions({ name: 'ConfigBackup' });

/** 包含内容：（文案, sections 取值）—— 顺序与文案对齐原版。 */
const SECTION_ITEMS: { label: string; value: string }[] = [
  { label: '角色与授权规则', value: 'roles' },
  { label: '用户组', value: 'groups' },
  { label: '用户组与角色绑定', value: 'groupRoles' },
  { label: '用户与用户组绑定', value: 'userGroups' },
  { label: '系统配置', value: 'systemConfigs' },
  { label: '用户', value: 'users' },
  { label: '集群', value: 'clusters' },
  { label: 'Helm 仓库', value: 'helmRepos' },
  { label: 'License', value: 'licenses' },
  // 后端合法 section 常量是 keySecrets（backupSectionKeySecrets，见 biz/service/backup.go），
  // userKeySecrets 会被后端静默丢弃 ⇒ 用户 AK-SK 永远导不出。
  { label: '用户 AK-SK', value: 'keySecrets' },
];

/** 敏感信息：（文案, 导出 query 开关）。 */
const SENSITIVE_ITEMS: { key: string; label: string }[] = [
  { key: 'includeMfa', label: 'MFA 绑定信息' },
  { key: 'includeClusterSecret', label: '集群访问凭据' },
  { key: 'includeHelmPassword', label: 'Helm 仓库密码' },
];

const loading = ref(false);
const exporting = ref(false);
const importing = ref(false);
const prechecking = ref(false);

const lastExport = ref('');
const format = ref<'json' | 'yaml'>('json');

const sections = ref<string[]>(SECTION_ITEMS.map((s) => s.value));
const sensitive = ref<string[]>([]);

/** 导出的快照（导出后同时用于「上次导出」展示）。 */
const exportedSnapshot = ref<any>(null);

const fileName = ref('');
const snapshot = ref<any>(null);
const precheck = ref<any>(null);
const imported = ref<any>(null);

async function loadStatus() {
  try {
    const res: any = await requestClient.get<any>(
      '/api/login.kubuddy.cn/v4/login-backup-reminder/status',
    );
    const t = res?.lastExportTime;
    lastExport.value = t
      ? `${dayjs(t).format('YYYY-MM-DD HH:mm:ssZ')}（${res?.daysSinceLastExport ?? 0} 天前）`
      : '从未导出过配置快照';
  } catch {
    lastExport.value = '';
  }
}

async function onExport() {
  exporting.value = true;
  try {
    const params: Record<string, any> = { sections: sections.value.join(',') };
    for (const s of SENSITIVE_ITEMS)
      params[s.key] = sensitive.value.includes(s.key);
    const res: any = await requestClient.get<any>(
      '/api/config.kuboard.cn/v4/backup',
      { params },
    );
    exportedSnapshot.value = res;
    const text =
      format.value === 'yaml' ? toYaml(res) : JSON.stringify(res, null, 2);
    const stamp = dayjs().format('YYYYMMDD-HHmmss');
    const blob = new Blob([text], {
      type: format.value === 'yaml' ? 'application/yaml' : 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kuboard-config-snapshot-${stamp}.${format.value}`;
    a.click();
    URL.revokeObjectURL(url);
    ElMessage.success('配置快照已导出');
    await loadStatus();
  } catch (error: any) {
    ElMessage.error(error?.message ?? '导出失败');
  } finally {
    exporting.value = false;
  }
}

const fileInput = ref<HTMLInputElement>();

function pickFile() {
  fileInput.value?.click();
}

async function onFile(evt: Event) {
  const file = (evt.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    // 原版支持 .json/.yaml/.yml（Oe()）：先 JSON.parse，失败回退 YAML，校验根节点为对象。
    snapshot.value = parseSnapshotText(await file.text());
    fileName.value = file.name;
    precheck.value = null;
    imported.value = null;
  } catch (error: any) {
    snapshot.value = null;
    fileName.value = '';
    ElMessage.error(`快照文件解析失败：${error?.message ?? error}`);
  } finally {
    (evt.target as HTMLInputElement).value = '';
  }
}

async function runPrecheck() {
  if (!snapshot.value) {
    ElMessage.warning('请先执行差异预检');
    return;
  }
  prechecking.value = true;
  try {
    precheck.value = await requestClient.post<any>(
      '/api/config.kuboard.cn/v4/backup',
      {
        snapshot: snapshot.value,
        mode: 'merge',
        dryRun: true,
        overwrite: false,
      },
    );
  } catch (error: any) {
    ElMessage.error(error?.message ?? '差异预检失败');
  } finally {
    prechecking.value = false;
  }
}

async function runImport() {
  if (!precheck.value) {
    ElMessage.warning('请先执行差异预检');
    return;
  }
  importing.value = true;
  try {
    imported.value = await requestClient.post<any>(
      '/api/config.kuboard.cn/v4/backup',
      {
        snapshot: snapshot.value,
        mode: 'merge',
        dryRun: false,
        overwrite: false,
      },
    );
    ElMessage.success('配置快照已导入');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '导入失败');
  } finally {
    importing.value = false;
  }
}

/**
 * 差异项 action 的中文映射。
 *
 * 后端 importDiffItemOut = {section, key, action, reason}，action 取值
 * create / update / unchanged / conflict / skipped / delete（biz/service/backup.go）。
 */
const ACTION_LABELS: Record<string, string> = {
  conflict: '冲突',
  create: '新增',
  delete: '删除',
  skipped: '跳过',
  unchanged: '不变',
  update: '覆盖',
};

function actionLabel(action: any): string {
  const key = String(action ?? '');
  return ACTION_LABELS[key] ?? key;
}

const precheckItems = computed<any[]>(() => precheck.value?.items ?? []);
const hasPrecheck = computed(() => !!precheck.value);

onMounted(async () => {
  loading.value = true;
  await loadStatus();
  loading.value = false;
});
</script>

<template>
  <!-- class="config-backup-page"：本页表单在原版**不在** .kb-form 作用域内 ⇒ 标签无冒号（见 global.css 例外规则）。 -->
  <div v-loading="loading" class="page config-backup-page">
    <div class="page-head"><span class="page-title">配置备份</span></div>

    <el-card shadow="never" class="mt">
      <div class="card-title">配置备份用来做什么</div>
      <p>
        KuBuddy 的用户、角色、授权规则、系统配置、集群接入信息、Helm 仓库和
        License 都保存在数据库中。这套配置一旦丢失或误改，重建成本很高 ——
        权限体系要重新梳理，集群要重新接入，用户要重新分配角色。
      </p>
      <p>
        需要说明的是：这份快照包含的是「KuBuddy 如何接入 K8s
        集群」的信息（集群地址、接入凭据等），并不包含集群内的业务资源（工作负载、Service、Pod
        等）—— 集群里的资源由集群自身存储与备份，这里备份的是 KuBuddy
        平台配置本身。
      </p>
      <p>这里可以把上述配置整体导出成一个快照文件，在需要时原样导入还原：</p>
      <div class="point">
        <span class="p-title">换机 / 迁移</span><span class="p-sep">：</span
        ><span class="p-desc"
          >在新部署上导入快照，权限体系与系统配置一次性还原</span
        >
      </div>
      <div class="point">
        <span class="p-title">误操作回滚</span><span class="p-sep">：</span
        ><span class="p-desc"
          >改坏权限或系统配置前先导出一份，出问题立刻导回</span
        >
      </div>
      <div class="point">
        <span class="p-title">定期留档</span><span class="p-sep">：</span
        ><span class="p-desc"
          >按周 / 按月导出一份存进内网或 Git，作为最后的保险</span
        >
      </div>
      <span class="advice">
        建议至少每完成一次较大的权限调整（新增角色、调整授权范围、接入新集群）就导出一次，并保留最近几份快照。
      </span>
    </el-card>

    <el-card shadow="never" class="mt">
      <div class="card-title">导出配置快照</div>
      <!--
        原版版式（产物 index-p0dlnnbI.js 反查）：
          · 说明是 <el-alert type="info" :closable="false" show-icon class="mb10" />，不是纯文本；
          · 表单是 <el-form label-width="140px" label-position="left">，
            每项用 <el-form-item label="...">（不是自定义 span/label，对齐方式不同）；
          · 导出按钮也包在无 label 的 <el-form-item> 里，与上方内容列左对齐。
      -->
      <el-alert
        class="mb10"
        :closable="false"
        show-icon
        title="把角色与授权规则、用户组、用户、系统配置、集群、Helm 仓库、License 打包成一份可读可 diff 的文件。"
        type="info"
      />
      <el-form label-position="left" label-width="140px">
        <el-form-item label="上次导出">
          <span class="last-export">{{ lastExport }}</span>
        </el-form-item>
        <el-form-item label="包含内容">
          <el-checkbox-group v-model="sections">
            <el-checkbox
              v-for="s in SECTION_ITEMS"
              :key="s.value"
              :value="s.value"
            >
              {{ s.label }}
            </el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <el-form-item label="敏感信息">
          <el-checkbox-group v-model="sensitive">
            <el-checkbox
              v-for="s in SENSITIVE_ITEMS"
              :key="s.key"
              :value="s.key"
            >
              {{ s.label }}
            </el-checkbox>
          </el-checkbox-group>
        </el-form-item>
        <el-form-item label="导出格式">
          <el-radio-group v-model="format">
            <el-radio value="json">JSON</el-radio>
            <el-radio value="yaml">YAML</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :loading="exporting" @click="onExport">
            导出配置快照
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card shadow="never" class="mt">
      <div class="card-title">导入配置快照</div>
      <el-alert
        class="mb10"
        :closable="false"
        show-icon
        title="选择一份配置快照文件。导入前会先做差异预检，确认无误后再落库。"
        type="info"
      />
      <el-form label-position="left" label-width="140px">
        <el-form-item :label="fileName ? '重新选择文件' : '选择文件'">
          <div class="file-row">
            <el-button @click="pickFile">
              {{ fileName ? '重新选择文件' : '选择文件' }}
            </el-button>
            <span v-if="fileName" class="file-name">{{ fileName }}</span>
            <input
              ref="fileInput"
              type="file"
              accept=".json,.yaml,.yml"
              hidden
              @change="onFile"
            />
            <el-button
              v-if="snapshot"
              size="small"
              :loading="prechecking"
              @click="runPrecheck"
            >
              差异预检
            </el-button>
            <el-button
              v-if="hasPrecheck"
              type="primary"
              size="small"
              :loading="importing"
              @click="runImport"
            >
              执行导入
            </el-button>
          </div>
        </el-form-item>
      </el-form>

      <div class="block-title">差异预检结果</div>
      <template v-if="!hasPrecheck">
        <p class="muted">尚无预检结果</p>
        <p class="muted">
          选择快照文件后点击「差异预检」，这里会列出逐条差异。
        </p>
      </template>
      <template v-else>
        <p class="muted">
          差异预检完成，共 {{ precheckItems.length }} 条（新增
          {{ precheck?.summary?.created ?? 0 }} / 覆盖
          {{ precheck?.summary?.updated ?? 0 }} / 跳过
          {{ precheck?.summary?.skipped ?? 0 }} / 冲突
          {{ precheck?.summary?.conflicts ?? 0 }}）
        </p>
        <el-table :data="precheckItems" size="small" border max-height="420">
          <el-table-column prop="section" label="分区" width="150" />
          <el-table-column prop="key" label="对象" min-width="240" />
          <el-table-column label="变更" width="100">
            <template #default="{ row }">
              {{ actionLabel(row?.action) }}
            </template>
          </el-table-column>
          <el-table-column prop="reason" label="说明" min-width="200" />
        </el-table>
        <p v-if="imported" class="muted">
          已导入：新增 {{ imported?.summary?.created ?? 0 }} 条 / 覆盖
          {{ imported?.summary?.updated ?? 0 }} 条 / 跳过
          {{ imported?.summary?.skipped ?? 0 }} 条 / 冲突
          {{ imported?.summary?.conflicts ?? 0 }} 条
        </p>
      </template>
    </el-card>
  </div>
</template>

<style scoped>
.page {
  padding: 12px;
}

.mt {
  margin-top: 12px;
}

.mt-sm {
  margin-top: 10px;
}

.page-title {
  font-size: 16px;
  font-weight: 600;
}

.card-title {
  margin-bottom: 8px;
  font-size: 14px;
  font-weight: 600;
}

p {
  margin: 6px 0;
  line-height: 1.8;
}

.point {
  line-height: 1.9;
}

.p-title {
  font-weight: 600;
}

.advice {
  display: inline-block;
  margin-top: 8px;
  color: var(--el-text-color-secondary);
}

.mb10 {
  margin-bottom: 10px;
}

.last-export {
  color: var(--el-text-color-regular);
}

.block-title {
  display: block;
  margin: 12px 0 6px;
  font-weight: 600;
}

.file-row {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 10px 0;
}

.file-name {
  color: var(--el-text-color-secondary);
}

.muted {
  color: var(--el-text-color-secondary);
}
</style>
