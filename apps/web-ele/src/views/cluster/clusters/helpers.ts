/**
 * 集群列表页的取值 / 文案口径（与视图分离，便于单测取证）。
 *
 * 文案来源：原版 Kuboard v4.3.7.1 前端 bundle
 *   app-extracted/public/assets/js/index-8E-ewyVQ.js 里的
 *   KuboardClusterImportTypeEnumWrapper / KuboardClusterImportStatusEnumWrapper /
 *   KuboardClusterHealthStatusEnumWrapper 的 localeDict.zh 与 tagTypeDict（逐字对齐）。
 */

export type TagType = 'danger' | 'info' | 'success' | 'warning';

export interface InfoItem {
  kind?: 'tag';
  label: string;
  /** 4 列栅格里占的列数（默认 1；API Server / 检查时间 / 描述占 2）。 */
  span?: number;
  tagType?: TagType;
  text: string;
}

/** 导入方式（原版：kubeconfig → kubeconfig 文件导入，token → Secret Token 导入）。 */
export const IMPORT_TYPE_TEXT: Record<string, string> = {
  kubeconfig: 'kubeconfig 文件导入',
  token: 'Secret Token 导入',
};

/** 导入状态（原版：failed/success/importing）。 */
export const IMPORT_STATUS_MAP: Record<
  string,
  { tagType: TagType; text: string }
> = {
  failed: { tagType: 'danger', text: '导入失败' },
  importing: { tagType: 'warning', text: '正在导入' },
  success: { tagType: 'success', text: '导入成功' },
};

/** 集群状态（原版：error/unknown/ready）。 */
export const HEALTH_STATUS_MAP: Record<
  string,
  { tagType: TagType; text: string }
> = {
  error: { tagType: 'danger', text: '失联' },
  ready: { tagType: 'success', text: '就绪' },
  unknown: { tagType: 'info', text: '未知' },
};

export function importTypeText(value: unknown): string {
  const key = String(value ?? '');
  if (!key) return '';
  return IMPORT_TYPE_TEXT[key] ?? key;
}

/** 未知取值不吞掉：原样回显并给 info 标签（防新增枚举值时显示空白）。 */
export function importStatusOf(
  value: unknown,
): null | { tagType: TagType; text: string } {
  const key = String(value ?? '');
  if (!key) return null;
  return IMPORT_STATUS_MAP[key] ?? { tagType: 'info', text: key };
}

export function healthStatusOf(
  value: unknown,
): null | { tagType: TagType; text: string } {
  const key = String(value ?? '');
  if (!key) return null;
  return HEALTH_STATUS_MAP[key] ?? { tagType: 'info', text: key };
}

/** 相对时间（对齐原版：刚刚 / N 秒前 / N 分钟前 / N 小时前 / N 天前）。 */
export function ageText(ts: number, now: number = Date.now()): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diff = Math.max(0, now - ts);
  const sec = Math.floor(diff / 1000);
  if (sec < 5) return '刚刚';
  if (sec < 60) return `${sec} 秒前`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  const hour = Math.floor(min / 60);
  if (hour < 24) return `${hour} 小时前`;
  return `${Math.floor(hour / 24)} 天前`;
}

/** 集群版本：status.k8sVersion 是对象（gitVersion 等），空对象表示尚未采到。 */
export function k8sVersionText(value: unknown): string {
  if (!value) return '';
  if (typeof value === 'string') return value;
  const v = value as Record<string, string>;
  return v.gitVersion ?? v.version ?? '';
}

/** 列表行（扁平化后供 vxe 列渲染与展开卡片共用）。 */
export interface ClusterRow {
  __raw?: any;
  apiServerUrl: string;
  createdAt: number;
  createdAtRaw: string;
  description: string;
  healthStatusReason: string;
  importStatus: string;
  importType: string;
  k8sVersion: string;
  lastCheckTime: string;
  name: string;
  status: string;
  timeZone: string;
  uid: string;
}

export function toRow(c: any): ClusterRow {
  const createdAt = String(c?.metadata?.createTime ?? '');
  return {
    __raw: c,
    apiServerUrl: c?.spec?.apiServerUrl ?? '',
    createdAt: new Date(createdAt).getTime() || 0,
    createdAtRaw: createdAt,
    description: c?.spec?.description ?? '',
    healthStatusReason: c?.status?.healthStatusReason ?? '',
    importStatus: c?.status?.importStatus ?? '',
    importType: c?.spec?.importType ?? '',
    k8sVersion: k8sVersionText(c?.status?.k8sVersion),
    lastCheckTime: c?.status?.healthStatusLastCheckTime ?? '',
    name: c?.metadata?.name ?? '',
    status: c?.status?.status ?? '',
    timeZone: c?.spec?.timeZone ?? '',
    uid: c?.metadata?.uid ?? '',
  };
}

/** 「集群信息」卡片字段（顺序同原版截图；空值按原版——失联原因缺省「正常」）。 */
export function infoItems(row: ClusterRow): InfoItem[] {
  const health = healthStatusOf(row.status);
  const imported = importStatusOf(row.importStatus);
  return [
    { label: '编号', text: row.uid || '-' },
    { label: '集群名称', text: row.name || '-' },
    { label: '集群版本', text: row.k8sVersion || '-' },
    health
      ? {
          kind: 'tag',
          label: '集群状态',
          tagType: health.tagType,
          text: health.text,
        }
      : { label: '集群状态', text: '-' },
    { label: '导入方式', text: importTypeText(row.importType) || '-' },
    imported
      ? {
          kind: 'tag',
          label: '导入状态',
          tagType: imported.tagType,
          text: imported.text,
        }
      : { label: '导入状态', text: '-' },
    { label: 'API Server', span: 2, text: row.apiServerUrl || '-' },
    { label: '时区', text: row.timeZone || '-' },
    { label: '检查时间', span: 2, text: row.lastCheckTime || '-' },
    { label: '失联原因', text: row.healthStatusReason || '正常' },
    { label: '描述', span: 2, text: row.description || '-' },
  ];
}
