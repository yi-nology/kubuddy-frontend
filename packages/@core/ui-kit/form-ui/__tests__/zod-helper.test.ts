import { describe, expect, it, vi } from 'vitest';
import { object, z } from 'zod';
import { getDefaultsForSchema } from 'zod-defaults';

import {
  getBaseRules,
  getDefaultValueInZodStack,
  getSchemaType,
} from '../src/form-render/helper';

/**
 * zod3 的类型标识是 `_def.typeName`（'ZodDefault'），zod4 换成 `_def.type`（'default'），
 * 这里归一化后再比较，保证同一套断言在 zod3 / zod4 下都成立。
 */
function kind(schema: unknown): string {
  if (typeof schema === 'string') {
    return schema.toLowerCase().replace(/^zod/, '');
  }
  const def = (schema as any)?._def;
  return String(def?.type ?? def?.typeName ?? '')
    .toLowerCase()
    .replace(/^zod/, '');
}

describe('form-ui 的 zod 兼容层（zod3 / zod4 双兼容）', () => {
  it('getSchemaType 能识别 schema 类型', () => {
    expect(kind(getSchemaType(z.string()))).toBe('string');
    expect(kind(getSchemaType(z.string().optional()))).toBe('optional');
    expect(kind(getSchemaType(z.string().default('x')))).toBe('default');
    expect(kind(getSchemaType(z.string().nullable()))).toBe('nullable');
  });

  it('getSchemaType 对非 schema 输入返回空串', () => {
    expect(getSchemaType(undefined)).toBe('');
    expect(getSchemaType(null)).toBe('');
    expect(getSchemaType('required')).toBe('');
    expect(getSchemaType(123)).toBe('');
  });

  it('getBaseRules 剥离 optional / default 外壳', () => {
    const optional = z.string().optional();
    expect(getBaseRules(optional)).toBe((optional as any)._def.innerType);

    const withDefault = z.string().default('x');
    expect(getBaseRules(withDefault)).toBe((withDefault as any)._def.innerType);
  });

  it('getBaseRules 剥离 transform / refine 外壳', () => {
    const piped = z.string().transform((v) => v.length);
    const base = getBaseRules(piped) as any;
    expect(base).not.toBe(piped);
    expect(kind(base)).toBe('string');

    const refined = z.string().refine((v) => v.length > 0);
    expect(getBaseRules(refined)).toBeTruthy();
  });

  it('getBaseRules 对空值返回 null', () => {
    expect(getBaseRules(undefined as any)).toBeNull();
    expect(getBaseRules('required' as any)).toBeNull();
  });

  it('getDefaultValueInZodStack 取到默认值', () => {
    expect(getDefaultValueInZodStack(z.string().default('x'))).toBe('x');
    expect(getDefaultValueInZodStack(z.number().default(0))).toBe(0);
    expect(getDefaultValueInZodStack(z.boolean().default(false))).toBe(false);
  });

  it('getDefaultValueInZodStack 递归查找嵌套的 default', () => {
    expect(getDefaultValueInZodStack(z.string().default('x').optional())).toBe(
      'x',
    );
  });

  it('getDefaultValueInZodStack 无默认值时返回 undefined', () => {
    expect(getDefaultValueInZodStack(z.string())).toBeUndefined();
    expect(getDefaultValueInZodStack(z.string().optional())).toBeUndefined();
    expect(getDefaultValueInZodStack(undefined as any)).toBeUndefined();
  });

  it('zod-defaults 能取到对象字段的默认值且不报 Unhandled type', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const defaults = getDefaultsForSchema(
      object({
        name: z.string().default('kubuddy'),
        age: z.number().default(3),
      }),
    );
    expect(defaults).toEqual({ age: 3, name: 'kubuddy' });
    expect(
      warn.mock.calls.filter((call) => String(call[0]).includes('Unhandled')),
    ).toHaveLength(0);
    warn.mockRestore();
  });
});
