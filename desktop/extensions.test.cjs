const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  EXTENSION_API_VERSION,
  EXTENSION_CAPABILITIES,
  EXTENSION_MANIFEST_VERSION,
  EXTENSION_PERMISSIONS,
  ZINX_HOST_VERSION,
  assertExtensionManifest,
  checkDependenciesAndConflicts,
  checkHostCompatibility,
  isValidExtensionId,
  satisfiesVersionRange,
  validateExtensionManifest,
} = require('../src/extensions/manifest.cjs')
const {
  ExtensionPermissionError,
  assertCapabilityAuthorized,
  grantPermissions,
  hasPermission,
  revokePermissions,
  validatePermissionGrantSet,
} = require('../src/extensions/permissions.cjs')
const {
  ExtensionCapabilityError,
  createExtensionHostApi,
} = require('../src/extensions/hostApi.cjs')
const { ExtensionRegistry } = require('../src/extensions/registry.cjs')
const {
  EXTENSION_LIFECYCLE_STATES,
  ExtensionLifecycleManager,
} = require('../src/extensions/lifecycle.cjs')
const {
  EXTENSION_STATE_VERSION,
  migrateExtensionState,
  validateExtensionState,
} = require('../src/extensions/stateStorage.cjs')
const {
  validateExtensionIdArgs,
  validateExtensionPermissionArgs,
  validatePreferences,
} = require('./security.cjs')
const { migrateStore } = require('./store.cjs')

const ROOT = path.join(__dirname, '..')

function makeManifest(overrides = {}) {
  return {
    manifestVersion: EXTENSION_MANIFEST_VERSION,
    id: 'zinx.sample-ext',
    name: 'Sample Extension',
    version: '1.0.0',
    description: 'A sample extension for testing.',
    author: 'ZINX Team',
    apiVersion: EXTENSION_API_VERSION,
    zinxVersion: `^${ZINX_HOST_VERSION}`,
    capabilities: ['library.read', 'playback.read'],
    permissions: ['library:read', 'playback:read'],
    dependencies: [],
    conflicts: [],
    ...overrides,
  }
}

test('M9.4: manifest validation accepts valid manifests and rejects malformed ones', () => {
  const valid = validateExtensionManifest(makeManifest())
  assert.equal(valid.valid, true)
  assert.equal(Object.isFrozen(valid.manifest), true)
  assert.equal(valid.manifest.id, 'zinx.sample-ext')
  assert.deepEqual(valid.manifest.capabilities, ['library.read', 'playback.read'])

  assert.equal(isValidExtensionId('zinx.valid_1-ext'), true)
  assert.equal(isValidExtensionId('BadUpperCase'), false)
  assert.equal(isValidExtensionId('a..b'), false)
  assert.equal(isValidExtensionId('x'), false)

  // Missing required permission for capability
  const missingPerm = validateExtensionManifest(makeManifest({
    capabilities: ['library.read', 'playback.control'],
    permissions: ['library:read'],
  }))
  assert.equal(missingPerm.valid, false)
  assert.ok(missingPerm.errors.some((e) => e.includes('playback:control')))

  // Unknown capability, unknown permission, extra field, bad version, unsupported manifestVersion
  const invalidCases = [
    null,
    [],
    makeManifest({ manifestVersion: 2 }),
    makeManifest({ version: '1.0' }),
    makeManifest({ apiVersion: 0 }),
    makeManifest({ zinxVersion: 'latest' }),
    makeManifest({ capabilities: ['fs.write'], permissions: [] }),
    makeManifest({ permissions: ['shell:exec'] }),
    makeManifest({ extraField: true }),
    makeManifest({ dependencies: ['zinx.sample-ext'] }),
    makeManifest({ conflicts: ['zinx.sample-ext'] }),
    makeManifest({ dependencies: ['zinx.other'], conflicts: ['zinx.other'] }),
  ]
  for (const invalid of invalidCases) {
    assert.equal(validateExtensionManifest(invalid).valid, false)
    assert.throws(() => assertExtensionManifest(invalid), TypeError)
  }

  assert.ok(EXTENSION_CAPABILITIES.length > 0)
  assert.ok(EXTENSION_PERMISSIONS.length > 0)
})

test('M9.4: registry supports registration, lookup, enumeration, removal, and prevents duplicates', () => {
  const registry = new ExtensionRegistry()
  const manifest = makeManifest()
  const registered = registry.register(manifest)

  assert.equal(registered.id, manifest.id)
  assert.equal(registry.has(manifest.id), true)
  assert.equal(registry.get(manifest.id), registered)
  assert.equal(registry.list().length, 1)

  assert.throws(() => registry.register(manifest), /already registered/)
  assert.throws(() => registry.register(makeManifest({ id: 'zinx.bad-api', apiVersion: 99 })), /incompatible/)
  assert.throws(() => registry.get('INVALID'), TypeError)

  assert.equal(registry.remove(manifest.id), true)
  assert.equal(registry.has(manifest.id), false)
  assert.equal(registry.get(manifest.id), undefined)
  assert.equal(registry.remove(manifest.id), false)
})

test('M9.4: host compatibility and dependency/conflict checks work accurately', () => {
  assert.equal(satisfiesVersionRange('0.1.0', '^0.1.0'), true)
  assert.equal(satisfiesVersionRange('0.1.5', '^0.1.0'), true)
  assert.equal(satisfiesVersionRange('0.2.0', '^0.1.0'), false)
  assert.equal(satisfiesVersionRange('1.2.3', '~1.2.0'), true)
  assert.equal(satisfiesVersionRange('1.3.0', '~1.2.0'), false)
  assert.equal(satisfiesVersionRange('2.0.0', '>=1.0.0'), true)
  assert.equal(satisfiesVersionRange('0.9.0', '>=1.0.0'), false)
  assert.equal(satisfiesVersionRange('0.1.0', '0.1.0'), true)
  assert.equal(satisfiesVersionRange('0.1.1', '0.1.0'), false)

  const compat = checkHostCompatibility(makeManifest({ apiVersion: 2, zinxVersion: '>=1.0.0' }), {
    hostVersion: '0.1.0',
    apiVersion: 1,
  })
  assert.equal(compat.compatible, false)
  assert.equal(compat.errors.length, 2)

  const base = assertExtensionManifest(makeManifest({ id: 'zinx.base' }))
  const rival = assertExtensionManifest(makeManifest({ id: 'zinx.rival', conflicts: ['zinx.feature'] }))
  const feature = assertExtensionManifest(makeManifest({
    id: 'zinx.feature',
    dependencies: ['zinx.base', 'zinx.missing'],
    conflicts: [],
  }))

  const rel = checkDependenciesAndConflicts(feature, [base, rival])
  assert.equal(rel.compatible, false)
  assert.ok(rel.errors.some((e) => e.includes('Missing dependency: zinx.missing')))
  assert.ok(rel.errors.some((e) => e.includes('Conflicts with installed extension: zinx.rival')))
})

test('M9.5: lifecycle manager enforces valid transitions and rejects invalid ones', () => {
  assert.deepEqual(EXTENSION_LIFECYCLE_STATES, [
    'discovered',
    'installed',
    'enabled',
    'disabled',
    'failed',
    'uninstalled',
  ])

  const registry = new ExtensionRegistry()
  registry.register(makeManifest())
  const events = []
  const manager = new ExtensionLifecycleManager(registry)
  const unsubscribe = manager.subscribe((snapshot) => events.push(snapshot.state))

  assert.equal(manager.getRecord('zinx.sample-ext').state, 'discovered')

  // Invalid transitions from discovered
  assert.throws(() => manager.enable('zinx.sample-ext'), /Invalid extension lifecycle transition/)
  assert.throws(() => manager.disable('zinx.sample-ext'), /Invalid extension lifecycle transition/)
  assert.throws(() => manager.uninstall('zinx.sample-ext'), /Invalid extension lifecycle transition/)

  assert.equal(manager.install('zinx.sample-ext').state, 'installed')
  assert.throws(() => manager.install('zinx.sample-ext'), /Invalid extension lifecycle transition/)

  assert.equal(manager.enable('zinx.sample-ext').state, 'enabled')
  // Cannot uninstall directly while enabled
  assert.throws(() => manager.uninstall('zinx.sample-ext'), /Invalid extension lifecycle transition/)

  manager.grantPermissions('zinx.sample-ext', ['library:read'])
  assert.equal(manager.hasPermission('zinx.sample-ext', 'library:read'), true)

  assert.equal(manager.disable('zinx.sample-ext').state, 'disabled')
  assert.equal(manager.uninstall('zinx.sample-ext').state, 'uninstalled')
  // Uninstall must revoke all granted permissions
  assert.equal(manager.hasPermission('zinx.sample-ext', 'library:read'), false)

  unsubscribe()
  assert.deepEqual(events, ['installed', 'enabled', 'enabled', 'disabled', 'uninstalled'])
})

test('M9.5: lifecycle failure triggers cleanup and leaves consistent failed state', () => {
  const registry = new ExtensionRegistry()
  registry.register(makeManifest())
  const cleanedUp = []

  const manager = new ExtensionLifecycleManager(registry, {
    onEnable: () => { throw new Error('Simulated enable failure') },
    onCleanup: (id) => cleanedUp.push(id),
  })

  manager.install('zinx.sample-ext')
  assert.throws(() => manager.enable('zinx.sample-ext'), /Simulated enable failure/)

  const failed = manager.getRecord('zinx.sample-ext')
  assert.equal(failed.state, 'failed')
  assert.equal(failed.lastError, 'Simulated enable failure')
  assert.deepEqual(cleanedUp, ['zinx.sample-ext'])

  // Can disable or uninstall from failed state cleanly
  const disabled = manager.disable('zinx.sample-ext')
  assert.equal(disabled.state, 'disabled')
  assert.equal(disabled.lastError, null)
})

test('M9.5: permissions enforce strict vocabulary, grant/revoke, and host API authorization', () => {
  const registry = new ExtensionRegistry()
  registry.register(makeManifest({
    capabilities: ['library.read', 'playback.control'],
    permissions: ['library:read', 'playback:control'],
  }))
  const manager = new ExtensionLifecycleManager(registry)
  manager.install('zinx.sample-ext')

  // Validation helpers
  assert.equal(validatePermissionGrantSet(['library:read'], ['library:read']).valid, true)
  assert.equal(validatePermissionGrantSet(['library:read'], ['playback:read']).valid, false)
  assert.equal(validatePermissionGrantSet(['library:read'], ['fs:read']).valid, false)

  assert.throws(() => grantPermissions(manager.getRecord('zinx.sample-ext'), ['ui:theme']), ExtensionPermissionError)
  assert.throws(() => grantPermissions(manager.getRecord('zinx.sample-ext'), ['unknown:perm']), ExtensionPermissionError)
  assert.deepEqual(revokePermissions({ id: 'zinx.sample-ext', declaredPermissions: ['library:read'], grantedPermissions: ['library:read'] }, ['library:read']), [])

  const hostApi = createExtensionHostApi({
    extensionId: 'zinx.sample-ext',
    getRecord: () => manager.getRecord('zinx.sample-ext'),
    adapters: {
      library: { getTracks: () => ['track-1'] },
      playback: { play: () => 'playing' },
    },
  })

  // Not enabled yet
  assert.throws(() => hostApi.library.getTracks(), /must be enabled/)

  // Enabled but permission not granted
  manager.enable('zinx.sample-ext')
  assert.throws(() => hostApi.library.getTracks(), /lacks granted permission/)
  assert.throws(() => assertCapabilityAuthorized(manager.getRecord('zinx.sample-ext'), 'ui.theme'), /does not declare capability/)

  // Grant library:read only
  manager.grantPermissions('zinx.sample-ext', ['library:read'])
  assert.deepEqual(hostApi.library.getTracks(), ['track-1'])
  assert.throws(() => hostApi.playback.play(), /lacks granted permission/)

  // Declared + granted but adapter unavailable
  assert.throws(() => hostApi.library.getAlbums(), ExtensionCapabilityError)

  // Revoking immediately blocks access
  manager.revokePermissions('zinx.sample-ext', ['library:read'])
  assert.throws(() => hostApi.library.getTracks(), /lacks granted permission/)
  assert.equal(hasPermission(manager.getRecord('zinx.sample-ext'), 'library:read'), false)

  // Ensure no Node/Electron/eval escapes exist in src/extensions/
  const extDir = path.join(ROOT, 'src/extensions')
  for (const file of fs.readdirSync(extDir).filter((name) => name.endsWith('.cjs'))) {
    const source = fs.readFileSync(path.join(extDir, file), 'utf8')
    assert.doesNotMatch(source, /require\(['"](node:|electron)/)
    assert.doesNotMatch(source, /\beval\s*\(|new Function\s*\(/)
  }
})

test('M9.5: persistence, migration, and corrupt state recovery never silently grant permissions', () => {
  const registry = new ExtensionRegistry()
  registry.register(makeManifest())
  const manager = new ExtensionLifecycleManager(registry)
  manager.install('zinx.sample-ext')
  manager.grantPermissions('zinx.sample-ext', ['library:read'])
  manager.enable('zinx.sample-ext')

  const exported = manager.exportState()
  assert.equal(exported.version, EXTENSION_STATE_VERSION)
  assert.equal(validateExtensionState(exported), true)

  const registry2 = new ExtensionRegistry()
  registry2.register(makeManifest())
  const manager2 = new ExtensionLifecycleManager(registry2)
  manager2.restoreState(exported)
  const restored = manager2.getRecord('zinx.sample-ext')
  assert.equal(restored.state, 'enabled')
  assert.deepEqual(restored.grantedPermissions, ['library:read'])

  // Legacy unversioned payload must NOT silently grant permissions or stay enabled
  const legacyMigrated = migrateExtensionState({
    extensions: {
      'zinx.sample-ext': {
        id: 'zinx.sample-ext',
        version: '1.0.0',
        state: 'enabled',
        declaredPermissions: ['library:read'],
        grantedPermissions: ['library:read'],
      },
    },
  })
  assert.equal(legacyMigrated.extensions['zinx.sample-ext'].state, 'disabled')
  assert.deepEqual(legacyMigrated.extensions['zinx.sample-ext'].grantedPermissions, [])

  // Corrupt payloads recover safely to empty state
  assert.deepEqual(migrateExtensionState(null), { version: 1, extensions: {} })
  assert.deepEqual(migrateExtensionState({ version: 99, extensions: exported.extensions }), { version: 1, extensions: {} })
  assert.deepEqual(migrateExtensionState({ version: 1, extensions: { bad: 'record' } }), { version: 1, extensions: {} })
})

test('M9.5: Store v2 and IPC security validator enforce strict extension boundaries', () => {
  const validState = {
    version: 1,
    extensions: {
      'zinx.sample-ext': {
        id: 'zinx.sample-ext',
        version: '1.0.0',
        state: 'installed',
        declaredPermissions: ['library:read'],
        grantedPermissions: [],
        lastError: null,
      },
    },
  }

  assert.doesNotThrow(() => validatePreferences({ extensions: validState }))
  assert.throws(() => validatePreferences({
    extensions: {
      version: 1,
      extensions: {
        'zinx.sample-ext': {
          ...validState.extensions['zinx.sample-ext'],
          grantedPermissions: ['playback:control'], // undeclared!
        },
      },
    },
  }))

  assert.doesNotThrow(() => validateExtensionIdArgs([{ id: 'zinx.sample-ext' }]))
  assert.throws(() => validateExtensionIdArgs([{ id: '../evil' }]))
  assert.throws(() => validateExtensionIdArgs([{ id: 'zinx.sample-ext', extra: 1 }]))

  assert.doesNotThrow(() => validateExtensionPermissionArgs([{ id: 'zinx.sample-ext', permissions: ['library:read'] }]))
  assert.throws(() => validateExtensionPermissionArgs([{ id: 'zinx.sample-ext', permissions: ['fs:read'] }]))

  const defaults = { volume: 70, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 }
  const migrated = migrateStore({
    version: 2,
    folders: [],
    tracks: [],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: { ...defaults, extensions: validState },
  }, defaults)
  assert.equal(migrated.recovered, false)
  assert.deepEqual(migrated.preferences.extensions, validState)
})
