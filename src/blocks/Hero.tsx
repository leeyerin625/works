import { useEffect, useRef, useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { HeroBlock, RichLine, WorkItem } from '../shared/types';
import { resolveRef } from '../shared/select';
import { coverMedia, coverOf, isVideoLink, isYtHiRes, mediaUrl, ytThumbFallback } from '../shared/media';
import { catNames } from '../components/cards';
import { CautionView } from '../components/listing';
import { Btn, IconBtn } from '../components/ui';
import { RTxt } from '../components/richtext';

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 대표작 큰 그림. YouTube 큰 썸네일이 없는 영상이면 목록용 썸네일로 바꾼다 */
function HeroImg({ src, alt, eager }: { src: string; alt: string; eager: boolean }) {
  const ref = useRef<HTMLImageElement>(null);
  // 미리 만든 HTML의 그림은 화면이 붙기 전에 이미 읽혔을 수 있다
  useEffect(() => {
    if (ref.current) ytThumbFallback(ref.current);
  }, [src]);
  return (
    <img
      ref={ref}
      class={isYtHiRes(src) ? 'hero__yt' : undefined}
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onLoad={(e) => ytThumbFallback(e.currentTarget)}
      onError={(e) => ytThumbFallback(e.currentTarget, true)}
    />
  );
}

/** 히어로 슬라이드: 왼쪽 글, 오른쪽 대표작(잘리지 않게 원본 비율) + 같은 대표작을 흐리게 깐 배경 */
export function Hero({ block }: { block: HeroBlock }) {
  const { data, mediaBase, edit, ui } = useSite();
  const p = block.props;
  const slides = p.slides
    .map((r) => resolveRef(data.lists, r))
    .filter((s): s is NonNullable<typeof s> => !!s && s.item.kind === 'work' && (!s.item.hidden || !!edit) && !s.item.deletedAt);
  const [idx, setIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [tick, setTick] = useState(0);
  const n = slides.length;
  const cur = n ? slides[idx % n] : null;
  const timer = useRef<number>();

  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) setPaused(true);
  }, []);
  useEffect(() => {
    if (n < 2 || paused) return;
    const ms = Math.max(3, p.interval || 6) * 1000;
    timer.current = window.setTimeout(() => setIdx((i) => (i + 1) % n), ms);
    return () => window.clearTimeout(timer.current);
  }, [idx, n, paused, p.interval, tick]);

  const go = (d: number) => {
    setIdx((i) => (i + d + n) % n);
    setTick((t) => t + 1);
  };
  const set = (key: 'subtitle' | 'title' | 'body') =>
    edit ? (v: RichLine) => edit.updateBlock(block.id, (b) => ({ ...b, props: { ...(b as HeroBlock).props, [key]: v } }) as HeroBlock) : null;

  return (
    <div class="hero" style={{ ['--hero-ms' as any]: `${Math.max(3, p.interval || 6)}s` }}>
      <div class="hero__vis" aria-hidden={cur ? undefined : 'true'}>
        {slides.map((s, i) => {
          const w = s.item as WorkItem;
          const big = coverOf(mediaBase, w.thumb, w.gallery, 'full');
          const active = i === idx % n;
          // 그림 비율: 히어로 영상 → 썸네일(따로 올린 것, 없으면 갤러리 첫 이미지) → 영상 링크는 16:9
          const cover = coverMedia(w.thumb, w.gallery);
          const ratio = w.heroVideo
            ? w.heroVideo.w / w.heroVideo.h
            : cover && !isVideoLink(cover) && cover.w > 0 && cover.h > 0
              ? cover.w / cover.h
              : 16 / 9;
          return (
            <div class={`hero__slide${active ? ' hero__slide--on' : ''}`} key={w.id}>
              {big && <img class="hero__blur" src={coverOf(mediaBase, w.thumb, w.gallery)} alt="" loading={i === 0 ? 'eager' : 'lazy'} />}
              <button
                type="button"
                class="hero__art"
                style={{ ['--r' as any]: String(ratio) }}
                onClick={() => (edit ? edit.editItem(s.list, w) : ui.openItem(w.id, slides.map((x) => x.item.id)))}
                tabIndex={active ? 0 : -1}
                aria-label={`${w.title} 자세히 보기`}
              >
                {w.heroVideo && active ? (
                  <video src={mediaUrl(mediaBase, w.heroVideo)} poster={big || undefined} autoplay muted loop playsInline preload="metadata" />
                ) : big ? (
                  <HeroImg src={big} alt={w.title} eager={i === 0} />
                ) : null}
              </button>
            </div>
          );
        })}
        {!n && <div class="hero__empty" />}
        <div class="hero__fade" />
      </div>
      <div class="hero__in">
        <div class="hero__txt">
          <RTxt v={p.subtitle} set={set('subtitle')} as="p" class="hero__sub" placeholder="소제목" />
          <RTxt v={p.title} set={set('title')} as="h1" class="hero__t" placeholder="대제목" />
          <RTxt v={p.body} set={set('body')} as="p" class="hero__d" placeholder="내용" />
          <CautionView block={block} />
          {p.button?.label && (
            <Btn size="lg" iconRight="arrowRight" href={p.button.href}>
              {p.button.label}
            </Btn>
          )}
          {edit && !n && <edit.PickButton block={block} label="대표작 고르기" />}
        </div>
        {n > 0 && cur && (
          <div class="hero__bar">
            <div class="hero__info">
              <div class="hero__cnt">
                <b>{pad2((idx % n) + 1)}</b>
                <i />
                <span>{pad2(n)}</span>
              </div>
              <strong>{(cur.item as WorkItem).title}</strong>
              <span>{[(cur.item as WorkItem).client, ...catNames(cur.list, cur.item.categoryIds)].filter(Boolean).join(' · ')}</span>
            </div>
            {n > 1 && (
              <div class="hero__ctl">
                <div class="hero__prog" aria-hidden="true">
                  {slides.map((_, i) => (
                    <span class={i === idx % n ? (paused ? 'on still' : 'on') : i < idx % n ? 'done' : ''} key={`${i}-${tick}-${idx}`}>
                      <i />
                    </span>
                  ))}
                </div>
                <IconBtn name="chevronLeft" label="이전 대표작" onClick={() => go(-1)} class="ibtn--glass" />
                <IconBtn name="chevronRight" label="다음 대표작" onClick={() => go(1)} class="ibtn--glass" />
                <IconBtn
                  name={paused ? 'play' : 'pause'}
                  label={paused ? '자동 넘기기 켜기' : '자동 넘기기 멈추기'}
                  onClick={() => setPaused((v) => !v)}
                  class="ibtn--glass"
                />
              </div>
            )}
          </div>
        )}
        {edit && n > 0 && (
          <div class="hero__edit">
            <edit.PickButton block={block} label="대표작 고르기" />
          </div>
        )}
      </div>
      <span class="sr" aria-live="polite">
        {cur ? `대표작 ${(idx % n) + 1} / ${n}` : ''}
      </span>
    </div>
  );
}
