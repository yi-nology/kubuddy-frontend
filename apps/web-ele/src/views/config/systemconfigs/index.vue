<script setup lang="ts">
/**
 * 系统设置（路由 /config/systemconfigs）。
 *
 * 版式按原版构建产物 `js/index-CdHOpssM.js` 逐条对齐（Java Kuboard v4.3.7.1）：
 *
 *   <div class="kb-page-main">
 *     <el-tabs type="border-card" tab-position="left" v-model="activeTab"
 *              style="height: calc(100% - 2px)">
 *       <!-- listSystemConfigs() 的每一项 ⇒ 一个页签，
 *            但 uid 00000000400 / 00000000900 / 00000001100 三项不出页签 -->
 *       <el-tab-pane :name="uid" :label="t(name)" lazy>
 *         <ComponentByName :uid :name :title />   ← 本仓统一用 ConfigFieldEditor
 *       </el-tab-pane>
 *       <!-- 固定追加「菜单项设置」（name = 00000000900），体是 ConfigResourceDisable -->
 *       <el-tab-pane :name="00000000900" :label="t('ConfigResourceDisable')">
 *         <ResourceDisablePanel v-if="activeTab === 00000000900" />
 *       </el-tab-pane>
 *     </el-tabs>
 *   </div>
 *
 * ⚠️ 页签**由后端列表驱动**，不是前端硬编码常量表：
 *    顺序 = 后端 `id asc`；文案 = metadata.name → 原版 configSystemconfig i18n 的
 *    中文标签（逐字一致）。上一版把这里做成「11 个折叠分区 + 硬编码 SECTIONS」，
 *    与原版 el-tabs 不符，本次按原版重做（折叠面板形态已废弃）。
 *
 * uid → 配置项（DDL 种子；右边的名字就是后端 metadata.name）：
 *   00000000100  ConfigAuthToken         JWT Token       ← 内置体，含「重新生成」
 *   00000000200  ConfigClusterSync       集群缓存设置
 *   00000000300  ConfigLogLevel          日志参数设置
 *   00000000400  ConfigCache             系统缓存设置     ← **不出页签**（原版硬编码过滤）
 *   00000000500  ConfigLogin             用户登录设置
 *   00000000600  ConfigAudit             审计策略设置     ← 跳转 /audit/policy
 *   00000000700  ConfigBranding          界面设置
 *   00000000800  ConfigNodeShell         节点 Shell
 *   00000001000  ConfigMcp               MCP Server
 *   00000001200  ConfigBackup            配置备份
 *   00000001400  ConfigNodePools         节点分池
 *   00000000900  ConfigResourceDisable   菜单项设置       ← 只作为**固定追加**的那个页签
 *   00000001100  ConfigOidc              OIDC 登录设置    ← **不出页签**（原版硬编码过滤）
 *
 * 空态 / 失败态按原版：列表为空 → el-empty「暂无可用的系统配置项，请重试或联系管理员。」；
 * 请求失败 → el-alert type="error"「加载系统配置失败」。
 *
 * ⚠️ 「重新生成」上游没有专用端点（Java 侧只有 ConfigAuthToken 数据类），
 *    语义是把新的 salt/密钥对整份 PUT 回去 ⇒ 这里用 WebCrypto 生成 RSA-2048
 *    并整份写回；执行后所有用户都需要重新登录（与原版提示一致）。
 */
import type { SystemConfigListItem } from '#/api/core/system-config';

import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  CONFIG_AUDIT_UID,
  CONFIG_AUTH_TOKEN_UID,
  getSystemConfig,
  listSystemConfigs,
  updateSystemConfig,
} from '#/api/core/system-config';

import ConfigFieldEditor from './components/ConfigFieldEditor.vue';
import ResourceDisablePanel from './components/ResourceDisablePanel.vue';

defineOptions({ name: 'SystemConfigs' });

/** 原版 tabNames-BcqvJwwR.js 的三个常量（逐字一致）：C = 菜单项设置、a = 1100、b = 节点分池。 */
const UID_RESOURCE_DISABLE = '00000000900';
const UID_EXTRA_HIDDEN = '00000001100';
/** ConfigCache（系统缓存设置）：原版模板里**硬编码**过滤的 uid，不出页签。 */
const UID_CACHE = '00000000400';

/** MCP 端点（与站点同源；后端固定 POST /mcp，需先打开总开关）。 */
const mcpEndpoint = `${window.location.origin}/mcp`;

/** 「菜单项设置」的标签（固定追加的那个页签也用它）。 */
const MENU_LABEL = '菜单项设置';

/**
 * metadata.name → 页签中文标签，逐字取自原版 configSystemconfig i18n（zh locale）。
 *
 * 未收录的名字**原样显示 name** —— 与原版 `t(name)` 对未翻译 key 回退到 key 本身一致。
 * ConfigCache / ConfigResourceDisable 两条虽不出「列表页签」，仍列全，便于对照。
 */
const CONFIG_LABELS: Record<string, string> = {
  ConfigAudit: '审计策略设置',
  ConfigAuthToken: 'JWT Token',
  ConfigBackup: '配置备份',
  ConfigBranding: '界面设置',
  ConfigCache: '系统缓存设置',
  ConfigClusterSync: '集群缓存设置',
  ConfigLogin: '用户登录设置',
  ConfigLogLevel: '日志参数设置',
  ConfigMcp: 'MCP Server',
  ConfigNodePools: '节点分池',
  ConfigNodeShell: '节点 Shell',
  ConfigResourceDisable: MENU_LABEL,
};

/** 页签体：jwt = 内置体；audit = 跳审计策略页；menu = 菜单项设置面板；其余 = 字段编辑器。 */
type TabKind = 'audit' | 'fields' | 'jwt' | 'menu';

interface ConfigTab {
  kind: TabKind;
  /** 页签文案（原版中文标签）。 */
  label: string;
  /** 配置项 metadata.name。 */
  name: string;
  /** 配置项 metadata.uid（同时是页签 name）。 */
  uid: string;
}

const route = useRoute();
const router = useRouter();

const items = ref<SystemConfigListItem[]>([]);
/** 当前页签（uid）。 */
const activeTab = ref('');
const failed = ref(false);
const errorMessage = ref('');

function kindOf(uid: string, name: string): TabKind {
  if (uid === CONFIG_AUTH_TOKEN_UID || name === 'ConfigAuthToken') {
    return 'jwt';
  }
  if (uid === CONFIG_AUDIT_UID || name === 'ConfigAudit') {
    return 'audit';
  }
  return 'fields';
}

const tabs = computed<ConfigTab[]>(() => {
  const out: ConfigTab[] = [];
  for (const item of items.value) {
    const uid = item.metadata?.uid ?? '';
    const name = item.metadata?.name ?? '';
    if (
      !uid ||
      uid === UID_CACHE ||
      uid === UID_RESOURCE_DISABLE ||
      uid === UID_EXTRA_HIDDEN
    ) {
      continue;
    }
    out.push({
      kind: kindOf(uid, name),
      label: CONFIG_LABELS[name] ?? name,
      name,
      uid,
    });
  }
  // 原版无条件追加这一个页签（内容只在激活时渲染）。
  out.push({
    kind: 'menu',
    label: MENU_LABEL,
    name: 'ConfigResourceDisable',
    uid: UID_RESOURCE_DISABLE,
  });
  return out;
});

/** 列表是否拿到东西 —— 空态/失败态只看它（原版是 configItems.length > 0）。 */
const hasItems = computed(() => items.value.length > 0);

async function load() {
  failed.value = false;
  errorMessage.value = '';
  try {
    items.value = (await listSystemConfigs()) ?? [];
  } catch (error: any) {
    items.value = [];
    failed.value = true;
    errorMessage.value = error?.message ?? '';
  }
  // 初值：URL 的 ?tab=（合法才用）→ 否则列表第一项（对齐原版 useQueryTab 的 fallback）。
  const fromQuery = String(route.query.tab ?? '');
  activeTab.value = tabs.value.some((t) => t.uid === fromQuery)
    ? fromQuery
    : (tabs.value[0]?.uid ?? '');
}

/** 切换页签：落回 URL（刷新后仍停在同一页签）。 */
function onTabChange(name: any) {
  const uid = String(name ?? '');
  if (!uid || uid === activeTab.value) {
    return;
  }
  activeTab.value = uid;
  // 只改地址栏，不走 router：vben 按 fullPath 缓存视图，router.replace 会让本页
  // 整体重建（同一现象见 views/k8s/resourceMap/index.vue 的实测注释：query 一变就
  // 触发 onMounted → 重新取数）⇒ 切一次页签就白拉一遍列表。这里 replace 掉地址栏，
  // 语义与原版 replace 相同（不新增历史记录），刷新可落回同一页签。
  // 用 resolve().href 而不是 fullPath：href 含 base 与 hash 前缀，
  // history / hash 两种路由模式都能直接 replaceState。
  const href = router.resolve({
    path: route.path,
    query: { ...route.query, tab: uid },
  }).href;
  window.history.replaceState(window.history.state, '', href);
}

/** JWT 页签的当前值（只用于生成新密钥时读取 salt 以外的字段）。 */
const jwtLoading = ref(false);
const regenerating = ref(false);

const JWT_DESC =
  'authTimeSalt/jwtTokenPublicKey/jwtTokenPrivateKey 这三项信息用于生成登录用的 JWT Token，以及校验 Token 有效性。每一套 KuBuddy （可能是使用同一个 KuBuddy 数据库的多实例 KuBuddy 集群）在初次安装时会自动生成，并保存到数据库中，以确保不同 KuBuddy 不会串用 JWT Token。您可以不定期重新生成这些参数，但是每次生成，将导致所有用户都需要重新登录。';

function toPem(buffer: ArrayBuffer, label: string): string {
  const b64 = btoa(String.fromCodePoint(...new Uint8Array(buffer)));
  const lines = b64.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

/** 生成新的 salt + RSA 密钥对并整份写回 ConfigAuthToken。 */
async function regenerate() {
  try {
    await ElMessageBox.confirm(
      '重新生成后，所有用户都需要重新登录，确定继续？',
      '重新生成 JWT Token 参数',
      { type: 'warning' },
    );
  } catch {
    return;
  }
  regenerating.value = true;
  try {
    const pair = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair;
    const pkcs8 = await crypto.subtle.exportKey('pkcs8', pair.privateKey);
    const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
    const saltBytes = new Uint8Array(32);
    crypto.getRandomValues(saltBytes);
    const salt = btoa(String.fromCodePoint(...saltBytes));

    const res: any = await getSystemConfig<any>(CONFIG_AUTH_TOKEN_UID);
    const spec = res?.spec ?? {};
    await updateSystemConfig(CONFIG_AUTH_TOKEN_UID, {
      metadata: { uid: CONFIG_AUTH_TOKEN_UID },
      spec: {
        ...spec,
        data: {
          ...spec.data,
          authTimeSalt: salt,
          jwtTokenPrivateKey: toPem(pkcs8, 'PRIVATE KEY'),
          jwtTokenPublicKey: toPem(spki, 'PUBLIC KEY'),
        },
      },
    } as any);
    ElMessage.success('已重新生成，请重新登录');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '重新生成失败');
  } finally {
    regenerating.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div class="page">
    <div class="page-head">
      <span class="page-title">系统设置</span>
      <span class="auto-refresh">自动刷新</span>
    </div>

    <div v-if="hasItems" class="kb-page-main">
      <!-- 原版：el-tabs type=border-card tab-position=left，高度占满正文区 -->
      <el-tabs
        :model-value="activeTab"
        class="height-full"
        style="height: calc(100% - 2px)"
        tab-position="left"
        type="border-card"
        @tab-change="onTabChange"
      >
        <el-tab-pane
          v-for="t in tabs"
          :key="t.uid"
          :label="t.label"
          :lazy="t.kind !== 'menu'"
          :name="t.uid"
          class="kb-form"
        >
          <template v-if="t.kind === 'jwt'">
            <div class="jwt-title">
              <span class="sec-title-cn">JWT Token</span>
            </div>
            <!--
              标签走 el-form-item（原版 ConfigAuthToken 组件是 kb-form + el-form-item，
              20 环境实测该页 formLabels = authTimeSalt / jwtTokenPublicKey / jwtTokenPrivateKey）。
              旧实现是 div.jwt-row + <label>，指纹口径采不到。
            -->
            <el-form
              v-loading="jwtLoading"
              class="jwt-form kb-form"
              label-width="160px"
              @submit.prevent
            >
              <el-form-item label="authTimeSalt">
                <el-input
                  size="small"
                  type="password"
                  disabled
                  value=""
                  placeholder=""
                />
              </el-form-item>
              <el-form-item label="jwtTokenPublicKey">
                <el-input
                  size="small"
                  type="textarea"
                  :rows="2"
                  disabled
                  value=""
                />
              </el-form-item>
              <el-form-item label="jwtTokenPrivateKey">
                <el-input
                  size="small"
                  type="textarea"
                  :rows="2"
                  disabled
                  value=""
                />
              </el-form-item>
            </el-form>
            <p class="jwt-desc">{{ JWT_DESC }}</p>
            <el-button
              type="primary"
              :loading="regenerating"
              @click="regenerate"
            >
              重新生成
            </el-button>
          </template>

          <template v-else-if="t.kind === 'audit'">
            <!--
              原版「审计策略设置」页签**页内就有 5 个表单项**（取证：
              ConfigAudit-CK3funPk.js），规则集合则是卡片列表（在原版对应的审计策略页）。
            -->
            <ConfigFieldEditor :label="t.label" :name="t.name" :uid="t.uid" />
            <p class="hint">
              审计规则按「先命中先生效」的顺序匹配，具体规则在审计策略页编辑。
            </p>
            <el-button size="small" @click="router.push('/audit/policy')">
              前往审计策略
            </el-button>
          </template>

          <template v-else-if="t.kind === 'menu'">
            <!-- 原版也是「只在激活时渲染」（v-if activeTab === 00000000900） -->
            <ResourceDisablePanel v-if="activeTab === t.uid" />
          </template>

          <template v-else>
            <el-alert
              v-if="t.name === 'ConfigMcp'"
              class="mcp-tip"
              :closable="false"
              show-icon
              title="MCP 端点"
              type="info"
            >
              端点：<code>{{ mcpEndpoint }}</code>
              。总开关默认关闭；Agent 的写操作默认需在「Agent 变更审批」中批准。
              客户端配置片段可在「个人设置 → 访问密钥 →
              查看访问密钥」中一键复制。
            </el-alert>
            <ConfigFieldEditor :label="t.label" :name="t.name" :uid="t.uid" />
          </template>
        </el-tab-pane>
      </el-tabs>
    </div>

    <div v-else class="systemconfigs-empty">
      <el-alert
        v-if="failed"
        :closable="false"
        :description="errorMessage"
        show-icon
        title="加载系统配置失败"
        type="error"
      />
      <el-empty
        v-else
        description="暂无可用的系统配置项，请重试或联系管理员。"
      />
    </div>
  </div>
</template>

<style scoped>
.mcp-tip {
  margin-bottom: 12px;
}

.page {
  max-width: 1080px;
  padding: 12px;
}

.page-head {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 8px;
}

.page-title {
  font-size: 16px;
  font-weight: 600;
}

.auto-refresh {
  color: var(--el-text-color-secondary);
}

.systemconfigs-empty {
  padding: 24px 0;
}

.jwt-title {
  margin-bottom: 6px;
}

.sec-title-cn {
  font-weight: 600;
}

/* 标签宽度由 el-form 的 label-width=160px 承担（原版同款）。 */
.jwt-form :deep(.el-form-item) {
  margin-bottom: 8px;
}

.jwt-form :deep(.el-form-item__label) {
  font-family: monospace;
  word-break: break-all;
}

.jwt-desc {
  max-width: 860px;
  margin: 10px 0;
  line-height: 1.8;
  color: var(--el-text-color-secondary);
}

.hint {
  color: var(--el-text-color-secondary);
}
</style>
