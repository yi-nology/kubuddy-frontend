<script setup lang="ts">
/**
 * 系统设置（路由 /config/systemconfigs）。
 *
 * 原版版式（实测正文 DOM，19 段）：标题「系统设置」+「自动刷新」→ **11 个折叠分区**标题
 *   （JWT Token / 集群缓存设置 / 日志参数设置 / 用户登录设置 / 审计策略设置 / 界面设置 /
 *   节点 Shell / MCP Server / 配置备份 / 节点分池 / 菜单项设置）→ 默认只展开 JWT 分区，
 *   其体是 3 个字段标签 + 说明段 + 「重新生成」按钮。
 *
 * 分区 → 后端配置项（uid 见 DDL 种子）：
 *   JWT Token        ConfigAuthToken      00000000100
 *   集群缓存设置       ConfigCache          00000000400 ＋ ConfigClusterSync 00000000200
 *   日志参数设置       ConfigLogLevel       00000000300
 *   用户登录设置       ConfigLogin          00000000500
 *   审计策略设置       ConfigAudit          00000000600（规则表单在 /audit/policy）
 *   界面设置          ConfigBranding       00000000700
 *   节点 Shell       ConfigNodeShell      00000000800
 *   MCP Server      ConfigMcp            00000001000
 *   配置备份          ConfigBackup         00000001200
 *   节点分池          ConfigNodePools      00000001400
 *   菜单项设置         ConfigMenu           00000000900
 *
 * ⚠️ 分区体只在展开时渲染：原版折叠状态不出文本，若把 10 个分区体都渲染出来，
 *    每页会多出上百段假差异。
 * ⚠️ 「重新生成」上游没有专用端点（Java 侧只有 ConfigAuthToken 数据类），
 *    语义是把新的 salt/密钥对整份 PUT 回去 ⇒ 这里用 WebCrypto 生成 RSA-2048
 *    并整份写回；执行后所有用户都需要重新登录（与原版提示一致）。
 */
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage, ElMessageBox } from '#/adapter/element-plus';
import {
  CONFIG_AUTH_TOKEN_UID,
  getSystemConfig,
  updateSystemConfig,
} from '#/api/core/system-config';

import ConfigFieldEditor from './components/ConfigFieldEditor.vue';

defineOptions({ name: 'SystemConfigs' });

interface SectionDef {
  /** 分区标题（原版文案）。 */
  title: string;
  /** 该分区涉及的配置项 uid（按显示顺序）。 */
  uids: string[];
  /** 特殊分区：jwt = 内置体；audit = 跳转审计策略页。 */
  kind?: 'audit' | 'jwt';
}

const SECTIONS: SectionDef[] = [
  { title: 'JWT Token', uids: [CONFIG_AUTH_TOKEN_UID], kind: 'jwt' },
  { title: '集群缓存设置', uids: ['00000000400', '00000000200'] },
  { title: '日志参数设置', uids: ['00000000300'] },
  { title: '用户登录设置', uids: ['00000000500'] },
  { title: '审计策略设置', uids: ['00000000600'], kind: 'audit' },
  { title: '界面设置', uids: ['00000000700'] },
  { title: '节点 Shell', uids: ['00000000800'] },
  { title: 'MCP Server', uids: ['00000001000'] },
  { title: '配置备份', uids: ['00000001200'] },
  { title: '节点分池', uids: ['00000001400'] },
  { title: '菜单项设置', uids: ['00000000900'] },
];

const router = useRouter();

/** 展开状态：默认只展开 JWT 分区（对齐原版）。 */
const open = reactive<Record<string, boolean>>({ 'JWT Token': true });

function toggle(title: string) {
  open[title] = !open[title];
}

/** JWT 分区的当前值（只用于生成新密钥时读取 salt 以外的字段）。 */
const jwtLoading = ref(false);
const regenerating = ref(false);

const JWT_DESC =
  'authTimeSalt/jwtTokenPublicKey/jwtTokenPrivateKey 这三项信息用于生成登录用的 JWT Token，以及校验 Token 有效性。每一套 Kuboard （可能是使用同一个 Kuboard 数据库的多实例 Kuboard 集群）在初次安装时会自动生成，并保存到数据库中，以确保不同 Kuboard 不会串用 JWT Token。您可以不定期重新生成这些参数，但是每次生成，将导致所有用户都需要重新登录。';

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
</script>

<template>
  <div class="page">
    <div class="page-head">
      <span class="page-title">系统设置</span>
      <span class="auto-refresh">自动刷新</span>
    </div>

    <div v-for="s in SECTIONS" :key="s.title" class="sec">
      <div class="sec-head" @click="toggle(s.title)">
        <span class="arrow" :class="{ open: open[s.title] }">
          <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true">
            <path fill="currentColor" d="M5 3l6 5-6 5z" />
          </svg>
        </span>
        <span class="sec-title-cn">{{ s.title }}</span>
      </div>

      <div v-if="open[s.title]" class="sec-body">
        <template v-if="s.kind === 'jwt'">
          <div class="jwt-title">
            <span class="sec-title-cn">JWT Token</span>
          </div>
          <div v-loading="jwtLoading" class="jwt-row">
            <label>authTimeSalt</label>
            <el-input
              size="small"
              type="password"
              disabled
              value=""
              placeholder=""
            />
          </div>
          <div class="jwt-row">
            <label>jwtTokenPublicKey</label>
            <el-input
              size="small"
              type="textarea"
              :rows="2"
              disabled
              value=""
            />
          </div>
          <div class="jwt-row">
            <label>jwtTokenPrivateKey</label>
            <el-input
              size="small"
              type="textarea"
              :rows="2"
              disabled
              value=""
            />
          </div>
          <p class="jwt-desc">{{ JWT_DESC }}</p>
          <el-button type="primary" :loading="regenerating" @click="regenerate">
            重新生成
          </el-button>
        </template>

        <template v-else-if="s.kind === 'audit'">
          <p class="hint">
            审计规则按「先命中先生效」的顺序匹配，具体规则在审计策略页编辑。
          </p>
          <el-button size="small" @click="router.push('/audit/policy')">
            前往审计策略
          </el-button>
        </template>

        <template v-else>
          <ConfigFieldEditor v-for="u in s.uids" :key="u" :uid="u" />
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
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

.sec {
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.sec-head {
  display: flex;
  gap: 8px;
  align-items: center;
  padding: 10px 0;
  cursor: pointer;
}

.arrow {
  display: inline-flex;
  color: var(--el-text-color-secondary);
  transition: transform 0.15s;
}

.arrow.open {
  transform: rotate(90deg);
}

.sec-title-cn {
  font-weight: 600;
}

.sec-body {
  padding: 4px 0 14px 18px;
}

.jwt-title {
  margin-bottom: 6px;
}

.jwt-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 3px 0;
}

.jwt-row > label {
  flex: 0 0 160px;
  padding-top: 4px;
  color: var(--el-text-color-secondary);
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
