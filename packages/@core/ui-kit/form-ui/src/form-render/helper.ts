import type { ZodTypeAny } from 'zod';

import { isObject, isString } from '@kubuddy-core/shared/utils';

/**
 * zod3 用 `_def.typeName`（如 'ZodDefault'），zod4 改用 `_def.type`（小写，如 'default'）。
 * 这里统一抹平差异，供 form.vue / form-field.vue 判断 schema 类型。
 */
export function getSchemaType(schema: unknown): string {
  if (!schema || isString(schema)) return '';

  const def = (schema as any)?._def;
  const type = (schema as any)?.type ?? def?.type ?? def?.typeName ?? '';
  return typeof type === 'string' ? type : '';
}

/**
 * 取出被包裹的内部 schema：
 * - optional / default / nullable 使用 `innerType`
 * - zod4 的 transform 产物是 ZodPipe（`in` / `out`），zod3 的 refine/transform 是 ZodEffects（`schema`）
 */
function getInnerSchema(schema: any): any {
  const def = schema?._def;
  if (!def) return undefined;

  if ('innerType' in def) return def.innerType;
  // zod4 的 transform 产物是 ZodPipe（in / out）
  if (def.type === 'pipe') return def.in;
  // zod3 的 refine / transform 是 ZodEffects（schema）
  if ('schema' in def) return def.schema;

  return undefined;
}

/**
 * Get the lowest level Zod type.
 * This will unpack optionals, refinements, etc.
 */
export function getBaseRules<ChildType extends ZodTypeAny = ZodTypeAny>(
  schema: ChildType | ZodTypeAny,
): ChildType | null {
  let current: any = schema;
  while (current && !isString(current)) {
    const innerSchema = getInnerSchema(current);
    if (!innerSchema) {
      return current as ChildType;
    }
    current = innerSchema;
  }

  return null;
}

/**
 * Search for a "ZodDefault" in the Zod stack and return its value.
 */
export function getDefaultValueInZodStack(schema: ZodTypeAny): any {
  let current: any = schema;
  for (;;) {
    if (!current || isString(current)) {
      return;
    }

    const def = current?._def;
    if (!def) {
      return undefined;
    }

    const schemaType = getSchemaType(current);
    if (schemaType === 'default' || schemaType === 'ZodDefault') {
      // zod3 的 defaultValue 是函数，zod4 直接存值
      const defaultValue = def.defaultValue;
      return typeof defaultValue === 'function' ? defaultValue() : defaultValue;
    }

    const innerSchema = getInnerSchema(current);
    if (!innerSchema) {
      return undefined;
    }
    current = innerSchema;
  }
}

export function isEventObjectLike(obj: any) {
  if (!obj || !isObject(obj)) {
    return false;
  }
  return Reflect.has(obj, 'target') && Reflect.has(obj, 'stopPropagation');
}
