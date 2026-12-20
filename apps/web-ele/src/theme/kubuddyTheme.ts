import { computed, reactive, watch } from 'vue';

import { preferences, updatePreferences } from '@kubuddy/preferences';

import { ElMessage } from '#/adapter/element-plus';

export type KubuddyPaletteId =
  | 'amber'
  | 'forest'
  | 'indigo'
  | 'kuboard'
  | 'slate'
  | 'teal';

export interface KubuddyPalette {
  accent: string;
  accentDark: string;
  danger: string;
  id: KubuddyPaletteId;
  info: string;
  name: string;
  primary: string;
  success: string;
  warning: string;
}

/**
 * 原版 Kuboard 的 6 套调色板（2026-12-17 实测 43 原版 30895 抽屉）。
 *
 * 每个调色板的 6 个圆点顺序为 [primary, success, warning, danger, info, accent]；
 * dark 变体与 light 变体不是固定表，而是由 primary/success/warning/danger/info
 * 按原版算法在运行时生成（见 `applyThemeVariables`）。
 */
export const KUBUDDY_PALETTES: readonly KubuddyPalette[] = [
  {
    accent: '#3b82f6',
    accentDark: '#60a5fa',
    danger: '#F44656',
    id: 'kuboard',
    info: '#909399',
    name: '深蓝',
    primary: '#395a8f',
    success: '#0fbe8f',
    warning: '#FF8807',
  },
  {
    accent: '#64748b',
    accentDark: '#94a3b8',
    danger: '#dc2626',
    id: 'slate',
    info: '#64748b',
    name: '石墨',
    primary: '#475569',
    success: '#16a34a',
    warning: '#d97706',
  },
  {
    accent: '#14b8a6',
    accentDark: '#2dd4bf',
    danger: '#e11d48',
    id: 'teal',
    info: '#0891b2',
    name: '碧青',
    primary: '#0f766e',
    success: '#059669',
    warning: '#ea580c',
  },
  {
    accent: '#fb923c',
    accentDark: '#fdba74',
    danger: '#dc2626',
    id: 'amber',
    info: '#a16207',
    name: '暖橙',
    primary: '#c2410c',
    success: '#65a30d',
    warning: '#f59e0b',
  },
  {
    accent: '#818cf8',
    accentDark: '#a5b4fc',
    danger: '#ef4444',
    id: 'indigo',
    info: '#6366f1',
    name: '靛紫',
    primary: '#4f46e5',
    success: '#10b981',
    warning: '#f59e0b',
  },
  {
    accent: '#22c55e',
    accentDark: '#4ade80',
    danger: '#b91c1c',
    id: 'forest',
    info: '#4d7c0f',
    name: '森绿',
    primary: '#166534',
    success: '#16a34a',
    warning: '#ca8a04',
  },
];

export const KUBUDDY_DEFAULT_PALETTE_ID: KubuddyPaletteId = 'kuboard';

export type KubuddyDarkMode = 'dark' | 'system' | 'white';

/** 原版「控件尺寸」（kuboard-global.assemblySize）：default / large / small。 */
export type KubuddyAssemblySize = 'default' | 'large' | 'small';

export interface KubuddyInterfaceSettings {
  accordion: boolean;
  breadcrumb: boolean;
  breadcrumbIcon: boolean;
  collapse: boolean;
  footer: boolean;
}

const GLOBAL_STORAGE_KEY = 'kuboard-global';
const BRAND_OVERRIDE_STORAGE_KEY = 'kuboard-brand-override';

const GLOBAL_DEFAULTS: Record<string, unknown> = {
  layout: 'vertical',
  assemblySize: 'default',
  language: 'zh',
  maximize: false,
  primary: '#395a8f',
  isDark: 'system',
  isGrey: false,
  isWeak: false,
  asideInverted: false,
  headerInverted: false,
  isCollapse: false,
  accordion: true,
  breadcrumb: true,
  breadcrumbIcon: true,
  tabs: true,
  tabsIcon: true,
  footer: true,
  paginationSize: 20,
  paginationSizeSource: 'auto',
  asideCollapseSource: 'auto',
};

type VbenThemeMode = 'auto' | 'dark' | 'light';

const MODE_TO_VBEN: Record<KubuddyDarkMode, VbenThemeMode> = {
  dark: 'dark',
  system: 'auto',
  white: 'light',
};

const COLOR_NAMES = [
  'primary',
  'success',
  'warning',
  'danger',
  'info',
] as const;

type ColorName = (typeof COLOR_NAMES)[number];

const LIGHT_MIX_TARGET = '#ffffff';
const DARK_MIX_TARGET = '#141414';

const THEME_VARIABLE_MAPPINGS: Record<string, string> = {
  '--el-aside-logo-text-color': 'var(--kb-color-text-primary)',
  '--el-aside-border-color': 'var(--kb-color-border-header)',
  '--el-menu-bg-color': 'var(--kb-color-bg-elevated)',
  '--el-menu-hover-bg-color': 'var(--kb-color-bg-hover)',
  '--el-menu-active-bg-color': 'var(--kb-color-primary-soft)',
  '--el-menu-text-color': 'var(--kb-color-text-regular)',
  '--el-menu-active-color': 'var(--kb-color-primary)',
  '--el-menu-hover-text-color': 'var(--kb-color-text-primary)',
  '--el-menu-horizontal-sub-item-height': '40px',
  '--el-header-logo-text-color': 'var(--kb-color-text-primary)',
  '--el-header-bg-color': 'var(--kb-color-bg-elevated)',
  '--el-header-text-color': 'var(--kb-color-text-regular)',
  '--el-header-text-color-regular': 'var(--kb-color-text-regular)',
  '--el-header-border-color': 'var(--kb-color-border-header)',
};

const DEFAULT_INTERFACE_SETTINGS: KubuddyInterfaceSettings = {
  accordion: true,
  breadcrumb: true,
  breadcrumbIcon: true,
  collapse: false,
  footer: true,
};

const state = reactive({
  assemblySize: 'default' as KubuddyAssemblySize,
  brandColor: null as null | string,
  interface: { ...DEFAULT_INTERFACE_SETTINGS },
  mode: 'system' as KubuddyDarkMode,
  paletteId: KUBUDDY_DEFAULT_PALETTE_ID as KubuddyPaletteId,
});

let initialized = false;

const currentPalette = computed<KubuddyPalette>(() => {
  return (
    KUBUDDY_PALETTES.find((item) => item.id === state.paletteId) ??
    (KUBUDDY_PALETTES[0] as KubuddyPalette)
  );
});

const currentPrimary = computed<string>(() => {
  return state.brandColor ?? currentPalette.value.primary;
});

function safeGetItem(key: string): null | string {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* 隐私模式等存储不可用时忽略 */
  }
}

function safeRemoveItem(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* 忽略 */
  }
}

function parseJson(raw: null | string): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asDarkMode(value: unknown): KubuddyDarkMode | null {
  return value === 'system' || value === 'white' || value === 'dark'
    ? value
    : null;
}

function asAssemblySize(value: unknown): KubuddyAssemblySize | null {
  return value === 'default' || value === 'large' || value === 'small'
    ? value
    : null;
}

function asPaletteId(value: unknown): KubuddyPaletteId | null {
  if (typeof value !== 'string') return null;
  return KUBUDDY_PALETTES.some((item) => item.id === value)
    ? (value as KubuddyPaletteId)
    : null;
}

function normalizeHex(value: string): null | string {
  const raw = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw)) {
    const hex = raw.slice(1);
    return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
  }
  return null;
}

function asHex(value: unknown): null | string {
  return typeof value === 'string' ? normalizeHex(value) : null;
}

function readGlobalState(): Record<string, unknown> {
  const parsed = asRecord(parseJson(safeGetItem(GLOBAL_STORAGE_KEY)));
  return { ...GLOBAL_DEFAULTS, ...parsed };
}

function writeGlobalState(patch: Record<string, unknown>) {
  const next = { ...readGlobalState(), ...patch };
  safeSetItem(GLOBAL_STORAGE_KEY, JSON.stringify(next));
}

function writeBrandOverride(
  override: null | { brandColor?: string; paletteId: KubuddyPaletteId },
) {
  if (!override) {
    safeRemoveItem(BRAND_OVERRIDE_STORAGE_KEY);
    return;
  }
  safeSetItem(BRAND_OVERRIDE_STORAGE_KEY, JSON.stringify(override));
}

function persistGlobalFromState() {
  writeGlobalState({
    assemblySize: state.assemblySize,
    primary: currentPrimary.value,
    isDark: state.mode,
    isCollapse: state.interface.collapse,
    accordion: state.interface.accordion,
    breadcrumb: state.interface.breadcrumb,
    breadcrumbIcon: state.interface.breadcrumbIcon,
    footer: state.interface.footer,
  });
}

function loadStateFromStorage() {
  const override = asRecord(parseJson(safeGetItem(BRAND_OVERRIDE_STORAGE_KEY)));
  state.paletteId =
    asPaletteId(override.paletteId) ?? KUBUDDY_DEFAULT_PALETTE_ID;
  state.brandColor = asHex(override.brandColor);

  const globalState = readGlobalState();
  state.assemblySize = asAssemblySize(globalState.assemblySize) ?? 'default';
  state.mode = asDarkMode(globalState.isDark) ?? 'system';
  state.interface.collapse = asBoolean(globalState.isCollapse, false);
  state.interface.accordion = asBoolean(globalState.accordion, true);
  state.interface.breadcrumb = asBoolean(globalState.breadcrumb, true);
  state.interface.breadcrumbIcon = asBoolean(globalState.breadcrumbIcon, true);
  state.interface.footer = asBoolean(globalState.footer, true);
}

function buildThemePreferencePatch() {
  const palette = currentPalette.value;
  return {
    theme: {
      mode: MODE_TO_VBEN[state.mode],
      colorPrimary: currentPrimary.value,
      colorSuccess: palette.success,
      colorWarning: palette.warning,
      colorDestructive: palette.danger,
    },
  };
}

function pushThemeColors() {
  const palette = currentPalette.value;
  updatePreferences({
    theme: {
      colorPrimary: currentPrimary.value,
      colorSuccess: palette.success,
      colorWarning: palette.warning,
      colorDestructive: palette.danger,
    },
  });
}

interface RgbColor {
  b: number;
  g: number;
  r: number;
}

/**
 * 原版暗色方向混合（目标 #141414）的实测舍入口径：
 * 目标通道等效 20.5 而不是 20（350 个变量逐一比对 0 偏差；
 * 例：#395a8f 80% + #141414 → #324c77，用 20 会得到 #324c76）。
 * 亮色方向（目标 #ffffff）仍为精确 255。
 */
const DARK_MIX_TARGET_CHANNEL = 20.5;

function parseHexColor(hex: string): null | RgbColor {
  const normalized = normalizeHex(hex);
  if (!normalized) return null;
  if (normalized === DARK_MIX_TARGET) {
    return {
      b: DARK_MIX_TARGET_CHANNEL,
      g: DARK_MIX_TARGET_CHANNEL,
      r: DARK_MIX_TARGET_CHANNEL,
    };
  }
  return {
    b: Number.parseInt(normalized.slice(5, 7), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    r: Number.parseInt(normalized.slice(1, 3), 16),
  };
}

/** 原版 palette 变体生成：sRGB 线性混合 + Math.round。 */
function mixHex(base: string, target: string, weightPercent: number): string {
  const from = parseHexColor(base);
  const to = parseHexColor(target);
  if (!from || !to) return base;
  const weight = weightPercent / 100;
  const channel = (a: number, b: number) => {
    return Math.min(
      255,
      Math.max(0, Math.round(a * (1 - weight) + b * weight)),
    );
  };
  const toHex = (value: number) => {
    return value.toString(16).padStart(2, '0');
  };
  return `#${toHex(channel(from.r, to.r))}${toHex(channel(from.g, to.g))}${toHex(channel(from.b, to.b))}`;
}

function applyThemeVariables() {
  const root = document.documentElement;
  if (!root) return;

  const palette = currentPalette.value;
  const bases: Record<ColorName, string> = {
    primary: currentPrimary.value,
    success: palette.success,
    warning: palette.warning,
    danger: palette.danger,
    info: palette.info,
  };
  const isDark = root.classList.contains('dark');
  const lightTarget = isDark ? DARK_MIX_TARGET : LIGHT_MIX_TARGET;
  const darkTarget = isDark ? '#ffffff' : DARK_MIX_TARGET;
  const darkWeight = isDark ? 20 : 30;

  for (const name of COLOR_NAMES) {
    const base = bases[name];
    root.style.setProperty(`--el-color-${name}`, base);
    for (let i = 1; i <= 9; i++) {
      root.style.setProperty(
        `--el-color-${name}-light-${i}`,
        mixHex(base, lightTarget, i * 10),
      );
    }
    root.style.setProperty(
      `--el-color-${name}-dark-2`,
      mixHex(base, darkTarget, darkWeight),
    );
  }

  root.style.setProperty('--kb-brand-color', bases.primary);
  // 不受 global.css 里 `html:root .light { --el-color-primary: #409eff }` 覆盖的当前主题色：
  // 供顶栏/侧栏（元素自带 .light 主题类）等必须吃动态主色的组件使用。
  root.style.setProperty('--kb-current-primary', bases.primary);
  root.style.setProperty(
    '--kb-current-primary-soft',
    mixHex(bases.primary, lightTarget, 90),
  );
  root.style.setProperty('--kb-palette-accent', palette.accent);
  root.style.setProperty('--kb-palette-accent-dark', palette.accentDark);

  for (const [name, value] of Object.entries(THEME_VARIABLE_MAPPINGS)) {
    if (name === '--el-menu-active-color' && isDark) {
      root.style.setProperty(name, 'var(--kb-color-emphasis)');
      continue;
    }
    root.style.setProperty(name, value);
  }
}

/** 把原版根类名 kb-size--{default|large|small} 挂到 html（组件/弹层都在其下）。 */
function applyAssemblySize() {
  const root = document.documentElement;
  if (!root) return;
  root.classList.remove('kb-size--default', 'kb-size--large', 'kb-size--small');
  root.classList.add(`kb-size--${state.assemblySize}`);
}

function ensureInitialized() {
  if (initialized) return;
  initialized = true;

  loadStateFromStorage();

  // 必须在 sync 之前建立：hook 的 watcher 会先写一部分 --el-color-*，
  // 我们的 post watcher 随后覆盖成原版完整 5 色 × 12 变量。
  watch(
    () => preferences.theme.mode,
    () => {
      applyThemeVariables();
    },
    { flush: 'post' },
  );
  watch(
    () => preferences.theme,
    () => {
      applyThemeVariables();
    },
    { flush: 'post' },
  );

  updatePreferences({
    ...buildThemePreferencePatch(),
    breadcrumb: {
      enable: state.interface.breadcrumb,
      showIcon: state.interface.breadcrumbIcon,
    },
    footer: {
      enable: state.interface.footer,
    },
    navigation: {
      accordion: state.interface.accordion,
    },
    sidebar: {
      collapsed: state.interface.collapse,
    },
  });

  persistGlobalFromState();
  applyThemeVariables();
  applyAssemblySize();
}

export function selectPalette(paletteId: KubuddyPaletteId) {
  if (KUBUDDY_PALETTES.every((item) => item.id !== paletteId)) return;
  state.paletteId = paletteId;
  state.brandColor = null;
  writeBrandOverride({ paletteId });
  persistGlobalFromState();
  pushThemeColors();
  applyThemeVariables();
}

export function setBrandColor(color: null | string) {
  if (!color) {
    state.brandColor = null;
    writeBrandOverride({ paletteId: state.paletteId });
    persistGlobalFromState();
    pushThemeColors();
    applyThemeVariables();
    return;
  }

  const normalized = normalizeHex(color);
  if (!normalized) return;

  const matchedPalette = KUBUDDY_PALETTES.find(
    (item) => item.primary.toLowerCase() === normalized,
  );
  if (matchedPalette) {
    state.paletteId = matchedPalette.id;
    state.brandColor = normalized;
  } else {
    state.brandColor = normalized;
  }

  writeBrandOverride({
    paletteId: state.paletteId,
    brandColor: normalized,
  });
  persistGlobalFromState();
  pushThemeColors();
  applyThemeVariables();
}

export function resetBrandTheme() {
  state.paletteId = KUBUDDY_DEFAULT_PALETTE_ID;
  state.brandColor = null;
  writeBrandOverride(null);
  persistGlobalFromState();
  pushThemeColors();
  applyThemeVariables();
  ElMessage.success('已重置品牌主题');
}

export function setDarkMode(mode: KubuddyDarkMode) {
  if (mode !== 'system' && mode !== 'white' && mode !== 'dark') return;
  state.mode = mode;
  writeGlobalState({ isDark: mode });
  updatePreferences({ theme: { mode: MODE_TO_VBEN[mode] } });
  applyThemeVariables();
}

export function setAssemblySize(size: KubuddyAssemblySize) {
  if (size !== 'default' && size !== 'large' && size !== 'small') return;
  state.assemblySize = size;
  writeGlobalState({ assemblySize: size });
  applyAssemblySize();
}

export function setMenuCollapsed(value: boolean) {
  state.interface.collapse = value;
  writeGlobalState({ isCollapse: value });
  updatePreferences({ sidebar: { collapsed: value } });
}

export function setMenuAccordion(value: boolean) {
  state.interface.accordion = value;
  writeGlobalState({ accordion: value });
  updatePreferences({ navigation: { accordion: value } });
}

export function setBreadcrumbVisible(value: boolean) {
  state.interface.breadcrumb = value;
  writeGlobalState({ breadcrumb: value });
  updatePreferences({ breadcrumb: { enable: value } });
}

export function setBreadcrumbIconVisible(value: boolean) {
  state.interface.breadcrumbIcon = value;
  writeGlobalState({ breadcrumbIcon: value });
  updatePreferences({ breadcrumb: { showIcon: value } });
}

export function setFooterVisible(value: boolean) {
  state.interface.footer = value;
  writeGlobalState({ footer: value });
  updatePreferences({ footer: { enable: value } });
}

export function useKubuddyTheme() {
  ensureInitialized();
  return {
    currentPalette,
    currentPrimary,
    palettes: KUBUDDY_PALETTES,
    state,
  };
}
