<script setup lang="ts">
import type { SupportedLanguagesType } from '@kubuddy/locales';

import { SUPPORT_LANGUAGES } from '@kubuddy/constants';
import { Languages } from '@kubuddy/icons';
import { loadLocaleMessages } from '@kubuddy/locales';
import { preferences, updatePreferences } from '@kubuddy/preferences';

import { VbenDropdownRadioMenu, VbenIconButton } from '@kubuddy-core/shadcn-ui';

defineOptions({
  name: 'LanguageToggle',
});

async function handleUpdate(value: string | undefined) {
  if (!value) return;
  const locale = value as SupportedLanguagesType;
  updatePreferences({
    app: {
      locale,
    },
  });
  await loadLocaleMessages(locale);
}
</script>

<template>
  <div>
    <VbenDropdownRadioMenu
      :menus="SUPPORT_LANGUAGES"
      :model-value="preferences.app.locale"
      @update:model-value="handleUpdate"
    >
      <VbenIconButton class="hover:animate-[shrink_0.3s_ease-in-out]">
        <Languages class="size-4 text-foreground" />
      </VbenIconButton>
    </VbenDropdownRadioMenu>
  </div>
</template>
