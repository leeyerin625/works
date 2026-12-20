/** E04 블록 설정 패널 (오른쪽) */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type { Block, ListBlock, ListBlockSettings, ShortcutButton, SourceSort, StillMedia } from '../shared/types';
import { BLOCK_LABEL, BLOCK_LIST_KINDS, BLOCK_VARIANTS, isListBlockType, LAYOUT_LABEL, LIST_KIND_LABEL, variantLabel } from '../shared/defaults';
import { ID_PREFIX, newId } from '../shared/ids';
import { Icon } from '../components/Icon';
import { ButtonInput, Check, EBtn, EIcon, Field, HrefInput, Input, Note, Radio, Seg, Select, SingleImage, Toggle } from './fields';
import { store } from './store';
import { useEd } from './ectx';
import { PickerDialog } from './Picker';
import { CategoryDialog } from './Categories';
import { ListRename } from './ListName';
import { RichBox } from './rich/RichBox';
import { emptyLine } from '../shared/rich';

const LIMITS = [0, 3, 4, 5, 6, 8, 9, 10, 12, 15, 16, 20];

function VariantPicker({ block, set }: { block: Block; set: (variant: string) => void }) {
  const vs = BLOCK_VARIANTS[block.type];
  if (vs.length < 2) return null;
  return (
    <Field label="모양">
      <div class="evar">
        {vs.map((v) => (
          <button type="button" class={`evar__t${block.variant === v ? ' evar__t--on' : ''}`} onClick={() => set(v)}>
            <span class={`evar__ic evar__ic--${v}`}>
              {Array.from({ length: { grid3: 6, grid4: 8, grid2: 4, grid5: 5, carousel: 3, list: 3, cards: 3 }[v as 'grid3'] ?? 2 }, () => (
                <i />
              ))}
            </span>
            {variantLabel(block.type, v)}
          </button>
        ))}
      </div>
    </Field>
  );
}

export function BlockPanel({ blockId, onClose }: { blockId: string; onClose: () => void }) {
  const ed = useEd();
  const at = store.findBlock(blockId);
  if (!at) return null;
  const b = at.block;
  const upd = (fn: (b: Block) => Block) => store.updateBlock(blockId, fn);
  const setProps = (patch: Record<string, unknown>) => upd((x) => ({ ...x, props: { ...(x.props as object), ...patch } }) as unknown as Block);
  const where =
    at.shelf != null
      ? `${at.page.title} 페이지 · 꺼내 둔 블록`
      : `${at.page.title} 페이지 · ${at.row! + 1}번째 줄 · ${LAYOUT_LABEL[at.page.rows[at.row!].layout]}`;

  let body: ComponentChildren = null;
  if (isListBlockType(b.type)) body = <ListSettings block={b as ListBlock} setProps={setProps} />;
  else if (b.type === 'hero') {
    const p = b.props;
    body = (
      <>
        <Field label="대표작 (자동 슬라이드)" hint={`${p.slides.length}개 · 직접 고른 작품만 보여요`}>
          <EBtn kind="secondary" icon="sliders" onClick={() => ed.open((close) => <PickerDialog blockId={b.id} onClose={close} />)}>
            대표작 고르기
          </EBtn>
        </Field>
        <Field label="넘어가는 간격">
          <Select value={String(p.interval)} onChange={(v) => setProps({ interval: Number(v) })} options={[4, 5, 6, 8, 10].map((n) => ({ value: String(n), label: `${n}초` }))} />
        </Field>
        <Field label="소제목">
          <RichBox kind="line" value={p.subtitle} onChange={(subtitle) => setProps({ subtitle })} />
        </Field>
        <Field label="대제목" hint="줄바꿈은 Shift+Enter · ✦강조는 연하늘 굵게">
          <RichBox kind="line" value={p.title} onChange={(title) => setProps({ title })} />
        </Field>
        <Field label="내용">
          <RichBox kind="line" value={p.body} onChange={(body) => setProps({ body })} />
        </Field>
        <Field label="버튼">
          <ButtonInput value={p.button} onChange={(button) => setProps({ button })} />
        </Field>
      </>
    );
  } else if (b.type === 'pageTitle') {
    const lists = Object.values(store.lists);
    body = (
      <Field label="최근 업데이트 날짜를 가져올 목록" hint="연결한 목록에 가장 최근 올린 날짜가 자동으로 보여요">
        {lists.map((lw) => (
          <Check
            on={b.props.listIds.includes(lw.list.id)}
            onChange={(on) => setProps({ listIds: on ? [...b.props.listIds, lw.list.id] : b.props.listIds.filter((x) => x !== lw.list.id) })}
          >
            {lw.list.name}
          </Check>
        ))}
      </Field>
    );
  } else if (b.type === 'banner') {
    body = (
      <>
        <Field label="배경 이미지">
          <SingleImage value={b.props.image} onChange={(image) => setProps({ image })} wide />
        </Field>
        <Field label="문구" hint="제목 아래 작은 글">
          <RichBox kind="line" value={b.props.text} onChange={(text) => setProps({ text })} />
        </Field>
        <Field label="버튼">
          <ButtonInput value={b.props.button} onChange={(button) => setProps({ button })} />
        </Field>
      </>
    );
  } else if (b.type === 'textImage') {
    const p = b.props;
    body = (
      <>
        {b.variant !== 'textOnly' && (
          <Field label="이미지">
            <SingleImage value={p.image} onChange={(image: StillMedia | null) => setProps({ image })} />
          </Field>
        )}
        <Field label="소제목" hint="제목 아래 연하늘 글씨">
          <RichBox kind="line" value={p.subtitle} onChange={(subtitle) => setProps({ subtitle })} />
        </Field>
        <Field label="본문">
          <RichBox kind="line" value={p.body} onChange={(body) => setProps({ body })} />
        </Field>
        <Field label="작은 글씨 본문">
          <RichBox kind="line" value={p.note} onChange={(note) => setProps({ note })} />
        </Field>
      </>
    );
  } else if (b.type === 'shortcuts') {
    body = <ShortcutSettings buttons={b.props.buttons} big={b.variant === 'bigCards'} set={(buttons) => setProps({ buttons })} />;
  } else if (b.type === 'contact') {
    const all = store.site.contacts;
    body = (
      <Field label="보여 줄 연락처" hint="모두 끄면 전부 보여요 · 연락처 내용은 사이트 설정에서 고쳐요">
        {all.map((c) => (
          <Check
            on={b.props.contactIds.length === 0 || b.props.contactIds.includes(c.id)}
            onChange={(on) => {
              const cur = b.props.contactIds.length ? b.props.contactIds : all.map((x) => x.id);
              const next = on ? [...cur, c.id] : cur.filter((x) => x !== c.id);
              setProps({ contactIds: next.length === all.length ? [] : next });
            }}
          >
            {c.label} <small class="emuted">{c.value}</small>
          </Check>
        ))}
      </Field>
    );
  }

  return (
    <aside class="epanel" aria-label="블록 설정">
      <div class="epanel__head">
        <div>
          <h2>{BLOCK_LABEL[b.type]} 설정</h2>
          <p>{where}</p>
        </div>
        <EIcon name="x" label="닫기" onClick={onClose} />
      </div>
      {/* 블록이 바뀌면 칸을 새로 만든다: 서식 상자의 되돌리기 기록이 다른 블록 글을 데려오지 않게 */}
      <div class="epanel__body" key={b.id}>
        <VariantPicker block={b} set={(variant) => upd((x) => ({ ...x, variant }) as Block)} />
        {body}
        <Field label="블록 제목" hint="화면에서 글씨를 눌러 바로 고칠 수도 있어요">
          <Input value={b.head.eyebrow ?? ''} onChange={(eyebrow) => upd((x) => ({ ...x, head: { ...x.head, eyebrow } }))} placeholder="영문 작은 제목 (예: PRESET)" />
          <RichBox kind="line" value={b.head.title ?? emptyLine()} onChange={(title) => upd((x) => ({ ...x, head: { ...x.head, title } }))} placeholder="제목" />
          <RichBox kind="line" value={b.head.desc ?? emptyLine()} onChange={(desc) => upd((x) => ({ ...x, head: { ...x.head, desc } }))} placeholder="설명 한 줄" />
        </Field>
        <Field label="작은 주의 문구" hint="선택 · 설명 아래 ⓘ 상자로 보여요 (예: 일러스트는 작업하지 않습니다.)">
          <RichBox kind="line" value={b.head.caution ?? emptyLine()} onChange={(caution) => upd((x) => ({ ...x, head: { ...x.head, caution } }))} placeholder="비우면 안 보여요" />
        </Field>
      </div>
      <div class="epanel__foot">
        <Note>고친 내용은 내 PC에 바로 저장돼요. '게시'를 눌러야 사이트에 올라가요.</Note>
        <div class="erow2 erow2--fit">
          <EBtn
            kind="secondary"
            icon="duplicate"
            onClick={() => {
              const c = store.duplicateBlock(b.id);
              if (c) ed.toast('블록을 복제했어요');
            }}
          >
            블록 복제
          </EBtn>
          {at.shelf == null && (
            <EBtn
              kind="danger"
              icon="x"
              onClick={() => {
                store.toShelf(b.id);
                onClose();
                ed.toast("'꺼내 둔 블록'으로 옮겼어요");
              }}
            >
              칸에서 빼기
            </EBtn>
          )}
        </div>
      </div>
    </aside>
  );
}

// ---------- 목록 블록 ----------

function ListSettings({ block, setProps }: { block: ListBlock; setProps: (p: Partial<ListBlockSettings>) => void }) {
  const ed = useEd();
  const s = block.props;
  const kinds = BLOCK_LIST_KINDS[block.type] ?? [];
  const lists = store.listsOfKind(kinds);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);
  const src = s.source;
  const autoIds = src.mode === 'auto' ? src.listIds : [];
  const one = src.mode === 'auto' && src.listIds.length === 1 ? store.lists[src.listIds[0]] : null;
  const kind = one?.list.kind ?? kinds[0];
  const sortable = kind === 'work' || kind === 'post';
  /** 후기 목록은 카테고리 · 필터 막대를 쓰지 않는다 (Reviews가 그리지 않음) */
  const usesCategories = block.type !== 'reviews';
  const isCareer = block.type === 'career';
  const setSource = (patch: Record<string, unknown>) => {
    if (src.mode !== 'auto') return;
    const next = { ...src, ...patch } as typeof src;
    setProps({ source: next, filterBar: next.listIds.length === 1 ? s.filterBar : false });
  };
  const create = () => {
    const n = newName.trim();
    if (!n) return;
    const l = store.createList(kinds[0], n);
    setSource({ listIds: [...autoIds, l.id] });
    setCreating(false);
    setNewName('');
  };
  return (
    <>
      <Field label="항목 가져오기" hint={isCareer ? "'직접 고르기'를 하면 고른 경력만 보여요 (예: Home에는 주요 경력만)" : undefined}>
        <Seg
          value={src.mode}
          onChange={(m) =>
            setProps(
              m === 'auto'
                ? { source: { mode: 'auto', listIds: lists[0] ? [lists[0].list.id] : [], categoryId: null, sort: sortable || isCareer ? 'new' : 'manual' } }
                : { source: { mode: 'manual', refs: [] }, filterBar: false },
            )
          }
          options={[
            { value: 'auto', label: isCareer ? '전부' : '자동' },
            { value: 'manual', label: '직접 고르기' },
          ]}
        />
      </Field>
      {src.mode === 'manual' ? (
        <Field label={isCareer ? '고른 경력' : '고른 항목'} hint={isCareer ? `${src.refs.length}개 · 년·월 최신순으로 보여 줘요` : `${src.refs.length}개 · 여러 목록에서 골라 순서대로 보여 줘요`}>
          <EBtn kind="secondary" icon="sliders" onClick={() => ed.open((close) => <PickerDialog blockId={block.id} onClose={close} />)}>
            {isCareer ? '경력 고르기' : '항목 고르기'}
          </EBtn>
        </Field>
      ) : (
        <>
          <Field label="연결한 목록" hint="같은 종류의 목록을 여러 개 고를 수 있어요">
            {lists.map((lw) => (
              <Check on={autoIds.includes(lw.list.id)} onChange={(on) => setSource({ listIds: on ? [...autoIds, lw.list.id] : autoIds.filter((x) => x !== lw.list.id), categoryId: null })}>
                {lw.list.name} <small class="emuted">{lw.items.filter((i) => !i.deletedAt).length}개</small>
              </Check>
            ))}
            {autoIds
              .filter((id) => store.lists[id])
              .map((id) => (
                <ListRename key={id} listId={id} />
              ))}
            {creating ? (
              <div class="erow2 erow2--fit">
                <Input value={newName} onChange={setNewName} placeholder={`새 ${LIST_KIND_LABEL[kinds[0]]} 목록 이름`} autoFocus onEnter={create} />
                <EBtn kind="secondary" onClick={create}>
                  만들기
                </EBtn>
              </div>
            ) : (
              <button type="button" class="elink" onClick={() => setCreating(true)}>
                <Icon name="plus" size={14} stroke={2.6} />새 {LIST_KIND_LABEL[kinds[0]]} 목록 만들기
              </button>
            )}
          </Field>
          <div class="erow2">
            {usesCategories && (
              <Field label="보여줄 카테고리">
                <Select
                  value={src.categoryId ?? ''}
                  onChange={(v) => setSource({ categoryId: v || null })}
                  options={[{ value: '', label: '전체' }, ...(one ? one.list.categories.map((c) => ({ value: c.id, label: c.name })) : [])]}
                />
              </Field>
            )}
            <Field label="한 번에 보여줄 개수">
              <Select value={String(s.limit)} onChange={(v) => setProps({ limit: Number(v) })} options={LIMITS.map((n) => ({ value: String(n), label: n ? `${n}개` : '전부' }))} />
            </Field>
          </div>
          {block.type !== 'career' && (
            <Field label="정렬">
              <Select
                value={src.sort}
                onChange={(sort: SourceSort) => setSource({ sort })}
                options={[
                  { value: 'new', label: sortable ? '최신순 (방문자가 바꿀 수 있어요)' : '최신순' },
                  { value: 'old', label: '오래된순' },
                  { value: 'manual', label: '끌어서 정한 순서', disabled: !one },
                ]}
              />
            </Field>
          )}
          {one && usesCategories && (
            <button type="button" class="elink" onClick={() => ed.open((close) => <CategoryDialog listId={one.list.id} onClose={close} />)}>
              <Icon name="edit" size={14} />
              {one.list.name} 카테고리 고치기
            </button>
          )}
        </>
      )}
      {block.type !== 'career' && (
        <>
          <hr class="ehr" />
          {usesCategories && (
            <Toggle
              on={s.filterBar}
              onChange={(filterBar) => setProps({ filterBar })}
              disabled={src.mode !== 'auto' || autoIds.length !== 1}
              label="필터 막대 보이기"
              desc="연결한 목록이 하나일 때만 켤 수 있어요"
            />
          )}
          <Field label="더 보기">
            <Select
              value={s.more}
              onChange={(more) => setProps({ more, morePageId: more === 'link' ? s.morePageId ?? store.pages.find((p) => p.id !== ed.pageId)?.id : s.morePageId })}
              options={[
                { value: 'loadMore', label: "아래에 '더보기' 버튼" },
                { value: 'link', label: "제목 옆 '전체 보기' → 다른 페이지" },
                { value: 'none', label: '없음' },
              ]}
            />
            {s.more === 'link' && (
              <Select value={s.morePageId ?? ''} onChange={(morePageId) => setProps({ morePageId })} options={[{ value: '', label: '페이지 고르기' }, ...store.pages.map((p) => ({ value: p.id, label: p.title }))]} />
            )}
          </Field>
          {block.type === 'reviews' && (
            <Toggle
              on={(block.props as { writeButton?: boolean }).writeButton !== false}
              onChange={(writeButton) => setProps({ writeButton } as Partial<ListBlockSettings>)}
              label="'후기 쓰기' 버튼 보이기"
              desc="방문자가 보낸 후기는 받은 편지함에서 확인하고 공개해야 사이트에 보여요"
            />
          )}
          {block.type !== 'pricing' && block.type !== 'reviews' && (
          <Field label="항목을 누르면">
            <Radio
              value={s.open}
              onChange={(open) => setProps({ open })}
              options={
                block.type === 'presets'
                  ? [
                      { value: 'detail', label: '상세 창' },
                      { value: 'link', label: '구매 페이지 바로 열기' },
                    ]
                  : block.type === 'cards'
                    ? [
                        { value: 'detail', label: '상세 창' },
                        { value: 'lightbox', label: '이미지만 크게' },
                      ]
                    : [{ value: 'detail', label: '상세 창' }]
              }
            />
          </Field>
          )}
        </>
      )}
    </>
  );
}

// ---------- 바로가기 ----------

function ShortcutSettings({ buttons, big, set }: { buttons: ShortcutButton[]; big: boolean; set: (b: ShortcutButton[]) => void }) {
  const lists = Object.values(store.lists).filter((l) => l.list.kind === 'work' || l.list.kind === 'preset');
  const up = (i: number, patch: Partial<ShortcutButton>) => set(buttons.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  return (
    <div class="elist">
      {buttons.map((b, i) => (
        <div class="elist__row elist__row--card">
          <div class="elist__main">
            <div class="esc__h">
              <strong>버튼 {i + 1}</strong>
              <EIcon name="trash" label="빼기" danger disabled={buttons.length <= 1} onClick={() => set(buttons.filter((_, j) => j !== i))} />
            </div>
            <div class="erow2">
              <Input value={b.eyebrow} onChange={(eyebrow) => up(i, { eyebrow })} placeholder="영문 작은 제목" />
              <Input value={b.label} onChange={(label) => up(i, { label })} placeholder="글자" />
            </div>
            <Input value={b.desc} onChange={(desc) => up(i, { desc })} placeholder="설명 한 줄" />
            <HrefInput value={b.href} onChange={(href) => up(i, { href })} />
            {big && (
              <>
                <Select
                  value={b.listId ?? ''}
                  onChange={(listId) => up(i, { listId: listId || undefined })}
                  options={[{ value: '', label: '겹쳐 보일 썸네일: 없음' }, ...lists.map((l) => ({ value: l.list.id, label: `겹쳐 보일 썸네일: ${l.list.name} 최신 3개` }))]}
                />
                <SingleImage value={b.image} onChange={(image) => up(i, { image })} wide label="배경 이미지 (선택)" />
              </>
            )}
          </div>
        </div>
      ))}
      {buttons.length < 4 && (
        <button type="button" class="elink" onClick={() => set([...buttons, { id: newId(ID_PREFIX.shortcut), eyebrow: '', label: '바로가기', desc: '', href: `page:${store.pages[0]?.id ?? 'home'}`, image: null }])}>
          <Icon name="plus" size={14} stroke={2.6} />
          버튼 추가 (최대 4개)
        </button>
      )}
    </div>
  );
}
