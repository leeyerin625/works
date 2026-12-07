import type { GalleryEntry, ImageMedia, Media, StillMedia, VideoLink } from './types';

export type MediaSize = 'thumb' | 'full';

function join(base: string, key: string): string {
  if (/^(https?:)?\/\//.test(key) || key.startsWith('/') || key.startsWith('data:')) return key;
  return `${base.replace(/\/$/, '')}/${key}`;
}

/** 파일 주소. 이미지는 목록용(800)·상세용(2400) 두 벌이 있다. */
export function mediaUrl(base: string, m: Media | null | undefined, size: MediaSize = 'thumb'): string {
  if (!m) return '';
  if (/^(https?:)?\/\//.test(m.key) || m.key.startsWith('data:')) return m.key;
  switch (m.type) {
    case 'image':
      return join(base, `${m.key}-${size === 'thumb' ? 800 : 2400}.webp`);
    case 'gif':
      return join(base, `${m.key}.gif`);
    case 'video':
      return join(base, `${m.key}.mp4`);
  }
}

export function isVideoLink(e: GalleryEntry | null | undefined): e is VideoLink {
  return !!e && (e.type === 'youtube' || e.type === 'vimeo');
}

export function videoThumbUrl(base: string, v: VideoLink): string {
  if (v.thumb) return mediaUrl(base, v.thumb, 'thumb');
  if (v.type === 'youtube') return `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`;
  return '';
}

export function videoEmbedUrl(v: VideoLink, autoplay = true): string {
  if (v.type === 'youtube') {
    return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(v.id)}?rel=0&playsinline=1${autoplay ? '&autoplay=1' : ''}`;
  }
  return `https://player.vimeo.com/video/${encodeURIComponent(v.id)}?dnt=1${autoplay ? '&autoplay=1' : ''}`;
}

/** YouTube·Vimeo 주소를 읽는다. 아니면 null */
export function parseVideoUrl(raw: string): VideoLink | null {
  const url = raw.trim();
  let m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,20})/.exec(url);
  if (m) return { type: 'youtube', id: m[1], url };
  m = /vimeo\.com\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{5,12})/.exec(url);
  if (m) return { type: 'vimeo', id: m[1], url };
  return null;
}

/** 썸네일로 쓸 이미지: 지정한 썸네일 → 갤러리 첫 이미지 → 영상 썸네일 */
export function coverOf(
  base: string,
  thumb: StillMedia | null | undefined,
  gallery: GalleryEntry[] = [],
  size: MediaSize = 'thumb',
): string {
  if (thumb) return mediaUrl(base, thumb, size);
  for (const g of gallery) {
    if (g.type === 'image' || g.type === 'gif') return mediaUrl(base, g, size);
    if (isVideoLink(g)) {
      const u = videoThumbUrl(base, g);
      if (u) return u;
    }
  }
  return '';
}

export function aspect(m: { w: number; h: number } | null | undefined, fallback = 4 / 3): number {
  return m && m.w > 0 && m.h > 0 ? m.w / m.h : fallback;
}

export type { ImageMedia };
