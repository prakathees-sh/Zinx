import type { ProviderAccountSnapshot } from '../../library/desktopBridge'

const providerNames: Record<string, string> = { audius: 'Audius', deezer: 'Deezer', spotify: 'Spotify' }
const statusNames: Record<ProviderAccountSnapshot['status'], string> = {
  disconnected: 'Disconnected', connecting: 'Connecting', connected: 'Connected',
  refreshing: 'Refreshing', expired: 'Expired', revoked: 'Access revoked', failed: 'Connection error',
}

export function ProviderAccountsSection({
  accounts,
  busyProvider,
  onConnect,
  onCancel,
  onDisconnect,
  onRefresh,
}: {
  accounts: ProviderAccountSnapshot[]
  busyProvider: string | null
  onConnect: (providerId: string) => void
  onCancel: (providerId: string) => void
  onDisconnect: (providerId: string) => void
  onRefresh: (providerId: string) => void
}) {
  return (
    <section className="appearance-section" aria-label="Provider accounts">
      <div className="appearance-label-row">
        <span className="appearance-label">Provider accounts</span>
        <span className="appearance-meta">Credentials stay in encrypted desktop storage</span>
      </div>
      <div className="provider-account-list">
        {accounts.map((account) => {
          const connecting = busyProvider === account.providerId || account.status === 'connecting'
          const shownStatus = connecting ? 'connecting' : account.status
          const disabledDeezer = account.providerId === 'deezer'
          return (
            <article className="provider-account-card" key={account.providerId}>
              <div className="provider-account-card-main">
                <div>
                  <h3>{providerNames[account.providerId] ?? account.providerId}</h3>
                  <p className="provider-account-desc">
                  {account.accountLabel ? `${account.accountLabel} · ` : ''}{statusNames[shownStatus]}
                  </p>
                  {account.error && <p className="provider-account-error" role="status">{account.error.message}</p>}
                  {disabledDeezer && <p className="provider-account-desc">Account sign-in is unavailable until a safe supported desktop flow is confirmed.</p>}
                </div>
                {connecting ? (
                  <button className="provider-account-action" type="button" onClick={() => onCancel(account.providerId)}>Cancel</button>
                ) : account.status === 'expired' ? (
                  <button className="provider-account-action" type="button" onClick={() => onRefresh(account.providerId)}>Refresh</button>
                ) : account.status === 'connected' ? (
                  <button className="provider-account-action" type="button" onClick={() => onDisconnect(account.providerId)}>Disconnect</button>
                ) : (
                  <button className="provider-account-action" type="button" disabled={disabledDeezer} onClick={() => onConnect(account.providerId)}>Connect</button>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}
