/** E16 게시하기: 바뀐 곳 요약 → 올리기. 반영 확인은 EditorApp이 이어서 한다. */
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, type ChangeFile, type Unpublished } from './api';
import { Dialog, EBtn, Field, Input, Note } from './fields';
import { store } from './store';
import { useEd } from './ectx';
import { pathLabel, summarize, type SummaryLine } from './summary';
import { guideFor } from './errors';

export function PublishDialog({ onClose, onPublished, onLatest }: { onClose: () => void; onPublished: (commit: string) => void; onLatest: () => void }) {
  const ed = useEd();
  const [files, setFiles] = useState<ChangeFile[] | null>(null);
  /** 지난번 올리기에 실패해 PC에만 남은 게시. 게시하기를 누르면 같이 올라간다 */
  const [pending, setPending] = useState<Unpublished>({ count: 0, messages: [] });
  /** 받기에서 겹쳐 다른 PC의 게시가 빠진 채 남은 파일. 그대로 게시하면 다른 PC의 게시를 되돌린다 */
  const [kept, setKept] = useState<string[]>([]);
  const [lines, setLines] = useState<SummaryLine[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<ApiError | null>(null);

  const load = async (keepMessage = false) => {
    try {
      await store.flush();
      const r = await api<{ files: ChangeFile[]; unpublished?: Unpublished; kept?: string[] }>('GET', '/api/changes');
      const s = summarize(r.files);
      setFiles(r.files);
      setPending(r.unpublished ?? { count: 0, messages: [] });
      setKept(r.kept ?? []);
      setLines(s.lines);
      if (!keepMessage) setMessage(s.message);
    } catch (e) {
      setErr(e as ApiError);
      setFiles([]);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const keptNames = [...new Set(kept.map((p) => pathLabel(p, files ?? [])))].join(', ');

  const publish = async () => {
    if (store.saveError) return ed.error(store.saveError, '저장되지 않은 수정이 있어요');
    const overwriteKept = kept.length > 0;
    if (overwriteKept) {
      const ok = await ed.confirm({
        title: '다른 PC에서 게시한 수정을 덮어쓸까요?',
        body: `${keptNames}에는 다른 PC에서 게시한 수정이 빠져 있어요. 이대로 게시하면 다른 PC에서 게시한 수정이 사이트에서 사라져요.`,
        ok: '이 PC의 내용으로 게시',
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    setErr(null);
    try {
      await store.flush();
      const r = await api<{ commit?: string; nothing?: boolean }>('POST', '/api/publish', {
        message: message.trim() || '사이트 내용 수정',
        ...(overwriteKept ? { overwriteKept: true } : {}),
      });
      if (r.nothing || !r.commit) {
        ed.toast('게시할 수정이 없어요');
        onClose();
        return;
      }
      onPublished(r.commit);
      onClose();
      void store.refreshChanges();
    } catch (e) {
      // 창을 연 뒤에 겹친 곳이 생겼다 → 아래 경고로 알린다
      if (!(e instanceof ApiError && e.code === 'E_KEPT')) setErr(e as ApiError);
      // 올리기에서 실패했으면 수정은 '아직 안 올라간 게시'로 PC에 남는다. 그 상태를 다시 읽는다
      void load(true);
      void store.refreshChanges();
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    const ok = await ed.confirm({
      title: '게시 안 한 수정을 모두 버릴까요?',
      body: '마지막으로 게시한 상태로 돌아가요. 올린 이미지 파일은 남지만, 이번에 고친 글·배치·항목은 되돌릴 수 없어요.',
      ok: '모두 버리기',
      danger: true,
    });
    if (!ok) return;
    try {
      await store.flush();
      await api('POST', '/api/discard');
      await store.load();
      ed.toast('마지막 게시 상태로 돌아갔어요');
      onClose();
    } catch (e) {
      ed.error(e, '버리지 못했어요');
    }
  };

  const grouped = new Map<string, string[]>();
  for (const l of lines) grouped.set(l.group, [...(grouped.get(l.group) ?? []), l.text]);
  const g = err ? guideFor(err.code, err.message) : null;
  const canPublish = !!files?.length || pending.count > 0;

  return (
    <Dialog
      title="게시하기"
      sub="게시하면 1~2분 뒤 사이트에 반영돼요"
      onClose={onClose}
      size="md"
      footLeft={
        files && files.length > 0 ? (
          <EBtn kind="ghost" icon="undo" onClick={discard} disabled={busy}>
            수정 모두 버리기
          </EBtn>
        ) : null
      }
      foot={
        <>
          <EBtn kind="secondary" onClick={onClose}>
            닫기
          </EBtn>
          {kept.length > 0 ? (
            <>
              <EBtn kind="danger" icon="send" onClick={publish} disabled={busy}>
                {busy ? '올리는 중…' : '그래도 게시하기'}
              </EBtn>
              <EBtn icon="refresh" onClick={onLatest} disabled={busy}>
                최신 게시 받기
              </EBtn>
            </>
          ) : (
            <EBtn icon="send" onClick={publish} disabled={busy || !canPublish}>
              {busy ? '올리는 중…' : '게시하기'}
            </EBtn>
          )}
        </>
      }
    >
      {!files && <p class="emuted">바뀐 곳을 모으는 중…</p>}
      {files && !files.length && !pending.count && !err && <Note>게시할 수정이 없어요. 사이트가 지금 화면과 같아요.</Note>}
      {kept.length > 0 && (
        <Note kind="err">
          <strong>다른 PC의 게시와 겹친 곳이 있어요.</strong> {keptNames}에는 다른 PC에서 게시한 수정이 빠진 채로 이 PC의 수정만 남아 있어요.
          그대로 게시하면 다른 PC에서 게시한 수정이 사이트에서 사라져요. '최신 게시 받기'로 다른 PC의 내용을 받은 뒤 다시 고쳐 주세요.
        </Note>
      )}
      {pending.count > 0 && (
        <Note kind="warn">
          지난번에 게시한 수정{pending.messages[0] ? ` ('${pending.messages[0]}'${pending.count > 1 ? ` 외 ${pending.count - 1}건` : ''})` : ''}이 아직 사이트에
          올라가지 않았어요. 수정은 이 PC에 그대로 있어요. 게시하기를 누르면 같이 올라가요.
        </Note>
      )}
      {files && files.length > 0 && (
        <>
          <div class="esum">
            <p class="esum__h">바뀐 곳 {files.length}군데</p>
            <ul>
              {[...grouped].map(([group, texts]) => (
                <li>
                  <strong>{group}</strong>
                  <span>{[...new Set(texts)].join(' · ')}</span>
                </li>
              ))}
            </ul>
          </div>
          <Field label="게시 메모" hint="'게시 기록'에 이 글로 남아요. 그대로 둬도 돼요.">
            <Input value={message} onChange={setMessage} maxLength={200} />
          </Field>
        </>
      )}
      {err && g && (
        <Note kind="err">
          <strong>{g.title}</strong> {g.body}
          {err.code === 'E_MERGE' && Array.isArray(err.extra.conflicts) && (err.extra.conflicts as string[]).length > 0 && (
            <>
              {' '}
              겹친 곳: {(err.extra.conflicts as string[]).join(', ')}
            </>
          )}
        </Note>
      )}
      {err && g?.actions.includes('login') && (
        <EBtn kind="secondary" icon="external" onClick={() => api('POST', '/api/login').catch((e) => ed.error(e))}>
          {g.loginLabel ?? 'GitHub 로그인 열기'}
        </EBtn>
      )}
    </Dialog>
  );
}
