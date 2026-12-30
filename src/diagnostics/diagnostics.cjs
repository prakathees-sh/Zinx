/* global module */
const { sanitizeDiagnosticContext } = module.require('./errors.cjs')

const DIAGNOSTIC_SEVERITIES = Object.freeze(['info', 'warn', 'error', 'fatal'])
const DEFAULT_MAX_ENTRIES = 100

function createDiagnosticsLog(options = {}) {
  const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0
    ? options.maxEntries
    : DEFAULT_MAX_ENTRIES
  const nowFn = typeof options.now === 'function' ? options.now : () => Date.now()

  const entries = []
  const listeners = new Set()
  let sequence = 0

  function record(input) {
    if (!input || typeof input !== 'object') throw new TypeError('Diagnostic entry must be an object')
    const severity = DIAGNOSTIC_SEVERITIES.includes(input.severity) ? input.severity : 'info'
    const component = typeof input.component === 'string' && input.component.trim()
      ? input.component.trim().slice(0, 64)
      : 'app'
    const message = typeof input.message === 'string' && input.message.trim()
      ? input.message.trim().slice(0, 200)
      : 'Diagnostic event'
    const code = typeof input.code === 'string' && input.code.trim()
      ? input.code.trim().slice(0, 64)
      : undefined
    const context = sanitizeDiagnosticContext(input.context)

    sequence += 1
    const entry = Object.freeze({
      id: sequence,
      severity,
      timestamp: nowFn(),
      component,
      ...(code ? { code } : {}),
      message,
      ...(context ? { context } : {}),
    })

    entries.push(entry)
    if (entries.length > maxEntries) {
      entries.splice(0, entries.length - maxEntries)
    }

    for (const listener of [...listeners]) {
      try {
        listener(entry)
      } catch {
        // Diagnostics listeners must never disrupt application execution.
      }
    }
    return entry
  }

  function list() {
    return Object.freeze([...entries])
  }

  function getBySeverity(severity) {
    return Object.freeze(entries.filter((entry) => entry.severity === severity))
  }

  function clear() {
    entries.length = 0
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('Diagnostics listener must be a function')
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  return Object.freeze({
    maxEntries,
    record,
    list,
    getBySeverity,
    clear,
    subscribe,
  })
}

module.exports = {
  DEFAULT_MAX_ENTRIES,
  DIAGNOSTIC_SEVERITIES,
  createDiagnosticsLog,
}
