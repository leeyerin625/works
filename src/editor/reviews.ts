/**
 * 받은 후기 공개하기: Worker에 있는 후기를 사이트 콘텐츠의 후기 항목으로 옮긴다.
 *
 * 순서 (설계 '공개 순서')
 * 1. 넣을 후기 목록: 고른 것 → 하나뿐인 것 → 없으면 '후기' 목록을 새로 만든다
 * 2. 같은 sourceId 항목이 이미 있으면 새로 만들지 않는다 (두 번 누르기 · 공개 표시 다시 시도)
 * 3. 고른 사진을 편집기 서버가 받아 사이트 이미지로 만든다. 실패하면 여기서 멈추고 아무것도 쓰지 않는다
 * 4. 항목 파일과 list.json(order 맨 앞)을 한 번에 쓴다
 * 5. Worker에 공개 표시. 실패해도 4는 되돌리지 않는다 (patched: false)
 */
import type { ImageMedia, List, ReviewItem } from '../shared/types';
import { itemPath, listPath } from '../shared/content';
import { newItem, newList } from '../shared/defaults';
import { ID_PREFIX, newId } from '../shared/ids';
import { api } from './api';
import { store } from './store';

/** Worker `GET /admin/reviews`의 항목 */
export interface InboxReview {
  id: string;
  createdAt: string;
  name: string;
  menuId: string | null;
  menuName: string | null;
  body: string;
  imageCount: number;
  page: string | null;
  read: boolean;
  status: 'pending' | 'published';
  itemId: string | null;
  publishedAt: string | null;
}

export const REVIEW_LIST_NAME = '후기';

/** 받은 편지함 아이콘 숫자: 안 읽은 신청 + 공개 대기 후기 (둘 다 모르면 null) */
export function inboxCount(unread: number | null, pending: number | null): number | null {
  if (unread === null && pending === null) return null;
  return (unread ?? 0) + (pending ?? 0);
}

/** 이 PC의 콘텐츠에서 같은 받은 후기(sourceId)로 만든 항목. 휴지통에 없는 것을 먼저 */
export function findReviewItem(sourceId: string): { listId: string; item: ReviewItem } | null {
  if (!sourceId) return null;
  let trashed: { listId: string; item: ReviewItem } | null = null;
  for (const lw of store.listsOfKind(['review'])) {
    for (const it of lw.items) {
      if (it.kind !== 'review' || it.sourceId !== sourceId) continue;
      if (!it.deletedAt) return { listId: lw.list.id, item: it };
      trashed ??= { listId: lw.list.id, item: it };
    }
  }
  return trashed;
}

/** 사진을 보여 줄 주소 (편집기 서버가 Worker에서 받아 그대로 넘긴다). n은 1부터 */
export const reviewImageUrl = (id: string, n: number) => `/api/reviews/${encodeURIComponent(id)}/images/${n}`;

async function markPublished(reviewId: string, itemId: string): Promise<boolean> {
  try {
    await api('PATCH', `/api/reviews/${encodeURIComponent(reviewId)}`, { status: 'published', itemId });
    return true;
  } catch {
    return false;
  }
}

/**
 * 받은 후기를 후기 목록에 넣고 Worker에 공개 표시를 한다.
 * images: 넣을 사진 번호(1부터). listId: 후기 목록이 여러 개일 때 고른 목록.
 * 사진 처리에 실패하면 throw하고 아무것도 쓰지 않는다.
 */
export async function publishReview(
  r: InboxReview,
  images: number[],
  listId?: string,
): Promise<{ listId: string; itemId: string; patched: boolean; existed: boolean }> {
  const found = findReviewItem(r.id);
  if (found) {
    const patched = r.status === 'published' && r.itemId === found.item.id ? true : await markPublished(r.id, found.item.id);
    return { listId: found.listId, itemId: found.item.id, patched, existed: true };
  }

  // 사진 처리 (먼저 한다: 실패하면 아무것도 쓰지 않는다)
  let media: ImageMedia[] = [];
  if (images.length) {
    const res = await api<{ ok: true; media: ImageMedia[] }>('POST', `/api/reviews/${encodeURIComponent(r.id)}/media`, { images });
    media = res.media;
  }

  // 넣을 목록
  const lists = store.listsOfKind(['review']);
  let list: List | undefined = (listId && lists.find((l) => l.list.id === listId)?.list) || lists[0]?.list;
  const entries: [string, unknown][] = [];
  if (!list) list = newList(newId(ID_PREFIX.list), 'review', REVIEW_LIST_NAME);

  const now = new Date().toISOString();
  const item: ReviewItem = {
    ...(newItem('review') as ReviewItem),
    createdAt: r.createdAt || now,
    updatedAt: now,
    name: r.name,
    menu: r.menuId ? { itemId: r.menuId, name: r.menuName ?? '' } : null,
    text: r.body,
    images: media,
    sourceId: r.id,
  };
  entries.push([itemPath(list.id, item.id), item], [listPath(list.id), { ...list, order: [item.id, ...list.order.filter((x) => x !== item.id)] }]);
  store.writeMany(entries);

  const patched = await markPublished(r.id, item.id);
  return { listId: list.id, itemId: item.id, patched, existed: false };
}
