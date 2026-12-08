<script setup lang="ts">
import { computed, onMounted, watch } from 'vue'
import { darkTheme, NConfigProvider, NMessageProvider, NDialogProvider } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { useAppStore } from './store/appStore'
import DownloaderForm from './components/DownloaderForm.vue'
import DownloadHistory from './components/DownloadHistory.vue'
import Settings from './components/Settings.vue'

const appStore = useAppStore()
const { locale, t } = useI18n()

// Toggle dark theme dynamically for Naive UI components
const naiveTheme = computed(() => {
  return appStore.themeMode === 'dark' ? darkTheme : null
})

// Accent palette primary colors for Naive UI themeOverrides
const PALETTE_COLORS: Record<string, { dark: string; light: string }> = {
  default:  { dark: '#ffffff', light: '#09090b' },
  mint:     { dark: '#7cd4b7', light: '#1f6b56' },
  olive:    { dark: '#b6d46e', light: '#4c6614' },
  rose:     { dark: '#efa3ad', light: '#994652' },
  ocean:    { dark: '#84c2f5', light: '#1c5f94' },
  lavender: { dark: '#b8abf5', light: '#5744a6' },
  amber:    { dark: '#ebb07f', light: '#96511a' },
  slate:    { dark: '#9eb4c4', light: '#334452' },
}

// Custom Naive UI theme overrides for minimal styling
const themeOverrides = computed(() => {
  const isDark = appStore.themeMode === 'dark'
  const palette = PALETTE_COLORS[appStore.accentPalette] || PALETTE_COLORS.default
  const primaryColor = isDark ? palette.dark : palette.light
  const textColor = isDark ? '#f4f4f5' : '#09090b'
  
  return {
    common: {
      primaryColor,
      primaryColorHover: isDark ? '#e4e4e7' : '#27272a',
      primaryColorPressed: isDark ? '#d4d4d8' : '#3f3f46',
      textColorBase: textColor,
    },
    Dialog: {
      color: isDark ? '#121215' : '#ffffff',
      titleTextColor: textColor,
      contentTextColor: isDark ? '#a1a1aa' : '#52525b',
      border: 'none',
      borderRadius: '16px',
    },
    Message: {
      color: isDark ? '#18181b' : '#ffffff',
      textColor: textColor,
      borderRadius: '12px',
      boxShadow: '0 8px 30px rgba(0, 0, 0, 0.15)',
    }
  }
})

// Initialize theme class on document element and pull settings from DB
const initializeApp = async () => {
  // Apply saved theme, palette and language immediately from store/localStorage
  applyThemeClass(appStore.themeMode)
  applyAccentPalette(appStore.accentPalette)
  locale.value = appStore.currentLanguage

  try {
    const res = await fetch('/api/settings')
    if (res.ok) {
      const json = await res.json()
      if (json.status && json.data) {
        if (json.data.language) {
          appStore.currentLanguage = json.data.language
          locale.value = json.data.language
        }
        if (json.data.theme) {
          appStore.themeMode = json.data.theme
          applyThemeClass(json.data.theme)
        }
        if (json.data.autoPasteDownload !== undefined) {
          appStore.autoPasteDownload = json.data.autoPasteDownload === 'true'
        }
      }
    }
  } catch (error) {
    console.error('Failed to initialize app settings:', error)
  } finally {
    // BUG-11: mark settings as loaded so Settings.vue won't double-fetch
    appStore.settingsLoaded = true
  }
}

const applyThemeClass = (theme: 'light' | 'dark') => {
  const root = document.documentElement
  root.classList.add('theme-switching')
  if (theme === 'light') {
    root.classList.add('light')
  } else {
    root.classList.remove('light')
  }
  requestAnimationFrame(() => root.classList.remove('theme-switching'))
}

const applyAccentPalette = (accent: string) => {
  const root = document.documentElement
  root.classList.add('theme-switching')
  if (!accent || accent === 'default') {
    delete root.dataset.accent
  } else {
    root.dataset.accent = accent
  }
  requestAnimationFrame(() => root.classList.remove('theme-switching'))
}

watch(() => appStore.accentPalette, (val) => {
  applyAccentPalette(val)
}, { immediate: true })

watch(locale, (newLocale) => {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = newLocale
  }
}, { immediate: true })

onMounted(() => {
  initializeApp()
})
</script>

<template>
  <n-config-provider :theme="naiveTheme" :theme-overrides="themeOverrides">
    <n-message-provider>
      <n-dialog-provider>
        <div class="app-container">
          <a href="#main-content" class="skip-link">{{ t('skipToContent') }}</a>

          <!-- Main Content -->
          <main id="main-content" class="main-content" tabindex="-1">
            <Transition name="fade" mode="out-in">
              <DownloaderForm v-if="appStore.activeTab === 'downloader'" />
              <DownloadHistory v-else-if="appStore.activeTab === 'history'" />
              <Settings v-else-if="appStore.activeTab === 'settings'" />
            </Transition>
          </main>

          <!-- Bottom Navigation Bar -->
          <nav class="tab-navigation" :aria-label="t('navLabel')" role="tablist">
            <button
              type="button"
              role="tab"
              :aria-selected="appStore.activeTab === 'downloader'"
              class="tab-btn"
              :class="{ active: appStore.activeTab === 'downloader' }"
              @click="appStore.setTab('downloader')"
            >
              {{ t('home') }}
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="appStore.activeTab === 'history'"
              class="tab-btn"
              :class="{ active: appStore.activeTab === 'history' }"
              @click="appStore.setTab('history')"
            >
              {{ t('history') }}
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="appStore.activeTab === 'settings'"
              class="tab-btn"
              :class="{ active: appStore.activeTab === 'settings' }"
              @click="appStore.setTab('settings')"
            >
              {{ t('settings') }}
            </button>
          </nav>
        </div>
      </n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>

<style>
/* Custom transitions for router view/components */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease, transform 0.2s ease;
}

.fade-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.fade-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>
