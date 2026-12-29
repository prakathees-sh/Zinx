const test = require('node:test')
const assert = require('node:assert/strict')
const { createMusicSourceError } = require('../src/music-sources/contract.cjs')
const { MusicSourceRegistry } = require('../src/music-sources/registry.cjs')
const { MusicSourceLifecycleManager } = require('../src/music-sources/lifecycle.cjs')

function source(id, status = 'loading', error) {
  return {
    id,
    name: `Source ${id}`,
    kind: 'authorized-service',
    capabilities: { browse: { tracks: false, albums: false, artists: false, playlists: false }, canSearch: false },
    availability: { status, ...(error ? { error } : {}) },
  }
}

function managerWith(id, status = 'loading', error) {
  const registry = new MusicSourceRegistry()
  const registeredSource = source(id, status, error)
  registry.register(registeredSource)
  return { registry, registeredSource, manager: new MusicSourceLifecycleManager(registry) }
}

test('initial snapshots are seeded from source availability without mutating source definitions', () => {
  const initialError = createMusicSourceError('network')
  const { registeredSource, manager } = managerWith('initial-source', 'failed', initialError)
  const snapshot = manager.getStatus('initial-source')
  assert.deepEqual(snapshot, { sourceId: 'initial-source', status: 'failed', error: initialError })
  assert.notEqual(snapshot.error, initialError)
  assert.equal(registeredSource.availability.status, 'failed')
  assert.equal(registeredSource.availability.error, initialError)
})

test('every documented state transition is accepted', () => {
  const validTransitions = [
    ['loading', 'available'], ['loading', 'unavailable'], ['loading', 'failed'],
    ['available', 'loading'], ['available', 'unavailable'], ['available', 'failed'],
    ['unavailable', 'loading'], ['unavailable', 'available'], ['unavailable', 'failed'],
    ['failed', 'loading'], ['failed', 'available'], ['failed', 'unavailable'],
  ]
  for (const [from, to] of validTransitions) {
    const initialError = from === 'failed' ? createMusicSourceError('unknown') : undefined
    const { manager } = managerWith('transition-source', from, initialError)
    const nextError = to === 'failed' ? createMusicSourceError('network') : undefined
    assert.equal(manager.transition('transition-source', to, nextError).status, to, `${from} -> ${to}`)
  }
})

test('invalid, repeated, and unknown transitions are rejected', () => {
  const { manager } = managerWith('transition-source')
  assert.throws(() => manager.transition('transition-source', 'loading'), /Invalid music source transition/)
  manager.transition('transition-source', 'available')
  assert.throws(() => manager.transition('transition-source', 'available'), /Invalid music source transition: available -> available/)
  assert.throws(() => manager.transition('unknown-source', 'available'), { name: 'RangeError', message: 'Unknown music source: unknown-source' })
  assert.equal(manager.getStatus('unknown-source'), undefined)
  assert.throws(() => manager.transition('transition-source', 'connecting'), /Invalid music source availability status/)
  assert.throws(() => manager.transition(''), /stable identifier/)
})

test('failed transitions require a valid structured source error', () => {
  const { manager } = managerWith('error-source')
  assert.throws(() => manager.transition('error-source', 'failed'), /requires a valid music source error/)
  assert.throws(() => manager.transition('error-source', 'failed', new Error('private provider detail')), /requires a valid music source error/)
  assert.throws(() => manager.transition('error-source', 'failed', { code: 'network', message: 'token=secret', retryable: true }), /requires a valid music source error/)
  assert.equal(manager.getStatus('error-source').status, 'loading')
})

test('transitioning out of failed clears its previous error', () => {
  const { manager } = managerWith('recovering-source')
  const failure = createMusicSourceError('network')
  manager.transition('recovering-source', 'failed', failure)
  assert.equal(manager.getStatus('recovering-source').error.code, 'network')
  const recovered = manager.transition('recovering-source', 'available')
  assert.equal(recovered.error, null)
  assert.equal(manager.getStatus('recovering-source').error, null)
  assert.throws(() => manager.transition('recovering-source', 'unavailable', failure), /Only failed status can include/)
})

test('status snapshots, errors, and status lists cannot be mutated by callers', () => {
  const { manager } = managerWith('immutable-source')
  const failed = manager.transition('immutable-source', 'failed', createMusicSourceError('unknown'))
  assert.equal(Object.isFrozen(failed), true)
  assert.equal(Object.isFrozen(failed.error), true)
  assert.equal(Object.isFrozen(manager.listStatuses()), true)
  failed.status = 'available'
  failed.error.message = 'unsafe'
  assert.equal(failed.status, 'failed')
  assert.notEqual(failed.error.message, 'unsafe')
  assert.throws(() => { manager.listStatuses().push(failed) }, TypeError)
  assert.equal(manager.getStatus('immutable-source').status, 'failed')
})

test('subscriptions receive ordered snapshots and can unsubscribe safely', () => {
  const { manager } = managerWith('subscribe-source')
  const firstListenerSnapshots = []
  const secondListenerSnapshots = []
  const unsubscribeFirst = manager.subscribe((snapshot) => firstListenerSnapshots.push(snapshot))
  manager.subscribe((snapshot) => secondListenerSnapshots.push(snapshot))
  manager.transition('subscribe-source', 'available')
  manager.transition('subscribe-source', 'unavailable')
  unsubscribeFirst()
  unsubscribeFirst()
  manager.transition('subscribe-source', 'loading')
  assert.deepEqual(firstListenerSnapshots.map((snapshot) => snapshot.status), ['available', 'unavailable'])
  assert.deepEqual(secondListenerSnapshots.map((snapshot) => snapshot.status), ['available', 'unavailable', 'loading'])
})

test('listener failures do not block other listeners or later state changes', () => {
  const { manager } = managerWith('listener-source')
  const received = []
  manager.subscribe(() => { throw new Error('listener failure') })
  manager.subscribe((snapshot) => received.push(snapshot.status))
  assert.doesNotThrow(() => manager.transition('listener-source', 'available'))
  assert.doesNotThrow(() => manager.transition('listener-source', 'failed', createMusicSourceError('unknown')))
  assert.deepEqual(received, ['available', 'failed'])
  assert.equal(manager.getStatus('listener-source').status, 'failed')
})

test('reentrant transitions notify all listeners in deterministic event order', () => {
  const { manager } = managerWith('reentrant-source')
  const received = []
  let triggered = false
  manager.subscribe((snapshot) => {
    received.push(`first:${snapshot.status}`)
    if (snapshot.status === 'available' && !triggered) {
      triggered = true
      manager.transition('reentrant-source', 'unavailable')
    }
  })
  manager.subscribe((snapshot) => received.push(`second:${snapshot.status}`))
  manager.transition('reentrant-source', 'available')
  assert.deepEqual(received, ['first:available', 'second:available', 'first:unavailable', 'second:unavailable'])
})

test('lifecycle manager instances keep independent runtime state', () => {
  const registry = new MusicSourceRegistry()
  registry.register(source('independent-source'))
  const firstManager = new MusicSourceLifecycleManager(registry)
  const secondManager = new MusicSourceLifecycleManager(registry)
  firstManager.transition('independent-source', 'available')
  assert.equal(firstManager.getStatus('independent-source').status, 'available')
  assert.equal(secondManager.getStatus('independent-source').status, 'loading')
  assert.equal(registry.get('independent-source').availability.status, 'loading')
})

test('sources registered after manager creation are initialized when next observed', () => {
  const registry = new MusicSourceRegistry()
  const manager = new MusicSourceLifecycleManager(registry)
  registry.register(source('late-source', 'unavailable'))
  assert.equal(manager.getStatus('late-source').status, 'unavailable')
  assert.deepEqual(manager.listStatuses().map((snapshot) => snapshot.sourceId), ['late-source'])
})
