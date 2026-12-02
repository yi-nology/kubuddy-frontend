<script setup lang="ts">
/**
 * 修改工作负载镜像 tag（对齐上游 CdController.updateImageTag）。
 *
 * 上游真相源：
 *   - cn/kuboard/k8s/cd/CdController.java:44-60
 *     （POST /api/cd.kuboard.cn/v4/update-image-tag，dryRun 是 query 参数）
 *   - cn/kuboard/k8s/cd/model/UpdateImageTagRequest.java
 *     （images: Map<容器名, 新 tag>）
 *
 * 容器清单取自对象本身（spec.template.spec.containers），与原版一致：
 * 原版同样是遍历 workloadData.spec.template.spec.containers 逐个填 images。
 */
import { computed, ref, watch } from 'vue';

import { Boxes } from '@kubuddy/icons';

import { updateImageTag } from '#/api/core/k8s-ops';

defineOptions({ name: 'UpdateImageTagDialog' });

const props = defineProps<{
  cluster: string;
  kind: string;
  /** 工作负载对象（取 spec.template.spec.containers）。 */
  modelValue: boolean;
  name: string;
  namespace: string;
  workload: any;
}>();

const emit = defineEmits<{ 'update:modelValue': [boolean] }>();

const loading = ref(false);
const dryRun = ref(false);
const error = ref('');
/** 容器名 → 新 tag。 */
const tags = ref<Record<string, string>>({});

const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
});

/**
 * 容器清单：spec.template.spec.containers + initContainers（与原版一致）。
 */
const containers = computed(() => {
  const tpl = props.workload?.spec?.template?.spec ?? {};
  const main = Array.isArray(tpl.containers) ? tpl.containers : [];
  const init = Array.isArray(tpl.initContainers) ? tpl.initContainers : [];
  return [
    ...main.map((c: any) => ({ ...c, type: 'container' })),
    ...init.map((c: any) => ({ ...c, type: 'initContainer' })),
  ];
});

/**
 * 拆镜像串 ⇒ { 仓库名, tag }。
 *
 * 上游真相源：cn/kuboard/k8s/cd/CdService.java:118-131
 *   for (Entry<String, String> entry : req.getImages().entrySet()) {
 *     if (image.startsWith(entry.getKey())) {
 *        container.put("image", entry.getValue());
 *     }
 *   }
 * ⇒ images 的 key 是**镜像名前缀**、value 是**新的完整镜像串**（不是裸 tag）。
 *
 * 原版前端同构（原版 bundle 的 CICD 面板）：
 *   images[仓库名] = 仓库名 + ":yourNewVersionTag"
 *   仓库名取法：split(":") 后 1 段⇒整串；2 段⇒（首段含 "." 且次段含 "/"）整串，
 *              否则首段；3 段⇒首段+":"+次段。
 */
function splitImage(image: string): { repo: string; tag: string } {
  const s = String(image ?? '');
  const parts = s.split(':');
  const p0 = parts[0] ?? '';
  const p1 = parts[1] ?? '';
  const p2 = parts[2] ?? '';
  if (parts.length === 1) return { repo: s, tag: '' };
  if (parts.length === 2) {
    const hasRegistryPort =
      p0.split('.').length > 1 && p1.split('/').length > 1;
    return hasRegistryPort ? { repo: s, tag: '' } : { repo: p0, tag: p1 };
  }
  if (parts.length === 3) return { repo: `${p0}:${p1}`, tag: p2 };
  return { repo: s, tag: '' };
}

/** 打开时用当前 tag 初始化输入框。 */
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return;
    const next: Record<string, string> = {};
    for (const c of containers.value) {
      next[c.name] = splitImage(c.image).tag;
    }
    tags.value = next;
    error.value = '';
  },
);

async function submit() {
  if (!props.cluster || !props.name) {
    error.value = '缺少集群或工作负载名';
    return;
  }
  // key = 镜像仓库名（上游按 image.startsWith(key) 匹配容器当前镜像），
  // value = 新的完整镜像串（仓库名 + ":" + 新 tag）。
  const images: Record<string, string> = {};
  for (const c of containers.value) {
    const t = (tags.value[c.name] ?? '').trim();
    if (!t) continue;
    const repo = splitImage(c.image).repo;
    images[repo] = `${repo}:${t}`;
  }
  if (Object.keys(images).length === 0) {
    error.value = '请至少填写一个容器的新 tag';
    return;
  }
  loading.value = true;
  error.value = '';
  try {
    await updateImageTag(
      {
        cluster: props.cluster,
        images,
        kind: props.kind,
        name: props.name,
        namespace: props.namespace,
      },
      dryRun.value,
    );
    visible.value = false;
  } catch (error_: any) {
    error.value = error_?.message ?? '更新镜像 tag 失败';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <el-dialog v-model="visible" title="修改镜像 tag" width="520px">
    <el-alert
      v-if="error"
      class="mb-3"
      :closable="false"
      :title="error"
      type="error"
    />
    <el-descriptions :column="1" border class="mb-3">
      <el-descriptions-item label="名称">
        {{ name }}
      </el-descriptions-item>
      <el-descriptions-item label="命名空间">
        {{ namespace || '-' }}
      </el-descriptions-item>
      <el-descriptions-item label="类型">
        {{ kind }}
      </el-descriptions-item>
    </el-descriptions>

    <div v-if="containers.length === 0" class="empty">该对象没有容器</div>
    <el-form v-else label-width="140px">
      <el-form-item
        v-for="c in containers"
        :key="`${c.type}:${c.name}`"
        :label="`${c.name}${c.type === 'initContainer' ? '（init）' : ''}`"
      >
        <el-input v-model="tags[c.name]" placeholder="新的镜像 tag" />
        <div class="cur">
          当前 {{ c.image }} → 仓库名 {{ splitImage(c.image).repo }}
        </div>
      </el-form-item>
    </el-form>

    <el-checkbox v-model="dryRun"> 仅预演（dryRun，不实际修改） </el-checkbox>
    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="loading" type="primary" @click="submit">
        <Boxes class="btn-icon" :size="14" />
        更新
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.mb-3 {
  margin-bottom: 12px;
}

.empty {
  padding: 12px;
  color: hsl(var(--muted-foreground));
  text-align: center;
}

.cur {
  font-size: 12px;
  color: hsl(var(--muted-foreground));
}

.btn-icon {
  margin-right: 4px;
}
</style>
