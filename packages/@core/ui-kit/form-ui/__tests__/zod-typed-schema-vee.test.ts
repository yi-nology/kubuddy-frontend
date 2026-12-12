import { validate } from 'vee-validate';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toTypedSchema } from '../src/form-render/zod-typed-schema';

/**
 * 走 vee-validate 的公开校验入口（validate → validateFieldWithTypedSchema），
 * 确认适配层产出的 typed schema 能被 vee-validate 正常消费并抛出错误文案。
 *
 * 注：vee-validate 独立入口把错误拍平成文案数组；表单级（useForm +
 * validationSchema）的按路径落位由 helper 单测逐条钉住（见 zod-typed-schema.test.ts）。
 */
describe('toTypedSchema 与 vee-validate 集成', () => {
  const schema = z.object({
    age: z.number(),
    name: z.string(),
  });

  it('非法值时校验不通过并带出错误文案', async () => {
    const result = await validate(
      { age: 'not-a-number', name: 'kubuddy' },
      toTypedSchema(schema),
    );

    expect(result.valid).toBe(false);
    expect(result.errors.length).toBe(1);
    expect(result.errors[0]).toBeTruthy();
  });

  it('合法值时校验通过', async () => {
    const result = await validate(
      { age: 3, name: 'kubuddy' },
      toTypedSchema(schema),
    );

    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('必填缺失时同样不通过', async () => {
    const result = await validate({ name: 'kubuddy' }, toTypedSchema(schema));

    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });
});
