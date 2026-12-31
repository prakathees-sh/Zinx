import { useCallback, useMemo, useRef, useState } from 'react'
import type { LibrarySnapshot, ZinxDesktopBridge } from '../../library/desktopBridge'
import {
  checkDependenciesAndConflicts,
  checkHostCompatibility,
  validateExtensionManifest,
} from '../../extensions/manifest.cjs'
import type { ExtensionManifest, ExtensionPermission } from '../../extensions/manifest.cjs'
import { ExtensionRegistry } from '../../extensions/registry.cjs'
import { ExtensionLifecycleManager } from '../../extensions/lifecycle.cjs'
import type { ExtensionLifecycleSnapshot } from '../../extensions/lifecycle.cjs'
import { migrateExtensionState } from '../../extensions/stateStorage.cjs'
import type { PersistedExtensionState } from '../../extensions/stateStorage.cjs'

const EXTENSION_STATE_STORAGE_KEY = 'zinx.extensions.v1'

export interface ExtensionViewItem {
  id: string
  name: string
  version: string
  description: string
  author: string
  apiVersion: number | null
  zinxVersion: string | null
  state: ExtensionLifecycleSnapshot['state']
  compatible: boolean
  compatibilityErrors: string[]
  dependencies: string[]
  conflicts: string[]
  relationErrors: string[]
  declaredCapabilities: readonly string[]
  declaredPermissions: readonly ExtensionPermission[]
  grantedPermissions: readonly ExtensionPermission[]
  lastError: string | null
  hasManifest: boolean
}

export interface ExtensionActionResult {
  ok: boolean
  error?: string
}

function getBrowserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function loadExtensionStateFromBrowserStorage(): PersistedExtensionState {
  const storage = getBrowserStorage()
  if (!storage) return { version: 1, extensions: {} }
  try {
    const raw = storage.getItem(EXTENSION_STATE_STORAGE_KEY)
    if (!raw) return { version: 1, extensions: {} }
    return migrateExtensionState(JSON.parse(raw))
  } catch {
    return { version: 1, extensions: {} }
  }
}

function saveExtensionStateToBrowserStorage(state: PersistedExtensionState) {
  const storage = getBrowserStorage()
  if (!storage) return
  try {
    storage.setItem(EXTENSION_STATE_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota or private-mode errors gracefully.
  }
}

function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Extension operation failed'
}

export function useExtensions({ desktop }: { desktop?: ZinxDesktopBridge }) {
  const registryRef = useRef<ExtensionRegistry | null>(null)
  const lifecycleRef = useRef<ExtensionLifecycleManager | null>(null)

  if (!registryRef.current) {
    registryRef.current = new ExtensionRegistry()
  }
  if (!lifecycleRef.current) {
    const manager = new ExtensionLifecycleManager(registryRef.current)
    manager.restoreState(loadExtensionStateFromBrowserStorage())
    lifecycleRef.current = manager
  }

  const [revision, setRevision] = useState(0)
  const [lastError, setLastError] = useState<string | null>(null)
  const hydratedRef = useRef(false)

  const persistState = useCallback((nextState: PersistedExtensionState) => {
    const sanitized = migrateExtensionState(nextState)
    saveExtensionStateToBrowserStorage(sanitized)
    if (desktop) {
      void desktop.savePreferences({ extensions: sanitized }).catch(() => {
        // localStorage retains the latest validated state on transient IPC errors.
      })
    }
  }, [desktop])

  const syncFromManager = useCallback(() => {
    const exported = lifecycleRef.current!.exportState()
    persistState(exported)
    setRevision((value) => value + 1)
  }, [persistState])

  const applySnapshotExtensions = useCallback((snapshot: LibrarySnapshot) => {
    if (hydratedRef.current) return
    hydratedRef.current = true
    if (snapshot.preferences?.extensions) {
      const sanitized = migrateExtensionState(snapshot.preferences.extensions)
      lifecycleRef.current!.restoreState(sanitized)
      saveExtensionStateToBrowserStorage(sanitized)
      setRevision((value) => value + 1)
    }
  }, [])

  const installManifest = useCallback((rawInput: string | unknown): ExtensionActionResult => {
    let parsed: unknown = rawInput
    if (typeof rawInput === 'string') {
      try {
        parsed = JSON.parse(rawInput)
      } catch {
        const message = 'Manifest must be valid JSON.'
        setLastError(message)
        return { ok: false, error: message }
      }
    }

    const validation = validateExtensionManifest(parsed)
    if (!validation.valid || !validation.manifest) {
      const message = validation.errors?.join('; ') || 'Invalid extension manifest.'
      setLastError(message)
      return { ok: false, error: message }
    }

    const manifest = validation.manifest
    const registry = registryRef.current!
    const manager = lifecycleRef.current!

    try {
      if (!registry.has(manifest.id)) {
        registry.register(manifest)
      }
      manager.install(manifest.id)
      setLastError(null)
      syncFromManager()
      return { ok: true }
    } catch (error) {
      const message = toMessage(error)
      setLastError(message)
      setRevision((value) => value + 1)
      return { ok: false, error: message }
    }
  }, [syncFromManager])

  const installById = useCallback((id: string): ExtensionActionResult => {
    try {
      lifecycleRef.current!.install(id)
      setLastError(null)
      syncFromManager()
      return { ok: true }
    } catch (error) {
      const message = toMessage(error)
      setLastError(message)
      syncFromManager()
      return { ok: false, error: message }
    }
  }, [syncFromManager])

  const enableExtension = useCallback((id: string): ExtensionActionResult => {
    try {
      lifecycleRef.current!.enable(id)
      setLastError(null)
      syncFromManager()
      return { ok: true }
    } catch (error) {
      const message = toMessage(error)
      setLastError(message)
      syncFromManager()
      return { ok: false, error: message }
    }
  }, [syncFromManager])

  const disableExtension = useCallback((id: string): ExtensionActionResult => {
    try {
      lifecycleRef.current!.disable(id)
      setLastError(null)
      syncFromManager()
      return { ok: true }
    } catch (error) {
      const message = toMessage(error)
      setLastError(message)
      return { ok: false, error: message }
    }
  }, [syncFromManager])

  const uninstallExtension = useCallback((id: string): ExtensionActionResult => {
    try {
      lifecycleRef.current!.uninstall(id)
      if (desktop?.uninstallExtension) {
        void desktop.uninstallExtension({ id }).catch(() => {
          // Local state is already updated; persist fallback via preferences.
        })
      }
      setLastError(null)
      syncFromManager()
      return { ok: true }
    } catch (error) {
      const message = toMessage(error)
      setLastError(message)
      return { ok: false, error: message }
    }
  }, [desktop, syncFromManager])

  const grantPermission = useCallback((id: string, permission: ExtensionPermission): ExtensionActionResult => {
    try {
      lifecycleRef.current!.grantPermissions(id, [permission])
      setLastError(null)
      syncFromManager()
      return { ok: true }
    } catch (error) {
      const message = toMessage(error)
      setLastError(message)
      return { ok: false, error: message }
    }
  }, [syncFromManager])

  const revokePermission = useCallback((id: string, permission: ExtensionPermission): ExtensionActionResult => {
    try {
      lifecycleRef.current!.revokePermissions(id, [permission])
      if (desktop?.revokeExtensionPermissions) {
        void desktop.revokeExtensionPermissions({ id, permissions: [permission] }).catch(() => {
          // Local state is already updated; persist fallback via preferences.
        })
      }
      setLastError(null)
      syncFromManager()
      return { ok: true }
    } catch (error) {
      const message = toMessage(error)
      setLastError(message)
      return { ok: false, error: message }
    }
  }, [desktop, syncFromManager])

  const clearError = useCallback(() => setLastError(null), [])

  const items = useMemo<ExtensionViewItem[]>(() => {
    void revision
    const registry = registryRef.current!
    const manager = lifecycleRef.current!
    const allManifests = registry.list()
    const records = manager.listRecords()

    return records.map((record) => {
      const manifest: ExtensionManifest | undefined = registry.get(record.id)
      const compat = manifest
        ? checkHostCompatibility(manifest)
        : { compatible: false, errors: ['Manifest is not loaded in this session'] }
      const relations = manifest
        ? checkDependenciesAndConflicts(
          manifest,
          allManifests.filter((other) => other.id !== manifest.id),
        )
        : { compatible: true, errors: [] }

      return {
        id: record.id,
        name: manifest?.name ?? record.id,
        version: manifest?.version ?? record.version,
        description: manifest?.description ?? 'Persisted extension metadata (manifest not loaded).',
        author: manifest?.author ?? 'Unknown',
        apiVersion: manifest?.apiVersion ?? null,
        zinxVersion: manifest?.zinxVersion ?? null,
        state: record.state,
        compatible: compat.compatible,
        compatibilityErrors: compat.errors,
        dependencies: manifest ? [...manifest.dependencies] : [],
        conflicts: manifest ? [...manifest.conflicts] : [],
        relationErrors: relations.errors,
        declaredCapabilities: record.declaredCapabilities,
        declaredPermissions: record.declaredPermissions,
        grantedPermissions: record.grantedPermissions,
        lastError: record.lastError,
        hasManifest: Boolean(manifest),
      }
    })
  }, [revision])

  return {
    items,
    lastError,
    clearError,
    applySnapshotExtensions,
    installManifest,
    installById,
    enableExtension,
    disableExtension,
    uninstallExtension,
    grantPermission,
    revokePermission,
  }
}
