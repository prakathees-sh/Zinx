import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { LibrarySnapshot, ZinxDesktopBridge } from '../../library/desktopBridge'
import {
  DEFAULT_APPEARANCE_PREFERENCES,
  normalizeHexColor,
  resolveAppearance,
  sanitizeAppearancePreferences,
} from '../theme/themes.cjs'
import type { AccentMode, AppearancePreferences, MotionMode } from '../theme/themes.cjs'
import { loadAppearanceFromStorage, saveAppearanceToStorage } from '../theme/appearanceStorage.cjs'

function getBrowserStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function getSystemPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function useAppearance({
  desktop,
  artworkAccent,
}: {
  desktop?: ZinxDesktopBridge
  artworkAccent: string | null
}) {
  const [preferences, setPreferences] = useState<AppearancePreferences>(() =>
    loadAppearanceFromStorage(getBrowserStorage()),
  )
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemPrefersDark)
  const [systemReducedMotion, setSystemReducedMotion] = useState<boolean>(getSystemPrefersReducedMotion)
  const appliedOnceRef = useRef(false)
  const transitionTimerRef = useRef<number | null>(null)
  const hydratedFromDesktopRef = useRef(false)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onDarkChange = (event: MediaQueryListEvent) => setSystemPrefersDark(event.matches)
    const onMotionChange = (event: MediaQueryListEvent) => setSystemReducedMotion(event.matches)
    darkQuery.addEventListener?.('change', onDarkChange)
    motionQuery.addEventListener?.('change', onMotionChange)
    return () => {
      darkQuery.removeEventListener?.('change', onDarkChange)
      motionQuery.removeEventListener?.('change', onMotionChange)
    }
  }, [])

  const resolved = useMemo(() => resolveAppearance({
    preferences,
    artworkAccent,
    systemPrefersDark,
  }), [preferences, artworkAccent, systemPrefersDark])

  const isReducedMotionEffective =
    resolved.reduceMotion === 'on' || (resolved.reduceMotion === 'system' && systemReducedMotion)

  useEffect(() => {
    if (typeof document === 'undefined') return
    const root = document.documentElement

    if (appliedOnceRef.current && !isReducedMotionEffective) {
      root.setAttribute('data-theme-transitioning', 'true')
      if (transitionTimerRef.current !== null) window.clearTimeout(transitionTimerRef.current)
      transitionTimerRef.current = window.setTimeout(() => {
        root.removeAttribute('data-theme-transitioning')
        transitionTimerRef.current = null
      }, 280)
    } else if (isReducedMotionEffective) {
      root.removeAttribute('data-theme-transitioning')
    }
    appliedOnceRef.current = true

    root.setAttribute('data-theme', resolved.themeId)
    root.setAttribute('data-color-scheme', resolved.colorScheme)
    root.setAttribute('data-reduce-motion', resolved.reduceMotion)
    root.setAttribute('data-ambient-glow', String(resolved.ambientGlow))

    for (const [name, value] of Object.entries(resolved.cssVariables)) {
      root.style.setProperty(name, value)
    }

    const themeColorMeta = document.querySelector('meta[name="theme-color"]')
    if (themeColorMeta && resolved.cssVariables['--surface-bg']) {
      themeColorMeta.setAttribute('content', resolved.cssVariables['--surface-bg'])
    }
  }, [resolved, isReducedMotionEffective])

  useEffect(() => () => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current)
    }
  }, [])

  const persistPreferences = useCallback((next: AppearancePreferences) => {
    const sanitized = saveAppearanceToStorage(getBrowserStorage(), next)
    if (desktop) {
      void desktop.savePreferences({ appearance: sanitized }).catch(() => {
        // localStorage already holds the latest preference; ignore transient IPC errors.
      })
    }
    return sanitized
  }, [desktop])

  const updatePreferences = useCallback((patch: Partial<AppearancePreferences>) => {
    setPreferences((current) => {
      const next = sanitizeAppearancePreferences({ ...current, ...patch })
      persistPreferences(next)
      return next
    })
  }, [persistPreferences])

  const applySnapshotAppearance = useCallback((snapshot: LibrarySnapshot) => {
    if (hydratedFromDesktopRef.current) return
    hydratedFromDesktopRef.current = true
    if (snapshot.preferences?.appearance) {
      const sanitized = sanitizeAppearancePreferences(snapshot.preferences.appearance)
      saveAppearanceToStorage(getBrowserStorage(), sanitized)
      setPreferences(sanitized)
    }
  }, [])

  const setThemeId = useCallback((themeId: string) => {
    updatePreferences({ themeId })
  }, [updatePreferences])

  const setAccentMode = useCallback((accentMode: AccentMode) => {
    updatePreferences({ accentMode })
  }, [updatePreferences])

  const setCustomAccent = useCallback((color: string | null) => {
    if (color === null) {
      updatePreferences({ customAccent: null })
      return true
    }
    const normalized = normalizeHexColor(color)
    if (!normalized) return false
    updatePreferences({ customAccent: normalized, accentMode: 'custom' })
    return true
  }, [updatePreferences])

  const setReduceMotion = useCallback((reduceMotion: MotionMode) => {
    updatePreferences({ reduceMotion })
  }, [updatePreferences])

  const setAmbientGlow = useCallback((ambientGlow: boolean) => {
    updatePreferences({ ambientGlow })
  }, [updatePreferences])

  const resetAppearance = useCallback(() => {
    const defaults = { ...DEFAULT_APPEARANCE_PREFERENCES }
    persistPreferences(defaults)
    setPreferences(defaults)
  }, [persistPreferences])

  return {
    preferences,
    resolved,
    isReducedMotionEffective,
    applySnapshotAppearance,
    setThemeId,
    setAccentMode,
    setCustomAccent,
    setReduceMotion,
    setAmbientGlow,
    resetAppearance,
  }
}
