import { describe, expect, it } from 'vitest';
import { baseKeyOf, computeUnused, extractMediaKeys, isSafeMediaName, newMediaKey } from '../../editor/lib/media';
import { parseListObjectsXml } from '../../editor/lib/r2';
import { serializeJson } from '../../editor/lib/content-files';

describe('baseKeyOf (suffix stripping)', () => {
  it('strips the editor suffixes', () => {
    expect(baseKeyOf('m/2026/12/abc123defg-800.webp')).toBe('m/2026/12/abc123defg');
    expect(baseKeyOf('m/2026/12/abc123defg-2400.webp')).toBe('m/2026/12/abc123defg');
    expect(baseKeyOf('m/2026/12/abc123defg.gif')).toBe('m/2026/12/abc123defg');
    expect(baseKeyOf('m/2026/12/abc123defg.mp4')).toBe('m/2026/12/abc123defg');
  });
  it('ignores files the editor did not make', () => {
    expect(baseKeyOf('og-image.png')).toBeNull();
    expect(baseKeyOf('m/2026/12/abc.webp')).toBeNull();
    expect(baseKeyOf('fonts/a.woff2')).toBeNull();
    expect(baseKeyOf('.gif')).toBeNull();
  });
});

describe('extractMediaKeys', () => {
  it('finds "key" values in saved JSON and media: refs in bodies', () => {
    const item = {
      thumb: { type: 'image', key: 'm/2026/12/aaaaaaaaaa', w: 800, h: 600 },
      gallery: [
        { type: 'gif', key: 'm/2026/11/bbbbbbbbbb', w: 1, h: 1 },
        { type: 'youtube', id: 'x', url: 'https://youtu.be/x', thumb: { type: 'image', key: 'm/2026/10/cccccccccc', w: 1, h: 1 } },
      ],
      heroVideo: { type: 'video', key: 'm/2026/09/dddddddddd', w: 1920, h: 1080 },
      body: '본문 ![](media:m/2026/08/eeeeeeeeee) 그리고 ![설명](media:m/2026/07/ffffffffff)',
    };
    const keys = extractMediaKeys(serializeJson(item));
    expect([...keys].sort()).toEqual([
      'm/2026/07/ffffffffff',
      'm/2026/08/eeeeeeeeee',
      'm/2026/09/dddddddddd',
      'm/2026/10/cccccccccc',
      'm/2026/11/bbbbbbbbbb',
      'm/2026/12/aaaaaaaaaa',
    ]);
  });

  it('reads git grep -o output lines', () => {
    const out = ['"key": "m/2026/12/aaaaaaaaaa"', '"key":"m/2026/12/bbbbbbbbbb"', 'media:m/2026/12/cccccccccc', ''].join('\n');
    expect([...extractMediaKeys(out)].sort()).toEqual(['m/2026/12/aaaaaaaaaa', 'm/2026/12/bbbbbbbbbb', 'm/2026/12/cccccccccc']);
  });
});

describe('computeUnused', () => {
  const old = '2025-01-01T00:00:00.000Z';
  const now = Date.parse('2026-12-07T00:00:00.000Z');
  const objects = [
    { name: 'm/2026/12/used000000-800.webp', size: 10, uploaded: old },
    { name: 'm/2026/12/used000000-2400.webp', size: 20, uploaded: old },
    { name: 'm/2026/12/gone000000-800.webp', size: 30, uploaded: old },
    { name: 'm/2026/12/gone000000-2400.webp', size: 40, uploaded: old },
    { name: 'm/2026/12/oldgif0000.gif', size: 50, uploaded: old },
    { name: 'm/2026/12/clip000000.mp4', size: 60, uploaded: old },
    { name: 'm/2026/12/fresh00000-800.webp', size: 70, uploaded: new Date(now - 60_000).toISOString() },
    { name: 'site/og.png', size: 80, uploaded: old },
  ];
  const used = new Set(['m/2026/12/used000000', 'm/2026/12/clip000000']);

  it('lists files whose base key is not used', () => {
    const r = computeUnused(objects, used, { now });
    expect(r.items.map((i) => i.name)).toEqual([
      'm/2026/12/gone000000-2400.webp',
      'm/2026/12/gone000000-800.webp',
      'm/2026/12/oldgif0000.gif',
    ]);
    expect(r.items[0]).toEqual({ name: 'm/2026/12/gone000000-2400.webp', key: 'm/2026/12/gone000000', size: 40, uploaded: old });
    expect(r.bytes).toBe(40 + 30 + 50);
  });

  it('keeps just-uploaded files during the grace period', () => {
    expect(computeUnused(objects, used, { now }).items.some((i) => i.key === 'm/2026/12/fresh00000')).toBe(false);
    expect(computeUnused(objects, used, { now, graceMs: 0 }).items.some((i) => i.key === 'm/2026/12/fresh00000')).toBe(true);
  });
});

describe('media names and keys', () => {
  it('newMediaKey has the m/YYYY/MM/<10 chars> shape', () => {
    const k = newMediaKey(new Date(2026, 11, 7));
    expect(k).toMatch(/^m\/2026\/12\/[a-z0-9]{10}$/);
    expect(newMediaKey()).not.toBe(newMediaKey());
  });
  it('isSafeMediaName', () => {
    expect(isSafeMediaName('m/2026/12/abc-800.webp')).toBe(true);
    expect(isSafeMediaName('../x')).toBe(false);
    expect(isSafeMediaName('m/../../x')).toBe(false);
    expect(isSafeMediaName('/abs')).toBe(false);
    expect(isSafeMediaName('a\\b')).toBe(false);
  });
});

describe('parseListObjectsXml', () => {
  it('reads keys, sizes, dates and paging', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
  <Name>yerin-media</Name><KeyCount>2</KeyCount><MaxKeys>1000</MaxKeys>
  <IsTruncated>true</IsTruncated>
  <Contents><Key>m/2026/12/a-800.webp</Key><LastModified>2026-12-01T10:00:00.000Z</LastModified><ETag>"x"</ETag><Size>1234</Size></Contents>
  <Contents><Key>m/2026/12/b&amp;c.gif</Key><LastModified>2026-12-02T10:00:00.000Z</LastModified><Size>99</Size></Contents>
  <NextContinuationToken>tok/en==</NextContinuationToken>
</ListBucketResult>`;
    const r = parseListObjectsXml(xml);
    expect(r.objects).toEqual([
      { name: 'm/2026/12/a-800.webp', size: 1234, uploaded: '2026-12-01T10:00:00.000Z' },
      { name: 'm/2026/12/b&c.gif', size: 99, uploaded: '2026-12-02T10:00:00.000Z' },
    ]);
    expect(r.truncated).toBe(true);
    expect(r.next).toBe('tok/en==');
    const last = parseListObjectsXml('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>');
    expect(last).toEqual({ objects: [], truncated: false, next: null });
  });
});
