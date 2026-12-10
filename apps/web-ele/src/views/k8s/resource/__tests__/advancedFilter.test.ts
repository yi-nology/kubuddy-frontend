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

  it('创建时间只在缓存族给（直连接口不带 createTimeStart/End）', () => {
    expect(page).toContain('v-if="!directList" label="创建时间"');
  });

  it('时区与异常负载优先显示在点「展开」之后才出现', () => {
    // ⚠️ 43 原版实测（2026-12-10）：开关显示「展开」（折叠态）时，「时区」与
    //    「异常负载优先显示」**依然可见** ⇒ 这两项不受 advancedOpen 控制。
    expect(page).toContain('v-if="!directList" label="时区"');
    expect(page).toContain('v-if="showAbnormalFirst"');
    expect(page).toContain('active-text="是"');
    expect(page).toContain('inactive-text="否"');
  });

  it('展开 / 合并按钮（原版 el-button--primary is-link + search-isOpen）', () => {
    expect(page).toContain('class="search-isOpen"');
    // ⚠️ 43 原版实测（2026-12-09，nodes 页）：可折叠项（异常负载优先显示）不存在时，
    //    原版开关显示「展开」而不是「合并」⇒ 文案必须与 showAbnormalFirst 联动，
    //    不能只按 advancedOpen 判定。点开/收起也只在有可折叠项时生效。
    expect(page).toContain(
      "{{ advancedOpen && showAbnormalFirst ? '合并' : '展开' }}",
    );
    expect(page).toContain(
      '@click="showAbnormalFirst && (advancedOpen = !advancedOpen)"',
    );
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
