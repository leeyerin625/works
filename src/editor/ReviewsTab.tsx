/** 받은 편지함 · 후기 탭: 받은 후기를 읽고 공개하거나 지운다 */
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError } from './api';
import { Check, EBtn, Note, Seg, Select } from './fields';
import { useEd } from './ectx';
import { guideFor } from './errors';
import { store } from './store';
import { ItemForm } from './ItemForm';
import { findReviewItem, publishReview, reviewImageUrl, type InboxReview } from './reviews';

type Filter = 'pending' | 'published' | 'all';

/** 신청서 문구 대신 후기에 맞춘 안내 (연결 실패 · 열쇠) */
const REVIEW_GUIDE: Record<string, { title: string; body: string }> = {
  E_APPLY_UNREACHABLE: { title: '후기 목록에 연결하지 못했어요', body: '인터넷 연결을 확인한 뒤 다시 시도해 주세요. 편집은 그대로 할 수 있어요.' },
  E_APPLY_AUTH: { title: '후기 목록 열쇠가 맞지 않아요', body: '개발자에게 관리 열쇠를 확인해 달라고 부탁해 주세요. 편집은 그대로 할 수 있어요.' },
  E_APPLY_NOT_SET: { title: '후기 목록이 아직 연결되지 않았어요', body: '사이트 서버 설정이 아직 없어요. 편집은 그대로 할 수 있어요.' },
};

function when(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
const range = (n: number) => Array.from({ length: Math.max(0, Math.min(5, n)) }, (_, i) => i + 1);

export function ReviewsTab({ onPending }: { onPending: (n: number) => void }) {
  const ed = useEd();
  const [items, setItems] = useState<InboxReview[] | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [filter, setFilter] = useState<Filter>('pending');
  /** 후기마다 뺀 사진 번호 */
  const [skipped, setSkipped] = useState<Record<string, number[]>>({});
  /** 항목은 넣었지만 공개 표시를 못 한 후기 */
  const [unmarked, setUnmarked] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const reviewLists = store.listsOfKind(['review']);
  const [listId, setListId] = useState(reviewLists[0]?.list.id ?? '');

  const update = (next: InboxReview[]) => {
    setItems(next);
    onPending(next.filter((x) => x.status === 'pending').length);
  };
  const load = async () => {
    setErr(null);
    try {
      const r = await api<{ items: InboxReview[]; pending: number }>('GET', '/api/reviews/list');
      setItems(r.items);
      onPending(r.pending);
    } catch (e) {
      setErr(e as ApiError);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const publish = async (r: InboxReview) => {
    if (busy) return;
    setBusy(r.id);
    try {
      const images = range(r.imageCount).filter((n) => !(skipped[r.id] ?? []).includes(n));
      const out = await publishReview(r, images, listId || undefined);
      if (out.patched) {
        setUnmarked((u) => u.filter((x) => x !== r.id));
        update((items ?? []).map((x) => (x.id === r.id ? { ...x, status: 'published', itemId: out.itemId, read: true } : x)));
        if (out.existed && !unmarked.includes(r.id)) {
          ed.toast('이미 목록에 있는 후기예요');
          openItem(out.listId, out.itemId);
        } else ed.toast("후기를 목록에 넣었어요. '게시하기'를 누르면 사이트에 보여요.", 'ok');
      } else {
        setUnmarked((u) => (u.includes(r.id) ? u : [...u, r.id]));
        ed.toast('공개 표시를 못 했어요. 다시 시도해 주세요', 'warn');
      }
    } catch (e) {
      ed.error(e, '후기를 공개하지 못했어요');
    } finally {
      setBusy(null);
    }
  };
  const publishAgain = async (r: InboxReview) => {
    const ok = await ed.confirm({
      title: '그래도 다시 공개할까요?',
      body: '두 번 올라갈 수 있어요. 다른 PC에서 이미 공개했다면 게시한 뒤 같은 후기가 두 개가 돼요.',
      ok: '다시 공개',
    });
    if (ok) await publish({ ...r, status: 'pending', itemId: null });
  };
  const remove = async (r: InboxReview) => {
    const ok = await ed.confirm({
      title: `${r.name} 님의 후기를 지울까요?`,
      body: '받은 후기와 사진을 지워요. 되살릴 수 없어요. 이미 목록에 넣은 후기는 그대로 남아요.',
      ok: '지우기',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('DELETE', `/api/reviews/${encodeURIComponent(r.id)}`);
      update((items ?? []).filter((x) => x.id !== r.id));
    } catch (e) {
      ed.error(e, '지우지 못했어요');
    }
  };
  const openItem = (lid: string, itemId: string) => {
    const item = store.lists[lid]?.items.find((i) => i.id === itemId);
    if (item) ed.open((close) => <ItemForm listId={lid} item={item} onClose={close} />);
  };
  const toggleImage = (id: string, n: number, on: boolean) =>
    setSkipped((s) => ({ ...s, [id]: on ? (s[id] ?? []).filter((x) => x !== n) : [...(s[id] ?? []), n] }));

  if (err) {
    const g = REVIEW_GUIDE[err.code] ?? guideFor(err.code, err.message);
    return (
      <div class="erv-tab">
        <Note kind={err.code === 'E_APPLY_NOT_SET' || err.code === 'E_REVIEWS_NOT_DEPLOYED' ? 'warn' : 'err'}>
          <strong>{g.title}</strong> {g.body}
        </Note>
        {err.code !== 'E_APPLY_NOT_SET' && (
          <EBtn kind="secondary" icon="refresh" onClick={load}>
            다시 시도
          </EBtn>
        )}
      </div>
    );
  }
  if (!items) return <p class="emuted">불러오는 중…</p>;

  const pending = items.filter((x) => x.status === 'pending');
  const published = items.filter((x) => x.status === 'published');
  const shown = filter === 'pending' ? pending : filter === 'published' ? published : items;

  return (
    <div class="erv-tab">
      <div class="erv-tab__bar">
        <Seg
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'pending', label: `공개 대기 ${pending.length}` },
            { value: 'published', label: `공개함 ${published.length}` },
            { value: 'all', label: `전체 ${items.length}` },
          ]}
        />
        {reviewLists.length > 1 && (
          <label class="erv-tab__to">
            <span>넣을 목록</span>
            <Select value={listId} onChange={setListId} options={reviewLists.map((l) => ({ value: l.list.id, label: l.list.name }))} />
          </label>
        )}
        <EBtn kind="ghost" size="sm" icon="refresh" onClick={load}>
          새로 고침
        </EBtn>
      </div>
      <Note>공개하면 후기 목록에 들어가요. '게시하기'를 눌러야 사이트에 보여요. 사진은 '포함'을 끄면 빼고 넣어요.</Note>
      {!shown.length && <p class="emuted">{filter === 'pending' ? '공개를 기다리는 후기가 없어요.' : filter === 'published' ? '아직 공개한 후기가 없어요.' : '아직 받은 후기가 없어요.'}</p>}
      <div class="erv-list">
        {shown.map((r) => {
          const local = r.status === 'published' ? findReviewItem(r.id) : null;
          const failed = unmarked.includes(r.id);
          const skip = skipped[r.id] ?? [];
          return (
            <article class={`erv${r.status === 'pending' ? ' erv--wait' : ''}`} key={r.id}>
              <header class="erv__h">
                <strong>{r.name}</strong>
                <small>
                  {r.menuName ? `${r.menuName} · ` : ''}
                  {when(r.createdAt)}
                </small>
                {r.status === 'published' && local && <span class="erv__st">공개함 · {store.lists[local.listId]?.list.name ?? '후기'}</span>}
              </header>
              <p class="erv__t">{r.body}</p>
              {r.imageCount > 0 && (
                <div class="erv__phs">
                  {range(r.imageCount).map((n) => (
                    <figure class={`erv__ph${r.status === 'pending' && skip.includes(n) ? ' erv__ph--off' : ''}`} key={n}>
                      <img src={reviewImageUrl(r.id, n)} alt={`사진 ${n}`} loading="lazy" />
                      {r.status === 'pending' && (
                        <Check on={!skip.includes(n)} onChange={(on) => toggleImage(r.id, n, on)}>
                          포함
                        </Check>
                      )}
                    </figure>
                  ))}
                </div>
              )}
              {failed && (
                <Note kind="warn">
                  공개 표시를 못 했어요. 다시 시도해 주세요. 후기는 이미 목록에 들어가 있어요.{' '}
                  <button type="button" class="elink" onClick={() => publish(r)}>
                    다시 시도
                  </button>
                </Note>
              )}
              {r.status === 'published' && !local && (
                <Note kind="warn">
                  다른 PC에서 공개한 후기일 수 있어요. '최신 게시 받기' 뒤에 확인해 주세요.{' '}
                  <button type="button" class="elink erv__again" onClick={() => publishAgain(r)}>
                    그래도 다시 공개
                  </button>
                </Note>
              )}
              <footer class="erv__f">
                {r.status === 'published' && local && (
                  <EBtn kind="secondary" size="sm" icon="edit" onClick={() => openItem(local.listId, local.item.id)}>
                    목록에서 보기
                  </EBtn>
                )}
                {r.status === 'pending' && !failed && (
                  <EBtn size="sm" icon="check" disabled={busy === r.id} onClick={() => publish(r)}>
                    공개
                  </EBtn>
                )}
                <EBtn kind="ghost" size="sm" icon="trash" onClick={() => remove(r)}>
                  지우기
                </EBtn>
              </footer>
            </article>
          );
        })}
      </div>
    </div>
  );
}
