<script setup lang="ts">
import type { KubuddyDarkMode, KubuddyPalette } from '#/theme/kubuddyTheme';

import { computed, ref } from 'vue';

import {
  KUBUDDY_PALETTES,
  resetBrandTheme,
  selectPalette,
  setBrandColor,
  setBreadcrumbIconVisible,
  setBreadcrumbVisible,
  setDarkMode,
  setFooterVisible,
  setMenuAccordion,
  setMenuCollapsed,
  useKubuddyTheme,
} from '#/theme/kubuddyTheme';

defineOptions({
  name: 'KubuddyThemeSettings',
});

const { currentPrimary, state } = useKubuddyTheme();

const visible = ref(false);

const predefineColors = computed(() =>
  KUBUDDY_PALETTES.map((item) => item.primary),
);

function paletteDots(palette: KubuddyPalette): string[] {
  return [
    palette.primary,
    palette.success,
    palette.warning,
    palette.danger,
    palette.info,
    palette.accent,
  ];
}

function handleColorChange(value: null | string | undefined) {
  setBrandColor(value ?? null);
}

function handleModeChange(value: boolean | number | string) {
  if (typeof value === 'string') {
    setDarkMode(value as KubuddyDarkMode);
  }
}

function handleCollapseChange(value: boolean | number | string) {
  setMenuCollapsed(Boolean(value));
}

function handleAccordionChange(value: boolean | number | string) {
  setMenuAccordion(Boolean(value));
}

function handleBreadcrumbChange(value: boolean | number | string) {
  setBreadcrumbVisible(Boolean(value));
}

function handleBreadcrumbIconChange(value: boolean | number) {
  setBreadcrumbIconVisible(Boolean(value));
}

function handleFooterChange(value: boolean | number) {
  setFooterVisible(Boolean(value));
}
</script>

<template>
  <div id="themeSetting" class="theme-setting">
    <el-tooltip content="主题设置" placement="bottom" :show-after="400">
      <button
        aria-label="主题设置"
        class="header-icon-btn header-icon-btn--default"
        type="button"
        @click="visible = true"
      >
        <i class="el-icon">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 1024 1024"
          >
            <path
              fill="currentColor"
              d="M896 448H128v192a64 64 0 0 0 64 64h192v192h256V704h192a64 64 0 0 0 64-64zm-770.752-64c0-47.552 5.248-90.24 15.552-128 14.72-54.016 42.496-107.392 83.2-160h417.28l-15.36 70.336L736 96h211.2c-24.832 42.88-41.92 96.256-51.2 160a664 664 0 0 0-6.144 128H960v256a128 128 0 0 1-128 128H704v160a32 32 0 0 1-32 32H352a32 32 0 0 1-32-32V768H192A128 128 0 0 1 64 640V384zm64 0h636.544c-2.048-45.824.256-91.584 6.848-137.216 4.48-30.848 10.688-59.776 18.688-86.784h-96.64l-221.12 141.248L561.92 160H256.512c-25.856 37.888-43.776 75.456-53.952 112.832-8.768 32.064-13.248 69.12-13.312 111.168"
            />
          </svg>
        </i>
      </button>
    </el-tooltip>

    <el-drawer
      v-model="visible"
      class="kubuddy-theme-drawer"
      direction="rtl"
      size="450px"
      title="主题设置"
    >
      <el-divider class="divider">
        <i class="el-icon">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 1024 1024"
          >
            <path
              fill="currentColor"
              d="M768 64a192 192 0 1 1-69.952 370.88L480 725.376V896h96a32 32 0 1 1 0 64H320a32 32 0 1 1 0-64h96V725.376L76.8 273.536a64 64 0 0 1-12.8-38.4v-10.688a32 32 0 0 1 32-32h71.808l-65.536-83.84a32 32 0 0 1 50.432-39.424l96.256 123.264h337.728A192.06 192.06 0 0 1 768 64M656.896 192.448H800a32 32 0 0 1 32 32v10.624a64 64 0 0 1-12.8 38.4l-80.448 107.2a128 128 0 1 0-81.92-188.16v-.064zm-357.888 64 129.472 165.76a32 32 0 0 1-50.432 39.36l-160.256-205.12H144l304 404.928 304-404.928z"
            />
          </svg>
        </i>
        主题
      </el-divider>

      <div class="palette-section">
        <div class="palette-label">调色板</div>
        <div class="palette-grid">
          <button
            v-for="palette in KUBUDDY_PALETTES"
            :key="palette.id"
            :aria-pressed="state.paletteId === palette.id"
            :class="{ 'is-active': state.paletteId === palette.id }"
            :data-testid="`palette-${palette.id}`"
            class="palette-card"
            type="button"
            @click="selectPalette(palette.id)"
          >
            <span class="palette-dots">
              <i
                v-for="(color, di) in paletteDots(palette)"
                :key="color"
                :class="{ 'palette-dot--accent': di === 5 }"
                class="palette-dot"
                :style="
                  di === 5
                    ? {
                        '--dot-dark': palette.accentDark,
                        '--dot-light': palette.accent,
                      }
                    : { backgroundColor: color }
                "
              ></i>
            </span>
            <span class="palette-name">{{ palette.name }}</span>
            <i
              v-if="state.paletteId === palette.id"
              class="el-icon palette-check"
            >
              <svg
                aria-hidden="true"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 1024 1024"
              >
                <path
                  fill="currentColor"
                  d="M406.656 706.944 195.84 496.256a32 32 0 1 0-45.248 45.248l256 256 512-512a32 32 0 0 0-45.248-45.248L406.592 706.944z"
                />
              </svg>
            </i>
          </button>
        </div>
      </div>

      <div class="theme-item">
        <span>自定义主色</span>
        <el-color-picker
          :model-value="currentPrimary"
          :predefine="predefineColors"
          @change="handleColorChange"
        />
      </div>

      <div class="theme-item">
        <span>暗色模式</span>
        <el-radio-group :model-value="state.mode" @change="handleModeChange">
          <el-radio-button value="system">跟随系统</el-radio-button>
          <el-radio-button value="white">浅色</el-radio-button>
          <el-radio-button value="dark">深色</el-radio-button>
        </el-radio-group>
      </div>

      <div class="theme-item mb40">
        <el-button link type="primary" @click="resetBrandTheme">
          重置品牌主题
        </el-button>
      </div>

      <el-divider class="divider">
        <i class="el-icon">
          <svg
            aria-hidden="true"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 1024 1024"
          >
            <path
              fill="currentColor"
              d="M600.704 64a32 32 0 0 1 30.464 22.208l35.2 109.376c14.784 7.232 28.928 15.36 42.432 24.512l112.384-24.192a32 32 0 0 1 34.432 15.36L944.32 364.8a32 32 0 0 1-4.032 37.504l-77.12 85.12a357 357 0 0 1 0 49.024l77.12 85.248a32 32 0 0 1 4.032 37.504l-88.704 153.6a32 32 0 0 1-34.432 15.296L708.8 803.904c-13.44 9.088-27.648 17.28-42.368 24.512l-35.264 109.376A32 32 0 0 1 600.704 960H423.296a32 32 0 0 1-30.464-22.208L357.696 828.48a352 352 0 0 1-42.56-24.64l-112.32 24.256a32 32 0 0 1-34.432-15.36L79.68 659.2a32 32 0 0 1 4.032-37.504l77.12-85.248a357 357 0 0 1 0-48.896l-77.12-85.248A32 32 0 0 1 79.68 364.8l88.704-153.6a32 32 0 0 1 34.432-15.296l112.32 24.256c13.568-9.152 27.776-17.408 42.56-24.64l35.2-109.312A32 32 0 0 1 423.232 64H600.64zm-23.424 64H446.72l-36.352 113.088-24.512 11.968a294 294 0 0 0-34.816 20.096l-22.656 15.36-116.224-25.088-65.28 113.152 79.68 88.192-1.92 27.136a293 293 0 0 0 0 40.192l1.92 27.136-79.808 88.192 65.344 113.152 116.224-25.024 22.656 15.296a294 294 0 0 0 34.816 20.096l24.512 11.968L446.72 896h130.688l36.48-113.152 24.448-11.904a288 288 0 0 0 34.752-20.096l22.592-15.296 116.288 25.024 65.28-113.152-79.744-88.192 1.92-27.136a293 293 0 0 0 0-40.256l-1.92-27.136 79.808-88.128-65.344-113.152-116.288 24.96-22.592-15.232a288 288 0 0 0-34.752-20.096l-24.448-11.904L577.344 128zM512 320a192 192 0 1 1 0 384 192 192 0 0 1 0-384m0 64a128 128 0 1 0 0 256 128 128 0 0 0 0-256"
            />
          </svg>
        </i>
        界面
      </el-divider>

      <div class="theme-item">
        <span>菜单折叠</span>
        <el-switch
          :model-value="state.interface.collapse"
          @change="handleCollapseChange"
        />
      </div>

      <div class="theme-item">
        <span>菜单手风琴</span>
        <el-switch
          :model-value="state.interface.accordion"
          @change="handleAccordionChange"
        />
      </div>

      <div class="theme-item">
        <span>面包屑</span>
        <el-switch
          :model-value="state.interface.breadcrumb"
          @change="handleBreadcrumbChange"
        />
      </div>

      <div class="theme-item">
        <span>面包屑图标</span>
        <el-switch
          :model-value="state.interface.breadcrumbIcon"
          @change="handleBreadcrumbIconChange"
        />
      </div>

      <div class="theme-item">
        <span>页脚</span>
        <el-switch
          :model-value="state.interface.footer"
          @change="handleFooterChange"
        />
      </div>
    </el-drawer>
  </div>
</template>

<style>
.theme-setting {
  display: block;
}

.theme-setting .header-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  margin: 0;
  color: var(--el-text-color-regular);
  cursor: pointer;
  background-color: transparent;
  border: none;
  border-radius: 8px;
  transition: all 0.15s ease;
}

.theme-setting .header-icon-btn:hover:not(:disabled) {
  color: var(--kb-current-primary-text, var(--kb-color-primary-text));
  background-color: var(--kb-color-bg-hover);
}

.theme-setting .header-icon-btn:active:not(:disabled) {
  transform: scale(0.96);
}

.theme-setting .header-icon-btn .el-icon {
  font-size: 18px;
}

.theme-setting .header-icon-btn svg {
  width: 18px;
  height: 18px;
}

.kubuddy-theme-drawer svg {
  width: 1em;
  height: 1em;
}

.kubuddy-theme-drawer.el-drawer {
  border-radius: 12px 0 0 12px;
  box-shadow: var(--kb-shadow-lg);
}

.kubuddy-theme-drawer .el-drawer__header {
  align-items: center;
  padding: 16px 20px;
  margin-bottom: 0;
  color: var(--el-text-color-primary);
}

.kubuddy-theme-drawer .el-drawer__title {
  font-size: 16px;
  font-weight: 600;
  line-height: 20px;
  color: var(--el-text-color-primary);
}

.kubuddy-theme-drawer .el-drawer__body {
  padding: 20px;
  overflow: auto;
}

.kubuddy-theme-drawer .divider {
  margin: 20px 0 16px;
}

.kubuddy-theme-drawer .divider .el-divider__text {
  display: inline-flex;
  gap: 4px;
  align-items: center;
  padding: 0 20px;
  font-size: 14px;
  font-weight: 500;
  line-height: 20px;
  color: var(--el-text-color-primary);
  background-color: var(--el-bg-color);
}

.kubuddy-theme-drawer .divider .el-icon {
  font-size: 14px;
}

.kubuddy-theme-drawer .palette-section {
  padding: 0 20px 8px;
}

.kubuddy-theme-drawer .palette-label {
  margin: 0 0 12px;
  font-size: 14px;
  line-height: 20px;
  color: var(--el-text-color-regular);
}

.kubuddy-theme-drawer .palette-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.kubuddy-theme-drawer .palette-card {
  position: relative;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  height: 66px;
  padding: 12px;
  margin: 0;
  color: inherit;
  text-align: left;
  cursor: pointer;
  background-color: var(--el-bg-color);
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  transition: all 0.15s ease;
}

.kubuddy-theme-drawer .palette-card:hover {
  border-color: var(--el-color-primary-light-5);
}

.kubuddy-theme-drawer .palette-card.is-active {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 1px var(--el-color-primary);
}

.kubuddy-theme-drawer .palette-dots {
  display: flex;
  gap: 4px;
  height: 14px;
}

.kubuddy-theme-drawer .palette-dot {
  display: block;
  width: 14px;
  height: 14px;
  border-radius: 9999px;
  box-shadow: inset 0 0 0 1px var(--kb-color-border);
}

/* 色板最后一颗 accent 圆点：亮色用 palette.accent、暗色用 palette.accentDark（30895 实测） */
.kubuddy-theme-drawer .palette-dot--accent {
  background-color: var(--dot-light);
}

html.dark .kubuddy-theme-drawer .palette-dot--accent {
  background-color: var(--dot-dark);
}

.kubuddy-theme-drawer .palette-name {
  display: block;
  font-size: 13px;
  line-height: 18px;
  color: var(--kb-color-text-primary, #1f2329);
}

.kubuddy-theme-drawer .palette-check {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  line-height: 15px;
  color: var(--kb-current-primary-text, var(--kb-color-primary-text));
}

.kubuddy-theme-drawer .theme-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 5px;
  margin: 0 20px 16px;
  font-size: 14px;
  color: var(--kb-color-text-regular, #4b5563);
}

.kubuddy-theme-drawer .theme-item > span {
  display: flex;
  align-items: center;
  line-height: 20px;
}

.kubuddy-theme-drawer .theme-item.mb40 {
  margin-bottom: 40px;
}

.kubuddy-theme-drawer .el-radio-button__inner {
  font-size: 13px;
  font-weight: 500;
  line-height: 13px;
}

.kubuddy-theme-drawer .el-color-picker {
  height: 32px;
}

.kubuddy-theme-drawer .el-color-picker__trigger {
  width: 32px;
  height: 32px;
  padding: 4px;
  border-radius: 8px;
}
</style>
