import { useEffect, useState } from 'react'

/** 휴대폰 폭(760px 이하)인지. CSS의 @media (max-width: 760px)와 같은 기준 */
export const MOBILE_QUERY = '(max-width: 760px)'

export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches)
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY)
    const on = () => setMobile(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return mobile
}
