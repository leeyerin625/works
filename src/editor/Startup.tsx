/** E01 시작 화면: 최신 내용 받기 → 이미지 저장소 → 신청 목록. 문제가 있으면 쉬운 안내(E19). */
import { useEffect, useState } from 'preact/hooks';
import { api, ApiError, type StartupStep } from './api';
import { EBtn } from './fields';
import { Icon } from '../components/Icon';
import { guideFor } from './errors';

const LABEL: Record<StartupStep['id'], string> = {
  sync: '최신 내용 받기',
  media: '이미지 저장소 연결',
  apply: '신청 목록 연결',
};

export interface StartupResult {
  unread: number | null;
  /** 공개를 기다리는 후기 수 (신청 목록에 연결하지 못했으면 null) */
  reviewsPending: number | null;
  warnings: string[];
}

export function Startup({ onDone }: { onDone: (r: StartupResult) => void }) {
  const [steps, setSteps] = useState<StartupStep[] | null>(null);
  const [fatal, setFatal] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = (s: StartupStep[]) => {
    const apply = s.find((x) => x.id === 'apply');
    onDone({
      unread: apply?.ok ? apply.unread ?? 0 : null,
      reviewsPending: apply?.ok ? apply.reviewsPending ?? 0 : null,
      warnings: s.filter((x) => !x.ok).map((x) => x.message),
    });
  };

  const run = async (login = false) => {
    setBusy(true);
    setFatal(null);
    try {
      if (login) await api('POST', '/api/login');
      const r = await api<{ steps: StartupStep[] }>('POST', '/api/startup');
      setSteps(r.steps);
      const blocking = r.steps.filter((x) => !x.ok && x.id !== 'apply');
      if (!blocking.length) setTimeout(() => finish(r.steps), 500);
    } catch (e) {
      setFatal(e as ApiError);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void run();
  }, []);

  const problem = steps?.find((x) => !x.ok && x.id !== 'apply');
  const g = fatal ? guideFor(fatal.code, fatal.message) : problem ? guideFor(problem.code, problem.message) : null;

  return (
    <div class="estart">
      <div class="estart__card">
        <div class="estart__logo">
          <Icon name="edit" size={22} stroke={2.2} />
          <span>Yerin 편집기</span>
        </div>
        <ol class="estart__steps">
          {(['sync', 'media', 'apply'] as const).map((id) => {
            const s = steps?.find((x) => x.id === id);
            const state = !s ? (fatal ? 'wait' : 'run') : s.ok ? 'ok' : id === 'apply' ? 'warn' : 'bad';
            return (
              <li class={`estart__st estart__st--${state}`}>
                <span class="estart__ic">
                  {state === 'run' ? <span class="espin" /> : state === 'ok' ? <Icon name="check" size={15} stroke={3} /> : state === 'wait' ? null : <Icon name="alert" size={15} stroke={2.4} />}
                </span>
                <div>
                  <strong>{LABEL[id]}</strong>
                  {s && <small>{s.message}</small>}
                </div>
              </li>
            );
          })}
        </ol>
        {g && (
          <div class="estart__guide">
            <h2>{g.title}</h2>
            <p>{g.body}</p>
            {(fatal?.detail || problem?.detail) && (
              <details>
                <summary>개발자에게 보낼 내용</summary>
                <pre>{fatal?.detail || problem?.detail}</pre>
              </details>
            )}
            <div class="estart__act">
              {g.actions.includes('login') && (
                <EBtn icon="external" onClick={() => run(true)} disabled={busy}>
                  {g.loginLabel ?? 'GitHub 로그인'}
                </EBtn>
              )}
              {g.actions.includes('retry') && (
                <EBtn kind={g.actions.includes('login') ? 'secondary' : 'primary'} icon="refresh" onClick={() => run()} disabled={busy}>
                  다시 시도
                </EBtn>
              )}
              {steps && (g.actions.includes('continue') || problem?.id === 'media') && (
                <EBtn kind="ghost" onClick={() => finish(steps)} disabled={busy}>
                  그냥 편집하기
                </EBtn>
              )}
            </div>
            {problem?.id === 'media' && <p class="estart__small">이미지 저장소 없이도 글과 배치는 고칠 수 있어요. 새 이미지만 올릴 수 없어요.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
