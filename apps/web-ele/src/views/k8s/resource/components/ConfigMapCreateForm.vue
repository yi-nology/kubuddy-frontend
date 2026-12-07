<script lang="ts" setup>
/**
 * 配置字典「从表单创建」页 —— 对齐原版 Kuboard v4.3.7.1。
 *
 *   创建页 URL  /k8s/{clusterId}/api/v1/namespaces/{namespace}/configmaps
 *   页签        基本信息 / 条目模式 / 标签页模式
 *
 * 真相源：原版 index-CUEIdNKZ.js（创建页元数据 + 不可变开关）、
 * K8sMetadataEditPane-BGSRCTi6.js（元数据面板）、prod-home 实测 DOM（2026-12-06）。
 *
 * 与上游的差异（有意）：原版「标签页模式」每个键一个页签、值用 textarea；
 * 本页两种模式共享同一份条目数据（切换不丢内容）。
 */
import type { ConfigMapState } from '../createForms';

import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';

import { ElMessage } from '#/adapter/element-plus';
import { requestClient } from '#/api/request';

import { buildConfigMapObject, validateConfigMap } from '../createForms';

interface FormInfo {
  apiGroup: string;
  clusterId: string;
  namespace: string;
  resource: string;
  version: string;
}

interface KvRow {
  key: string;
  value: string;
}

const props = defineProps<{ info: FormInfo }>();
const router = useRouter();

const tab = ref('metadata');
const name = ref('');
const labelRows = ref<KvRow[]>([]);
const annotationRows = ref<KvRow[]>([]);
const entries = ref<KvRow[]>([]);
const immutable = ref(false);
const activeKey = ref('');
const saving = ref(false);

const collectionPath = computed(() => {
  const { clusterId, namespace } = props.info;
  if (!clusterId) return '';
  const ns = namespace ? `/namespaces/${namespace}` : '';
  return `/k8s-api/${clusterId}/api/v1${ns}/configmaps`;
});

const tabEntries = computed(() =>
  entries.value
    .map((entry, index) => ({ index, key: (entry.key ?? '').trim() }))
    .filter((entry) => entry.key),
);

function addRow(rows: KvRow[]) {
  rows.push({ key: '', value: '' });
}

function dropRow(rows: KvRow[], index: number) {
  rows.splice(index, 1);
}

function addEntry() {
  entries.value.push({ key: '', value: '' });
}

function removeEntry(index: number) {
  entries.value.splice(index, 1);
  if (
    !tabEntries.value.some(
      (entry) => entryTabName(entry.index) === activeKey.value,
    )
  ) {
    activeKey.value = tabEntries.value[0]
      ? entryTabName(tabEntries.value[0].index)
      : '';
  }
}

function entryValue(index: number): string {
  return entries.value[index]?.value ?? '';
}

function setEntryValue(index: number, value: string) {
  const entry = entries.value[index];
  if (entry) entry.value = value;
}

function entryTabName(index: number): string {
  return `e${index}`;
}

function formState(): ConfigMapState {
  return {
    annotations: annotationRows.value,
    entries: entries.value,
    immutable: immutable.value,
    labels: labelRows.value,
    name: name.value,
    namespace: props.info.namespace,
  };
}

async function submit() {
  const error = validateConfigMap(formState());
  if (error) {
    ElMessage.warning(error);
    return;
  }
  if (!collectionPath.value) {
    ElMessage.warning('无法从路由解析出资源定位信息');
    return;
  }
  saving.value = true;
  try {
    await requestClient.post<any>(
      collectionPath.value,
      buildConfigMapObject(formState()),
    );
    ElMessage.success('创建成功');
    router.back();
  } catch (error_: any) {
    ElMessage.error(error_?.message ?? '创建失败');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="wcf">
    <div class="wcf-head">
      <span class="wcf-head__title">新增配置字典</span>
      <div class="wcf-head__right">
        <a
          class="wcf-link"
          href="https://kubernetes.io/zh-cn/docs/concepts/configuration/configmap/"
          rel="noreferrer"
          target="_blank"
          >官方文档</a
        >
        <a
          class="wcf-link"
          href="https://kubernetes.io/zh-cn/docs/reference/kubernetes-api/config-and-storage-resources/config-map-v1/"
          rel="noreferrer"
          target="_blank"
          >API 参考</a
        >
        <el-switch
          v-model="immutable"
          active-text="创建后不可修改"
          class="wcf-immutable"
          inactive-text="创建后可修改"
          inline-prompt
        />
        <div class="wcf-btns">
          <el-button class="wcf-btn-l" @click="router.back()">取消</el-button>
          <el-button
            class="wcf-btn-r"
            :loading="saving"
            type="primary"
            @click="submit"
          >
            保存
          </el-button>
        </div>
      </div>
    </div>

    <el-tabs v-model="tab" class="wcf-tabs" type="card">
      <el-tab-pane label="基本信息" name="metadata">
        <div class="wcf-card">
          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">名称</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc"><span>名称空间内不能重名</span></div>
              <div class="wcf-row__body">
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label is-required">名称空间</div>
                  <div class="wcf-form-item__content">
                    <span class="wcf-mono">{{
                      info.namespace || '（集群级）'
                    }}</span>
                  </div>
                </div>
                <div class="wcf-form-item">
                  <div class="wcf-form-item__label is-required">名称</div>
                  <div class="wcf-form-item__content">
                    <el-input
                      v-model="name"
                      class="wcf-mono-input"
                      placeholder="配置字典名称"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">注解</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc"><span>注解</span></div>
              <div class="wcf-row__body">
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in annotationRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(annotationRows, i)">
                      删除
                    </el-button>
                  </div>
                  <el-button
                    class="wcf-add"
                    text
                    @click="addRow(annotationRows)"
                  >
                    新增
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <div class="wcf-row">
            <div class="wcf-row__label">
              <el-checkbox :model-value="true" disabled>
                <span class="wcf-row__title">标签</span>
              </el-checkbox>
            </div>
            <div class="wcf-row__content">
              <div class="wcf-desc"><span>标签</span></div>
              <div class="wcf-row__body">
                <div class="wcf-kv">
                  <div
                    v-for="(row, i) in labelRows"
                    :key="i"
                    class="wcf-kv__row"
                  >
                    <el-input v-model="row.key" />
                    <el-input v-model="row.value" />
                    <el-button text @click="dropRow(labelRows, i)">
                      删除
                    </el-button>
                  </div>
                  <el-button class="wcf-add" text @click="addRow(labelRows)">
                    新增
                  </el-button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="条目模式" name="entries">
        <div class="wcf-card">
          <div class="wcf-desc">
            <span>键值对条目，保存后写入 ConfigMap 的 data 字段。</span>
          </div>
          <div class="wcf-kv">
            <div v-for="(entry, i) in entries" :key="i" class="wcf-kv__row">
              <el-input v-model="entry.key" placeholder="键" />
              <el-input v-model="entry.value" placeholder="值" />
              <el-button text @click="removeEntry(i)">删除</el-button>
            </div>
            <el-button class="wcf-add" text @click="addEntry"> 新增 </el-button>
          </div>
        </div>
      </el-tab-pane>

      <el-tab-pane label="标签页模式" name="tabs">
        <div class="wcf-card">
          <el-button class="wcf-add wcf-add--sm" text @click="addEntry">
            新增条目
          </el-button>
          <el-tabs v-if="tabEntries.length > 0" v-model="activeKey" type="card">
            <el-tab-pane
              v-for="entry in tabEntries"
              :key="entry.index"
              :label="entry.key"
              :name="entryTabName(entry.index)"
            >
              <el-input
                :model-value="entryValue(entry.index)"
                :rows="16"
                type="textarea"
                @update:model-value="
                  (value: any) => setEntryValue(entry.index, String(value))
                "
              />
            </el-tab-pane>
          </el-tabs>
          <div v-else class="wcf-empty">
            当前还没有条目，请先在「条目模式」中添加。
          </div>
        </div>
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<style src="../styles/create-form.css"></style>
