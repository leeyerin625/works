/** E17 게시 기록: 예전 게시 상태로 되돌리기 (전체 또는 이 페이지만) */
import { useEffect, useState } from 'preact/hooks';
import { api, type HistoryItem } from './api';
import { Dialog, EBtn, Note } from './fields';
import { store } from './store';
import { useEd } from './ectx';
import { pagePath } from '../shared/content';

function when(iso: string): string {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return '방금';
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function HistoryDialog({ onClose }: { onClose: () => void }) {
  const ed = useEd();
  const [items, setItems] = useState<HistoryItem[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const page = store.page(ed.pageId);

  useEffect(() => {
    api<{ items: HistoryItem[] }>('GET', '/api/history')
      .then((r) => setItems(r.items))
      .catch((e) => setErr(e.message));
  }, []);

  const restore = async (h: HistoryItem, onlyPage: boolean) => {
    const ok = await ed.confirm({
      title: onlyPage ? `'${page?.title}' 페이지를 이때로 되돌릴까요?` : '사이트 전체를 이때로 되돌릴까요?',
      body: `${when(h.date)} 게시한 상태로 바뀌어요. 바로 사이트에 나가지는 않고 '게시 안 한 수정'이 돼요. 마음에 들면 게시하고, 아니면 '수정 모두 버리기'로 돌아올 수 있어요.${store.dirty ? ' 지금 게시 안 한 수정이 있다면 그 위에 덮어써요.' : ''}`,
      ok: '되돌리기',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await store.flush();
      await api('POST', '/api/history/restore', onlyPage && page ? { commit: h.commit, path: pagePath(page.id) } : { commit: h.commit });
      await store.load();
      ed.toast('되돌렸어요. 확인한 뒤 게시해 주세요.');
      onClose();
    } catch (e) {
      ed.error(e, '되돌리지 못했어요');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title="게시 기록" sub="최근 20번의 게시예요. 되돌려도 바로 사이트에 나가지 않아요." onClose={onClose} size="lg" foot={<EBtn onClick={onClose}>닫기</EBtn>}>
      {err && <Note kind="err">{err}</Note>}
      {!items && !err && <p class="emuted">불러오는 중…</p>}
      {items && !items.length && <Note>아직 게시 기록이 없어요.</Note>}
      {items && items.length > 0 && (
        <ol class="ehist">
          {items.map((h, i) => (
            <li class="ehist__row">
              <span class={`ehist__dot${i === 0 ? ' ehist__dot--now' : ''}`} />
              <div class="ehist__t">
                <strong>{h.message}</strong>
                <small>
                  {when(h.date)} · {h.author}
                  {i === 0 && ' · 지금 사이트'}
                </small>
              </div>
              {i > 0 && (
                <div class="ehist__act">
                  {page && (
                    <EBtn kind="ghost" size="sm" onClick={() => restore(h, true)} disabled={busy}>
                      {page.title} 페이지만
                    </EBtn>
                  )}
                  <EBtn kind="secondary" size="sm" icon="undo" onClick={() => restore(h, false)} disabled={busy}>
                    전체 되돌리기
                  </EBtn>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </Dialog>
  );
}
