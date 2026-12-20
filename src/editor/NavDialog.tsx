/** 메뉴페이지 이동 박스 고치기: 줄마다 박스에 보일 글자 (비우면 박스에서 빠진다) */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Page, Row } from '../shared/types';
import { BLOCK_LABEL } from '../shared/defaults';
import { autoNavLabel, NAV_MAX } from '../shared/nav';
import { plainLine } from '../shared/rich';
import { Dialog, EBtn, Note } from './fields';
import { store } from './store';
import { useEd } from './ectx';

/** 줄의 첫 블록 이름과 제목 (미리보기) */
export function rowPreview(row: Row): string {
  const b = row.cells.find((c) => !!c);
  if (!b) return '빈 줄';
  const t = plainLine(b.head.title).trim() || b.head.eyebrow?.trim() || '';
  return t ? `${BLOCK_LABEL[b.type]} · ${t}` : BLOCK_LABEL[b.type];
}

/**
 * 줄 글자 칸. 쓰는 동안은 적은 그대로 보이고(띄어쓰기 포함), 저장은 정리한 글자로 바로 한다.
 * 칸을 벗어나면 저장된 글자로 맞춘다.
 */
export function NavInput({ page, row, autoFocus }: { page: Page; row: Row; autoFocus?: boolean }) {
  const stored = row.nav ?? '';
  const [draft, setDraft] = useState(stored);
  const focused = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focused.current) setDraft(stored);
  }, [stored]);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, []);
  return (
    <label class="einput enav__in">
      <input
        ref={ref}
        value={draft}
        maxLength={NAV_MAX + 10}
        placeholder={autoNavLabel(row, store.lists) || '박스에 안 보임'}
        aria-label={`줄 ${page.rows.indexOf(row) + 1} 이동 박스 글자`}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          setDraft(store.page(page.id)?.rows.find((r) => r.id === row.id)?.nav ?? '');
        }}
        onInput={(e) => {
          const v = (e.currentTarget as HTMLInputElement).value;
          setDraft(v);
          store.setRowNav(page.id, row.id, v);
        }}
      />
    </label>
  );
}

export function NavDialog({ pageId, onClose }: { pageId: string; onClose: () => void }) {
  const ed = useEd();
  const page = store.page(pageId);
  if (!page) return null;
  const shown = page.rows.filter((r) => r.nav).length;
  return (
    <Dialog
      title="이동 박스 고치기"
      sub="메뉴페이지 오른쪽 가운데에 뜨는 박스예요 · 누르면 그 줄로 이동해요"
      onClose={onClose}
      size="md"
      footLeft={
        <EBtn
          kind="secondary"
          icon="refresh"
          onClick={async () => {
            if (shown && !(await ed.confirm({ title: '줄 제목으로 다시 채울까요?', body: '직접 고친 글자는 줄 제목으로 바뀌어요.', ok: '다시 채우기' }))) return;
            store.refillNav(pageId);
            ed.toast('이동 박스 글자를 줄 제목으로 채웠어요');
          }}
        >
          줄 제목으로 다시 채우기
        </EBtn>
      }
      foot={<EBtn onClick={onClose}>닫기</EBtn>}
    >
      {page.kind !== 'menu' && <Note>메뉴페이지가 아니라서 지금은 박스가 보이지 않아요. '페이지 · 메뉴'에서 종류를 메뉴페이지로 바꿔 주세요.</Note>}
      <div class="enav">
        {page.rows.map((r, i) => (
          <div class="enav__row" key={r.id}>
            <div class="enav__l">
              <b>줄 {i + 1}</b>
              <small class="emuted">{rowPreview(r)}</small>
            </div>
            <NavInput page={page} row={r} />
          </div>
        ))}
      </div>
      <Note>
        비운 줄은 박스에서 빠져요 · {NAV_MAX}자까지 · 지금 박스에 {shown}개
      </Note>
    </Dialog>
  );
}
