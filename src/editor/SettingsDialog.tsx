/** E13~E15 사이트 설정: 기본 정보 · 연락처 · 검색·공유 · 신청 알림 · 보관함 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ContactEntry, ContactType, Item, SiteSettings } from '../shared/types';
import { ID_PREFIX, newId } from '../shared/ids';
import { Icon, type IconName } from '../components/Icon';
import { api, ApiError } from './api';
import { Dialog, EBtn, EIcon, Field, Input, Note, Section, Select, SingleImage, TextArea } from './fields';
import { store, TRASH_DAYS } from './store';
import { useEd } from './ectx';
import { thumbOf } from './Picker';
import { josa } from './josa';
import { plainLine } from '../shared/rich';

export type SettingsTab = 'basic' | 'contact' | 'seo' | 'apply' | 'storage';

const TABS: { id: SettingsTab; label: string; icon: IconName }[] = [
  { id: 'basic', label: '기본 정보', icon: 'home' },
  { id: 'contact', label: '연락처', icon: 'mail' },
  { id: 'seo', label: '검색 · 공유', icon: 'search' },
  { id: 'apply', label: '신청 알림', icon: 'inbox' },
  { id: 'storage', label: '보관함', icon: 'folder' },
];

export function SettingsDialog({ onClose, tab: start = 'basic' }: { onClose: () => void; tab?: SettingsTab }) {
  const [tab, setTab] = useState<SettingsTab>(start);
  return (
    <Dialog
      title="사이트 설정"
      onClose={onClose}
      size="xl"
      footLeft={<span class="emuted">바꾼 내용은 바로 저장돼요. 사이트에는 게시해야 보여요.</span>}
      foot={<EBtn onClick={onClose}>닫기</EBtn>}
    >
      <div class="eset">
        <nav class="eset__nav">
          {TABS.map((t) => (
            <button type="button" class={`eset__tab${tab === t.id ? ' eset__tab--on' : ''}`} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} size={17} />
              {t.label}
            </button>
          ))}
        </nav>
        <div class="eset__body">
          {tab === 'basic' && <BasicTab />}
          {tab === 'contact' && <ContactTab />}
          {tab === 'seo' && <SeoTab />}
          {tab === 'apply' && <ApplyTab />}
          {tab === 'storage' && <StorageTab />}
        </div>
      </div>
    </Dialog>
  );
}

function setSite(fn: (s: SiteSettings) => void) {
  const s = structuredClone(store.site);
  fn(s);
  store.saveSite(s);
}

// ---------- 기본 정보 ----------

function BasicTab() {
  const s = store.site;
  const targets = store.pages.flatMap((p) =>
    p.rows.flatMap((r) => r.cells.filter((c) => c?.type === 'contact').map((c) => ({ value: `${p.id}#${c!.id}`, label: `${p.title} · ${plainLine(c!.head.title) || '연락처'} 블록` }))),
  );
  const cur = s.contactTarget ? `${s.contactTarget.pageId}#${s.contactTarget.blockId}` : '';
  return (
    <>
      <Section title="로고">
        <Field label="로고 글자" hint="끝에 붙는 점(.)은 포인트 색으로 자동으로 붙어요">
          <Input value={s.logoText} onChange={(v) => setSite((x) => void (x.logoText = v))} maxLength={30} />
        </Field>
        <Field label="로고 이미지" hint="넣으면 글자 대신 이미지가 보여요. 가로로 긴 투명 PNG가 좋아요.">
          <SingleImage value={s.logoImage} onChange={(m) => setSite((x) => void (x.logoImage = m && m.type === 'image' ? m : null))} wide />
        </Field>
      </Section>
      <Section title="소개 · 아래 글">
        <Field label="한 줄 소개" hint="맨 아래(푸터) 로고 밑에 보여요">
          <Input value={s.tagline} onChange={(v) => setSite((x) => void (x.tagline = v))} maxLength={80} />
        </Field>
        <Field label="맨 아래 글" hint="예: © 2026 Yerin. All rights reserved.">
          <Input value={s.footerText} onChange={(v) => setSite((x) => void (x.footerText = v))} maxLength={120} />
        </Field>
      </Section>
      <Section title="Contact 버튼" sub="헤더 오른쪽 버튼을 누르면 가는 곳">
        {targets.length ? (
          <Select
            value={cur}
            onChange={(v) =>
              setSite((x) => {
                const [pageId, blockId] = v.split('#');
                x.contactTarget = v ? { pageId, blockId } : null;
              })
            }
            options={[{ value: '', label: '고르지 않음 (About 페이지로)' }, ...targets]}
          />
        ) : (
          <Note kind="warn">아직 연락처 블록이 없어요. 페이지에 '연락처' 블록을 넣으면 여기서 고를 수 있어요.</Note>
        )}
      </Section>
    </>
  );
}

// ---------- 연락처 ----------

const CONTACT_TYPES: { value: ContactType; label: string; ph: string; url: string }[] = [
  { value: 'email', label: '이메일', ph: 'name@example.com', url: '비워 두면 누를 때 주소를 복사해요' },
  { value: 'discord', label: '디스코드', ph: '@아이디', url: '비워 두면 누를 때 아이디를 복사해요' },
  { value: 'youtube', label: '유튜브', ph: '@채널', url: 'https://youtube.com/@…' },
  { value: 'x', label: 'X (트위터)', ph: '@아이디', url: 'https://x.com/…' },
  { value: 'instagram', label: '인스타그램', ph: '@아이디', url: 'https://instagram.com/…' },
  { value: 'link', label: '그 밖 링크', ph: '보이는 글자', url: 'https://…' },
];

function ContactTab() {
  const list = store.site.contacts;
  const edit = (i: number, patch: Partial<ContactEntry>) => setSite((x) => void (x.contacts[i] = { ...x.contacts[i], ...patch }));
  const move = (i: number, d: number) =>
    setSite((x) => {
      const j = i + d;
      if (j < 0 || j >= x.contacts.length) return;
      [x.contacts[i], x.contacts[j]] = [x.contacts[j], x.contacts[i]];
    });
  return (
    <>
      <p class="emuted">헤더 메뉴 · 맨 아래 · 연락처 블록에 이 순서대로 보여요. 연락처 블록마다 보일 것을 따로 고를 수 있어요.</p>
      <div class="econtacts">
        {list.map((c, i) => {
          const t = CONTACT_TYPES.find((x) => x.value === c.type) ?? CONTACT_TYPES[5];
          return (
            <div class="econtact">
              <div class="econtact__grid">
                <Field label="종류">
                  <Select
                    value={c.type}
                    onChange={(type) => edit(i, { type, label: c.label === t.label ? CONTACT_TYPES.find((x) => x.value === type)!.label : c.label })}
                    options={CONTACT_TYPES.map(({ value, label }) => ({ value, label }))}
                  />
                </Field>
                <Field label="이름">
                  <Input value={c.label} onChange={(label) => edit(i, { label })} placeholder={t.label} />
                </Field>
                <Field label="보이는 값">
                  <Input value={c.value} onChange={(value) => edit(i, { value })} placeholder={t.ph} />
                </Field>
                <Field label="누르면 열 주소" hint={c.type === 'email' || c.type === 'discord' ? t.url : undefined}>
                  <Input value={c.url ?? ''} onChange={(url) => edit(i, { url })} placeholder={c.type === 'email' || c.type === 'discord' ? '(비워 두기)' : t.url} icon="link" />
                </Field>
              </div>
              <div class="econtact__tools">
                <EIcon name="chevronUp" label="위로" onClick={() => move(i, -1)} disabled={i === 0} />
                <EIcon name="chevronDown" label="아래로" onClick={() => move(i, 1)} disabled={i === list.length - 1} />
                <EIcon name="trash" label="지우기" danger onClick={() => setSite((x) => void x.contacts.splice(i, 1))} />
              </div>
            </div>
          );
        })}
      </div>
      <EBtn kind="secondary" icon="plus" onClick={() => setSite((x) => void x.contacts.push({ id: newId(ID_PREFIX.contact, 6), type: 'link', label: '링크', value: '', url: '' }))}>
        연락처 추가
      </EBtn>
    </>
  );
}

// ---------- 검색 · 공유 ----------

function SeoTab() {
  const ed = useEd();
  const s = store.site;
  return (
    <>
      <Field label="사이트 제목" hint="검색 결과와 브라우저 탭에 보여요">
        <Input value={s.seo.title} onChange={(v) => setSite((x) => void (x.seo.title = v))} maxLength={60} />
      </Field>
      <Field label="사이트 설명" hint={`검색 결과 제목 아래에 보이는 글이에요 (${s.seo.description.length}/160)`}>
        <TextArea value={s.seo.description} onChange={(v) => setSite((x) => void (x.seo.description = v))} rows={3} maxLength={160} />
      </Field>
      <Field label="공유 이미지" hint="카카오톡·디스코드 등에 주소를 붙였을 때 보이는 그림이에요. 가로 1200 × 세로 630이 가장 좋아요.">
        <SingleImage value={s.seo.shareImage} onChange={(m) => setSite((x) => void (x.seo.shareImage = m && m.type === 'image' ? m : null))} wide />
      </Field>
      <Note>
        페이지마다 제목·설명을 따로 정하려면 '페이지 · 메뉴'에서 페이지의 설정(톱니)을 눌러 주세요.
        {!ed.state.config.allowIndexing && ' 지금은 검색 엔진에 나오지 않게 설정되어 있어요 (개발자 설정).'}
      </Note>
    </>
  );
}

// ---------- 신청 알림 ----------

function ApplyTab() {
  const ed = useEd();
  const [email, setEmail] = useState('');
  const [loaded, setLoaded] = useState<'loading' | 'ok' | 'err'>('loading');
  const [err, setErr] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const load = () => {
    setLoaded('loading');
    api<{ notifyEmail: string | null }>('GET', '/api/apply/settings')
      .then((r) => {
        setEmail(r.notifyEmail ?? '');
        setLoaded('ok');
      })
      .catch((e) => {
        setErr(e);
        setLoaded('err');
      });
  };
  useEffect(load, []);
  const save = async () => {
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ed.toast('메일 주소를 다시 확인해 주세요', 'warn');
    setSaving(true);
    try {
      await api('PUT', '/api/apply/settings', { notifyEmail: email.trim() || null });
      ed.toast('알림 받을 메일을 바꿨어요');
    } catch (e) {
      ed.error(e, '저장하지 못했어요');
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <p class="emuted">누가 패키지를 신청하면 이 주소로 알림 메일이 가요. 신청 내용은 상단의 '신청함'에서도 볼 수 있어요. 이 설정은 게시하지 않아도 바로 적용돼요.</p>
      {loaded === 'loading' && <p class="emuted">불러오는 중…</p>}
      {loaded === 'err' &&
        (err?.code === 'E_APPLY_NOT_SET' ? (
          <Note kind="warn">
            신청 받기가 아직 연결되지 않았어요. 그동안 사이트의 신청 버튼은 방문자의 메일 앱을 여는 방식으로 동작해요. 연결 방법은 '사이트 운영 가이드'의 '신청 받기' 부분을 봐 주세요.
          </Note>
        ) : (
          <>
            <Note kind="err">{err?.message ?? '신청 설정을 불러오지 못했어요.'}</Note>
            <EBtn kind="secondary" icon="refresh" onClick={load}>
              다시 시도
            </EBtn>
          </>
        ))}
      {loaded === 'ok' && (
        <Field label="알림 받을 메일" hint="Cloudflare에서 '확인된 주소'로 등록한 메일이어야 알림이 가요">
          <div class="erow2 erow2--fit">
            <Input value={email} onChange={setEmail} placeholder="name@example.com" icon="mail" onEnter={save} />
            <EBtn onClick={save} disabled={saving}>
              {saving ? '저장 중…' : '저장'}
            </EBtn>
          </div>
        </Field>
      )}
    </>
  );
}

// ---------- 보관함 ----------

interface Usage {
  r2: { bytes: number; objects: number; limitBytes: number } | null;
  repo: { bytes: number };
  r2Error?: string;
}
interface Unused {
  items: { name: string; key: string; size: number; uploaded: string }[];
  bytes: number;
}

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)}KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)}MB`;
  return `${(n / 1024 ** 3).toFixed(2)}GB`;
}

function Bar({ label, used, limit, note }: { label: string; used: number; limit: number; note: string }) {
  const pct = Math.min(100, (used / limit) * 100);
  return (
    <div class={`ebar-use${pct > 80 ? ' ebar-use--warn' : ''}`}>
      <div class="ebar-use__t">
        <strong>{label}</strong>
        <span>
          {fmtBytes(used)} / {fmtBytes(limit)} ({pct < 1 ? '1% 미만' : `${Math.round(pct)}%`})
        </span>
      </div>
      <div class="ebar-use__track">
        <i style={{ width: `${Math.max(pct, 0.6)}%` }} />
      </div>
      <small>{note}</small>
    </div>
  );
}

function StorageTab() {
  const ed = useEd();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [usageErr, setUsageErr] = useState('');
  const [unused, setUnused] = useState<Unused | null>(null);
  const [checking, setChecking] = useState(false);
  const [job, setJob] = useState<{ done: number; total: number; finished: boolean; folder?: string; error?: string } | null>(null);
  const timer = useRef<number>(0);
  const local = ed.state.localMedia;

  useEffect(() => {
    api<Usage>('GET', '/api/media/usage')
      .then(setUsage)
      .catch((e) => setUsageErr(e.message));
    return () => clearInterval(timer.current);
  }, []);

  const downloadAll = async () => {
    try {
      const r = await api<{ jobId: string }>('POST', '/api/media/download-all');
      setJob({ done: 0, total: 0, finished: false });
      timer.current = window.setInterval(async () => {
        try {
          const s = await api<{ done: number; total: number; finished: boolean; folder?: string; error?: string }>('GET', `/api/media/download-all/${r.jobId}`);
          setJob(s);
          if (s.finished) clearInterval(timer.current);
        } catch (e) {
          clearInterval(timer.current);
          setJob(null);
          ed.error(e, '내려받기가 멈췄어요');
        }
      }, 1500);
    } catch (e) {
      ed.error(e, '내려받기를 시작하지 못했어요');
    }
  };

  const findUnused = async () => {
    setChecking(true);
    try {
      setUnused(await api<Unused>('GET', '/api/media/unused'));
    } catch (e) {
      ed.error(e, '안 쓰는 이미지를 찾지 못했어요');
    } finally {
      setChecking(false);
    }
  };
  const deleteUnused = async () => {
    if (!unused?.items.length) return;
    const ok = await ed.confirm({
      title: `안 쓰는 파일 ${unused.items.length}개를 지울까요?`,
      body: `${fmtBytes(unused.bytes)}가 비워져요. 사이트의 어느 페이지에도, 휴지통에도, 최근 게시 기록에도 없는 파일만 지워요. 지운 파일은 되살릴 수 없어요. 걱정되면 먼저 '모든 이미지 내려받기'를 해 두세요.`,
      ok: '지우기',
      danger: true,
    });
    if (!ok) return;
    try {
      const r = await api<{ deleted: number }>('POST', '/api/media/delete', { names: unused.items.map((x) => x.name) });
      ed.toast(`파일 ${r.deleted}개를 지웠어요`);
      setUnused(null);
      api<Usage>('GET', '/api/media/usage').then(setUsage, () => {});
    } catch (e) {
      ed.error(e, '지우지 못했어요');
    }
  };

  return (
    <>
      <Section title="쓰는 공간">
        {usageErr && <Note kind="err">{usageErr}</Note>}
        {!usage && !usageErr && <p class="emuted">계산하는 중… (이미지가 많으면 조금 걸려요)</p>}
        {usage && (
          <div class="ebars">
            {usage.r2 ? (
              <Bar label="이미지 보관소" used={usage.r2.bytes} limit={usage.r2.limitBytes} note={`파일 ${usage.r2.objects.toLocaleString()}개 · 10GB까지 무료예요`} />
            ) : (
              <Note kind={local ? 'info' : 'warn'}>{local ? '내 PC 보관 모드라 이미지 보관소를 쓰지 않아요 (개발용).' : usage.r2Error || '이미지 보관소에 연결하지 못했어요.'}</Note>
            )}
            <Bar label="사이트 내용 (글·배치)" used={usage.repo.bytes} limit={1024 ** 3} note="1GB 아래로 두는 게 좋아요. 이미지는 여기에 들어가지 않아요." />
          </div>
        )}
      </Section>

      <Section title="모든 이미지 내려받기" sub="백업용">
        <p class="emuted">올린 이미지·영상 전부를 PC의 '다운로드' 폴더에 받아요. 다 받으면 폴더가 열려요.</p>
        {job ? (
          job.finished ? (
            job.error ? (
              <Note kind="err">{job.error}</Note>
            ) : (
              <Note>
                {job.total}개를 받았어요{job.folder ? ` · ${job.folder}` : ''}
              </Note>
            )
          ) : (
            <div class="ebar-use">
              <div class="ebar-use__t">
                <strong>받는 중…</strong>
                <span>
                  {job.done} / {job.total || '?'}
                </span>
              </div>
              <div class="ebar-use__track">
                <i style={{ width: `${job.total ? (job.done / job.total) * 100 : 2}%` }} />
              </div>
            </div>
          )
        ) : (
          <EBtn kind="secondary" icon="download" onClick={downloadAll} disabled={local}>
            모든 이미지 내려받기
          </EBtn>
        )}
      </Section>

      <TrashSection />

      <Section title="안 쓰는 이미지 정리" sub="공간이 모자랄 때만">
        <p class="emuted">지운 항목·바꾼 이미지의 원본은 바로 지우지 않고 남겨 둬요 (예전 기록으로 되돌릴 수 있게). 공간이 모자라면 여기서 정리하세요.</p>
        {unused ? (
          unused.items.length ? (
            <div class="eunused">
              <p>
                안 쓰는 파일 <strong>{unused.items.length}개</strong> · {fmtBytes(unused.bytes)}
              </p>
              <div class="erow2 erow2--fit">
                <EBtn kind="danger" icon="trash" onClick={deleteUnused}>
                  모두 지우기
                </EBtn>
                <EBtn kind="ghost" onClick={() => setUnused(null)}>
                  그만두기
                </EBtn>
              </div>
            </div>
          ) : (
            <Note>안 쓰는 파일이 없어요.</Note>
          )
        ) : (
          <EBtn kind="secondary" icon="search" onClick={findUnused} disabled={checking || local}>
            {checking ? '찾는 중…' : '안 쓰는 이미지 찾기'}
          </EBtn>
        )}
      </Section>
    </>
  );
}

function TrashSection() {
  const ed = useEd();
  const rows: { listId: string; listName: string; item: Item; daysLeft: number }[] = [];
  for (const lw of Object.values(store.lists))
    for (const it of lw.items)
      if (it.deletedAt) {
        const days = (Date.now() - Date.parse(it.deletedAt)) / 86400000;
        rows.push({ listId: lw.list.id, listName: lw.list.name, item: it, daysLeft: Math.max(0, Math.ceil(TRASH_DAYS - days)) });
      }
  rows.sort((a, b) => a.daysLeft - b.daysLeft);
  const purge = async (r: (typeof rows)[number]) => {
    const ok = await ed.confirm({
      title: '완전히 지울까요?',
      body: `${josa(`'${title(r.item)}'`, '을', '를')} 휴지통에서도 지워요. 게시하면 되돌리기 어려워요.`,
      ok: '완전히 지우기',
      danger: true,
    });
    if (ok) store.purgeItem(r.listId, r.item.id);
  };
  return (
    <Section title="휴지통" sub={`지운 항목은 ${TRASH_DAYS}일 동안 여기 있다가 저절로 사라져요`}>
      {!rows.length ? (
        <p class="emuted">휴지통이 비어 있어요.</p>
      ) : (
        <div class="etrash">
          {rows.map((r) => (
            <div class="etrash__row">
              <img src={thumbOf(ed.mediaBase, r.item)} alt="" />
              <div class="etrash__t">
                <strong>{title(r.item)}</strong>
                <small>
                  {r.listName} · {r.daysLeft}일 남음
                </small>
              </div>
              <EBtn kind="secondary" size="sm" icon="undo" onClick={() => store.restoreItem(r.listId, r.item)}>
                되살리기
              </EBtn>
              <EIcon name="trash" label="완전히 지우기" danger onClick={() => purge(r)} />
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function title(it: Item): string {
  const x = it as any;
  return x.title || x.name || x.org || '(이름 없음)';
}
