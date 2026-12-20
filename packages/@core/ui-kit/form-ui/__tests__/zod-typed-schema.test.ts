import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toTypedSchema } from '../src/form-render/zod-typed-schema';

describe('toTypedSchema（zod3 / zod4 通用）', () => {
  const schema = z.object({
    age: z.number(),
    name: z.string(),
    tags: z.array(z.object({ label: z.string() })),
  });

  it('parse 成功时返回转换后的值与空错误列表', async () => {
    const typed = toTypedSchema(schema);
    const result = await typed.parse({ age: 3, name: 'kubuddy', tags: [] });
    expect(result.errors).toEqual([]);
    expect(result.value).toEqual({ age: 3, name: 'kubuddy', tags: [] });
  });

  it('parse 失败时按字段路径返回错误', async () => {
    const typed = toTypedSchema(schema);
    const result = await typed.parse({
      age: 'x',
      name: 1,
      tags: [{ label: 2 }],
    });
    expect(result.value).toBeUndefined();
    const errors = result.errors ?? [];
    expect(
      errors
        .map((e) => e.path)
        .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    ).toEqual(['age', 'name', 'tags[0].label']);
    for (const error of errors) {
      expect(error.errors.length).toBeGreaterThan(0);
    }
  });

  it('union 分支的错误会落到对应字段上', async () => {
    const typed = toTypedSchema(
      z.object({ u: z.union([z.string(), z.number()]) }),
    );
    const result = await typed.parse({ u: true });
    expect((result.errors ?? []).map((e) => e.path)).toContain('u');
  });

  it('cast 校验失败时用默认值兜底', () => {
    const typed = toTypedSchema(
      z.object({ age: z.number(), name: z.string().default('kubuddy') }),
    );
    expect(typed.cast?.({ age: 3 })).toEqual({ age: 3, name: 'kubuddy' });
  });

  it('describe 能判断必填与字段是否存在', () => {
    const typed = toTypedSchema(
      z.object({ name: z.string(), nick: z.string().optional() }),
    );
    expect(typed.describe?.('name')).toEqual({ exists: true, required: true });
    expect(typed.describe?.('nick')).toEqual({ exists: true, required: false });
    expect(typed.describe?.('missing')).toEqual({
      exists: false,
      required: false,
    });
  });
});
