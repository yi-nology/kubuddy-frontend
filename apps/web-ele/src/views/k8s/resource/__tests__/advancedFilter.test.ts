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
 * oxfmt 会把过长的属性拆成多行（2026-12-11 全仓重排版）⇒ 断言跨行表达式时
 * 用「折叠空白」后的源码比对，避免纯格式化漂移把护栏打红。
 */
const pageFlat = page.replaceAll(/\s+/g, ' ');

describe('b2 高级筛选区', () => {
  it('名称占位符按缓存族 UI 切换（缓存族模糊 / 直连族精确）', () => {
    // 原版口径按 u.isCached（服务端 resourceCached）给占位符，不是按取数族：
    // namespaces 是 force-direct 取数 + 缓存族 UI ⇒ 模糊匹配
    // （20 环境原版实测：名称（模糊匹配）/ 开始时间 / 结束时间）。
    expect(page).toContain(
      "cachedUi ? '名称（模糊匹配）' : '名称（精确匹配）'",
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
    expect(pageFlat).toContain(
      'v-if="cachedUi && searchItemVisible(\'createTime\')" label="创建时间"',
    );
  });

  it('时区 / 异常负载优先显示按原版 ProTable 折叠口径给', () => {
    // 原版（v4.3.7.2 产物反查 + 20 环境活体实测）：搜索区列 = 有 search.el 或
    // search.render 的列 ⇒ 名称恒在，创建时间/时区/异常负载优先显示只在缓存族有；
    // 收起态只露前 cols−1 项（lg=2 / xl=3），点「展开」全显。
    expect(page).toContain(
      'v-if="cachedUi && searchItemVisible(\'timeZone\')"',
    );
    expect(page).toContain(
      'v-if="showAbnormalFirst && searchItemVisible(\'abnormal\')"',
    );
    expect(page).toContain('active-text="是"');
    expect(page).toContain('inactive-text="否"');
  });

  it('搜索列计数与折叠可见项数按原版 cols 口径', () => {
    // 原版 Grid：按钮出现 ⟺ 搜索列**累计 span** ≥ cols[断点]；
    // 折叠可见 ⟺ 该项累计 span < cols[断点]（跨列项占多格，如「失效时间」span=2）。
    expect(page).toContain(
      'const total = searchItems.value.reduce((sum, i) => sum + i.span, 0);',
    );
    expect(page).toContain('return cumulative < cols;');
  });

  it('events 页：失效时间（跨 2 列）+ 类型 两项（对齐原版 events 组件）', () => {
    expect(page).toContain("searchItemVisible('deleteTime')");
    expect(page).toContain('v-model:alive-type="aliveType"');
    expect(page).toContain('v-model:delete-time="deleteTimeRange"');
    expect(page).toContain("searchItemVisible('type')");
    expect(page).toContain('<el-option label="正常" value="Normal" />');
    expect(page).toContain('<el-option label="警告" value="Warning" />');
    // 请求参数：失效时间区间 + 事件类型（后端 column1 等值过滤）
    expect(page).toContain('deleteTimeStart: deleteTimeRange.value[0]');
    expect(page).toContain('deleteTimeEnd: deleteTimeRange.value[1]');
    expect(page).toContain('column1: eventType.value');
  });

  it('展开 / 合并按钮（原版 el-button--primary is-link + search-isOpen）', () => {
    expect(page).toContain('class="search-isOpen"');
    // 原版口径：按钮出现 ⟺ 搜索列数 ≥ cols[断点]（3 项页 lg 有、xl 无；
    // 4 项页 lg/xl 都有）⇒ 按钮可见性不按 cachedUi 判。
    expect(page).toContain('v-if="searchToggleVisible"');
    expect(page).toContain("{{ advancedOpen ? '合并' : '展开' }}");
    expect(page).toContain('@click="advancedOpen = !advancedOpen"');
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
