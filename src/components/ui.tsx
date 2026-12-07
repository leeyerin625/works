/** 작은 화면 부품: 글자, 버튼, 칩, 태그, 세그먼트, 고르기, 이미지 */
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import { Icon, type IconName } from './Icon';
import { mediaUrl, type MediaSize } from '../shared/media';
import type { Href, StillMedia } from '../shared/types';
import { resolveHref, safeUrl } from '../shared/href';

// ---------- 글자 ----------

/** '**강조**'는 포인트 색, 줄바꿈은 그대로 */
export function Inline({ text }: { text: string }) {
  const out: ComponentChildren[] = [];
  const parts = (text ?? '').split(/(\*\*[^*]+\*\*)/g);
  parts.forEach((p, i) => {
    const strong = /^\*\*([^*]+)\*\*$/.exec(p);
    const content = strong ? strong[1] : p;
    const lines = content.split('\n');
    const nodes: ComponentChildren[] = [];
    lines.forEach((ln, j) => {
      if (j > 0) nodes.push(<br key={`br${i}-${j}`} />);
      if (ln) nodes.push(ln);
    });
    out.push(strong ? <em class="hl" key={i}>{nodes}</em> : nodes);
  });
  return <>{out}</>;
}

type TagName = 'h1' | 'h2' | 'h3' | 'p' | 'span' | 'div' | 'strong';

/**
 * 고칠 수 있는 글자. 방문자 화면에서는 그냥 글자.
 * 편집 모드에서 set이 있으면 눌러서 바로 고친다 (서식 없는 글, Enter로 끝. multiline이면 Shift+Enter로 줄바꿈).
 */
export function Txt({
  v,
  set,
  as: Tag = 'span',
  class: cls,
  multiline = false,
  placeholder,
  plain = false,
}: {
  v: string;
  set?: ((v: string) => void) | null;
  as?: TagName;
  class?: string;
  multiline?: boolean;
  placeholder?: string;
  plain?: boolean;
}) {
  const { edit } = useSite();
  const ref = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState(false);
  if (!edit || !set) {
    if (!v) return null;
    return <Tag class={cls}>{plain ? v : <Inline text={v} />}</Tag>;
  }
  const commit = () => {
    const el = ref.current;
    if (!el) return;
    const next = (el.innerText ?? '').replace(/ /g, ' ').replace(/\n$/, '');
    // 직접 넣은 글자를 지워야 Preact가 다시 그릴 때 겹치지 않는다
    el.textContent = '';
    setEditing(false);
    if (next !== v) set(next);
  };
  const Any = Tag as any;
  return (
    <Any
      ref={ref}
      class={`${cls ?? ''} etext${editing ? ' etext--on' : ''}${!v ? ' etext--empty' : ''}`}
      contentEditable={editing ? 'plaintext-only' : 'false'}
      data-placeholder={placeholder ?? '글자 입력'}
      title={editing ? undefined : '눌러서 고치기'}
      onClick={(e: MouseEvent) => {
        if (editing) return;
        e.preventDefault();
        e.stopPropagation();
        setEditing(true);
        requestAnimationFrame(() => {
          const el = ref.current;
          if (!el) return;
          el.innerText = v;
          el.focus();
          const r = document.createRange();
          r.selectNodeContents(el);
          r.collapse(false);
          const sel = getSelection();
          sel?.removeAllRanges();
          sel?.addRange(r);
        });
      }}
      onBlur={commit}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === 'Enter' && !(multiline && e.shiftKey)) {
          e.preventDefault();
          (e.currentTarget as HTMLElement).blur();
        } else if (e.key === 'Escape') {
          const el = ref.current;
          if (el) el.innerText = v;
          (e.currentTarget as HTMLElement).blur();
        }
      }}
    >
      {editing ? null : v ? plain ? v : <Inline text={v} /> : placeholder ?? '글자 입력'}
    </Any>
  );
}

// ---------- 링크·버튼 ----------

export function A({
  href,
  class: cls,
  children,
  onClick,
  label,
}: {
  href: Href;
  class?: string;
  children: ComponentChildren;
  onClick?: (e: MouseEvent) => void;
  label?: string;
}) {
  const { link, edit } = useSite();
  const r = resolveHref(link, href);
  return (
    <a
      class={cls}
      href={safeUrl(r.url)}
      target={r.external ? '_blank' : undefined}
      rel={r.external ? 'noopener noreferrer' : undefined}
      aria-label={label}
      onClick={(e) => {
        if (edit) e.preventDefault();
        onClick?.(e as unknown as MouseEvent);
      }}
    >
      {children}
    </a>
  );
}

export type BtnKind = 'primary' | 'secondary' | 'ghost' | 'text';
export type BtnSize = 'sm' | 'md' | 'lg';

function btnClass(kind: BtnKind, size: BtnSize, extra?: string) {
  return `btn btn--${kind} btn--${size}${extra ? ' ' + extra : ''}`;
}

export function Btn({
  kind = 'primary',
  size = 'md',
  iconLeft,
  iconRight,
  children,
  href,
  onClick,
  class: cls,
  type = 'button',
  disabled,
  title,
}: {
  kind?: BtnKind;
  size?: BtnSize;
  iconLeft?: IconName;
  iconRight?: IconName;
  children?: ComponentChildren;
  href?: Href;
  onClick?: (e: MouseEvent) => void;
  class?: string;
  type?: 'button' | 'submit';
  disabled?: boolean;
  title?: string;
}) {
  const isz = size === 'sm' ? 17 : size === 'md' ? 18 : 19;
  const inner = (
    <>
      {iconLeft && <Icon name={iconLeft} size={isz} stroke={2} />}
      {children != null && <span>{children}</span>}
      {iconRight && <Icon name={iconRight} size={isz} stroke={2} />}
    </>
  );
  if (href != null)
    return (
      <A href={href} class={btnClass(kind, size, cls)} onClick={onClick}>
        {inner}
      </A>
    );
  return (
    <button
      type={type}
      class={btnClass(kind, size, cls)}
      onClick={onClick as any}
      disabled={disabled}
      title={title}
    >
      {inner}
    </button>
  );
}

export function IconBtn({
  name,
  label,
  onClick,
  size = 44,
  class: cls,
  disabled,
}: {
  name: IconName;
  label: string;
  onClick?: (e: MouseEvent) => void;
  size?: number;
  class?: string;
  disabled?: boolean;
}) {
  const isz = size >= 52 ? 22 : size >= 40 ? 20 : 16;
  return (
    <button
      type="button"
      class={`ibtn${cls ? ' ' + cls : ''}`}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-label={label}
      title={label}
      onClick={onClick as any}
      disabled={disabled}
    >
      <Icon name={name} size={isz} stroke={1.9} />
    </button>
  );
}

// ---------- 칩·태그·세그먼트·고르기 ----------

export function Chip({
  label,
  active,
  count,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  count?: number;
  onClick?: () => void;
  children?: ComponentChildren;
}) {
  return (
    <button type="button" class={`chip${active ? ' chip--on' : ''}`} aria-pressed={!!active} onClick={onClick}>
      <span>{label}</span>
      {count != null && <span class="chip__n">{count}</span>}
      {children}
    </button>
  );
}

export function Tag({ label, accent }: { label: string; accent?: boolean }) {
  if (!label) return null;
  return <span class={`tag${accent ? ' tag--accent' : ''}`}>{label}</span>;
}

export function Segmented<T extends string>({
  items,
  value,
  onChange,
  label,
}: {
  items: { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div class="seg" role="radiogroup" aria-label={label}>
      {items.map((it) => (
        <button
          type="button"
          role="radio"
          aria-checked={it.value === value}
          class={`seg__i${it.value === value ? ' seg__i--on' : ''}`}
          disabled={it.disabled}
          onClick={() => onChange(it.value)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Dropdown<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <label class="dd">
      <span class="sr">{label}</span>
      <select value={value} onChange={(e) => onChange((e.currentTarget as HTMLSelectElement).value as T)}>
        {options.map((o) => (
          <option value={o.value}>{o.label}</option>
        ))}
      </select>
      <Icon name="chevronDown" size={16} stroke={2} />
    </label>
  );
}

// ---------- 이미지 ----------

export function Img({
  media,
  size = 'thumb',
  alt = '',
  class: cls,
  eager,
  src,
  fit = 'cover',
}: {
  media?: StillMedia | null;
  size?: MediaSize;
  alt?: string;
  class?: string;
  eager?: boolean;
  src?: string;
  fit?: 'cover' | 'contain';
}) {
  const { mediaBase } = useSite();
  const url = src ?? mediaUrl(mediaBase, media ?? null, size);
  if (!url) return <div class={`ph${cls ? ' ' + cls : ''}`} aria-hidden="true" />;
  return (
    <img
      class={cls}
      src={url}
      alt={alt || media?.alt || ''}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      width={media?.w || undefined}
      height={media?.h || undefined}
      style={fit === 'contain' ? { objectFit: 'contain' } : undefined}
    />
  );
}

/** 화면에 보이기 시작하면 true */
export function useInView<T extends Element>(rootMargin = '200px'): [preact.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (!('IntersectionObserver' in window)) {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

export function stop(e: JSX.TargetedEvent | Event) {
  e.stopPropagation();
}
