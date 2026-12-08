/** 줄마다 '· '로 시작하는 안내 글 (서식 글은 components/richtext.tsx) */
export function Lines({ text }: { text: string }) {
  const lines = (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  return (
    <ul class="lines">
      {lines.map((l) => (
        <li>{l.replace(/^[·\-*]\s?/, '')}</li>
      ))}
    </ul>
  );
}
