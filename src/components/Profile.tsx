import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { resizeImage } from '../lib/image'
import type { Member } from '../types'
import type { Workspace } from '../hooks/useWorkspace'
import { Avatar, Field, Modal } from './ui'
import { IconCamera } from './icons'

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const PHONE_RE = /^[0-9+\-()\s]{0,30}$/

/** 로그인한 본인의 프로필 (사진·이름·연락처) 수정 */
export function ProfileModal({ ws, me, onClose }: { ws: Workspace; me: Member; onClose: () => void }) {
  const [name, setName] = useState(me.name)
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [contactEmail, setContactEmail] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [photo, setPhoto] = useState<{ blob: Blob; preview: string } | 'removed' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let alive = true
    api.myContact(me.id).then((c) => {
      if (!alive) return
      setPhone(c.phone)
      setAddress(c.address)
      setContactEmail(c.contact_email)
      setLoaded(true)
    }).catch((e) => {
      if (!alive) return
      setError(e instanceof Error ? e.message : '연락처를 불러오지 못했어요.')
      setLoaded(true)
    })
    return () => { alive = false }
  }, [me.id])

  useEffect(() => () => { if (photo && photo !== 'removed') URL.revokeObjectURL(photo.preview) }, [photo])

  const pick = async (file?: File) => {
    if (!file) return
    setError('')
    try {
      const blob = await resizeImage(file, 256, true)
      setPhoto({ blob, preview: URL.createObjectURL(blob) })
    } catch (e) {
      setError(e instanceof Error ? e.message : '이미지를 처리하지 못했어요.')
    }
  }

  const shown: Member = { ...me, name: name || me.name, avatar_url: photo === 'removed' ? null : photo ? photo.preview : me.avatar_url }

  const save = async () => {
    setError('')
    if (!name.trim()) return setError('이름을 입력해 주세요.')
    if (contactEmail.trim() && !EMAIL_RE.test(contactEmail.trim())) return setError('연락용 메일 형식이 올바르지 않아요.')
    if (!PHONE_RE.test(phone)) return setError('전화번호는 숫자, +, -, 괄호만 쓸 수 있어요.')
    setBusy(true)
    try {
      // 사진을 안 건드렸으면 화면 상태가 아니라 서버에 저장된 값을 그대로 유지한다
      let avatar: string | null
      if (photo === 'removed') avatar = null
      else if (photo) avatar = await api.uploadImage('avatar', ws.teamId, me.id, photo.blob)
      else avatar = await api.memberAvatar(me.id)
      await api.updateMyProfile(ws.teamId, { name: name.trim(), avatar_url: avatar, phone: phone.trim(), address: address.trim(), contact_email: contactEmail.trim() })
      if (photo && photo !== 'removed' && (await api.memberAvatar(me.id)) !== avatar) throw new Error('사진을 올렸지만 서버에 반영되지 않았어요. 잠시 후 다시 시도해 주세요.')
      if (photo) void api.cleanupImages('avatar', ws.teamId, me.id, avatar)
      await ws.reload()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '저장하지 못했어요.')
      setBusy(false)
    }
  }

  return (
    <Modal
      title="내 프로필"
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={onClose} disabled={busy}>취소</button>
          <button className="btn primary" onClick={save} disabled={busy || !loaded}>{busy ? '저장 중…' : '저장'}</button>
        </>
      }
    >
      <div className="profile-photo">
        <button type="button" className="photo-btn" onClick={() => fileRef.current?.click()} aria-label="프로필 사진 변경">
          <Avatar member={shown} size={84} />
          <span className="photo-cam"><IconCamera size={16} /></span>
        </button>
        <div className="profile-photo-actions">
          <button type="button" className="btn small" onClick={() => fileRef.current?.click()}>사진 변경</button>
          {(photo ? photo !== 'removed' : !!me.avatar_url) && <button type="button" className="btn small danger-text" onClick={() => setPhoto('removed')}>사진 삭제</button>}
          <span className="hint">PNG, JPG, WEBP · 자동으로 정사각형으로 잘려요</span>
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      <Field label="이름">
        <input value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="로그인 이메일">
        <input value={me.email ?? ''} disabled readOnly />
      </Field>
      <Field label="연락용 이메일">
        <input type="email" inputMode="email" value={contactEmail} maxLength={120} placeholder="example@company.com" onChange={(e) => setContactEmail(e.target.value)} disabled={!loaded} />
      </Field>
      <Field label="전화번호">
        <input type="tel" inputMode="tel" value={phone} maxLength={30} placeholder="010-0000-0000" onChange={(e) => setPhone(e.target.value)} disabled={!loaded} />
      </Field>
      <Field label="주소">
        <input value={address} maxLength={200} onChange={(e) => setAddress(e.target.value)} disabled={!loaded} />
      </Field>
      <p className="hint">전화번호, 주소, 연락용 이메일은 본인과 팀 관리자만 볼 수 있어요. 로그인 이메일은 바꿀 수 없어요.</p>
      {error && <p className="hint error" role="alert">{error}</p>}
    </Modal>
  )
}
