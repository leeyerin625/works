/** 페이지 제목, 배너, 글+이미지, 바로가기 버튼, 연락처 */
import { useSite } from '../app/ctx';
import type {
  BannerBlock,
  Block,
  ContactBlock,
  ContactEntry,
  PageTitleBlock,
  ShortcutsBlock,
  TextImageBlock,
  WorkItem,
} from '../shared/types';
import { latestUpdate, selectItems } from '../shared/select';
import { fmtDate } from '../shared/format';
import { coverOf } from '../shared/media';
import { safeUrl } from '../shared/href';
import { BlockHeadView, useHeadSetter } from '../components/listing';
import { A, Btn, Img, Txt } from '../components/ui';
import { CONTACT_ICON, Icon } from '../components/Icon';

function propSetter<B extends Block>(block: B) {
  const { edit } = useSite();
  return (key: string) =>
    edit
      ? (v: string) => edit.updateBlock(block.id, (b) => ({ ...b, props: { ...(b.props as object), [key]: v } }) as unknown as Block)
      : null;
}

// ---------- 페이지 제목 ----------

export function PageTitle({ block }: { block: PageTitleBlock }) {
  const { data } = useSite();
  const set = useHeadSetter(block);
  const last = latestUpdate(data.lists, block.props.listIds);
  return (
    <div class="ptitle">
      <Txt v={block.head.eyebrow ?? ''} set={set('eyebrow')} class="eyebrow" placeholder="영문 작은 제목" plain />
      <Txt v={block.head.title ?? ''} set={set('title')} as="h1" class="ptitle__t" placeholder="큰 제목" plain />
      <Txt v={block.head.desc ?? ''} set={set('desc')} as="p" class="ptitle__d" placeholder="설명 한 줄 (선택)" />
      {last && (
        <p class="ptitle__u">
          <Icon name="clock" size={14} stroke={2} />
          최근 업데이트 {fmtDate(last)}
        </p>
      )}
    </div>
  );
}

// ---------- 배너 ----------

export function Banner({ block }: { block: BannerBlock }) {
  const p = block.props;
  const setP = propSetter(block);
  const set = useHeadSetter(block);
  return (
    <div class={`banner banner--${block.variant}`}>
      <div class="banner__bg">{p.image ? <Img media={p.image} size="full" /> : <div class="banner__ph" />}</div>
      <div class="banner__in">
        <Txt v={block.head.eyebrow ?? ''} set={set('eyebrow')} class="eyebrow" placeholder="영문 작은 제목" plain />
        <Txt v={block.head.title ?? ''} set={set('title')} as="h2" class="banner__t" placeholder="배너 제목" multiline />
        <Txt v={p.text} set={setP('text')} as="p" class="banner__d" placeholder="문구" multiline />
        {p.button?.label && (
          <Btn iconRight="arrowRight" href={p.button.href}>
            {p.button.label}
          </Btn>
        )}
      </div>
    </div>
  );
}

// ---------- 글 + 이미지 ----------

export function TextImage({ block }: { block: TextImageBlock }) {
  const p = block.props;
  const setP = propSetter(block);
  const set = useHeadSetter(block);
  const { edit } = useSite();
  const withImg = block.variant !== 'textOnly';
  return (
    <div class={`ti ti--${block.variant}`}>
      {withImg && (
        <div class="ti__img">
          <span class="ti__glow" aria-hidden="true" />
          <Img media={p.image} size="full" alt={block.head.title ?? ''} />
        </div>
      )}
      <div class="ti__txt">
        <Txt v={block.head.eyebrow ?? ''} set={set('eyebrow')} class="eyebrow" placeholder="영문 작은 제목" plain />
        <Txt v={block.head.title ?? ''} set={set('title')} as="h2" class="ti__t" placeholder="제목" multiline />
        <Txt v={p.subtitle} set={setP('subtitle')} as="p" class="ti__sub" placeholder="소제목" plain />
        {(p.subtitle || p.body) && <hr class="ti__hr" />}
        <Txt v={p.body} set={setP('body')} as="p" class="ti__body" placeholder="내용 (**강조**)" multiline />
        <Txt v={p.note} set={setP('note')} as="p" class="ti__note" placeholder="작은 글씨 내용" multiline />
        {(p.caution || edit) && (
          <p class="notice">
            <Icon name="info" size={16} stroke={2} />
            <Txt v={p.caution} set={setP('caution')} placeholder="작은 주의 문구" plain />
          </p>
        )}
      </div>
    </div>
  );
}

// ---------- 바로가기 버튼 ----------

export function Shortcuts({ block }: { block: ShortcutsBlock }) {
  const { data, mediaBase, edit } = useSite();
  const btns = block.props.buttons;
  const setBtn = (id: string, key: 'eyebrow' | 'label' | 'desc') =>
    edit
      ? (v: string) =>
          edit.updateBlock(block.id, (b) => {
            const bb = b as ShortcutsBlock;
            return { ...bb, props: { buttons: bb.props.buttons.map((x) => (x.id === id ? { ...x, [key]: v } : x)) } };
          })
      : null;
  if (block.variant === 'buttons') {
    return (
      <div class="scb">
        <BlockHeadView block={block} />
        <div class="scb__row">
          {btns.map((b) => (
            <A href={b.href} class="scbtn">
              <span>
                <Txt v={b.label} set={setBtn(b.id, 'label')} as="strong" placeholder="버튼 글자" plain />
                <Txt v={b.desc} set={setBtn(b.id, 'desc')} placeholder="설명" plain />
              </span>
              <Icon name="arrowRight" size={20} stroke={2.2} />
            </A>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div class="sc">
      <BlockHeadView block={block} />
      <div class="sc__grid" style={{ ['--n' as any]: String(Math.max(1, btns.length)) }}>
        {btns.map((b) => {
          // 배경: 지정한 이미지 → 연결한 목록의 최신 썸네일 3개
          const thumbs = b.image
            ? []
            : b.listId
              ? selectItems(data.lists, { source: { mode: 'auto', listIds: [b.listId], categoryId: null, sort: 'new' } })
                  .slice(0, 3)
                  .map((e) => coverOf(mediaBase, (e.item as WorkItem).thumb, (e.item as WorkItem).gallery))
                  .filter(Boolean)
              : [];
          return (
            <A href={b.href} class="tile">
              <span class="tile__vis" aria-hidden="true">
                {b.image ? (
                  <Img media={b.image} size="full" />
                ) : thumbs.length ? (
                  thumbs.map((u, i) => <img class={`tile__th tile__th--${i}`} src={u} alt="" loading="lazy" />)
                ) : (
                  <span class="tile__deco" />
                )}
              </span>
              <span class="tile__fade" aria-hidden="true" />
              <span class="tile__tx">
                <Txt v={b.eyebrow} set={setBtn(b.id, 'eyebrow')} class="eyebrow" placeholder="영문 작은 제목" plain />
                <Txt v={b.label} set={setBtn(b.id, 'label')} as="strong" class="tile__t" placeholder="버튼 글자" plain />
                <Txt v={b.desc} set={setBtn(b.id, 'desc')} class="tile__d" placeholder="설명" plain />
              </span>
              <span class="tile__go" aria-hidden="true">
                <Icon name="arrowRight" size={24} stroke={2.2} />
              </span>
            </A>
          );
        })}
      </div>
    </div>
  );
}

// ---------- 연락처 ----------

export function contactAction(c: ContactEntry): { label: string; icon: 'copy' | 'arrowUpRight' } {
  if (c.type === 'email' && !c.url) return { label: '클릭하여 복사', icon: 'copy' };
  const labels: Record<string, string> = { discord: '프로필 열기', youtube: '채널 보기', x: '열기', instagram: '열기', email: '메일 쓰기' };
  return { label: labels[c.type] ?? '열기', icon: 'arrowUpRight' };
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function useContacts(ids: string[]): ContactEntry[] {
  const { data } = useSite();
  const all = data.site.contacts.filter((c) => c.value);
  if (!ids.length) return all;
  return ids.map((id) => all.find((c) => c.id === id)).filter((c): c is ContactEntry => !!c);
}

export function ContactLink({
  c,
  class: cls,
  children,
}: {
  c: ContactEntry;
  class: string;
  children: preact.ComponentChildren;
}) {
  const { ui, edit } = useSite();
  if (c.type === 'email' && !c.url) {
    return (
      <button
        type="button"
        class={cls}
        onClick={async () => {
          if (edit) return;
          const ok = await copyText(c.value);
          ui.toast(ok ? '이메일 주소가 복사되었습니다' : '복사하지 못했어요. 주소를 길게 눌러 복사해 주세요');
        }}
      >
        {children}
      </button>
    );
  }
  const url = c.url || (c.type === 'email' ? `mailto:${c.value}` : '');
  return (
    <a class={cls} href={safeUrl(url)} target={url.startsWith('mailto:') ? undefined : '_blank'} rel="noopener noreferrer">
      {children}
    </a>
  );
}

export function Contact({ block }: { block: ContactBlock }) {
  const contacts = useContacts(block.props.contactIds);
  const set = useHeadSetter(block);
  if (block.variant === 'panel') {
    return (
      <div class="cpanel">
        <span class="cpanel__glow" aria-hidden="true" />
        <div class="cpanel__l">
          <Txt v={block.head.eyebrow ?? ''} set={set('eyebrow')} class="eyebrow" placeholder="영문 작은 제목" plain />
          <Txt v={block.head.title ?? ''} set={set('title')} as="h2" class="cpanel__t" placeholder="제목" multiline />
          <Txt v={block.head.desc ?? ''} set={set('desc')} as="p" class="cpanel__d" placeholder="설명" />
        </div>
        <div class="cpanel__rows">
          {contacts.map((c) => {
            const a = contactAction(c);
            return (
              <ContactLink c={c} class="crow2">
                <span class="cic">
                  <Icon name={CONTACT_ICON[c.type] ?? 'link'} size={20} />
                </span>
                <span class="crow2__tx">
                  <small>{c.label}</small>
                  <strong>{c.value}</strong>
                </span>
                <span class="act">
                  {a.icon === 'copy' ? '복사' : '열기'}
                  <Icon name={a.icon} size={15} stroke={2} />
                </span>
              </ContactLink>
            );
          })}
        </div>
      </div>
    );
  }
  return (
    <div class="ccards">
      <BlockHeadView block={block} />
      <div class="ccards__grid">
        {contacts.map((c) => {
          const a = contactAction(c);
          return (
            <ContactLink c={c} class="ccard">
              <span class="cic cic--lg">
                <Icon name={CONTACT_ICON[c.type] ?? 'link'} size={24} />
              </span>
              <span class="act">
                {a.label}
                <Icon name={a.icon} size={15} stroke={2} />
              </span>
              <small>{c.label}</small>
              <strong>{c.value}</strong>
            </ContactLink>
          );
        })}
      </div>
    </div>
  );
}
