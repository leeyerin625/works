/** E12 페이지 · 메뉴 관리 */
import { useState } from 'preact/hooks';
import type { Page, PageKind } from '../shared/types';
import { newPage, PAGE_KIND_LABEL } from '../shared/defaults';
import { fillNav } from '../shared/nav';
import { isValidSlug, RESERVED_SLUGS } from '../shared/ids';
import { pagePath } from '../shared/content';
import { Icon } from '../components/Icon';
import { Dialog, EBtn, EIcon, Field, Input, Note, Seg, Select, Toggle } from './fields';
import { clonePageContent, store } from './store';
import { useEd } from './ectx';

function slugError(slug: string, selfId?: string): string {
  if (!isValidSlug(slug)) return '영어 소문자 · 숫자 · 하이픈(-)만 쓸 수 있어요 (예: notice)';
  if (RESERVED_SLUGS.has(slug)) return '이 주소는 사이트가 쓰고 있어요. 다른 주소를 골라 주세요';
  if (store.pages.some((p) => p.slug === slug && p.id !== selfId)) return '다른 페이지가 이미 쓰는 주소예요';
  return '';
}

const KIND_OPTIONS = (Object.keys(PAGE_KIND_LABEL) as PageKind[]).map((k) => ({ value: k, label: PAGE_KIND_LABEL[k] }));
const KIND_BADGE: Partial<Record<PageKind, string>> = { menu: '메뉴', review: '후기' };

export function NewPageDialog({ onClose }: { onClose: () => void }) {
  const ed = useEd();
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [kind, setKind] = useState<PageKind>('basic');
  const [start, setStart] = useState<'blank' | 'copy'>('blank');
  const [copyFrom, setCopyFrom] = useState(store.pages[0]?.id ?? '');
  const [err, setErr] = useState('');
  const create = () => {
    if (!title.trim()) return setErr('페이지 이름을 적어 주세요');
    const e = slugError(slug);
    if (e) return setErr(e);
    if (kind === 'review') {
      const p = store.createReviewPage(title.trim(), slug);
      onClose();
      ed.goPage(p.id);
      ed.toast('후기페이지를 만들었어요. 게시하면 메뉴에 보여요.');
      return;
    }
    let p: Page = { ...newPage(store.newPageId(slug), slug, title.trim()), kind };
    if (start === 'copy') {
      const src = store.page(copyFrom);
      if (src) Object.assign(p, clonePageContent(src));
    }
    if (kind === 'menu') p = fillNav(p, store.lists);
    store.writeMany([
      [pagePath(p.id), p],
      ['site.json', { ...store.site, pageOrder: [...store.site.pageOrder.filter((x) => x !== p.id), p.id] }],
    ]);
    onClose();
    ed.goPage(p.id);
    ed.toast('새 페이지를 만들었어요. 게시하면 메뉴에 보여요.');
  };
  return (
    <Dialog
      title="새 페이지"
      onClose={onClose}
      size="sm"
      footLeft={err ? <span class="ebad">{err}</span> : null}
      foot={
        <>
          <EBtn kind="secondary" onClick={onClose}>
            취소
          </EBtn>
          <EBtn icon="plus" onClick={create}>
            만들기
          </EBtn>
        </>
      }
    >
      <Field label="이름" req hint="메뉴에 보이는 이름이에요">
        <Input
          value={title}
          onChange={(v) => {
            setTitle(v);
            setErr('');
            if (!slug || slug === autoSlug(title)) setSlug(autoSlug(v));
          }}
          placeholder="예: Notice"
          autoFocus
        />
      </Field>
      <Field label="주소" req hint={`사이트주소/${slug || 'notice'}`}>
        <Input value={slug} onChange={(v) => setSlug(v.toLowerCase())} placeholder="notice" />
      </Field>
      <Field label="종류" hint={kind === 'menu' ? '오른쪽 가운데에 줄 이동 박스가 생겨요' : kind === 'review' ? '페이지 제목 줄과 후기 목록 줄로 시작해요' : undefined}>
        <Select value={kind} onChange={setKind} options={KIND_OPTIONS} />
      </Field>
      {kind !== 'review' && (
      <Field label="시작">
        <Seg
          value={start}
          onChange={setStart}
          options={[
            { value: 'blank', label: '빈 줄 하나로' },
            { value: 'copy', label: '다른 페이지 복제' },
          ]}
        />
        {start === 'copy' && <Select value={copyFrom} onChange={setCopyFrom} options={store.pages.map((p) => ({ value: p.id, label: p.title }))} />}
      </Field>
      )}
    </Dialog>
  );
}

function autoSlug(t: string): string {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function PagesDialog({ onClose }: { onClose: () => void }) {
  const ed = useEd();
  const [editing, setEditing] = useState<string | null>(null);
  const pages = store.pages;
  const order = pages.map((p) => p.id);
  const move = (i: number, d: number) => {
    const a = [...order];
    const j = i + d;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    store.saveSite({ ...store.site, pageOrder: a });
  };
  const remove = async (p: Page) => {
    const ok = await ed.confirm({
      title: `'${p.title}' 페이지를 지울까요?`,
      body: '페이지의 배치만 지워요. 목록의 항목과 이미지는 그대로 남아요. 게시하기 전에는 사이트에 그대로 있어요.',
      ok: '페이지 지우기',
      danger: true,
    });
    if (!ok) return;
    const site = { ...store.site, pageOrder: store.site.pageOrder.filter((x) => x !== p.id) };
    if (site.contactTarget?.pageId === p.id) site.contactTarget = null;
    store.writeMany([
      [pagePath(p.id), null],
      ['site.json', site],
    ]);
    if (ed.pageId === p.id) ed.goPage(store.pages[0]?.id ?? 'home');
  };
  return (
    <Dialog
      title="페이지 · 메뉴"
      sub="메뉴 순서는 위에서부터예요 · Home은 로고를 누르면 가는 첫 화면이에요"
      onClose={onClose}
      size="lg"
      footLeft={
        <EBtn kind="secondary" icon="plus" onClick={() => ed.open((close) => <NewPageDialog onClose={close} />)}>
          새 페이지
        </EBtn>
      }
      foot={<EBtn onClick={onClose}>닫기</EBtn>}
    >
      <div class="epages">
        {pages.map((p, i) => (
          <div class={`epages__row${editing === p.id ? ' epages__row--open' : ''}`}>
            <div class="epages__main">
              <span class="epages__ic">
                <Icon name={p.slug === '' ? 'home' : 'file'} size={16} />
              </span>
              <div class="epages__t">
                <strong>
                  {p.title}
                  {KIND_BADGE[p.kind] && <span class={`epages__kind epages__kind--${p.kind}`}>{KIND_BADGE[p.kind]}</span>}
                </strong>
                <small>/{p.slug}</small>
              </div>
              <Toggle
                on={p.showInMenu}
                onChange={(showInMenu) => store.editPage(p.id, (x) => void (x.showInMenu = showInMenu))}
                disabled={p.slug === ''}
              />
              <span class="emuted epages__menu">{p.slug === '' ? '로고로 이동' : p.showInMenu ? '메뉴에 보임' : '메뉴에 안 보임'}</span>
              <EIcon name="chevronUp" label="위로" onClick={() => move(i, -1)} disabled={i === 0} />
              <EIcon name="chevronDown" label="아래로" onClick={() => move(i, 1)} disabled={i === pages.length - 1} />
              <EIcon name="settings" label="이름 · 주소 · 검색 설명" onClick={() => setEditing(editing === p.id ? null : p.id)} />
              <EBtn
                kind="ghost"
                size="sm"
                onClick={() => {
                  ed.goPage(p.id);
                  onClose();
                }}
              >
                열기
              </EBtn>
              <EIcon name="trash" label={p.slug === '' ? 'Home은 지울 수 없어요' : '지우기'} danger disabled={p.slug === ''} onClick={() => remove(p)} />
            </div>
            {editing === p.id && <PageEdit page={p} />}
          </div>
        ))}
      </div>
    </Dialog>
  );
}

function PageEdit({ page }: { page: Page }) {
  const ed = useEd();
  const [slug, setSlug] = useState(page.slug);
  const err = page.slug === '' ? '' : slugError(slug, page.id);
  return (
    <div class="epages__edit">
      <div class="erow2">
        <Field label="이름">
          <Input value={page.title} onChange={(title) => store.editPage(page.id, (x) => void (x.title = title))} />
        </Field>
        <Field label="주소" hint={page.slug === '' ? 'Home 주소는 바꿀 수 없어요' : err ? <span class="ebad">{err}</span> : '바꾸면 예전 주소로 들어온 사람은 없는 페이지를 보게 돼요'}>
          <Input
            value={slug}
            onChange={(v) => {
              const s = v.toLowerCase();
              setSlug(s);
              if (!slugError(s, page.id)) store.editPage(page.id, (x) => void (x.slug = s));
            }}
            invalid={!!err}
          />
        </Field>
      </div>
      <Field
        label="종류"
        hint={page.kind === 'menu' ? "오른쪽 가운데에 줄 이동 박스가 보여요 · 줄 도구의 '이동 박스'로 글자를 고쳐요" : '메뉴페이지에만 줄 이동 박스가 보여요'}
      >
        <Select
          value={page.kind}
          onChange={(kind) => {
            const { filled } = store.setPageKind(page.id, kind);
            if (filled) ed.toast('이동 박스 글자를 줄 제목으로 채웠어요');
          }}
          options={KIND_OPTIONS}
        />
      </Field>
      <Field label="검색 · 공유 제목" hint="비우면 '이름 | 로고'로 써요">
        <Input value={page.seo.title ?? ''} onChange={(title) => store.editPage(page.id, (x) => void (x.seo = { ...x.seo, title }))} />
      </Field>
      <Field label="검색 · 공유 설명" hint="비우면 사이트 설정의 설명을 써요">
        <Input value={page.seo.description ?? ''} onChange={(description) => store.editPage(page.id, (x) => void (x.seo = { ...x.seo, description }))} />
      </Field>
      <Note>주소가 바뀌면 이 페이지로 가는 메뉴·버튼은 알아서 따라가요.</Note>
    </div>
  );
}
