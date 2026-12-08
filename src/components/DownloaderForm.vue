<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useQuery } from '@tanstack/vue-query'
import { useI18n } from 'vue-i18n'
import { useMessage } from 'naive-ui'
import { useAppStore } from '../store/appStore'
import { useHistoryStore } from '../store/historyStore'

const { t, locale } = useI18n()
const message = useMessage()
const appStore = useAppStore()
const historyStore = useHistoryStore()

type Platform = 'spotify' | 'tiktok' | 'capcut' | 'youtube' | 'instagram' | 'facebook' | 'twitter' | 'pinterest' | 'soundcloud' | 'reddit' | ''

const currentStep = ref(1)
const inputUrl = ref('')
const selectedPlatform = ref<Platform>('')
const fetchTriggered = ref(false)
const inputMode = ref<'single' | 'batch'>('single')
const customTitle = ref('')

// Batch downloader state (from Mori)
interface BatchItem {
  id: number
  url: string
  platform: Platform
  status: 'pending' | 'loading' | 'ready' | 'error'
  title: string
  downloadUrl: string
  filename: string
  errorMsg?: string
}
const batchText = ref('')
const batchItems = ref<BatchItem[]>([])
const isBatchRunning = ref(false)

// Handle prefilled URL from store (e.g. from history page)
watch(() => appStore.activeTab, async (newTab) => {
  if (newTab === 'downloader' && appStore.prefilledUrl) {
    inputUrl.value = appStore.prefilledUrl
    selectedPlatform.value = appStore.prefilledPlatform as any
    appStore.prefilledUrl = ''
    appStore.prefilledPlatform = ''
    // Wait for Vue to flush reactive updates before triggering search
    await nextTick()
    handleSearch()
  }
}, { immediate: true })

// Smart URL cleaner & platform detector
const extractUrl = (raw: string): string => {
  if (!raw) return ''
  const trimmed = raw.trim()
  const match = trimmed.match(/https?:\/\/[^\s"'<>\n\r]+/i)
  if (!match) return trimmed
  let url = match[0]
  url = url.replace(/[.,;:!?)\]}>]+$/, '')
  return url
}

const detectPlatform = (rawUrl: string): Platform => {
  if (!rawUrl) return ''
  const u = rawUrl.toLowerCase()
  if (u.includes('spotify.com') || u.includes('spotify.link') || u.includes('spoti.fi')) return 'spotify'
  if (u.includes('tiktok.com') || u.includes('douyin.com')) return 'tiktok'
  if (u.includes('capcut.com') || u.includes('capcut.net')) return 'capcut'
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'youtube'
  if (u.includes('instagram.com') || u.includes('instagr.am')) return 'instagram'
  if (u.includes('facebook.com') || u.includes('fb.watch') || u.includes('fb.com') || u.includes('fb.me')) return 'facebook'
  if (u.includes('twitter.com') || u.includes('x.com') || u.includes('t.co')) return 'twitter'
  if (u.includes('pinterest.') || u.includes('pin.it')) return 'pinterest'
  if (u.includes('soundcloud.com') || u.includes('on.soundcloud.com')) return 'soundcloud'
  if (u.includes('reddit.com') || u.includes('redd.it')) return 'reddit'
  return ''
}

// Auto-detect platform from URL
watch(inputUrl, (newUrl) => {
  const extracted = extractUrl(newUrl)
  const plat = detectPlatform(extracted || newUrl)
  if (plat) {
    selectedPlatform.value = plat
  }
})

const isValidUrl = computed(() => {
  if (!inputUrl.value) return false
  const clean = extractUrl(inputUrl.value)
  return !!detectPlatform(clean)
})

const fetchMedia = async () => {
  const cleanUrl = extractUrl(inputUrl.value) || inputUrl.value.trim()
  const plat = selectedPlatform.value || detectPlatform(cleanUrl)
  if (!plat || !cleanUrl) return null
  const response = await fetch(
    `/api/download/${plat}?url=${encodeURIComponent(cleanUrl)}&lang=${locale.value}`
  )
  let data
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    try {
      data = await response.json()
    } catch {
      throw new Error(t('errorFetch'))
    }
  } else {
    if (response.status === 504 || response.status === 408) {
      throw new Error(locale.value === 'id' ? 'Koneksi ke server media batas waktu (timeout). Silakan coba lagi.' : 'Media server connection timed out. Please try again.')
    }
    throw new Error(t('errorFetch'))
  }
  if (!response.ok || data.status === false) throw new Error(data.message || t('errorFetch'))
  return data.result || data
}

const { data: mediaData, error, isLoading, refetch } = useQuery({
  queryKey: computed(() => ['download', selectedPlatform.value, inputUrl.value]),
  queryFn: fetchMedia,
  enabled: fetchTriggered,
  retry: false,
  staleTime: 0,     // BUG-01: never use cache — always re-fetch
  gcTime: 0,        // BUG-01: discard cached data immediately
})

const handleSearch = () => {
  const cleanUrl = extractUrl(inputUrl.value)
  if (cleanUrl && cleanUrl !== inputUrl.value) {
    inputUrl.value = cleanUrl
  }
  const plat = detectPlatform(inputUrl.value)
  if (!plat) { message.error(t('invalidUrl')); return }
  selectedPlatform.value = plat
  isVideoPlaying.value = false  // BUG-09: reset video player before new fetch
  currentStep.value = 2
  fetchTriggered.value = true
  refetch()
}

watch([isLoading, mediaData, error], ([loading, data, err]) => {
  if (fetchTriggered.value && !loading) {
    if (err) {
      message.error(err instanceof Error ? err.message : t('errorFetch'))
      currentStep.value = 1
      fetchTriggered.value = false
      isAutoDownloadRequested.value = false
    } else if (data) {
      currentStep.value = 3
      message.success(t('downloadSuccess'))
      fetchTriggered.value = false

      // Trigger automatic file download if user clicked "Tempel & Unduh" or autoPaste is on
      if (isAutoDownloadRequested.value) {
        isAutoDownloadRequested.value = false
        triggerPrimaryDownload(selectedPlatform.value, data)
      }

      // Save to history (localStorage)
      const platform = selectedPlatform.value
      const url = inputUrl.value.trim()
      let title = '', thumbnail = '', download_url = '', duration = '', media_type = 'video'
      if (platform === 'spotify') {
        title = data.title || 'Spotify Track'; thumbnail = data.thumbnail || ''
        download_url = data.downloadUrl || ''; duration = String(data.duration || ''); media_type = 'audio'
      } else if (platform === 'tiktok') {
        title = data.title || 'TikTok Video'; thumbnail = data.cover || ''
        download_url = data.video || data.audio || ''; duration = String(data.duration || '')
      } else if (platform === 'capcut') {
        title = data.title || 'CapCut Template'; thumbnail = data.cover || ''
        download_url = data.video || ''
      } else if (platform === 'youtube') {
        title = data.title || 'YouTube Video'; thumbnail = data.thumbnail || ''
        download_url = data.videoUrl || ''; duration = String(data.duration || '')
      } else if (platform === 'instagram') {
        title = data.title || 'Instagram Video'; thumbnail = data.thumbnail || ''
        download_url = data.videoUrl || ''
      } else if (platform === 'facebook') {
        title = data.title || 'Facebook Video'; thumbnail = data.thumbnail || ''
        download_url = data.videoUrl || ''
      } else if (platform === 'twitter') {
        title = data.title || 'Twitter/X Video'; thumbnail = data.thumbnail || ''
        download_url = data.videoUrl || ''
      } else if (platform === 'pinterest') {
        title = data.title || 'Pinterest Pin'; thumbnail = data.thumbnail || ''
        download_url = data.videoUrl || (data.images?.[0] ?? '')
        media_type = data.videoUrl ? 'video' : 'image'
      } else if (platform === 'soundcloud') {
        title = data.title || 'SoundCloud Track'; thumbnail = data.thumbnail || ''
        download_url = data.downloadUrl || ''; duration = String(data.duration || ''); media_type = 'audio'
      } else if (platform === 'reddit') {
        title = data.title || 'Reddit Video'; thumbnail = data.thumbnail || ''
        download_url = data.videoUrl || ''
      }
      if (platform) {
        historyStore.addItem({ platform, url, title, thumbnail, duration, download_url, media_type, size: 'Unknown' })
      }
    }
  }
})

const activePhotoIndex = ref<number | null>(null)

// BUG-06/07: Centralize photo click — overlay button is the single download trigger.
// Clicking a photo simply highlights it; the overlay download button does the work.
const handlePhotoClick = (idx: string | number) => {
  const numIdx = Number(idx)
  activePhotoIndex.value = activePhotoIndex.value === numIdx ? null : numIdx
}

const clearActivePhoto = () => {
  activePhotoIndex.value = null
}

const getProxyUrl = (url: string | undefined, inline = false) => {
  if (!url) return ''
  return `/api/proxy-download?url=${encodeURIComponent(url)}${inline ? '&inline=true' : ''}`
}

const isVideoPlaying = ref(false)

const handleReset = () => {
  inputUrl.value = ''
  selectedPlatform.value = ''
  currentStep.value = 1
  fetchTriggered.value = false
  activePhotoIndex.value = null
  isVideoPlaying.value = false
  isAutoDownloadRequested.value = false
  isPastingAndDownloading.value = false
}

const formatDuration = (val: any) => {
  if (!val) return ''
  if (typeof val === 'number') {
    const min = Math.floor(val / 60)
    const sec = val % 60
    return `${min}:${sec.toString().padStart(2, '0')}`
  }
  return val
}

// Platform definitions
const platforms = [
  { id: 'youtube',   label: 'YouTube',   color: '#ff0000' },
  { id: 'instagram', label: 'Instagram', color: '#e1306c' },
  { id: 'facebook',  label: 'Facebook',  color: '#1877f2' },
  { id: 'twitter',   label: 'Twitter/X', color: '#1da1f2' },
  { id: 'tiktok',     label: 'TikTok',     color: '#ff0050' },
  { id: 'spotify',    label: 'Spotify',    color: '#1ed760' },
  { id: 'capcut',     label: 'CapCut',     color: '#00f2fe' },
  { id: 'pinterest',  label: 'Pinterest',  color: '#e60023' },
  { id: 'soundcloud', label: 'SoundCloud', color: '#ff5500' },
  { id: 'reddit',     label: 'Reddit',     color: '#ff4500' },
]

// Computed results per platform
const spotifyResult = computed(() => {
  if (selectedPlatform.value !== 'spotify' || !mediaData.value) return null
  const res = mediaData.value
  return {
    title: res.title || 'Spotify Track',
    artist: res.artist || res.artists || 'Unknown Artist',
    album: res.album || '',
    thumbnail: res.thumbnail || res.cover_url || '',
    downloadUrl: res.downloadUrl || res.download_url || res.download || res.url || '',
    duration: res.duration || ''
  }
})

const tiktokResult = computed(() => {
  if (selectedPlatform.value !== 'tiktok' || !mediaData.value) return null
  const res = mediaData.value
  return {
    title: res.title || 'TikTok Video',
    author: res.author?.nickname || res.author?.unique_id || 'TikTok User',
    thumbnail: res.cover || res.dynamic_cover || '',
    videoNoWatermark: res.video || res.video_hd || '',
    videoWatermark: res.video_watermark || '',
    audioUrl: res.audio || '',
    duration: res.duration || '',
    images: res.images || []
  }
})

const capcutResult = computed(() => {
  if (selectedPlatform.value !== 'capcut' || !mediaData.value) return null
  const res = mediaData.value
  return {
    title: res.title || 'CapCut Template',
    thumbnail: res.cover || '',
    videoUrl: res.video || res.url || '',
    size: res.size || ''
  }
})

const youtubeResult = computed(() => {
  if (selectedPlatform.value !== 'youtube' || !mediaData.value) return null
  const res = mediaData.value
  return {
    title: res.title || 'YouTube Video',
    author: res.author || res.uploader || 'YouTube',
    thumbnail: res.thumbnail || '',
    videoUrl: res.videoUrl || res.url || '',
    audioUrl: res.audioUrl || '',
    audioExt: res.audioExt || 'm4a',
    duration: res.duration || 0,
    formats: res.formats || []
  }
})

const instagramResult = computed(() => {
  if (selectedPlatform.value !== 'instagram' || !mediaData.value) return null
  const res = mediaData.value
  return {
    title: res.title || 'Instagram Video',
    author: res.author || 'Instagram',
    thumbnail: res.thumbnail || '',
    videoUrl: res.videoUrl || res.url || '',
    picker: res.picker || null
  }
})

const facebookResult = computed(() => {
  if (selectedPlatform.value !== 'facebook' || !mediaData.value) return null
  const res = mediaData.value
  return {
    title: res.title || 'Facebook Video',
    author: res.author || 'Facebook',
    thumbnail: res.thumbnail || '',
    videoUrl: res.videoUrl || res.url || ''
  }
})

const twitterResult = computed(() => {
  if (selectedPlatform.value !== 'twitter' || !mediaData.value) return null
  const res = mediaData.value
  return {
    title: res.title || 'Twitter/X Video',
    author: res.author || 'Twitter User',
    thumbnail: res.thumbnail || '',
    videoUrl: res.videoUrl || res.url || ''
  }
})

const currentPlatformColor = computed(() => {
  const found = platforms.find(p => p.id === selectedPlatform.value)
  return found?.color || 'var(--accent-color)'
})

const currentPlatformLabel = computed(() => {
  const found = platforms.find(p => p.id === selectedPlatform.value)
  return found?.label || ''
})

// Unified result model for Step 3 to avoid duplicating 7 platform templates
const normalizedResult = computed(() => {
  const p = selectedPlatform.value
  if (!p || !mediaData.value) return null

  if (p === 'spotify' && spotifyResult.value) {
    const r = spotifyResult.value
    return {
      title: r.title,
      author: r.artist,
      album: r.album,
      duration: r.duration,
      size: '',
      thumbnail: r.thumbnail,
      allowVideoPreview: false,
      isWideCover: false,
      videoUrl: '',
      videoFilename: '',
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: r.downloadUrl,
      audioFilename: `${r.title}.mp3`,
      images: [] as string[],
      picker: null as { url: string }[] | null,
    }
  }

  if (p === 'tiktok' && tiktokResult.value) {
    const r = tiktokResult.value
    return {
      title: r.title,
      author: `@${r.author}`,
      album: '',
      duration: r.duration,
      size: '',
      thumbnail: r.thumbnail,
      allowVideoPreview: true,
      isWideCover: false,
      videoUrl: r.videoNoWatermark,
      videoFilename: `${r.title}.mp4`,
      videoWatermarkUrl: r.videoWatermark,
      videoWatermarkFilename: `${r.title}_wm.mp4`,
      audioUrl: r.audioUrl,
      audioFilename: `${r.title}.m4a`,
      images: r.images || [],
      picker: null as { url: string }[] | null,
    }
  }

  if (p === 'capcut' && capcutResult.value) {
    const r = capcutResult.value
    return {
      title: r.title,
      author: '',
      album: '',
      duration: '',
      size: r.size,
      thumbnail: r.thumbnail,
      allowVideoPreview: true,
      isWideCover: false,
      videoUrl: r.videoUrl,
      videoFilename: `${r.title}.mp4`,
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: '',
      audioFilename: '',
      images: [] as string[],
      picker: null as { url: string }[] | null,
    }
  }

  if (p === 'youtube' && youtubeResult.value) {
    const r = youtubeResult.value
    return {
      title: r.title,
      author: r.author,
      album: '',
      duration: r.duration,
      size: '',
      thumbnail: r.thumbnail,
      // No embedded video preview for YouTube because signed URLs expire quickly
      allowVideoPreview: false,
      isWideCover: true,
      videoUrl: r.videoUrl,
      videoFilename: `${r.title}.mp4`,
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: r.audioUrl,
      audioFilename: `${r.title}.${r.audioExt}`,
      images: [] as string[],
      picker: null as { url: string }[] | null,
    }
  }

  if (p === 'instagram' && instagramResult.value) {
    const r = instagramResult.value
    return {
      title: r.title,
      author: r.author,
      album: '',
      duration: '',
      size: '',
      thumbnail: r.thumbnail,
      allowVideoPreview: true,
      isWideCover: false,
      videoUrl: r.videoUrl,
      videoFilename: 'instagram.mp4',
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: '',
      audioFilename: '',
      images: [] as string[],
      picker: r.picker,
    }
  }

  if (p === 'facebook' && facebookResult.value) {
    const r = facebookResult.value
    return {
      title: r.title,
      author: r.author,
      album: '',
      duration: '',
      size: '',
      thumbnail: r.thumbnail,
      allowVideoPreview: true,
      isWideCover: false,
      videoUrl: r.videoUrl,
      videoFilename: 'facebook.mp4',
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: '',
      audioFilename: '',
      images: [] as string[],
      picker: null as { url: string }[] | null,
    }
  }

  if (p === 'twitter' && twitterResult.value) {
    const r = twitterResult.value
    return {
      title: r.title,
      author: r.author,
      album: '',
      duration: '',
      size: '',
      thumbnail: r.thumbnail,
      allowVideoPreview: true,
      isWideCover: false,
      videoUrl: r.videoUrl,
      videoFilename: 'twitter.mp4',
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: '',
      audioFilename: '',
      images: [] as string[],
      picker: null as { url: string }[] | null,
    }
  }

  if (p === 'pinterest' && mediaData.value) {
    const res = mediaData.value
    const imgs: string[] = Array.isArray(res.images) ? res.images : []
    return {
      title: res.title || 'Pinterest Pin',
      author: res.author || 'Pinterest',
      album: '',
      duration: '',
      size: '',
      thumbnail: res.thumbnail || imgs[0] || '',
      allowVideoPreview: !!res.videoUrl,
      isWideCover: false,
      videoUrl: res.videoUrl || '',
      videoFilename: `${res.title || 'pinterest'}.mp4`,
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: '',
      audioFilename: '',
      images: imgs,
      picker: null as { url: string }[] | null,
    }
  }

  if (p === 'soundcloud' && mediaData.value) {
    const res = mediaData.value
    return {
      title: res.title || 'SoundCloud Track',
      author: res.artist || 'SoundCloud Artist',
      album: '',
      duration: res.duration || '',
      size: '',
      thumbnail: res.thumbnail || '',
      allowVideoPreview: false,
      isWideCover: false,
      videoUrl: '',
      videoFilename: '',
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: res.downloadUrl || '',
      audioFilename: `${res.title || 'soundcloud'}.mp3`,
      images: [] as string[],
      picker: null as { url: string }[] | null,
    }
  }

  if (p === 'reddit' && mediaData.value) {
    const res = mediaData.value
    return {
      title: res.title || 'Reddit Video',
      author: res.author || 'Reddit',
      album: '',
      duration: '',
      size: '',
      thumbnail: res.thumbnail || '',
      allowVideoPreview: true,
      isWideCover: false,
      videoUrl: res.videoUrl || '',
      videoFilename: `${res.title || 'reddit'}.mp4`,
      videoWatermarkUrl: '',
      videoWatermarkFilename: '',
      audioUrl: '',
      audioFilename: '',
      images: [] as string[],
      picker: null as { url: string }[] | null,
    }
  }

  return null
})

watch(normalizedResult, (res) => {
  customTitle.value = res?.title || ''
})

const safeCustomTitle = computed(() => {
  const raw = (customTitle.value || normalizedResult.value?.title || 'vidvi-media').trim()
  return raw.replace(/[\\/:*?"<>|]/g, '_')
})

// ── Batch Downloader Helpers (from Mori) ──
const parseBatchUrls = () => {
  const lines = batchText.value
    .split(/\r?\n/)
    .map(l => extractUrl(l))
    .filter(Boolean)
  const unique = [...new Set(lines)]
  batchItems.value = unique.map((u, idx) => ({
    id: idx + 1,
    url: u,
    platform: detectPlatform(u),
    status: detectPlatform(u) ? 'pending' : 'error',
    title: u,
    downloadUrl: '',
    filename: 'vidvi-download',
    errorMsg: detectPlatform(u) ? undefined : t('invalidUrl'),
  }))
}

const fetchBatchItem = async (item: BatchItem) => {
  if (!item.platform) {
    item.status = 'error'
    item.errorMsg = t('invalidUrl')
    return
  }
  item.status = 'loading'
  item.errorMsg = undefined
  try {
    const res = await fetch(`/api/download/${item.platform}?url=${encodeURIComponent(item.url)}&lang=${locale.value}`)
    const json = await res.json()
    if (!res.ok || !json.status || !json.result) {
      throw new Error(json.message || t('errorFetch'))
    }
    const d = json.result
    let dlUrl = ''
    let ext = 'mp4'
    let title = d.title || `${item.platform} media`
    if (item.platform === 'spotify' || item.platform === 'soundcloud') {
      dlUrl = d.downloadUrl || d.download_url || ''
      ext = 'mp3'
    } else if (item.platform === 'tiktok') {
      dlUrl = d.video || d.video_hd || d.audio || (d.images?.[0] ?? '')
      ext = !d.video && !d.video_hd && d.audio ? 'm4a' : (d.images?.length && !d.video ? 'jpg' : 'mp4')
    } else if (item.platform === 'capcut') {
      dlUrl = d.video || ''
    } else if (item.platform === 'pinterest') {
      dlUrl = d.videoUrl || (d.images?.[0] ?? '')
      ext = d.videoUrl ? 'mp4' : 'jpg'
    } else {
      dlUrl = d.videoUrl || d.url || ''
    }
    if (!dlUrl) throw new Error(t('noDirectLink'))

    item.title = title
    item.downloadUrl = dlUrl
    item.filename = `${title.replace(/[\\/:*?"<>|]/g, '_')}.${ext}`
    item.status = 'ready'
    historyStore.addItem({
      platform: item.platform,
      url: item.url,
      title,
      thumbnail: d.thumbnail || d.cover || '',
      duration: String(d.duration || ''),
      download_url: dlUrl,
      media_type: ext === 'mp3' || ext === 'm4a' ? 'audio' : 'video',
      size: d.size || 'Unknown',
    })
  } catch (err: any) {
    item.status = 'error'
    item.errorMsg = err?.message || t('errorFetch')
  }
}

const analyzeBatch = async () => {
  if (isBatchRunning.value) return
  parseBatchUrls()
  if (batchItems.value.length === 0) return
  isBatchRunning.value = true
  try {
    const targets = batchItems.value.filter(i => i.status === 'pending')
    for (const item of targets) {
      await fetchBatchItem(item)
    }
  } finally {
    isBatchRunning.value = false
  }
}

const retryFailedBatch = async () => {
  if (isBatchRunning.value) return
  const failed = batchItems.value.filter(i => i.status === 'error' && i.platform)
  if (failed.length === 0) return
  isBatchRunning.value = true
  try {
    for (const item of failed) {
      await fetchBatchItem(item)
    }
  } finally {
    isBatchRunning.value = false
  }
}

const downloadAllReadyBatch = () => {
  const ready = batchItems.value.filter(i => i.status === 'ready' && i.downloadUrl)
  ready.forEach((item, idx) => {
    setTimeout(() => proxyDownload(item.downloadUrl, item.filename), idx * 250)
  })
}

const clearBatch = () => {
  batchText.value = ''
  batchItems.value = []
}

// ── Proxy Download Helper ──
function proxyDownload(rawUrl: string, filename = 'vidvi-download') {
  if (!rawUrl) return
  // Cobalt tunnel URLs already send Content-Disposition: attachment with proper filename
  // Downloading directly avoids serverless proxy bandwidth and 30s timeout limitations
  const isDirectAttachment = rawUrl.includes('/tunnel/')
  const targetUrl = isDirectAttachment
    ? rawUrl
    : `/api/proxy-download?url=${encodeURIComponent(rawUrl)}&filename=${encodeURIComponent(filename)}`
  const a = document.createElement('a')
  a.href = targetUrl
  a.download = filename
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

// ── Primary Download Trigger (Auto-Download) ──
const triggerPrimaryDownload = (platform: Platform, data: any) => {
  if (!data) return
  try {
    let dlUrl = ''
    let filename = ''

    if (platform === 'spotify') {
      dlUrl = data.downloadUrl || data.download_url || data.download || data.url || ''
      filename = (data.title || 'Spotify_Track') + '.mp3'
    } else if (platform === 'tiktok') {
      dlUrl = data.video || data.video_hd || data.audio || ''
      const isAudio = !data.video && !data.video_hd
      filename = (data.title || 'TikTok_Video') + (isAudio ? '.mp3' : '.mp4')
    } else if (platform === 'capcut') {
      dlUrl = data.video || data.url || ''
      filename = (data.title || 'CapCut_Template') + '.mp4'
    } else if (platform === 'youtube') {
      dlUrl = data.videoUrl || data.url || ''
      filename = (data.title || 'YouTube_Video') + '.mp4'
    } else if (platform === 'instagram') {
      dlUrl = data.videoUrl || data.url || ''
      filename = (data.title || 'Instagram_Video') + '.mp4'
    } else if (platform === 'facebook') {
      dlUrl = data.videoUrl || data.url || ''
      filename = (data.title || 'Facebook_Video') + '.mp4'
    } else if (platform === 'twitter') {
      dlUrl = data.videoUrl || data.url || ''
      filename = (data.title || 'Twitter_Video') + '.mp4'
    } else if (platform === 'pinterest') {
      dlUrl = data.videoUrl || (data.images?.[0] ?? '')
      filename = (data.title || 'Pinterest') + (data.videoUrl ? '.mp4' : '.jpg')
    } else if (platform === 'soundcloud') {
      dlUrl = data.downloadUrl || ''
      filename = (data.title || 'SoundCloud_Track') + '.mp3'
    } else if (platform === 'reddit') {
      dlUrl = data.videoUrl || ''
      filename = (data.title || 'Reddit_Video') + '.mp4'
    }

    if (dlUrl) {
      proxyDownload(dlUrl, filename)
      message.success(t('autoDownloading'))
    }
  } catch (e) {
    console.error('Auto-download trigger failed:', e)
  }
}

// ── Clipboard & Auto-Paste Helpers ──
const isPastingAndDownloading = ref(false)
const isAutoDownloadRequested = ref(false)
const lastProcessedUrl = ref('')

const pasteFromClipboard = async () => {
  try {
    if (!navigator?.clipboard?.readText) {
      message.error(t('clipboardPermissionDenied'))
      return
    }
    const text = await navigator.clipboard.readText()
    if (!text || !text.trim()) {
      message.warning(t('clipboardEmpty'))
      return
    }
    const clean = extractUrl(text) || text.trim()
    inputUrl.value = clean
    const plat = detectPlatform(clean)
    if (plat) {
      selectedPlatform.value = plat
      message.success(t('linkPasted'))
    } else {
      message.warning(t('noSupportedLinkFound'))
    }
  } catch (err: any) {
    message.error(t('clipboardPermissionDenied'))
    console.error('Failed to read clipboard:', err)
  }
}

const pasteAndDownload = async () => {
  if (isPastingAndDownloading.value) return
  isPastingAndDownloading.value = true

  try {
    if (!navigator?.clipboard?.readText) {
      message.error(t('clipboardPermissionDenied'))
      return
    }
    const text = await navigator.clipboard.readText()
    if (!text || !text.trim()) {
      message.warning(t('clipboardEmpty'))
      return
    }
    const clean = extractUrl(text) || text.trim()
    const plat = detectPlatform(clean)
    if (!plat) {
      inputUrl.value = clean
      message.error(t('noSupportedLinkFound'))
      return
    }

    inputUrl.value = clean
    selectedPlatform.value = plat
    isAutoDownloadRequested.value = true
    lastProcessedUrl.value = clean

    await nextTick()
    handleSearch()
  } catch (err: any) {
    message.error(t('clipboardPermissionDenied'))
    console.error('Failed to read clipboard:', err)
  } finally {
    setTimeout(() => {
      isPastingAndDownloading.value = false
    }, 600)
  }
}

const checkAutoPaste = async () => {
  if (!appStore.autoPasteDownload) return
  if (currentStep.value !== 1) return
  if (inputUrl.value.trim() !== '') return
  if (typeof document !== 'undefined' && !document.hasFocus()) return
  if (!navigator?.clipboard?.readText) return

  try {
    const text = await navigator.clipboard.readText()
    if (!text || !text.trim()) return

    const clean = extractUrl(text)
    if (!clean) return

    const plat = detectPlatform(clean)
    if (!plat) return

    // Prevent duplicate download loop for same URL on window focus
    if (clean === lastProcessedUrl.value) return

    lastProcessedUrl.value = clean
    inputUrl.value = clean
    selectedPlatform.value = plat
    isAutoDownloadRequested.value = true

    message.info(t('autoPasted'))
    await nextTick()
    handleSearch()
  } catch (error) {
    console.debug('Auto paste check skipped:', error)
  }
}

onMounted(() => {
  checkAutoPaste()
  window.addEventListener('focus', checkAutoPaste)
})

onUnmounted(() => {
  window.removeEventListener('focus', checkAutoPaste)
})
</script>

<template>
  <div class="borderless-card">
    <!-- STEP 1: INPUT URL -->
    <div v-if="currentStep === 1" class="step-container">
      <div class="header-section text-center">
        <button type="button" class="app-logo-badge" @click="handleReset" aria-label="Vidvi">
          <div class="logo-glow" aria-hidden="true"></div>
          <img src="/app-icon.png" alt="Vidvi Logo" class="hero-logo-img" />
        </button>
        <div class="brand-title-wrap">
          <h1>Vidvi</h1>
        </div>
        <p class="subtitle">{{ t('subtitle') }}</p>
      </div>

      <div class="form-container">
        <!-- Single / Batch Mode Toggle (from Mori) -->
        <div class="mode-switch" role="group" aria-label="Download mode">
          <button
            type="button"
            class="mode-btn"
            :class="{ active: inputMode === 'single' }"
            :aria-pressed="inputMode === 'single'"
            @click="inputMode = 'single'"
          >
            {{ t('modeSingle') }}
          </button>
          <button
            type="button"
            class="mode-btn"
            :class="{ active: inputMode === 'batch' }"
            :aria-pressed="inputMode === 'batch'"
            @click="inputMode = 'batch'"
          >
            {{ t('modeBatch') }}
          </button>
        </div>

        <div v-if="inputMode === 'single'" class="custom-input-group">
          <div class="input-wrapper">
            <label for="vidvi-url-input" class="sr-only">{{ t('searchPlaceholder') }}</label>
            <input
              id="vidvi-url-input"
              v-model="inputUrl"
              type="url"
              inputmode="url"
              autocomplete="off"
              autocapitalize="off"
              spellcheck="false"
              class="custom-input"
              :placeholder="t('searchPlaceholder')"
              @keyup.enter="handleSearch"
              style="padding-right: 96px;"
            />
            <button
              v-if="!inputUrl"
              type="button"
              class="input-action-btn paste-btn"
              :aria-label="t('paste')"
              @click="pasteFromClipboard"
            >
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"></path><rect x="8" y="2" width="8" height="4" rx="1" ry="1"></rect></svg>
              <span>{{ t('paste') }}</span>
            </button>
            <button
              v-else
              type="button"
              class="input-action-btn clear-btn"
              :aria-label="t('clearInput')"
              :title="t('clearInput')"
              @click="inputUrl = ''"
            >
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
            </button>
          </div>

          <!-- Inline URL detection / validation hint -->
          <div v-if="inputUrl.trim().length > 0" class="url-feedback" role="status" aria-live="polite">
            <span v-if="isValidUrl && currentPlatformLabel" class="url-status valid">
              <span class="status-dot-sm" :style="{ backgroundColor: currentPlatformColor }"></span>
              {{ t('detectedPlatform') }}: {{ currentPlatformLabel }}
            </span>
            <span v-else-if="inputUrl.trim().length > 5" class="url-status invalid">
              {{ t('urlHintInvalid') }}
            </span>
          </div>

          <button
            type="button"
            class="btn-primary"
            :disabled="!isValidUrl"
            @click="handleSearch"
          >
            {{ t('downloadBtn') }}
          </button>
          <button
            v-if="!inputUrl"
            type="button"
            class="btn-paste-download"
            :class="{ loading: isPastingAndDownloading }"
            :disabled="isPastingAndDownloading"
            @click="pasteAndDownload"
          >
            <template v-if="!isPastingAndDownloading">
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="8 17 12 21 16 17"></polyline><line x1="12" y1="12" x2="12" y2="21"></line><path d="M20.88 18.09A5 5 0 0 0 18 9h-1.26A8 8 0 1 0 3 16.29"></path></svg>
              <span>{{ t('pasteAndDownload') }}</span>
            </template>
            <template v-else>
              <span class="btn-spinner" aria-hidden="true"></span>
              <span>{{ t('downloading') }}</span>
            </template>
          </button>
        </div>

        <!-- Batch Mode (from Mori) -->
        <div v-else class="batch-group">
          <label for="vidvi-batch-input" class="sr-only">{{ t('batchPlaceholder') }}</label>
          <textarea
            id="vidvi-batch-input"
            v-model="batchText"
            rows="4"
            class="batch-textarea"
            :placeholder="t('batchPlaceholder')"
          ></textarea>
          <div class="batch-controls">
            <button
              type="button"
              class="btn-primary batch-analyze-btn"
              :disabled="!batchText.trim() || isBatchRunning"
              @click="analyzeBatch"
            >
              <span v-if="isBatchRunning" class="btn-spinner" aria-hidden="true"></span>
              <span>{{ isBatchRunning ? t('downloading') : t('batchAnalyze') }}</span>
            </button>
            <button
              v-if="batchItems.some(i => i.status === 'ready')"
              type="button"
              class="btn-secondary"
              @click="downloadAllReadyBatch"
            >
              {{ t('batchDownloadAll') }} ({{ batchItems.filter(i => i.status === 'ready').length }})
            </button>
            <button
              v-if="batchItems.some(i => i.status === 'error' && i.platform)"
              type="button"
              class="btn-secondary"
              :disabled="isBatchRunning"
              @click="retryFailedBatch"
            >
              {{ t('batchRetryFailed') }}
            </button>
            <button
              v-if="batchText || batchItems.length"
              type="button"
              class="btn-secondary"
              :disabled="isBatchRunning"
              @click="clearBatch"
            >
              {{ t('batchClear') }}
            </button>
          </div>

          <ul v-if="batchItems.length > 0" class="batch-list">
            <li v-for="item in batchItems" :key="item.id" class="batch-item">
              <div class="batch-item-info">
                <span class="batch-plat">{{ item.platform || '?' }}</span>
                <span class="batch-title" :title="item.title">{{ item.title }}</span>
                <span class="batch-status" :class="item.status">
                  {{
                    item.status === 'ready' ? t('batchStatusReady') :
                    item.status === 'loading' ? t('batchStatusLoading') :
                    item.status === 'error' ? (item.errorMsg || t('batchStatusError')) :
                    t('batchStatusPending')
                  }}
                </span>
              </div>
              <button
                v-if="item.status === 'ready' && item.downloadUrl"
                type="button"
                class="batch-dl-btn"
                @click="proxyDownload(item.downloadUrl, item.filename)"
              >
                {{ t('downloadBtn') }}
              </button>
            </li>
          </ul>
        </div>

        <!-- Platform Grid -->
        <div class="platform-grid" role="group" :aria-label="t('selectPlatform')">
          <button
            v-for="p in platforms"
            :key="p.id"
            type="button"
            class="platform-badge"
            :class="{ active: selectedPlatform === p.id }"
            :aria-pressed="selectedPlatform === p.id"
            :style="selectedPlatform === p.id ? `--active-color: ${p.color}` : ''"
            @click="selectedPlatform = (p.id as Platform)"
          >
            <span class="platform-icon">
              <!-- YouTube -->
              <svg v-if="p.id === 'youtube'" viewBox="0 0 24 24" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>
              <!-- Instagram -->
              <svg v-else-if="p.id === 'instagram'" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>
              <!-- Facebook -->
              <svg v-else-if="p.id === 'facebook'" viewBox="0 0 24 24" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
              <!-- Twitter -->
              <svg v-else-if="p.id === 'twitter'" viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
              <!-- TikTok -->
              <svg v-else-if="p.id === 'tiktok'" viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 01-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 01-2.88 2.5 2.89 2.89 0 01-2.89-2.89 2.89 2.89 0 012.89-2.89c.28 0 .54.04.79.1V9.01a6.28 6.28 0 00-.79-.05 6.34 6.34 0 00-6.34 6.34 6.34 6.34 0 006.34 6.34 6.34 6.34 0 006.34-6.34V8.89a8.18 8.18 0 004.78 1.52V6.97a4.85 4.85 0 01-1.02-.28z"/></svg>
              <!-- Spotify -->
              <svg v-else-if="p.id === 'spotify'" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>
              <!-- CapCut -->
              <svg v-else-if="p.id === 'capcut'" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 100 20A10 10 0 0012 2zm0 18a8 8 0 110-16 8 8 0 010 16zm-1-13h2v6h-2zm0 8h2v2h-2z"/></svg>
              <!-- Pinterest -->
              <svg v-else-if="p.id === 'pinterest'" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.373 0 0 5.373 0 12c0 5.084 3.163 9.426 7.627 11.174-.105-.949-.2-2.405.042-3.441.218-.937 1.407-5.965 1.407-5.965s-.359-.719-.359-1.782c0-1.668.967-2.914 2.171-2.914 1.023 0 1.518.769 1.518 1.69 0 1.029-.655 2.568-.994 3.995-.283 1.194.599 2.169 1.777 2.169 2.133 0 3.772-2.249 3.772-5.495 0-2.873-2.064-4.882-5.012-4.882-3.414 0-5.418 2.561-5.418 5.207 0 1.031.397 2.138.893 2.738.098.119.112.224.083.345l-.333 1.36c-.053.22-.174.267-.402.161-1.499-.698-2.436-2.889-2.436-4.649 0-3.785 2.75-7.262 7.929-7.262 4.163 0 7.398 2.967 7.398 6.931 0 4.136-2.607 7.464-6.227 7.464-1.216 0-2.359-.632-2.75-1.378l-.748 2.853c-.271 1.043-1.002 2.35-1.492 3.146C9.57 23.812 10.763 24 12 24c6.627 0 12-5.373 12-12S18.627 0 12 0z"/></svg>
              <!-- SoundCloud -->
              <svg v-else-if="p.id === 'soundcloud'" viewBox="0 0 24 24" fill="currentColor"><path d="M11.56 8.87V17h8.76c1.56 0 2.68-1.1 2.68-2.62 0-1.36-.98-2.46-2.27-2.62-.19-2.73-2.47-4.88-5.25-4.88-1.57 0-2.99.69-3.92 1.99zm-1.46.79v7.34h.79V9.48c-.27.05-.53.11-.79.18zm-1.48.61v6.73h.78v-6.95c-.27.06-.53.13-.78.22zm-1.48.9v5.83h.78v-6.13c-.27.09-.53.19-.78.3zm-1.47 1.3v4.53h.77v-4.9c-.27.11-.53.23-.77.37zm-1.48 1.5v3.03h.77v-3.44c-.28.12-.54.26-.77.41zm-1.48 1.44v1.59h.77v-2.01c-.28.13-.54.27-.77.42z"/></svg>
              <!-- Reddit -->
              <svg v-else-if="p.id === 'reddit'" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm5.01 4.744c.688 0 1.25.561 1.25 1.249a1.25 1.25 0 0 1-2.498.056l-2.597-.547-.8 3.747c1.824.07 3.48.632 4.674 1.488.308-.309.73-.491 1.207-.491.968 0 1.754.786 1.754 1.754 0 .716-.435 1.333-1.01 1.614a3.111 3.111 0 0 1 .042.52c0 2.694-3.13 4.87-7.004 4.87-3.874 0-7.004-2.176-7.004-4.87 0-.183.015-.366.043-.534A1.748 1.748 0 0 1 4.028 12c0-.968.786-1.754 1.754-1.754.463 0 .898.196 1.207.49 1.207-.883 2.878-1.43 4.744-1.487l.885-4.182a.342.342 0 0 1 .14-.197.35.35 0 0 1 .238-.042l2.906.617a1.214 1.214 0 0 1 1.108-.701zM9.25 12C8.561 12 8 12.562 8 13.25c0 .687.561 1.248 1.25 1.248.687 0 1.248-.561 1.248-1.249 0-.688-.561-1.249-1.249-1.249zm5.5 0c-.687 0-1.248.561-1.248 1.25 0 .687.561 1.248 1.249 1.248.688 0 1.249-.561 1.249-1.249 0-.687-.562-1.249-1.25-1.249zm-5.466 3.99a.327.327 0 0 0-.231.094.33.33 0 0 0 0 .463c.842.842 2.484.913 2.961.913.477 0 2.105-.056 2.961-.913a.361.361 0 0 0 .029-.463.33.33 0 0 0-.464 0c-.547.533-1.684.73-2.512.73-.828 0-1.979-.196-2.512-.73a.326.326 0 0 0-.232-.095z"/></svg>
            </span>
            <span class="platform-label">{{ p.label }}</span>
          </button>
        </div>

        <p class="supported-note">{{ t('supportedPlatforms') }}</p>
      </div>
    </div>

    <!-- STEP 2: PROCESSING -->
    <div v-else-if="currentStep === 2" class="step-container text-center processing-state" role="status" aria-live="polite">
      <div class="loader-wrapper">
        <div class="spinner-ring" aria-hidden="true"></div>
        <img src="/app-icon.png" alt="Vidvi" class="processing-logo" />
      </div>
      <h2 class="pulse" style="margin-top: var(--spacing-md); font-size: 1.25rem;">{{ t('downloading') }}</h2>
      <p style="margin-top: 8px">{{ t('detecting') }}</p>
      <button type="button" class="btn-secondary" style="margin-top: var(--spacing-lg)" @click="handleReset">
        {{ t('back') }}
      </button>
    </div>

    <!-- STEP 3: RESULT -->
    <div v-else-if="currentStep === 3" class="step-container">
      <div class="result-card" v-if="normalizedResult">
        <!-- Platform header badge -->
        <div class="result-platform-badge" :style="`background: ${currentPlatformColor}1a; color: ${currentPlatformColor};`">
          {{ currentPlatformLabel }}
        </div>

        <!-- Slideshow / Photo mode (TikTok) -->
        <div v-if="normalizedResult.images.length > 0" class="media-details">
          <div class="slideshow-header">
            <div class="slideshow-meta">
              <span class="slideshow-badge">
                <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="inline-icon"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><polyline points="21 15 16 10 5 21"></polyline></svg>
                Slideshow · {{ normalizedResult.images.length }} foto
              </span>
              <h2>{{ normalizedResult.title }}</h2>
              <p v-if="normalizedResult.author" class="artist-name">{{ normalizedResult.author }}</p>
            </div>
          </div>

          <div class="photo-preview-frame">
            <div class="photo-grid">
              <div
                v-for="(imgUrl, idx) in normalizedResult.images"
                :key="idx"
                role="button"
                tabindex="0"
                class="photo-item"
                :class="{ 'photo-active': activePhotoIndex === idx }"
                :aria-label="`Foto ${Number(idx) + 1}`"
                @click="handlePhotoClick(idx)"
                @keydown.enter.prevent="handlePhotoClick(idx)"
                @keydown.space.prevent="handlePhotoClick(idx)"
              >
                <img :src="imgUrl" :alt="`Foto ${Number(idx) + 1}`" class="photo-thumb" loading="lazy" referrerpolicy="no-referrer" />
                <div class="photo-overlay">
                  <button
                    type="button"
                    class="photo-center-dl-btn"
                    @click.stop="proxyDownload(imgUrl, `${normalizedResult.title}_foto${Number(idx) + 1}.jpg`); clearActivePhoto()"
                    :title="`Unduh foto ${Number(idx) + 1}`"
                    :aria-label="`Unduh foto ${Number(idx) + 1}`"
                  >
                    <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="download-actions">
            <button
              type="button"
              class="btn-download"
              @click="normalizedResult.images.forEach((url: string, i: number) => proxyDownload(url, `${normalizedResult!.title}_foto${i + 1}.jpg`))"
            >
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="button-icon"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
              {{ t('downloadAllPhotos') }} ({{ normalizedResult.images.length }})
            </button>
            <button
              v-if="normalizedResult.audioUrl"
              type="button"
              class="btn-download secondary"
              @click="proxyDownload(normalizedResult.audioUrl, normalizedResult.audioFilename)"
            >
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="button-icon"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>
              {{ t('audioOnly') }}
            </button>
            <div class="reset-wrapper text-center">
              <button type="button" class="btn-secondary" @click="handleReset">
                <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="button-icon"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
                {{ t('downloadAnother') }}
              </button>
            </div>
          </div>
        </div>

        <!-- Standard Media Result (Video / Audio) -->
        <div v-else class="media-details">
          <div
            v-if="normalizedResult.thumbnail || (normalizedResult.allowVideoPreview && normalizedResult.videoUrl)"
            class="cover-wrapper"
            :class="{ 'video-wrapper': normalizedResult.allowVideoPreview, 'wide': normalizedResult.isWideCover }"
          >
            <template v-if="normalizedResult.allowVideoPreview">
              <template v-if="!isVideoPlaying && normalizedResult.thumbnail">
                <img :src="normalizedResult.thumbnail" :alt="normalizedResult.title" class="media-cover" referrerpolicy="no-referrer" />
                <button
                  v-if="normalizedResult.videoUrl"
                  type="button"
                  class="play-overlay-btn"
                  :aria-label="t('playPreview')"
                  @click="isVideoPlaying = true"
                >
                  <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>
                </button>
              </template>
              <video
                v-else-if="normalizedResult.videoUrl"
                :src="getProxyUrl(normalizedResult.videoUrl, true)"
                controls
                autoplay
                playsinline
                class="media-video"
              ></video>
            </template>
            <img
              v-else-if="normalizedResult.thumbnail"
              :src="normalizedResult.thumbnail"
              :alt="normalizedResult.title"
              class="media-cover"
              referrerpolicy="no-referrer"
            />
          </div>

          <div class="meta-info">
            <label for="vidvi-rename-title" class="rename-label">{{ t('renameTitleLabel') }}</label>
            <input
              id="vidvi-rename-title"
              v-model="customTitle"
              type="text"
              class="inline-title-input"
              :aria-label="t('renameTitleLabel')"
            />
            <p v-if="normalizedResult.author" class="artist-name">{{ normalizedResult.author }}</p>
            <p v-if="normalizedResult.album" class="meta-row">{{ normalizedResult.album }}</p>
            <p v-if="normalizedResult.duration" class="meta-row">{{ t('duration') }}: {{ formatDuration(normalizedResult.duration) }}</p>
            <p v-if="normalizedResult.size" class="meta-row">{{ t('size') }}: {{ normalizedResult.size }}</p>
          </div>

          <div class="download-actions">
            <!-- Instagram multi-item picker -->
            <template v-if="normalizedResult.picker && normalizedResult.picker.length > 0">
              <button
                v-for="(item, i) in normalizedResult.picker"
                :key="i"
                type="button"
                class="btn-download"
                @click="proxyDownload(item.url, `instagram_${Number(i) + 1}.mp4`)"
              >
                <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="button-icon"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                {{ t('downloadVideo') }} {{ normalizedResult.picker.length > 1 ? `#${Number(i) + 1}` : '' }}
              </button>
            </template>

            <!-- Primary video download -->
            <button
              v-else-if="normalizedResult.videoUrl"
              type="button"
              class="btn-download"
              @click="proxyDownload(normalizedResult.videoUrl, `${safeCustomTitle}.mp4`)"
            >
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="button-icon"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
              {{ selectedPlatform === 'tiktok' ? t('videoNoWatermark') : t('downloadVideo') }}
            </button>

            <!-- Watermark variant (TikTok) -->
            <button
              v-if="normalizedResult.videoWatermarkUrl"
              type="button"
              class="btn-download secondary"
              @click="proxyDownload(normalizedResult.videoWatermarkUrl, `${safeCustomTitle}_wm.mp4`)"
            >
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="button-icon"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
              {{ t('videoWatermark') }}
            </button>

            <!-- Audio download (primary for Spotify/SoundCloud, secondary for TikTok/YouTube) -->
            <button
              v-if="normalizedResult.audioUrl"
              type="button"
              class="btn-download"
              :class="{ secondary: !!normalizedResult.videoUrl }"
              @click="proxyDownload(normalizedResult.audioUrl, `${safeCustomTitle}.${normalizedResult.audioFilename.split('.').pop() || 'mp3'}`)"
            >
              <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="button-icon"><path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>
              {{ t('audioOnly') }}
            </button>

            <!-- No direct link fallback -->
            <span
              v-if="!normalizedResult.videoUrl && !normalizedResult.audioUrl && !(normalizedResult.picker && normalizedResult.picker.length)"
              class="no-link"
            >
              {{ t('noDirectLink') }}
            </span>

            <div class="reset-wrapper text-center">
              <button type="button" class="btn-secondary" @click="handleReset">
                <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" class="button-icon"><line x1="19" y1="12" x2="5" y2="12"></line><polyline points="12 19 5 12 12 5"></polyline></svg>
                {{ t('downloadAnother') }}
              </button>
            </div>
          </div>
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
  min-height: 0;
  flex-grow: 1;
}

.step-container {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-lg);
  animation: slideUp var(--transition-smooth);
}

.text-center { text-align: center; }

/* ── App Hero Logo & Brand ── */
.header-section {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.app-logo-badge {
  position: relative;
  width: 66px;
  height: 66px;
  margin-bottom: 4px;
  border-radius: 17px;
  background: var(--bg-secondary);
  border: 1px solid rgba(255, 255, 255, 0.12);
  box-shadow: 0 10px 24px -6px rgba(0, 0, 0, 0.4), 0 0 16px rgba(255, 255, 255, 0.05);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.3s ease;
  user-select: none;
}

.app-logo-badge:hover {
  transform: translateY(-3px) scale(1.04);
  box-shadow: 0 14px 28px -6px rgba(0, 0, 0, 0.5), 0 0 24px rgba(var(--accent-rgb), 0.18);
}

.logo-glow {
  position: absolute;
  inset: -4px;
  background: radial-gradient(circle, rgba(134, 59, 255, 0.35) 0%, rgba(71, 191, 255, 0.15) 50%, transparent 70%);
  filter: blur(12px);
  border-radius: 20px;
  opacity: 0.65;
  z-index: 0;
  pointer-events: none;
  transition: opacity 0.3s ease;
}

.app-logo-badge:hover .logo-glow {
  opacity: 1;
}

.hero-logo-img {
  position: relative;
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 16px;
  z-index: 1;
  display: block;
}

.brand-title-wrap {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.brand-title-wrap h1 {
  font-size: 2.2rem;
  letter-spacing: -0.03em;
  background: linear-gradient(180deg, var(--text-primary) 0%, var(--text-secondary) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}

.pro-tag {
  display: none;
}

.url-feedback {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  min-height: 20px;
  padding: 0 4px;
}

.url-status {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.8rem;
  line-height: 1.4;
}

.url-status.valid {
  color: var(--text-secondary);
  font-weight: 500;
}

.url-status.invalid {
  color: #f87171;
}

html.light .url-status.invalid {
  color: #dc2626;
}

.status-dot-sm {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.subtitle {
  margin-top: 2px;
  color: var(--text-secondary);
}

.form-container {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  margin-top: var(--spacing-sm);
}

.input-wrapper {
  position: relative;
  width: 100%;
}

.input-action-btn {
  position: absolute;
  top: 50%;
  right: 8px;
  transform: translateY(-50%);
  background: var(--bg-tertiary);
  border: none;
  border-radius: 8px;
  color: var(--text-primary);
  padding: 6px 12px;
  font-size: 0.8rem;
  font-weight: 600;
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  transition: all var(--transition-fast);
}

.input-action-btn:hover {
  background: var(--accent-color);
  color: var(--bg-primary);
}

.input-action-btn.clear-btn {
  padding: 8px;
  border-radius: 50%;
  background: transparent;
  color: var(--text-secondary);
}

.input-action-btn.clear-btn:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.btn-paste-download {
  min-height: 56px;
  padding: 0 var(--spacing-lg);
  border-radius: var(--border-radius);
  border: 1.5px dashed color-mix(in srgb, var(--text-secondary) 30%, transparent);
  background-color: transparent;
  color: var(--text-primary);
  font-weight: 600;
  font-family: inherit;
  font-size: 1rem;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  transition: all var(--transition-fast);
}

.btn-paste-download:hover:not(:disabled) {
  background-color: rgba(var(--accent-rgb), 0.04);
  border-color: var(--accent-color);
  transform: translateY(-1px);
}

.btn-paste-download:active:not(:disabled) {
  transform: scale(0.98);
}

.btn-paste-download:disabled {
  opacity: 0.65;
  cursor: not-allowed;
}

.btn-spinner {
  width: 18px;
  height: 18px;
  border: 2px solid rgba(var(--accent-rgb), 0.25);
  border-top-color: var(--accent-color);
  border-radius: 50%;
  animation: btnSpin 0.75s linear infinite;
  display: inline-block;
}

@keyframes btnSpin {
  to {
    transform: rotate(360deg);
  }
}

/* ── Platform Grid ── */
.platform-grid {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px;
}

.platform-grid .platform-badge {
  flex: 0 1 calc(25% - 6px);
  min-width: 72px;
  min-height: 54px;
}

@media (max-width: 480px) {
  .platform-grid {
    gap: 6px;
  }
  .platform-grid .platform-badge {
    flex: 0 1 calc(25% - 5px);
    min-width: 68px;
  }
}

.platform-badge {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 10px 6px;
  border-radius: 12px;
  background: var(--bg-secondary);
  border: 1.5px solid transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: all var(--transition-fast);
  font-family: inherit;
}

.platform-badge:hover {
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  transform: translateY(-1px);
}

.platform-badge.active {
  background: color-mix(in srgb, var(--active-color) 12%, transparent);
  border-color: color-mix(in srgb, var(--active-color) 40%, transparent);
  color: var(--active-color);
  transform: translateY(-1px);
  box-shadow: 0 4px 16px color-mix(in srgb, var(--active-color) 15%, transparent);
}

.platform-icon {
  width: 20px;
  height: 20px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.platform-icon svg {
  width: 18px;
  height: 18px;
}

.platform-label {
  font-size: 0.65rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  white-space: nowrap;
}

.supported-note {
  text-align: center;
  font-size: 0.75rem;
  color: var(--text-tertiary);
  margin-top: -8px;
}

/* ── Processing State ── */
.processing-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  flex-grow: 1;
  height: 100%;
  gap: 16px;
}

.loader-wrapper {
  position: relative;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: var(--spacing-md);
}

.spinner-ring {
  width: 76px;
  height: 76px;
  border: 3px solid rgba(var(--accent-rgb), 0.08);
  border-top-color: var(--accent-color);
  border-radius: 50%;
  animation: spin 0.9s ease-in-out infinite;
}

.processing-logo {
  position: absolute;
  width: 44px;
  height: 44px;
  object-fit: contain;
  border-radius: 10px;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
  animation: pulseLogo 1.6s ease-in-out infinite alternate;
}

@keyframes pulseLogo {
  0% {
    transform: scale(0.92);
    opacity: 0.85;
  }
  100% {
    transform: scale(1.04);
    opacity: 1;
    filter: drop-shadow(0 0 10px rgba(var(--accent-rgb), 0.3));
  }
}

/* ── Result Card ── */
.result-card {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
}

.result-platform-badge {
  display: inline-block;
  align-self: flex-start;
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  padding: 4px 12px;
  border-radius: 20px;
}

.media-details {
  display: flex;
  flex-direction: column;
  gap: var(--spacing-md);
  align-items: center;
}

.media-details h2 {
  font-size: 1.25rem;
  line-height: 1.4;
  font-weight: 600;
  margin: 0;
  word-break: break-word;
}

.cover-wrapper {
  position: relative;
  width: 100%;
  max-width: 200px;
  aspect-ratio: 1;
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
  background: var(--bg-secondary);
}

.cover-wrapper.wide {
  max-width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 12px;
}

/* Responsive aspect-ratio video wrapper */
.cover-wrapper.video-wrapper {
  aspect-ratio: auto !important;
  width: auto !important;
  max-width: 100% !important;
  height: 200px; /* fixed height on mobile */
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
}

.cover-wrapper.video-wrapper.wide {
  max-width: 320px !important;
  aspect-ratio: 16 / 9 !important;
  height: auto !important;
  width: 100% !important;
}

.media-cover, .media-video {
  width: 100%;
  height: 100%;
  display: block;
}

.media-cover {
  object-fit: cover;
}

.media-video {
  width: auto;
  max-width: 100%;
  height: 100%;
  object-fit: contain;
  background: transparent;
}

@media (min-width: 768px) {
  .cover-wrapper.video-wrapper {
    height: 240px; /* larger height on desktop */
  }
}

.meta-info {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  width: 100%;
}

.artist-name {
  font-size: 1rem;
  color: var(--text-secondary);
  font-weight: 500;
}

.meta-row {
  font-size: 0.82rem;
  color: var(--text-tertiary);
}

/* ── Download Buttons ── */
.download-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
  max-width: 340px;
}

.btn-download {
  min-height: 52px;
  padding: 0 var(--spacing-md);
  border-radius: 14px;
  border: none;
  background: var(--accent-color);
  color: var(--bg-primary);
  font-weight: 600;
  font-family: inherit;
  font-size: 0.95rem;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  text-decoration: none;
  transition: all var(--transition-fast);
}

.btn-download:hover {
  background: var(--accent-hover);
  transform: translateY(-1px);
  box-shadow: 0 4px 12px rgba(var(--accent-rgb), 0.2);
}

.btn-download:active { transform: scale(0.98); }

.btn-download.secondary {
  background: var(--bg-secondary);
  color: var(--text-primary);
}

.btn-download.secondary:hover {
  background: var(--bg-tertiary);
  box-shadow: none;
}

.dl-icon {
  font-size: 1.1rem;
  font-weight: 700;
}

.no-link {
  color: var(--text-tertiary);
  font-size: 0.9rem;
  text-align: center;
  padding: var(--spacing-sm);
}

.reset-wrapper {
  margin-top: var(--spacing-sm);
  display: flex;
  justify-content: center;
  width: 100%;
}

.reset-wrapper .btn-secondary {
  width: 100%;
}

@keyframes slideUp {
  from { opacity: 0; transform: translateY(16px); }
  to { opacity: 1; transform: translateY(0); }
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* ── Slideshow / Photo Grid ── */
.slideshow-header {
  width: 100%;
  text-align: center;
}

.slideshow-meta {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.slideshow-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: rgba(255, 0, 80, 0.12);
  color: var(--tiktok-color);
  border-radius: 20px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  padding: 4px 12px;
  margin-bottom: 4px;
}

.photo-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  width: 100%;
  max-width: 500px;
  margin: 0 auto;
}

@media (max-width: 360px) {
  .photo-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

.photo-item {
  position: relative;
  aspect-ratio: 2 / 3;
  border-radius: 12px;
  overflow: hidden;
  cursor: pointer;
  background: var(--bg-secondary);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.photo-item:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.25);
}

.photo-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  transition: filter 0.3s ease, transform 0.3s ease;
}

/* Photo Overlay */
.photo-overlay {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(0, 0, 0, 0.3);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.3s ease;
}

/* Show overlay on hover or active click */
.photo-item:hover .photo-overlay,
.photo-item.photo-active .photo-overlay {
  opacity: 1;
  pointer-events: auto;
}

/* Blur and dim thumbnail on hover or active */
.photo-item:hover .photo-thumb,
.photo-item.photo-active .photo-thumb {
  filter: blur(4px) brightness(0.65);
}

/* Center Download Button */
.photo-center-dl-btn {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  border: none;
  background: var(--accent-color);
  color: var(--bg-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
  transform: scale(0.8);
  transition: transform 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275), background-color 0.2s;
}

.photo-item:hover .photo-center-dl-btn,
.photo-item.photo-active .photo-center-dl-btn {
  transform: scale(1);
}

.photo-center-dl-btn:hover {
  background: #ffffff !important;
  color: #000000 !important;
  transform: scale(1.1) !important;
}

@media (min-width: 768px) {
  /* Reduce gap in step-container on desktop */
  .step-container {
    gap: 16px !important;
  }

  /* Center & limit input form container width on desktop */
  .form-container {
    max-width: 800px;
    margin: 0 auto;
    width: 100%;
    gap: 16px !important;
  }

  /* Hide redundant supported text below platform badges */
  .supported-note {
    display: none !important;
  }

  /* Stretch platforms horizontally in 2 clean rows of 5 */
  .platform-grid {
    display: grid !important;
    grid-template-columns: repeat(5, 1fr) !important;
    gap: 10px;
  }
  .platform-grid .platform-badge {
    flex: none;
    min-width: 0;
  }

  /* Two column result card layout */
  .media-details {
    display: grid !important;
    grid-template-columns: 320px 1fr;
    grid-template-rows: auto auto;
    gap: var(--spacing-lg);
    align-items: start;
    text-align: left;
    width: 100%;
  }

  .media-details .cover-wrapper {
    grid-column: 1;
    grid-row: 1;
    max-width: 100%;
  }

  .media-details .meta-info {
    grid-column: 1;
    grid-row: 2;
    text-align: left;
    align-items: flex-start;
  }

  .media-details .download-actions {
    grid-column: 2;
    grid-row: 1 / span 2;
    max-width: 100%;
  }

  /* Special handling for TikTok Slideshow mode (preview frame + buttons) */
  .media-details:has(.photo-preview-frame) {
    grid-template-columns: 350px 1fr !important;
    grid-template-rows: auto 1fr !important;
  }

  .media-details:has(.photo-preview-frame) .slideshow-header {
    grid-column: 1;
    grid-row: 1;
    text-align: left;
  }

  .media-details:has(.photo-preview-frame) .download-actions {
    grid-column: 1;
    grid-row: 2;
    max-width: 100%;
    align-self: start;
  }

  .media-details:has(.photo-preview-frame) .photo-preview-frame {
    grid-column: 2;
    grid-row: 1 / span 2;
    max-width: 100% !important;
  }
}

/* Global photo preview frame box style */
.photo-preview-frame {
  width: 100%;
  box-sizing: border-box;
  scroll-behavior: smooth;
  -webkit-overflow-scrolling: touch;
  
  /* Mobile default styles - dynamic height */
  height: calc(100vh - 350px);
  min-height: 280px;
  max-height: 420px;
  overflow-y: auto;
  background: var(--bg-secondary);
  border: 1px solid var(--bg-tertiary);
  border-radius: var(--border-radius);
  padding: 12px;
  box-shadow: inset 0 4px 10px rgba(0, 0, 0, 0.25);
  /* Hide Firefox scrollbar */
  scrollbar-width: none;
}

/* Hide Chrome/Safari scrollbar globally */
.photo-preview-frame::-webkit-scrollbar {
  display: none;
}

@media (min-width: 768px) {
  .photo-preview-frame {
    height: calc(100vh - 280px);
    min-height: 380px;
    max-height: 520px;
    border-width: 1.5px;
    padding: 16px;
  }

  .photo-preview-frame .photo-grid {
    grid-template-columns: repeat(5, 1fr) !important;
    max-width: 100% !important;
  }
}

@media (min-width: 1024px) {
  .photo-preview-frame .photo-grid {
    grid-template-columns: repeat(6, 1fr) !important;
  }
}

/* Play button overlay premium styling */
.video-wrapper {
  position: relative;
  cursor: pointer;
}

.play-overlay-btn {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 50px;
  height: 50px;
  border-radius: 50%;
  border: none;
  background: rgba(255, 255, 255, 0.25);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  color: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
  cursor: pointer;
  transition: all 0.25s cubic-bezier(0.175, 0.885, 0.32, 1.275);
}

.play-overlay-btn svg {
  margin-left: 2px;
  width: 22px;
  height: 22px;
  transition: transform 0.2s ease;
}

.play-overlay-btn:hover {
  background: var(--accent-color) !important;
  color: var(--bg-primary) !important;
  transform: translate(-50%, -50%) scale(1.1) !important;
  box-shadow: 0 8px 24px rgba(var(--accent-rgb), 0.4) !important;
}

/* ── Single / Batch Mode & Inline Title Rename (from Mori) ── */
.mode-switch {
  display: inline-flex;
  align-self: center;
  background: var(--bg-secondary);
  border-radius: 12px;
  padding: 4px;
  gap: 4px;
}

.mode-btn {
  min-height: 36px;
  padding: 6px 18px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
  transition: all var(--transition-fast);
}

.mode-btn.active {
  background: var(--accent-color);
  color: var(--bg-primary);
}

.batch-group {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
}

.batch-textarea {
  width: 100%;
  min-height: 112px;
  padding: 14px 16px;
  border-radius: var(--border-radius);
  border: none;
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-family: inherit;
  font-size: 0.9rem;
  line-height: 1.5;
  resize: vertical;
  box-sizing: border-box;
}

.batch-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.batch-analyze-btn {
  flex: 1 1 180px;
  gap: 8px;
}

.batch-list {
  list-style: none;
  margin: 4px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 220px;
  overflow-y: auto;
}

.batch-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  background: var(--bg-secondary);
  border-radius: 12px;
}

.batch-item-info {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
}

.batch-plat {
  font-size: 0.68rem;
  font-weight: 700;
  text-transform: uppercase;
  padding: 3px 7px;
  border-radius: 6px;
  background: var(--bg-tertiary);
  color: var(--text-primary);
  flex-shrink: 0;
}

.batch-title {
  font-size: 0.85rem;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
}

.batch-status {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-tertiary);
  flex-shrink: 0;
}

.batch-status.ready { color: #10b981; }
.batch-status.error { color: #f87171; }
.batch-status.loading { color: var(--accent-color); }

.batch-dl-btn {
  min-height: 36px;
  padding: 6px 12px;
  border-radius: 8px;
  border: none;
  background: var(--accent-color);
  color: var(--bg-primary);
  font-family: inherit;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

.rename-label {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--text-tertiary);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.inline-title-input {
  width: 100%;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--bg-tertiary);
  background: var(--bg-secondary);
  color: var(--text-primary);
  font-family: inherit;
  font-size: 1rem;
  font-weight: 600;
  box-sizing: border-box;
  text-align: inherit;
}

.inline-title-input:focus {
  background: var(--bg-tertiary);
}
</style>

