<script lang="ts" setup>
/**
 * 「新增镜像仓库密文」快捷对话框 —— 对齐原版容器镜像区的「新增」入口。
 *
 * 原版点击后会走共享的「创建密文」流程（kubernetes.io/dockerconfigjson），
 * 表单字段：名称 / server / username / password（可多组）。
 * 本组件把该流程收进对话框，创建后回填容器的 imagePullSecret 并刷新候选列表。
 */
import type { KvRow, RegistryCredential } from '../createForms';

import { ref, watch } from 'vue';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

import {
  buildDockerConfigSecret,
  isDns1123Subdomain,
  kvToMap,
  validateRegistryCredentials,
} from '../createForms';

const props = defineProps<{
  clusterId: string;
  modelValue: boolean;
  namespace: string;
}>();

const emit = defineEmits<{
  created: [name: string];
  'update:modelValue': [value: boolean];
}>();

const name = ref('');
const entries = ref<RegistryCredential[]>([emptyEntry()]);
const labelRows = ref<KvRow[]>([]);
const annotationRows = ref<KvRow[]>([]);
const saving = ref(false);

function emptyEntry(): RegistryCredential {
  return { password: '', server: '', username: '' };
}

function addEntry() {
  entries.value.push(emptyEntry());
}

function removeEntry(index: number) {
  if (entries.value.length <= 1) return;
  entries.value.splice(index, 1);
}

function addRow(rows: KvRow[]) {
  rows.push({ key: '', value: '' });
}

function dropRow(rows: KvRow[], index: number) {
  rows.splice(index, 1);
}

function close() {
  emit('update:modelValue', false);
}

watch(
  () => props.modelValue,
  (open) => {
    if (open) {
      name.value = '';
      entries.value = [emptyEntry()];
      labelRows.value = [];
      annotationRows.value = [];
    }
  },
);

async function submit() {
  const secretName = name.value.trim();
  if (!secretName) {
    ElMessage.warning('请填写密文名称');
    return;
  }
  if (!isDns1123Subdomain(secretName)) {
    ElMessage.warning(
      '密文名称需符合 DNS-1123（小写字母/数字/中划线/点，长度 ≤ 253）',
    );
    return;
  }
  const error = validateRegistryCredentials(entries.value);
  if (error) {
    ElMessage.warning(error);
    return;
  }
  if (!props.clusterId || !props.namespace) {
    ElMessage.warning('缺少集群或名称空间');
    return;
  }
  saving.value = true;
  try {
    await requestClient.post<any>(
      `/k8s-api/${props.clusterId}/api/v1/namespaces/${props.namespace}/secrets`,
      buildDockerConfigSecret(
        secretName,
        props.namespace,
        entries.value,
        kvToMap(labelRows.value),
        kvToMap(annotationRows.value),
      ),
    );
    ElMessage.success('创建成功');
    emit('created', secretName);
    close();
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '创建失败');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <el-dialog
    :model-value="modelValue"
    :close-on-click-modal="false"
    title="创建密文"
    width="640px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <el-form label-position="left" label-width="96px">
      <el-form-item label="名称空间">
        <span class="wcf-mono">{{ namespace }}</span>
      </el-form-item>
      <el-form-item label="名称" required>
        <el-input
          v-model="name"
          class="wcf-mono-input"
          placeholder="密文名称"
        />
      </el-form-item>
      <el-form-item label="类型">
        <span class="wcf-mono">kubernetes.io/dockerconfigjson</span>
      </el-form-item>
      <el-form-item
        v-for="(entry, index) in entries"
        :key="index"
        :label="index === 0 ? '镜像仓库' : ''"
      >
        <div class="registry-row">
          <el-input
            v-model="entry.server"
            placeholder="server（如 registry.example.com:5000）"
          />
          <el-input v-model="entry.username" placeholder="username" />
          <el-input
            v-model="entry.password"
            placeholder="password"
            show-password
            type="password"
          />
          <el-button
            text
            :disabled="entries.length <= 1"
            @click="removeEntry(index)"
          >
            删除
          </el-button>
        </div>
      </el-form-item>
      <el-form-item>
        <el-button text type="primary" @click="addEntry">新增</el-button>
      </el-form-item>
      <el-form-item label="标签">
        <div class="kv-rows">
          <div v-for="(row, index) in labelRows" :key="index" class="kv-row">
            <el-input v-model="row.key" placeholder="key" />
            <el-input v-model="row.value" placeholder="value" />
            <el-button text @click="dropRow(labelRows, index)">删除</el-button>
          </div>
          <el-button text @click="addRow(labelRows)">新增</el-button>
        </div>
      </el-form-item>
      <el-form-item label="注解">
        <div class="kv-rows">
          <div
            v-for="(row, index) in annotationRows"
            :key="index"
            class="kv-row"
          >
            <el-input v-model="row.key" placeholder="key" />
            <el-input v-model="row.value" placeholder="value" />
            <el-button text @click="dropRow(annotationRows, index)">
              删除
            </el-button>
          </div>
          <el-button text @click="addRow(annotationRows)">新增</el-button>
        </div>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="close">取消</el-button>
      <el-button :loading="saving" type="primary" @click="submit">
        确认
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.kv-rows {
  display: flex;
  width: 100%;
  flex-direction: column;
  gap: 8px;
}

.kv-row {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 8px;
  align-items: center;
}

.registry-row {
  display: grid;
  grid-template-columns: 1.4fr 1fr 1fr auto;
  gap: 8px;
  width: 100%;
  align-items: center;
}
</style>
