import type { MusicSourceError } from '../music-sources/types'

export type ErrorCategory = 'source' | 'library' | 'playback' | 'platform' | 'persistence' | 'unknown'
export type ErrorSeverity = 'recoverable' | 'fatal'
export type DiagnosticContext = Readonly<Record<string, string | number | boolean>>

export interface ZinxError {
  readonly code: string
  readonly message: string
  readonly category: ErrorCategory
  readonly retryable: boolean
  readonly severity: ErrorSeverity
  readonly context?: DiagnosticContext
}

export const ERROR_CATEGORIES: readonly ErrorCategory[]
export const ERROR_SEVERITIES: readonly ErrorSeverity[]

export function sanitizeDiagnosticContext(raw: unknown): DiagnosticContext | undefined
export function createAppError(
  code: string,
  options?: { category?: ErrorCategory; severity?: ErrorSeverity; retryable?: boolean; context?: Record<string, unknown> },
): ZinxError
export function fromMusicSourceError(error: MusicSourceError, context?: Record<string, unknown>): ZinxError
export function isAppError(value: unknown): value is ZinxError
export function toSafeAppError(error: unknown, fallbackCode?: string, context?: Record<string, unknown>): ZinxError
