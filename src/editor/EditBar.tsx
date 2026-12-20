/** 화면 맨 위 편집 막대 (주황색 = 편집 전용) */
import type { Page } from '../shared/types';
import { Icon } from '../components/Icon';
import { EBtn, Select } from './fields';

export type PubState =
  | { phase: 'idle' }
  | { phase: 'publishing'; commit: string; since: number; slow: boolean }
  | { phase: 'done'; at: number }
  | { phase: 'sent'; at: number }
  | { phase: 'stuck'; commit: string };

export type BarAction = 'pages' | 'newPage' | 'history' | 'apply' | 'settings' | 'publish' | 'latest' | 'retrySave' | 'storage';

export function EditBar({
  edit,
  setEdit,
  view,
  setView,
  pages,
  pageId,
  goPage,
  dirty,
  unpublished,
  kept,
  saving,
  saveFailed,
  pub,
  unread,
  local,
  latestBusy,
  onAction,
}: {
  edit: boolean;
  setEdit: (v: boolean) => void;
  view: 'pc' | 'phone';
  setView: (v: 'pc' | 'phone') => void;
  pages: Page[];
  pageId: string;
  goPage: (id: string) => void;
  dirty: number;
  /** 올리기에 실패해 PC에만 남은 게시 수 */
  unpublished: number;
  /** 받기에서 겹쳐 다른 PC의 게시가 빠진 채 남은 파일 수 */
  kept: number;
  saving: boolean;
  saveFailed: boolean;
  pub: PubState;
  unread: number | null;
  local: boolean;
  /** '최신 게시 받기'를 하는 중 */
  latestBusy: boolean;
  onAction: (a: BarAction) => void;
}) {
  let status: { cls: string; text: string; spin?: boolean; act?: BarAction } = { cls: 'ok', text: '모두 게시됨' };
  if (saveFailed) status = { cls: 'bad', text: 'PC에 저장하지 못했어요 · 다시 시도', act: 'retrySave' };
  else if (pub.phase === 'publishing') status = pub.slow ? { cls: 'warn', text: '반영이 늦어지고 있어요', spin: true } : { cls: 'run', text: '사이트에 반영하는 중… (1~2분)', spin: true };
  else if (pub.phase === 'stuck') status = { cls: 'warn', text: '반영을 확인하지 못했어요' };
  else if (saving) status = { cls: 'run', text: '저장 중…', spin: true };
  else if (kept > 0) status = { cls: 'warn', text: '다른 PC의 게시와 겹친 곳이 있어요 · 최신 게시 받기', act: 'latest' };
  else if (dirty > 0) status = { cls: 'dirty', text: `게시 안 한 수정 ${dirty}군데`, act: 'publish' };
  else if (unpublished > 0) status = { cls: 'warn', text: '사이트에 아직 안 올라갔어요 · 다시 게시', act: 'publish' };
  else if (pub.phase === 'done') status = { cls: 'ok', text: '사이트에 반영됐어요' };
  else if (pub.phase === 'sent') status = { cls: 'ok', text: '올렸어요 · 잠시 뒤 반영돼요' };

  return (
    <div class="ebar" role="toolbar" aria-label="편집 도구">
      <div class="ebar__l">
        <span class="ebar__logo">
          <Icon name="edit" size={17} stroke={2.4} />
          편집기
          {local && (
            <span class="ebar__local" title="이미지가 이 PC에만 저장돼요 (개발용)">
              내 PC
            </span>
          )}
        </span>
        <div class="ebar__seg" role="radiogroup" aria-label="모드">
          <button type="button" role="radio" aria-checked={edit} class={edit ? 'on' : ''} onClick={() => setEdit(true)}>
            <Icon name="edit" size={15} />
            고치기
          </button>
          <button type="button" role="radio" aria-checked={!edit} class={!edit ? 'on' : ''} onClick={() => setEdit(false)}>
            <Icon name="eye" size={15} />
            미리 보기
          </button>
        </div>
        <div class="ebar__page">
          <Select
            value={pageId}
            onChange={(v) => (v === '__new' ? onAction('newPage') : goPage(v))}
            options={[...pages.map((p) => ({ value: p.id, label: p.title })), { value: '__new', label: '+ 새 페이지…' }]}
          />
          <button type="button" class="ebar__ic" title="페이지 · 메뉴 관리" onClick={() => onAction('pages')}>
            <Icon name="layers" size={18} />
          </button>
        </div>
        <div class="ebar__seg ebar__seg--ic" role="radiogroup" aria-label="화면 크기">
          <button type="button" role="radio" aria-checked={view === 'pc'} class={view === 'pc' ? 'on' : ''} title="PC 화면" onClick={() => setView('pc')}>
            <Icon name="monitor" size={16} />
          </button>
          <button type="button" role="radio" aria-checked={view === 'phone'} class={view === 'phone' ? 'on' : ''} title="휴대폰 화면" onClick={() => setView('phone')}>
            <Icon name="phone" size={16} />
          </button>
        </div>
      </div>
      <div class="ebar__r">
        <button type="button" class={`ebar__st ebar__st--${status.cls}`} onClick={() => status.act && onAction(status.act)} disabled={!status.act}>
          {status.spin ? <span class="espin espin--sm" /> : <i />}
          {status.text}
        </button>
        <button type="button" class="ebar__ic" title="게시 기록" onClick={() => onAction('history')}>
          <Icon name="history" size={18} />
        </button>
        <button type="button" class="ebar__ic" title="받은 편지함 (신청서 · 후기)" onClick={() => onAction('apply')}>
          <Icon name="inbox" size={18} />
          {!!unread && <span class="ebar__badge">{unread > 99 ? '99+' : unread}</span>}
        </button>
        <button type="button" class="ebar__ic" title="사이트 설정" onClick={() => onAction('settings')}>
          <Icon name="settings" size={18} />
        </button>
        <EBtn
          kind="secondary"
          icon="refresh"
          onClick={() => onAction('latest')}
          disabled={latestBusy || saving}
          title="다른 PC에서 게시한 최신 내용으로 바꿔요"
        >
          {latestBusy ? '받는 중…' : '최신 게시 받기'}
        </EBtn>
        <EBtn kind="dark" icon="send" onClick={() => onAction('publish')} disabled={pub.phase === 'publishing' && !dirty}>
          게시하기{dirty > 0 ? ` (${dirty})` : ''}
        </EBtn>
      </div>
    </div>
  );
}
