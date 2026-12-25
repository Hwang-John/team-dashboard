import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

/** 배포 빌드에만 보안 정책(CSP)을 넣는다. 허용된 곳(내 Supabase)으로만 통신 가능 */
function csp(supabaseUrl: string): Plugin {
  const host = supabaseUrl ? new URL(supabaseUrl).host : '*.supabase.co'
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://${host}`,
    "font-src 'self' data:",
    `connect-src 'self' https://${host} wss://${host}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    'upgrade-insecure-requests',
  ].join('; ')
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`),
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    base: env.BASE_PATH || '/',
    plugins: [react(), csp(env.VITE_SUPABASE_URL ?? '')],
  }
})
