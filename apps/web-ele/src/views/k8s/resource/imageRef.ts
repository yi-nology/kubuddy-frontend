/**
 * 镜像引用解析（拆 { repo, tag, digest }）。
 *
 * 不能按 `split(':')` 的段数判断（#105）：
 *   - `nginx@sha256:abc...` 的 digest 会被当成 tag；
 *   - `localhost:5000/app` 的端口号会被当成 tag，仓库名被截成 `localhost`。
 *
 * 规则（OCI 引用）：
 *   1. 先按 `@` 拆出 digest；
 *   2. 余下的 name 里，最后一个 `/` 之后的片段若含 `:`，冒号后为 tag、前为 repo；
 *      否则没有 tag（`localhost:5000/app` 的 `:` 在最后一个 `/` 之前，是端口）；
 *   3. 仓库名（repo）不含 digest，可直接拼 `:${tag}` 得到新的镜像串。
 */
export interface ImageRefParts {
  digest: string;
  repo: string;
  tag: string;
}

export function splitImage(image: string): ImageRefParts {
  const s = (image ?? '').trim();
  if (!s) return { digest: '', repo: '', tag: '' };
  const at = s.indexOf('@');
  const nameRef = at !== -1 ? s.slice(0, at) : s;
  const digest = at !== -1 ? s.slice(at + 1) : '';
  const slash = nameRef.lastIndexOf('/');
  const last = slash !== -1 ? nameRef.slice(slash + 1) : nameRef;
  const colon = last.lastIndexOf(':');
  if (colon === -1) return { digest, repo: nameRef, tag: '' };
  return {
    digest,
    repo: nameRef.slice(0, slash + 1 + colon),
    tag: last.slice(colon + 1),
  };
}
