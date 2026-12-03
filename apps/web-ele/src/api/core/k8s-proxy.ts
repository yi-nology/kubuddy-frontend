import { requestClient } from '#/api/request';

/**
 * KuboardProxy 端口代理（对应上游 K8sProxyController）。
 *
 * 上游真相源：
 *   - cn/kuboard/k8s/proxy/KuboardProxyController.java
 *     （proxy-discover 1 条 + 5 条同形转发路由 GET/POST/PUT/PATCH/DELETE）；
 *   - 原版 bundle：kuboard-proxy-DP7Y9RI7.js（客户端 lib）、
 *     KuboardProxy-4sR22e5z.js（对话框）、AddonQuickLinks-Q9_g_NEv.js（快捷链接）。
 *
 * 语义要点：
 *   - proxy-discover 返回 {service, sign, cookieTTL, clusterIP, userHeader,
 *     groupsHeader, disableRebase, clusterName}；sign 是
 *     'userHeader.groupsHeader.cookieTTL.<encoded>.disableRebase.<HMAC>' 的 base64，
 *     必须写进 **KuboardProxy cookie** 才能被转发路由接受；
 *   - 转发路由的路径段是 '{protocol}:{name}:{port}'（三者在**同一段**里用冒号分隔），
 *     所以 protocol 只拼 'http'，冒号由这里补；
 *   - 转发前还有**命名空间级鉴权**（resource 名 + '/proxy'，verb 由 HTTP 方法决定）
 *     ⇒ 浏览器直接导航到代理 URL 不行：会话令牌走 Authorization 头，导航带不了
 *     自定义头（本仓鉴权只认 Bearer，不认 cookie/query，见 pkg/auth）。
 *     因此这里一律走 requestClient（自带 Bearer），要「在页面里看效果」时
 *     再用返回的 Blob 造 URL 打开。
 */

/** proxy-discover 的响应（字段顺序对齐后端 orderedmap）。 */
export interface KuboardProxyDiscovery {
  /** 被代理对象原样（Service/Pod 的 k8s 对象）。 */
  service?: any;
  /** 写进 KuboardProxy cookie 的签名串。 */
  sign?: string;
  /** cookie 过期时间（后端 proxyTTLLayout 格式的绝对时间）。 */
  cookieTTL?: string;
  /** 目标 IP（Service 取 spec.clusterIP，Pod 取 status.podIP）。 */
  clusterIP?: string;
  /** 注入上游应用的用户名头名（注解 proxy.kuboard.cn/auth-header-user-<port>）。 */
  userHeader?: string;
  /** 注入上游应用的组名头名。 */
  groupsHeader?: string;
  /** 是否禁用路径重写（字符串 'true'/'false'）。 */
  disableRebase?: string;
  /** 集群名（转发路径第一段要用名字而非 uid）。 */
  clusterName?: string;
}

/** 代理 cookie 名（后端写死 KuboardProxy）。 */
export const PROXY_COOKIE_NAME = 'KuboardProxy';

/** 转发路由支持的 HTTP 方法（后端 5 条同形路由）。 */
export type ProxyMethod = 'DELETE' | 'GET' | 'PATCH' | 'POST' | 'PUT';

/** 服务发现：拿代理配置 + 签名（GET …/proxy-discover/{port}）。 */
export function proxyDiscover(params: {
  clusterId: string;
  name: string;
  namespace: string;
  port: number | string;
  /** 'services' 或 'pods'。 */
  resource: string;
}) {
  const url =
    '/k8s-proxy/' + encodeURIComponent(params.clusterId) +
    '/api/v1/namespaces/' + encodeURIComponent(params.namespace) +
    '/' + encodeURIComponent(params.resource) +
    '/' + encodeURIComponent(params.name) +
    '/proxy-discover/' + encodeURIComponent(String(params.port));
  return requestClient.get<KuboardProxyDiscovery>(url);
}

/**
 * 拼转发 URL（不含 origin）。
 *
 * @param cluster 集群**名字**（discover 返回的 clusterName）或 uid —— 后端两者都认
 * @param protocol 协议（'http' / 'https'），末尾冒号可有可无
 */
export function buildProxyPath(params: {
  cluster: string;
  name: string;
  namespace: string;
  path?: string;
  port: number | string;
  protocol: string;
  resource: string;
}): string {
  const prefix = params.protocol.replace(/:+$/, '');
  const raw = (params.path || '').replace(/^\/+/, '');
  // 转发路由只匹配 `/proxy/…`；省略尾斜杠会被静态兜底当成 404
  const sub = '/' + raw;
  return (
    '/k8s-proxy/' + encodeURIComponent(params.cluster) +
    '/api/v1/namespaces/' + encodeURIComponent(params.namespace) +
    '/' + encodeURIComponent(params.resource) +
    '/' + prefix + ':' + encodeURIComponent(params.name) + ':' + encodeURIComponent(String(params.port)) +
    '/proxy' + sub
  );
}

/** 把 discover 拿到的 sign 写进 cookie（域名/路径按当前站点）。 */
export function setProxyCookie(sign: string) {
  if (!sign) {
    return;
  }
  // eslint-disable-next-line unicorn/no-document-cookie -- 后端只从 Cookie 里读 KuboardProxy 签名，没有别的写入口
  document.cookie = PROXY_COOKIE_NAME + '=' + sign + '; path=/';
}

/** 清除代理 cookie（关闭对话框时收尾，避免残留签名）。 */
export function clearProxyCookie() {
  // eslint-disable-next-line unicorn/no-document-cookie -- 同 setProxyCookie：签名只存 Cookie
  document.cookie =
    PROXY_COOKIE_NAME + '=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
}

/** 一次代理调用的结果（requestClient 只回响应体，这里补状态码与内容类型）。 */
export interface ProxyCallResult {
  body: any;
  contentType: string;
  status: number;
}

/**
 * 经代理发一次请求（5 种方法都走这里）。
 *
 * 后端把上游的响应**原样回写**（状态码 + 响应体都不改写）⇒ 上游返回
 * HTML/纯文本时 requestClient 的信封拆解不会命中，body 就是原始字符串。
 */
export async function callProxy(params: {
  body?: string;
  method: ProxyMethod;
  path: string;
}): Promise<ProxyCallResult> {
  const hasBody = params.body !== undefined && params.body !== '';
  const res: any = await requestClient.request(params.path, {
    data: hasBody ? params.body : undefined,
    headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
    method: params.method,
    responseReturn: 'raw',
    timeout: 60_000,
  });
  const headers = res?.headers ?? {};
  return {
    body: res?.data,
    contentType: String(headers['content-type'] ?? ''),
    status: Number(res?.status ?? 0),
  };
}
