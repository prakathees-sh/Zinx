import type { DiagnosticContext } from './errors.cjs'

export type DiagnosticSeverity = 'info' | 'warn' | 'error' | 'fatal'

export interface DiagnosticEntry {
  readonly id: number
  readonly severity: DiagnosticSeverity
  readonly timestamp: number
  readonly component: string
  readonly code?: string
  readonly message: string
  readonly context?: DiagnosticContext
}

export interface DiagnosticInput {
  severity: DiagnosticSeverity
  component: string
  message: string
  code?: string
  context?: Record<string, unknown>
}

export interface DiagnosticsLog {
  readonly maxEntries: number
  record(input: DiagnosticInput): DiagnosticEntry
  list(): readonly DiagnosticEntry[]
  getBySeverity(severity: DiagnosticSeverity): readonly DiagnosticEntry[]
  clear(): void
  subscribe(listener: (entry: DiagnosticEntry) => void): () => void
}

export const DEFAULT_MAX_ENTRIES: number
export const DIAGNOSTIC_SEVERITIES: readonly DiagnosticSeverity[]

export function createDiagnosticsLog(options?: { maxEntries?: number; now?: () => number }): DiagnosticsLog
