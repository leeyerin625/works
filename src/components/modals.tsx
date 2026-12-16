/** 상세 창: 작품, 프리셋, 협업, 패키지(+신청), 게시글, 이미지만 크게 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { CollabItem, GalleryEntry, Item, List, PackageItem, PackageTier, PostItem, PresetItem, WorkItem } from '../shared/types';
import { isVideoLink, mediaUrl, videoEmbedUrl, videoThumbUrl } from '../shared/media';
import { fmtDate, fmtPrice } from '../shared/format';
import { linkLabel, outUrl, safeUrl } from '../shared/href';
import { findItemById } from '../shared/content';
import type { Selected } from '../shared/select';
import { AUD_LABEL, CatTags, catNames } from './cards';
import { Btn, IconBtn, Img, Segmented, Tag } from './ui';
import { Icon } from './Icon';
import { Lines } from './rich';
import { RichDocView } from './richtext';
import { isEmptyDoc } from '../shared/rich';
import { ApplyForm } from './apply';
import { PricingTable } from './pricing';
import { pricingApplyTarget } from '../shared/pricing';
import { resolveRef } from '../shared/select';

// ---------- 창 껍데기 ----------

// 창이 겹치면 Esc는 가장 나중에 연 창만 닫는다 (예: 패키지 상세 창 위의 신청서)
const escStack: { current: () => void }[] = [];
function onEscKey(e: KeyboardEvent) {
  if (e.key === 'Escape') escStack[escStack.length - 1]?.current();
}
export function useEscape(onClose: () => void) {
  const ref = useRef(onClose);
  ref.current = onClose;
  useEffect(() => {
    if (!escStack.length) window.addEventListener('keydown', onEscKey);
    escStack.push(ref);
    return () => {
      escStack.splice(escStack.indexOf(ref), 1);
      if (!escStack.length) window.removeEventListener('keydown', onEscKey);
    };
  }, []);
}

export function Modal({
  kind,
  label,
  onClose,
  children,
  closeBtn = true,
}: {
  kind: string;
  label: string;
  onClose: () => void;
  children: ComponentChildren;
  closeBtn?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEscape(onClose);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    document.documentElement.classList.add('locked');
    return () => {
      document.documentElement.classList.remove('locked');
      prev?.focus?.();
    };
  }, []);
  return (
    <div class={`mwrap mwrap--${kind}`} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class={`modal modal--${kind}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} ref={ref}>
        {closeBtn && <IconBtn name="x" label="닫기" onClick={onClose} size={40} class="modal__x" />}
        {children}
      </div>
    </div>
  );
}

// ---------- 갤러리 (왼쪽 큰 화면 + 아래 썸네일) ----------

export function Gallery({ entries, title }: { entries: GalleryEntry[]; title: string }) {
  const { mediaBase } = useSite();
  const [i, setI] = useState(0);
  const cur = entries[Math.min(i, entries.length - 1)];
  useEffect(() => setI(0), [entries]);
  return (
    <div class="gal">
      <div class="gal__main">
        {!cur ? (
          <div class="ph" />
        ) : isVideoLink(cur) ? (
          // key: 같은 iframe의 주소만 바꾸면 브라우저 방문 기록이 한 칸씩 쌓여, 이전·다음 뒤 '닫기'(뒤로 가기)를 여러 번 눌러야 했다.
          // 주소가 바뀔 때마다 새 iframe을 만들면 기록이 쌓이지 않는다.
          <iframe
            key={videoEmbedUrl(cur, false)}
            src={videoEmbedUrl(cur, false)}
            title={title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            loading="lazy"
          />
        ) : (
          <img src={mediaUrl(mediaBase, cur, 'full')} alt={cur.alt || title} decoding="async" />
        )}
        {entries.length > 1 && (
          <span class="gal__n">
            <Icon name="image" size={14} />
            {i + 1} / {entries.length}
          </span>
        )}
      </div>
      {entries.length > 1 && (
        <div class="gal__th" role="tablist" aria-label="이미지 고르기">
          {entries.map((e, k) => (
            <button
              type="button"
              role="tab"
              aria-selected={k === i}
              class={k === i ? 'on' : ''}
              onClick={() => setI(k)}
              aria-label={`${k + 1}번째 보기`}
            >
              <img src={isVideoLink(e) ? videoThumbUrl(mediaBase, e) : mediaUrl(mediaBase, e, 'thumb')} alt="" loading="lazy" />
              {isVideoLink(e) && (
                <span class="playdot playdot--sm">
                  <Icon name="play" size={12} fill stroke={1.5} />
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- 작품 ----------

function PrevNext({ scope, id, label }: { scope: string[]; id: string; label: string }) {
  const { ui } = useSite();
  const i = scope.indexOf(id);
  if (i < 0 || scope.length < 2) return <div />;
  const prev = scope[i - 1];
  const next = scope[i + 1];
  return (
    <div class="pn">
      <Btn kind="text" iconLeft="arrowLeft" onClick={() => prev && ui.openItem(prev, scope)} disabled={!prev}>
        이전 {label}
      </Btn>
      <Btn kind="text" iconRight="arrowRight" onClick={() => next && ui.openItem(next, scope)} disabled={!next}>
        다음 {label}
      </Btn>
    </div>
  );
}

function WorkDetail({ list, item, scope }: { list: List; item: WorkItem; scope: string[] }) {
  const entries: GalleryEntry[] = item.gallery.length ? item.gallery : item.thumb ? [item.thumb] : [];
  const meta: [string, string][] = [
    ['의뢰자', item.client],
    ['작업일', fmtDate(item.date)],
    ['카테고리', [...catNames(list, item.categoryIds), AUD_LABEL[item.audience]].filter(Boolean).join(' · ')],
    ['작업 범위', item.scope],
  ];
  return (
    <div class="wd">
      <div class="wd__media">
        <Gallery entries={entries} title={item.title} />
      </div>
      <div class="wd__info">
        <div class="tags">
          <CatTags list={list} ids={item.categoryIds} />
          <Tag label={AUD_LABEL[item.audience]} />
        </div>
        <h2 class="wd__t">{item.title}</h2>
        <dl class="dl">
          {meta
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </>
            ))}
        </dl>
        {item.link.trim() && (
          <div class="wd__link">
            <Btn kind="secondary" iconRight="arrowUpRight" href={item.link.trim()}>
              작업물 확인하기
            </Btn>
          </div>
        )}
        {!isEmptyDoc(item.body) && (
          <>
            <hr />
            <div class="wd__body">
              <RichDocView v={item.body} />
            </div>
          </>
        )}
        <div class="wd__nav">
          <PrevNext scope={scope} id={item.id} label="작업" />
        </div>
      </div>
    </div>
  );
}

// ---------- 프리셋 ----------

function PresetDetail({ list, item, onClose }: { list: List; item: PresetItem; onClose: () => void }) {
  const licenses = (['personal', 'company'] as const).filter((k) => item.prices[k].price != null);
  const [lic, setLic] = useState<'personal' | 'company'>(licenses[0] ?? 'personal');
  const price = item.prices[lic];
  const entries: GalleryEntry[] = item.gallery.length ? item.gallery : item.thumb ? [item.thumb] : [];
  const compat = item.compat.split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
  return (
    <div class="pd">
      <div class="pd__top">
        <div class="pd__title">
          <div class="tags">
            <CatTags list={list} ids={item.categoryIds} />
            {item.badge && <Tag label={item.badge} />}
          </div>
          <h2>{item.title}</h2>
        </div>
        <div class="pd__buy">
          <strong class="pd__price">{fmtPrice(price.price) || '가격 문의'}</strong>
          {licenses.length > 1 && (
            <Segmented
              label="라이선스"
              items={licenses.map((k) => ({ value: k, label: AUD_LABEL[k] }))}
              value={lic}
              onChange={setLic}
            />
          )}
          {licenses.length === 1 && <span class="tag">{AUD_LABEL[licenses[0]]}용</span>}
          <Btn
            iconLeft="cart"
            onClick={() => price.url && window.open(safeUrl(price.url), '_blank', 'noopener')}
            disabled={!price.url}
            title={price.url ? '판매 페이지가 새 탭으로 열려요' : '판매 링크가 아직 없어요'}
          >
            구매하기
          </Btn>
          <IconBtn name="x" label="닫기" onClick={onClose} size={40} class="pd__x" />
        </div>
      </div>
      <div class="pd__body">
        <div class="pd__media">
          <Gallery entries={entries} title={item.title} />
        </div>
        <div class="pd__info">
          {licenses.length > 1 && (
            <div class="pd__licm">
              <Segmented
                label="라이선스"
                items={licenses.map((k) => ({ value: k, label: `${AUD_LABEL[k]}용` }))}
                value={lic}
                onChange={setLic}
              />
            </div>
          )}
          {!isEmptyDoc(item.body) && (
            <section>
              <h3>프리셋 소개</h3>
              <RichDocView v={item.body} />
            </section>
          )}
          {item.includes && (
            <section>
              <h3>구성</h3>
              <Lines text={item.includes} />
            </section>
          )}
          {compat.length > 0 && (
            <section>
              <h3>호환 프로그램</h3>
              <div class="tags">
                {compat.map((c) => (
                  <Tag label={c} />
                ))}
              </div>
            </section>
          )}
          {item.license && (
            <section>
              <h3>라이선스</h3>
              <Lines text={item.license} />
            </section>
          )}
          {item.notice && (
            <p class="notice notice--soft">
              <Icon name="info" size={16} stroke={2} />
              <span>{item.notice}</span>
            </p>
          )}
        </div>
      </div>
      <div class="mbar">
        <div>
          <small>{licenses.length ? `${AUD_LABEL[lic]}용` : ''}</small>
          <strong>{fmtPrice(price.price) || '가격 문의'}</strong>
        </div>
        <Btn iconLeft="cart" size="lg" onClick={() => price.url && window.open(safeUrl(price.url), '_blank', 'noopener')} disabled={!price.url}>
          구매하기
        </Btn>
      </div>
    </div>
  );
}

// ---------- 패키지 ----------

/**
 * 패키지 내용: 작업 예시 · 참여 작가 · 구성 및 가격(표) · 작업 과정 · 주의사항/환불.
 * 상세 창과 메뉴판 목록 블록('내용 모두 펼치기')이 함께 쓴다.
 * onBuy가 없으면(상세 창) 표의 버튼이 이 안에서 신청서를 연다.
 */
export function PackageView({
  list,
  item,
  inline = false,
  onBuy,
}: {
  list: List;
  item: PackageItem;
  /** 페이지 안에 펼쳐 보일 때: 큰 배너·머리 대신 작은 머리, 제목 단계 하나 아래 */
  inline?: boolean;
  onBuy?: (tier: PackageTier | null) => void;
}) {
  const { data, mediaBase, ui } = useSite();
  const [applying, setApplying] = useState<PackageTier | null | false>(false);
  const examples = item.examples;
  const email = data.site.contacts.find((c) => c.type === 'email')?.value ?? '';
  const H = inline ? 'h4' : 'h3';
  return (
    <div class={`kd${inline ? ' kd--inline' : ''}`}>
      {inline ? (
        <>
          {item.banner && (
            <div class="kd__ibanner">
              <Img media={item.banner} size="full" alt="" />
            </div>
          )}
          <div class="ptab__h kd__ihead">
            {item.avatar && (
              <span class="ptab__av">
                <Img media={item.avatar} alt="" />
              </span>
            )}
            <div class="ptab__ht">
              <h3 class="ptab__t">{item.name}</h3>
              {item.summary && <p class="ptab__s">{item.summary}</p>}
            </div>
          </div>
        </>
      ) : (
        <>
          <div class="kd__banner">
            {item.banner || item.avatar ? <Img media={item.banner ?? item.avatar} size="full" alt="" /> : <div class="ph" />}
            <span class="kd__fade" />
          </div>
          <div class="kd__head">
            <span class="badge badge--static">PACKAGE</span>
            <h2>{item.name}</h2>
            {item.summary && <p>{item.summary}</p>}
          </div>
        </>
      )}
      {/* 작업 예시는 제목 바로 아래, 구성표보다 먼저 보인다 */}
      {examples.length > 0 && (
        <section class="kd__sec">
          <H class="kd__st">작업 예시</H>
          <div class="kd__ex">
            {examples.map((e, i) => (
              <button
                type="button"
                onClick={() =>
                  ui.openLightbox(
                    examples.map((x) => ({ list, item: { ...item, gallery: [x] } as unknown as Item })),
                    i,
                  )
                }
                aria-label={`작업 예시 ${i + 1} 크게 보기`}
              >
                <img src={isVideoLink(e) ? videoThumbUrl(mediaBase, e) : mediaUrl(mediaBase, e, 'thumb')} alt="" loading="lazy" />
                {isVideoLink(e) && (
                  <span class="playdot">
                    <Icon name="play" size={18} fill stroke={1.5} />
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>
      )}
      {item.members.length > 0 && (
        <section class="kd__sec">
          <H class="kd__st">참여 작가 · 업체</H>
          <div class="kd__members">
            {item.members.map((m) => {
              const ref = m.ref ? resolveRef(data.lists, m.ref) : null;
              const c = ref?.item.kind === 'collab' ? ref.item : null;
              const name = c?.name || m.name;
              const avatar = c?.avatar ?? m.avatar;
              const url = outUrl(m.url || c?.links.find((l) => l.url.trim())?.url || '');
              const inner = (
                <>
                  <span class="mcard__av">
                    <Img media={avatar} alt="" />
                  </span>
                  <span class="mcard__tx">
                    <strong>{name}</strong>
                    <span>{m.role}</span>
                  </span>
                  {url && <Icon name="arrowUpRight" size={18} stroke={2} />}
                </>
              );
              return url ? (
                <a class="mcard" href={safeUrl(url)} target="_blank" rel="noopener noreferrer">
                  {inner}
                </a>
              ) : (
                <div class="mcard">{inner}</div>
              );
            })}
          </div>
        </section>
      )}
      <section class="kd__sec">
        <H class="kd__st">패키지 구성 및 가격</H>
        <div class="kd__menu">
          <PricingTable item={item} head={false} onBuy={(t) => (onBuy ? onBuy(t) : setApplying(t))} />
        </div>
        {email && (
          <a class="kd__ask" href={`mailto:${email}?subject=${encodeURIComponent(`[패키지 문의] ${item.name}`)}`}>
            메일로 문의하기
          </a>
        )}
      </section>
      {item.steps.length > 0 && (
        <section class="kd__sec">
          <H class="kd__st">작업 과정 및 기간</H>
          <ol class="kd__steps">
            {item.steps.map((s, i) => (
              <li>
                <b>{String(i + 1).padStart(2, '0')}</b>
                <strong>{s.title}</strong>
                {s.duration && (
                  <span>
                    <Icon name="clock" size={14} stroke={2} />
                    {s.duration}
                  </span>
                )}
              </li>
            ))}
          </ol>
          {item.stepsNote && <p class="kd__note">{item.stepsNote}</p>}
        </section>
      )}
      {(item.cautions || item.refund) && (
        <section class="kd__sec kd__notices">
          {item.cautions && (
            <div class="ncard">
              <h4>
                <Icon name="alert" size={18} stroke={2} />
                주의사항
              </h4>
              <Lines text={item.cautions} />
            </div>
          )}
          {item.refund && (
            <div class="ncard">
              <h4>
                <Icon name="info" size={18} stroke={2} />
                환불 규정
              </h4>
              <Lines text={item.refund} />
            </div>
          )}
        </section>
      )}
      {!onBuy && applying !== false && <ApplyForm target={pricingApplyTarget(item, applying)} onClose={() => setApplying(false)} />}
    </div>
  );
}

// ---------- 협업 ----------

/** 협업 작가·업체: 원형 이미지 · 이름 · 카테고리 · 협업 혜택 · 연결한 페이지들 */
function CollabDetail({ list, item }: { list: List; item: CollabItem }) {
  const sub = [...catNames(list, item.categoryIds), AUD_LABEL[item.audience]].filter(Boolean).join(' · ');
  const links = item.links.filter((l) => outUrl(l.url));
  return (
    <div class="cd">
      <div class="cd__head">
        <span class="cd__av">
          <Img media={item.avatar} alt="" size="full" />
        </span>
        <h2>{item.name}</h2>
        {sub && <p class="cd__sub">{sub}</p>}
      </div>
      {item.benefit.trim() && (
        <div class="cd__bn">
          <span class="cd__bnh">
            <Icon name="percent" size={16} stroke={2.2} />
            협업 혜택
          </span>
          <Lines text={item.benefit} />
        </div>
      )}
      {links.length > 0 ? (
        <ul class="cd__links" aria-label="연결된 페이지">
          {links.map((l) => (
            <li>
              <a class="cd__link" href={safeUrl(outUrl(l.url))} target="_blank" rel="noopener noreferrer">
                <span class="cd__lt">
                  <strong>{linkLabel(l.label, l.url)}</strong>
                  <span>{l.url.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '')}</span>
                </span>
                <Icon name="arrowUpRight" size={18} stroke={2} />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p class="cd__none">연결된 페이지가 아직 없어요.</p>
      )}
    </div>
  );
}

// ---------- 게시글 ----------

function PostDetail({ list, item, scope }: { list: List; item: PostItem; scope: string[] }) {
  return (
    <article class="nd">
      {item.cover && (
        <div class="nd__cover">
          <Img media={item.cover} size="full" alt="" />
        </div>
      )}
      <div class="nd__in">
        <div class="tags">
          <CatTags list={list} ids={item.categoryIds} />
          {item.pinned && <Tag label="고정" />}
        </div>
        <h2>{item.title}</h2>
        <p class="nd__d">{fmtDate(item.date)}</p>
        <hr />
        <RichDocView v={item.body} />
        <PrevNext scope={scope} id={item.id} label="글" />
      </div>
    </article>
  );
}

// ---------- 상세 창 고르기 ----------

export function ItemModal({ itemId, scope, onClose }: { itemId: string; scope: string[]; onClose: () => void }) {
  const { data } = useSite();
  const found = findItemById(data, itemId);
  useEffect(() => {
    if (!found) onClose();
  }, [found]);
  if (!found) return null;
  const { list, item } = found;
  const sc = scope.length ? scope : data.lists[list.id].items.map((i) => i.id);
  switch (item.kind) {
    case 'work':
      return (
        <Modal kind="work" label={item.title} onClose={onClose}>
          <WorkDetail list={list} item={item} scope={sc} />
        </Modal>
      );
    case 'preset':
      return (
        <Modal kind="preset" label={item.title} onClose={onClose} closeBtn={false}>
          <PresetDetail list={list} item={item} onClose={onClose} />
        </Modal>
      );
    case 'package':
      return (
        <Modal kind="package" label={item.name} onClose={onClose}>
          <PackageView list={list} item={item} />
        </Modal>
      );
    case 'collab':
      return (
        <Modal kind="collab" label={item.name} onClose={onClose}>
          <CollabDetail list={list} item={item} />
        </Modal>
      );
    case 'post':
      return (
        <Modal kind="post" label={item.title} onClose={onClose}>
          <PostDetail list={list} item={item} scope={sc} />
        </Modal>
      );
    default:
      return null;
  }
}

// ---------- 이미지만 크게 ----------

export function Lightbox({ entries, index, onClose }: { entries: Selected[]; index: number; onClose: () => void }) {
  const { mediaBase } = useSite();
  const [i, setI] = useState(index);
  const n = entries.length;
  const cur = entries[i]?.item as WorkItem | undefined;
  const media: GalleryEntry | null = cur ? cur.gallery[0] ?? cur.thumb ?? null : null;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setI((v) => (v - 1 + n) % n);
      if (e.key === 'ArrowRight') setI((v) => (v + 1) % n);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [n]);
  return (
    <Modal kind="lightbox" label="이미지 크게 보기" onClose={onClose}>
      <div class="lbx" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {media && isVideoLink(media) ? (
          <iframe
            key={videoEmbedUrl(media)}
            src={videoEmbedUrl(media)}
            title={cur?.title ?? ''}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : media ? (
          <img src={mediaUrl(mediaBase, media, 'full')} alt={cur?.title ?? ''} />
        ) : null}
        {n > 1 && (
          <>
            <IconBtn name="chevronLeft" label="이전 이미지" size={56} class="lbx__p" onClick={() => setI((v) => (v - 1 + n) % n)} />
            <IconBtn name="chevronRight" label="다음 이미지" size={56} class="lbx__n" onClick={() => setI((v) => (v + 1) % n)} />
            <span class="lbx__c">
              {i + 1} / {n}
            </span>
          </>
        )}
      </div>
    </Modal>
  );
}
