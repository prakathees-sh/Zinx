import type { ExtensionPermission } from './manifest.cjs'

export type ExtensionLifecycleState =
  | 'discovered'
  | 'installed'
  | 'enabled'
  | 'disabled'
  | 'failed'
  | 'uninstalled'

export interface PersistedExtensionRecord {
  id: string
  version: string
  state: ExtensionLifecycleState
  declaredPermissions: ExtensionPermission[]
  grantedPermissions: ExtensionPermission[]
  lastError: string | null
}

export interface PersistedExtensionState {
  version: 1
  extensions: Record<string, PersistedExtensionRecord>
}

export const EXTENSION_STATE_VERSION: 1
export const EXTENSION_LIFECYCLE_STATES: readonly ExtensionLifecycleState[]
export const DEFAULT_EXTENSION_STATE: Readonly<PersistedExtensionState>

export function validateExtensionRecord(id: string, record: unknown): boolean
export function validateExtensionState(value: unknown): value is PersistedExtensionState
export function migrateExtensionState(raw: unknown): PersistedExtensionState
