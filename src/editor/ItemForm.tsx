/** E06–E10 항목 입력 창 (작품 · 프리셋 · 협업 · 패키지 · 게시글) + 경력 */
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import type {
  Audience,
  CareerItem,
  CollabItem,
  GalleryEntry,
  Item,
  ListKind,
  PackageItem,
  PackageMember,
  PostItem,
  PresetItem,
  PackageRow,
  PackageTier,
  StillMedia,
  WorkItem,
} from '../shared/types';
import { LIST_KIND_LABEL, newItem } from '../shared/defaults';
import { ID_PREFIX, newId } from '../shared/ids';
import { changeRowType, isChecked, newTier, PRICING_MAX_COLUMNS, pricingStarter, removeColumn } from '../shared/pricing';
import { isVideoLink } from '../shared/media';
import { Icon } from '../components/Icon';
import { Check, Dialog, EBtn, EIcon, Field, HrefInput, Input, MediaGrid, Note, Section, Seg, Select, ShortVideo, SingleImage, TextArea, Toggle } from './fields';
import { store } from './store';
import { useEd } from './ectx';
import { josa } from './josa';
import { RichBox } from './rich/RichBox';

const AUD = [
  { value: 'company' as Audience, label: '기업' },
  { value: 'personal' as Audience, label: '개인' },
];

function firstStill(g: GalleryEntry[]): StillMedia | null {
  return (g.find((e) => !isVideoLink(e)) as StillMedia | undefined) ?? null;
}

export function ItemForm({
  listId: initialListId,
  item: existing,
  categoryId,
  listChoices,
  onClose,
}: {
  listId: string;
  item?: Item;
  categoryId?: string | null;
  listChoices?: string[];
  onClose: () => void;
}) {
  const ed = useEd();
  const [listId, setListId] = useState(initialListId);
  const lw = store.lists[listId];
  const kind: ListKind = lw?.list.kind ?? 'work';
  const [d, setD] = useState<Item>(() => {
    if (existing) return structuredClone(existing);
    // 새 패키지는 예시 등급·행으로 시작한다
    const it: Item = kind === 'package' ? { ...newItem('package'), ...pricingStarter() } : newItem(kind);
    it.categoryIds = categoryId ? [categoryId] : [];
    return it;
  });
  const [err, setErr] = useState('');
  const set = (patch: Partial<Item>) => setD((o) => ({ ...o, ...patch }) as Item);
  const isNew = !existing;
  if (!lw) return null;

  const choices = (listChoices ?? []).filter((id) => store.lists[id]?.list.kind === kind);

  const save = () => {
    let it = d;
    const req = it.kind === 'collab' || it.kind === 'package' ? (it as CollabItem).name : (it as WorkItem).title;
    if (!req?.trim()) return setErr(it.kind === 'collab' || it.kind === 'package' ? '이름을 적어 주세요' : '제목을 적어 주세요');
    if (it.kind === 'package' && !it.tiers.length) return setErr('등급을 하나 이상 넣어 주세요');
    if (it.kind === 'package' && it.tiers.some((t) => !t.name.trim())) return setErr('등급 이름을 모두 적어 주세요');
    if (it.kind === 'work' || it.kind === 'preset') it = { ...it, thumb: firstStill((it as WorkItem).gallery) } as Item;
    if (isNew) store.addItem(listId, it);
    else store.updateItem(listId, it);
    ed.toast(isNew ? `${josa(LIST_KIND_LABEL[kind], '을', '를')} 추가했어요` : '저장했어요');
    onClose();
  };

  const title = `${LIST_KIND_LABEL[kind]} ${isNew ? '추가' : '수정'}`;
  const sub = (
    <>
      {lw.list.name} 목록{isNew ? '에 추가해요' : ''}
      {!isNew && existing && ` · 올린 날 ${existing.createdAt.slice(0, 10).replace(/-/g, '.')}`}
    </>
  );

  let body: ComponentChildren = null;
  switch (d.kind) {
    case 'work':
      body = <WorkFields d={d} set={set} listId={listId} />;
      break;
    case 'preset':
      body = <PresetFields d={d} set={set} listId={listId} />;
      break;
    case 'collab':
      body = <CollabFields d={d} set={set} listId={listId} />;
      break;
    case 'package':
      body = <PackageFields d={d} set={set} listId={listId} />;
      break;
    case 'post':
      body = <PostFields d={d} set={set} listId={listId} />;
      break;
    case 'career':
      body = <CareerFields d={d} set={set} />;
      break;
  }

  return (
    <Dialog
      title={title}
      sub={sub}
      onClose={onClose}
      size={d.kind === 'career' ? 'md' : 'xl'}
      footLeft={err ? <span class="ebad">{err}</span> : null}
      foot={
        <>
          <EBtn kind="secondary" onClick={onClose}>
            취소
          </EBtn>
          <EBtn icon="check" onClick={save}>
            저장
          </EBtn>
        </>
      }
    >
      {isNew && choices.length > 1 && (
        <Field label="넣을 목록">
          <Seg value={listId} onChange={setListId} options={choices.map((id) => ({ value: id, label: store.lists[id].list.name }))} />
        </Field>
      )}
      {body}
      {d.kind !== 'career' && (
        <div class="eform__pub">
          <Toggle
            on={!d.hidden}
            onChange={(v) => set({ hidden: !v })}
            label="공개"
            desc="끄면 사이트에서만 숨겨져요 · 저장소가 공개라서 숨긴 내용도 완전한 비밀은 아니에요"
          />
        </div>
      )}
    </Dialog>
  );
}

type FP<T> = { d: T; set: (p: Partial<Item>) => void; listId: string };

// ---------- 공통: 카테고리 고르기 + 새 카테고리 ----------

/** 카테고리 고르기. multi면 여러 개를 칩으로 켜고 끈다 (협업) */
function CategorySelect({ listId, value, onChange, multi }: { listId: string; value: string[]; onChange: (v: string[]) => void; multi?: boolean }) {
  const lw = store.lists[listId];
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  if (!lw) return null;
  const cats = lw.list.categories;
  // 지워진 카테고리 id는 고르기 화면에서 뺀다
  const live = value.filter((id) => cats.some((c) => c.id === id));
  const add = () => {
    const n = name.trim();
    if (!n) return;
    const c = { id: newId(ID_PREFIX.category), name: n };
    store.saveCategories(listId, [...cats, c], []);
    onChange(multi ? [...live, c.id] : [c.id]);
    setAdding(false);
    setName('');
  };
  const toggle = (id: string) => onChange(live.includes(id) ? live.filter((x) => x !== id) : cats.filter((c) => c.id === id || live.includes(c.id)).map((c) => c.id));
  return (
    <Field label="카테고리" hint={multi ? '여러 개 고를 수 있어요' : undefined}>
      {multi ? (
        <div class="epk__tabs" role="group" aria-label="카테고리">
          {cats.map((c) => (
            <button type="button" class={`echip${live.includes(c.id) ? ' echip--on' : ''}`} aria-pressed={live.includes(c.id)} onClick={() => toggle(c.id)}>
              {live.includes(c.id) && <Icon name="check" size={13} stroke={2.6} />}
              {c.name}
            </button>
          ))}
          {!cats.length && <span class="emuted">아직 카테고리가 없어요.</span>}
        </div>
      ) : (
        <Select value={live[0] ?? ''} onChange={(v) => onChange(v ? [v] : [])} options={[{ value: '', label: '카테고리 없음' }, ...cats.map((c) => ({ value: c.id, label: c.name }))]} />
      )}
      {adding ? (
        <div class="erow2 erow2--fit">
          <Input value={name} onChange={setName} placeholder="새 카테고리 이름" autoFocus onEnter={add} />
          <EBtn kind="secondary" onClick={add}>
            추가
          </EBtn>
        </div>
      ) : (
        <button type="button" class="elink" onClick={() => setAdding(true)}>
          <Icon name="plus" size={14} stroke={2.6} />새 카테고리
        </button>
      )}
    </Field>
  );
}

function Cols({ left, right }: { left: ComponentChildren; right: ComponentChildren }) {
  return (
    <div class="eform">
      <div class="eform__l">{left}</div>
      <div class="eform__r">{right}</div>
    </div>
  );
}

const DATE_HINT = '방문자 화면의 정렬(최신순·오래된순)에 써요';

// ---------- 작품 ----------

function WorkFields({ d, set, listId }: FP<WorkItem>) {
  const isVideoList = store.lists[listId]?.list.thumbRatio === '16:9';
  return (
    <Cols
      left={
        <>
          <Section title="이미지 · 영상" sub="끌어서 순서를 바꿔요 · 첫 번째 이미지가 썸네일">
            <MediaGrid value={d.gallery} onChange={(gallery) => set({ gallery } as Partial<Item>)} videoLinks />
          </Section>
          <Section title="히어로용 짧은 영상" sub="선택 · 히어로 슬라이드 배경에서 재생">
            <ShortVideo value={d.heroVideo} onChange={(heroVideo) => set({ heroVideo } as Partial<Item>)} />
            <Note>15초 · 10MB 이하 MP4만 올릴 수 있어요. 소리 없이 반복돼요.</Note>
          </Section>
          <Note kind="warn">이미지는 올릴 때 자동으로 줄여서 저장돼요(긴 변 2400px). 원본 파일은 따로 보관해 주세요.</Note>
          <Section title="작업물 확인 링크" sub="선택 · 상세 창에 '작업물 확인하기' 버튼이 생기고 새 탭으로 열려요">
            <Input value={d.link} onChange={(link) => set({ link } as Partial<Item>)} placeholder="https://… (예: 사이트, 비핸스, 스토어 페이지)" icon="link" />
          </Section>
        </>
      }
      right={
        <>
          <Field label="제목" req>
            <Input value={d.title} onChange={(title) => set({ title } as Partial<Item>)} placeholder="예: 카페 '온새미로' 브랜드 아이덴티티" autoFocus />
          </Field>
          <div class="erow2">
            <Field label="의뢰자명">
              <Input value={d.client} onChange={(client) => set({ client } as Partial<Item>)} />
            </Field>
            <Field label="작업 날짜" hint={DATE_HINT}>
              <Input type="date" value={d.date} onChange={(date) => set({ date } as Partial<Item>)} />
            </Field>
          </div>
          <div class="erow2">
            <CategorySelect listId={listId} value={d.categoryIds} onChange={(categoryIds) => set({ categoryIds })} />
            <Field label="기업 / 개인">
              <Seg value={d.audience} onChange={(audience) => set({ audience } as Partial<Item>)} options={AUD} />
            </Field>
          </div>
          <div class="erow2">
            <Field label="작업 범위" hint="상세 창의 '작업 범위'와 카드 태그에 쓰여요">
              <Input value={d.scope} onChange={(scope) => set({ scope } as Partial<Item>)} placeholder="예: 로고, 명함, 간판" />
            </Field>
            {(isVideoList || d.duration) && (
              <Field label="영상 길이" hint="카드 오른쪽 아래에 보여요">
                <Input value={d.duration} onChange={(duration) => set({ duration } as Partial<Item>)} placeholder="예: 3:42" />
              </Field>
            )}
          </div>
          <Field label="작업 내용" hint="글자를 골라 위 막대로 꾸며요">
            <RichBox kind="doc" value={d.body} onChange={(body) => set({ body } as Partial<Item>)} />
          </Field>
        </>
      }
    />
  );
}

// ---------- 프리셋 ----------

function PriceRow({ label, v, onChange }: { label: string; v: { price: number | null; url: string }; onChange: (v: { price: number | null; url: string }) => void }) {
  const on = v.price != null;
  return (
    <div class={`eprice${on ? '' : ' eprice--off'}`}>
      <Check on={on} onChange={(c) => onChange({ ...v, price: c ? 0 : null })}>
        {label} 라이선스 판매
      </Check>
      {on && (
        <div class="erow2">
          <Input
            value={v.price ? String(v.price) : ''}
            onChange={(s) => onChange({ ...v, price: Number(s.replace(/[^0-9]/g, '')) || 0 })}
            placeholder="가격 (원)"
            icon="tag"
          />
          <Input value={v.url} onChange={(url) => onChange({ ...v, url })} placeholder="구매 페이지 주소 https://…" icon="link" />
        </div>
      )}
    </div>
  );
}

function PresetFields({ d, set, listId }: FP<PresetItem>) {
  return (
    <Cols
      left={
        <>
          <Section title="이미지" sub="첫 번째가 썸네일 · 미리보기 영상 링크도 넣을 수 있어요">
            <MediaGrid value={d.gallery} onChange={(gallery) => set({ gallery } as Partial<Item>)} videoLinks />
          </Section>
          <Section title="라이선스별 가격 · 구매 링크" sub="판매는 바깥 판매 페이지에서 해요">
            <PriceRow label="개인" v={d.prices.personal} onChange={(personal) => set({ prices: { ...d.prices, personal } } as Partial<Item>)} />
            <PriceRow label="기업" v={d.prices.company} onChange={(company) => set({ prices: { ...d.prices, company } } as Partial<Item>)} />
          </Section>
        </>
      }
      right={
        <>
          <Field label="제목" req>
            <Input value={d.title} onChange={(title) => set({ title } as Partial<Item>)} autoFocus />
          </Field>
          <div class="erow2">
            <CategorySelect listId={listId} value={d.categoryIds} onChange={(categoryIds) => set({ categoryIds })} />
            <Field label="표시">
              <Seg
                value={d.badge || 'none'}
                onChange={(b) => set({ badge: b === 'none' ? '' : b } as Partial<Item>)}
                options={[
                  { value: 'none', label: '없음' },
                  { value: 'NEW', label: 'NEW' },
                  { value: 'BEST', label: 'BEST' },
                ]}
              />
            </Field>
          </div>
          <Field label="프리셋 소개">
            <RichBox kind="doc" value={d.body} onChange={(body) => set({ body } as Partial<Item>)} />
          </Field>
          <div class="erow2">
            <Field label="구성" hint="한 줄에 하나씩">
              <TextArea value={d.includes} onChange={(includes) => set({ includes } as Partial<Item>)} rows={3} />
            </Field>
            <Field label="호환 프로그램" hint="한 줄에 하나씩">
              <TextArea value={d.compat} onChange={(compat) => set({ compat } as Partial<Item>)} rows={3} />
            </Field>
          </div>
          <Field label="라이선스 안내" hint="한 줄에 하나씩">
            <TextArea value={d.license} onChange={(license) => set({ license } as Partial<Item>)} rows={2} />
          </Field>
          <Field label="아래 작은 안내">
            <Input value={d.notice} onChange={(notice) => set({ notice } as Partial<Item>)} />
          </Field>
        </>
      }
    />
  );
}

// ---------- 협업 ----------

function CollabFields({ d, set, listId }: FP<CollabItem>) {
  return (
    <Cols
      left={
        <Section title="원형 이미지" sub="정사각형 이미지가 잘 맞아요">
          <SingleImage value={d.avatar} onChange={(avatar) => set({ avatar } as Partial<Item>)} round />
        </Section>
      }
      right={
        <>
          <Field label="이름" req>
            <Input value={d.name} onChange={(name) => set({ name } as Partial<Item>)} autoFocus />
          </Field>
          <div class="erow2">
            <CategorySelect listId={listId} value={d.categoryIds} onChange={(categoryIds) => set({ categoryIds })} multi />
            <Field label="기업 / 개인">
              <Seg value={d.audience} onChange={(audience) => set({ audience } as Partial<Item>)} options={AUD} />
            </Field>
          </div>
          <Field label="협업 혜택" hint="마우스를 올리면 이름 아래에 보여요">
            <Input value={d.benefit} onChange={(benefit) => set({ benefit } as Partial<Item>)} placeholder="예: Yerin 소개로 오시면 10% 할인" />
          </Field>
          <Field label="작가 · 업체 페이지" hint="누르면 새 탭으로 열려요">
            <Input value={d.url} onChange={(url) => set({ url } as Partial<Item>)} placeholder="https://…" icon="link" />
          </Field>
        </>
      }
    />
  );
}

// ---------- 패키지 ----------

function ListEditor<T>({ items, onChange, render, add, addLabel, max }: { items: T[]; onChange: (v: T[]) => void; render: (it: T, set: (v: T) => void) => ComponentChildren; add: () => T; addLabel: string; max?: number }) {
  const move = (i: number, dlt: number) => {
    const a = [...items];
    const j = i + dlt;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]];
    onChange(a);
  };
  return (
    <div class="elist">
      {items.map((it, i) => (
        <div class="elist__row">
          <div class="elist__main">{render(it, (v) => onChange(items.map((x, j) => (j === i ? v : x))))}</div>
          <div class="elist__acts">
            <EIcon name="chevronUp" label="위로" onClick={() => move(i, -1)} disabled={i === 0} />
            <EIcon name="chevronDown" label="아래로" onClick={() => move(i, 1)} disabled={i === items.length - 1} />
            <EIcon name="trash" label="빼기" danger onClick={() => onChange(items.filter((_, j) => j !== i))} />
          </div>
        </div>
      ))}
      {(!max || items.length < max) && (
        <button type="button" class="elink" onClick={() => onChange([...items, add()])}>
          <Icon name="plus" size={14} stroke={2.6} />
          {addLabel}
        </button>
      )}
    </div>
  );
}

function MemberRow({ m, set }: { m: PackageMember; set: (v: PackageMember) => void }) {
  const collabs = store.listsOfKind(['collab']).flatMap((lw) => lw.items.filter((i) => !i.deletedAt).map((i) => ({ listId: lw.list.id, it: i as CollabItem })));
  const val = m.ref ? `${m.ref.listId}/${m.ref.itemId}` : '';
  return (
    <div class="emember">
      <div class="erow2">
        <Select
          value={val}
          onChange={(v) => {
            if (!v) return set({ ...m, ref: null });
            const [listId, itemId] = v.split('/');
            set({ ...m, ref: { listId, itemId } });
          }}
          options={[{ value: '', label: '직접 입력' }, ...collabs.map((c) => ({ value: `${c.listId}/${c.it.id}`, label: `협업: ${c.it.name}` }))]}
        />
        <Input value={m.role} onChange={(role) => set({ ...m, role })} placeholder="맡은 일 (예: 데뷔 영상 편집)" />
      </div>
      {!m.ref && (
        <div class="emember__custom">
          <SingleImage value={m.avatar} onChange={(avatar) => set({ ...m, avatar })} round label="사진" />
          <div class="erow2">
            <Input value={m.name} onChange={(name) => set({ ...m, name })} placeholder="이름" />
            <Input value={m.url} onChange={(url) => set({ ...m, url })} placeholder="링크 (선택)" icon="link" />
          </div>
        </div>
      )}
    </div>
  );
}

function PackageFields({ d, set, listId }: FP<PackageItem>) {
  const p = (patch: Partial<PackageItem>) => set(patch as Partial<Item>);
  return (
    <>
      <Cols
        left={
          <>
            <div class="erow2">
              <Section title="대표 이미지" sub="표 제목 왼쪽에 작게 보여요">
                <SingleImage value={d.avatar} onChange={(avatar) => p({ avatar })} round />
              </Section>
              <Section title="상세 창 위 배너" sub="가로로 긴 이미지">
                <SingleImage value={d.banner} onChange={(banner) => p({ banner })} wide />
              </Section>
            </div>
            <Section title="참여 작가" sub="협업 목록에서 고르거나 직접 입력">
              <ListEditor
                items={d.members}
                onChange={(members) => p({ members })}
                add={() => ({ ref: null, name: '', avatar: null, url: '', role: '' })}
                addLabel="작가 추가"
                render={(m, s) => <MemberRow m={m} set={s} />}
              />
            </Section>
            <Section title="작업 예시 이미지">
              <MediaGrid value={d.examples} onChange={(examples) => p({ examples })} firstLabel="" />
            </Section>
          </>
        }
        right={
          <>
            <Field label="이름" req>
              <Input class="epk__name" value={d.name} onChange={(name) => p({ name })} autoFocus />
            </Field>
            <Field label="한 줄 소개">
              <Input value={d.summary} onChange={(summary) => p({ summary })} />
            </Field>
            <div class="erow2">
              <CategorySelect listId={listId} value={d.categoryIds} onChange={(categoryIds) => set({ categoryIds })} />
            </div>
            <Section title="작업 과정 · 기간">
              <ListEditor
                items={d.steps}
                onChange={(steps) => p({ steps })}
                add={() => ({ id: newId(ID_PREFIX.step), title: '', duration: '' })}
                addLabel="단계 추가"
                render={(st, s) => (
                  <div class="erow2">
                    <Input value={st.title} onChange={(title) => s({ ...st, title })} placeholder="단계 (예: 시안 작업)" />
                    <Input value={st.duration} onChange={(duration) => s({ ...st, duration })} placeholder="기간 (예: 1주)" />
                  </div>
                )}
              />
              <Input value={d.stepsNote} onChange={(stepsNote) => p({ stepsNote })} placeholder="과정 아래 안내 (선택)" />
            </Section>
            <div class="erow2">
              <Field label="주의사항" hint="한 줄에 하나씩">
                <TextArea value={d.cautions} onChange={(cautions) => p({ cautions })} rows={4} />
              </Field>
              <Field label="환불 규정" hint="한 줄에 하나씩">
                <TextArea value={d.refund} onChange={(refund) => p({ refund })} rows={4} />
              </Field>
            </div>
          </>
        }
      />
      <MenuFields d={d} p={p} />
    </>
  );
}

// ---------- 게시글 ----------

function PostFields({ d, set, listId }: FP<PostItem>) {
  const p = (patch: Partial<PostItem>) => set(patch as Partial<Item>);
  return (
    <Cols
      left={
        <>
          <Section title="대표 이미지" sub="선택 · 목록 카드와 글 위에 보여요">
            <SingleImage value={d.cover} onChange={(cover) => p({ cover })} wide />
          </Section>
          <Toggle on={d.pinned} onChange={(pinned) => p({ pinned })} label="맨 위 고정" desc="목록 맨 위에 '고정'으로 보여요" />
        </>
      }
      right={
        <>
          <Field label="제목" req>
            <Input value={d.title} onChange={(title) => p({ title })} autoFocus />
          </Field>
          <div class="erow2">
            <Field label="날짜">
              <Input type="date" value={d.date} onChange={(date) => p({ date })} />
            </Field>
            <CategorySelect listId={listId} value={d.categoryIds} onChange={(categoryIds) => set({ categoryIds })} />
          </div>
          <Field label="본문">
            <RichBox kind="doc" value={d.body} onChange={(body) => p({ body })} images />
          </Field>
        </>
      }
    />
  );
}

// ---------- 경력 ----------

type DescMode = 'none' | 'short' | 'months' | 'now' | 'custom';
const DESC_SHORT = '단기';
const DESC_NOW = '現';
const MONTHS = Array.from({ length: 36 }, (_, i) => i + 1);

/** 저장된 설명 글자로 고른 방식을 알아낸다 (형식은 글자 하나 그대로) */
function descMode(desc: string): DescMode {
  const v = desc.trim();
  if (!v) return 'none';
  if (v === DESC_SHORT) return 'short';
  if (v === DESC_NOW) return 'now';
  if (/^\d{1,2}개월$/.test(v) && Number(v.slice(0, -2)) >= 1 && Number(v.slice(0, -2)) <= 36) return 'months';
  return 'custom';
}

/** 경력 설명: 없음 · 단기 · N개월 · 現 · 직접 입력 */
function CareerDesc({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [mode, setMode] = useState<DescMode>(() => descMode(value));
  const pick = (m: DescMode) => {
    setMode(m);
    if (m === 'none') onChange('');
    else if (m === 'short') onChange(DESC_SHORT);
    else if (m === 'now') onChange(DESC_NOW);
    else if (m === 'months') onChange(descMode(value) === 'months' ? value.trim() : '1개월');
    else onChange(descMode(value) === 'custom' ? value : '');
  };
  return (
    <Field label="설명" hint="제목 옆에 작은 글씨로 같은 줄에 보여요">
      <Seg
        value={mode}
        onChange={pick}
        options={[
          { value: 'none', label: '없음' },
          { value: 'short', label: DESC_SHORT },
          { value: 'months', label: '개월 수' },
          { value: 'now', label: `${DESC_NOW} (현재)` },
          { value: 'custom', label: '직접 입력' },
        ]}
      />
      {mode === 'months' && (
        <Select value={value.trim()} onChange={onChange} options={MONTHS.map((n) => ({ value: `${n}개월`, label: `${n}개월` }))} />
      )}
      {mode === 'custom' && <Input value={value} onChange={onChange} placeholder="예: 메인 디자이너, 외주" autoFocus />}
    </Field>
  );
}

function CareerFields({ d, set }: { d: CareerItem; set: (p: Partial<Item>) => void }) {
  const p = (patch: Partial<CareerItem>) => set(patch as Partial<Item>);
  return (
    <div class="ecareer">
      <div class="erow2">
        <Field label="년 · 월">
          <Input type="month" value={d.ym} onChange={(ym) => p({ ym })} />
        </Field>
        <Field label="태그" hint="자유 입력 (예: 방송, 브랜딩, 학력)">
          <Input value={d.tag} onChange={(tag) => p({ tag })} />
        </Field>
      </div>
      <Field label="제목" req>
        <Input value={d.title} onChange={(title) => p({ title })} autoFocus />
      </Field>
      <CareerDesc value={d.desc} onChange={(desc) => p({ desc })} />
    </div>
  );
}

export { HrefInput };

// ---------- 가격표 ----------

function swap<T>(a: T[], i: number, j: number): T[] {
  if (j < 0 || j >= a.length) return a;
  const b = [...a];
  [b[i], b[j]] = [b[j], b[i]];
  return b;
}

function MenuFields({ d, p }: { d: PackageItem; p: (patch: Partial<PackageItem>) => void }) {
  const tiers = d.tiers;
  const setTier = (i: number, patch: Partial<PackageTier>) => p({ tiers: tiers.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const setRow = (i: number, r: PackageRow) => p({ rows: d.rows.map((x, j) => (j === i ? r : x)) });
  const dropTier = (id: string) => {
    const next = removeColumn(d, id);
    p({ tiers: next.tiers, rows: next.rows });
  };
  return (
    <div class="epr">
      <Section title="등급" sub={`표의 열 · 최대 ${PRICING_MAX_COLUMNS}개`}>
        <div class="epcols">
          {/* key: 빼기·옮기기 뒤 누른 버튼(포커스)이 엉뚱한 등급에 남지 않게 */}
          {tiers.map((c, i) => (
            <div class="epcol" key={c.id}>
              <div class="epcol__h">
                <strong>등급 {i + 1}</strong>
                <span>
                  <EIcon name="chevronLeft" label="왼쪽으로" onClick={() => p({ tiers: swap(tiers, i, i - 1) })} disabled={i === 0} />
                  <EIcon name="chevronRight" label="오른쪽으로" onClick={() => p({ tiers: swap(tiers, i, i + 1) })} disabled={i === tiers.length - 1} />
                  <EIcon name="trash" label="등급 빼기" danger onClick={() => dropTier(c.id)} />
                </span>
              </div>
              <Input class="epcol__name" value={c.name} onChange={(name) => setTier(i, { name })} placeholder="이름 (예: STANDARD)" maxLength={30} />
              <Input value={c.price} onChange={(price) => setTier(i, { price })} placeholder="가격 (예: 22,000원)" maxLength={28} />
              <Input value={c.note} onChange={(note) => setTier(i, { note })} placeholder="가격 아래 작은 글씨 (예: VAT 별도)" />
              <Input value={c.headline} onChange={(headline) => setTier(i, { headline })} placeholder="설명 첫 줄, 굵게 (예: 배너 디자인)" />
              <TextArea value={c.desc} onChange={(desc) => setTier(i, { desc })} rows={3} placeholder="설명 (줄바꿈 그대로)" />
              <Check on={c.recommended} onChange={(recommended) => setTier(i, { recommended })}>
                추천 표시
              </Check>
            </div>
          ))}
          {tiers.length < PRICING_MAX_COLUMNS && (
            <button
              type="button"
              class="epcol-add"
              onClick={() => p({ tiers: [...tiers, newTier()] })}
            >
              <Icon name="plus" size={18} stroke={2.6} />
              등급 추가
            </button>
          )}
        </div>
        <Field label="설명 행 이름" hint="등급마다 쓴 설명이 이 이름의 행에 보여요. 설명을 모두 비우면 행이 안 보여요">
          <Input value={d.descLabel} onChange={(descLabel) => p({ descLabel })} placeholder="패키지 설명" />
        </Field>
      </Section>
      <Section title="비교 행" sub="✓/— 는 있음·없음, 글자는 쓴 그대로 보여요">
        <div class="eprows">
          <div class="eprow eprow--head" style={{ ['--n' as any]: String(Math.max(1, tiers.length)) }}>
            <span>이름</span>
            <span>종류</span>
            {tiers.map((c, i) => (
              <span key={c.id}>{c.name || `등급 ${i + 1}`}</span>
            ))}
            <span />
          </div>
          {d.rows.map((r, i) => (
            <div class="eprow" key={r.id} style={{ ['--n' as any]: String(Math.max(1, tiers.length)) }}>
              <Input class="eprow__label" value={r.label} onChange={(label) => setRow(i, { ...r, label })} placeholder="예: 작업일" />
              <Seg
                value={r.type}
                onChange={(type) => setRow(i, changeRowType(r, type))}
                options={[
                  { value: 'check', label: '✓/—' },
                  { value: 'text', label: '글자' },
                ]}
              />
              {tiers.map((c) =>
                r.type === 'check' ? (
                  <span class="eprow__check" key={c.id}>
                    <Check on={isChecked(r.cells[c.id])} onChange={(on) => setRow(i, { ...r, cells: { ...r.cells, [c.id]: on ? '1' : '' } })}>
                      <span class="sr">{c.name}</span>
                    </Check>
                  </span>
                ) : (
                  <TextArea key={c.id} value={r.cells[c.id] ?? ''} onChange={(v) => setRow(i, { ...r, cells: { ...r.cells, [c.id]: v } })} rows={1} placeholder={c.name} />
                ),
              )}
              <span class="eprow__acts">
                <EIcon name="chevronUp" label="위로" onClick={() => p({ rows: swap(d.rows, i, i - 1) })} disabled={i === 0} />
                <EIcon name="chevronDown" label="아래로" onClick={() => p({ rows: swap(d.rows, i, i + 1) })} disabled={i === d.rows.length - 1} />
                <EIcon name="trash" label="행 빼기" danger onClick={() => p({ rows: d.rows.filter((_, j) => j !== i) })} />
              </span>
            </div>
          ))}
        </div>
        <button type="button" class="elink" onClick={() => p({ rows: [...d.rows, { id: newId(ID_PREFIX.pricingRow), label: '', type: 'text', cells: {} }] })}>
          <Icon name="plus" size={14} stroke={2.6} />
          행 추가
        </button>
      </Section>
      <div class="erow2">
        <Field label="버튼 글자">
          <Input value={d.buttonLabel} onChange={(buttonLabel) => p({ buttonLabel })} placeholder="구매하기" maxLength={20} />
        </Field>
        <Toggle on={d.applyOpen} onChange={(applyOpen) => p({ applyOpen })} label="신청 받기" desc="끄면 버튼이 '지금은 신청을 받지 않아요'로 바뀌어요" />
      </div>
    </div>
  );
}
