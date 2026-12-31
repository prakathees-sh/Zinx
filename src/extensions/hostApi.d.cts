import type { ExtensionPermissionTarget } from './permissions.cjs'

export class ExtensionCapabilityError extends Error {
  readonly code: 'EXTENSION_CAPABILITY_UNAVAILABLE'
  constructor(code: 'EXTENSION_CAPABILITY_UNAVAILABLE', message: string)
}

export interface ExtensionHostAdapters {
  library?: {
    getTracks?: () => unknown
    getAlbums?: () => unknown
    getArtists?: () => unknown
  }
  playback?: {
    getState?: () => unknown
    play?: () => unknown
    pause?: () => unknown
    next?: () => unknown
    previous?: () => unknown
    seek?: (positionSeconds: number) => unknown
  }
  ui?: {
    registerThemePreset?: (preset: unknown) => unknown
  }
  storage?: {
    get?: (extensionId: string, key: string) => unknown
    set?: (extensionId: string, key: string, value: unknown) => unknown
    delete?: (extensionId: string, key: string) => unknown
  }
  diagnostics?: {
    emit?: (extensionId: string, event: unknown) => unknown
  }
}

export interface ExtensionHostApi {
  readonly apiVersion: number
  readonly extensionId: string
  readonly library: Readonly<{
    getTracks: () => unknown
    getAlbums: () => unknown
    getArtists: () => unknown
  }>
  readonly playback: Readonly<{
    getState: () => unknown
    play: () => unknown
    pause: () => unknown
    next: () => unknown
    previous: () => unknown
    seek: (positionSeconds: number) => unknown
  }>
  readonly ui: Readonly<{
    registerThemePreset: (preset: unknown) => unknown
  }>
  readonly storage: Readonly<{
    get: (key: string) => unknown
    set: (key: string, value: unknown) => unknown
    delete: (key: string) => unknown
  }>
  readonly diagnostics: Readonly<{
    emit: (event: unknown) => unknown
  }>
}

export function createExtensionHostApi(options: {
  extensionId: string
  getRecord: () => ExtensionPermissionTarget | null | undefined
  adapters?: ExtensionHostAdapters
}): ExtensionHostApi
