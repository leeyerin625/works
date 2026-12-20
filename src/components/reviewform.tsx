/**
 * 후기 쓰기 창: 누구나 후기를 보내면 신청 서버(Worker)가 받아 두고, 관리자가 편집기에서 공개해야 사이트에 보인다.
 * 사진은 브라우저에서 긴 변 2000px JPEG로 줄인 뒤 보낸다.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useSite } from '../app/ctx';
import type { ListWithItems } from '../shared/types';
import { REVIEW_IMAGES_MAX, REVIEW_NAME_MAX, REVIEW_PICK_BYTES_MAX, REVIEW_TEXT_MAX, reviewInputErrors, type ReviewField } from '../shared/review';
import { Btn, IconBtn } from './ui';
import { Icon } from './Icon';
import { Field } from './apply';
import { useEscape } from './modals';
import { TURNSTILE_FAIL, useTurnstile } from './turnstile';

const SHRINK_SIDE = 2000;
/** 신청 서버가 받는 사진 한 장 크기(4MB)보다 조금 작게 */
const SEND_BYTES_MAX = 3.8 * 1024 * 1024;
export const REVIEW_CONSENT = '후기와 사진이 확인 후 사이트에 공개되는 것에 동의합니다. 다른 사람의 사진이나 개인정보는 올리지 않습니다.';

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}

/** 사진을 긴 변 2000px 이하 JPEG로 줄인다 (GIF는 첫 장면, 투명한 곳은 흰색). 브라우저가 못 여는 형식이면 Error('decode') */
export async function shrinkImage(file: File): Promise<Blob> {
  const img = await loadImage(file);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error('decode');
  const k = Math.min(1, SHRINK_SIDE / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * k));
  canvas.height = Math.max(1, Math.round(h * k));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('decode');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const toBlob = (q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q));
  let blob = await toBlob(0.85);
  if (blob && blob.size > SEND_BYTES_MAX) blob = await toBlob(0.7);
  if (!blob) throw new Error('decode');
  return blob;
}

/** 이용한 메뉴로 고를 수 있는 공개 패키지 (목록 차례대로) */
export function reviewMenus(lists: Record<string, ListWithItems>): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  const seen = new Set<string>();
  for (const { list, items } of Object.values(lists)) {
    if (list.kind !== 'package') continue;
    for (const it of items) {
      if (it.kind !== 'package' || it.hidden || it.deletedAt || !it.name.trim() || seen.has(it.id)) continue;
      seen.add(it.id);
      out.push({ id: it.id, name: it.name.trim() });
    }
  }
  return out;
}

function failMessage(status: number, error: unknown): string {
  if (status === 404) return '지금은 후기를 받을 수 없어요. 잠시 뒤 다시 시도해 주세요.';
  if (status === 429) return '짧은 시간에 후기를 많이 보냈어요. 한 시간쯤 뒤에 다시 시도해 주세요.';
  if (status === 403 && error === 'bot') return '자동 입력 방지 확인에 실패했어요. 확인 칸을 다시 마친 뒤 보내 주세요.';
  if (status === 413) return '사진이 너무 커요. 사진 수를 줄여 다시 보내 주세요.';
  return '보내지 못했어요. 잠시 뒤 다시 시도해 주세요.';
}

const FIELD_OF: Record<string, ReviewField | 'bot'> = { name: 'name', body: 'text', images: 'images', turnstileToken: 'bot' };

type Phase = 'form' | 'sending' | 'done';
type Errs = Partial<Record<ReviewField | 'bot' | 'form', string>>;
interface Pic {
  key: number;
  blob: Blob;
  url: string;
}

export function ReviewForm({ onClose, shrink = shrinkImage }: { onClose: () => void; shrink?: (file: File) => Promise<Blob> }) {
  const { data, edit } = useSite();
  const { applyUrl, turnstileSiteKey } = data.config;
  const online = !!applyUrl && !!turnstileSiteKey && !edit;
  const menus = useMemo(() => reviewMenus(data.lists), [data.lists]);
  const [phase, setPhase] = useState<Phase>('form');
  const [v, setV] = useState({ name: '', menu: '', text: '', agree: false });
  const [pics, setPics] = useState<Pic[]>([]);
  const [busy, setBusy] = useState(false);
  const [errs, setErrs] = useState<Errs>({});
  const picsRef = useRef(pics);
  picsRef.current = pics;
  const seq = useRef(0);
  const tsRef = useRef<HTMLDivElement>(null);
  const ts = useTurnstile(tsRef, turnstileSiteKey, online && phase === 'form');
  const dlg = useRef<HTMLDivElement>(null);
  useEscape(onClose);

  // 신청서처럼 App 맨 위에서 열리므로 화면 잠금 · 포커스를 직접 맡는다
  useEffect(() => {
    const html = document.documentElement;
    const wasLocked = html.classList.contains('locked');
    const prev = document.activeElement as HTMLElement | null;
    html.classList.add('locked');
    dlg.current?.focus();
    return () => {
      if (!wasLocked) html.classList.remove('locked');
      prev?.focus?.();
      for (const p of picsRef.current) URL.revokeObjectURL(p.url);
    };
  }, []);

  const set = (k: 'name' | 'menu' | 'text') => (e: Event) => {
    const value = (e.currentTarget as HTMLInputElement).value;
    setV((o) => ({ ...o, [k]: value }));
    setErrs((o) => ({ ...o, [k]: '', form: '' }));
  };

  const onPick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    try {
      input.value = '';
    } catch {
      /* 일부 브라우저는 file 칸 값을 비울 수 없다 */
    }
    if (!files.length) return;
    const room = REVIEW_IMAGES_MAX - picsRef.current.length;
    let err = files.length > room ? `사진은 ${REVIEW_IMAGES_MAX}장까지 올릴 수 있어요` : '';
    const out: Pic[] = [];
    setBusy(true);
    for (const f of files.slice(0, Math.max(0, room))) {
      if (f.size > REVIEW_PICK_BYTES_MAX) {
        err = '사진 한 장은 20MB까지 고를 수 있어요';
        continue;
      }
      try {
        const blob = await shrink(f);
        out.push({ key: ++seq.current, blob, url: URL.createObjectURL(blob) });
      } catch {
        err = 'JPG · PNG로 올려 주세요';
      }
    }
    setBusy(false);
    setPics((p) => [...p, ...out].slice(0, REVIEW_IMAGES_MAX));
    setErrs((o) => ({ ...o, images: err }));
  };

  const removePic = (key: number) => {
    setPics((p) => {
      const gone = p.find((x) => x.key === key);
      if (gone) URL.revokeObjectURL(gone.url);
      return p.filter((x) => x.key !== key);
    });
    setErrs((o) => ({ ...o, images: '' }));
  };

  const submit = async (e: Event) => {
    e.preventDefault();
    if (phase === 'sending') return;
    const fe = reviewInputErrors({ name: v.name, text: v.text, agree: v.agree, images: pics.length });
    if (Object.keys(fe).length) return setErrs(fe);
    if (edit) return setErrs({ form: '편집기에서는 보낼 수 없어요' });
    if (!online) return setErrs({ form: failMessage(404, '') });
    if (busy) return setErrs({ form: '사진을 줄이는 중이에요. 잠시만 기다려 주세요' });
    if (!ts.token) return setErrs({ bot: ts.error ? TURNSTILE_FAIL : '아래 확인 칸이 끝날 때까지 잠시 기다려 주세요' });
    const menu = menus.find((m) => m.id === v.menu);
    const fd = new FormData();
    fd.append('name', v.name.trim());
    fd.append('menuId', menu?.id ?? '');
    fd.append('menuName', menu?.name ?? '');
    fd.append('body', v.text.trim());
    // 추적 꼬리표(?fbclid= 등)가 길면 Worker가 200자 초과로 거절하므로 경로만 보낸다
    fd.append('page', location.pathname.slice(0, 200));
    fd.append('turnstileToken', ts.token);
    pics.forEach((p, i) => fd.append('images', new File([p.blob], `review-${i + 1}.jpg`, { type: 'image/jpeg' })));
    setErrs({});
    setPhase('sending');
    try {
      const res = await fetch(`${applyUrl.replace(/\/$/, '')}/reviews`, { method: 'POST', body: fd });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.ok) return setPhase('done');
      setPhase('form');
      if (res.status === 400 && Array.isArray(j.fields) && j.fields.length) {
        const m: Errs = {};
        for (const f of j.fields) {
          const k = FIELD_OF[f];
          if (k) m[k] = k === 'bot' ? failMessage(403, 'bot') : '입력한 내용을 확인해 주세요';
          else m.form = '입력한 내용을 확인해 주세요';
        }
        setErrs(m);
        return;
      }
      setErrs({ form: failMessage(res.status, j.error) });
    } catch {
      setPhase('form');
      setErrs({ form: '보내지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.' });
    }
  };

  const full = pics.length >= REVIEW_IMAGES_MAX;
  return (
    <div class="mwrap mwrap--apply" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div class="modal modal--apply modal--rvf" role="dialog" aria-modal="true" aria-label="후기 쓰기" tabIndex={-1} ref={dlg}>
        <div class="ap__head">
          <h2>{phase === 'done' ? '후기를 보냈어요' : '후기 쓰기'}</h2>
          <IconBtn name="x" label="닫기" onClick={onClose} size={40} />
        </div>
        <div class="modal__scroll ap__scroll">
          {phase === 'done' ? (
            <div class="ap__done">
              <span class="ap__ok">
                <Icon name="check" size={28} stroke={2.4} />
              </span>
              <p>후기가 접수됐어요. 확인한 뒤 사이트에 올라가요.</p>
              <Btn onClick={onClose}>닫기</Btn>
            </div>
          ) : (
            <form class="ap__form rvf" onSubmit={submit} noValidate>
              <p class="ap__sub">이용해 주셔서 감사해요. 보내 주신 후기는 확인한 뒤 사이트에 올라가요.</p>
              <Field label="닉네임" req err={errs.name}>
                <input name="name" value={v.name} onInput={set('name')} maxLength={REVIEW_NAME_MAX} placeholder="사이트에 보일 이름" autoComplete="nickname" />
              </Field>
              <Field label="이용한 메뉴 (선택)">
                <select name="menu" value={v.menu} onChange={set('menu')}>
                  <option value="">고르지 않음</option>
                  {menus.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="후기" req err={errs.text}>
                <textarea name="body" value={v.text} onInput={set('text')} rows={7} maxLength={REVIEW_TEXT_MAX} placeholder="작업물은 어땠나요? 10자 이상 적어 주세요." />
                <span class="rvf__cnt">
                  {v.text.trim().length}/{REVIEW_TEXT_MAX}
                </span>
              </Field>
              <div class={`field${errs.images ? ' field--err' : ''}`}>
                <span class="field__l">사진 (선택, {REVIEW_IMAGES_MAX}장까지)</span>
                <div class="rvf__phs">
                  {pics.map((p, i) => (
                    <div class="rvf__ph" key={p.key}>
                      <img src={p.url} alt={`고른 사진 ${i + 1}`} />
                      <button type="button" aria-label={`사진 ${i + 1} 빼기`} title="빼기" onClick={() => removePic(p.key)}>
                        <Icon name="x" size={14} stroke={2.4} />
                      </button>
                    </div>
                  ))}
                  <label class={`rvf__add${full || busy ? ' rvf__add--off' : ''}`}>
                    <input type="file" accept="image/*" multiple disabled={full || busy} onChange={onPick} />
                    <Icon name={busy ? 'refresh' : 'plus'} size={18} />
                    <span>{busy ? '줄이는 중…' : full ? '가득 참' : '사진 고르기'}</span>
                  </label>
                </div>
                {errs.images && <span class="ferr">{errs.images}</span>}
              </div>
              <label class={`check${errs.agree ? ' check--err' : ''}`}>
                <input
                  type="checkbox"
                  checked={v.agree}
                  onChange={(e) => {
                    const on = (e.currentTarget as HTMLInputElement).checked;
                    setV((o) => ({ ...o, agree: on }));
                    setErrs((o) => ({ ...o, agree: '' }));
                  }}
                />
                <span class="check__box">
                  <Icon name="check" size={14} stroke={2.6} />
                </span>
                <span>{REVIEW_CONSENT} (필수)</span>
              </label>
              {errs.agree && <p class="ferr">{errs.agree}</p>}
              {online && <div class="ap__ts" ref={tsRef} />}
              {(errs.bot || (online && ts.error)) && <p class="ferr">{errs.bot || TURNSTILE_FAIL}</p>}
              {errs.form && (
                <p class="notice rvf__err" role="alert">
                  <Icon name="alert" size={16} stroke={2} />
                  <span>{errs.form}</span>
                </p>
              )}
              <Btn type="submit" size="lg" iconRight="send" class="w100" disabled={phase === 'sending'}>
                {phase === 'sending' ? '보내는 중…' : '후기 보내기'}
              </Btn>
              <p class="ap__foot">{edit ? '편집기에서는 보낼 수 없어요. 미리보기 사이트에서 보내 보세요.' : '닉네임 · 메뉴 · 후기 · 사진만 공개돼요.'}</p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
