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

/**
 * 영상 썸네일 주소. YouTube 자동 썸네일은 목록용 hqdefault(480×360, 위아래 검은 띠),
 * 크게 보일 곳(full)은 maxresdefault(1280×720). maxresdefault가 없는 영상도 있어 화면에서 hqdefault로 바꾼다(ytThumbFallback).
 */
export function videoThumbUrl(base: string, v: VideoLink, size: MediaSize = 'thumb'): string {
  if (v.thumb) return mediaUrl(base, v.thumb, size);
  if (v.type === 'youtube') return `https://i.ytimg.com/vi/${v.id}/${size === 'full' ? 'maxresdefault' : 'hqdefault'}.jpg`;
  return '';
}

/** YouTube 큰 썸네일(maxresdefault)인지 */
export function isYtHiRes(url: string): boolean {
  return /\/\/i\.ytimg\.com\/vi\/[^/]+\/maxresdefault\.jpg$/.test(url);
}

/**
 * YouTube 큰 썸네일이 없으면(404 또는 120×90 회색 그림) 목록용 썸네일로 바꾼다.
 * <img>의 onLoad·onError와, 미리 만든 HTML에서 붙기 전에 이미 읽힌 그림을 확인할 때 부른다.
 */
export function ytThumbFallback(img: HTMLImageElement, failed = false): void {
  if (!isYtHiRes(img.src)) return;
  if (failed || (img.complete && img.naturalWidth > 0 && img.naturalWidth <= 120)) {
    img.src = img.src.replace(/maxresdefault\.jpg$/, 'hqdefault.jpg');
  }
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

/** 썸네일로 쓸 것: 따로 올린 썸네일 → 갤러리 첫 이미지 → 갤러리 첫 영상 */
export function coverMedia(thumb: StillMedia | null | undefined, gallery: GalleryEntry[] = []): StillMedia | VideoLink | null {
  if (thumb) return thumb;
  const still = gallery.find((g): g is StillMedia => g.type === 'image' || g.type === 'gif');
  if (still) return still;
  return gallery.find(isVideoLink) ?? null;
}

/** 썸네일 주소 (coverMedia의 순서) */
export function coverOf(
  base: string,
  thumb: StillMedia | null | undefined,
  gallery: GalleryEntry[] = [],
  size: MediaSize = 'thumb',
): string {
  const m = coverMedia(thumb, gallery);
  if (!m) return '';
  if (isVideoLink(m)) return videoThumbUrl(base, m, size);
  return mediaUrl(base, m, size);
}

export function aspect(m: { w: number; h: number } | null | undefined, fallback = 4 / 3): number {
  return m && m.w > 0 && m.h > 0 ? m.w / m.h : fallback;
}

export type { ImageMedia };
