import type { ExtensionCapability, ExtensionPermission } from './manifest.cjs'

export type ExtensionPermissionErrorCode =
  | 'EXTENSION_UNKNOWN_PERMISSION'
  | 'EXTENSION_UNDECLARED_PERMISSION'
  | 'EXTENSION_UNKNOWN_CAPABILITY'
  | 'EXTENSION_UNDECLARED_CAPABILITY'
  | 'EXTENSION_NOT_ENABLED'
  | 'EXTENSION_PERMISSION_DENIED'

export interface ExtensionPermissionTarget {
  readonly id: string
  readonly state: string
  readonly declaredCapabilities?: readonly ExtensionCapability[]
  readonly declaredPermissions: readonly ExtensionPermission[]
  readonly grantedPermissions: readonly ExtensionPermission[]
}

export class ExtensionPermissionError extends Error {
  readonly code: ExtensionPermissionErrorCode
  constructor(code: ExtensionPermissionErrorCode, message: string)
}

export function isValidPermission(permission: unknown): permission is ExtensionPermission
export function isValidCapability(capability: unknown): capability is ExtensionCapability
export function validatePermissionGrantSet(
  declaredPermissions: readonly string[],
  grantedPermissions: readonly string[],
): { valid: boolean; grantedPermissions?: readonly ExtensionPermission[]; errors?: string[] }
export function grantPermissions(
  record: ExtensionPermissionTarget,
  permissionsToGrant: readonly ExtensionPermission[],
): readonly ExtensionPermission[]
export function revokePermissions(
  record: ExtensionPermissionTarget,
  permissionsToRevoke: readonly ExtensionPermission[],
): readonly ExtensionPermission[]
export function hasPermission(record: ExtensionPermissionTarget | null | undefined, permission: ExtensionPermission): boolean
export function assertCapabilityAuthorized(record: ExtensionPermissionTarget | null | undefined, capability: ExtensionCapability): true
