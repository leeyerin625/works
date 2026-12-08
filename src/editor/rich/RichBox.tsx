/**
 * 서식 상자 (블록 설정 패널·항목 입력 창). 막대는 상자 위에 늘 붙어 있다.
 * 바깥에서 값이 바뀌면(페이지 위에서 같은 글을 고친 경우) 그 값으로 바꾼다. 자기가 낸 값이면 그대로 둔다 (커서가 튀지 않게).
 */
import './rich.css';
import { Editor } from '@tiptap/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { RichDoc, RichLine } from '../../shared/types';
import { useEd } from '../ectx';
import { uploadStill } from '../fields';
import { docToPM, lineToPM, pmToDoc, pmToLine } from './convert';
import { docExtensions, lineExtensions } from './extensions';
import { insertImageTr } from './image';
import { replaceDocTr } from './sync';
import { Toolbar } from './Toolbar';

type Props =
  | { kind: 'line'; value: RichLine; onChange: (v: RichLine) => void; placeholder?: string }
  | { kind: 'doc'; value: RichDoc; onChange: (v: RichDoc) => void; placeholder?: string; images?: boolean };

const toPM = (p: Props) => (p.kind === 'line' ? lineToPM(p.value) : docToPM(p.value));

export function RichBox(p: Props) {
  const ed = useEd();
  const host = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const last = useRef(JSON.stringify(p.value));
  const onChange = useRef(p.onChange as (v: RichLine | RichDoc) => void);
  onChange.current = p.onChange as (v: RichLine | RichDoc) => void;

  useEffect(() => {
    const isLine = p.kind === 'line';
    const e = new Editor({
      element: { mount: host.current! },
      extensions: isLine
        ? lineExtensions({ placeholder: p.placeholder, onEnter: () => {} })
        : docExtensions({ placeholder: p.placeholder, mediaBase: ed.mediaBase }),
      content: toPM(p),
      onUpdate: ({ editor: x }) => {
        const v = isLine ? pmToLine(x.getJSON()) : pmToDoc(x.getJSON());
        const s = JSON.stringify(v);
        if (s === last.current) return;
        last.current = s;
        onChange.current(v);
      },
    });
    setEditor(e);
    return () => e.destroy();
  }, []);

  // 그린 바로 그때 맞춘다. useEffect면 Preact가 미뤄 둔 효과를 다음 그리기 때 옛 값으로 돌려서,
  // 빨리 친 글자가 옛 값으로 덮여 사라진다 (그사이 last는 이미 새 값).
  useLayoutEffect(() => {
    if (!editor) return;
    const s = JSON.stringify(p.value);
    if (s === last.current) return;
    last.current = s;
    editor.view.dispatch(replaceDocTr(editor.state, editor.schema.nodeFromJSON(toPM(p))));
  }, [editor, p.value]);

  const image = () => {
    if (!editor) return;
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = 'image/*';
    i.onchange = async () => {
      const f = i.files?.[0];
      if (!f) return;
      setBusy(true);
      try {
        const m = await uploadStill(f);
        // 올리는 동안 창을 닫았으면 넣을 곳이 없다
        if (editor.isDestroyed) return;
        editor.view.dispatch(insertImageTr(editor.state, { key: m.key, mtype: m.type === 'gif' ? 'gif' : null, width: m.w || null, height: m.h || null }));
        editor.commands.focus();
      } catch (err) {
        ed.error(err, '이미지를 올리지 못했어요');
      } finally {
        setBusy(false);
      }
    };
    i.click();
  };

  return (
    <div class={`erbox erbox--${p.kind}`}>
      {editor && <Toolbar editor={editor} mode={p.kind} onImage={p.kind === 'doc' && p.images ? image : undefined} busy={busy} />}
      <div ref={host} class="erbox__ed" />
    </div>
  );
}
