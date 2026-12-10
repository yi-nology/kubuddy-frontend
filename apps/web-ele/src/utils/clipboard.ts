/**
 * 复制到剪贴板 —— 逐条对齐原版 kuboard v4.3.7.1 的两处实现。
 *
 * 1) 写入策略（index-BKoGh5c-.js 的 `Bz()`）：
 *    · 优先 `navigator.clipboard.writeText`，**但只在安全上下文
 *      （HTTPS / localhost）下用** —— 否则浏览器根本没这个 API 或直接抛错；
 *    · 其余情况回落 `textarea + document.execCommand('copy')`。
 *      ⇒ 内网 http 部署（如 http://10.10.10.22:30893）必须走这条回落，
 *        只写 clipboard 会 100% 复制失败。
 *
 * 2) 提示语义（v-copy 指令 `ZLe()`）：
 *    · 空值直接返回、不提示；
 *    · 成功提示「复制成功」；
 *    · 失败**只 console.error**，不弹 toast。
 */
import { ElMessage } from '#/adapter/element-plus';

/** 安全上下文下的 clipboard 写入。 */
async function writeWithClipboard(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard) return false;
  if (typeof window === 'undefined' || !window.isSecureContext) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** textarea + execCommand 回落（原版 `XLe()`）。 */
function writeWithExecCommand(text: string): boolean {
  if (typeof document === 'undefined') return false;
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-9999px';
  area.style.left = '-9999px';
  area.style.opacity = '0';
  document.body.append(area);
  area.focus();
  area.select();
  area.setSelectionRange(0, text.length);
  // 两条路径（成功返回 / 抛错）都会赋值 ⇒ 不需要初值。
  let ok: boolean;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    area.remove();
  }
  return ok;
}

/** 写入剪贴板（不提示）。 */
export async function writeClipboard(text: unknown): Promise<boolean> {
  const value = String(text ?? '');
  if (value === '') return false;
  if (await writeWithClipboard(value)) return true;
  return writeWithExecCommand(value);
}

/**
 * 复制并给出原版同款提示。
 *
 * @param text 待复制文本；空值直接返回（原版语义：不动作、不提示）。
 */
export async function copyText(text: unknown): Promise<boolean> {
  const value = String(text ?? '');
  if (value === '') return false;
  const ok = await writeClipboard(value);
  if (ok) {
    ElMessage.success('复制成功');
  } else {
    console.error('复制操作不被支持或失败:', value);
  }
  return ok;
}
