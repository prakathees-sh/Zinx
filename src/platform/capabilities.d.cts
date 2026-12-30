import type { PlatformCapabilities, PlatformCapabilityKey, PlatformCapabilitySupport } from './types'

export const PLATFORM_CAPABILITY_KEYS: readonly PlatformCapabilityKey[]

export function createUnsupportedCapability(reason?: string): PlatformCapabilitySupport
export function createSupportedCapability(): PlatformCapabilitySupport
export function createPlatformCapabilities(
  overrides?: Partial<Record<PlatformCapabilityKey, PlatformCapabilitySupport>>,
): PlatformCapabilities
export function isCapabilitySupported(capabilities: PlatformCapabilities, key: PlatformCapabilityKey): boolean
export function assertPlatformCapability(capabilities: PlatformCapabilities, key: PlatformCapabilityKey): void
