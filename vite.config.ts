import { createRequire } from 'node:module'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const require = createRequire(import.meta.url)
const { contentSecurityPolicy } = require('./desktop/security.cjs') as {
  contentSecurityPolicy: (developmentOrigin: string | null) => string
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'zinx-content-security-policy',
      transformIndexHtml(html, context) {
        const policy = contentSecurityPolicy(context.server ? 'http://127.0.0.1:5173' : null)
        return html.replace('</head>', `  <meta http-equiv="Content-Security-Policy" content="${policy}">\n  </head>`)
      },
    },
  ],
  clearScreen: false,
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
})
