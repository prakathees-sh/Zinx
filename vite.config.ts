import { createRequire } from 'node:module'
import path from 'node:path'
import { defineConfig, normalizePath } from 'vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

const require = createRequire(import.meta.url)
const { contentSecurityPolicy } = require('./desktop/security.cjs') as {
  contentSecurityPolicy: (developmentOrigin: string | null) => string
}

const CJS_REQUIRE_PATTERN = /(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:module\.)?require\(\s*(['"])(\.[^'"]+\.cjs)\2\s*\)/g
const CJS_EXPORTS_PATTERN = /module\.exports\s*=\s*\{([^}]*)\}/g

function transformSrcCjsToEsm(code: string, id: string): string {
  const withImports = code.replace(CJS_REQUIRE_PATTERN, (_match, bindings: string, _quote: string, specifier: string) => {
    const normalizedBindings = bindings
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => entry.replace(/(\w+)\s*:\s*(\w+)/, '$1 as $2'))
      .join(', ')
    return `import { ${normalizedBindings} } from '${specifier}'`
  })

  const withExports = withImports.replace(CJS_EXPORTS_PATTERN, (_match, exportsList: string) => {
    const names = exportsList
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .join(', ')
    return `export { ${names} }\nexport default { ${names} }`
  })

  if (/\bmodule\.(?:require|exports)\b/.test(withExports)) {
    throw new Error(`Unsupported CommonJS syntax in dev-mode renderer module: ${id}`)
  }

  return withExports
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
