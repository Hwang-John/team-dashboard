export type Role = 'admin' | 'member'
export type Priority = 'low' | 'normal' | 'high' | 'urgent'
export type EventCategory = 'vacation' | 'work' | 'meeting' | 'other'

export interface Team {
  id: string
  name: string
  /** 내가 이 팀의 팀원인지 (운영자는 소속되지 않은 팀도 이름만 볼 수 있음) */
  member: boolean
  member_count: number
  /** 삭제한 시각 (운영자에게만 보임, 30일 뒤 완전 삭제) */
  deleted_at?: string | null
  /** 사이드바에 보이는 팀 로고 이미지 주소 */
  logo_url?: string | null
}

/** 로그인한 사람이 볼 수 있는 팀 목록 */
export interface AppContext {
  owner: boolean
  teams: Team[]
}

export interface Member {
  id: string
  name: string
  email: string | null
  role: Role
  color: string
  calendar_connected: boolean
  calendar_synced_at: string | null
  calendar_error: string | null
  calendar_email: string | null
  /** 프로필 사진 주소 */
  avatar_url?: string | null
  created_at: string
}

export interface BoardColumn {
  id: string
  name: string
  color: string
  position: number
}

export interface Task {
  id: string
  column_id: string
  title: string
  description: string
  assignee_id: string | null
  priority: Priority
  due_date: string | null
  position: number
  /** '완료' 섹션에 들어간 시각 (서버 트리거가 기록) */
  completed_at: string | null
  created_at: string
  updated_at: string
}

export interface CalEvent {
  id: string
  member_id: string | null
  title: string
  description: string
  start_at: string
  end_at: string
  all_day: boolean
  category: EventCategory
  source: 'manual' | 'google'
}

/** 팀 공유사항 메모. 작성자·시각은 서버가 기록 */
export interface Note {
  id: string
  author_id: string | null
  author_name: string
  content: string
  pinned: boolean
  pinned_at: string | null
  created_at: string
  /** 내용을 마지막으로 수정한 시각 */
  edited_at: string | null
  /** 자동 삭제 기준 시각 (작성·수정·고정 해제 때 새로 시작) */
  clock_at: string
}

/** 메모 댓글. 작성자·시각은 서버가 기록 */
export interface NoteComment {
  id: string
  note_id: string
  author_id: string | null
  author_name: string
  content: string
  created_at: string
}

/** 메모 이모지 반응 (한 사람이 같은 이모지는 한 번만) */
export interface NoteReaction {
  note_id: string
  member_id: string
  emoji: string
}

/** 업무 배정 알림 (서버가 만들고, 본인 것만 보임) */
export interface AppNotification {
  id: string
  kind: 'task_assigned'
  task_id: string | null
  actor_name: string
  title: string
  read_at: string | null
  created_at: string
}

/** 고정하지 않은 메모는 기준 시각부터 이 기간이 지나면 삭제 */
export const NOTE_TTL_DAYS = 5

export const PRIORITY_LABEL: Record<Priority, string> = {
  urgent: '긴급',
  high: '높음',
  normal: '보통',
  low: '낮음',
}

export const CATEGORY_LABEL: Record<EventCategory, string> = {
  vacation: '휴가',
  work: '업무',
  meeting: '회의',
  other: '기타',
}

export const PALETTE = [
  '#4f46e5', '#2563eb', '#0891b2', '#059669', '#16a34a', '#ca8a04',
  '#d97706', '#dc2626', '#db2777', '#9333ea', '#64748b', '#334155',
]

/** 본인(과 팀 관리자)만 볼 수 있는 연락처 */
export interface Contact {
  phone: string
  address: string
  contact_email: string
}
