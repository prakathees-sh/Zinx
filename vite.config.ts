import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, normalizePath } from 'vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { transformSrcCjsToEsm } from './scripts/srcCjsDevTransform.mjs'

const require = createRequire(import.meta.url)
const { contentSecurityPolicy } = require('./desktop/security.cjs') as {
  contentSecurityPolicy: (developmentOrigin: string | null) => string
}

function srcCjsDevPlugin(): Plugin {
  let srcDir = ''

  return {
    name: 'zinx-dev-cjs-to-esm',
    apply: 'serve',
    enforce: 'pre',
    configResolved(config) {
      srcDir = `${normalizePath(path.resolve(config.root, 'src'))}/`
    },
    transform(code, id) {
      const cleanId = normalizePath(id.split('?', 1)[0])
      if (!cleanId.endsWith('.cjs') || !cleanId.startsWith(srcDir)) return null
      return {
        code: transformSrcCjsToEsm(code, cleanId),
        map: null,
      }
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [
    srcCjsDevPlugin(),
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
