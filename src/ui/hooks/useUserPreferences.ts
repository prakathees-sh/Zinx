import { useCallback, useRef, useState } from 'react'
import type { LibrarySnapshot, ZinxDesktopBridge } from '../../library/desktopBridge'
import {
  DEFAULT_USER_PREFERENCES,
  sanitizeUserPreferences,
} from '../preferences/userPreferences.cjs'
import type { UserPreferences } from '../preferences/userPreferences.cjs'
import {
  loadUserPreferencesFromStorage,
  saveUserPreferencesToStorage,
} from '../preferences/userPreferencesStorage.cjs'

function getBrowserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

export function useUserPreferences({ desktop }: { desktop?: ZinxDesktopBridge }) {
  const [preferences, setPreferences] = useState<UserPreferences>(() =>
    loadUserPreferencesFromStorage(getBrowserStorage()),
  )
  const hydratedFromDesktopRef = useRef(false)

  const persistPreferences = useCallback((next: UserPreferences) => {
    const sanitized = saveUserPreferencesToStorage(getBrowserStorage(), next)
    if (desktop) {
      void desktop.savePreferences({ userPreferences: sanitized }).catch(() => {
        // localStorage already holds the latest preference; ignore transient IPC errors.
      })
    }
    return sanitized
  }, [desktop])

  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((current) => {
      const next = sanitizeUserPreferences({ ...current, ...patch })
      persistPreferences(next)
      return next
    })
  }, [persistPreferences])

  const applySnapshotUserPreferences = useCallback((snapshot: LibrarySnapshot) => {
    if (hydratedFromDesktopRef.current) return
    hydratedFromDesktopRef.current = true
    if (snapshot.preferences?.userPreferences) {
      const sanitized = sanitizeUserPreferences(snapshot.preferences.userPreferences)
      saveUserPreferencesToStorage(getBrowserStorage(), sanitized)
      setPreferences(sanitized)
    }
  }, [])

  const resetUserPreferences = useCallback(() => {
    const defaults = { ...DEFAULT_USER_PREFERENCES }
    persistPreferences(defaults)
    setPreferences(defaults)
  }, [persistPreferences])

  return {
    preferences,
    updatePreferences,
    applySnapshotUserPreferences,
    resetUserPreferences,
  }
}
