/* global module */

const EXTENSION_MANIFEST_VERSION = 1
const EXTENSION_API_VERSION = 1
const ZINX_HOST_VERSION = '0.1.0'

const EXTENSION_CAPABILITIES = Object.freeze([
  'library.read',
  'playback.read',
  'playback.control',
  'ui.theme',
  'storage.scoped',
  'diagnostics.emit',
])

const EXTENSION_PERMISSIONS = Object.freeze([
  'library:read',
  'playback:read',
  'playback:control',
  'ui:theme',
  'storage:scoped',
  'diagnostics:emit',
])

const CAPABILITY_PERMISSION_MAP = Object.freeze({
  'library.read': 'library:read',
  'playback.read': 'playback:read',
  'playback.control': 'playback:control',
  'ui.theme': 'ui:theme',
  'storage.scoped': 'storage:scoped',
  'diagnostics.emit': 'diagnostics:emit',
})

const EXTENSION_CAPABILITY_SET = new Set(EXTENSION_CAPABILITIES)
const EXTENSION_PERMISSION_SET = new Set(EXTENSION_PERMISSIONS)

const EXTENSION_ID_PATTERN = /^[a-z][a-z0-9._-]{1,63}$/
const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/
const SEMVER_RANGE_PATTERN = /^(\^|~|>=|=)?(\d+)\.(\d+)\.(\d+)$/

const ALLOWED_MANIFEST_KEYS = new Set([
  'manifestVersion',
  'id',
  'name',
  'version',
  'description',
  'author',
  'apiVersion',
  'zinxVersion',
  'capabilities',
  'permissions',
  'dependencies',
  'conflicts',
])

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isValidExtensionId(id) {
  return typeof id === 'string' && EXTENSION_ID_PATTERN.test(id) && !id.includes('..')
}

function parseSemver(version) {
  if (typeof version !== 'string') return null
  const match = SEMVER_PATTERN.exec(version)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  }
}

function isValidSemver(version) {
  return parseSemver(version) !== null
}

function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  return a.patch - b.patch
}

function satisfiesVersionRange(version, range) {
  const parsedVersion = parseSemver(version)
  if (!parsedVersion || typeof range !== 'string') return false
  const trimmed = range.trim()
  const match = SEMVER_RANGE_PATTERN.exec(trimmed)
  if (!match) return false

  const operator = match[1] || '='
  const target = {
    major: Number(match[2]),
    minor: Number(match[3]),
    patch: Number(match[4]),
  }

  if (operator === '=') {
    return compareSemver(parsedVersion, target) === 0
  }
  if (operator === '>=') {
    return compareSemver(parsedVersion, target) >= 0
  }
  if (operator === '~') {
    return (
      parsedVersion.major === target.major &&
      parsedVersion.minor === target.minor &&
      parsedVersion.patch >= target.patch
    )
  }
  if (operator === '^') {
    if (target.major > 0) {
      return parsedVersion.major === target.major && compareSemver(parsedVersion, target) >= 0
    }
    if (target.minor > 0) {
      return (
        parsedVersion.major === 0 &&
        parsedVersion.minor === target.minor &&
        parsedVersion.patch >= target.patch
      )
    }
    return compareSemver(parsedVersion, target) === 0
  }
  return false
}

function isNonEmptyString(value, maxLength) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength
}

function freezeStringArray(items) {
  return Object.freeze([...new Set(items)])
}

function validateExtensionManifest(raw) {
  const errors = []

  if (!isPlainRecord(raw)) {
    return { valid: false, errors: ['Manifest must be a plain object'] }
  }

  const keys = Object.keys(raw)
  for (const key of keys) {
    if (!ALLOWED_MANIFEST_KEYS.has(key)) {
      errors.push(`Unknown manifest field: ${key}`)
    }
  }

  if (raw.manifestVersion !== EXTENSION_MANIFEST_VERSION) {
    errors.push(`Unsupported manifestVersion: expected ${EXTENSION_MANIFEST_VERSION}`)
  }

  if (!isValidExtensionId(raw.id)) {
    errors.push('Invalid extension id: must start with a lowercase letter, be 2-64 chars, and match [a-z0-9._-] without ".."')
  }

  if (!isNonEmptyString(raw.name, 80)) {
    errors.push('Invalid name: must be a non-empty string up to 80 characters')
  }

  if (!isValidSemver(raw.version)) {
    errors.push('Invalid version: must be strict MAJOR.MINOR.PATCH semver')
  }

  if (typeof raw.description !== 'string' || !raw.description.trim() || raw.description.length > 300) {
    errors.push('Invalid description: must be a non-empty string up to 300 characters')
  }

  if (!isNonEmptyString(raw.author, 80)) {
    errors.push('Invalid author: must be a non-empty string up to 80 characters')
  }

  if (!Number.isInteger(raw.apiVersion) || raw.apiVersion < 1) {
    errors.push('Invalid apiVersion: must be a positive integer')
  }

  if (typeof raw.zinxVersion !== 'string' || !SEMVER_RANGE_PATTERN.test(raw.zinxVersion.trim())) {
    errors.push('Invalid zinxVersion: must be a valid semver range (exact, >=, ^, or ~)')
  }

  const capabilities = []
  if (!Array.isArray(raw.capabilities)) {
    errors.push('Invalid capabilities: must be an array')
  } else {
    const seen = new Set()
    for (const capability of raw.capabilities) {
      if (typeof capability !== 'string' || !EXTENSION_CAPABILITY_SET.has(capability)) {
        errors.push(`Unknown capability: ${String(capability)}`)
      } else if (seen.has(capability)) {
        errors.push(`Duplicate capability: ${capability}`)
      } else {
        seen.add(capability)
        capabilities.push(capability)
      }
    }
  }

  const permissions = []
  if (!Array.isArray(raw.permissions)) {
    errors.push('Invalid permissions: must be an array')
  } else {
    const seen = new Set()
    for (const permission of raw.permissions) {
      if (typeof permission !== 'string' || !EXTENSION_PERMISSION_SET.has(permission)) {
        errors.push(`Unknown permission: ${String(permission)}`)
      } else if (seen.has(permission)) {
        errors.push(`Duplicate permission: ${permission}`)
      } else {
        seen.add(permission)
        permissions.push(permission)
      }
    }
  }

  if (Array.isArray(raw.capabilities) && Array.isArray(raw.permissions)) {
    const permissionSet = new Set(permissions)
    for (const capability of capabilities) {
      const requiredPermission = CAPABILITY_PERMISSION_MAP[capability]
      if (!permissionSet.has(requiredPermission)) {
        errors.push(`Capability "${capability}" requires declaring permission "${requiredPermission}"`)
      }
    }
  }

  const dependencies = []
  if (raw.dependencies !== undefined) {
    if (!Array.isArray(raw.dependencies)) {
      errors.push('Invalid dependencies: must be an array of extension ids')
    } else {
      const seen = new Set()
      for (const dep of raw.dependencies) {
        if (!isValidExtensionId(dep)) {
          errors.push(`Invalid dependency id: ${String(dep)}`)
        } else if (dep === raw.id) {
          errors.push('Extension cannot depend on itself')
        } else if (seen.has(dep)) {
          errors.push(`Duplicate dependency: ${dep}`)
        } else {
          seen.add(dep)
          dependencies.push(dep)
        }
      }
    }
  }

  const conflicts = []
  if (raw.conflicts !== undefined) {
    if (!Array.isArray(raw.conflicts)) {
      errors.push('Invalid conflicts: must be an array of extension ids')
    } else {
      const seen = new Set()
      for (const conflict of raw.conflicts) {
        if (!isValidExtensionId(conflict)) {
          errors.push(`Invalid conflict id: ${String(conflict)}`)
        } else if (conflict === raw.id) {
          errors.push('Extension cannot conflict with itself')
        } else if (seen.has(conflict)) {
          errors.push(`Duplicate conflict: ${conflict}`)
        } else {
          seen.add(conflict)
          conflicts.push(conflict)
        }
      }
    }
  }

  if (dependencies.length && conflicts.length) {
    const conflictSet = new Set(conflicts)
    for (const dep of dependencies) {
      if (conflictSet.has(dep)) {
        errors.push(`Extension "${dep}" cannot be both a dependency and a conflict`)
      }
    }
  }

  if (errors.length) {
    return { valid: false, errors }
  }

  const manifest = Object.freeze({
    manifestVersion: raw.manifestVersion,
    id: raw.id,
    name: raw.name.trim(),
    version: raw.version,
    description: raw.description.trim(),
    author: raw.author.trim(),
    apiVersion: raw.apiVersion,
    zinxVersion: raw.zinxVersion.trim(),
    capabilities: freezeStringArray(capabilities),
    permissions: freezeStringArray(permissions),
    dependencies: freezeStringArray(dependencies),
    conflicts: freezeStringArray(conflicts),
  })

  return { valid: true, manifest }
}

function assertExtensionManifest(raw) {
  const result = validateExtensionManifest(raw)
  if (!result.valid) {
    throw new TypeError(`Invalid extension manifest: ${result.errors.join('; ')}`)
  }
  return result.manifest
}

function checkHostCompatibility(manifest, options = {}) {
  const hostVersion = options.hostVersion ?? ZINX_HOST_VERSION
  const apiVersion = options.apiVersion ?? EXTENSION_API_VERSION
  const errors = []

  if (manifest.apiVersion !== apiVersion) {
    errors.push(`Incompatible extension API version: requires ${manifest.apiVersion}, host provides ${apiVersion}`)
  }

  if (!satisfiesVersionRange(hostVersion, manifest.zinxVersion)) {
    errors.push(`Incompatible ZINX host version: requires ${manifest.zinxVersion}, host is ${hostVersion}`)
  }

  return {
    compatible: errors.length === 0,
    errors,
  }
}

function checkDependenciesAndConflicts(manifest, otherManifests = []) {
  const errors = []
  const byId = new Map()
  for (const other of otherManifests) {
    if (other && other.id !== manifest.id) {
      byId.set(other.id, other)
    }
  }

  for (const depId of manifest.dependencies ?? []) {
    if (!byId.has(depId)) {
      errors.push(`Missing dependency: ${depId}`)
    }
  }

  for (const conflictId of manifest.conflicts ?? []) {
    if (byId.has(conflictId)) {
      errors.push(`Conflicts with installed extension: ${conflictId}`)
    }
  }

  for (const other of byId.values()) {
    if (Array.isArray(other.conflicts) && other.conflicts.includes(manifest.id)) {
      errors.push(`Conflicts with installed extension: ${other.id}`)
    }
  }

  return {
    compatible: errors.length === 0,
    errors,
  }
}

module.exports = {
  CAPABILITY_PERMISSION_MAP,
  EXTENSION_API_VERSION,
  EXTENSION_CAPABILITIES,
  EXTENSION_MANIFEST_VERSION,
  EXTENSION_PERMISSIONS,
  ZINX_HOST_VERSION,
  assertExtensionManifest,
  checkDependenciesAndConflicts,
  checkHostCompatibility,
  isValidExtensionId,
  isValidSemver,
  parseSemver,
  satisfiesVersionRange,
  validateExtensionManifest,
}
