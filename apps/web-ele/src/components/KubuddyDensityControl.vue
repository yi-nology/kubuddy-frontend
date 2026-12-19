<script setup lang="ts">
/**
 * 顶栏「控件尺寸」（原版 #assemblySize / Control size）。
 *
 * 原版实测（30895 中文界面）：
 *   - 按钮：button.header-icon-btn.header-icon-btn--default[aria-label="控件尺寸"]，EP 图标；
 *   - 菜单项顺序：默认 / 大型 / 小型；当前档 disabled；写入 kuboard-global.assemblySize；
 *   - 根节点类切换 kb-size--default / large / small（表格行高 / EP 控件尺寸随之变化）。
 */
import type { KubuddyAssemblySize } from '#/theme/kubuddyTheme';

import { EpDensity } from '#/components/epIcons';
import { setAssemblySize, useKubuddyTheme } from '#/theme/kubuddyTheme';

defineOptions({ name: 'KubuddyDensityControl' });

const { state } = useKubuddyTheme();

const OPTIONS: Array<{ label: string; value: KubuddyAssemblySize }> = [
  { label: '默认', value: 'default' },
  { label: '大型', value: 'large' },
  { label: '小型', value: 'small' },
];

function handleCommand(value: unknown) {
  setAssemblySize(value as KubuddyAssemblySize);
}
</script>

<template>
  <div id="assemblySize" class="header-tool--density header-dropdown">
    <el-tooltip content="控件尺寸" placement="bottom" :show-after="400">
      <el-dropdown trigger="click" @command="handleCommand">
        <button
          aria-label="控件尺寸"
          class="header-icon-btn header-icon-btn--default"
          type="button"
        >
          <i class="el-icon"><EpDensity /></i>
        </button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item
              v-for="opt in OPTIONS"
              :key="opt.value"
              :command="opt.value"
              :disabled="state.assemblySize === opt.value"
            >
              <span class="text-mono">{{ opt.label }}</span>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </el-tooltip>
  </div>
</template>

<style scoped>
.header-tool--density {
  display: flex;
  align-items: center;
}
</style>
