import { useCallback, useEffect, useState } from 'react'
import type { ProviderAccountSnapshot } from '../../library/desktopBridge'
import type { ZinxDesktopBridge } from '../../library/desktopBridge'

export function useStreamingAccounts(desktop?: ZinxDesktopBridge) {
  const [accounts, setAccounts] = useState<ProviderAccountSnapshot[]>([])
  const [busyProvider, setBusyProvider] = useState<string | null>(null)

  const reload = useCallback(async () => {
    if (!desktop?.getStreamingAccounts) return
    try { setAccounts(await desktop.getStreamingAccounts()) } catch { /* Settings remains usable if the desktop bridge is unavailable. */ }
  }, [desktop])

  useEffect(() => {
    void reload()
    const interval = window.setInterval(() => { void reload() }, 30_000)
    return () => window.clearInterval(interval)
  }, [reload])

  const connect = useCallback(async (providerId: string) => {
    if (!desktop?.connectStreamingAccount) return
    setBusyProvider(providerId)
    try {
      const next = await desktop.connectStreamingAccount(providerId)
      setAccounts((current) => current.map((account) => account.providerId === providerId ? next : account))
    } catch { await reload() }
    finally { setBusyProvider(null) }
  }, [desktop, reload])

  const disconnect = useCallback(async (providerId: string) => {
    if (!desktop?.disconnectStreamingAccount) return
    setBusyProvider(providerId)
    try {
      const next = await desktop.disconnectStreamingAccount(providerId)
      setAccounts((current) => current.map((account) => account.providerId === providerId ? next : account))
    } catch { await reload() }
    finally { setBusyProvider(null) }
  }, [desktop, reload])

  const cancel = useCallback((providerId: string) => {
    void desktop?.cancelStreamingConnect?.(providerId)
  }, [desktop])

  const refresh = useCallback(async (providerId: string) => {
    if (!desktop?.refreshStreamingAccount) return
    setBusyProvider(providerId)
    try {
      const next = await desktop.refreshStreamingAccount(providerId)
      setAccounts((current) => current.map((account) => account.providerId === providerId ? next : account))
    } catch { await reload() }
    finally { setBusyProvider(null) }
  }, [desktop, reload])

  return { accounts, busyProvider, connect, cancel, disconnect, refresh }
}
