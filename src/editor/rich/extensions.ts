/**
 * 서식 편집에 쓰는 Tiptap 확장 묶음. 이름은 convert.ts와 같다.
 *   한 줄 글(lineExtensions): 문단 하나 + Shift+Enter 줄바꿈, Enter는 onEnter
 *   긴 글(docExtensions): 문단·소제목(h3)·점/번호 목록·이미지
 * 붙여넣기는 아래 parse 규칙만 지난다: 모르는 글꼴·크기는 버리고, 색은 #rrggbb로 바꿀 수 있고 어두운 바탕에서 읽힐 때만, 이미지는 우리 것(data-key)만.
 */
import { Extension, Mark, Node, type Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Image from '@tiptap/extension-image';
import { Placeholder } from '@tiptap/extensions';
import { Fragment, Slice, type Node as PMNode, type Schema } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import { COLOR_TOKENS, FONT_IDS, SIZE_STEPS, cleanHref } from '../../shared/rich';
import { richImgSrc } from '../../components/richtext';
import { fontIdFromFamily, pastedColor } from './convert';

/** 포인트 강조 (방문자 화면의 em.hl). italic의 em보다 먼저 잡히게 우선순위를 높인다 */
const Hl = Mark.create({
  name: 'hl',
  priority: 1100,
  parseHTML() {
    return [{ tag: 'em.hl' }];
  },
  renderHTML() {
    return ['em', { class: 'hl' }, 0];
  },
});

const fromClass = (el: HTMLElement, prefix: string, allowed: readonly string[]): string | null => {
  for (const c of Array.from(el.classList)) {
    const v = c.slice(prefix.length);
    if (c.startsWith(prefix) && allowed.includes(v)) return v;
  }
  return null;
};

/** 색·글꼴·크기. 값은 저장 형식의 id 그대로, 그리는 클래스는 방문자 화면과 같다 */
const RichTextStyle = TextStyle.extend({
  parseHTML() {
    return [
      {
        tag: 'span',
        consuming: false,
        getAttrs: (el) => {
          const e = el as HTMLElement;
          return e.hasAttribute('style') || /\brt-[cfs]-/.test(e.className) ? {} : false;
        },
      },
    ];
  },
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (el) => fromClass(el, 'rt-c-', COLOR_TOKENS) ?? pastedColor(el.style.color),
        renderHTML: (at) => (!at.color ? {} : String(at.color).startsWith('#') ? { style: `color:${at.color}` } : { class: `rt-c-${at.color}` }),
      },
      font: {
        default: null,
        parseHTML: (el) => fromClass(el, 'rt-f-', FONT_IDS) ?? fontIdFromFamily(el.style.fontFamily),
        renderHTML: (at) => (at.font ? { class: `rt-f-${at.font}` } : {}),
      },
      size: {
        default: null,
        parseHTML: (el) => fromClass(el, 'rt-s-', SIZE_STEPS),
        renderHTML: (at) => (at.size ? { class: `rt-s-${at.size}` } : {}),
      },
    };
  },
});

const LINK = {
  openOnClick: false,
  autolink: false,
  linkOnPaste: false,
  HTMLAttributes: { target: null, rel: null },
  isAllowedUri: (url: string) => cleanHref(url) !== null,
};

/** 한 줄 글의 문서: 문단 하나 */
const LineDoc = Node.create({ name: 'doc', topNode: true, content: 'paragraph' });

/**
 * 한 줄 칸에 붙여 넣을 조각: 여러 문단(여러 줄 글자·표 칸·목록 등이 문단으로 읽힌 것)은 줄바꿈으로 이은 한 문단으로.
 * 그냥 두면 문서가 문단 하나만 받아서 둘째 문단부터 버려진다. 빈 문단은 뺀다. 문단이 하나 이하면 그대로.
 */
export function flattenToLine(slice: Slice, schema: Schema): Slice {
  const blocks: PMNode[] = [];
  slice.content.descendants((n) => {
    if (!n.isTextblock) return true;
    blocks.push(n);
    return false;
  });
  if (blocks.length < 2) return slice;
  const inline: PMNode[] = [];
  for (const b of blocks) {
    if (!b.content.size) continue;
    if (inline.length) inline.push(schema.nodes.hardBreak.create());
    b.content.forEach((n) => inline.push(n));
  }
  return new Slice(Fragment.from(schema.nodes.paragraph.create(null, inline)), 1, 1);
}

const LinePaste = Extension.create({
  name: 'linePaste',
  addProseMirrorPlugins() {
    const schema = this.editor.schema;
    return [new Plugin({ props: { transformPasted: (slice) => flattenToLine(slice, schema) } })];
  },
});

const placeholder = (text?: string) => Placeholder.configure({ placeholder: text ?? '글자 입력' });

export function lineExtensions(o: { placeholder?: string; onEnter: () => void }): Extensions {
  return [
    LineDoc,
    StarterKit.configure({
      document: false,
      heading: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      listKeymap: false,
      blockquote: false,
      code: false,
      codeBlock: false,
      horizontalRule: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
      link: LINK,
    }),
    Hl,
    RichTextStyle,
    TextAlign.configure({ types: ['paragraph'], alignments: ['left', 'center', 'right'] }),
    placeholder(o.placeholder),
    LinePaste,
    Extension.create({
      name: 'lineEnter',
      priority: 1000,
      addKeyboardShortcuts() {
        return {
          Enter: () => {
            o.onEnter();
            return true;
          },
        };
      },
    }),
  ];
}

const num = (v: string | null) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);

/** 긴 글 속 이미지 (key로 주소를 만든다). 바깥에서 붙여넣은 이미지는 data-key가 없어 빠진다 */
function richImage(mediaBase: string) {
  return Image.extend({
    addAttributes() {
      return {
        key: { default: null },
        mtype: { default: null },
        src: { default: null },
        alt: { default: null },
        width: { default: null },
        height: { default: null },
      };
    },
    parseHTML() {
      return [
        {
          tag: 'img[data-key]',
          getAttrs: (el) => {
            const e = el as HTMLElement;
            return {
              key: e.dataset.key ?? null,
              mtype: e.dataset.mtype === 'gif' ? 'gif' : null,
              alt: e.getAttribute('alt') || null,
              width: num(e.getAttribute('width')),
              height: num(e.getAttribute('height')),
            };
          },
        },
      ];
    },
    renderHTML({ node }) {
      const a = node.attrs;
      const src = richImgSrc(mediaBase, { key: a.key ?? undefined, type: a.mtype === 'gif' ? 'gif' : undefined, src: a.src ?? undefined });
      return ['img', { src, alt: a.alt ?? '', 'data-key': a.key, 'data-mtype': a.mtype, width: a.width, height: a.height }];
    },
  }).configure({ inline: false, allowBase64: false });
}

export function docExtensions(o: { placeholder?: string; mediaBase: string }): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [3] },
      blockquote: false,
      code: false,
      codeBlock: false,
      horizontalRule: false,
      link: LINK,
    }),
    Hl,
    RichTextStyle,
    TextAlign.configure({ types: ['paragraph', 'heading'], alignments: ['left', 'center', 'right'] }),
    richImage(o.mediaBase),
    placeholder(o.placeholder),
    // 저장 형식에 목록 단계가 없어서 목록 안 Tab 들여쓰기는 끈다 (목록 밖 Tab은 다음 칸으로)
    Extension.create({
      name: 'noListIndent',
      priority: 1000,
      addKeyboardShortcuts() {
        return {
          Tab: () => this.editor.isActive('listItem'),
          'Shift-Tab': () => this.editor.isActive('listItem'),
        };
      },
    }),
  ];
}
