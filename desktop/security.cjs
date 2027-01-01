const { URL } = require('node:url')
const path = require('node:path')
const { isValidEntityId, isValidSourceId } = require('../src/library/sourceIdentity.cjs')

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

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function assertAllowedKeys(value, allowed) {
  if (!isPlainRecord(value) || Object.keys(value).some((key) => !allowed.has(key))) {
    throw new Error('Invalid request')
  }
}

function validateSourceTrackRefValue(value) {
  assertAllowedKeys(value, new Set(['sourceId', 'id']))
  if (!isValidSourceId(value.sourceId) || !isValidEntityId(value.id)) {
    throw new Error('Invalid request')
  }
  return value
}

function validateTrackRefArgs(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  return validateSourceTrackRefValue(args[0])
}

function validateCreatePlaylistArgs(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  const value = args[0]
  assertAllowedKeys(value, new Set(['name', 'description']))
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 120) {
    throw new Error('Invalid request')
  }
  if ('description' in value && value.description !== undefined && (typeof value.description !== 'string' || value.description.length > 500)) {
    throw new Error('Invalid request')
  }
  return value
}

function validateRenamePlaylistArgs(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  const value = args[0]
  assertAllowedKeys(value, new Set(['id', 'name', 'description']))
  if (!isValidEntityId(value.id)) throw new Error('Invalid request')
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.trim().length > 120) {
    throw new Error('Invalid request')
  }
  if ('description' in value && value.description !== undefined && (typeof value.description !== 'string' || value.description.length > 500)) {
    throw new Error('Invalid request')
  }
  return value
}

function validatePlaylistIdArgs(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  const value = args[0]
  assertAllowedKeys(value, new Set(['id']))
  if (!isValidEntityId(value.id)) throw new Error('Invalid request')
  return value
}

function validatePlaylistTrackArgs(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  const value = args[0]
  assertAllowedKeys(value, new Set(['id', 'trackRef']))
  if (!isValidEntityId(value.id)) throw new Error('Invalid request')
  validateSourceTrackRefValue(value.trackRef)
  return value
}

function validateReorderPlaylistArgs(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  const value = args[0]
  assertAllowedKeys(value, new Set(['id', 'fromIndex', 'toIndex']))
  if (!isValidEntityId(value.id)) throw new Error('Invalid request')
  if (!Number.isInteger(value.fromIndex) || !Number.isInteger(value.toIndex) || value.fromIndex < 0 || value.toIndex < 0) {
    throw new Error('Invalid request')
  }
  return value
}

const { validateEqualizerConfig } = require('../src/player/equalizer.cjs')
const { validateVisualizerConfig } = require('../src/player/visualizer.cjs')
const { validateAppearancePreferences } = require('../src/ui/theme/themes.cjs')
const { validateUserPreferences } = require('../src/ui/preferences/userPreferences.cjs')
const { isValidExtensionId } = require('../src/extensions/manifest.cjs')
const { isValidPermission } = require('../src/extensions/permissions.cjs')
const { validateExtensionState } = require('../src/extensions/stateStorage.cjs')

function validateExtensionIdArgs(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  const value = args[0]
  assertAllowedKeys(value, new Set(['id']))
  if (!isValidExtensionId(value.id)) throw new Error('Invalid request')
  return value
}

function validateExtensionPermissionArgs(args) {
  if (args.length !== 1) throw new Error('Invalid request')
  const value = args[0]
  assertAllowedKeys(value, new Set(['id', 'permissions']))
  if (!isValidExtensionId(value.id)) throw new Error('Invalid request')
  if (!Array.isArray(value.permissions) || value.permissions.some((permission) => !isValidPermission(permission))) {
    throw new Error('Invalid request')
  }
  return value
}

function validatePreferences(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid request')
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) throw new Error('Invalid request')

  const keys = Object.keys(value)
  const allowed = new Set(['volume', 'muted', 'shuffle', 'repeat', 'currentTrackId', 'position', 'equalizer', 'visualizer', 'appearance', 'userPreferences', 'extensions'])
  if (!keys.length || keys.some((key) => !allowed.has(key))) throw new Error('Invalid request')

  if ('volume' in value && (typeof value.volume !== 'number' || !Number.isFinite(value.volume) || value.volume < 0 || value.volume > 100)) throw new Error('Invalid request')
  if ('muted' in value && typeof value.muted !== 'boolean') throw new Error('Invalid request')
  if ('shuffle' in value && typeof value.shuffle !== 'boolean') throw new Error('Invalid request')
  if ('repeat' in value && ![0, 1, 2].includes(value.repeat)) throw new Error('Invalid request')
  if ('currentTrackId' in value && value.currentTrackId !== null && (typeof value.currentTrackId !== 'string' || !/^[a-f\d]{40}$/i.test(value.currentTrackId))) throw new Error('Invalid request')
  if ('position' in value && (typeof value.position !== 'number' || !Number.isFinite(value.position) || value.position < 0)) throw new Error('Invalid request')
  if ('equalizer' in value && !validateEqualizerConfig(value.equalizer)) throw new Error('Invalid request')
  if ('visualizer' in value && !validateVisualizerConfig(value.visualizer)) throw new Error('Invalid request')
  if ('appearance' in value && !validateAppearancePreferences(value.appearance)) throw new Error('Invalid request')
  if ('userPreferences' in value && !validateUserPreferences(value.userPreferences)) throw new Error('Invalid request')
  if ('extensions' in value && !validateExtensionState(value.extensions)) throw new Error('Invalid request')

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
    "media-src 'self' zinx-audio: https://api.audius.co https://*.audius.co",
    `connect-src 'self' zinx-audio: zinx-art:${developmentConnect}`,
    "font-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

function isPathWithinDirectory(candidatePath, directory) {
  if (typeof candidatePath !== 'string' || typeof directory !== 'string') return false
  if (!candidatePath || !directory || candidatePath.includes('\0') || directory.includes('\0')) return false
  if (!path.isAbsolute(candidatePath) || !path.isAbsolute(directory)) return false
  const resolvedCandidate = path.resolve(candidatePath)
  const resolvedDirectory = path.resolve(directory)
  const relative = path.relative(resolvedDirectory, resolvedCandidate)
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)
}

async function resolveConfinedRealPath(candidatePath, allowedDirectories, fs) {
  if (typeof candidatePath !== 'string' || !candidatePath || candidatePath.includes('\0') || !path.isAbsolute(candidatePath)) {
    return null
  }
  if (!Array.isArray(allowedDirectories) || !allowedDirectories.length) return null
  let realCandidate
  try {
    realCandidate = await fs.realpath(candidatePath)
  } catch {
    return null
  }
  for (const directory of allowedDirectories) {
    if (typeof directory !== 'string' || !directory || directory.includes('\0') || !path.isAbsolute(directory)) continue
    let realDirectory
    try {
      realDirectory = await fs.realpath(directory)
    } catch {
      continue
    }
    if (isPathWithinDirectory(realCandidate, realDirectory)) {
      return realCandidate
    }
  }
  return null
}

function parseProtocolTrackId(rawUrl, expectedScheme) {
  try {
    const candidate = new URL(rawUrl)
    if (candidate.protocol !== `${expectedScheme}:`) return null
    if (candidate.hostname !== 'track' || candidate.port || candidate.username || candidate.password || candidate.search || candidate.hash) return null
    if (!/^\/[a-f\d]{40}$/i.test(candidate.pathname)) return null
    return candidate.pathname.slice(1)
  } catch {
    return null
  }
}

module.exports = {
  contentSecurityPolicy,
  isPathWithinDirectory,
  isTrustedDocumentUrl,
  isTrustedIpcSender,
  parseProtocolTrackId,
  protectWebContents,
  registerTrustedHandler,
  resolveConfinedRealPath,
  validateCreatePlaylistArgs,
  validateExtensionIdArgs,
  validateExtensionPermissionArgs,
  validateFolderPathArgument,
  validateNoArguments,
  validatePlaylistIdArgs,
  validatePlaylistTrackArgs,
  validatePreferences,
  validateRenamePlaylistArgs,
  validateReorderPlaylistArgs,
  validateTrackRefArgs,
}
