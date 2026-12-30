const test = require('node:test')
const assert = require('node:assert/strict')
const { createAppError, fromMusicSourceError, isAppError, sanitizeDiagnosticContext, toSafeAppError } = require('../src/diagnostics/errors.cjs')
const { createDiagnosticsLog } = require('../src/diagnostics/diagnostics.cjs')
const { createMusicSourceError } = require('../src/music-sources/contract.cjs')

test('structured error model enforces fixed user-safe messages, categories, and severities', () => {
  const err = createAppError('library.scan-failed', { context: { count: 3 } })
  assert.equal(Object.isFrozen(err), true)
  assert.equal(isAppError(err), true)
  assert.equal(err.code, 'library.scan-failed')
  assert.equal(err.category, 'library')
  assert.equal(err.severity, 'recoverable')
  assert.equal(err.retryable, true)
  assert.deepEqual(err.context, { count: 3 })

  const fatal = createAppError('persistence.read-only')
  assert.equal(fatal.severity, 'fatal')
  assert.equal(fatal.retryable, false)

  const unknown = createAppError('nonexistent.code')
  assert.equal(unknown.code, 'app.unknown')
})

test('fromMusicSourceError and toSafeAppError preserve MusicSourceError and strip sensitive internals', () => {
  const srcErr = createMusicSourceError('network', true)
  const converted = fromMusicSourceError(srcErr, { sourceId: 'local-library', token: 'secret', filePath: '/etc/passwd' })
  assert.equal(converted.code, 'source.network')
  assert.equal(converted.category, 'source')
  assert.equal(converted.retryable, true)
  assert.deepEqual(converted.context, { sourceId: 'local-library' })

  const rawThrow = new Error('ENOENT: /home/user/secret.mp3 stack trace')
  const safe = toSafeAppError(rawThrow, 'library.load-failed', { stack: rawThrow.stack, password: 'pw', ok: true })
  assert.equal(safe.code, 'library.load-failed')
  assert.doesNotMatch(safe.message, /secret\.mp3|ENOENT/)
  assert.deepEqual(safe.context, { ok: true })

  const unsupported = new Error('Nope')
  unsupported.name = 'UnsupportedPlatformCapabilityError'
  assert.equal(toSafeAppError(unsupported).code, 'platform.unsupported')

  assert.equal(sanitizeDiagnosticContext({ authorization: 'Bearer x', artworkPath: '/a/b.jpg' }), undefined)
})

test('diagnostics log is bounded, sanitizes context, filters by severity, and notifies subscribers safely', () => {
  let tick = 1000
  const log = createDiagnosticsLog({ maxEntries: 3, now: () => (tick += 1) })
  const received = []
  const unsubscribe = log.subscribe((entry) => received.push(entry))
  log.subscribe(() => { throw new Error('listener boom') })

  log.record({ severity: 'info', component: 'library', message: 'Loaded', context: { trackCount: 5, token: 'hide' } })
  log.record({ severity: 'warn', component: 'source', message: 'Unavailable' })
  log.record({ severity: 'error', component: 'playback', code: 'playback.load-failed', message: 'Failed' })
  log.record({ severity: 'fatal', component: 'store', code: 'persistence.read-only', message: 'Read-only' })

  const list = log.list()
  assert.equal(list.length, 3)
  assert.deepEqual(list.map((e) => e.severity), ['warn', 'error', 'fatal'])
  assert.equal(log.getBySeverity('fatal').length, 1)
  assert.equal(received[0].context.trackCount, 5)
  assert.equal('token' in received[0].context, false)

  unsubscribe()
  log.clear()
  assert.equal(log.list().length, 0)
})
