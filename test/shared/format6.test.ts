/** 형식 6: 작품 썸네일 따로 · 협업 페이지 여러 개 · 패키지 신청서 작성란 · 히어로 YouTube 큰 썸네일 */
import { describe, expect, it } from 'vitest';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { migrateItem } from '../../src/shared/migrate';
import { newItem } from '../../src/shared/defaults';
import { cleanApplyForm, composeMessage, defaultApplyForm, missingAnswers, visibleQuestions } from '../../src/shared/apply';
import { coverMedia, coverOf, videoThumbUrl } from '../../src/shared/media';
import { linkLabel, outUrl } from '../../src/shared/href';
import { SiteContext } from '../../src/app/ctx';
import { ItemModal } from '../../src/components/modals';
import type { ApplyFormConfig, CollabItem, ImageMedia, VideoLink, WorkItem } from '../../src/shared/types';
import { CTX } from './site-ctx';

const img = (key: string, w = 1000, h = 1000): ImageMedia => ({ type: 'image', key, w, h });
const yt: VideoLink = { type: 'youtube', id: 'abcDEF12345', url: 'https://youtu.be/abcDEF12345' };

describe('작품 썸네일 (형식 6)', () => {
  it('갤러리 이미지를 복사해 둔 옛 썸네일은 지운다 (보이는 썸네일은 그대로 갤러리 첫 이미지)', () => {
    const w = migrateItem({ format: 5, id: 'w1', thumb: img('m/a'), gallery: [img('m/a'), img('m/b')] }, 'work') as WorkItem;
    expect(w.thumb).toBeNull();
    expect(coverOf('https://m', w.thumb, w.gallery)).toBe('https://m/m/a-800.webp');
  });
  it('따로 올린 썸네일은 남기고, 그것이 카드 썸네일이 된다', () => {
    const w = migrateItem({ format: 6, id: 'w1', thumb: img('m/t'), gallery: [img('m/a')] }, 'work') as WorkItem;
    expect(w.thumb?.key).toBe('m/t');
    expect(coverOf('https://m', w.thumb, w.gallery)).toBe('https://m/m/t-800.webp');
  });
  it('썸네일이 없으면 영상보다 이미지를 먼저 쓴다 (형식 5까지 저장하던 값과 같게)', () => {
    expect(coverMedia(null, [yt, img('m/b')])).toMatchObject({ key: 'm/b' });
    expect(coverMedia(null, [yt])).toBe(yt);
  });
});

describe('히어로 YouTube 썸네일', () => {
  it('크게 보일 곳(full)은 1280×720 maxresdefault, 목록은 hqdefault', () => {
    expect(videoThumbUrl('', yt, 'full')).toBe('https://i.ytimg.com/vi/abcDEF12345/maxresdefault.jpg');
    expect(videoThumbUrl('', yt)).toBe('https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg');
    expect(coverOf('', null, [yt], 'full')).toContain('maxresdefault');
  });
});

describe('협업 페이지 여러 개 (형식 6)', () => {
  it('옛 링크 하나(url)는 이름 없는 페이지 하나로 읽는다', () => {
    const c = migrateItem({ format: 5, id: 'c1', name: 'A', url: 'https://artmug.kr/x' }, 'collab') as CollabItem;
    expect(c.links).toEqual([{ label: '', url: 'https://artmug.kr/x' }]);
    expect('url' in c).toBe(false);
  });
  it('링크가 없으면 빈 목록, 빈 줄은 버린다', () => {
    expect((migrateItem({ format: 5, id: 'c1', url: '' }, 'collab') as CollabItem).links).toEqual([]);
    const c = migrateItem({ format: 6, id: 'c1', links: [{ label: 'X', url: 'x.com/a' }, { label: '', url: '' }, null] }, 'collab') as CollabItem;
    expect(c.links).toEqual([{ label: 'X', url: 'x.com/a' }]);
  });
  it('링크 이름: 적은 이름, 없으면 도메인 · 프로토콜 없는 주소는 https를 붙인다', () => {
    expect(linkLabel('', 'https://www.youtube.com/@leeyl625')).toBe('youtube.com');
    expect(linkLabel('포트폴리오', 'x.com')).toBe('포트폴리오');
    expect(outUrl('x.com/abc')).toBe('https://x.com/abc');
    expect(outUrl('javascript:alert(1)')).toBe('');
  });
  it('원을 누르면 뜨는 창: 협업 혜택과 페이지 이름·링크', () => {
    const list = { format: 6, id: 'collabs', kind: 'collab' as const, name: '협업', categories: [{ id: 'cat_v', name: '영상' }], order: [] };
    const item: CollabItem = {
      ...(newItem('collab') as CollabItem),
      id: 'c1',
      name: 'KASUMI',
      categoryIds: ['cat_v'],
      benefit: 'Yerin 소개로 오시면 10% 할인',
      links: [
        { label: '포트폴리오', url: 'https://artmug.kr/x' },
        { label: '', url: 'x.com/kasumi' },
      ],
    };
    const ctx = { ...CTX, data: { site: { contacts: [] }, lists: { collabs: { list, items: [item] } } } as any };
    const s = renderToString(h(SiteContext.Provider, { value: ctx }, h(ItemModal, { itemId: 'c1', scope: [], onClose: () => {} })));
    expect(s).toContain('modal--collab');
    expect(s).toContain('협업 혜택');
    expect(s).toContain('10% 할인');
    expect(s).toContain('포트폴리오');
    expect(s).toContain('href="https://artmug.kr/x"');
    expect(s).toContain('x.com'); // 이름이 없으면 도메인
    expect(s).toContain('href="https://x.com/kasumi"');
    expect(s).toContain('target="_blank"');
  });
});

describe('패키지 신청서 작성란 (형식 6)', () => {
  it('옛 패키지는 기본 작성란(디스코드 ID · 요청 사항)으로 읽는다', () => {
    const k = migrateItem({ format: 5, id: 'k1', name: '커버곡' }, 'package') as any;
    expect(k.applyForm).toEqual(defaultApplyForm());
    // 읽을 때마다 같은 값 (id가 새로 생겨 '바뀐 곳'이 되지 않게)
    expect(migrateItem({ format: 5, id: 'k1' }, 'package')).toMatchObject({ applyForm: k.applyForm });
  });
  it('잘못된 칸 정리: 모르는 종류는 한 줄, 보기는 앞뒤 공백·빈 줄·겹침 제거, id 겹침 피하기', () => {
    const f = cleanApplyForm({
      title: '의뢰하기',
      questions: [
        { id: 'a', label: '일정', type: 'date', required: 'yes' },
        { id: 'a', label: '분야', type: 'choice', options: [' 디자인 ', '', '디자인', '영상'] },
      ],
    });
    expect(f.title).toBe('의뢰하기');
    expect(f.intro).toBe('');
    expect(f.questions[0]).toMatchObject({ id: 'a', type: 'short', required: false });
    expect(f.questions[1]).toMatchObject({ type: 'choice', options: ['디자인', '영상'] });
    expect(f.questions[1].id).not.toBe('a');
  });

  const form: ApplyFormConfig = {
    title: '',
    intro: '',
    questions: [
      { id: 'q1', label: '분야', type: 'multi', required: true, placeholder: '', options: ['디자인', '영상'] },
      { id: 'q2', label: '희망 일정', type: 'short', required: false, placeholder: '', options: [] },
      { id: 'q3', label: '', type: 'long', required: true, placeholder: '', options: [] },
      { id: 'q4', label: '예산', type: 'choice', required: true, placeholder: '', options: [] },
      { id: 'q5', label: '요청 사항', type: 'long', required: true, placeholder: '', options: [] },
    ],
  };
  it('이름이 빈 칸·보기가 없는 고르기 칸은 사이트에 안 보이고 필수 검사에서도 빠진다', () => {
    expect(visibleQuestions(form).map((q) => q.id)).toEqual(['q1', 'q2', 'q5']);
    expect(missingAnswers(form, {})).toEqual(['q1', 'q5']);
    expect(missingAnswers(form, { q1: ['영상'], q5: '  ' })).toEqual(['q5']);
  });
  it('답은 칸 이름과 함께 요청 사항 글 하나로 묶고, 빈 답은 뺀다', () => {
    const msg = composeMessage(form, { q1: ['영상', '디자인', '없는 보기'], q2: '', q5: '로고 부탁드려요\n급해요' });
    expect(msg).toBe('[분야]\n영상, 디자인\n\n[요청 사항]\n로고 부탁드려요\n급해요');
  });
  it('적은 것이 없으면 신청 서버가 받을 수 있게 안내 글자', () => {
    expect(composeMessage({ title: '', intro: '', questions: [] }, {})).toBe('(적은 내용 없음)');
  });
});
