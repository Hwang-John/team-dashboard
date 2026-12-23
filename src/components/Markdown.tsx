import { useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'

/** 링크는 웹 주소·메일만 허용 (javascript: 같은 위험한 주소는 비움) */
function safeUrl(url: string): string {
  const u = defaultUrlTransform(url)
  return /^(https?:\/\/|mailto:)/i.test(u) ? u : ''
}

/** 사용자가 입력한 주소 정리: 앞뒤 공백 제거, 프로토콜 없으면 https:// 붙임. 쓸 수 없으면 null */
function normalizeUrl(raw: string): string | null {
  const v = raw.trim()
  if (!v || /\s/.test(v)) return null
  if (/^(https?:\/\/|mailto:)/i.test(v)) return v
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null // javascript:, data: 등은 거부
  return 'https://' + v
}

/** 마크다운 표시. 글 속 HTML은 실행하지 않고, 그림은 넣지 않음 */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        urlTransform={safeUrl}
        disallowedElements={['img']}
        unwrapDisallowed
        components={{
          a: ({ node: _node, href, children, ...rest }) =>
            href ? <a {...rest} href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  )
}

type Tool = { label: ReactNode; title: string; run: () => void }

/** 작성/미리보기 + 서식 버튼이 있는 마크다운 입력칸 */
export function MarkdownEditor({ value, onChange, startInPreview, placeholder, maxLength = 5000 }: {
  value: string
  onChange: (v: string) => void
  startInPreview?: boolean
  placeholder?: string
  maxLength?: number
}) {
  const [preview, setPreview] = useState(!!startInPreview && !!value.trim())
  const ta = useRef<HTMLTextAreaElement>(null)
  // 링크 넣기 칸
  const [link, setLink] = useState<{ start: number; end: number; text: string; url: string } | null>(null)
  const [linkError, setLinkError] = useState('')

  /** 바꾼 글을 반영하고 커서/선택 위치를 되돌림 */
  const apply = (next: string, selStart: number, selEnd: number) => {
    onChange(next.slice(0, maxLength))
    requestAnimationFrame(() => {
      const el = ta.current
      if (!el) return
      el.focus()
      el.setSelectionRange(selStart, selEnd)
    })
  }

  const sel = () => {
    const el = ta.current!
    return { s: el.selectionStart, e: el.selectionEnd, picked: value.slice(el.selectionStart, el.selectionEnd) }
  }

  /** 선택한 글자를 앞뒤 기호로 감싸기 (이미 감싸져 있으면 풀기) */
  const wrap = (mark: string, sample: string) => {
    const { s, e, picked } = sel()
    if (value.slice(s - mark.length, s) === mark && value.slice(e, e + mark.length) === mark) {
      return apply(value.slice(0, s - mark.length) + picked + value.slice(e + mark.length), s - mark.length, e - mark.length)
    }
    const inner = picked || sample
    apply(value.slice(0, s) + mark + inner + mark + value.slice(e), s + mark.length, s + mark.length + inner.length)
  }

  /** 선택한 줄마다 앞에 기호 붙이기 (모두 붙어 있으면 떼기) */
  const prefix = (make: (i: number) => string, pattern: RegExp) => {
    const { s, e } = sel()
    const lineStart = value.lastIndexOf('\n', s - 1) + 1
    const nl = value.indexOf('\n', e)
    const lineEnd = nl === -1 ? value.length : nl
    const lines = value.slice(lineStart, lineEnd).split('\n')
    const all = lines.every((l) => pattern.test(l))
    const out = lines.map((l, i) => (all ? l.replace(pattern, '') : make(i) + l.replace(pattern, ''))).join('\n')
    apply(value.slice(0, lineStart) + out + value.slice(lineEnd), lineStart, lineStart + out.length)
  }

  const openLink = () => {
    const { s, e, picked } = sel()
    setLinkError('')
    setLink({ start: s, end: e, text: picked, url: /^https?:\/\//i.test(picked.trim()) ? picked.trim() : '' })
  }

  const insertLink = () => {
    if (!link) return
    const url = normalizeUrl(link.url)
    if (!url) return setLinkError('http(s)로 시작하는 웹 주소를 넣어 주세요.')
    const text = (link.text.trim() || url).replace(/[[\]]/g, '')
    const md = `[${text}](${url.replace(/[()\s]/g, (c) => encodeURIComponent(c))})`
    setLink(null)
    apply(value.slice(0, link.start) + md + value.slice(link.end), link.start + 1, link.start + 1 + text.length)
  }

  const tools: Tool[] = [
    { label: <b>B</b>, title: '굵게 (Ctrl+B)', run: () => wrap('**', '굵은 글씨') },
    { label: <i>I</i>, title: '기울임 (Ctrl+I)', run: () => wrap('*', '기울인 글씨') },
    { label: <s>S</s>, title: '취소선', run: () => wrap('~~', '취소할 글씨') },
    { label: 'H', title: '제목', run: () => prefix(() => '### ', /^#{1,6} /) },
    { label: '•', title: '글머리 목록', run: () => prefix(() => '- ', /^[-*] (?!\[[ xX]\] )/) },
    { label: '1.', title: '번호 목록', run: () => prefix((i) => `${i + 1}. `, /^\d+\. /) },
    { label: '☑', title: '체크리스트', run: () => prefix(() => '- [ ] ', /^- \[[ xX]\] /) },
    { label: '❝', title: '인용', run: () => prefix(() => '> ', /^> /) },
    { label: '</>', title: '코드', run: () => wrap('`', '코드') },
  ]

  return (
    <div className="md-editor">
      <div className="md-bar">
        <div className="md-tabs" role="tablist" aria-label="설명 보기 방식">
          <button type="button" role="tab" aria-selected={!preview} className={!preview ? 'on' : ''} onClick={() => setPreview(false)}>작성</button>
          <button type="button" role="tab" aria-selected={preview} className={preview ? 'on' : ''} onClick={() => { setLink(null); setPreview(true) }}>미리보기</button>
        </div>
        {!preview && (
          <div className="md-tools" role="toolbar" aria-label="서식">
            {tools.map((t) => (
              <button key={t.title} type="button" title={t.title} aria-label={t.title} onMouseDown={(e) => e.preventDefault()} onClick={t.run}>{t.label}</button>
            ))}
            <button type="button" className="md-link-btn" title="링크 넣기 (Ctrl+K)" aria-label="링크 넣기" onMouseDown={(e) => e.preventDefault()} onClick={openLink}>🔗 링크</button>
          </div>
        )}
      </div>

      {link && !preview && (
        <div className="md-link" role="group" aria-label="링크 넣기">
          <input placeholder="표시할 글자 (비우면 주소 그대로)" value={link.text} maxLength={200} onChange={(e) => setLink({ ...link, text: e.target.value })} aria-label="표시할 글자" />
          <input
            placeholder="https://"
            value={link.url}
            autoFocus
            inputMode="url"
            aria-label="링크 주소"
            onChange={(e) => { setLinkError(''); setLink({ ...link, url: e.target.value }) }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); insertLink() }
              if (e.key === 'Escape') { e.stopPropagation(); setLink(null) }
            }}
          />
          <div className="md-link-actions">
            {linkError && <span className="hint error">{linkError}</span>}
            <span className="spacer" />
            <button type="button" className="btn small" onClick={() => setLink(null)}>취소</button>
            <button type="button" className="btn small primary" onClick={insertLink} disabled={!link.url.trim()}>링크 걸기</button>
          </div>
        </div>
      )}

      {preview ? (
        <div className="md-preview" onDoubleClick={() => setPreview(false)} title="두 번 누르면 수정">
          {value.trim() ? <Markdown text={value} /> : <p className="muted">작성된 설명이 없어요.</p>}
        </div>
      ) : (
        <textarea
          ref={ta}
          rows={8}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-label="설명"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (!(e.ctrlKey || e.metaKey)) return
            const k = e.key.toLowerCase()
            if (k === 'b') { e.preventDefault(); wrap('**', '굵은 글씨') }
            else if (k === 'i') { e.preventDefault(); wrap('*', '기울인 글씨') }
            else if (k === 'k') { e.preventDefault(); openLink() }
          }}
          onPaste={(e) => {
            // 글자를 고른 채 주소를 붙여넣으면 그 글자에 링크가 걸림
            const { s, e: end, picked } = sel()
            const pasted = e.clipboardData.getData('text').trim()
            if (!picked || picked.includes('\n') || !/^https?:\/\/\S+$/i.test(pasted)) return
            e.preventDefault()
            const md = `[${picked.replace(/[[\]]/g, '')}](${pasted.replace(/[()]/g, (c) => encodeURIComponent(c))})`
            apply(value.slice(0, s) + md + value.slice(end), s + md.length, s + md.length)
          }}
        />
      )}
      {!preview && (
        <p className="hint">마크다운 서식을 쓸 수 있어요. 글자를 고른 뒤 🔗 링크를 누르거나, 고른 채로 주소를 붙여넣으면 하이퍼링크가 걸려요.</p>
      )}
    </div>
  )
}
