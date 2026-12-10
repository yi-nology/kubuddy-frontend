import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * B2 / B8 的源码级回归护栏。
 *
 * 原版取证见 kubuddy-service/docs/comparison-2026-12-09/README.md 的 B2 / B8 两条，
 * 以及 evidence/orig-expand2.json（点「展开」后 formLabels 由「名称 / 创建时间」
 * 变成「名称 / 创建时间 / 时区 / 异常负载优先显示」，按钮文案 展开 → 合并）。
 *
 * 复刻此前只有「名称 + 存活对象」两个筛选项、且没有「合并」态；B8 的 HPA Reference
 * 单元格也不可点。这里只做「源码里必须还在」的断言，防止后续重构把它们悄悄删掉。
 */
function src(rel: string): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const hit = join(dir, rel);
    if (existsSync(hit)) return readFileSync(hit, 'utf8');
    const parent = resolve(dir, '..');
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`找不到 ${rel}`);
}

const page = src('apps/web-ele/src/views/k8s/resource/index.vue');

/**
 * 上游 oxfmt 会把过长的属性拆成多行（2026-12-11 全仓重排版）⇒ 断言较长表达式时
 * 改用「折叠空白」后的源码比对，避免纯格式化漂移把护栏打红。
 */
const pageFlat = page.replaceAll(/\s+/g, ' ');

describe('b2 高级筛选区', () => {
  it('名称占位符按族切换（缓存族模糊 / 直连族精确）', () => {
    expect(page).toContain(
      "directList ? '名称（精确匹配）' : '名称（模糊匹配）'",
    );
  });

  it('创建时间：datetimerange + 原版 valueFormat + 占位符 + defaultTime', () => {
    expect(page).toContain('type="datetimerange"');
    expect(page).toContain('value-format="YYYY-MM-DD HH:mm:ss"');
    expect(page).toContain('range-separator="至"');
    expect(page).toContain('start-placeholder="开始时间"');
    expect(page).toContain('end-placeholder="结束时间"');
    expect(page).toContain(':default-time="CREATE_TIME_DEFAULT"');
  });

  it('创建时间按缓存族 UI 给（含 namespaces：force-direct 取数 + 缓存族组件）', () => {
    // 原版按 u.isCached 门控，与 forceDirect 无关 ⇒ namespaces 也有该字段
    // （r9 原版 formLabels = [名称, 创建时间]）；直连接口不带 createTimeStart/End，
    // 该筛选在直连页不发参（与原版 Spring 忽略未声明参数的行为一致）。
    expect(page).toContain('v-if="cachedUi" label="创建时间"');
  });

  it('时区：缓存族常驻（cabbebb 产品口径）+ namespaces 按折叠口径给', () => {
    // ⚠️ 43 原版实测（2026-12-10）+ cabbebb 产品决定：缓存族（!directList）的
    //    「时区」常驻，不受 advancedOpen 控制。
    // namespaces（r9 20 环境）：收起态 1440 只露 [名称, 创建时间]、1920 露 3 项，
    //    点「展开」后时区出现 ⇒ advancedOpen || collapsedCount >= 3。
    expect(pageFlat).toContain(
      '!directList || (cachedUi && (advancedOpen || collapsedCount >= 3))',
    );
    expect(page).toContain('v-if="showAbnormalFirst"');
    expect(page).toContain('active-text="是"');
    expect(page).toContain('inactive-text="否"');
  });

  it('展开 / 合并按钮（原版 el-button--primary is-link + search-isOpen）', () => {
    expect(page).toContain('class="search-isOpen"');
    // ⚠️ 43 原版实测（2026-12-09，nodes 页）：可折叠项（异常负载优先显示）不存在时，
    //    原版开关显示「展开」而不是「合并」⇒ 文案不能只按 advancedOpen 判定。
    // 折叠可控面（advancedFoldable）：工作负载页（文案翻转）+ namespaces（控制时区显隐）；
    //    纯直连族无按钮、缓存族非工作负载页点开不翻文案（cabbebb 常驻口径）。
    expect(page).toContain(
      "{{ advancedOpen && advancedFoldable ? '合并' : '展开' }}",
    );
    expect(page).toContain(
      '@click="advancedFoldable && (advancedOpen = !advancedOpen)"',
    );
    // 按钮可见性 = 缓存族 UI（namespaces 也有；纯直连族没有 —— 原版无溢出则不渲染）。
    expect(page).toContain('v-if="cachedUi"');
    // force-direct 页不渲染缓存/直查横幅（原版 !forceDirect 条件）。
    expect(page).toContain('v-else-if="!forceDirect"');
  });

  it('请求参数：异常负载优先显示 + 创建时间范围都进缓存族列表请求', () => {
    expect(page).toContain('abnormalFirstParam()');
    expect(page).toContain('...createTimeParams()');
  });
});

describe('b8 HPA Reference 可点', () => {
  it('reference 列映射到 referenceLink 插槽', () => {
    // 断言两个语义片段而非整段单行文本：该三元表达式会随 oxfmt 折行，
    // 绑死单行写法会让格式化把用例变红。
    expect(page).toContain("c.field === 'reference'");
    expect(page).toContain("{ slots: { default: 'referenceLink' } }");
  });

  it('有 scaleTargetRef 才可点，跳被伸缩对象详情', () => {
    expect(page).toContain('v-if="referenceTarget(row)"');
    expect(page).toContain('@click.stop="goReference(row)"');
  });
});
