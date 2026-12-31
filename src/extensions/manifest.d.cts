export type ExtensionCapability =
  | 'library.read'
  | 'playback.read'
  | 'playback.control'
  | 'ui.theme'
  | 'storage.scoped'
  | 'diagnostics.emit'

export type ExtensionPermission =
  | 'library:read'
  | 'playback:read'
  | 'playback:control'
  | 'ui:theme'
  | 'storage:scoped'
  | 'diagnostics:emit'

export interface ExtensionManifest {
  readonly manifestVersion: 1
  readonly id: string
  readonly name: string
  readonly version: string
  readonly description: string
  readonly author: string
  readonly apiVersion: number
  readonly zinxVersion: string
  readonly capabilities: readonly ExtensionCapability[]
  readonly permissions: readonly ExtensionPermission[]
  readonly dependencies: readonly string[]
  readonly conflicts: readonly string[]
}

export interface ManifestValidationResult {
  valid: boolean
  manifest?: ExtensionManifest
  errors?: string[]
}

export interface CompatibilityResult {
  compatible: boolean
  errors: string[]
}

export const EXTENSION_MANIFEST_VERSION: 1
export const EXTENSION_API_VERSION: 1
export const ZINX_HOST_VERSION: string
export const EXTENSION_CAPABILITIES: readonly ExtensionCapability[]
export const EXTENSION_PERMISSIONS: readonly ExtensionPermission[]
export const CAPABILITY_PERMISSION_MAP: Readonly<Record<ExtensionCapability, ExtensionPermission>>

export function isValidExtensionId(id: unknown): id is string
export function isValidSemver(version: unknown): version is string
export function parseSemver(version: unknown): { major: number; minor: number; patch: number } | null
export function satisfiesVersionRange(version: string, range: string): boolean
export function validateExtensionManifest(raw: unknown): ManifestValidationResult
export function assertExtensionManifest(raw: unknown): ExtensionManifest
export function checkHostCompatibility(
  manifest: ExtensionManifest,
  options?: { hostVersion?: string; apiVersion?: number },
): CompatibilityResult
export function checkDependenciesAndConflicts(
  manifest: ExtensionManifest,
  otherManifests?: readonly ExtensionManifest[],
): CompatibilityResult
