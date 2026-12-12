#!/usr/bin/env python3
"""资源全景图 DOM 指标对比（离线）：python3 kb_cmp_diff.py cmp_orig_argus.json cmp_mine_argus.json

输入是采集侧的 cmp_*.json（nodeCards / byStatus / groups / groupsHead[]），
输出逐项差异：节点卡数、状态分布、分组数、组（标签+徽标+chips）多重集差异。
"""
import json
import sys
from collections import Counter


def load(p):
    return json.load(open(p, encoding='utf-8'))


def key_of(g):
    return (g.get('label'), g.get('badge'), tuple(g.get('chips') or []))


def main():
    if len(sys.argv) < 3:
        print('用法: kb_cmp_diff.py <orig.json> <mine.json>')
        return 2
    o, m = load(sys.argv[1]), load(sys.argv[2])
    diffs = []
    for f in ('nodeCards', 'groups'):
        if o.get(f) != m.get(f):
            diffs.append((f, o.get(f), m.get(f)))
    bo, bm = o.get('byStatus') or {}, m.get('byStatus') or {}
    if bo != bm:
        diffs.append(('byStatus', bo, bm))

    go = Counter(key_of(g) for g in (o.get('groupsHead') or []))
    gm = Counter(key_of(g) for g in (m.get('groupsHead') or []))
    only_o = go - gm
    only_m = gm - go
    same = sum((go & gm).values())
    total_diff = sum(only_o.values()) + sum(only_m.values())
    print("组多重集：原版 %d 组 / 复刻 %d 组，完全相同 %d 组，差异 %d 组" % (len(o.get('groupsHead') or []), len(m.get('groupsHead') or []), same, total_diff))
    for k, v in list(only_o.items())[:12]:
        print('  仅原版有:', k[0], '| 徽标', k[1], '| chips', list(k[2])[:6], f'(×{v})')
    for k, v in list(only_m.items())[:12]:
        print('  仅复刻有:', k[0], '| 徽标', k[1], '| chips', list(k[2])[:6], f'(×{v})')
    for f, a, b in diffs:
        print(f'== {f}')
        print(f'   原版: {a}')
        print(f'   复刻: {b}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
