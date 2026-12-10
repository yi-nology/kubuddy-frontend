<script setup lang="ts">
/**
 * 重新生成 MFA 恢复码对话框（移植上游 \`ProfileMfa-C-WPceEI.js\`）。
 *
 * 上游语义：
 *   - 触发按钮「重新生成恢复码」只在 \`mfaEnabled === true\` 时出现（父组件判）；
 *   - 标题「重新生成恢复码」，提示「请输入 6 位 TOTP 码或 16 字符现有恢复码」；
 *   - 输入框 maxlength 16，空值时确认按钮 disabled；
 *   - 请求 \`POST /login-mfa/recovery-codes/regenerate\`，body \`{authCode}\`；
 *   - 返回后列出「新恢复码」，并要求勾选「我已保存新恢复码」才能关闭。
 *
 * 后端契约（\`biz/service/login_mfa.go:280+\`）：
 *   authCode 先按 TOTP 校验，不匹配再按**现有**恢复码校验（会消费掉那一条）；
 *   未绑定 MFA ⇒ 409「MFA 未绑定」；校验不过 ⇒ 400「MFA 校验码无效」；
 *   成功后落的**始终是新生成的 10 条**恢复码（旧的作废）。
 */
import { computed, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { regenerateRecoveryCodesApi } from '#/api/core/account';

defineOptions({ name: 'RegenerateRecoveryCodesDialog' });

const props = defineProps<{ modelValue: boolean }>();

const emit = defineEmits<{
  generated: [];
  'update:modelValue': [value: boolean];
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const authCode = ref('');
const submitting = ref(false);
const codes = ref<string[]>([]);
const saved = ref(false);
const copied = ref(false);

const canSubmit = computed(() => authCode.value.trim().length > 0);

watch(visible, (open) => {
  if (open) {
    authCode.value = '';
    codes.value = [];
    saved.value = false;
    copied.value = false;
  }
});

/** 未勾选「我已保存新恢复码」时不允许关闭（上游同款强约束）。 */
function close() {
  if (codes.value.length > 0 && !saved.value) {
    ElMessage.warning('请先确认已保存新的恢复码');
    return;
  }
  visible.value = false;
}

async function submit() {
  if (!canSubmit.value) {
    return;
  }
  submitting.value = true;
  try {
    const res = await regenerateRecoveryCodesApi(authCode.value.trim());
    codes.value = res?.recoveryCodes ?? [];
    emit('generated');
    if (codes.value.length === 0) {
      ElMessage.success('恢复码已重新生成');
      visible.value = false;
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '重新生成恢复码失败');
  } finally {
    submitting.value = false;
  }
}

async function copyAll() {
  const text = codes.value.join('\n');
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  copied.value = true;
  ElMessage.success('已全部复制，请通过安全渠道保存');
  setTimeout(() => {
    copied.value = false;
  }, 3000);
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    title="重新生成恢复码"
    width="520px"
  >
    <template #footer>
      <el-button v-if="codes.length === 0" @click="close">取 消</el-button>
      <el-button v-else :disabled="!saved" type="primary" @click="close">
        完 成
      </el-button>
      <el-button
        v-if="codes.length === 0"
        :disabled="!canSubmit"
        :loading="submitting"
        type="primary"
        @click="submit"
      >
        确 定
      </el-button>
    </template>

    <template v-if="codes.length === 0">
      <el-alert
        :closable="false"
        show-icon
        title="请输入 6 位 TOTP 码或 16 字符现有恢复码"
        type="info"
      />
      <el-input
        v-model="authCode"
        class="code-input"
        maxlength="16"
        placeholder="6 位 TOTP 码 / 16 字符恢复码"
        @keyup.enter="submit"
      />
      <p class="tip">
        重新生成后，**现有 10 条恢复码立即作废**，请确保已准备好保存新的恢复码。
      </p>
    </template>

    <template v-else>
      <el-alert
        :closable="false"
        show-icon
        title="新的恢复码（旧的已作废，请立即保存）"
        type="success"
      />
      <ul class="codes">
        <li v-for="(code, index) in codes" :key="code" class="code-item">
          <span class="mono">{{ code }}</span>
          <span class="seq">#{{ index + 1 }}</span>
        </li>
      </ul>
      <div class="actions">
        <el-button size="small" type="primary" @click="copyAll">
          {{ copied ? '已复制' : '全部复制' }}
        </el-button>
      </div>
      <el-checkbox v-model="saved" class="confirm">
        我已保存新恢复码
      </el-checkbox>
    </template>
  </el-dialog>
</template>

<style scoped lang="scss">
.code-input {
  margin-top: 12px;
}

.tip {
  margin: 10px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.codes {
  columns: 2;
  padding: 0;
  margin: 12px 0;
  list-style: none;
}

.code-item {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px;
  margin-bottom: 4px;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}

.mono {
  font-family: var(--el-font-family-mono, monospace);
  font-size: 13px;
}

.seq {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.actions {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 8px;
}

.confirm {
  display: block;
}
</style>
