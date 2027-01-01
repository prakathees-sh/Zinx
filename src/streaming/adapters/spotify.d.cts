import type { ProviderAuthSnapshot, StreamingProvider } from '../contract.cjs'

export interface SpotifyAdapterOptions {
  apiBaseUrl?: string
  market?: string
  authState?: ProviderAuthSnapshot
  fetchImpl?: (url: string, init?: RequestInit) => Promise<{
    ok: boolean
    status: number
    json(): Promise<unknown>
  }>
  getAccessToken?: () => string | null | undefined | Promise<string | null | undefined>
}

export const SPOTIFY_PROVIDER_ID: 'spotify'
export const SPOTIFY_API_BASE_URL: 'https://api.spotify.com/v1'
export const SPOTIFY_WEB_BASE_URL: 'https://open.spotify.com'
export const SPOTIFY_REQUIRED_PLAYBACK_SCOPES: readonly string[]

export function mapSpotifyTrack(raw: unknown): Record<string, unknown> | null
export function createSpotifyProviderAdapter(options?: SpotifyAdapterOptions): StreamingProvider
