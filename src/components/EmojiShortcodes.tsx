import { useEffect, useRef, useState } from 'react'
import { exactShortcode, searchShortcodes } from '../lib/shortcodes'

/**
 * 어디서든 :smile: 처럼 이모지를 쓸 수 있게 해 주는 전역 도우미 (슬랙과 같은 방식)
 * - ':sm' 까지 치면 후보가 뜨고, 위/아래 화살표 + Enter(또는 Tab)나 터치로 고른다
 * - ':smile:' 처럼 닫는 콜론까지 치면 바로 이모지로 바뀐다
 * - 일반 입력칸, 여러 줄 입력칸, 서식 편집기(메모·업무 설명) 모두 같은 방식으로 동작
 */
type Ctx = { el: HTMLElement; text: string }
type Hit = { e: string; name: string }

const OPEN_RE = /(^|[\s(])(:([a-z0-9_+\-가-힣]{2,20}))$/i
const CLOSED_RE = /(^|[\s(])(:([a-z0-9_+\-가-힣]{2,20}):)$/i
const TEXT_TYPES = new Set(['text', 'search', 'email', 'url', ''])

/** 커서 바로 앞까지의 글자와, 그 글자를 담은 칸을 구한다 */
function beforeCaret(target: EventTarget | null): Ctx | null {
  const el = target as HTMLElement | null
  if (!el) return null
  if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT_TYPES.has(el.type))) {
    if (el.selectionStart == null || el.selectionStart !== el.selectionEnd) return null
    return { el, text: el.value.slice(0, el.selectionStart) }
  }
  if (el.isContentEditable) {
    const sel = window.getSelection()
    if (!sel || !sel.isCollapsed || !sel.anchorNode || sel.anchorNode.nodeType !== Node.TEXT_NODE) return null
    return { el, text: (sel.anchorNode as Text).data.slice(0, sel.anchorOffset) }
  }
  return null
}

/** 커서 앞 len글자를 emoji로 바꾼다 (되돌리기도 되도록 브라우저 편집 명령 사용) */
function replaceBefore(ctx: Ctx, len: number, emoji: string) {
  const el = ctx.el
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
    const end = el.selectionStart ?? 0
    el.focus()
    el.setSelectionRange(end - len, end)
    if (!document.execCommand('insertText', false, emoji)) {
      // 편집 명령이 막힌 브라우저: 값을 직접 바꾸고 입력 이벤트를 보내 화면 상태와 맞춘다
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!
      setter.call(el, el.value.slice(0, end - len) + emoji + el.value.slice(end))
      el.setSelectionRange(end - len + emoji.length, end - len + emoji.length)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    return
  }
  const sel = window.getSelection()
  const node = sel?.anchorNode
  if (!sel || !node) return
  const off = sel.anchorOffset
  sel.setBaseAndExtent(node, off - len, node, off)
  document.execCommand('insertText', false, emoji)
}

export function EmojiShortcodes() {
  const [hits, setHits] = useState<Hit[]>([])
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState<{ left: number; top: number; width: number; above: boolean } | null>(null)
  const ctxRef = useRef<{ ctx: Ctx; len: number } | null>(null)
  const state = useRef({ hits, active })
  state.current = { hits, active }

  useEffect(() => {
    const close = () => { setHits([]); ctxRef.current = null }

    const check = (target: EventTarget | null) => {
      const ctx = beforeCaret(target)
      if (!ctx) return close()
      const closed = CLOSED_RE.exec(ctx.text)
      if (closed) {
        const emoji = exactShortcode(closed[3])
        if (emoji) {
          replaceBefore(ctx, closed[2].length, emoji)
          return close()
        }
      }
      const open = OPEN_RE.exec(ctx.text)
      if (!open) return close()
      const found = searchShortcodes(open[3])
      if (!found.length) return close()
      ctxRef.current = { ctx, len: open[2].length }
      const r = ctx.el.getBoundingClientRect()
      const room = window.innerHeight - r.bottom
      setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 268)), top: room < 260 ? r.top : r.bottom, width: Math.min(260, window.innerWidth - 16), above: room < 260 })
      setHits(found)
      setActive(0)
    }

    const onInput = (e: Event) => {
      if ((e as InputEvent).isComposing) return // 한글 조합 중에는 끝난 뒤에 확인
      const t = e.target
      // 일반 입력칸은 값이 이미 바뀐 상태라 바로 확인, 서식 편집기는 편집기가 글자를 처리한 다음에 확인
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) check(t)
      else setTimeout(() => check(t), 0)
    }
    const onCompositionEnd = (e: Event) => { const t = e.target; setTimeout(() => check(t), 0) }

    const pick = (h: Hit) => {
      const c = ctxRef.current
      if (!c) return
      replaceBefore(c.ctx, c.len, h.e)
      close()
    }

    const onKey = (e: KeyboardEvent) => {
      const { hits: hs, active: a } = state.current
      if (!hs.length) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation()
        setActive((a + (e.key === 'ArrowDown' ? 1 : hs.length - 1)) % hs.length)
      } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
        e.preventDefault(); e.stopPropagation()
        pick(hs[a])
      } else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation()
        close()
      }
    }
    const onPointer = (e: PointerEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('[data-emoji-hit]') as HTMLElement | null
      if (!el) return close()
      e.preventDefault() // 입력칸의 포커스를 유지
      const h = state.current.hits[Number(el.dataset.emojiHit)]
      if (h) pick(h)
    }
    const onBlur = () => setTimeout(() => { if (!document.activeElement || document.activeElement === document.body) close() }, 0)

    document.addEventListener('input', onInput, true)
    document.addEventListener('compositionend', onCompositionEnd, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('focusout', onBlur, true)
    window.addEventListener('scroll', close, true)
    return () => {
      document.removeEventListener('input', onInput, true)
      document.removeEventListener('compositionend', onCompositionEnd, true)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('focusout', onBlur, true)
      window.removeEventListener('scroll', close, true)
    }
  }, [])

  if (!hits.length || !pos) return null
  return (
    <ul className="emoji-suggest" onMouseDown={(e) => e.preventDefault()} role="listbox" aria-label="이모지 추천" style={{ left: pos.left, width: pos.width, ...(pos.above ? { bottom: window.innerHeight - pos.top + 4 } : { top: pos.top + 4 }) }}>
      {hits.map((h, i) => (
        <li key={h.e + h.name} role="option" aria-selected={i === active} data-emoji-hit={i} className={i === active ? 'on' : ''}>
          <span className="es-e">{h.e}</span>
          <span className="es-n">:{h.name}:</span>
        </li>
      ))}
    </ul>
  )
}
