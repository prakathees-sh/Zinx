const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  EXTENSION_API_VERSION,
  EXTENSION_MANIFEST_VERSION,
  ZINX_HOST_VERSION,
  checkHostCompatibility,
  validateExtensionManifest,
} = require('../src/extensions/manifest.cjs')
const { ExtensionRegistry } = require('../src/extensions/registry.cjs')
const { ExtensionLifecycleManager } = require('../src/extensions/lifecycle.cjs')
const { migrateExtensionState } = require('../src/extensions/stateStorage.cjs')
const {
  validateExtensionIdArgs,
  validateExtensionPermissionArgs,
  validatePreferences,
} = require('./security.cjs')

const ROOT = path.join(__dirname, '..')

function makeManifest(overrides = {}) {
  return {
    manifestVersion: EXTENSION_MANIFEST_VERSION,
    id: 'zinx.ui-test-ext',
    name: 'UI Test Extension',
    version: '1.0.0',
    description: 'Extension used for M9.6 management UI tests.',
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

test('M9.6: ExtensionsSection UI exposes list, details, install, confirmation, and accessibility contracts', () => {
  const component = fs.readFileSync(path.join(ROOT, 'src/ui/components/ExtensionsSection.tsx'), 'utf8')
  const popover = fs.readFileSync(path.join(ROOT, 'src/ui/components/AppearancePopover.tsx'), 'utf8')
  const styles = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8')

  // Tab integration inside settings popover
  assert.ok(popover.includes('ExtensionsSection'))
  assert.ok(popover.includes("activeTab === 'extensions'"))
  assert.ok(popover.includes('role="tab"'))
  assert.ok(popover.includes('role="tabpanel"'))

  // Core UI sections & controls
  for (const text of [
    'Install manifest',
    'Validate & install',
    'Details & permissions',
    'Back to extensions',
    'Compatibility',
    'Dependencies',
    'Conflicts',
    'Permissions',
    'Diagnostics',
    'Confirm uninstall',
    'Third-party extension code is not executed.',
  ]) {
    assert.ok(component.includes(text), `Expected "${text}" in ExtensionsSection.tsx`)
  }

  // Accessibility attributes
  assert.ok(component.includes('role="switch"'))
  assert.ok(component.includes('aria-checked='))
  assert.ok(component.includes('role="alert"'))
  assert.ok(component.includes('aria-invalid='))

  // Styles & reduced-motion support
  for (const selector of [
    '.appearance-popover.is-wide',
    '.extensions-panel',
    '.extensions-list',
    '.extensions-card',
    '.extensions-badge.is-enabled',
    '.extensions-badge.is-failed',
    '.extensions-textarea',
    ':focus-visible',
  ]) {
    assert.ok(styles.includes(selector), `Expected "${selector}" in styles.css`)
  }
})

test('M9.6: invalid manifest JSON/fields are rejected before registration', () => {
  assert.equal(validateExtensionManifest(makeManifest({ capabilities: ['fs.read'], permissions: [] })).valid, false)
  assert.equal(validateExtensionManifest(makeManifest({ id: 'Bad ID' })).valid, false)
  assert.equal(validateExtensionManifest(makeManifest({ capabilities: ['playback.control'], permissions: ['library:read'] })).valid, false)
})

test('M9.6: lifecycle, compatibility blocking, and explicit permission approval/revocation work end-to-end', () => {
  const registry = new ExtensionRegistry()
  const validManifest = makeManifest()
  registry.register(validManifest)

  const manager = new ExtensionLifecycleManager(registry)
  assert.equal(manager.install(validManifest.id).state, 'installed')
  // Permissions must never be auto-granted
  assert.deepEqual(manager.getRecord(validManifest.id).grantedPermissions, [])

  // Explicit approval & revocation
  manager.grantPermissions(validManifest.id, ['library:read'])
  assert.deepEqual(manager.getRecord(validManifest.id).grantedPermissions, ['library:read'])
  assert.throws(() => manager.grantPermissions(validManifest.id, ['ui:theme']))

  manager.enable(validManifest.id)
  assert.equal(manager.getRecord(validManifest.id).state, 'enabled')
  // Must disable before uninstall
  assert.throws(() => manager.uninstall(validManifest.id))

  manager.revokePermissions(validManifest.id, ['library:read'])
  assert.deepEqual(manager.getRecord(validManifest.id).grantedPermissions, [])

  manager.disable(validManifest.id)
  manager.uninstall(validManifest.id)
  assert.equal(manager.getRecord(validManifest.id).state, 'uninstalled')

  // Incompatible extension check
  const incompatible = makeManifest({ id: 'zinx.future-ext', apiVersion: 99, zinxVersion: '>=9.0.0' })
  assert.equal(checkHostCompatibility(incompatible).compatible, false)
})

test('M9.6: main-process IPC validators and Store v2 recovery enforce strict extension boundaries', () => {
  assert.doesNotThrow(() => validateExtensionIdArgs([{ id: 'zinx.ui-test-ext' }]))
  assert.throws(() => validateExtensionIdArgs([{ id: '../../etc/passwd' }]))
  assert.throws(() => validateExtensionIdArgs([{ id: 'zinx.ui-test-ext', extra: true }]))

  assert.doesNotThrow(() => validateExtensionPermissionArgs([{ id: 'zinx.ui-test-ext', permissions: ['library:read'] }]))
  assert.throws(() => validateExtensionPermissionArgs([{ id: 'zinx.ui-test-ext', permissions: ['shell:exec'] }]))

  const recovered = migrateExtensionState({
    version: 0,
    extensions: {
      'zinx.ui-test-ext': {
        id: 'zinx.ui-test-ext',
        version: '1.0.0',
        state: 'enabled',
        declaredPermissions: ['library:read'],
        grantedPermissions: ['library:read'],
      },
    },
  })
  assert.equal(recovered.extensions['zinx.ui-test-ext'].state, 'disabled')
  assert.deepEqual(recovered.extensions['zinx.ui-test-ext'].grantedPermissions, [])
  assert.doesNotThrow(() => validatePreferences({ extensions: recovered }))
})
