#!/usr/bin/env python3
"""资源全景图 A/B 对比：python3 kb_rm_diff.py orig.json mine.json"""
import json
import sys


def load(p):
    return json.load(open(p, encoding='utf-8'))


def sset(v):
    if isinstance(v, list):
        return sorted(set(str(x) for x in v if x))
    return v


def cmp_field(path, a, b, diffs):
    if a == b:
        return
    diffs.append((path, a, b))


def main():
    if len(sys.argv) < 3:
        print('用法: kb_rm_diff.py <orig.json> <mine.json>')
        return 2
    o, m = load(sys.argv[1]), load(sys.argv[2])
    diffs = []

    # 1) 页面快照
    po, pm = o.get('page') or {}, m.get('page') or {}
    for key in ('title',):
        cmp_field('page.' + key, po.get(key), pm.get(key), diffs)
    for key in ('tags', 'buttons', 'buttonTitles', 'placeholders', 'selectValues', 'tabs'):
        cmp_field('page.' + key, sset(po.get(key)), sset(pm.get(key)), diffs)
    for key in ('checks',):
        fmt = lambda arr: sorted((c.get('label'), c.get('checked')) for c in (arr or []))
        cmp_field('page.' + key, fmt(po.get(key)), fmt(pm.get(key)), diffs)
    # 计数（节点/边/组）
    co, cm = po.get('counts') or {}, pm.get('counts') or {}
    for key in ('svgGroups', 'svgNodes', 'svgEdges', 'flowNodes', 'flowGroups', 'svgTexts', 'classNode', 'classGroup'):
        cmp_field('counts.' + key, co.get(key), cm.get(key), diffs)
    # svg 文本（含分组标签/徽标数/chips 文本）
    cmp_field('counts.svgTextSample', sset(co.get('svgTextSample')), sset(cm.get('svgTextSample')), diffs)

    # 2) 弹层 / 抽屉 / 右键菜单
    for key in ('sourcePicker', 'relationPicker', 'statusSelect', 'groupSelect', 'drawer', 'contextMenu'):
        a, b = o.get(key) or {}, m.get(key) or {}
        cmp_field(key + '.opened', a.get('opened'), b.get('opened'), diffs)
        if a.get('opened') and b.get('opened'):
            for sub in ('text',):
                cmp_field(key + '.' + sub, (a.get(sub) or '')[:2000], (b.get(sub) or '')[:2000], diffs)
            for sub in ('checks', 'buttons', 'tags', 'items'):
                if sub == 'checks':
                    fmt = lambda arr: sorted((c.get('label'), c.get('checked')) for c in (arr or []))
                    cmp_field(key + '.' + sub, fmt(a.get(sub)), fmt(b.get(sub)), diffs)
                else:
                    cmp_field(key + '.' + sub, sset(a.get(sub)), sset(b.get(sub)), diffs)

    # 3) 控制台错误
    cmp_field('consoleErrors', sset(o.get('consoleErrors')), sset(m.get('consoleErrors')), diffs)

    for path, a, b in diffs:
        print(f'== {path}')
        print(f'   原版: {a}')
        print(f'   复刻: {b}')
    print(f'\n共比较完成，{len(diffs)} 处差异')
    return 0


if __name__ == '__main__':
    sys.exit(main())
