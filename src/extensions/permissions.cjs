/* global module */
const {
  CAPABILITY_PERMISSION_MAP,
  EXTENSION_CAPABILITIES,
  EXTENSION_PERMISSIONS,
} = module.require('./manifest.cjs')

const PERMISSION_SET = new Set(EXTENSION_PERMISSIONS)
const CAPABILITY_SET = new Set(EXTENSION_CAPABILITIES)

class ExtensionPermissionError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ExtensionPermissionError'
    this.code = code
  }
}

function isValidPermission(permission) {
  return typeof permission === 'string' && PERMISSION_SET.has(permission)
}

function isValidCapability(capability) {
  return typeof capability === 'string' && CAPABILITY_SET.has(capability)
}

function validatePermissionGrantSet(declaredPermissions, grantedPermissions) {
  if (!Array.isArray(declaredPermissions) || !Array.isArray(grantedPermissions)) {
    return { valid: false, errors: ['Permissions must be arrays'] }
  }
  const errors = []
  const declaredSet = new Set()
  for (const permission of declaredPermissions) {
    if (!isValidPermission(permission)) {
      errors.push(`Unknown declared permission: ${String(permission)}`)
    } else {
      declaredSet.add(permission)
    }
  }

  const seen = new Set()
  const sanitized = []
  for (const permission of grantedPermissions) {
    if (!isValidPermission(permission)) {
      errors.push(`Unknown permission: ${String(permission)}`)
    } else if (!declaredSet.has(permission)) {
      errors.push(`Cannot grant undeclared permission: ${permission}`)
    } else if (seen.has(permission)) {
      errors.push(`Duplicate permission grant: ${permission}`)
    } else {
      seen.add(permission)
      sanitized.push(permission)
    }
  }

  if (errors.length) {
    return { valid: false, errors }
  }
  return { valid: true, grantedPermissions: Object.freeze(sanitized) }
}

function grantPermissions(record, permissionsToGrant) {
  if (!record || typeof record !== 'object') {
    throw new TypeError('Extension record is required')
  }
  if (!Array.isArray(permissionsToGrant)) {
    throw new TypeError('permissionsToGrant must be an array')
  }
  const declaredSet = new Set(record.declaredPermissions ?? [])
  const next = new Set(record.grantedPermissions ?? [])

  for (const permission of permissionsToGrant) {
    if (!isValidPermission(permission)) {
      throw new ExtensionPermissionError('EXTENSION_UNKNOWN_PERMISSION', `Unknown permission: ${String(permission)}`)
    }
    if (!declaredSet.has(permission)) {
      throw new ExtensionPermissionError('EXTENSION_UNDECLARED_PERMISSION', `Permission "${permission}" is not declared by extension "${record.id}"`)
    }
    next.add(permission)
  }

  return Object.freeze([...next])
}

function revokePermissions(record, permissionsToRevoke) {
  if (!record || typeof record !== 'object') {
    throw new TypeError('Extension record is required')
  }
  if (!Array.isArray(permissionsToRevoke)) {
    throw new TypeError('permissionsToRevoke must be an array')
  }
  const next = new Set(record.grantedPermissions ?? [])
  for (const permission of permissionsToRevoke) {
    if (!isValidPermission(permission)) {
      throw new ExtensionPermissionError('EXTENSION_UNKNOWN_PERMISSION', `Unknown permission: ${String(permission)}`)
    }
    next.delete(permission)
  }
  return Object.freeze([...next])
}

function hasPermission(record, permission) {
  if (!record || !isValidPermission(permission)) return false
  const declared = Array.isArray(record.declaredPermissions) ? record.declaredPermissions : []
  const granted = Array.isArray(record.grantedPermissions) ? record.grantedPermissions : []
  return declared.includes(permission) && granted.includes(permission)
}

function assertCapabilityAuthorized(record, capability) {
  if (!isValidCapability(capability)) {
    throw new ExtensionPermissionError('EXTENSION_UNKNOWN_CAPABILITY', `Unknown capability: ${String(capability)}`)
  }
  if (!record || record.state !== 'enabled') {
    throw new ExtensionPermissionError('EXTENSION_NOT_ENABLED', `Extension must be enabled to use capability "${capability}"`)
  }
  const declaredCapabilities = Array.isArray(record.declaredCapabilities) ? record.declaredCapabilities : []
  if (!declaredCapabilities.includes(capability)) {
    throw new ExtensionPermissionError('EXTENSION_UNDECLARED_CAPABILITY', `Extension "${record.id}" does not declare capability "${capability}"`)
  }
  const requiredPermission = CAPABILITY_PERMISSION_MAP[capability]
  if (!hasPermission(record, requiredPermission)) {
    throw new ExtensionPermissionError('EXTENSION_PERMISSION_DENIED', `Extension "${record.id}" lacks granted permission "${requiredPermission}" for capability "${capability}"`)
  }
  return true
}

module.exports = {
  CAPABILITY_PERMISSION_MAP,
  EXTENSION_PERMISSIONS,
  ExtensionPermissionError,
  assertCapabilityAuthorized,
  grantPermissions,
  hasPermission,
  isValidCapability,
  isValidPermission,
  revokePermissions,
  validatePermissionGrantSet,
}
