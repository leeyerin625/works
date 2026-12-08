/** 편집기 입력 부품 (주황색은 편집 전용 표시에만) */
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon, type IconName } from '../components/Icon';
import { ApiError, uploadMedia } from './api';
import { useEd } from './ectx';
import { store } from './store';
import type { GalleryEntry, Href, ImageMedia, LinkButton, Media, StillMedia, VideoFileMedia } from '../shared/types';
import { isVideoLink, mediaUrl, parseVideoUrl, videoThumbUrl } from '../shared/media';
import { plainLine } from '../shared/rich';

// ---------- 버튼 ----------

export function EBtn({
  kind = 'primary',
  size = 'md',
  icon,
  children,
  onClick,
  disabled,
  title,
  type = 'button',
  class: cls = '',
}: {
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'dark' | 'text';
  size?: 'sm' | 'md';
  icon?: IconName;
  children?: ComponentChildren;
  onClick?: (e: MouseEvent) => void;
  disabled?: boolean;
  title?: string;
  type?: 'button' | 'submit';
  class?: string;
}) {
  return (
    <button type={type} class={`ebtn ebtn--${kind} ebtn--${size} ${cls}`} onClick={onClick} disabled={disabled} title={title}>
      {icon && <Icon name={icon} size={size === 'sm' ? 14 : 16} stroke={2.2} />}
      {children}
    </button>
  );
}

export function EIcon({ name, label, onClick, danger, class: cls = '', disabled }: { name: IconName; label: string; onClick?: (e: MouseEvent) => void; danger?: boolean; class?: string; disabled?: boolean }) {
  return (
    <button type="button" class={`eico${danger ? ' eico--danger' : ''} ${cls}`} title={label} aria-label={label} onClick={onClick} disabled={disabled}>
      <Icon name={name} size={16} stroke={2.1} />
    </button>
  );
}

// ---------- 대화 창 ----------

export function Dialog({
  title,
  sub,
  onClose,
  children,
  foot,
  footLeft,
  size = 'md',
  class: cls = '',
}: {
  title: ComponentChildren;
  sub?: ComponentChildren;
  onClose: () => void;
  children: ComponentChildren;
  foot?: ComponentChildren;
  footLeft?: ComponentChildren;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  class?: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement)?.closest?.('[contenteditable]')) return;
      // 여러 개가 겹쳐 있으면 맨 위 창만 닫는다
      const all = document.querySelectorAll('.edlg-wrap');
      if (all[all.length - 1] !== wrap.current) return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div ref={wrap} class="edlg-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div class={`edlg edlg--${size} ${cls}`} role="dialog" aria-modal="true">
        <div class="edlg__head">
          <div>
            <h2>{title}</h2>
            {sub && <p>{sub}</p>}
          </div>
          <EIcon name="x" label="닫기" onClick={onClose} class="edlg__x" />
        </div>
        <div class="edlg__body">{children}</div>
        {(foot || footLeft) && (
          <div class="edlg__foot">
            <div class="edlg__fl">{footLeft}</div>
            <div class="edlg__fr">{foot}</div>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- 입력 ----------

export function Field({ label, req, hint, children, class: cls = '', right }: { label?: ComponentChildren; req?: boolean; hint?: ComponentChildren; children: ComponentChildren; class?: string; right?: ComponentChildren }) {
  return (
    <div class={`efield ${cls}`}>
      {(label || right) && (
        <div class="efield__l">
          <span>
            {label}
            {req && <b> *</b>}
          </span>
          {right}
        </div>
      )}
      {children}
      {hint && <p class="efield__h">{hint}</p>}
    </div>
  );
}

export function Input({
  value,
  onChange,
  placeholder,
  type = 'text',
  icon,
  maxLength,
  autoFocus,
  onEnter,
  class: cls = '',
  invalid,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  icon?: IconName;
  maxLength?: number;
  autoFocus?: boolean;
  onEnter?: () => void;
  class?: string;
  invalid?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, []);
  return (
    <label class={`einput${icon ? ' einput--icon' : ''}${invalid ? ' einput--bad' : ''} ${cls}`}>
      {icon && <Icon name={icon} size={16} />}
      <input
        ref={ref}
        type={type}
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        onInput={(e) => onChange((e.currentTarget as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
    </label>
  );
}

export function TextArea({ value, onChange, placeholder, rows = 4, maxLength, refEl }: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; maxLength?: number; refEl?: preact.RefObject<HTMLTextAreaElement> }) {
  return (
    <textarea
      ref={refEl}
      class="etextarea"
      value={value}
      placeholder={placeholder}
      rows={rows}
      maxLength={maxLength}
      onInput={(e) => onChange((e.currentTarget as HTMLTextAreaElement).value)}
    />
  );
}

export function Select<T extends string>({ value, onChange, options, class: cls = '' }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; disabled?: boolean }[]; class?: string }) {
  return (
    <label class={`eselect ${cls}`}>
      <select value={value} onChange={(e) => onChange((e.currentTarget as HTMLSelectElement).value as T)}>
        {options.map((o) => (
          <option value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevronDown" size={16} />
    </label>
  );
}

export function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; disabled?: boolean }[] }) {
  return (
    <div class="eseg" role="radiogroup">
      {options.map((o) => (
        <button type="button" role="radio" aria-checked={o.value === value} class={`eseg__i${o.value === value ? ' eseg__i--on' : ''}`} disabled={o.disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ on, onChange, label, desc, disabled }: { on: boolean; onChange: (v: boolean) => void; label?: ComponentChildren; desc?: ComponentChildren; disabled?: boolean }) {
  const sw = (
    <button type="button" role="switch" aria-checked={on} class={`etoggle${on ? ' etoggle--on' : ''}`} onClick={() => !disabled && onChange(!on)} disabled={disabled}>
      <span />
    </button>
  );
  if (!label) return sw;
  return (
    <div class={`etoggle-row${disabled ? ' etoggle-row--off' : ''}`}>
      <div>
        <strong>{label}</strong>
        {desc && <small>{desc}</small>}
      </div>
      {sw}
    </div>
  );
}

export function Check({ on, onChange, children, disabled }: { on: boolean; onChange: (v: boolean) => void; children: ComponentChildren; disabled?: boolean }) {
  return (
    <label class={`echeck${disabled ? ' echeck--off' : ''}`}>
      <input type="checkbox" checked={on} disabled={disabled} onChange={(e) => onChange((e.currentTarget as HTMLInputElement).checked)} />
      <span class="echeck__box">
        <Icon name="check" size={13} stroke={3} />
      </span>
      <span class="echeck__t">{children}</span>
    </label>
  );
}

export function Radio<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string; disabled?: boolean }[] }) {
  return (
    <div class="eradios">
      {options.map((o) => (
        <label class={`eradio${o.disabled ? ' eradio--off' : ''}`}>
          <input type="radio" checked={o.value === value} disabled={o.disabled} onChange={() => onChange(o.value)} />
          <span class="eradio__dot" />
          {o.label}
        </label>
      ))}
    </div>
  );
}

export function Note({ children, kind = 'info' }: { children: ComponentChildren; kind?: 'info' | 'warn' | 'err' }) {
  return (
    <p class={`enote enote--${kind}`}>
      <Icon name={kind === 'info' ? 'info' : 'alert'} size={16} stroke={2} />
      <span>{children}</span>
    </p>
  );
}

export function Section({ title, sub, children, right }: { title: ComponentChildren; sub?: ComponentChildren; children: ComponentChildren; right?: ComponentChildren }) {
  return (
    <section class="esec">
      <div class="esec__h">
        <h3>
          {title}
          {sub && <small>{sub}</small>}
        </h3>
        {right}
      </div>
      {children}
    </section>
  );
}

// ---------- 링크 고르기 ----------

export function HrefInput({ value, onChange }: { value: Href; onChange: (v: Href) => void }) {
  const isPage = value.startsWith('page:');
  const [mode, setMode] = useState<'page' | 'url'>(isPage || !value ? 'page' : 'url');
  const pageId = isPage ? value.slice(5).split('#')[0] : '';
  const blockId = isPage ? value.split('#')[1] ?? '' : '';
  const page = store.page(pageId);
  const blocks = page ? page.rows.flatMap((r) => r.cells.filter((c): c is NonNullable<typeof c> => !!c)) : [];
  return (
    <div class="ehref">
      <Seg
        value={mode}
        onChange={(m) => {
          setMode(m);
          onChange(m === 'page' ? `page:${store.pages[0]?.id ?? 'home'}` : '');
        }}
        options={[
          { value: 'page', label: '사이트 안 페이지' },
          { value: 'url', label: '바깥 주소' },
        ]}
      />
      {mode === 'page' ? (
        <div class="erow2">
          <Select
            value={pageId}
            onChange={(id) => onChange(`page:${id}`)}
            options={[{ value: '', label: '페이지 고르기' }, ...store.pages.map((p) => ({ value: p.id, label: p.title }))]}
          />
          <Select
            value={blockId}
            onChange={(b) => onChange(`page:${pageId}${b ? `#${b}` : ''}`)}
            options={[{ value: '', label: '페이지 맨 위' }, ...blocks.map((b) => ({ value: b.id, label: `${plainLine(b.head.title) || b.head.eyebrow || b.type} 블록으로` }))]}
          />
        </div>
      ) : (
        <Input value={value} onChange={onChange} placeholder="https://…" icon="link" />
      )}
    </div>
  );
}

export function ButtonInput({ value, onChange, allowEmpty = true }: { value: LinkButton | null; onChange: (v: LinkButton | null) => void; allowEmpty?: boolean }) {
  if (!value)
    return (
      <EBtn kind="secondary" size="sm" icon="plus" onClick={() => onChange({ label: '자세히 보기', href: `page:${store.pages[0]?.id ?? 'home'}` })}>
        버튼 넣기
      </EBtn>
    );
  return (
    <div class="ebtnin">
      <div class="erow2">
        <Input value={value.label} onChange={(label) => onChange({ ...value, label })} placeholder="버튼 글자" />
        {allowEmpty && (
          <EBtn kind="ghost" size="sm" icon="trash" onClick={() => onChange(null)}>
            버튼 빼기
          </EBtn>
        )}
      </div>
      <HrefInput value={value.href} onChange={(href) => onChange({ ...value, href })} />
    </div>
  );
}

// ---------- 이미지·영상 ----------

const MB = 1024 * 1024;

function readVideoMeta(file: File): Promise<{ w: number; h: number; duration: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => {
      resolve({ w: v.videoWidth, h: v.videoHeight, duration: v.duration });
      URL.revokeObjectURL(url);
    };
    v.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ApiError('E_BAD_VIDEO', '영상을 읽지 못했어요. MP4 파일인지 확인해 주세요.', 0));
    };
    v.src = url;
  });
}

export async function uploadStill(file: File): Promise<StillMedia> {
  if (file.type === 'image/gif') {
    if (file.size > 8 * MB) throw new ApiError('E_TOO_BIG', '움짤(GIF)은 8MB까지 올릴 수 있어요.', 0);
    return (await uploadMedia('gif', file)) as StillMedia;
  }
  if (file.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp|avif)$/i.test(file.name)) {
    if (file.size > 40 * MB) throw new ApiError('E_TOO_BIG', '이미지는 40MB까지 올릴 수 있어요.', 0);
    return (await uploadMedia('image', file)) as ImageMedia;
  }
  throw new ApiError('E_BAD_FILE', `'${file.name}' 파일은 올릴 수 없어요. JPG·PNG·WEBP·GIF만 올릴 수 있어요.`, 0);
}

export async function uploadShortVideo(file: File): Promise<VideoFileMedia> {
  if (file.type !== 'video/mp4' && !/\.mp4$/i.test(file.name)) throw new ApiError('E_BAD_FILE', 'MP4 영상만 올릴 수 있어요.', 0);
  if (file.size > 10 * MB) throw new ApiError('E_TOO_BIG', '영상은 10MB까지 올릴 수 있어요.', 0);
  const meta = await readVideoMeta(file);
  if (meta.duration > 15.5) throw new ApiError('E_VIDEO_LONG', `영상이 ${Math.round(meta.duration)}초예요. 15초까지만 올릴 수 있어요.`, 0);
  return (await uploadMedia('video', file, { w: meta.w, h: meta.h })) as VideoFileMedia;
}

function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.multiple = multiple;
    i.onchange = () => resolve([...(i.files ?? [])]);
    i.click();
  });
}

const STILL_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,image/avif';

export function entryThumb(base: string, e: GalleryEntry | Media): string {
  if (isVideoLink(e as GalleryEntry)) return videoThumbUrl(base, e as never);
  return mediaUrl(base, e as Media, 'thumb');
}

/** 여러 장 (끌어서 순서 바꾸기, 첫 번째가 썸네일) */
export function MediaGrid({
  value,
  onChange,
  videoLinks = false,
  firstLabel = '썸네일',
  max = 30,
}: {
  value: GalleryEntry[];
  onChange: (v: GalleryEntry[]) => void;
  videoLinks?: boolean;
  firstLabel?: string;
  max?: number;
}) {
  const { mediaBase, error } = useEd();
  const [busy, setBusy] = useState(0);
  const [link, setLink] = useState('');
  const [linkErr, setLinkErr] = useState('');
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [fileOver, setFileOver] = useState(false);
  const cur = useRef(value);
  cur.current = value;

  const add = async (files: File[]) => {
    const list = files.slice(0, Math.max(0, max - cur.current.length));
    if (!list.length) return;
    setBusy((n) => n + list.length);
    for (const f of list) {
      try {
        const m = await uploadStill(f);
        onChange([...cur.current, m]);
      } catch (e) {
        error(e, '이미지를 올리지 못했어요');
      } finally {
        setBusy((n) => n - 1);
      }
    }
  };
  const move = (from: number, to: number) => {
    if (from === to) return;
    const a = [...cur.current];
    const [x] = a.splice(from, 1);
    a.splice(to > from ? to - 1 : to, 0, x);
    onChange(a);
  };
  const addLink = () => {
    const v = parseVideoUrl(link);
    if (!v) return setLinkErr('YouTube·Vimeo 주소를 붙여 주세요');
    onChange([...cur.current, v]);
    setLink('');
    setLinkErr('');
  };
  return (
    <div class="emedia">
      <div
        class={`emedia__grid${fileOver ? ' emedia__grid--over' : ''}`}
        onDragOver={(e) => {
          if (e.dataTransfer?.types.includes('Files')) {
            e.preventDefault();
            setFileOver(true);
          }
        }}
        onDragLeave={() => setFileOver(false)}
        onDrop={(e) => {
          if (e.dataTransfer?.files.length) {
            e.preventDefault();
            setFileOver(false);
            void add([...e.dataTransfer.files]);
          }
        }}
      >
        {value.map((m, i) => (
          <div
            class={`emedia__it${i === 0 ? ' emedia__it--first' : ''}${over === i && drag != null ? ' emedia__it--over' : ''}`}
            draggable
            onDragStart={(e) => {
              setDrag(i);
              e.dataTransfer?.setData('text/x-media', String(i));
            }}
            onDragEnd={() => {
              setDrag(null);
              setOver(null);
            }}
            onDragOver={(e) => {
              if (drag != null) {
                e.preventDefault();
                setOver(i);
              }
            }}
            onDrop={(e) => {
              if (drag != null) {
                e.preventDefault();
                e.stopPropagation();
                move(drag, i);
                setDrag(null);
                setOver(null);
              }
            }}
          >
            <img src={entryThumb(mediaBase, m)} alt="" draggable={false} />
            {isVideoLink(m) && (
              <span class="emedia__play">
                <Icon name="play" size={14} fill />
              </span>
            )}
            {i === 0 && firstLabel && <span class="emedia__first">{firstLabel}</span>}
            <span class="emedia__n">{i + 1}</span>
            <button type="button" class="emedia__x" title="빼기" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <Icon name="x" size={12} stroke={3} />
            </button>
          </div>
        ))}
        {Array.from({ length: busy }, () => (
          <div class="emedia__it emedia__it--busy">
            <span class="espin" />
          </div>
        ))}
        {value.length + busy < max && (
          <button type="button" class="emedia__add" onClick={async () => void add(await pickFiles(STILL_ACCEPT, true))}>
            <Icon name="plus" size={20} stroke={2.2} />
            <span>추가</span>
          </button>
        )}
      </div>
      {videoLinks && (
        <Field label="영상 링크" hint={linkErr ? <span class="ebad">{linkErr}</span> : 'YouTube · Vimeo 링크를 붙여 주세요. 영상 파일은 올리지 않아요.'}>
          <div class="erow2 erow2--fit">
            <Input value={link} onChange={setLink} placeholder="https://youtu.be/…" icon="link" onEnter={addLink} />
            <EBtn kind="secondary" onClick={addLink}>
              추가
            </EBtn>
          </div>
        </Field>
      )}
    </div>
  );
}

/** 이미지 한 장 */
export function SingleImage({ value, onChange, round, wide, label = '이미지 올리기' }: { value: StillMedia | null | undefined; onChange: (v: StillMedia | null) => void; round?: boolean; wide?: boolean; label?: string }) {
  const { mediaBase, error } = useEd();
  const [busy, setBusy] = useState(false);
  const up = async (files: File[]) => {
    if (!files[0]) return;
    setBusy(true);
    try {
      onChange(await uploadStill(files[0]));
    } catch (e) {
      error(e, '이미지를 올리지 못했어요');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      class={`esingle${round ? ' esingle--round' : ''}${wide ? ' esingle--wide' : ''}`}
      onDragOver={(e) => e.dataTransfer?.types.includes('Files') && e.preventDefault()}
      onDrop={(e) => {
        if (e.dataTransfer?.files.length) {
          e.preventDefault();
          void up([...e.dataTransfer.files]);
        }
      }}
    >
      <button type="button" class="esingle__box" onClick={async () => void up(await pickFiles(STILL_ACCEPT, false))} title="눌러서 바꾸기">
        {busy ? <span class="espin" /> : value ? <img src={mediaUrl(mediaBase, value, 'thumb')} alt="" /> : <Icon name="upload" size={20} />}
      </button>
      <div class="esingle__side">
        <EBtn kind="secondary" size="sm" icon="upload" onClick={async () => void up(await pickFiles(STILL_ACCEPT, false))}>
          {value ? '바꾸기' : label}
        </EBtn>
        {value && (
          <EBtn kind="ghost" size="sm" icon="trash" onClick={() => onChange(null)}>
            빼기
          </EBtn>
        )}
      </div>
    </div>
  );
}

/** 히어로용 짧은 영상 (MP4 · 15초 · 10MB) */
export function ShortVideo({ value, onChange }: { value: VideoFileMedia | null; onChange: (v: VideoFileMedia | null) => void }) {
  const { error } = useEd();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const up = async () => {
    const [f] = await pickFiles('video/mp4', false);
    if (!f) return;
    setBusy(true);
    try {
      onChange(await uploadShortVideo(f));
      setName(`${f.name} · ${(f.size / MB).toFixed(1)}MB`);
    } catch (e) {
      error(e, '영상을 올리지 못했어요');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="evideo">
      {value ? (
        <div class="evideo__row">
          <span class="evideo__ic">
            <Icon name="video" size={18} />
          </span>
          <div>
            <strong>{name || '올린 영상'}</strong>
            <small>
              {value.w}×{value.h} · 소리 없이 반복
            </small>
          </div>
          <EIcon name="x" label="빼기" onClick={() => onChange(null)} />
        </div>
      ) : (
        <EBtn kind="secondary" icon={busy ? undefined : 'upload'} onClick={up} disabled={busy}>
          {busy ? '올리는 중…' : '짧은 영상 올리기'}
        </EBtn>
      )}
    </div>
  );
}

// ---------- 그 밖 ----------

export function useDraft<T>(initial: T): [T, (patch: Partial<T> | ((d: T) => T)) => void] {
  const [d, setD] = useState<T>(initial);
  const set = (patch: Partial<T> | ((d: T) => T)) => setD((o) => (typeof patch === 'function' ? (patch as (d: T) => T)(o) : { ...o, ...patch }));
  return [d, set];
}

export function stopProp(e: JSX.TargetedEvent | Event) {
  e.stopPropagation();
}
