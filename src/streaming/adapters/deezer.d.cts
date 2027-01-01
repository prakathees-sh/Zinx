import type { StreamingProvider } from '../contract.cjs'

export interface DeezerAdapterOptions {
  apiBaseUrl?: string
  fetchImpl?: (url: string, init?: RequestInit) => Promise<{
    ok: boolean
    status: number
    json(): Promise<unknown>
  }>
}

export const DEEZER_PROVIDER_ID: 'deezer'
export const DEEZER_API_BASE_URL: 'https://api.deezer.com'
export const DEEZER_WEB_BASE_URL: 'https://www.deezer.com'
export const DEEZER_EMBED_BASE_URL: 'https://widget.deezer.com/widget/dark/track'

export function mapDeezerTrack(raw: unknown): Record<string, unknown> | null
export function createDeezerProviderAdapter(options?: DeezerAdapterOptions): StreamingProvider
