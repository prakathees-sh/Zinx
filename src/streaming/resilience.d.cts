export type NormalizedErrorCategory =
  | 'network'
  | 'timeout'
  | 'authentication'
  | 'authorization'
  | 'rate-limited'
  | 'unavailable'
  | 'unsupported-region'
  | 'unsupported-capability'
  | 'invalid-response'
  | 'cancelled'
  | 'internal'

export type CircuitBreakerState = 'closed' | 'open' | 'half-open'
export type ProviderAvailabilityState = 'available' | 'degraded' | 'unavailable' | 'recovering'

export interface NormalizedProviderError {
  readonly category: NormalizedErrorCategory
  readonly message: string
  readonly retryable: boolean
  readonly providerId: string | null
  readonly retryAfterMs: number | null
  readonly occurredAt: number
  readonly context?: Readonly<Record<string, string | number | boolean>>
}

export interface RetryExecutionResult<T> {
  readonly ok: boolean
  readonly value?: T
  readonly error?: NormalizedProviderError
  readonly attempts: number
  readonly cancelled: boolean
}

export interface ResilientExecutionResult<T> extends RetryExecutionResult<T> {
  readonly stale: boolean
  readonly circuitRejected: boolean
}

export interface ExecuteWithRetryOptions {
  providerId?: string | null
  maxRetries?: number
  baseDelayMs?: number
  maxDelayMs?: number
  jitterRatio?: number
  timeoutMs?: number
  signal?: AbortSignal
  random?: () => number
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  setTimer?: (callback: () => void, ms: number) => unknown
  clearTimer?: (id: unknown) => void
}

export interface CircuitBreakerSnapshot {
  readonly providerId: string
  readonly state: CircuitBreakerState
  readonly consecutiveFailures: number
  readonly halfOpenSuccesses: number
  readonly openedAt: number | null
  readonly lastFailureAt: number | null
  readonly lastSuccessAt: number | null
  readonly totalFailures: number
  readonly totalSuccesses: number
  readonly totalRejections: number
}

export interface CircuitBreaker {
  canExecute(): boolean
  recordSuccess(): CircuitBreakerSnapshot
  recordFailure(normalizedError?: NormalizedProviderError): CircuitBreakerSnapshot
  reset(): CircuitBreakerSnapshot
  getSnapshot(): CircuitBreakerSnapshot
}

export interface ProviderResilienceSnapshot {
  readonly providerId: string
  readonly availability: ProviderAvailabilityState
  readonly circuitState: CircuitBreakerState
  readonly consecutiveFailures: number
  readonly lastError: NormalizedProviderError | null
  readonly lastSuccessAt: number | null
  readonly lastFailureAt: number | null
  readonly totalSuccesses: number
  readonly totalFailures: number
  readonly totalRejections: number
  readonly generation: number
}

export interface ResilienceDiagnosticEvent {
  readonly providerId: string
  readonly type: string
  readonly category: NormalizedErrorCategory | null
  readonly timestamp: number
}

export interface ResilienceDiagnosticSnapshot {
  readonly providers: readonly ProviderResilienceSnapshot[]
  readonly events: readonly ResilienceDiagnosticEvent[]
  readonly capturedAt: number
}

export interface ProviderResilienceManager {
  execute<T>(
    providerId: string,
    operation: (ctx: { signal?: AbortSignal }) => Promise<T> | T,
    options?: Omit<ExecuteWithRetryOptions, 'providerId' | 'now'>,
  ): Promise<ResilientExecutionResult<T>>
  invalidateProvider(providerId: string): number
  resetProvider(providerId: string): ProviderResilienceSnapshot
  getProviderSnapshot(providerId: string): ProviderResilienceSnapshot | null
  getDiagnosticSnapshot(): ResilienceDiagnosticSnapshot
  subscribe(listener: (snapshot: ProviderResilienceSnapshot) => void): () => void
}

export const NORMALIZED_ERROR_CATEGORIES: readonly NormalizedErrorCategory[]
export const NORMALIZED_ERROR_MESSAGES: Readonly<Record<NormalizedErrorCategory, string>>
export const CIRCUIT_BREAKER_STATES: readonly CircuitBreakerState[]
export const PROVIDER_AVAILABILITY_STATES: readonly ProviderAvailabilityState[]

export function parseRetryAfterMs(value: unknown, nowMs?: number): number | null
export function createNormalizedProviderError(input?: {
  category?: NormalizedErrorCategory
  providerId?: string | null
  retryAfterMs?: number | null
  retryable?: boolean
  context?: Record<string, unknown>
  occurredAt?: number
}): NormalizedProviderError
export function isNormalizedProviderError(value: unknown): value is NormalizedProviderError
export function normalizeProviderError(error: unknown, options?: { providerId?: string | null; now?: () => number }): NormalizedProviderError
export function computeRetryDelayMs(options?: {
  attempt?: number
  baseDelayMs?: number
  maxDelayMs?: number
  jitterRatio?: number
  retryAfterMs?: number | null
  random?: () => number
}): number
export function executeWithRetry<T>(
  operation: (ctx: { signal?: AbortSignal }) => Promise<T> | T,
  options?: ExecuteWithRetryOptions,
): Promise<RetryExecutionResult<T>>
export function createCircuitBreaker(options?: {
  providerId?: string
  failureThreshold?: number
  openDurationMs?: number
  halfOpenSuccessThreshold?: number
  now?: () => number
}): CircuitBreaker
export function createProviderResilienceManager(options?: {
  failureThreshold?: number
  openDurationMs?: number
  halfOpenSuccessThreshold?: number
  maxEvents?: number
  now?: () => number
}): ProviderResilienceManager
