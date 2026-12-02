<script setup lang="ts">
/**
 * 「重置 MFA」按钮 ＋ 对话框（逐字移植上游 \`UserMfaActions-j8vD6pFx.js\`）。
 *
 * ⚠️ **这是一个既有缺陷的修复**：复刻端此前直接
 * \`resetUserMfa(uid)\`（无 body）⇒ 后端 \`resetMfa\` 要求
 * \`reason\`(@NotEmpty) ＋ \`issueRecoveryCodes\`(@NotNull)（\`auth.go:1933+\`）
 * ⇒ 恒 400「重置原因不能为空」。本组件按上游补齐这两个必填项。
 *
 * 上游语义：
 *   - 按钮「重置 MFA」type=danger link，**未绑定 MFA 的用户置灰**；
 *   - 对话框 width 500px，不可点遮罩关闭；
 *   - 内容：用户名 (uid) ＋ error alert「此操作不可撤销。用户需要重新设置 MFA。」
 *     ＋ 原因（textarea，maxlength 500，show-word-limit，必填）
 *     ＋ 复选框「同时生成临时恢复码」（默认勾选）；
 *   - 提交 \`{uid, adminResetMfaRequest:{reason, issueRecoveryCodes}}\`
 *     ⇒ 实际 body 是内层的 \`{reason, issueRecoveryCodes}\`（扁平）；
 *   - 返回里有 \`emergencyCodes\` ⇒ 就地展示可复制的「紧急恢复码」；
 *     没有 ⇒ toast「MFA 已重置成功」并关闭刷新。
 */
import { computed, reactive, ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { resetUserMfa } from '#/api/core/auth';
import { useMenuStore } from '#/store/menu';

defineOptions({ name: 'UserMfaActions' });

const props = defineProps<{
  /** 原始用户对象（KubuddyUser），需要 metadata.uid / metadata.name / status.mfaEnabled。 */
  user: any;
}>();

const emit = defineEmits<{ refresh: [] }>();

const menuStore = useMenuStore();

const visible = ref(false);
const submitting = ref(false);
const copies = ref<string[]>([]);
const copiedCode = ref('');
const copiedAll = ref(false);

const form = reactive<{ issueRecoveryCodes: boolean; reason: string }>({
  issueRecoveryCodes: true,
  reason: '',
});

/** 上游：enableMfa 才渲染，且未绑定 MFA 的用户禁用按钮。 */
const showButton = computed(() => Boolean(menuStore.enableMfa));
const buttonDisabled = computed(() => !props.user?.status?.mfaEnabled);

/** 有效提交条件：非空白 且 ≤ 500 个字符（与原版 \`trim().length>0 && length<=500\` 一致）。 */
const valid = computed(
  () => form.reason.trim().length > 0 && form.reason.length <= 500,
);

function resetState() {
  form.reason = '';
  form.issueRecoveryCodes = true;
  copies.value = [];
  copiedCode.value = '';
  copiedAll.value = false;
}

watch(visible, (open) => {
  if (!open) {
    resetState();
  }
});

async function submit() {
  if (!valid.value) {
    return;
  }
  submitting.value = true;
  try {
    const res: any = await resetUserMfa(props.user?.metadata?.uid ?? '', {
      issueRecoveryCodes: form.issueRecoveryCodes,
      reason: form.reason,
    });
    const codes = res?.emergencyCodes ?? [];
    if (Array.isArray(codes) && codes.length > 0) {
      copies.value = codes;
    } else {
      ElMessage.success('MFA 已重置成功');
      visible.value = false;
      emit('refresh');
    }
  } catch (error: any) {
    ElMessage.error(error?.message ?? '重置 MFA 失败');
  } finally {
    submitting.value = false;
  }
}

function finish() {
  visible.value = false;
  emit('refresh');
}

async function copyText(text: string) {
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
}

async function copyOne(code: string) {
  await copyText(code);
  copiedCode.value = code;
  setTimeout(() => {
    copiedCode.value = '';
  }, 2000);
}

async function copyAll() {
  await copyText(copies.value.join('\n'));
  copiedAll.value = true;
  ElMessage.success('已全部复制，请通过安全渠道转交用户');
  setTimeout(() => {
    copiedAll.value = false;
  }, 3000);
}
</script>

<template>
  <span v-if="showButton" class="mfa-actions">
    <el-button
      data-testid="reset-mfa-button"
      :disabled="buttonDisabled"
      link
      type="danger"
      @click="visible = true"
    >
      重置 MFA
    </el-button>

    <el-dialog
      v-model="visible"
      :close-on-click-modal="false"
      data-testid="reset-mfa-dialog"
      title="重置 MFA"
      width="500px"
    >
      <template #footer>
        <el-button @click="visible = false">取消</el-button>
        <el-button
          v-if="copies.length === 0"
          data-testid="reset-mfa-confirm-btn"
          :disabled="!valid || submitting"
          :loading="submitting"
          type="danger"
          @click="submit"
        >
          确认重置
        </el-button>
        <el-button v-else type="primary" @click="finish">确定</el-button>
      </template>

      <div class="body">
        <div class="user-info">
          <span class="mono">{{ user?.metadata?.name }}</span>
          <span class="secondary"> ({{ user?.metadata?.uid }})</span>
        </div>

        <el-alert
          :closable="false"
          data-testid="reset-mfa-warning"
          show-icon
          title="此操作不可撤销。用户需要重新设置 MFA。"
          type="error"
        />

        <el-form :model="form" label-width="auto" @submit.prevent>
          <el-form-item label="原因" required>
            <el-input
              v-model="form.reason"
              data-testid="reset-mfa-reason-input"
              maxlength="500"
              placeholder="请输入重置 MFA 的原因"
              :rows="3"
              show-word-limit
              type="textarea"
            />
          </el-form-item>
          <el-form-item>
            <el-checkbox v-model="form.issueRecoveryCodes">
              同时生成临时恢复码
            </el-checkbox>
          </el-form-item>
        </el-form>

        <div
          v-if="copies.length > 0"
          class="codes"
          data-testid="emergency-codes-display"
        >
          <p class="codes-title">紧急恢复码</p>
          <ul class="codes-list">
            <li v-for="code in copies" :key="code" class="code-item">
              <span class="mono">{{ code }}</span>
              <el-button
                data-testid="emergency-codes-copy-btn"
                size="small"
                @click="copyOne(code)"
              >
                {{ copiedCode === code ? '已复制' : '复制' }}
              </el-button>
            </li>
          </ul>
          <div class="copy-all">
            <el-button
              data-testid="emergency-codes-copy-all-btn"
              size="small"
              type="primary"
              @click="copyAll"
            >
              {{ copiedAll ? '已全部复制' : '全部复制' }}
            </el-button>
          </div>
        </div>
      </div>
    </el-dialog>
  </span>
</template>

<style scoped lang="scss">
.mfa-actions {
  display: inline-block;
}

.body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.user-info {
  font-size: 14px;
}

.secondary {
  color: var(--el-text-color-secondary);
}

.mono {
  font-family: var(--el-font-family-mono, monospace);
}

.codes-title {
  margin: 0 0 6px;
  font-weight: 600;
}

.codes-list {
  padding: 0;
  margin: 0;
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

.copy-all {
  display: flex;
  justify-content: flex-end;
  margin-top: 6px;
}
</style>
