import { useEffect, useRef, useState, type ReactNode } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { Placeholder } from '@tiptap/extensions'
import { Extension, InputRule } from '@tiptap/core'
import { exactShortcode } from '../lib/shortcodes'
import { IconLink } from './icons'

/** 링크는 웹 주소·메일만 허용 (javascript:, data: 같은 위험한 주소는 거부) */
const SAFE_URL = /^(https?:\/\/|mailto:)/i

/** 사용자가 입력한 주소 정리: 앞뒤 공백 제거, 프로토콜 없으면 https:// 붙임. 쓸 수 없으면 null */
function normalizeUrl(raw: string): string | null {
  const v = raw.trim()
  if (!v || /\s/.test(v)) return null
  if (SAFE_URL.test(v)) return v
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null
  return 'https://' + v
}

type LinkDraft = { from: number; to: number; text: string; url: string; editing: boolean }

/** ':smile:' 처럼 닫는 콜론까지 치는 순간 이모지로 바꾼다 (빠르게 쳐도 정확하게 동작) */
const EmojiShortcode = Extension.create({
  name: 'emojiShortcode',
  addInputRules() {
    return [
      new InputRule({
        find: /(^|\s)(:([a-z0-9_+\-가-힣]{2,20}):)$/i,
        handler: ({ state, range, match }) => {
          const emoji = exactShortcode(match[3])
          if (!emoji) return null
          state.tr.insertText(match[1] + emoji, range.from, range.to)
        },
      }),
    ]
  },
})

/** 편집기·보기 공통 설정. 한 번 Enter(줄바꿈)도 그대로 줄바꿈으로 보이게 함 */
function makeExtensions(placeholder = '') {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      underline: false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true, // 글자를 고른 채 주소를 붙여넣으면 그 글자에 링크
        defaultProtocol: 'https',
        isAllowedUri: (url, ctx) => SAFE_URL.test(url) && ctx.defaultValidate(url),
        shouldAutoLink: (url) => SAFE_URL.test(url) || /^www\./i.test(url),
        HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' },
      },
    }),
    TaskList,
    TaskItem.configure({ nested: true }),
    Placeholder.configure({ placeholder }),
    EmojiShortcode,
    Markdown.configure({ markedOptions: { gfm: true, breaks: true } }),
  ]
}

/** 읽기 전용 표시 (서식·링크 그대로, 수정 불가) */
export function MarkdownView({ text, className }: { text: string; className?: string }) {
  const editor = useEditor({
    extensions: makeExtensions(),
    content: text,
    contentType: 'markdown',
    editable: false,
    editorProps: { attributes: { class: 'md md-view' + (className ? ' ' + className : '') } },
  })
  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.getMarkdown() !== text) editor.commands.setContent(text, { contentType: 'markdown' })
  }, [editor, text])
  return <EditorContent editor={editor} />
}

const COMPACT = new Set(['bold', 'italic', 'strike', 'bullet', 'task'])

function Toolbar({ editor, onLink, compact }: { editor: Editor; onLink: () => void; compact?: boolean }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      strike: e.isActive('strike'),
      heading: e.isActive('heading', { level: 3 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      task: e.isActive('taskList'),
      quote: e.isActive('blockquote'),
      code: e.isActive('code'),
      link: e.isActive('link'),
    }),
  })
  const c = () => editor.chain().focus()
  const tools: { key: keyof typeof s; label: ReactNode; title: string; run: () => void }[] = [
    { key: 'bold', label: <b>B</b>, title: '굵게 (Ctrl+B)', run: () => c().toggleBold().run() },
    { key: 'italic', label: <i>I</i>, title: '기울임 (Ctrl+I)', run: () => c().toggleItalic().run() },
    { key: 'strike', label: <s>S</s>, title: '취소선', run: () => c().toggleStrike().run() },
    { key: 'heading', label: 'H', title: '제목', run: () => c().toggleHeading({ level: 3 }).run() },
    { key: 'bullet', label: '•', title: '글머리 목록 ("- " 입력)', run: () => c().toggleBulletList().run() },
    { key: 'ordered', label: '1.', title: '번호 목록 ("1. " 입력)', run: () => c().toggleOrderedList().run() },
    { key: 'task', label: '☑', title: '체크리스트 ("[] " 입력)', run: () => c().toggleTaskList().run() },
    { key: 'quote', label: '❝', title: '인용 ("> " 입력)', run: () => c().toggleBlockquote().run() },
    { key: 'code', label: '</>', title: '코드', run: () => c().toggleCode().run() },
  ]
  return (
    <div className="md-tools" role="toolbar" aria-label="서식">
      {tools.filter((t) => !compact || COMPACT.has(t.key)).map((t) => (
        <button key={t.key} type="button" className={s[t.key] ? 'on' : ''} aria-pressed={s[t.key]} title={t.title} aria-label={t.title} onMouseDown={(e) => e.preventDefault()} onClick={t.run}>
          {t.label}
        </button>
      ))}
      <button type="button" className={'md-link-btn' + (s.link ? ' on' : '')} title="링크 넣기 (Ctrl+K)" aria-label="링크 넣기" onMouseDown={(e) => e.preventDefault()} onClick={onLink}>
        <IconLink size={15} />{!compact && ' 링크'}
      </button>
    </div>
  )
}

/** 커서가 링크 위에 있을 때: 주소 보기 / 열기 / 수정 / 해제 */
function LinkBar({ editor, onEdit }: { editor: Editor; onEdit: () => void }) {
  const href = useEditorState({ editor, selector: ({ editor: e }) => (e.isActive('link') ? (e.getAttributes('link').href as string) : null) })
  if (!href) return null
  return (
    <div className="md-linkbar">
      <span className="md-linkbar-url" title={href}>🔗 {href}</span>
      {SAFE_URL.test(href) && <a className="btn small" href={href} target="_blank" rel="noopener noreferrer">열기</a>}
      <button type="button" className="btn small" onClick={onEdit}>수정</button>
      <button type="button" className="btn small" onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()}>해제</button>
    </div>
  )
}

/** 쓰는 즉시 서식이 보이는 설명 입력칸. 저장은 마크다운 글자로 한다 */
export function MarkdownEditor({ value, onChange, placeholder, maxLength = 5000, compact, autoFocus, onSubmit, onCancel }: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  maxLength?: number
  /** 좁은 곳(팀 공유사항)용: 서식 버튼을 줄이고 칸을 낮게 */
  compact?: boolean
  autoFocus?: boolean
  /** Ctrl+Enter */
  onSubmit?: () => void
  /** Esc */
  onCancel?: () => void
}) {
  const [link, setLink] = useState<LinkDraft | null>(null)
  const [linkError, setLinkError] = useState('')
  const [length, setLength] = useState(value.length)
  const openLinkRef = useRef<() => void>(() => {})
  const keysRef = useRef({ onSubmit, onCancel })
  useEffect(() => {
    keysRef.current = { onSubmit, onCancel }
  })

  const editor = useEditor({
    extensions: makeExtensions(placeholder),
    content: value,
    contentType: 'markdown',
    autofocus: autoFocus ? 'end' : false,
    editorProps: {
      attributes: { class: 'md md-input' + (compact ? ' compact' : ''), 'aria-label': compact ? '메모' : '설명' },
      handleKeyDown: (_view, e) => {
        const mod = e.ctrlKey || e.metaKey
        if (mod && e.key.toLowerCase() === 'k') {
          e.preventDefault()
          openLinkRef.current()
          return true
        }
        if (mod && e.key === 'Enter' && keysRef.current.onSubmit) {
          e.preventDefault()
          keysRef.current.onSubmit()
          return true
        }
        if (e.key === 'Escape' && keysRef.current.onCancel) {
          e.stopPropagation()
          keysRef.current.onCancel()
          return true
        }
        return false
      },
    },
    onUpdate: ({ editor: e }) => {
      const md = e.isEmpty ? '' : e.getMarkdown()
      setLength(md.length)
      onChange(md)
    },
  })

  const openLink = () => {
    if (!editor) return
    setLinkError('')
    const wasLink = editor.isActive('link')
    if (wasLink) editor.chain().extendMarkRange('link').run()
    const { from, to } = editor.state.selection
    const text = editor.state.doc.textBetween(from, to, ' ')
    setLink({ from, to, text, url: wasLink ? (editor.getAttributes('link').href as string) ?? '' : SAFE_URL.test(text.trim()) ? text.trim() : '', editing: wasLink })
  }
  openLinkRef.current = openLink

  const applyLink = () => {
    if (!editor || !link) return
    const href = normalizeUrl(link.url)
    if (!href) return setLinkError('http(s)로 시작하는 웹 주소를 넣어 주세요.')
    const text = link.text.trim() || href
    const chain = editor.chain().focus().setTextSelection({ from: link.from, to: link.to })
    if (link.from !== link.to && text === link.text.trim()) {
      chain.setLink({ href }).run() // 고른 글자 그대로 링크
    } else {
      chain.insertContent({ type: 'text', text, marks: [{ type: 'link', attrs: { href } }] }).unsetMark('link').run()
    }
    setLink(null)
  }

  if (!editor) return null
  return (
    <div className="md-editor">
      <Toolbar editor={editor} onLink={openLink} compact={compact} />
      {link && (
        <div className={'md-link' + (compact ? ' compact' : '')} role="group" aria-label="링크 넣기">
          <input placeholder="표시할 글자 (비우면 주소 그대로)" value={link.text} maxLength={200} onChange={(e) => setLink({ ...link, text: e.target.value })} aria-label="표시할 글자" />
          <input
            placeholder="https://"
            value={link.url}
            autoFocus
            inputMode="url"
            aria-label="링크 주소"
            onChange={(e) => { setLinkError(''); setLink({ ...link, url: e.target.value }) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); applyLink() }
              if (e.key === 'Escape') { e.stopPropagation(); setLink(null); editor.commands.focus() }
            }}
          />
          <div className="md-link-actions">
            {linkError && <span className="hint error">{linkError}</span>}
            <span className="spacer" />
            <button type="button" className="btn small" onClick={() => { setLink(null); editor.commands.focus() }}>취소</button>
            <button type="button" className="btn small primary" onClick={applyLink} disabled={!link.url.trim()}>{link.editing ? '링크 바꾸기' : '링크 걸기'}</button>
          </div>
        </div>
      )}
      {!link && <LinkBar editor={editor} onEdit={openLink} />}
      <EditorContent editor={editor} className="md-box" />
      {length > maxLength && <p className="hint error">내용이 너무 길어요 ({length.toLocaleString()} / {maxLength.toLocaleString()}자). 조금 줄여야 저장할 수 있어요.</p>}
    </div>
  )
}
