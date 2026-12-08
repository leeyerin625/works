/**
 * 방문자 사이트 빌드: content/ → dist/
 *
 *   1) content/를 읽고 검사한다. 문제가 있으면 멈춘다 (사이트는 이전 버전 그대로).
 *   2) Vite로 앱(JS·CSS)을 만든다.
 *   3) 페이지마다 HTML을 미리 그린다 (검색·공유 미리보기용 제목·설명·이미지 포함).
 *   4) 공개 데이터(data/site.<hash>.json), 404.html, version.json, sitemap.xml, robots.txt를 쓴다.
 *
 * 환경 변수 (GitHub Actions가 넣는다. 로컬에서는 비워도 된다)
 *   BASE_PATH        사이트 기본 경로 ('' 또는 '/portfolio'). 내 도메인을 연결하면 ''
 *   SITE_URL         site.config.json의 siteUrl 대신 쓸 주소
 *   GITHUB_SHA       버전 표시에 쓸 커밋 번호
 *   CONTENT_DIR      다른 content 폴더로 빌드 (시험용)
 *   MEDIA_BASE_URL   이미지 주소 덮어쓰기 (시험용)
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';
import { renderToString } from 'preact-render-to-string';
import { App, NotFound } from '../src/app/App';
import { parseContent, toPublicData } from '../src/shared/content';
import type { ImageMedia, Page, SiteConfig, SiteData } from '../src/shared/types';
import { mediaUrl } from '../src/shared/media';
import { validateContent } from '../src/shared/validate';
import { collectFonts, googleFontsHref } from '../src/shared/rich';
import { readJsonFiles } from './content-io';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist');
const CONTENT_DIR = process.env.CONTENT_DIR ? resolve(process.env.CONTENT_DIR) : join(ROOT, 'content');

function normalizeBase(b: string): string {
  const t = b.trim().replace(/\/+$/, '');
  if (!t || t === '/') return '';
  return t.startsWith('/') ? t : `/${t}`;
}

function gitSha(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'dev';
  }
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function fail(msg: string): never {
  console.error(`\n[빌드 멈춤] ${msg}\n`);
  process.exit(1);
}

async function main() {
  const t0 = Date.now();
  const config: SiteConfig = JSON.parse(readFileSync(join(ROOT, 'site.config.json'), 'utf8'));
  if (process.env.SITE_URL) config.siteUrl = process.env.SITE_URL;
  if (process.env.MEDIA_BASE_URL != null && process.env.MEDIA_BASE_URL !== '') config.mediaBaseUrl = process.env.MEDIA_BASE_URL;
  config.siteUrl = (config.siteUrl || '').replace(/\/+$/, '');
  const base = normalizeBase(process.env.BASE_PATH ?? '');
  const version = gitSha();

  // 1) 내용 읽기·검사
  const parsed = parseContent(readJsonFiles(CONTENT_DIR));
  const { errors, warnings } = validateContent(parsed);
  for (const w of warnings) console.warn(`[알림] content/${w.path}: ${w.message}`);
  if (errors.length) fail(errors.map((p) => `content/${p.path}: ${p.message}`).join('\n'));

  const data: SiteData = toPublicData(parsed, config, version);

  // 2) 앱 빌드
  await viteBuild({
    root: ROOT,
    configFile: join(ROOT, 'vite.config.ts'),
    base: `${base}/`,
    logLevel: 'warn',
    build: {
      outDir: OUT,
      emptyOutDir: true,
      manifest: 'manifest.json',
      rollupOptions: { input: join(ROOT, 'src/entry-client.tsx') },
    },
  });
  const manifest = JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8'));
  rmSync(join(OUT, 'manifest.json'));
  const entry = manifest['src/entry-client.tsx'];
  if (!entry) fail('앱 빌드 결과를 찾지 못했어요 (manifest)');
  const jsUrl = `${base}/${entry.file}`;
  // cssCodeSplit:false면 CSS가 entry.css가 아니라 따로 'style.css' 항목으로 적힌다
  const cssFiles = new Set<string>(entry.css ?? []);
  for (const m of Object.values(manifest) as { file: string }[]) if (m.file.endsWith('.css')) cssFiles.add(m.file);
  const cssUrls = [...cssFiles].map((c) => `${base}/${c}`);

  // 4-1) 공개 데이터
  const json = JSON.stringify(data);
  const hash = createHash('sha1').update(json).digest('hex').slice(0, 10);
  mkdirSync(join(OUT, 'data'), { recursive: true });
  writeFileSync(join(OUT, 'data', `site.${hash}.json`), json);
  const dataUrl = `${base}/data/site.${hash}.json`;

  // 3) 페이지 HTML
  const mediaBase = config.mediaBaseUrl;
  const abs = (path: string) => (config.siteUrl ? `${config.siteUrl}${path}` : path);
  const imgAbs = (m: ImageMedia | null | undefined) => {
    if (!m) return '';
    const u = mediaUrl(mediaBase, m, 'full');
    return /^https?:/.test(u) ? u : abs(u);
  };
  const site = data.site;
  // 서식 글에 실제로 쓴 글꼴만 불러온다 (공개 데이터 기준, 사이트 전체에 한 줄)
  const fontHref = googleFontsHref(collectFonts(data));
  const fontLinks = fontHref
    ? `<link rel="preconnect" href="https://fonts.googleapis.com" />\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />\n<link rel="stylesheet" href="${esc(fontHref)}" />\n`
    : '';

  const html = (opts: { page: Page | null; body: string; title: string; desc: string; image: string; path: string; pageId: string; noindex?: boolean }) => `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<title>${esc(opts.title)}</title>
<meta name="description" content="${esc(opts.desc)}" />
<meta name="theme-color" content="#0A0D12" />
<meta name="color-scheme" content="dark" />
${config.allowIndexing && !opts.noindex ? '' : '<meta name="robots" content="noindex" />\n'}${config.siteUrl && !opts.noindex ? `<link rel="canonical" href="${esc(abs(opts.path))}" />\n` : ''}<meta property="og:type" content="website" />
<meta property="og:site_name" content="${esc(site.logoText)}" />
<meta property="og:title" content="${esc(opts.title)}" />
<meta property="og:description" content="${esc(opts.desc)}" />
${config.siteUrl ? `<meta property="og:url" content="${esc(abs(opts.path))}" />\n` : ''}${opts.image ? `<meta property="og:image" content="${esc(opts.image)}" />\n<meta name="twitter:card" content="summary_large_image" />\n` : '<meta name="twitter:card" content="summary" />\n'}<meta property="og:locale" content="ko_KR" />
<link rel="icon" href="${base}/favicon.svg" type="image/svg+xml" />
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
${fontLinks}${mediaBase && /^https?:/.test(mediaBase) ? `<link rel="preconnect" href="${esc(new URL(mediaBase).origin)}" crossorigin />\n` : ''}${cssUrls.map((u) => `<link rel="stylesheet" href="${u}" />`).join('\n')}
<script type="module" src="${jsUrl}"></script>
</head>
<body>
<div id="app">${opts.body}</div>
<script id="__boot" type="application/json">${JSON.stringify({ pageId: opts.pageId, base, dataUrl }).replace(/</g, '\\u003c')}</script>
</body>
</html>
`;

  const pageFiles: string[] = [];
  for (const page of data.pages) {
    const body = renderToString(<App data={data} pageId={page.id} base={base} mediaBase={mediaBase} />);
    const isHome = page.slug === '';
    const title = page.seo.title || (isHome ? site.seo.title || site.logoText : `${page.title} | ${site.logoText}`);
    const desc = page.seo.description || site.seo.description;
    const image = imgAbs(page.seo.image ?? site.seo.shareImage);
    const path = isHome ? `${base}/` : `${base}/${page.slug}`;
    const file = isHome ? 'index.html' : `${page.slug}.html`;
    writeFileSync(join(OUT, file), html({ page, body, title, desc, image, path, pageId: page.id }));
    pageFiles.push(path);
  }
  writeFileSync(
    join(OUT, '404.html'),
    html({
      page: null,
      body: renderToString(<NotFound data={data} base={base} mediaBase={mediaBase} />),
      title: `페이지를 찾을 수 없어요 | ${site.logoText}`,
      desc: site.seo.description,
      image: '',
      path: `${base}/404`,
      pageId: '__404',
      noindex: true,
    }).replace(/<script type="module"[^>]*><\/script>\n/, ''),
  );

  // 4-2) 버전·검색 엔진·기타
  writeFileSync(join(OUT, 'version.json'), JSON.stringify({ commit: version, builtAt: new Date().toISOString() }) + '\n');
  writeFileSync(join(OUT, '.nojekyll'), '');
  const robots = config.allowIndexing
    ? `User-agent: *\nAllow: /\n${config.siteUrl ? `Sitemap: ${config.siteUrl}${base}/sitemap.xml\n` : ''}`
    : 'User-agent: *\nDisallow: /\n';
  writeFileSync(join(OUT, 'robots.txt'), robots);
  if (config.siteUrl) {
    const today = new Date().toISOString().slice(0, 10);
    writeFileSync(
      join(OUT, 'sitemap.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pageFiles
        .map((p) => `  <url><loc>${esc(abs(p))}</loc><lastmod>${today}</lastmod></url>`)
        .join('\n')}\n</urlset>\n`,
    );
  }
  writeFileSync(
    join(OUT, 'favicon.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#0A0D12"/><text x="29" y="45" font-family="Inter,Pretendard,Arial,sans-serif" font-size="38" font-weight="800" fill="#EEF3F8" text-anchor="middle">${esc(
      (site.logoText || 'Y').slice(0, 1),
    )}</text><circle cx="48" cy="42" r="4.5" fill="#8FD3FF"/></svg>\n`,
  );

  const sizeKb = Math.round(json.length / 1024);
  console.log(
    `빌드 완료: 페이지 ${data.pages.length}개 · 항목 ${Object.values(data.lists).reduce((n, l) => n + l.items.length, 0)}개 · 데이터 ${sizeKb}KB · ${((Date.now() - t0) / 1000).toFixed(1)}초 · 버전 ${version.slice(0, 7)}${base ? ` · 기본 경로 ${base}` : ''}`,
  );
}

main().catch((e) => fail((e as Error).stack || String(e)));
