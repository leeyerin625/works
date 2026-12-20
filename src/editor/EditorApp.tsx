/** 편집기 전체: 시작 화면 → 편집 막대 + 사이트(편집 도구 얹음) + 설정 칸 + 대화 창들 */
import { Fragment, type VNode } from 'preact';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { App } from '../app/App';
import type { ViewData } from '../app/ctx';
import type { Item, List } from '../shared/types';
import { toPublicData } from '../shared/content';
import { Icon } from '../components/Icon';
import { api, ApiError, openExternal, type EditorState } from './api';
import { store } from './store';
import { EdCtx, type ConfirmOpts, type EdUi } from './ectx';
import { EditBar, type BarAction, type PubState } from './EditBar';
import { Startup, type StartupResult } from './Startup';
import { makeEditApi, PageBottom } from './frames';
import { ItemForm } from './ItemForm';
import { BlockPanel } from './BlockPanel';
import { NewPageDialog, PagesDialog } from './PagesDialog';
import { SettingsDialog } from './SettingsDialog';
import { PublishDialog } from './PublishDialog';
import { HistoryDialog } from './HistoryDialog';
import { ApplyDialog } from './ApplyDialog';
import { inboxCount } from './reviews';
import { PhoneFrame } from './PhoneView';
import { guideFor } from './errors';
import { Dialog, EBtn } from './fields';
import { noteUpdateReady, UpdateWatcher } from './Update';

interface Toast {
  id: number;
  msg: string;
  kind: 'ok' | 'warn' | 'err';
}

let seq = 0;

function slugFromPath(): string {
  return decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, ''));
}

/** 새 버전으로 바꾸며 화면을 새로 고쳐도 "사이트에 반영됐는지" 확인을 이어 간다 */
const PUB_KEY = 'yerin-editor-pub';
function readPub(): PubState {
  try {
    const p = JSON.parse(sessionStorage.getItem(PUB_KEY) ?? 'null') as PubState | null;
    if (p && p.phase === 'publishing' && typeof p.commit === 'string' && Date.now() - p.since < 30 * 60000) return p;
  } catch {
    /* 없음 */
  }
  return { phase: 'idle' };
}

function pageIdForSlug(slug: string): string {
  const p = store.pages.find((x) => x.slug === slug) ?? store.pages.find((x) => x.slug === '') ?? store.pages[0];
  return p?.id ?? '';
}

export function EditorApp() {
  const [state, setState] = useState<EditorState | null>(null);
  const [bootErr, setBootErr] = useState<ApiError | null>(null);
  const [started, setStarted] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [, force] = useReducer((n: number, _: number) => n + 1, 0);
  const [pageId, setPageId] = useState('');
  const [edit, setEdit] = useState(true);
  const [view, setView] = useState<'pc' | 'phone'>('pc');
  const [dialogs, setDialogs] = useState<{ id: number; render: (close: () => void) => VNode }[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmS, setConfirmS] = useState<{ o: ConfirmOpts; resolve: (v: boolean) => void } | null>(null);
  const [guide, setGuide] = useState<{ title?: string; err: ApiError } | null>(null);
  const [panelBlockId, setPanelBlockId] = useState<string | null>(null);
  const [unread, setUnread] = useState<number | null>(null);
  const [reviewsPending, setReviewsPending] = useState<number | null>(null);
  const [pub, setPub] = useState<PubState>(readPub);
  useEffect(() => {
    try {
      if (pub.phase === 'publishing') sessionStorage.setItem(PUB_KEY, JSON.stringify(pub));
      else sessionStorage.removeItem(PUB_KEY);
    } catch {
      /* 무시 */
    }
  }, [pub]);
  // 새 버전으로 바꾸기 전에: 열린 창이 있으면 미룬다
  const openUi = useRef(false);
  openUi.current = dialogs.length > 0 || confirmS !== null;

  // ---------- 시작 ----------

  const loadState = () =>
    api<EditorState>('GET', '/api/state')
      .then((s) => {
        setState(s);
        setBootErr(null);
      })
      .catch((e) => setBootErr(e));
  useEffect(() => {
    void loadState();
    const unsub = store.subscribe(() => force(0));
    return () => void unsub();
  }, []);

  const afterStartup = async (r: StartupResult) => {
    setStarted(true);
    setUnread(r.unread);
    setReviewsPending(r.reviewsPending);
    try {
      await store.load();
      await loadState();
      setPageId(pageIdForSlug(slugFromPath()));
      setLoaded(true);
      const n = store.purgeExpired();
      if (n) toast(`휴지통에서 ${n}개가 ${30}일이 지나 사라졌어요`, 'ok');
      if (store.content.problems.length) console.warn('[content]', store.content.problems);
    } catch (e) {
      error(e, '사이트 내용을 읽지 못했어요');
    }
  };

  // ---------- 화면 도구 ----------

  const toast = useCallback((msg: string, kind: Toast['kind'] = 'ok') => {
    const id = ++seq;
    setToasts((t) => [...t.slice(-2), { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'ok' ? 2600 : 5000);
  }, []);
  const error = useCallback((e: unknown, title?: string) => {
    const err = e instanceof ApiError ? e : new ApiError('E_INTERNAL', (e as Error)?.message ?? String(e), 0);
    console.error(err);
    setGuide({ title, err });
  }, []);
  const open = useCallback((render: (close: () => void) => VNode) => {
    setDialogs((d) => [...d, { id: ++seq, render }]);
  }, []);
  const closeDialog = (id: number) => setDialogs((d) => d.filter((x) => x.id !== id));
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirmS({ o, resolve })), []);

  const goPage = useCallback((id: string) => {
    const p = store.page(id);
    if (!p) return;
    setPageId(id);
    setPanelBlockId(null);
    const path = `/${p.slug}`;
    if (location.pathname !== path) history.pushState(null, '', path);
    window.scrollTo(0, 0);
  }, []);

  // 페이지 주소를 바꾸거나 페이지를 지웠을 때
  const page = store.page(pageId);
  useEffect(() => {
    if (!loaded) return;
    if (!page) {
      const id = pageIdForSlug('');
      if (id && id !== pageId) setPageId(id);
      return;
    }
    const path = `/${page.slug}`;
    if (location.pathname !== path) history.replaceState(null, '', path);
    document.title = `${page.title} · 편집기`;
  }, [loaded, page?.id, page?.slug, page?.title]);

  useEffect(() => {
    const h = () => setPageId(pageIdForSlug(slugFromPath()));
    window.addEventListener('popstate', h);
    return () => window.removeEventListener('popstate', h);
  }, []);

  // 30초마다 "아직 열려 있어요" (서버는 20분 동안 소식이 없으면 꺼진다)
  // 답에 "새 버전이 준비됐어요"가 실려 오기도 한다
  useEffect(() => {
    const beat = () =>
      void api<{ updateReady?: boolean }>('POST', '/api/heartbeat')
        .then((r) => {
          if (r.updateReady) noteUpdateReady();
        })
        .catch(() => {});
    beat();
    const t = setInterval(beat, 30000);
    return () => clearInterval(t);
  }, []);

  // 편집기를 두 탭에서 열면 서로 덮어쓸 수 있다
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel('yerin-editor');
    ch.onmessage = (e) => {
      if (e.data === 'hello') ch.postMessage('here');
      if (e.data === 'hello' || e.data === 'here') toast('편집기가 다른 탭에서도 열려 있어요. 한 탭에서만 고쳐 주세요.', 'warn');
    };
    ch.postMessage('hello');
    return () => ch.close();
  }, []);

  // 저장 실패 · 다른 곳에서 바뀜
  useEffect(() => {
    store.onConflict = () => {
      toast('다른 창에서 같은 내용을 고쳐서, 최신 내용을 다시 불러왔어요. 방금 고친 것을 확인해 주세요.', 'warn');
      void store.load();
    };
    store.onSaveError = (e) => error(e, 'PC에 저장하지 못했어요');
    const before = (e: BeforeUnloadEvent) => {
      if (store.hasPending) {
        void store.flush();
        e.preventDefault();
      }
    };
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void store.flush().then(() => toast('PC에 저장했어요. 사이트에 올리려면 게시하기를 눌러 주세요.'));
      }
    };
    window.addEventListener('beforeunload', before);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('beforeunload', before);
      window.removeEventListener('keydown', key);
    };
  }, []);

  // ---------- 게시 반영 확인 ----------

  const pubKey = pub.phase === 'publishing' ? `${pub.commit}:${pub.slow}` : pub.phase;
  useEffect(() => {
    if (pub.phase !== 'publishing') return;
    let stop = false;
    const p = pub;
    const tick = async () => {
      try {
        const r = await api<{ live: boolean; unknown?: boolean }>('GET', `/api/publish/status?commit=${encodeURIComponent(p.commit)}`);
        if (stop) return;
        if (r.live) {
          setPub({ phase: 'done', at: Date.now() });
          toast('사이트에 반영됐어요');
          return;
        }
        if (r.unknown) {
          setPub({ phase: 'sent', at: Date.now() });
          return;
        }
      } catch {
        /* 다음에 다시 */
      }
      if (stop) return;
      const age = Date.now() - p.since;
      if (age > 30 * 60000) setPub({ phase: 'stuck', commit: p.commit });
      else if (age > 10 * 60000 && !p.slow) setPub({ ...p, slow: true });
    };
    const first = setTimeout(tick, 5000);
    const t = setInterval(tick, 10000);
    return () => {
      stop = true;
      clearTimeout(first);
      clearInterval(t);
    };
  }, [pubKey]);

  // ---------- 동작 ----------

  const openItem = useCallback((list: List, item: Item) => open((close) => <ItemForm listId={list.id} item={item} onClose={close} />), []);
  const editApi = useMemo(() => makeEditApi(openItem), [openItem]);

  const onAction = (a: BarAction) => {
    if (a === 'pages') open((c) => <PagesDialog onClose={c} />);
    else if (a === 'newPage') open((c) => <NewPageDialog onClose={c} />);
    else if (a === 'history') open((c) => <HistoryDialog onClose={c} />);
    else if (a === 'apply')
      open((c) => (
        <ApplyDialog
          onClose={c}
          onUnread={setUnread}
          onPending={setReviewsPending}
          pending={reviewsPending}
          initialBox={!unread && reviewsPending ? 'reviews' : 'apply'}
        />
      ));
    else if (a === 'settings') open((c) => <SettingsDialog onClose={c} />);
    else if (a === 'storage') open((c) => <SettingsDialog onClose={c} tab="storage" />);
    else if (a === 'retrySave') void store.flush();
    else if (a === 'publish')
      open((c) => (
        <PublishDialog
          onClose={c}
          onPublished={(commit) => setPub({ phase: 'publishing', commit, since: Date.now(), slow: false })}
          onLatest={() => {
            c();
            void updateLatest();
          }}
        />
      ));
    else if (a === 'latest') void updateLatest();
  };

  /** 최신 게시 받기: 이 PC에서 게시 안 한 수정은 보관해 두고, 다른 PC에서 게시한 최신 내용으로 바꾼다 */
  const [latestBusy, setLatestBusy] = useState(false);
  const latestRunning = useRef(false);
  const updateLatest = async () => {
    if (latestRunning.current) return;
    if (store.saveError) return error(store.saveError, '저장되지 않은 수정이 있어요');
    latestRunning.current = true;
    try {
      await store.flush();
      await store.refreshChanges();
      if (store.dirty > 0) {
        const ok = await confirm({
          title: '최신 게시 내용으로 바꿀까요?',
          body: `이 PC에서 게시 안 한 수정이 ${store.dirty}군데 있어요. 최신 게시 내용으로 바꾸면 이 수정은 화면에서 사라져요. 사라진 수정은 이 PC에 따로 보관해 두어서, 필요하면 개발자가 되살릴 수 있어요.`,
          ok: '최신 게시로 바꾸기',
          danger: true,
        });
        if (!ok) return;
      }
      setLatestBusy(true);
      const r = await api<{ backup: boolean; message: string }>('POST', '/api/latest');
      await store.load();
      setPanelBlockId(null);
      if (!store.pages.some((p) => p.id === pageId) && store.pages[0]) goPage(store.pages[0].id);
      toast(r.message, 'ok');
    } catch (e) {
      error(e, '최신 게시를 받지 못했어요');
    } finally {
      latestRunning.current = false;
      setLatestBusy(false);
    }
  };

  // 사이트 안 링크는 편집기 안에서 페이지만 바꾼다
  const onSiteClick = (e: MouseEvent) => {
    const a = (e.target as HTMLElement).closest?.('a[href]') as HTMLAnchorElement | null;
    if (!a) return;
    // 고치기 모드에서 블록 안 링크는 막혀 있다(누르면 고치기). 헤더·메뉴·푸터 링크는 페이지를 바꾼다
    if (e.defaultPrevented && !a.closest('.hdr, .mmenu, .ftr')) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin) {
      e.preventDefault();
      void openExternal(url.href);
      return;
    }
    e.preventDefault();
    const p = store.pages.find((x) => x.slug === url.pathname.replace(/^\/+|\/+$/g, ''));
    if (p && p.id !== pageId) goPage(p.id);
    if (url.hash) setTimeout(() => document.getElementById(decodeURIComponent(url.hash.slice(1)))?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  // ---------- 그리기 ----------

  const ui: EdUi | null = state
    ? {
        state,
        mediaBase: state.mediaBase,
        pageId,
        goPage,
        open,
        toast,
        confirm,
        error,
        openPanel: setPanelBlockId,
        panelBlockId,
      }
    : null;

  const viewData: ViewData | null = useMemo(() => {
    if (!loaded || !state || !store.site) return null;
    const config = { ...state.config, mediaBaseUrl: state.mediaBase };
    // 미리 보기·휴대폰 화면은 방문자가 볼 그대로 (숨긴 항목·꺼내 둔 블록 빼고)
    if (!edit || view === 'phone') {
      const d = toPublicData(store.content, config, '');
      return { site: d.site, pages: d.pages, lists: d.lists, config: d.config };
    }
    const lists: ViewData['lists'] = {};
    for (const [id, lw] of Object.entries(store.lists)) lists[id] = { list: lw.list, items: lw.items.filter((i) => !i.deletedAt) };
    return { site: store.site, pages: store.pages, lists, config };
  }, [loaded, state, edit, view, store.version]);

  if (bootErr && !state) {
    const g = guideFor(bootErr.code, bootErr.message);
    return (
      <div class="estart">
        <div class="estart__card">
          <div class="estart__guide">
            <h2>{g.title}</h2>
            <p>{g.body}</p>
            <div class="estart__act">
              <EBtn icon="refresh" onClick={() => void loadState()}>
                다시 시도
              </EBtn>
            </div>
          </div>
        </div>
      </div>
    );
  }
  if (!state || !ui)
    return (
      <div class="estart">
        <div class="eloading">
          <span class="espin" />
          편집기를 여는 중…
        </div>
      </div>
    );

  const showPanel = edit && view === 'pc' && panelBlockId && store.findBlock(panelBlockId);

  return (
    <EdCtx.Provider value={ui}>
      <UpdateWatcher uiBusy={() => openUi.current} toast={toast} />
      {!started && <Startup onDone={(r) => void afterStartup(r)} />}
      {started && (
        <>
          <EditBar
            edit={edit}
            setEdit={(v) => {
              setEdit(v);
              if (!v) setPanelBlockId(null);
            }}
            view={view}
            setView={setView}
            pages={store.pages}
            pageId={pageId}
            goPage={goPage}
            dirty={store.dirty}
            unpublished={store.unpublished.count}
            kept={store.kept.length}
            saving={store.saving}
            saveFailed={!!store.saveError && store.saveError.code !== 'E_CONFLICT_FILE'}
            pub={pub}
            unread={inboxCount(unread, reviewsPending)}
            local={state.localMedia}
            latestBusy={latestBusy}
            onAction={onAction}
          />
          <div class={`ework${showPanel ? ' ework--panel' : ''}${edit ? ' ework--edit' : ''}`}>
            {!viewData || !page ? (
              <div class="eloading">
                <span class="espin" />
                내용을 불러오는 중…
              </div>
            ) : view === 'phone' ? (
              <PhoneFrame data={viewData} pageId={page.id} mediaBase={state.mediaBase} onGo={goPage} />
            ) : (
              <div class="ework__site" onClick={onSiteClick}>
                <App data={viewData} pageId={page.id} base="" mediaBase={state.mediaBase} edit={edit ? editApi : null} after={edit ? <PageBottom /> : null} key={edit ? 'e' : 'v'} />
              </div>
            )}
          </div>
          {showPanel && <BlockPanel blockId={panelBlockId!} onClose={() => setPanelBlockId(null)} />}
        </>
      )}

      {dialogs.map((d) => (
        <Fragment key={d.id}>{d.render(() => closeDialog(d.id))}</Fragment>
      ))}

      {confirmS && (
        <Dialog
          title={confirmS.o.title}
          size="sm"
          onClose={() => {
            confirmS.resolve(false);
            setConfirmS(null);
          }}
          foot={
            <>
              <EBtn
                kind="secondary"
                onClick={() => {
                  confirmS.resolve(false);
                  setConfirmS(null);
                }}
              >
                {confirmS.o.cancel ?? '취소'}
              </EBtn>
              <EBtn
                kind={confirmS.o.danger ? 'danger' : 'primary'}
                onClick={() => {
                  confirmS.resolve(true);
                  setConfirmS(null);
                }}
              >
                {confirmS.o.ok ?? '확인'}
              </EBtn>
            </>
          }
        >
          {confirmS.o.body && <p class="econfirm">{confirmS.o.body}</p>}
        </Dialog>
      )}

      {guide && <GuideDialog title={guide.title} err={guide.err} onClose={() => setGuide(null)} toast={toast} />}

      <div class="etoasts" aria-live="polite">
        {toasts.map((t) => (
          <div class={`etoast etoast--${t.kind}`} key={t.id}>
            <Icon name={t.kind === 'ok' ? 'check' : 'alert'} size={16} stroke={2.4} />
            {t.msg}
          </div>
        ))}
      </div>
    </EdCtx.Provider>
  );
}

/** E19 쉬운 오류 안내 */
function GuideDialog({ title, err, onClose, toast }: { title?: string; err: ApiError; onClose: () => void; toast: (m: string, k?: Toast['kind']) => void }) {
  const g = guideFor(err.code, err.message);
  const report = `[Yerin 편집기] ${err.code}\n${err.message}${err.detail ? `\n\n${err.detail}` : ''}`;
  return (
    <Dialog
      title={title ?? g.title}
      size="sm"
      onClose={onClose}
      footLeft={
        g.actions.includes('report') || err.detail ? (
          <EBtn
            kind="ghost"
            icon="copy"
            onClick={() => {
              void navigator.clipboard?.writeText(report);
              toast('개발자에게 보낼 내용을 복사했어요');
            }}
          >
            내용 복사
          </EBtn>
        ) : null
      }
      foot={
        <>
          {g.actions.includes('login') && (
            <EBtn kind="secondary" icon="external" onClick={() => void api('POST', '/api/login').catch(() => {})}>
              {g.loginLabel ?? 'GitHub 로그인'}
            </EBtn>
          )}
          <EBtn onClick={onClose}>확인</EBtn>
        </>
      }
    >
      {title && <p class="eguide__t">{g.title}</p>}
      <p class="econfirm">{g.title === '문제가 생겼어요' ? err.message : g.body}</p>
      {err.detail && (
        <details class="eguide__d">
          <summary>자세한 내용</summary>
          <pre>{err.detail}</pre>
        </details>
      )}
    </Dialog>
  );
}
