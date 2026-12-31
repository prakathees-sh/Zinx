import type { CompatibilityResult, ExtensionManifest } from './manifest.cjs'

export class ExtensionRegistry {
  constructor(hostOptions?: { hostVersion?: string; apiVersion?: number })
  register(rawManifest: unknown): ExtensionManifest
  get(id: string): ExtensionManifest | undefined
  has(id: string): boolean
  list(): readonly ExtensionManifest[]
  remove(id: string): boolean
  validateRelations(manifest: ExtensionManifest): CompatibilityResult
}
