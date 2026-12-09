<script setup lang="ts">
import type { UploadFile } from 'element-plus';

import { computed, ref, watch } from 'vue';

/**
 * Pod 容器内文件下载 / 上传对话框。
 *
 * 覆盖上游 4 条端点：
 *   GET  /k8s-download/{clusterId}/api/v1/namespaces/{ns}/pods/{pod}/files
 *   HEAD /k8s-download/... （预检，空动作）
 *   POST /k8s-upload/...
 *   HEAD /k8s-upload/... （预检，空动作）
 *
 * 原版对应 chunk：Download-C1mfkNNi.js / Upload-C_CKXgW7.js。
 * 上游把「下载」做成浏览器原生下载（进度在浏览器下载面板），「上传」在
 * 面板里显示写入字节数；这里同样只做一件事：把请求发对，把结果如实显示。
 */
import { ElMessage } from '#/adapter/element-plus';
import {
  downloadPodFile,
  probePodFileDownload,
  probePodFileUpload,
  saveBlobAs,
  uploadPodFile,
} from '#/api/core/k8s-files';

defineOptions({ name: 'PodFilesDialog' });

const props = defineProps<{
  clusterId: string;
  /** 可选的容器名清单（留空则后端取 Pod 的第一个容器）。 */
  containers?: string[];
  /** 打开时预选的容器（原版容器级「文件浏览器」入口会带容器）。 */
  initialContainer?: string;
  modelValue: boolean;
  namespace: string;
  podName: string;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit('update:modelValue', v),
});

/** 选中的容器（空串 = 不指定）。 */
const container = ref('');
/** 下载目标（容器内绝对路径）。 */
const downloadPath = ref('');
const downloading = ref(false);
/** 上传目标（容器内绝对路径，含文件名）。 */
const uploadTarget = ref('');
const picked = ref<File | null>(null);
const uploading = ref(false);
/** 预检结论（HEAD 的返回只用来判断链路通不通）。 */
const probeText = ref('');
const probing = ref(false);

watch(visible, (open) => {
  if (open) {
    probeText.value = '';
    // 原版的容器级入口会带上容器名 ⇒ 打开即选中该容器。
    container.value = props.initialContainer ?? '';
  }
});

/** 拼 query：容器名只在选中时带上。 */
function containerQuery() {
  return container.value ? { container: container.value } : {};
}

async function onProbe(kind: 'download' | 'upload') {
  probing.value = true;
  probeText.value = '';
  try {
    const base = {
      clusterId: props.clusterId,
      namespace: props.namespace,
      pod: props.podName,
    };
    if (kind === 'download') {
      await probePodFileDownload(base);
      probeText.value = '下载通道可用（HEAD 200）';
    } else {
      await probePodFileUpload(base);
      probeText.value = '上传通道可用（容器内存在 dd）';
    }
  } catch (error: any) {
    probeText.value = `通道不可用：${error?.message ?? '未知错误'}`;
  } finally {
    probing.value = false;
  }
}

async function onDownload() {
  const path = downloadPath.value.trim();
  if (!path) {
    ElMessage.warning('请填写容器内文件路径');
    return;
  }
  downloading.value = true;
  try {
    const { blob, filename } = await downloadPodFile({
      clusterId: props.clusterId,
      namespace: props.namespace,
      path,
      pod: props.podName,
      ...containerQuery(),
    });
    saveBlobAs(blob, filename);
    ElMessage.success(`已交给浏览器下载：${filename}`);
  } catch (error: any) {
    // 404 = 不存在/不可读；400 = 目标是目录
    ElMessage.error(`下载失败：${error?.message ?? '未知错误'}`);
  } finally {
    downloading.value = false;
  }
}

function onFileChange(file: UploadFile) {
  picked.value = (file.raw as File) ?? null;
  if (picked.value && !uploadTarget.value.trim()) {
    uploadTarget.value = `/tmp/${picked.value.name}`;
  }
}

async function onUpload() {
  const target = uploadTarget.value.trim();
  if (!picked.value) {
    ElMessage.warning('请选择本地文件');
    return;
  }
  if (!target) {
    ElMessage.warning('请填写容器内目标路径');
    return;
  }
  uploading.value = true;
  try {
    const res = await uploadPodFile({
      clusterId: props.clusterId,
      file: picked.value,
      namespace: props.namespace,
      path: target,
      pod: props.podName,
      ...containerQuery(),
    });
    ElMessage.success(`上传完成：写入 ${String(res?.bytes ?? 0)} 字节`);
  } catch (error: any) {
    ElMessage.error(`上传失败：${error?.message ?? '未知错误'}`);
  } finally {
    uploading.value = false;
  }
}
</script>

<template>
  <el-dialog v-model="visible" append-to-body title="容器文件" width="640px">
    <el-alert
      :closable="false"
      show-icon
      title="路径必须是容器内的绝对路径；目录请先打包再下载（后端会对目录返回 400）"
      type="info"
    />

    <el-form class="mt-3" label-width="92px">
      <el-form-item label="容器">
        <el-select
          v-model="container"
          clearable
          placeholder="默认（Pod 的第一个容器）"
          style="width: 260px"
        >
          <el-option
            v-for="c in containers ?? []"
            :key="c"
            :label="c"
            :value="c"
          />
        </el-select>
      </el-form-item>
    </el-form>

    <el-divider content-position="left">下载</el-divider>
    <div class="row">
      <el-input
        v-model="downloadPath"
        data-testid="input-download-path"
        placeholder="/var/log/app.log"
      />
      <el-button
        :loading="downloading"
        data-testid="btn-download"
        type="primary"
        @click="onDownload"
      >
        下载
      </el-button>
      <el-button :loading="probing" @click="onProbe('download')">
        预检
      </el-button>
    </div>

    <el-divider content-position="left">上传</el-divider>
    <div class="row">
      <el-input v-model="uploadTarget" placeholder="/tmp/app.jar" />
      <el-button :loading="probing" @click="onProbe('upload')">
        预检
      </el-button>
    </div>
    <div class="row mt-2">
      <el-upload
        :auto-upload="false"
        :limit="1"
        :on-change="onFileChange"
        :show-file-list="true"
      >
        <el-button>选择本地文件</el-button>
      </el-upload>
      <el-button
        :loading="uploading"
        data-testid="btn-upload"
        type="primary"
        @click="onUpload"
      >
        上传
      </el-button>
    </div>

    <el-alert
      v-if="probeText"
      :closable="false"
      :title="probeText"
      class="mt-3"
      type="success"
    />
  </el-dialog>
</template>

<style scoped>
.row {
  display: flex;
  gap: 8px;
  align-items: center;
}

.mt-2 {
  margin-top: 8px;
}

.mt-3 {
  margin-top: 12px;
}
</style>
