import type { TypedSchema, TypedSchemaError } from 'vee-validate';
import type { ZodType } from 'zod';

/**
 * vee-validate 的 typed schema 适配层（自研，zod3 / zod4 通用）。
 *
 * 为什么不用 @vee-validate/zod：
 *   · 它读的是 zod3 的 `schema._def.typeName`，zod4 改成 `_def.type`（小写）；
 *   · 它把 `ZodDefault._def.defaultValue` 当函数调用，zod4 里直接是值；
 *   · npm 上最新版 4.15.1 至今没有 zod4 适配版本，私有仓 + zod4 升不动。
 *
 * 这里改成结构化判断：`_def.type` 与 `_def.typeName` 都认，
 * 因此 zod3 / zod4 都能跑，zod 升不升级都不影响表单校验。
 */

/** zod3 是 'ZodObject'，zod4 是 'object' —— 统一成小写去前缀比较 */
function defKind(schema: any): string {
  const def = schema?._def;
  const type = def?.type ?? def?.typeName ?? '';
  return String(type).toLowerCase().replace(/^zod/, '');
}

function isObjectSchema(schema: any): boolean {
  return defKind(schema) === 'object';
}

function isArraySchema(schema: any): boolean {
  return defKind(schema) === 'array';
}

function isDefaultSchema(schema: any): boolean {
  return defKind(schema) === 'default';
}

/** zod4 的数组元素在 _def.element，zod3 在 _def.type */
function getArrayElement(schema: any): any {
  const def = schema?._def;
  if (!def) return undefined;
  if (def.element) return def.element;
  return typeof def.type === 'object' ? def.type : undefined;
}

/** zod3 的 defaultValue 是函数，zod4 直接是值 */
function readDefaultValue(schema: any): any {
  const value = schema?._def?.defaultValue;
  return typeof value === 'function' ? value() : value;
}

/** 把 zod 的 issue.path 转成 vee-validate 的字段路径：a、a[0]、a.b */
function toFormPath(path: (number | string)[]): string {
  let result = '';
  for (const segment of path) {
    if (typeof segment === 'number') {
      result += `[${segment}]`;
    } else {
      result += result ? `.${segment}` : segment;
    }
  }
  return result;
}

function isIndexSegment(segment: string): boolean {
  return /^\d+$/.test(segment);
}

/** 取某个字段路径对应的子 schema */
function getSchemaForPath(path: string, schema: any): any {
  if (!isObjectSchema(schema)) return null;

  const segments = path.split(/\.|\[(\d+)\]/).filter(Boolean);
  let current = schema;
  for (const segment of segments) {
    if (!current) return null;
    if (isObjectSchema(current)) {
      current = current.shape?.[segment] ?? null;
      continue;
    }
    if (isIndexSegment(segment) && isArraySchema(current)) {
      current = getArrayElement(current);
      continue;
    }
    return null;
  }
  return current ?? null;
}

/** zod4 的 union issue 用 errors（数组的数组），zod3 用 unionErrors */
function getUnionIssues(issue: any): any[] {
  if (issue?.code !== 'invalid_union') return [];
  if (Array.isArray(issue.unionErrors)) {
    return issue.unionErrors.flatMap((error: any) => error?.issues ?? []);
  }
  if (Array.isArray(issue.errors)) {
    return issue.errors.flat();
  }
  return [];
}

function collectIssues(issues: any[]): TypedSchemaError[] {
  const grouped: Record<string, { errors: string[]; path: string }> = {};

  const walk = (list: any[]) => {
    for (const issue of list) {
      const path = toFormPath(issue?.path ?? []);

      const unionIssues = getUnionIssues(issue);
      if (unionIssues.length > 0) {
        walk(unionIssues);
        if (!path) continue;
      }

      if (!grouped[path]) {
        grouped[path] = { errors: [], path };
      }
      grouped[path].errors.push(issue?.message ?? 'Invalid value');
    }
  };

  walk(issues);
  return Object.values(grouped);
}

/** 取对象 schema 各字段的默认值（zod 不提供，只能自己扒） */
function getDefaults(schema: any): any {
  if (!isObjectSchema(schema)) return undefined;

  const shape = schema.shape ?? {};
  const defaults: Record<string, any> = {};
  for (const [key, value] of Object.entries(shape)) {
    if (isDefaultSchema(value)) {
      defaults[key] = readDefaultValue(value);
    } else if (isObjectSchema(value)) {
      defaults[key] = getDefaults(value);
    } else {
      defaults[key] = undefined;
    }
  }
  return defaults;
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/** zod 不支持「不校验只转换」，校验失败时退化成「默认值 + 传入值」 */
function mergeDefaults(defaults: any, values: any): any {
  if (!isPlainObject(defaults) || !isPlainObject(values)) return values;

  const result: Record<string, any> = { ...defaults };
  for (const [key, value] of Object.entries(values)) {
    result[key] =
      isPlainObject(result[key]) && isPlainObject(value)
        ? mergeDefaults(result[key], value)
        : value;
  }
  return result;
}

/**
 * 把 zod schema 转成 vee-validate 的 typed schema。
 */
export function toTypedSchema<TInput = any, TOutput = TInput>(
  zodSchema: ZodType,
): TypedSchema<TInput, TOutput> {
  return {
    __type: 'VVTypedSchema',

    async parse(values) {
      const result = await zodSchema.safeParseAsync(values);
      if (result.success) {
        // vee-validate 侧会无差别遍历 result.errors，这里必须给空数组而不是 undefined
        return { value: result.data as TOutput, errors: [] };
      }
      return { errors: collectIssues(result.error.issues) };
    },

    cast(values) {
      try {
        return zodSchema.parse(values) as unknown as TInput;
      } catch {
        const defaults = getDefaults(zodSchema);
        return mergeDefaults(defaults, values) as unknown as TInput;
      }
    },

    describe(path) {
      try {
        if (!path) {
          return {
            required: !zodSchema.isOptional(),
            exists: true,
          };
        }

        const description = getSchemaForPath(String(path), zodSchema);
        if (!description) {
          return { required: false, exists: false };
        }
        return {
          required: !description.isOptional(),
          exists: true,
        };
      } catch {
        return { required: false, exists: false };
      }
    },
  };
}
