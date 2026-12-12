#!/usr/bin/env python3
"""语义探针两侧差异：python3 kb_sem_diff.py sem_orig.json sem_mine.json"""
import json
import sys


def load(p):
    return json.load(open(p, encoding='utf-8'))


def main():
    if len(sys.argv) < 3:
        print('用法: kb_sem_diff.py <orig.json> <mine.json>')
        return 2
    o, m = load(sys.argv[1]), load(sys.argv[2])
    diffs = []
    for key in ('title', 'url'):
        if o.get(key) != m.get(key):
            diffs.append((key, o.get(key), m.get(key)))
    for key in ('labels', 'buttons', 'header', 'rowActions', 'empty', 'pager'):
        a, b = o.get(key) or [], m.get(key) or []
        if list(a) != list(b):
            only_o = [x for x in a if x not in b]
            only_m = [x for x in b if x not in a]
            diffs.append((key, only_o or a, only_m or b))
    ea, eb = o.get('consoleErrors') or [], m.get('consoleErrors') or []
    if len(ea) != len(eb):
        diffs.append(('consoleErrors', ea[:3], eb[:3]))
    for path, a, b in diffs:
        print(f'== {path}')
        print(f'   原版: {a}')
        print(f'   复刻: {b}')
    print(f'\n共 {len(diffs)} 处差异')
    return 0


if __name__ == '__main__':
    sys.exit(main())
