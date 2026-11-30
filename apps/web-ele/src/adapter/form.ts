import type {
  VbenFormProps as FormProps,
  VbenFormSchema as FormSchema,
} from '@kubuddy/common-ui';

import type { ComponentPropsMap, ComponentType } from './component';

import { setupVbenForm, useVbenForm as useForm, z } from '@kubuddy/common-ui';
import { $t } from '@kubuddy/locales';

/**
 * 幂等：vben 表单引擎的全局注册只需做一次。
 *
 * ⚠️ 这个模块被 **延迟** 到表格页才加载（见 adapter/vxe-table.ts）：
 *   它 import 的 @kubuddy/common-ui 会把**整个表单引擎（use-vben-form 195KB）**
 *   拖进**入口图** ⇒ 登录页/首页（都不含表格）白白下载。
 */
let initialized = false;

async function initSetupVbenForm() {
  if (initialized) {
    return;
  }
  initialized = true;
  setupVbenForm<ComponentType>({
    config: {
      modelPropNameMap: {
        Upload: 'fileList',
        CheckboxGroup: 'model-value',
      },
    },
    defineRules: {
      required: (value, _params, ctx) => {
        if (value === undefined || value === null || value.length === 0) {
          return $t('ui.formRules.required', [ctx.label]);
        }
        return true;
      },
      selectRequired: (value, _params, ctx) => {
        if (value === undefined || value === null) {
          return $t('ui.formRules.selectRequired', [ctx.label]);
        }
        return true;
      },
    },
  });
}

const useVbenForm = useForm<ComponentType, ComponentPropsMap>;

export { initSetupVbenForm, useVbenForm, z };

export type VbenFormSchema = FormSchema<ComponentType, ComponentPropsMap>;
export type VbenFormProps = FormProps<ComponentType, ComponentPropsMap>;
