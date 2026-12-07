// 테스트 전용 가짜 "cloudflare:email" 모듈 (실제 Worker 에서는 Cloudflare 가 제공)
export class EmailMessage {
  readonly from: string;
  readonly to: string;
  readonly raw: ReadableStream | string;

  constructor(from: string, to: string, raw: ReadableStream | string) {
    this.from = from;
    this.to = to;
    this.raw = raw;
  }
}
