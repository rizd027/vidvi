// ─── Scrapers adapted from coflyn/Mori (https://github.com/coflyn/Mori) ────
// Pure fetch implementation for Pinterest, SoundCloud, and Reddit.

const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// ─── Pinterest Scraper ───────────────────────────────────────────────────────
export async function handlePinterest(url) {
  let targetUrl = url;

  if (targetUrl.includes('pin.it')) {
    try {
      const expandRes = await fetch(targetUrl, {
        headers: { 'User-Agent': CHROME_UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(8000),
      });
      if (expandRes.url && !expandRes.url.includes('pin.it')) {
        targetUrl = expandRes.url;
      } else {
        const html = await expandRes.text();
        const canonical = html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i);
        if (canonical?.[1]) targetUrl = canonical[1];
      }
    } catch {
      // keep original url
    }
  }

  const pageRes = await fetch(targetUrl, {
    headers: {
      'User-Agent': CHROME_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.5',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!pageRes.ok) {
    throw new Error('Failed to fetch Pinterest page.');
  }

  const html = await pageRes.text();
  let title = '';
  const pinTitleMatch =
    html.match(/data-test-id=["']pin-title["'][^>]*>([\s\S]*?)<\/h1>/i) ||
    html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (pinTitleMatch?.[1]) {
    const cleanH1 = pinTitleMatch[1].replace(/<[^>]+>/g, '').trim();
    if (cleanH1 && !/^pinterest$/i.test(cleanH1)) title = cleanH1;
  }

  if (!title) {
    const ogTitle =
      html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i) ||
      html.match(/<meta[^>]+content="([^"]+)"[^>]+property="og:title"/i);
    if (ogTitle?.[1]) title = ogTitle[1].replace(/\s*\|\s*Pinterest$/i, '').trim();
  }
  if (!title) title = 'Pinterest Pin';

  const videoMatches =
    html.match(/https:\/\/(?:v1\.pinimg\.com|7\.pinimg\.com|v\.pinimg\.com)\/[^"'\s]+\.mp4/gi) ||
    html.match(/https:\/\/[^"'\s]+\.mp4[^\s"']*/gi) ||
    [];

  let rawImageMatches =
    html.match(/https:\/\/i\.pinimg\.com\/originals\/[a-zA-Z0-9\/._-]+\.(?:jpg|jpeg|png|webp)/gi) || [];
  if (rawImageMatches.length === 0) {
    rawImageMatches =
      html.match(/https:\/\/i\.pinimg\.com\/736x\/[a-zA-Z0-9\/._-]+\.(?:jpg|jpeg|png|webp)/gi) || [];
  }

  const isSiteAsset = (u) =>
    u.includes('d53b014d86a6b6761bf649a0ed813c2b') ||
    u.includes('/avatars/') ||
    u.includes('/profile/') ||
    u.includes('sprite') ||
    u.includes('placeholder');

  const uniqueVideos = [...new Set(videoMatches)];
  const uniqueImages = [...new Set(rawImageMatches.filter((u) => !isSiteAsset(u)))];

  if (uniqueVideos.length === 0 && uniqueImages.length === 0) {
    throw new Error('Could not find downloadable media on this Pinterest pin.');
  }

  return {
    title,
    author: 'Pinterest',
    thumbnail: uniqueImages[0] || uniqueVideos[0] || '',
    videoUrl: uniqueVideos[0] || '',
    images: uniqueVideos.length === 0 ? uniqueImages.slice(0, 12) : [],
  };
}

// ─── SoundCloud Scraper ──────────────────────────────────────────────────────
const SC_DEFAULT_CLIENT_ID = 'Hpp4j7peQTPimFlKMjTX3y3mK2946b7y';
let scCachedClientId = null;
let scLastClientFetch = 0;

async function getSoundcloudClientId() {
  if (scCachedClientId && Date.now() - scLastClientFetch < 3600000) {
    return scCachedClientId;
  }
  try {
    const res = await fetch('https://soundcloud.com', {
      headers: { 'User-Agent': CHROME_UA },
      signal: AbortSignal.timeout(8000),
    });
    const html = await res.text();
    const scriptMatches = [...html.matchAll(/<script[^>]+src=["']([^"']*sndcdn\.com[^"']+)["']/gi)].map(
      (m) => m[1]
    );
    for (const src of scriptMatches.slice(-4)) {
      try {
        const sr = await fetch(src, {
          headers: { 'User-Agent': CHROME_UA },
          signal: AbortSignal.timeout(6000),
        });
        const js = await sr.text();
        const match = js.match(/client_id[:=]["']([a-zA-Z0-9]{32})["']/);
        if (match?.[1]) {
          scCachedClientId = match[1];
          scLastClientFetch = Date.now();
          return scCachedClientId;
        }
      } catch {
        // try next script
      }
    }
  } catch {
    // fallback to default client id
  }
  scCachedClientId = SC_DEFAULT_CLIENT_ID;
  return scCachedClientId;
}

export async function handleSoundCloud(url) {
  let cleanUrl = url.trim().split('?')[0];
  if (/^https?:\/\/on\.soundcloud\.com\//i.test(cleanUrl)) {
    try {
      const redir = await fetch(cleanUrl, {
        headers: { 'User-Agent': CHROME_UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(6000),
      });
      if (redir.url && !redir.url.includes('on.soundcloud.com')) {
        cleanUrl = redir.url.split('?')[0];
      }
    } catch {
      // keep original
    }
  }

  const clientId = await getSoundcloudClientId();
  const resolveRes = await fetch(
    `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(cleanUrl)}&client_id=${clientId}`,
    {
      headers: { 'User-Agent': CHROME_UA },
      signal: AbortSignal.timeout(10000),
    }
  );

  if (!resolveRes.ok) {
    throw new Error('Could not resolve SoundCloud track metadata.');
  }

  const data = await resolveRes.json();
  if (!data || (!data.title && !data.media)) {
    throw new Error('Could not resolve SoundCloud track metadata.');
  }

  const title = data.title || 'SoundCloud Track';
  const author = data.user?.username || data.user?.name || 'SoundCloud Artist';
  const rawThumb = data.artwork_url || data.user?.avatar_url || '';
  const thumbnail = rawThumb.replace('-large.', '-t500x500.');
  const duration = data.duration ? Math.round(data.duration / 1000) : '';
  const transcodings = data.media?.transcodings || [];

  const progressive = transcodings.filter((t) => t.format?.protocol === 'progressive');
  const ordered = progressive.length > 0 ? progressive : transcodings;

  let downloadUrl = '';
  for (const t of ordered) {
    if (!t.url) continue;
    try {
      const sRes = await fetch(`${t.url}?client_id=${clientId}`, {
        headers: { 'User-Agent': CHROME_UA },
        signal: AbortSignal.timeout(8000),
      });
      const sData = await sRes.json();
      if (sData?.url) {
        downloadUrl = sData.url;
        break;
      }
    } catch {
      // try next transcoding
    }
  }

  if (!downloadUrl) {
    throw new Error('No downloadable audio stream found for this track.');
  }

  return {
    title,
    artist: author,
    thumbnail,
    downloadUrl,
    duration,
  };
}

// ─── Reddit Scraper ──────────────────────────────────────────────────────────
export async function handleReddit(url) {
  const cleanUrl = url.trim();
  const rapidUrl = `https://rapidsave.com/info?url=${encodeURIComponent(cleanUrl)}`;

  const res = await fetch(rapidUrl, {
    headers: {
      'User-Agent': CHROME_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Referer: 'https://rapidsave.com/',
    },
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    throw new Error('Failed to fetch Reddit media.');
  }

  const html = await res.text();
  const dlMatch =
    html.match(/class="downloadbutton"[^>]*href="([^"]+)"/i) ||
    html.match(/href="([^"]*sd\.rapidsave\.com\/download\.php[^"]*)"/i) ||
    html.match(/href="([^"]*download\.php\?[^"]*)"/i);

  if (
    !dlMatch ||
    dlMatch[1].startsWith('/') ||
    dlMatch[1].includes('reddit-downloader-bot')
  ) {
    if (html.includes('alert-info') && html.includes('Reddit is limiting')) {
      throw new Error('Reddit is currently limiting access. Please try again later.');
    }
    throw new Error('Could not extract Reddit video link.');
  }

  const videoUrl = dlMatch[1].replace(/&amp;/g, '&');

  let title = 'Reddit Video';
  const titleMatch =
    html.match(/class="text-center">([^<]+)<\/p>/i) ||
    html.match(/<h2>([\s\S]*?)<\/h2>/i) ||
    html.match(/<strong>([\s\S]*?)<\/strong>/i);

  if (titleMatch?.[1]?.trim()) {
    title = titleMatch[1].replace(/<[^>]+>/g, '').trim();
  } else {
    const slugMatch = cleanUrl.match(/comments\/[^/]+\/([^/?#]+)/);
    if (slugMatch?.[1]) {
      title = decodeURIComponent(slugMatch[1].replace(/_/g, ' '));
    }
  }

  const thumbMatch =
    html.match(/poster="([^"]+)"/i) ||
    html.match(/<img[^>]+class="[^"]*img[^"]*"[^>]+src="([^"]+)"/i);

  return {
    title,
    author: 'Reddit',
    thumbnail: thumbMatch?.[1]?.replace(/&amp;/g, '&') || '',
    videoUrl,
  };
}
