const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const {
  contentSecurityPolicy,
  isPathWithinDirectory,
  isTrustedDocumentUrl,
  isTrustedIpcSender,
  parseProtocolTrackId,
  protectWebContents,
  registerTrustedHandler,
  resolveConfinedRealPath,
  validateCreatePlaylistArgs,
  validateFolderPathArgument,
  validateNoArguments,
  validatePlaylistIdArgs,
  validatePlaylistTrackArgs,
  validatePreferences,
  validateRenamePlaylistArgs,
  validateReorderPlaylistArgs,
  validateTrackRefArgs,
} = require('./security.cjs')

const developmentOrigin = 'http://127.0.0.1:5173'
const productionFileUrl = 'file:///opt/zinx/dist/index.html'

test('document URLs are limited to the configured development origin or production file', () => {
  assert.equal(isTrustedDocumentUrl(`${developmentOrigin}/src/main.tsx`, developmentOrigin, productionFileUrl), true)
  assert.equal(isTrustedDocumentUrl('http://127.0.0.1:5174/', developmentOrigin, productionFileUrl), false)
  assert.equal(isTrustedDocumentUrl('https://example.com/', developmentOrigin, productionFileUrl), false)
  assert.equal(isTrustedDocumentUrl(productionFileUrl, null, productionFileUrl), true)
  assert.equal(isTrustedDocumentUrl('file:///opt/zinx/dist/other.html', null, productionFileUrl), false)
})

test('IPC sender checks reject unexpected windows, frames, and destroyed contents', () => {
  const contents = { isDestroyed: () => false, mainFrame: { url: productionFileUrl } }
  const mainWindow = { isDestroyed: () => false, webContents: contents }
  const trustedEvent = { sender: contents, senderFrame: contents.mainFrame }
  assert.equal(isTrustedIpcSender(trustedEvent, mainWindow, null, productionFileUrl), true)
  assert.equal(isTrustedIpcSender({ ...trustedEvent, sender: {} }, mainWindow, null, productionFileUrl), false)
  assert.equal(isTrustedIpcSender({ ...trustedEvent, senderFrame: { url: productionFileUrl } }, mainWindow, null, productionFileUrl), false)
  assert.equal(isTrustedIpcSender(trustedEvent, { ...mainWindow, isDestroyed: () => true }, null, productionFileUrl), false)
  assert.equal(isTrustedIpcSender(trustedEvent, { ...mainWindow, webContents: { ...contents, isDestroyed: () => true } }, null, productionFileUrl), false)
})

test('registered IPC handlers reject hostile callers and malformed arguments', async () => {
  const contents = { isDestroyed: () => false, mainFrame: { url: productionFileUrl } }
  const mainWindow = { isDestroyed: () => false, webContents: contents }
  let handler
  const ipcMain = { handle: (_channel, registeredHandler) => { handler = registeredHandler } }
  let callCount = 0
  registerTrustedHandler(ipcMain, 'library:get', () => mainWindow, null, productionFileUrl, validateNoArguments, () => { callCount += 1; return 'ok' })

  assert.equal(await handler({ sender: contents, senderFrame: contents.mainFrame }), 'ok')
  await assert.rejects(handler({ sender: {}, senderFrame: contents.mainFrame }), { message: 'Request denied' })
  await assert.rejects(handler({ sender: contents, senderFrame: contents.mainFrame }, '/tmp/music'), { message: 'Invalid request' })
  assert.equal(callCount, 1)
})

test('navigation and popup hooks reject untrusted destinations', () => {
  const listeners = new Map()
  let windowOpenHandler
  const webContents = {
    on: (name, listener) => listeners.set(name, listener),
    setWindowOpenHandler: (handler) => { windowOpenHandler = handler },
  }
  protectWebContents(webContents, developmentOrigin, productionFileUrl)
  let prevented = false
  listeners.get('will-navigate')({ preventDefault: () => { prevented = true } }, 'https://example.com/')
  assert.equal(prevented, true)
  prevented = false
  listeners.get('will-navigate')({ preventDefault: () => { prevented = true } }, `${developmentOrigin}/`)
  assert.equal(prevented, false)
  listeners.get('will-redirect')({ preventDefault: () => { prevented = true } }, 'https://example.com/')
  assert.equal(prevented, true)
  assert.deepEqual(windowOpenHandler({ url: 'https://example.com/' }), { action: 'deny' })
})

test('library IPC methods reject unexpected arguments', () => {
  assert.doesNotThrow(() => validateNoArguments([]))
  assert.throws(() => validateNoArguments(['/home/user/music']), { message: 'Invalid request' })
  assert.equal(validateFolderPathArgument(['/home/user/music']), '/home/user/music')
  for (const args of [
    [],
    ['/home/user/music', 'extra'],
    [''],
    ['   '],
    ['relative/music'],
    ['/home/user/music\0evil'],
    [123],
    [null],
  ]) {
    assert.throws(() => validateFolderPathArgument(args), { message: 'Invalid request' })
  }
})

test('preference validation accepts typed values and rejects malformed objects and paths', () => {
  assert.deepEqual(validatePreferences({ volume: 0, muted: true, repeat: 2, currentTrackId: 'a'.repeat(40), position: 0 }), {
    volume: 0, muted: true, repeat: 2, currentTrackId: 'a'.repeat(40), position: 0,
  })
  for (const value of [
    null,
    [],
    { volume: '50' },
    { volume: 101 },
    { position: -1 },
    { currentTrackId: '../../etc/passwd' },
    { path: '/home/user/music' },
    { shuffle: true, extra: true },
  ]) assert.throws(() => validatePreferences(value), { message: 'Invalid request' })
})

test('content policy keeps production strict and allows only the development server connection', () => {
  const productionPolicy = contentSecurityPolicy(null)
  const developmentPolicy = contentSecurityPolicy(developmentOrigin)
  assert.match(productionPolicy, /script-src 'self'/)
  assert.match(productionPolicy, /style-src 'self'/)
  assert.doesNotMatch(productionPolicy, /unsafe-eval|127\.0\.0\.1/)
  assert.match(productionPolicy, /style-src-attr 'unsafe-inline'/)
  assert.match(productionPolicy, /media-src[^;]*https:\/\/api\.audius\.co https:\/\/\*\.audius\.co/)
  assert.doesNotMatch(productionPolicy, /script-src[^;]*unsafe-inline/)
  assert.doesNotMatch(productionPolicy, /(?:^|; )style-src [^;]*unsafe-inline/)
  assert.match(developmentPolicy, /script-src 'self' 'unsafe-inline'/)
  assert.match(developmentPolicy, /style-src 'self' 'unsafe-inline'/)
  assert.match(developmentPolicy, /http:\/\/127\.0\.0\.1:5173/)
  assert.match(developmentPolicy, /ws:\/\/127\.0\.0\.1:5173/)
  assert.match(developmentPolicy, /object-src 'none'/)
})

test('collection IPC validators enforce strict shapes and source-qualified track references', () => {
  const ref = { sourceId: 'local-library', id: 'a'.repeat(40) }
  assert.doesNotThrow(() => validateCreatePlaylistArgs([{ name: 'Focus' }]))
  assert.doesNotThrow(() => validateRenamePlaylistArgs([{ id: 'pl-1', name: 'Renamed', description: 'Note' }]))
  assert.doesNotThrow(() => validatePlaylistIdArgs([{ id: 'pl-1' }]))
  assert.doesNotThrow(() => validatePlaylistTrackArgs([{ id: 'pl-1', trackRef: ref }]))
  assert.doesNotThrow(() => validateReorderPlaylistArgs([{ id: 'pl-1', fromIndex: 0, toIndex: 2 }]))
  assert.doesNotThrow(() => validateTrackRefArgs([ref]))

  for (const fn of [
    () => validateCreatePlaylistArgs([]),
    () => validateCreatePlaylistArgs([{ name: 'Ok' }, 'extra']),
    () => validateCreatePlaylistArgs([{ name: '   ' }]),
    () => validateCreatePlaylistArgs([{ name: 123 }]),
    () => validateCreatePlaylistArgs([{ name: 'x'.repeat(121) }]),
    () => validateCreatePlaylistArgs([{ name: 'Ok', description: 'd'.repeat(501) }]),
    () => validateCreatePlaylistArgs([{ name: 'Ok', description: null }]),
    () => validateCreatePlaylistArgs([{ name: 'Ok', extra: true }]),
    () => validateRenamePlaylistArgs([]),
    () => validateRenamePlaylistArgs([{ id: 'pl-1', name: 'Ok' }, 'extra']),
    () => validateRenamePlaylistArgs([{ id: 'bad\0id', name: 'Ok' }]),
    () => validateRenamePlaylistArgs([{ id: 'pl-1', name: 'Ok', description: 'd'.repeat(501) }]),
    () => validateRenamePlaylistArgs([{ id: 'pl-1', name: 'Ok', description: 42 }]),
    () => validateRenamePlaylistArgs([{ id: 'pl-1', name: 'Ok', extra: true }]),
    () => validatePlaylistIdArgs([]),
    () => validatePlaylistIdArgs([{ id: '' }]),
    () => validatePlaylistIdArgs([{ id: 'pl-1', extra: true }]),
    () => validatePlaylistTrackArgs([]),
    () => validatePlaylistTrackArgs([{ id: 'pl-1', trackRef: { sourceId: 'bad source', id: 'x' } }]),
    () => validatePlaylistTrackArgs([{ id: 'pl-1', trackRef: { ...ref, extra: 1 } }]),
    () => validateReorderPlaylistArgs([]),
    () => validateReorderPlaylistArgs([{ id: 'pl-1', fromIndex: -1, toIndex: 0 }]),
    () => validateReorderPlaylistArgs([{ id: 'pl-1', fromIndex: 0.5, toIndex: 1 }]),
    () => validateReorderPlaylistArgs([{ id: 'pl-1', fromIndex: 0, toIndex: 1, extra: true }]),
    () => validateTrackRefArgs([]),
    () => validateTrackRefArgs([{ ...ref, extra: true }]),
    () => validateTrackRefArgs([ref, 'extra']),
  ]) {
    assert.throws(fn, { message: 'Invalid request' })
  }
})

test('protocol URL parser and path confinement reject malformed URLs and path escapes', () => {
  const validId = 'a'.repeat(40)
  assert.equal(parseProtocolTrackId(`zinx-audio://track/${validId}`, 'zinx-audio'), validId)
  assert.equal(parseProtocolTrackId(`zinx-art://track/${validId}`, 'zinx-art'), validId)

  for (const invalid of [
    `zinx-art://track/${validId}`,
    `zinx-audio://other/${validId}`,
    `zinx-audio://track/not-a-hash`,
    `zinx-audio://track/${validId}?foo=bar`,
    `zinx-audio://track/${validId}#frag`,
    `zinx-audio://user@track/${validId}`,
    `zinx-audio://track/${validId}/../secret`,
    'not a url',
  ]) {
    assert.equal(parseProtocolTrackId(invalid, 'zinx-audio'), null)
  }

  assert.equal(isPathWithinDirectory('/tmp/zinx/art/abc.jpg', '/tmp/zinx/art'), true)
  assert.equal(isPathWithinDirectory('/tmp/zinx/art/../secret.jpg', '/tmp/zinx/art'), false)
  assert.equal(isPathWithinDirectory('/tmp/zinx/art-evil/abc.jpg', '/tmp/zinx/art'), false)
  assert.equal(isPathWithinDirectory('/tmp/zinx/art', '/tmp/zinx/art'), false)
  assert.equal(isPathWithinDirectory('relative/abc.jpg', '/tmp/zinx/art'), false)
  assert.equal(isPathWithinDirectory('/tmp/zinx/art/abc\0.jpg', '/tmp/zinx/art'), false)
})

test('resolveConfinedRealPath blocks symlink escapes, missing files, and broken symlinks', async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'zinx-realpath-'))
  try {
    const musicDir = path.join(tempRoot, 'music')
    const nestedDir = path.join(musicDir, 'album')
    const artDir = path.join(tempRoot, 'artwork')
    const outsideDir = path.join(tempRoot, 'outside')
    await fs.mkdir(nestedDir, { recursive: true })
    await fs.mkdir(artDir, { recursive: true })
    await fs.mkdir(outsideDir, { recursive: true })

    const validAudio = path.join(nestedDir, 'track.mp3')
    const validArt = path.join(artDir, 'cover.jpg')
    const outsideAudio = path.join(outsideDir, 'secret.mp3')
    const outsideArt = path.join(outsideDir, 'secret.jpg')
    await fs.writeFile(validAudio, 'audio')
    await fs.writeFile(validArt, 'art')
    await fs.writeFile(outsideAudio, 'secret-audio')
    await fs.writeFile(outsideArt, 'secret-art')

    const audioEscapeLink = path.join(musicDir, 'escape.mp3')
    const artEscapeLink = path.join(artDir, 'escape.jpg')
    const brokenAudioLink = path.join(musicDir, 'broken.mp3')
    const brokenArtLink = path.join(artDir, 'broken.jpg')
    await fs.symlink(outsideAudio, audioEscapeLink)
    await fs.symlink(outsideArt, artEscapeLink)
    await fs.symlink(path.join(outsideDir, 'nonexistent.mp3'), brokenAudioLink)
    await fs.symlink(path.join(outsideDir, 'nonexistent.jpg'), brokenArtLink)

    // Valid files inside authorized directories (including nested folder)
    assert.equal(await resolveConfinedRealPath(validAudio, [musicDir], fs), await fs.realpath(validAudio))
    assert.equal(await resolveConfinedRealPath(validArt, [artDir], fs), await fs.realpath(validArt))

    // Symlink escapes outside authorized directories are rejected
    assert.equal(await resolveConfinedRealPath(audioEscapeLink, [musicDir], fs), null)
    assert.equal(await resolveConfinedRealPath(artEscapeLink, [artDir], fs), null)

    // Missing files and broken symlinks fail safely
    assert.equal(await resolveConfinedRealPath(path.join(musicDir, 'missing.mp3'), [musicDir], fs), null)
    assert.equal(await resolveConfinedRealPath(brokenAudioLink, [musicDir], fs), null)
    assert.equal(await resolveConfinedRealPath(brokenArtLink, [artDir], fs), null)

    // Traversal, root itself, missing root, and empty allow-list are rejected
    assert.equal(await resolveConfinedRealPath(path.join(musicDir, '..', 'outside', 'secret.mp3'), [musicDir], fs), null)
    assert.equal(await resolveConfinedRealPath(musicDir, [musicDir], fs), null)
    assert.equal(await resolveConfinedRealPath(validAudio, [path.join(tempRoot, 'missing-root')], fs), null)
    assert.equal(await resolveConfinedRealPath(validAudio, [], fs), null)
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true })
  }
})
