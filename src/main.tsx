import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Pretendard 웹폰트(자체 호스팅: CSP가 외부 폰트를 막으므로 번들에 포함). 쓰는 글자만 나눠 받는 subset 버전
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './index.css'
import App from './App.tsx'
import { EmojiShortcodes } from './components/EmojiShortcodes'
import { initTheme } from './lib/theme'
import './lib/pullToRefresh'

initTheme()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <EmojiShortcodes />
  </StrictMode>,
)
