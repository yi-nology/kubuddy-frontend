#!/usr/bin/env python3
"""两侧页面扫描指纹 diff：python3 tools/kb_sweep_diff.py orig.json mine.json"""
import json
import sys


def load(p):
    d = json.load(open(p, encoding='utf-8'))
    return d.get('pages', {})


def norm(xs):
    return [x for x in xs if x]


def main():
    if len(sys.argv) < 3:
        print('用法: kb_sweep_diff.py <orig.json> <mine.json>')
        return 2
    o = load(sys.argv[1])
    m = load(sys.argv[2])
    paths = list(o.keys())
    for p in m:
        if p not in paths:
            paths.append(p)
    diffs = 0
    for p in paths:
        a = o.get(p)
        b = m.get(p)
        if a is None or b is None:
            print(f'== {p} :: 缺一侧（orig={a is not None} mine={b is not None}）')
            diffs += 1
            continue
        issues = []
        la, lb = norm(a.get('labels', [])), norm(b.get('labels', []))
        if la != lb:
            issues.append(f'筛选项: 原版={la} | 复刻={lb}')
        ta, tb = norm(a.get('toolbar', [])), norm(b.get('toolbar', []))
        if ta != tb:
            issues.append(f'工具条: 原版={ta} | 复刻={tb}')
        ha, hb = norm(a.get('ths', [])), norm(b.get('ths', []))
        if ha != hb:
            issues.append(f'表头: 原版={ha} | 复刻={hb}')
        if a.get('rows') != b.get('rows'):
            issues.append(f'行数: 原版={a.get("rows")} | 复刻={b.get("rows")}')
        ea, eb = a.get('consoleErrors', []) or [], b.get('consoleErrors', []) or []
        if len(ea) != len(eb):
            issues.append(f'控制台错误数: 原版={len(ea)} | 复刻={len(eb)} | 复刻样例={eb[:1]}')
        ta2 = (a.get('title') or '') + ' → ' + (b.get('title') or '')
        if a.get('title') != b.get('title'):
            issues.append(f'title: 原版={a.get("title")!r} | 复刻={b.get("title")!r}')
        if issues:
            diffs += 1
            print(f'== {p}')
            for it in issues:
                print('   - ' + it)
    print(f'\n共 {len(paths)} 页，{diffs} 页有差异')
    return 0


if __name__ == '__main__':
    sys.exit(main())
