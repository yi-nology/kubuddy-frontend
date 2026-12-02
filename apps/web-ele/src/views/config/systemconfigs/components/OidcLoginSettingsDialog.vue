<script lang="ts" setup>
/**
 * OIDC SSO 设置对话框。
 *
 * 上游真相源：
 *   - cn/kuboard/systemconfig/config/ConfigLogin.java（oidc* 字段全集）；
 *   - cn/kuboard/systemconfig/SystemConfigService.java#updateSystemConfigById
 *     （PUT 是**整体替换 spec.data**，旧值留档；ConfigLogin 的 oidcClientSecret
 *      先加密落盘，且对已带 ENC: 前缀的值幂等）；
 *   - cn/kuboard/auth/oidc/OidcLoginController.java:94（回调地址硬编码，不可配）；
 *   - 原版 bundle 的 `OidcGuide-ChPPF-Rd.js`：把
 *     `${origin}/api/anonymous.kuboard.cn/v4/oidc/callback` 与
 *     `${origin}/api/anonymous.kuboard.cn/v4/oidc/backchannel-logout`
 *     展示给管理员去 IdP 登记（前端只展示、不调用 backchannel）。
 *
 * ⚠️ 写回策略：**读整份 → 只改本表单覆盖的字段 → 整份写回**。
 *    PUT 没有字段级 merge，漏字段会回落默认值。
 * ⚠️ client_secret：GET 返回的是密文（\`ENC:\` 前缀）；本对话框**不回显**
 *    原值，留空表示「保持不变」——留空时不覆盖写回（后端加密幂等，但没必要
 *    把密文再传一遍）。
 */
import type { FormInstance } from 'element-plus';

import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import {
  CONFIG_LOGIN_UID,
  getSystemConfig,
  updateSystemConfig,
} from '#/api/core/system-config';
import { oidcBackchannelLogoutUri, oidcCallbackUri } from '#/constants/oidc';

defineOptions({ name: 'OidcLoginSettingsDialog' });

const props = defineProps<{
  /** 是否显示（v-model）。 */
  modelValue: boolean;
}>();

const emit = defineEmits<{
  /** 保存成功。 */
  saved: [];
  /** 关闭。 */
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

/** 当前浏览器地址（白名单里最常加的那一项）。 */
const currentOrigin = window.location.origin;

const loading = ref(false);
const saving = ref(false);
const formRef = ref<FormInstance>();

/** GET 回来的完整 spec.data（读改写用，避免漏字段）。 */
let rawData: Record<string, any> = {};
/** GET 回来的 spec 头（targetService / targetType / inject 原样带回）。 */
let rawSpec: Record<string, any> = {};

const form = reactive({
  acrValuesForMfa: 'mfa',
  allowedOrigins: [] as string[],
  clientId: '',
  clientSecret: '',
  displayName: 'OIDC',
  emailClaim: 'email',
  enableOidc: false,
  backchannelLogoutEnabled: false,
  fullNameClaim: 'name',
  issuerExternalUri: '',
  issuerUri: '',
  requireMfa: false,
  scopes: 'openid profile email',
  silentRefreshEnabled: true,
  silentRefreshThresholdSeconds: 300,
  trustEmail: true,
  trustIdpMfa: true,
  usernameClaim: 'preferred_username',
});

function fillFromData(data: Record<string, any>) {
  form.enableOidc = data.enableOidc === true;
  form.displayName = data.oidcDisplayName ?? 'OIDC';
  form.issuerUri = data.oidcIssuerUri ?? '';
  form.issuerExternalUri = data.oidcIssuerExternalUri ?? '';
  form.clientId = data.oidcClientId ?? '';
  form.clientSecret = '';
  form.scopes = data.oidcScopes ?? 'openid profile email';
  form.usernameClaim = data.oidcUsernameClaim ?? 'preferred_username';
  form.emailClaim = data.oidcEmailClaim ?? 'email';
  form.fullNameClaim = data.oidcFullNameClaim ?? 'name';
  form.trustEmail = data.oidcTrustEmail !== false;
  form.trustIdpMfa = data.oidcTrustIdpMfa !== false;
  form.requireMfa = data.oidcRequireMfa === true;
  form.acrValuesForMfa = data.oidcAcrValuesForMfa ?? 'mfa';
  form.allowedOrigins = Array.isArray(data.oidcAllowedOrigins)
    ? [...data.oidcAllowedOrigins]
    : [];
  form.silentRefreshEnabled = data.oidcSilentRefreshEnabled !== false;
  form.silentRefreshThresholdSeconds =
    typeof data.oidcSilentRefreshThresholdSeconds === 'number'
      ? data.oidcSilentRefreshThresholdSeconds
      : 300;
  form.backchannelLogoutEnabled = data.oidcBackchannelLogoutEnabled === true;
}

async function load() {
  loading.value = true;
  try {
    const cfg = await getSystemConfig<Record<string, any>>(CONFIG_LOGIN_UID);
    rawData = (cfg?.spec?.data ?? {}) as Record<string, any>;
    rawSpec = (cfg?.spec ?? {}) as Record<string, any>;
    fillFromData(rawData);
  } catch (error: any) {
    ElMessage.error(`读取登录配置失败：${error?.message ?? String(error)}`);
  } finally {
    loading.value = false;
  }
}

// 每次打开都重新读一遍（配置可能被别处改过）。
watch(visible, (value) => {
  if (value) {
    formRef.value?.clearValidate();
    void load();
  }
});

/** 每个白名单 origin 对应的两个待登记地址（上游 OidcGuide 的展示口径）。 */
const registrationRows = computed(() =>
  form.allowedOrigins.map((origin) => ({
    backchannel: oidcBackchannelLogoutUri(origin),
    callback: oidcCallbackUri(origin),
    origin,
  })),
);

/** 启用 OIDC 但配置不全 ⇒ 提示（不阻断，上游也允许先存后配 IdP）。 */
const warnings = computed(() => {
  const list: string[] = [];
  if (!form.enableOidc) {
    return list;
  }
  if (!form.issuerUri.trim()) {
    list.push('未填 Issuer URI：登录会直接失败（IdP 元数据拉不到）。');
  }
  if (!form.clientId.trim()) {
    list.push('未填 Client ID：令牌交换会被 IdP 拒绝。');
  }
  if (!form.clientSecret.trim()) {
    list.push('Client Secret 留空：若 IdP 侧已配置密钥，此处需重新填一次。');
  }
  if (form.allowedOrigins.length === 0) {
    list.push(
      '回调白名单为空：所有 OIDC 登录都会被拒绝（上游 oidc_allowed_origins_not_configured）。',
    );
  }
  return list;
});

/** 把当前浏览器地址加进白名单（最常见的一步）。 */
function addCurrentOrigin() {
  const origin = window.location.origin;
  if (!form.allowedOrigins.includes(origin)) {
    form.allowedOrigins.push(origin);
  }
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success('已复制');
  } catch {
    ElMessage.warning('复制失败，请手动选择文本');
  }
}

async function handleSubmit() {
  if (saving.value) {
    return;
  }
  saving.value = true;
  try {
    // 读改写：未覆盖的字段一律保留原值（PUT 是整体替换，不是字段级 merge）。
    // client_secret 留空 ⇒ 不把该键写回（保留库里那份密文）。
    const data: Record<string, any> = {
      ...rawData,
      enableOidc: form.enableOidc,
      oidcAcrValuesForMfa: form.acrValuesForMfa.trim() || 'mfa',
      oidcAllowedOrigins: [...form.allowedOrigins],
      oidcBackchannelLogoutEnabled: form.backchannelLogoutEnabled,
      oidcClientId: form.clientId.trim(),
      oidcDisplayName: form.displayName.trim() || 'OIDC',
      oidcEmailClaim: form.emailClaim.trim() || 'email',
      oidcFullNameClaim: form.fullNameClaim.trim() || 'name',
      oidcIssuerExternalUri: form.issuerExternalUri.trim(),
      oidcIssuerUri: form.issuerUri.trim(),
      oidcRequireMfa: form.requireMfa,
      oidcScopes: form.scopes.trim() || 'openid profile email',
      oidcSilentRefreshEnabled: form.silentRefreshEnabled,
      oidcSilentRefreshThresholdSeconds: form.silentRefreshThresholdSeconds,
      oidcTrustEmail: form.trustEmail,
      oidcTrustIdpMfa: form.trustIdpMfa,
      oidcUsernameClaim: form.usernameClaim.trim() || 'preferred_username',
      ...(form.clientSecret ? { oidcClientSecret: form.clientSecret } : {}),
    };

    await updateSystemConfig(CONFIG_LOGIN_UID, {
      metadata: { uid: CONFIG_LOGIN_UID },
      spec: {
        data,
        inject: rawSpec.inject === true,
        targetService: rawSpec.targetService,
        targetType: rawSpec.targetType,
      },
    });
    ElMessage.success('已保存；重开关联浏览器会话后生效');
    emit('saved');
    visible.value = false;
  } catch (error: any) {
    ElMessage.error(`保存失败：${error?.message ?? String(error)}`);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    title="OIDC SSO 设置"
    width="760"
    :close-on-click-modal="false"
  >
    <div v-loading="loading" class="oidc-form">
      <el-form ref="formRef" :model="form" label-width="165px">
        <el-divider content-position="left">启用</el-divider>
        <el-form-item label="启用 OIDC 登录">
          <el-switch v-model="form.enableOidc" data-testid="oidc-enable" />
          <span class="hint"
            >启用后登录页出现「用户来源」单选组，默认停在 OIDC</span
          >
        </el-form-item>
        <el-form-item label="提供方名称">
          <el-input
            v-model="form.displayName"
            placeholder="OIDC"
            style="width: 240px"
          />
          <span class="hint">登录按钮显示为「使用 {名称} 登录」</span>
        </el-form-item>

        <el-divider content-position="left">IdP 与客户端</el-divider>
        <el-form-item label="Issuer URI">
          <el-input
            v-model="form.issuerUri"
            placeholder="https://idp.example.com/realms/kubuddy"
            data-testid="oidc-issuer"
          />
        </el-form-item>
        <el-form-item label="外部 Issuer URI">
          <el-input
            v-model="form.issuerExternalUri"
            placeholder="浏览器侧可达的 issuer；与上者不同时填"
          />
        </el-form-item>
        <el-form-item label="Client ID">
          <el-input v-model="form.clientId" data-testid="oidc-client-id" />
        </el-form-item>
        <el-form-item label="Client Secret">
          <el-input
            v-model="form.clientSecret"
            type="password"
            show-password
            placeholder="留空表示保持不变"
            data-testid="oidc-client-secret"
          />
        </el-form-item>
        <el-form-item label="Scopes">
          <el-input v-model="form.scopes" placeholder="openid profile email" />
        </el-form-item>

        <el-divider content-position="left">Claims 映射</el-divider>
        <el-form-item label="用户名 claim">
          <el-input v-model="form.usernameClaim" style="width: 240px" />
        </el-form-item>
        <el-form-item label="email claim">
          <el-input v-model="form.emailClaim" style="width: 240px" />
        </el-form-item>
        <el-form-item label="显示名 claim">
          <el-input v-model="form.fullNameClaim" style="width: 240px" />
        </el-form-item>
        <el-form-item label="信任 email">
          <el-switch v-model="form.trustEmail" />
          <span class="hint">IdP 未验证 email 时应关闭</span>
        </el-form-item>
        <el-form-item label="信任 IdP 的 MFA">
          <el-switch v-model="form.trustIdpMfa" />
        </el-form-item>
        <el-form-item label="要求 MFA">
          <el-switch v-model="form.requireMfa" />
          <el-input
            v-model="form.acrValuesForMfa"
            style="width: 160px; margin-left: 12px"
            placeholder="mfa"
          />
        </el-form-item>

        <el-divider content-position="left">回调白名单</el-divider>
        <el-form-item label="允许的 origin">
          <div class="origins">
            <el-select
              v-model="form.allowedOrigins"
              multiple
              filterable
              allow-create
              default-first-option
              placeholder="http://10.60.226.43:30893"
              style="width: 100%"
              data-testid="oidc-origins"
            />
            <el-button link type="primary" @click="addCurrentOrigin">
              加入当前访问地址（{{ currentOrigin }}）
            </el-button>
          </div>
        </el-form-item>
        <el-form-item v-if="registrationRows.length > 0" label="到 IdP 登记">
          <div class="registrations">
            <div
              v-for="row in registrationRows"
              :key="row.origin"
              class="registration"
            >
              <div class="reg-line">
                <span class="reg-label">回调</span>
                <code>{{ row.callback }}</code>
                <el-button link type="primary" @click="copyText(row.callback)">
                  复制
                </el-button>
              </div>
              <div class="reg-line">
                <span class="reg-label">backchannel</span>
                <code>{{ row.backchannel }}</code>
                <el-button
                  link
                  type="primary"
                  @click="copyText(row.backchannel)"
                >
                  复制
                </el-button>
              </div>
            </div>
          </div>
        </el-form-item>
        <el-form-item label="启用 backchannel logout">
          <el-switch v-model="form.backchannelLogoutEnabled" />
          <span class="hint">需同时在 IdP 侧登记上面的 backchannel 地址</span>
        </el-form-item>

        <el-divider content-position="left">静默续期</el-divider>
        <el-form-item label="启用静默续期">
          <el-switch v-model="form.silentRefreshEnabled" />
          <span class="hint"
            >前端每 60s 轮询；剩余有效期不足「阈值 + 30s」才续</span
          >
        </el-form-item>
        <el-form-item label="续期阈值（秒）">
          <el-input-number
            v-model="form.silentRefreshThresholdSeconds"
            :min="30"
            :max="3600"
            :step="30"
          />
        </el-form-item>
      </el-form>

      <el-alert
        v-if="warnings.length > 0"
        type="warning"
        :closable="false"
        title="保存后 OIDC 仍不可用的原因"
      >
        <div v-for="w in warnings" :key="w">· {{ w }}</div>
      </el-alert>
    </div>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button type="primary" :loading="saving" @click="handleSubmit">
        保存
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.oidc-form {
  max-height: 62vh;
  padding-right: 8px;
  overflow-y: auto;
}

.hint {
  margin-left: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.origins {
  width: 100%;
}

.registrations {
  width: 100%;
}

.registration {
  margin-bottom: 8px;
}

.reg-line {
  display: flex;
  gap: 8px;
  align-items: center;
}

.reg-label {
  flex: 0 0 84px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.reg-line code {
  flex: 1;
  font-size: 12px;
  word-break: break-all;
}
</style>
