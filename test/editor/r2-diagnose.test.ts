import { describe, expect, it } from 'vitest';
import { describeR2Check, fetchErrorText, r2CheckResult, r2KeyHints } from '../../editor/lib/r2';

const GOOD = {
  accountId: '0123456789abcdef0123456789abcdef',
  accessKeyId: 'abcdef0123456789abcdef0123456789',
  secretAccessKey: 'a'.repeat(64),
  bucket: 'yerin-media',
};

describe('r2KeyHints (열쇠 값 모양 점검)', () => {
  it('정상 모양이면 힌트가 없다', () => {
    expect(r2KeyHints(GOOD)).toEqual([]);
  });
  it('계정 ID 자리에 주소 전체를 넣으면 알려 준다', () => {
    const hints = r2KeyHints({ ...GOOD, accountId: 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com' });
    expect(hints.join('\n')).toMatch(/accountId/);
  });
  it('버킷 이름 모양이 아니면 알려 준다', () => {
    expect(r2KeyHints({ ...GOOD, bucket: 'media.yerin-studio.com' }).join('\n')).toMatch(/bucket/);
    expect(r2KeyHints({ ...GOOD, bucket: 'Yerin_Media' }).join('\n')).toMatch(/bucket/);
  });
  it('토큰 값(Token value)을 열쇠 자리에 넣은 경우를 알려 준다', () => {
    const hints = r2KeyHints({ ...GOOD, accessKeyId: 'x'.repeat(40), secretAccessKey: 'y'.repeat(40) });
    expect(hints.join('\n')).toMatch(/accessKeyId/);
    expect(hints.join('\n')).toMatch(/secretAccessKey/);
  });
});

describe('fetchErrorText (연결 실패 이유)', () => {
  it('원인 코드(cause.code)를 함께 적는다', () => {
    const err = new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND x'), { code: 'ENOTFOUND' }) });
    expect(fetchErrorText(err)).toMatch(/ENOTFOUND/);
  });
  it('인증서 오류면 백신·회사망 검사를 의심하라고 적는다', () => {
    const err = new TypeError('fetch failed', { cause: Object.assign(new Error('self-signed certificate in certificate chain'), { code: 'SELF_SIGNED_CERT_IN_CHAIN' }) });
    expect(fetchErrorText(err)).toMatch(/SELF_SIGNED_CERT_IN_CHAIN/);
    expect(fetchErrorText(err)).toMatch(/백신/);
  });
  it('시간 초과를 알아본다', () => {
    const err = Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    expect(fetchErrorText(err)).toMatch(/시간 초과/);
  });
});

describe('r2CheckResult (결과 → 화면 코드)', () => {
  it('2xx는 연결됨', () => {
    expect(r2CheckResult({ status: 200 })).toBe('ok');
  });
  it('4xx는 설정(열쇠·버킷) 문제', () => {
    expect(r2CheckResult({ status: 403, code: 'SignatureDoesNotMatch' })).toBe('E_MEDIA_KEYS_WRONG');
    expect(r2CheckResult({ status: 404, code: 'NoSuchBucket' })).toBe('E_MEDIA_KEYS_WRONG');
  });
  it('TLS 핸드셰이크 거부(없는 계정 ID)는 설정 문제', () => {
    const cause = Object.assign(new Error('ssl3_read_bytes:ssl/tls alert handshake failure:SSL alert number 40\n'), {
      code: 'ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE',
    });
    const err = new TypeError('fetch failed', { cause });
    expect(r2CheckResult({ error: err })).toBe('E_MEDIA_KEYS_WRONG');
    const text = fetchErrorText(err);
    expect(text).toMatch(/계정 ID/);
    expect(text).not.toMatch(/\n/);
  });
  it('5xx와 연결 실패는 연결 문제', () => {
    expect(r2CheckResult({ status: 503 })).toBe('E_MEDIA_UNREACHABLE');
    expect(r2CheckResult({ error: new TypeError('fetch failed') })).toBe('E_MEDIA_UNREACHABLE');
  });
});

describe('describeR2Check (개발자에게 보낼 내용)', () => {
  it('확인한 주소와 R2 오류 코드, 힌트를 담고 비밀 열쇠는 담지 않는다', () => {
    const text = describeR2Check(GOOD, { status: 404, code: 'NoSuchBucket' });
    expect(text).toContain('0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/yerin-media');
    expect(text).toContain('404');
    expect(text).toContain('NoSuchBucket');
    expect(text).toMatch(/버킷/);
    expect(text).not.toContain(GOOD.secretAccessKey);
    expect(text).not.toContain(GOOD.accessKeyId);
  });
  it('연결 실패면 원인 코드와 열쇠 모양 힌트를 담는다', () => {
    const keys = { ...GOOD, accountId: 'https://x.r2.cloudflarestorage.com' };
    const err = new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) });
    const text = describeR2Check(keys, { error: err });
    expect(text).toContain('ENOTFOUND');
    expect(text).toMatch(/accountId/);
  });
});
