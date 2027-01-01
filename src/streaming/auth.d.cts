import type { ProviderAuthSnapshot, StreamingError } from './contract.cjs'

export type ProviderAuthState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'refreshing'
  | 'expired'
  | 'revoked'
  | 'failed'

export type AuthErrorCode =
  | 'authentication-required'
  | 'invalid-scopes'
  | 'refresh-failed'
  | 'credentials-revoked'
  | 'storage-unavailable'
  | 'connection-failed'
  | 'cancelled'

export interface AuthError {
  readonly code: AuthErrorCode
  readonly message: string
  readonly retryable: boolean
}

export interface ScopeValidationResult {
  readonly valid: boolean
  readonly granted: readonly string[]
  readonly missing: readonly string[]
}

export interface StoredCredentialRecord {
  readonly providerId: string
  readonly credentials: Record<string, unknown>
  readonly expiresAt: number | null
  readonly scopes: readonly string[]
  readonly accountLabel: string | null
  readonly storedAt: number
}

export interface CredentialStorageAdapter {
  readonly kind: string
  readonly isPersistent: boolean
  readonly isEncrypted: boolean
  get(providerId: string): Promise<StoredCredentialRecord | null>
  set(providerId: string, record: StoredCredentialRecord): Promise<void>
  delete(providerId: string): Promise<boolean>
}

export interface AuthAdapterResult {
  accountLabel?: string | null
  expiresAt?: number | null
  scopes?: readonly string[]
  credentials?: Record<string, unknown>
}

export interface ProviderAuthAdapter {
  readonly providerId: string
  readonly requiredScopes?: readonly string[]
  connect(options?: { signal?: AbortSignal }): Promise<AuthAdapterResult>
  disconnect(options?: { signal?: AbortSignal; storedCredentials?: Record<string, unknown> | null }): Promise<void>
  refresh?(current: StoredCredentialRecord | null, options?: { signal?: AbortSignal }): Promise<AuthAdapterResult>
}

export interface ProviderAccountSnapshot {
  readonly providerId: string
  readonly status: ProviderAuthState
  readonly accountLabel: string | null
  readonly expiresAt: number | null
  readonly scopes: readonly string[]
  readonly hasSession: boolean
  readonly hasRequiredScopes: boolean
  readonly storageKind: string
  readonly error: AuthError | StreamingError | null
  readonly updatedAt: number
}

export interface AuthLifecycleManager {
  readonly storageKind: string
  readonly storageIsPersistent: boolean
  readonly storageIsEncrypted: boolean
  registerAdapter(adapter: ProviderAuthAdapter): ProviderAuthAdapter
  getAdapter(providerId: string): ProviderAuthAdapter | undefined
  getSnapshot(providerId: string): ProviderAccountSnapshot | null
  getContractSnapshot(providerId: string): ProviderAuthSnapshot | null
  listSnapshots(): readonly ProviderAccountSnapshot[]
  restore(providerId: string): Promise<ProviderAccountSnapshot | null>
  getAccessToken(providerId: string): Promise<string | null>
  hasRequiredScopes(providerId: string, requiredScopes?: readonly string[]): boolean
  connect(providerId: string, options?: { signal?: AbortSignal }): Promise<ProviderAccountSnapshot | null>
  refresh(providerId: string, options?: { signal?: AbortSignal }): Promise<ProviderAccountSnapshot | null>
  disconnect(providerId: string, options?: { signal?: AbortSignal }): Promise<ProviderAccountSnapshot>
  markRevoked(providerId: string): Promise<ProviderAccountSnapshot>
  checkExpiry(providerId: string): ProviderAccountSnapshot | null
  subscribe(listener: (snapshot: ProviderAccountSnapshot) => void): () => void
}

export const PROVIDER_AUTH_STATES: readonly ProviderAuthState[]
export const AUTH_ERROR_MESSAGES: Readonly<Record<AuthErrorCode, string>>

export function createAuthError(code: AuthErrorCode, retryable?: boolean): AuthError
export function isAuthError(value: unknown): value is AuthError
export function validateRequiredScopes(grantedScopes: unknown, requiredScopes?: readonly string[]): ScopeValidationResult
export function redactSecrets<T>(value: T): T
export function assertCredentialStorageAdapter(storage: unknown): CredentialStorageAdapter
export function createInMemoryCredentialStorage(): CredentialStorageAdapter
export function assertAuthAdapter(adapter: unknown): ProviderAuthAdapter
export function createProviderAccountSnapshot(input: {
  providerId: string
  status: ProviderAuthState
  accountLabel?: string | null
  expiresAt?: number | null
  scopes?: readonly string[]
  requiredScopes?: readonly string[]
  storageKind?: string
  error?: AuthError | StreamingError | null
  updatedAt?: number
}): ProviderAccountSnapshot
export function toContractAuthSnapshot(accountSnapshot: ProviderAccountSnapshot): ProviderAuthSnapshot
export function createAuthLifecycleManager(options?: {
  storage?: CredentialStorageAdapter
  now?: () => number
  expiryBufferMs?: number
}): AuthLifecycleManager
