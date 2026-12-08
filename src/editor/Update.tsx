/**
 * 새 버전으로 바꾸기 (편집기가 새 코드를 받았을 때).
 * - 서버가 'yerin:restart'로 물으면: 열린 창이 없을 때만 PC에 저장을 마치고 'ready'라고 답한 뒤
 *   "새 버전으로 바꾸고 있어요"를 띄우고, 새 서버가 뜨면 화면을 새로 고친다.
 * - 열린 창이 있거나 저장하지 못했으면 'later'라고 답하고 "새 버전이 준비됐어요" 띠를 띄운다.
 *   띠의 '지금 바꾸기'를 누르면 그때 바꾼다.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, ApiError } from './api';
import { store } from './store';
import { EBtn } from './fields';

type Phase = null | 'ready' | 'restarting' | 'failed';

const readyListeners = new Set<() => void>();

/** 서버가 "새 버전이 준비됐다"고 알려 줬다 (heartbeat 응답) */
export function noteUpdateReady(): void {
  for (const l of readyListeners) l();
}

/** 새 서버를 기다리는 시간. npm ci를 다시 하면 몇 분 걸린다 */
const WAIT_MS = 6 * 60_000;

export function UpdateWatcher({
  uiBusy,
  toast,
}: {
  /** 대화 창이 열려 있는지 (지금 바꾸면 쓰던 것을 잃는다) */
  uiBusy: () => boolean;
  toast: (msg: string, kind?: 'ok' | 'warn' | 'err') => void;
}) {
  const [phase, setPhase] = useState<Phase>(null);
  const boot = useRef('');
  const self = useRef(false);
  const dismissed = useRef(false);
  const busyRef = useRef(uiBusy);
  busyRef.current = uiBusy;

  useEffect(() => {
    void api<{ bootId?: string }>('GET', '/api/ping')
      .then((r) => {
        boot.current = String(r.bootId ?? '');
      })
      .catch(() => {});
    const ready = () => {
      if (!dismissed.current) setPhase((p) => p ?? 'ready');
    };
    readyListeners.add(ready);
    const hot = import.meta.hot;
    const onRestart = (d: { id?: unknown }) => void answer(String(d?.id ?? ''));
    hot?.on('yerin:restart', onRestart);
    hot?.on('yerin:update-ready', ready);
    return () => {
      readyListeners.delete(ready);
      hot?.off('yerin:restart', onRestart);
      hot?.off('yerin:update-ready', ready);
    };
  }, []);

  async function answer(id: string) {
    const reply = (a: 'ready' | 'later') => api('POST', '/api/restart/answer', { id, answer: a }).catch(() => {});
    if (!self.current && busyRef.current()) {
      await reply('later');
      setPhase((p) => (p === 'restarting' ? p : 'ready'));
      return;
    }
    try {
      await store.flush();
    } catch {
      /* 아래에서 본다 */
    }
    if (store.hasPending || store.saveError) {
      await reply('later');
      self.current = false;
      setPhase('ready');
      toast('PC에 저장하지 못해서 새 버전으로 바꾸지 않았어요. 저장이 된 뒤 다시 눌러 주세요.', 'warn');
      return;
    }
    await reply('ready');
    setPhase('restarting');
  }

  async function now() {
    self.current = true;
    try {
      // 서버가 이 탭에 다시 묻고(answer), 답을 받으면 응답한다
      await api('POST', '/api/restart', { from: 'tab' });
      setPhase('restarting');
    } catch (e) {
      self.current = false;
      toast(e instanceof ApiError ? e.message : '새 버전으로 바꾸지 못했어요.', 'warn');
    }
  }

  // 새 서버가 뜨면 새로 고친다: bootId가 바뀌었거나, 한 번 꺼진 뒤 다시 응답하면
  useEffect(() => {
    if (phase !== 'restarting') return;
    const start = Date.now();
    let stop = false;
    let sawDown = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (stop) return;
      try {
        const r = await api<{ bootId?: string }>('GET', '/api/ping');
        const id = String(r.bootId ?? '');
        if ((id && boot.current && id !== boot.current) || (sawDown && id)) {
          location.reload();
          return;
        }
      } catch {
        sawDown = true;
      }
      if (Date.now() - start > WAIT_MS) {
        setPhase('failed');
        return;
      }
      timer = setTimeout(() => void tick(), 1000);
    };
    timer = setTimeout(() => void tick(), 1000);
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [phase]);

  if (phase === 'ready')
    return (
      <div class="eupd" role="status">
        <span class="eupd__dot" />
        <span>새 버전이 준비됐어요. 고치던 내용은 그대로 남아요.</span>
        <EBtn kind="dark" size="sm" onClick={() => void now()}>
          지금 바꾸기
        </EBtn>
        <EBtn
          kind="ghost"
          size="sm"
          onClick={() => {
            dismissed.current = true;
            setPhase(null);
          }}
        >
          나중에
        </EBtn>
      </div>
    );

  if (phase === 'restarting' || phase === 'failed')
    return (
      <div class="eupd-cover" role="alertdialog" aria-modal="true" aria-live="polite">
        <div class="eupd-cover__box">
          {phase === 'restarting' ? (
            <>
              <span class="espin" />
              <b>새 버전으로 바꾸고 있어요</b>
              <p>고치던 내용은 PC에 저장해 두었어요. 끝나면 화면이 저절로 다시 열려요. 보통 1분 안에 끝나요.</p>
            </>
          ) : (
            <>
              <b>편집기가 다시 켜지지 않았어요</b>
              <p>바탕화면의 Yerin 편집기를 두 번 눌러 주세요. 그래도 안 되면 개발자에게 알려 주세요.</p>
              <EBtn kind="secondary" onClick={() => location.reload()}>
                다시 시도
              </EBtn>
            </>
          )}
        </div>
      </div>
    );

  return null;
}
