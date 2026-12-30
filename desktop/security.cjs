const { URL } = require('node:url')
const path = require('node:path')

function isTrustedDocumentUrl(rawUrl, developmentOrigin, productionFileUrl) {
  try {
    const candidate = new URL(rawUrl)
    if (developmentOrigin) return candidate.origin === developmentOrigin && candidate.protocol === 'http:' && !candidate.username && !candidate.password
    return candidate.href === productionFileUrl
  } catch {
    return false
  }
}

function isTrustedIpcSender(event, mainWindow, developmentOrigin, productionFileUrl) {
  if (!mainWindow || mainWindow.isDestroyed()) return false
  const contents = mainWindow.webContents
  if (contents.isDestroyed() || event.sender !== contents || event.senderFrame !== contents.mainFrame) return false
  return isTrustedDocumentUrl(event.senderFrame.url, developmentOrigin, productionFileUrl)
}

function registerTrustedHandler(ipcMain, channel, getMainWindow, developmentOrigin, productionFileUrl, validate, handler) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (!isTrustedIpcSender(event, getMainWindow(), developmentOrigin, productionFileUrl)) throw new Error('Request denied')
    try {
      validate(args)
      return await handler(event, ...args)
    } catch (error) {
      if (error.message === 'Invalid request') throw error
      console.warn(`ZINX request failed for ${channel}:`, error.message)
      throw new Error('Request failed')
    }
  })
}

function protectWebContents(webContents, developmentOrigin, productionFileUrl) {
  webContents.on('will-navigate', (event, url) => {
    if (!isTrustedDocumentUrl(url, developmentOrigin, productionFileUrl)) event.preventDefault()
  })
  webContents.on('will-redirect', (event, url) => {
    if (!isTrustedDocumentUrl(url, developmentOrigin, productionFileUrl)) event.preventDefault()
  })
  webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
}

function validateNoArguments(args) {
  if (args.length !== 0) throw new Error('Invalid request')
}

function validateFolderPathArgument(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  const candidate = args[0]
  if (typeof candidate !== 'string' || !candidate.trim() || candidate.includes('\0') || !path.isAbsolute(candidate)) {
    throw new Error('Invalid request')
  }
  return candidate
}

function validatePreferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid request')
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) throw new Error('Invalid request')

  const keys = Object.keys(value)
  const allowed = new Set(['volume', 'muted', 'shuffle', 'repeat', 'currentTrackId', 'position'])
  if (!keys.length || keys.some((key) => !allowed.has(key))) throw new Error('Invalid request')

  if ('volume' in value && (typeof value.volume !== 'number' || !Number.isFinite(value.volume) || value.volume < 0 || value.volume > 100)) throw new Error('Invalid request')
  if ('muted' in value && typeof value.muted !== 'boolean') throw new Error('Invalid request')
  if ('shuffle' in value && typeof value.shuffle !== 'boolean') throw new Error('Invalid request')
  if ('repeat' in value && ![0, 1, 2].includes(value.repeat)) throw new Error('Invalid request')
  if ('currentTrackId' in value && value.currentTrackId !== null && (typeof value.currentTrackId !== 'string' || !/^[a-f\d]{40}$/i.test(value.currentTrackId))) throw new Error('Invalid request')
  if ('position' in value && (typeof value.position !== 'number' || !Number.isFinite(value.position) || value.position < 0)) throw new Error('Invalid request')

  return value
}

function contentSecurityPolicy(developmentOrigin) {
  const developmentConnect = developmentOrigin ? ` ${developmentOrigin} ws://127.0.0.1:5173` : ''
  const developmentScripts = developmentOrigin ? " 'unsafe-inline'" : ''
  const developmentStyles = developmentOrigin ? " 'unsafe-inline'" : ''
  return [
    "default-src 'self'",
    `script-src 'self'${developmentScripts}`,
    `style-src 'self'${developmentStyles}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' zinx-art:",
    "media-src 'self' zinx-audio:",
    `connect-src 'self' zinx-audio: zinx-art:${developmentConnect}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

module.exports = {
  contentSecurityPolicy,
  isTrustedDocumentUrl,
  isTrustedIpcSender,
  protectWebContents,
  registerTrustedHandler,
  validateFolderPathArgument,
  validateNoArguments,
  validatePreferences,
}
