<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useMessage, useDialog } from 'naive-ui'
import { useAppStore } from '../store/appStore'
import { useHistoryStore, type HistoryItem } from '../store/historyStore'

const { t } = useI18n()
const message = useMessage()
const dialog = useDialog()
const appStore = useAppStore()
const historyStore = useHistoryStore()

// Filter options
const activeFilter = ref<'all' | 'favorites' | 'spotify' | 'tiktok' | 'capcut' | 'youtube' | 'instagram' | 'facebook' | 'twitter' | 'pinterest' | 'soundcloud' | 'reddit'>('all')
const searchQuery = ref('')

const favoriteCount = computed(() => historyStore.items.filter(i => i.favorite).length)

// Filtered and searched list
const filteredHistory = computed(() => {
  return historyStore.items.filter((item: HistoryItem) => {
    const matchesPlatform =
      activeFilter.value === 'all' ||
      (activeFilter.value === 'favorites' ? !!item.favorite : item.platform === activeFilter.value)
    const titleText = (item.title || '').toLowerCase()
    const urlText = (item.url || '').toLowerCase()
    const query = searchQuery.value.toLowerCase().trim()
    const matchesSearch = !query || titleText.includes(query) || urlText.includes(query)
    return matchesPlatform && matchesSearch
  })
})

const handleClearAll = () => {
  dialog.warning({
    title: t('clearHistory'),
    content: t('confirmClear'),
    positiveText: t('confirmDeleteBtn'),
    negativeText: t('cancelBtn'),
    onPositiveClick: () => {
      historyStore.clearAll()
      message.success(t('clearSuccess'))
    }
  })
}

const resetFilters = () => {
  searchQuery.value = ''
  activeFilter.value = 'all'
}

const handleDelete = (id: number) => {
  historyStore.removeItem(id)
  message.success(t('deleteSuccess'))
}

const triggerRedownload = (item: HistoryItem) => {
  appStore.prefillDownload(item.url, item.platform)
}

const formatDate = (dateStr: string) => {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
</script>

<template>
  <div class="borderless-card">
    <div class="history-header">
      <div class="title-row">
        <div class="title-with-stats">
          <h2>{{ t('downloadHistory') }}</h2>
          <div v-if="historyStore.items.length > 0" class="history-stats">
            <span class="stat-pill">{{ historyStore.items.length }} {{ t('totalDownloads') }}</span>
            <span v-if="favoriteCount > 0" class="stat-pill fav">{{ favoriteCount }} {{ t('totalFavorites') }}</span>
          </div>
        </div>
        <button 
          v-if="historyStore.items.length > 0" 
          type="button"
          class="btn-clear-all" 
          @click="handleClearAll"
        >
          {{ t('clearHistory') }}
        </button>
      </div>

      <!-- Search & Filters -->
      <div class="filter-controls" v-if="historyStore.items.length > 0">
        <div class="search-wrapper">
          <label for="history-search" class="sr-only">{{ t('searchHistory') }}</label>
          <input 
            id="history-search"
            v-model="searchQuery" 
            type="search" 
            class="search-input" 
            :placeholder="t('searchHistory')"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="search-clear-btn"
            :aria-label="t('clearSearch')"
            :title="t('clearSearch')"
            @click="searchQuery = ''"
          >
            <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
        </div>
        
        <div class="filter-tabs" role="group" :aria-label="t('platform')">
          <button 
            v-for="filter in ['all', 'favorites', 'tiktok', 'youtube', 'instagram', 'spotify', 'capcut', 'facebook', 'twitter', 'pinterest', 'soundcloud', 'reddit'] as const" 
            :key="filter"
            type="button"
            class="filter-tab"
            :class="{ active: activeFilter === filter }"
            :aria-pressed="activeFilter === filter"
            @click="activeFilter = filter"
          >
            {{
              filter === 'all' ? t('filterAll') :
              filter === 'favorites' ? t('favoritesOnly') :
              filter.charAt(0).toUpperCase() + filter.slice(1)
            }}
          </button>
        </div>
      </div>
    </div>

    <!-- Empty State -->
    <div v-if="historyStore.items.length === 0" class="empty-state text-center">
      <div class="empty-logo-wrapper">
        <img src="/app-icon.png" alt="Vidvi" class="empty-app-icon" />
      </div>
      <p class="empty-msg">{{ t('emptyHistory') }}</p>
    </div>

    <!-- No Filter Match State -->
    <div v-else-if="filteredHistory.length === 0" class="empty-state text-center">
      <p class="empty-msg">{{ t('noFilterMatch') }}</p>
      <button type="button" class="btn-secondary reset-filter-btn" @click="resetFilters">
        {{ t('resetFilter') }}
      </button>
    </div>

    <div v-else class="history-list">
      <div 
        v-for="item in filteredHistory" 
        :key="item.id" 
        class="history-item"
      >
        <div class="item-media">
          <img v-if="item.thumbnail" :src="item.thumbnail" class="item-thumb" alt="Thumb" referrerpolicy="no-referrer" />
          <div v-else class="item-thumb-placeholder" :class="item.platform">
            {{ (item.platform?.[0] || '?').toUpperCase() }}
          </div>
        </div>

        <div class="item-details">
          <div class="item-platform-row">
            <span class="item-platform" :class="item.platform">{{ item.platform }}</span>
            <span class="item-time">{{ formatDate(item.created_at) }}</span>
          </div>
          <h4 class="item-title" :title="item.title">{{ item.title || 'Untitled' }}</h4>
          <p class="item-url">{{ item.url }}</p>
        </div>

        <div class="item-actions">
          <button
            type="button"
            class="action-btn favorite"
            :class="{ active: item.favorite }"
            :title="t('favoriteAction')"
            :aria-label="t('favoriteAction')"
            :aria-pressed="!!item.favorite"
            @click="historyStore.toggleFavorite(item.id)"
          >
            <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" :fill="item.favorite ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          </button>
          <button type="button" class="action-btn download" :title="t('quickDownload')" :aria-label="t('quickDownload')" @click="triggerRedownload(item)">
            <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67"/></svg>
          </button>
          <button type="button" class="action-btn delete" :title="t('deleteItem')" :aria-label="t('deleteItem')" @click="handleDelete(item.id)">
            <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.borderless-card {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-height: 100%;
  overflow: hidden;
}

.history-header {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
  margin-bottom: var(--spacing-md);
}

.title-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.title-with-stats {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.history-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.stat-pill {
  font-size: 0.72rem;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--bg-secondary);
  color: var(--text-secondary);
}

.stat-pill.fav {
  color: #f59e0b;
}

.btn-clear-all {
  background: transparent;
  border: none;
  color: var(--text-tertiary);
  font-size: 0.85rem;
  cursor: pointer;
  padding: 8px 12px;
  border-radius: 8px;
  transition: color var(--transition-fast), background-color var(--transition-fast);
}

.btn-clear-all:hover {
  color: var(--tiktok-color);
  background-color: rgba(255, 0, 80, 0.05);
}

.filter-controls {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
}

.search-wrapper {
  position: relative;
  width: 100%;
}

.search-input {
  width: 100%;
  min-height: 44px;
  background-color: var(--bg-secondary);
  border: none;
  border-radius: 12px;
  padding: 0 44px 0 var(--spacing-sm);
  color: var(--text-primary);
  font-size: 0.9rem;
  font-family: inherit;
  box-sizing: border-box;
}

.search-clear-btn {
  position: absolute;
  top: 50%;
  right: 4px;
  transform: translateY(-50%);
  width: 36px;
  height: 36px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  border-radius: 8px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
}

.search-clear-btn:hover {
  color: var(--text-primary);
  background: var(--bg-tertiary);
}

.reset-filter-btn {
  margin-top: 16px;
  min-height: 44px;
}

.filter-tabs {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 4px;
  scrollbar-width: none; /* Firefox */
}

.filter-tabs::-webkit-scrollbar {
  display: none; /* Safari and Chrome */
}

.filter-tab {
  padding: 6px 12px;
  border-radius: 20px;
  font-size: 0.75rem;
  font-weight: 600;
  background: var(--bg-secondary);
  color: var(--text-secondary);
  border: none;
  cursor: pointer;
  transition: all var(--transition-fast);
  white-space: nowrap;
}

.filter-tab.active {
  background: var(--accent-color);
  color: var(--bg-primary);
}

.loading-state, .empty-state {
  padding: var(--spacing-xl) 0;
  color: var(--text-secondary);
}

.empty-logo-wrapper {
  width: 58px;
  height: 58px;
  margin: 0 auto 12px;
  border-radius: 16px;
  overflow: hidden;
  opacity: 0.35;
  filter: grayscale(30%);
  transition: all 0.3s ease;
}

.empty-logo-wrapper:hover {
  opacity: 0.75;
  filter: grayscale(0%);
  transform: scale(1.05);
}

.empty-app-icon {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.empty-msg {
  font-size: 0.9rem;
  color: var(--text-secondary);
  margin: 0;
}

.history-list {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-sm);
  flex-grow: 1;
  overflow-y: auto;
  padding-bottom: 12px;
  scrollbar-width: none;
}

.history-list::-webkit-scrollbar {
  display: none;
}

.history-item {
  display: flex;
  align-items: center;
  gap: var(--spacing-sm);
  padding: var(--spacing-sm);
  background-color: var(--bg-secondary);
  border-radius: var(--border-radius);
  transition: background-color var(--transition-fast);
}

.history-item:hover {
  background-color: var(--bg-tertiary);
}

.item-media {
  flex-shrink: 0;
}

.item-thumb {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  object-fit: cover;
}

.item-thumb-placeholder {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 1.2rem;
}

.item-thumb-placeholder.spotify {
  background-color: rgba(30, 215, 96, 0.1);
  color: var(--spotify-color);
}
.item-thumb-placeholder.tiktok {
  background-color: rgba(255, 0, 80, 0.1);
  color: var(--tiktok-color);
}
.item-thumb-placeholder.capcut {
  background-color: rgba(0, 242, 254, 0.1);
  color: var(--capcut-color);
}
.item-thumb-placeholder.youtube {
  background-color: rgba(255, 0, 0, 0.1);
  color: var(--youtube-color);
}
.item-thumb-placeholder.instagram {
  background-color: rgba(225, 48, 108, 0.1);
  color: var(--instagram-color);
}
.item-thumb-placeholder.facebook {
  background-color: rgba(24, 119, 242, 0.1);
  color: var(--facebook-color);
}
.item-thumb-placeholder.twitter {
  background-color: rgba(29, 161, 242, 0.1);
  color: var(--twitter-color);
}
.item-thumb-placeholder.pinterest {
  background-color: rgba(230, 0, 35, 0.1);
  color: #e60023;
}
.item-thumb-placeholder.soundcloud {
  background-color: rgba(255, 85, 0, 0.1);
  color: #ff5500;
}
.item-thumb-placeholder.reddit {
  background-color: rgba(255, 69, 0, 0.1);
  color: #ff4500;
}

.item-details {
  flex-grow: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.item-platform-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.item-platform {
  font-size: 0.65rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.item-platform.spotify { color: var(--spotify-color); }
.item-platform.tiktok { color: var(--tiktok-color); }
.item-platform.capcut { color: var(--capcut-color); }
.item-platform.youtube { color: var(--youtube-color); }
.item-platform.instagram { color: var(--instagram-color); }
.item-platform.facebook { color: var(--facebook-color); }
.item-platform.twitter { color: var(--twitter-color); }
.item-platform.pinterest { color: #e60023; }
.item-platform.soundcloud { color: #ff5500; }
.item-platform.reddit { color: #ff4500; }

.item-time {
  font-size: 0.7rem;
  color: var(--text-tertiary);
}

.item-title {
  font-size: 0.95rem;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin: 0;
}

.item-url {
  font-size: 0.75rem;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  margin: 0;
}

.item-actions {
  display: flex;
  gap: 6px;
}

.action-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: all var(--transition-fast);
}

.action-btn:hover {
  background-color: var(--bg-secondary);
  color: var(--text-primary);
}

.action-btn.delete:hover {
  color: var(--tiktok-color);
  background-color: rgba(255, 0, 80, 0.05);
}

.action-btn.download:hover {
  color: var(--spotify-color);
  background-color: rgba(30, 215, 96, 0.05);
}

.action-btn.favorite.active,
.action-btn.favorite:hover {
  color: #f59e0b;
  background-color: rgba(245, 158, 11, 0.08);
}
</style>
