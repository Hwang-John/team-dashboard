import { useCallback, useEffect, useState, type ReactNode } from 'react'
import type { Member } from '../types'
import { PALETTE } from '../types'
import { IconClose } from './icons'

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="닫기"><IconClose size={20} /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

/** 입력 창을 닫기 전에 고친 내용이 있으면 한 번 확인한다 */
export function useGuardedClose(values: unknown[], onClose: () => void): () => void {
  const [initial] = useState(() => JSON.stringify(values))
  const dirty = JSON.stringify(values) !== initial
  return useCallback(() => {
    if (dirty && !confirm('저장하지 않은 내용이 있어요. 저장하지 않고 닫을까요?')) return
    onClose()
  }, [dirty, onClose])
}

export function Avatar({ member, size = 24 }: { member?: Member | null; size?: number }) {
  if (!member) {
    return (
      <span className="avatar empty" style={{ width: size, height: size, fontSize: size * 0.45 }} title="담당자 없음">
        ?
      </span>
    )
  }
  return <AvatarFace member={member} size={size} />
}

/** 사진이 있으면 사진(정사각형으로 꽉 채움), 없거나 불러오지 못하면 이름 첫 글자 */
function AvatarFace({ member, size }: { member: Member; size: number }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (member.avatar_url && failed !== member.avatar_url) {
    return <img className="avatar" src={member.avatar_url} alt={member.name} title={member.name} width={size} height={size} onError={() => setFailed(member.avatar_url ?? null)} style={{ width: size, height: size, objectFit: 'cover' }} />
  }
  return (
    <span className="avatar" style={{ width: size, height: size, background: member.color, fontSize: size * 0.45 }} title={member.name}>
      {member.name.slice(0, 1)}
    </span>
  )
}

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="palette">
      {PALETTE.map((c) => (
        <button
          key={c}
          type="button"
          className={'swatch' + (c === value ? ' on' : '')}
          style={{ background: c }}
          onClick={() => onChange(c)}
          aria-label={`색상 ${c}`}
        />
      ))}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}
