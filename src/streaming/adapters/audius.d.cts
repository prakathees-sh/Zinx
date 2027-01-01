import type { StreamingProvider } from '../contract.cjs'

export interface AudiusAdapterOptions {
  apiBaseUrl?: string
  appName?: string
  fetchImpl?: (url: string, init?: RequestInit) => Promise<{
    ok: boolean
    status: number
    json(): Promise<unknown>
  }>
  getApiKey?: () => string | null | undefined | Promise<string | null | undefined>
}

export const AUDIUS_PROVIDER_ID: 'audius'
export const AUDIUS_API_BASE_URL: 'https://api.audius.co/v1'
export const AUDIUS_WEB_BASE_URL: 'https://audius.co'

export function mapAudiusTrack(raw: unknown): Record<string, unknown> | null
export function createAudiusProviderAdapter(options?: AudiusAdapterOptions): StreamingProvider
