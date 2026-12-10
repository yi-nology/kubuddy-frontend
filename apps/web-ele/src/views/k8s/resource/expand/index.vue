<script setup lang="ts">
import type { Component } from 'vue';

/**
 * 行展开调度器 —— 按资源名挑面板（19 类 + 另外 6 类 = 25 类）。
 *
 * 面板契约：
 *   props  row / resource / apiGroup / clusterId / clusterVersion
 *   event  proxy({ row, port })  —— services 面板「访问」按钮
 */
import { computed } from 'vue';

import { PANELS_19 } from './panels';
import { PANELS_EXTRA_6 } from './panels-extra';

import './expand.css';

defineOptions({ name: 'ResourceExpandedRow' });

const props = defineProps<{
  apiGroup?: string;
  clusterId?: string;
  clusterVersion?: string;
  resource: string;
  row: any;
}>();

defineEmits<{ proxy: [payload: { port?: number; row?: any }] }>();

/** 25 类面板（键 = 资源名）。 */
const PANELS: Record<string, Component> = { ...PANELS_19, ...PANELS_EXTRA_6 };

const panel = computed(() => PANELS[props.resource]);
</script>

<template>
  <component
    :is="panel"
    v-if="panel"
    :api-group="apiGroup"
    :cluster-id="clusterId"
    :cluster-version="clusterVersion"
    :resource="resource"
    :row="row"
    @proxy="$emit('proxy', $event)"
  />
</template>
