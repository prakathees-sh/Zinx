const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {
  PLATFORM_CAPABILITY_KEYS,
  assertPlatformCapability,
  createPlatformCapabilities,
  createSupportedCapability,
  createUnsupportedCapability,
  isCapabilitySupported,
} = require('../src/platform/capabilities.cjs')

test('platform capabilities default unspecified entries to explicit unsupported state', () => {
  const caps = createPlatformCapabilities({
    audioPlayback: createSupportedCapability(),
    filesystemAccess: createUnsupportedCapability('Main process only.'),
  })

  assert.equal(Object.isFrozen(caps), true)
  assert.equal(PLATFORM_CAPABILITY_KEYS.length, 7)
  assert.equal(isCapabilitySupported(caps, 'audioPlayback'), true)
  assert.equal(isCapabilitySupported(caps, 'filesystemAccess'), false)
  assert.equal(caps.filesystemAccess.reason, 'Main process only.')
  assert.equal(isCapabilitySupported(caps, 'notifications'), false)
  assert.match(caps.notifications.reason, /notifications/)

  assert.doesNotThrow(() => assertPlatformCapability(caps, 'audioPlayback'))
  assert.throws(
    () => assertPlatformCapability(caps, 'filesystemAccess'),
    (error) => error.name === 'UnsupportedPlatformCapabilityError' && /Main process only/.test(error.message),
  )
})

test('platform-neutral modules do not import Node or Electron APIs', () => {
  const files = [
    path.join(__dirname, '../src/platform/capabilities.cjs'),
    path.join(__dirname, '../src/platform/types.ts'),
    path.join(__dirname, '../src/music-sources/localSource.cjs'),
    path.join(__dirname, '../src/music-sources/runtime.cjs'),
  ]
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(content, /require\(['"](node:|electron)/)
    assert.doesNotMatch(content, /from\s+['"](node:|electron)/)
  }
})
