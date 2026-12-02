<script setup lang="ts">
import type { KubuddyUserKeySecret } from '#/api/core/user-key-secret';

/**
 * 创建 / 编辑访问密钥对话框（逐字移植上游 \`KeyCreate-DfympodW.js\`）。
 *
 * 上游语义：
 *   - 标题「创建访问密钥」/「编辑访问密钥」，width 50%、top 25vh；
 *   - 字段：截止时间（el-date-picker，禁过去日期，快捷项 一周后/一个月后/三个月后/
 *     六个月后/一年后，默认 now + 90 天）＋ 说明（必填）；
 *   - 新建 body 逐字：
 *     \`{apiVersion:'auth.kuboard.cn/v4', kind:'KuboardUserAccessKey',
 *       metadata:{name:''}, spec:{description, userId, key:'', expiryDate},
 *       status:{status:'active'}}\`
 *   - 成功 toast「保存成功 <返回的 uid>」（后端 create 返回新记录 id）；
 *   - 编辑走 \`PUT /user-key-secret/{spec.key}\`（**不是** metadata.uid，
 *     后端 \`updateUserKeySecret\` 的 WHERE 用的是 \`spec.key\`）。
 *
 * ⚠️ 日期格式必须是 \`yyyy-MM-dd'T'HH:mm:ss.SSSXXX\`（见 formatKeySecretDate）。
 */
import { computed, reactive, ref, watch } from 'vue';

import { useUserStore } from '@kubuddy/stores';

import { ElMessage } from '#/adapter/element-plus';
import {
  createUserKeySecret,
  formatKeySecretDate,
  updateUserKeySecret,
} from '#/api/core/user-key-secret';

defineOptions({ name: 'KeySecretCreateDialog' });

const props = defineProps<{
  modelValue: boolean;
  /** 传入即为「编辑」模式（需要 metadata.resourceVersion / spec.key）。 */
  record?: KubuddyUserKeySecret | null;
}>();

const emit = defineEmits<{
  saved: [];
  'update:modelValue': [value: boolean];
}>();

const userStore = useUserStore();

const visible = computed({
  get: () => props.modelValue,
  set: (value: boolean) => emit('update:modelValue', value),
});

const isEdit = computed(() => Boolean(props.record?.metadata?.uid));

const DAY = 24 * 60 * 60 * 1000;

/** 默认截止时间 = now + 90 天（上游默认值）。 */
function defaultExpiry(): Date {
  return new Date(Date.now() + 90 * DAY);
}

const form = reactive<{ description: string; expiryDate: Date }>({
  description: '',
  expiryDate: defaultExpiry(),
});

const submitting = ref(false);

/** 快捷项（上游逐字：一周后 / 一个月后 / 三个月后 / 六个月后 / 一年后）。 */
const shortcuts = [
  { text: '一周后', value: () => new Date(Date.now() + 7 * DAY) },
  { text: '一个月后', value: () => new Date(Date.now() + 30 * DAY) },
  { text: '三个月后', value: () => new Date(Date.now() + 90 * DAY) },
  { text: '六个月后', value: () => new Date(Date.now() + 180 * DAY) },
  { text: '一年后', value: () => new Date(Date.now() + 365 * DAY) },
];

/** 禁选过去日期（按「今天 0 点」比较，今天可选）。 */
function disabledDate(date: Date): boolean {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return date.getTime() < today.getTime();
}

/**
 * 回灌表单。
 *
 * ⚠️ 编辑时 \`spec.expiryDate\` 是后端渲染的日期串（\`yyyy-MM-dd HH:mm:ss\` 或 ISO），
 * 直接 \`new Date(s)\` 在 Safari 上对空格分隔的形态会 NaN ⇒ 统一把空格换成 T 再解析。
 */
function hydrate() {
  if (isEdit.value) {
    form.description = props.record?.spec?.description ?? '';
    const raw = props.record?.spec?.expiryDate;
    const parsed = raw ? new Date(String(raw).replace(' ', 'T')) : null;
    form.expiryDate =
      parsed && !Number.isNaN(parsed.getTime()) ? parsed : defaultExpiry();
  } else {
    form.description = '';
    form.expiryDate = defaultExpiry();
  }
}

watch(visible, (open) => {
  if (open) {
    hydrate();
  }
});

async function submit() {
  if (!form.description.trim()) {
    ElMessage.warning('请输入说明');
    return;
  }
  submitting.value = true;
  const expiryDate = formatKeySecretDate(form.expiryDate);
  try {
    if (isEdit.value) {
      const uid = props.record?.metadata?.uid ?? '';
      // 整条回写：后端用 resourceVersion 做乐观锁，缺了会 500「数据已被其他操作修改」。
      const body: KubuddyUserKeySecret = {
        ...props.record,
        spec: {
          ...props.record?.spec,
          description: form.description,
          expiryDate,
        },
      };
      await updateUserKeySecret(uid, body);
      ElMessage.success('保存成功');
    } else {
      const body: KubuddyUserKeySecret = {
        apiVersion: 'auth.kuboard.cn/v4',
        kind: 'KuboardUserAccessKey',
        metadata: { name: '' },
        spec: {
          description: form.description,
          expiryDate,
          key: '',
          userId: String(userStore.userInfo?.userId ?? ''),
        },
        status: { status: 'active' },
      };
      const uid = await createUserKeySecret(body);
      ElMessage.success(`保存成功 ${uid}`);
    }
    visible.value = false;
    emit('saved');
  } catch (error: any) {
    ElMessage.error(error?.message ?? '保存失败');
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <el-dialog
    v-model="visible"
    :close-on-click-modal="false"
    :title="isEdit ? '编辑访问密钥' : '创建访问密钥'"
    top="25vh"
    width="50%"
  >
    <template #footer>
      <el-button @click="visible = false">取 消</el-button>
      <el-button :loading="submitting" type="primary" @click="submit">
        确 定
      </el-button>
    </template>

    <el-form label-width="110px" :model="form" @submit.prevent>
      <el-form-item label="截止时间" required>
        <el-date-picker
          v-model="form.expiryDate"
          :disabled-date="disabledDate"
          format="YYYY-MM-DD HH:mm:ss"
          placeholder="请选择访问密钥的截止时间"
          :shortcuts="shortcuts"
          type="datetime"
        />
      </el-form-item>
      <el-form-item label="说明" required>
        <el-input
          v-model="form.description"
          clearable
          maxlength="200"
          placeholder="请输入说明"
          show-word-limit
        />
      </el-form-item>
      <template v-if="isEdit">
        <el-form-item label="创建时间">
          <span class="ro">{{ record?.metadata?.createTime ?? '--' }}</span>
        </el-form-item>
        <el-form-item label="更新时间">
          <span class="ro">{{ record?.metadata?.updateTime ?? '--' }}</span>
        </el-form-item>
      </template>
    </el-form>
  </el-dialog>
</template>

<style scoped lang="scss">
.ro {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
