import type { ExtensionCapability, ExtensionPermission } from './manifest.cjs'
import type { ExtensionRegistry } from './registry.cjs'
import type { ExtensionLifecycleState, PersistedExtensionState } from './stateStorage.cjs'

export interface ExtensionLifecycleSnapshot {
  readonly id: string
  readonly version: string
  readonly state: ExtensionLifecycleState
  readonly declaredCapabilities: readonly ExtensionCapability[]
  readonly declaredPermissions: readonly ExtensionPermission[]
  readonly grantedPermissions: readonly ExtensionPermission[]
  readonly lastError: string | null
}

export interface ExtensionLifecycleOptions {
  hostVersion?: string
  apiVersion?: number
  onEnable?: (snapshot: ExtensionLifecycleSnapshot) => void
  onDisable?: (snapshot: ExtensionLifecycleSnapshot) => void
  onUninstall?: (snapshot: ExtensionLifecycleSnapshot) => void
  onCleanup?: (id: string) => void
}

export const ALLOWED_LIFECYCLE_ACTIONS: Readonly<Record<'install' | 'enable' | 'disable' | 'uninstall', readonly ExtensionLifecycleState[]>>
export const EXTENSION_LIFECYCLE_STATES: readonly ExtensionLifecycleState[]

export class ExtensionLifecycleManager {
  constructor(registry: ExtensionRegistry, options?: ExtensionLifecycleOptions)
  getRecord(id: string): ExtensionLifecycleSnapshot | undefined
  listRecords(): readonly ExtensionLifecycleSnapshot[]
  install(id: string): ExtensionLifecycleSnapshot
  enable(id: string): ExtensionLifecycleSnapshot
  disable(id: string): ExtensionLifecycleSnapshot
  uninstall(id: string): ExtensionLifecycleSnapshot
  grantPermissions(id: string, permissionsToGrant: readonly ExtensionPermission[]): ExtensionLifecycleSnapshot
  revokePermissions(id: string, permissionsToRevoke: readonly ExtensionPermission[]): ExtensionLifecycleSnapshot
  hasPermission(id: string, permission: ExtensionPermission): boolean
  assertCapabilityAuthorized(id: string, capability: ExtensionCapability): true
  exportState(): PersistedExtensionState
  restoreState(rawState: unknown): readonly ExtensionLifecycleSnapshot[]
  subscribe(listener: (snapshot: ExtensionLifecycleSnapshot) => void): () => void
}
