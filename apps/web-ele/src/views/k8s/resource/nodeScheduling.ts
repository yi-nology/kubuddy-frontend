/**
 * 「节点调度」写入器：把节点选择的结果写进 YAML 的 **Pod 模板 spec**。
 *
 * 背景（ISSUE-127 ②）：上游 `k8s/list-nodes` 只被三个**表单控件**调用
 * （`NodeSelectionNode-*.js` 写 `spec.nodeName`、`NodeLabelSelector-*.js` 取全节点标签键、
 * `NodeSelectionMatchLabels-*.js` 生成 `nodeSelector` map），而它们全都住在原版的
 * 「创建应用向导」里（`PanePodTemplate` / `NodeSelectorSettings` / `AppsEditor` 一族）。
 * 本仓的资源新建/编辑是 **YAML 编辑**，没有那张表单 ⇒ 这里把两个可落地的控件
 * 复刻为对话框，落到 YAML 的对应位置：
 *
 *   - 「选择节点」   ⇒ 写 `<podSpec>.nodeName`；
 *   - 「选择标签」   ⇒ 合并进 `<podSpec>.nodeSelector`。
 *
 * 与上游的**有意偏差**（记在台账第二十九轮）：
 *   ① 上游是表单字段，赋值即**覆盖**；本仓是往用户已有 YAML 里写 ⇒ `nodeSelector`
 *      取**合并**（同键以新选择为准），避免一次操作抹掉用户已写的其它标签；
 *      `nodeName` 保持覆盖语义（该字段本就只能有一个值）。
 *   ② 上游传的 `resource` 是 `kind.toLowerCase() + 's'`；本仓直接用路由上权威的复数
 *      `resource`（后端只用它判鉴权作用域，语义等价且不会因缩写 kind 猜错复数）。
 */
import { parse, stringify } from 'yaml';

/** Pod 模板 spec 在对象里的可能位置（按出现概率排序）。 */
const POD_SPEC_PATHS: string[][] = [
  // Pod 本体
  ['spec'],
  // Deployment / StatefulSet / DaemonSet / ReplicaSet / Job
  ['spec', 'template', 'spec'],
  // CronJob
  ['spec', 'jobTemplate', 'spec', 'template', 'spec'],
];

function getIn(obj: any, path: string[]): any {
  let cur = obj;
  for (const key of path) {
    if (cur === null || typeof cur !== 'object') {
      return undefined;
    }
    cur = cur[key];
  }
  return cur;
}

function isPlainObject(value: any): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 定位对象里的 Pod 模板 spec。
 *
 * 判定顺序：Pod 本体（`kind === 'Pod'`）优先；否则按 `template` / `jobTemplate` 找。
 * 找不到返回 `null`（调用方给出可读错误，不静默写入错误位置）。
 */
export function locatePodSpec(doc: any): null | string[] {
  if (!isPlainObject(doc)) {
    return null;
  }
  const kind = String(doc.kind ?? '');
  if (kind === 'Pod' && isPlainObject(doc.spec)) {
    return ['spec'];
  }
  for (const path of POD_SPEC_PATHS) {
    const target = getIn(doc, path);
    if (isPlainObject(target)) {
      // 'spec' 只在 Pod 本体时成立（上面已判）；其余形态要求路径命中子树
      if (path.length === 1) {
        continue;
      }
      return path;
    }
  }
  return null;
}

/** 把 YAML 文本解析成对象（解析失败抛出带可读文案的错误）。 */
export function parseResourceYaml(yamlText: string): any {
  try {
    return parse(yamlText);
  } catch (error: any) {
    throw new Error(`YAML 解析失败：${error?.message ?? error}`, {
      cause: error,
    });
  }
}

/** 该 YAML 里是否存在可写入节点调度的 Pod 模板 spec。 */
export function hasPodSpec(yamlText: string): boolean {
  try {
    return locatePodSpec(parseResourceYaml(yamlText)) !== null;
  } catch {
    return false;
  }
}

function podSpecOf(yamlText: string): { doc: any; path: string[] } {
  const doc = parseResourceYaml(yamlText);
  const path = locatePodSpec(doc);
  if (!path) {
    throw new Error(
      '当前 YAML 里找不到 Pod 模板（Pod 的 spec 或工作负载的 spec.template.spec），请先补齐模板再选择节点',
    );
  }
  return { doc, path };
}

/** 写入 `nodeName`（覆盖语义，与上游表单字段一致）。 */
export function insertNodeName(
  yamlText: string,
  nodeName: string,
): { path: string; text: string } {
  const { doc, path } = podSpecOf(yamlText);
  const podSpec = getIn(doc, path);
  podSpec.nodeName = nodeName;
  return {
    path: `${path.join('.')}.nodeName`,
    text: stringify(doc, { lineWidth: 120 }),
  };
}

/** 合并写入 `nodeSelector`（同键以新选择为准，见文件头偏差 ①）。 */
export function insertNodeSelector(
  yamlText: string,
  selector: Record<string, string>,
): { path: string; text: string } {
  const { doc, path } = podSpecOf(yamlText);
  const podSpec = getIn(doc, path);
  const current = isPlainObject(podSpec.nodeSelector)
    ? podSpec.nodeSelector
    : {};
  podSpec.nodeSelector = { ...current, ...selector };
  return {
    path: `${path.join('.')}.nodeSelector`,
    text: stringify(doc, { lineWidth: 120 }),
  };
}

/** 读取当前的 `nodeName`（对话框用来预选）。 */
export function currentNodeName(yamlText: string): string {
  try {
    const doc = parseResourceYaml(yamlText);
    const path = locatePodSpec(doc);
    if (!path) {
      return '';
    }
    return String(getIn(doc, path)?.nodeName ?? '');
  } catch {
    return '';
  }
}

/** 读取当前的 `nodeSelector`（对话框用来预选标签）。 */
export function currentNodeSelector(yamlText: string): Record<string, string> {
  try {
    const doc = parseResourceYaml(yamlText);
    const path = locatePodSpec(doc);
    if (!path) {
      return {};
    }
    const value = getIn(doc, path)?.nodeSelector;
    if (!isPlainObject(value)) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [key, val] of Object.entries(value)) {
      out[key] = String(val);
    }
    return out;
  } catch {
    return {};
  }
}
