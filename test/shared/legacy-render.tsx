/**
 * 회귀 기준: 형식 2까지 방문자 화면이 쓰던 그리기 (src/components/ui.tsx의 Inline, src/components/rich.tsx의 Rich).
 * 서식 글(형식 3)로 바꾼 뒤에도 옛 글이 같은 모양으로 보이는지 비교하려고, 지우기 전 코드를 글자 그대로 옮겨 두었다.
 * 고치지 않는다.
 */
import type { ComponentChildren } from 'preact';
import { useSite } from '../../src/app/ctx';
import { safeUrl } from '../../src/shared/href';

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

function inline(text: string, key: string): ComponentChildren[] {
  const out: ComponentChildren[] = [];
  const re = /(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={`${key}b${i}`}>{m[1].slice(2, -2)}</strong>);
    else if (m[2]) {
      const mm = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(m[2])!;
      const url = safeUrl(mm[2]);
      out.push(
        <a key={`${key}a${i}`} href={url} target={url.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">
          {mm[1]}
        </a>,
      );
    }
    last = m.index + m[0].length;
    i++;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Rich({ text }: { text: string }) {
  const { mediaBase } = useSite();
  const blocks = (text ?? '').replace(/\r\n/g, '\n').split(/\n{2,}/);
  return (
    <div class="rich">
      {blocks.map((b, bi) => {
        const lines = b.split('\n');
        const img = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(b.trim());
        if (img) {
          const src = img[2].startsWith('media:') ? `${mediaBase.replace(/\/$/, '')}/${img[2].slice(6)}-2400.webp` : safeUrl(img[2]);
          return (
            <figure key={bi}>
              <img src={src} alt={img[1]} loading="lazy" decoding="async" />
              {img[1] && <figcaption>{img[1]}</figcaption>}
            </figure>
          );
        }
        if (/^#{2,3}\s/.test(lines[0]) && lines.length === 1) {
          return <h3 key={bi}>{inline(lines[0].replace(/^#+\s/, ''), `h${bi}`)}</h3>;
        }
        if (lines.every((l) => /^\s*[-*·]\s/.test(l))) {
          return (
            <ul key={bi}>
              {lines.map((l, li) => (
                <li key={li}>{inline(l.replace(/^\s*[-*·]\s/, ''), `u${bi}${li}`)}</li>
              ))}
            </ul>
          );
        }
        if (lines.every((l) => /^\s*\d+[.)]\s/.test(l))) {
          return (
            <ol key={bi}>
              {lines.map((l, li) => (
                <li key={li}>{inline(l.replace(/^\s*\d+[.)]\s/, ''), `o${bi}${li}`)}</li>
              ))}
            </ol>
          );
        }
        return (
          <p key={bi}>
            {lines.flatMap((l, li) => (li ? [<br key={`br${li}`} />, ...inline(l, `p${bi}${li}`)] : inline(l, `p${bi}${li}`)))}
          </p>
        );
      })}
    </div>
  );
}
