/** E18 받은 편지함: 신청서(목록 · 읽음 · 답장 · 지우기 · 알림 다시 보내기) | 후기(ReviewsTab) */
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, openExternal, type Application } from './api';
import { Dialog, EBtn, EIcon, Note, Seg } from './fields';
import { Icon } from '../components/Icon';
import { useEd } from './ectx';
import { guideFor } from './errors';
import { ReviewsTab } from './ReviewsTab';

function when(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function ApplyDialog({
  onClose,
  onUnread,
  onPending,
  pending,
  initialBox = 'apply',
}: {
  onClose: () => void;
  onUnread: (n: number) => void;
  onPending: (n: number) => void;
  /** 공개 대기 후기 수 (탭 이름에 보인다) */
  pending: number | null;
  initialBox?: 'apply' | 'reviews';
}) {
  const ed = useEd();
  const [box, setBox] = useState<'apply' | 'reviews'>(initialBox);
  const [pend, setPend] = useState(pending);
  const pendingChanged = (n: number) => {
    setPend(n);
    onPending(n);
  };
  const [items, setItems] = useState<Application[] | null>(null);
  const [err, setErr] = useState<ApiError | null>(null);
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const [openId, setOpenId] = useState<string | null>(null);

  const load = async () => {
    setErr(null);
    try {
      const r = await api<{ items: Application[]; unread: number }>('GET', '/api/apply/list');
      setItems(r.items);
      onUnread(r.unread);
    } catch (e) {
      setErr(e as ApiError);
    }
  };
  useEffect(() => {
    void load();
  }, []);

  const patch = (id: string, p: Partial<Application>) =>
    setItems((o) => {
      const next = o?.map((x) => (x.id === id ? { ...x, ...p } : x)) ?? null;
      if (next) onUnread(next.filter((x) => !x.read).length);
      return next;
    });

  const setRead = async (a: Application, read: boolean) => {
    patch(a.id, { read });
    try {
      await api('PATCH', `/api/apply/${encodeURIComponent(a.id)}`, { read });
    } catch (e) {
      patch(a.id, { read: !read });
      ed.error(e);
    }
  };
  const open = (a: Application) => {
    setOpenId(a.id);
    if (!a.read) void setRead(a, true);
  };
  const remove = async (a: Application) => {
    const ok = await ed.confirm({
      title: `${a.name} 님의 신청을 지울까요?`,
      body: '지우면 되살릴 수 없어요. 신청 내용은 개인정보라 끝난 신청은 지워 두는 게 좋아요.',
      ok: '지우기',
      danger: true,
    });
    if (!ok) return;
    try {
      await api('DELETE', `/api/apply/${encodeURIComponent(a.id)}`);
      setItems((o) => {
        const next = o?.filter((x) => x.id !== a.id) ?? null;
        if (next) onUnread(next.filter((x) => !x.read).length);
        return next;
      });
      setOpenId(null);
    } catch (e) {
      ed.error(e, '지우지 못했어요');
    }
  };
  const resend = async (a: Application) => {
    try {
      const r = await api<{ mailStatus: Application['mailStatus']; mailError: string | null }>('POST', `/api/apply/${encodeURIComponent(a.id)}/resend`);
      patch(a.id, { mailStatus: r.mailStatus, mailError: r.mailError });
      ed.toast(r.mailStatus === 'sent' ? '알림 메일을 보냈어요' : '이번에도 보내지 못했어요', r.mailStatus === 'sent' ? 'ok' : 'warn');
    } catch (e) {
      ed.error(e, '다시 보내지 못했어요');
    }
  };
  const reply = (a: Application) => {
    const subject = `[${a.packageName}] 신청 답장`;
    const body = `${a.name} 님, 안녕하세요.\n\n'${a.packageName}${a.tier ? ` · ${a.tier}` : ''}' 신청 감사합니다.\n\n`;
    void openExternal(`mailto:${a.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
  };

  const shown = (items ?? []).filter((a) => tab === 'all' || !a.read);
  const cur = items?.find((a) => a.id === openId) ?? null;
  const unread = items?.filter((a) => !a.read).length ?? 0;
  const g = err ? guideFor(err.code, err.message) : null;

  const boxSeg = (
    <div class="ebox-tabs">
      <Seg
        value={box}
        onChange={setBox}
        options={[
          { value: 'apply', label: items ? `신청서${unread ? ` ${unread}` : ''}` : '신청서' },
          { value: 'reviews', label: pend ? `후기 ${pend}` : '후기' },
        ]}
      />
    </div>
  );

  if (box === 'reviews') {
    return (
      <Dialog title="받은 편지함" sub="사이트에서 보낸 후기가 여기 모여요 · 공개해야 사이트에 올라가요" onClose={onClose} size="xl" foot={<EBtn onClick={onClose}>닫기</EBtn>}>
        {boxSeg}
        <ReviewsTab onPending={pendingChanged} />
      </Dialog>
    );
  }

  return (
    <Dialog title="받은 편지함" sub="패키지 신청서가 여기 모여요" onClose={onClose} size="xl" foot={<EBtn onClick={onClose}>닫기</EBtn>} footLeft={items ? <EBtn kind="ghost" icon="refresh" onClick={load}>새로 고침</EBtn> : null}>
      {boxSeg}
      {err && g && (
        <>
          <Note kind={err.code === 'E_APPLY_NOT_SET' ? 'warn' : 'err'}>
            <strong>{g.title}</strong> {g.body}
          </Note>
          {err.code !== 'E_APPLY_NOT_SET' && (
            <EBtn kind="secondary" icon="refresh" onClick={load}>
              다시 시도
            </EBtn>
          )}
        </>
      )}
      {!items && !err && <p class="emuted">불러오는 중…</p>}
      {items && (
        <div class="eapply">
          <div class="eapply__list">
            <Seg
              value={tab}
              onChange={setTab}
              options={[
                { value: 'all', label: `전체 ${items.length}` },
                { value: 'unread', label: `안 읽음 ${unread}` },
              ]}
            />
            {!shown.length && <p class="emuted">{tab === 'unread' ? '모두 읽었어요.' : '아직 신청이 없어요.'}</p>}
            {shown.map((a) => (
              <button type="button" class={`eapply__it${a.read ? '' : ' eapply__it--new'}${openId === a.id ? ' eapply__it--on' : ''}`} onClick={() => open(a)}>
                <div class="eapply__top">
                  <strong>{a.name}</strong>
                  <small>{when(a.createdAt)}</small>
                </div>
                <span class="eapply__pkg">
                  {a.packageName}
                  {a.tier && ` · ${a.tier}`}
                </span>
                {a.mailStatus === 'failed' && (
                  <span class="eapply__warn">
                    <Icon name="alert" size={13} /> 알림 메일 실패
                  </span>
                )}
              </button>
            ))}
          </div>
          <div class="eapply__detail">
            {!cur ? (
              <p class="emuted eapply__empty">왼쪽에서 신청을 골라 주세요.</p>
            ) : (
              <>
                <div class="eapply__dh">
                  <div>
                    <h3>{cur.name}</h3>
                    <p>
                      {cur.packageName}
                      {cur.tier && ` · ${cur.tier}`} · {when(cur.createdAt)}
                    </p>
                  </div>
                  <div class="eapply__tools">
                    <EIcon name={cur.read ? 'eyeOff' : 'eye'} label={cur.read ? '안 읽음으로' : '읽음으로'} onClick={() => setRead(cur, !cur.read)} />
                    <EIcon name="trash" label="지우기" danger onClick={() => remove(cur)} />
                  </div>
                </div>
                <dl class="eapply__dl">
                  <dt>메일</dt>
                  <dd>
                    {cur.email}
                    <EIcon
                      name="copy"
                      label="복사"
                      onClick={() => {
                        void navigator.clipboard?.writeText(cur.email);
                        ed.toast('메일 주소를 복사했어요');
                      }}
                    />
                  </dd>
                  {cur.discord && (
                    <>
                      <dt>디스코드</dt>
                      <dd>{cur.discord}</dd>
                    </>
                  )}
                  {cur.page && (
                    <>
                      <dt>신청한 곳</dt>
                      <dd>{cur.page}</dd>
                    </>
                  )}
                </dl>
                <div class="eapply__msg">{cur.message || '(남긴 말 없음)'}</div>
                {cur.mailStatus === 'failed' && (
                  <Note kind="warn">
                    알림 메일을 보내지 못했어요{cur.mailError ? ` (${cur.mailError})` : ''}. 신청 내용은 여기 그대로 있어요.{' '}
                    <button type="button" class="elink" onClick={() => resend(cur)}>
                      다시 보내기
                    </button>
                  </Note>
                )}
                <div class="eapply__foot">
                  <EBtn icon="mail" onClick={() => reply(cur)}>
                    메일로 답장
                  </EBtn>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
