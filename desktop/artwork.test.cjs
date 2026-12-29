const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { cleanupOrphanedArtwork, persistThenCleanup } = require('./artwork.cjs')

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'zinx-artwork-'))
  t.after(() => fs.rm(base, { recursive: true, force: true }))
  const owned = path.join(base, 'user-data', 'artwork')
  const outside = path.join(base, 'outside')
  await fs.mkdir(owned, { recursive: true })
  await fs.mkdir(outside)
  const add = async (folder, name, data = 'image') => {
    const file = path.join(folder, name)
    await fs.writeFile(file, data)
    return file
  }
  return { owned, outside, add }
}

test('cleanup keeps artwork shared by retained tracks and removes deleted-track orphans', async (t) => {
  const { owned, add } = await fixture(t)
  const shared = await add(owned, 'shared.png')
  const deleted = await add(owned, 'deleted.png')
  const removed = await cleanupOrphanedArtwork(owned, [shared, shared], fs)
  assert.equal(removed, 1)
  await assert.doesNotReject(fs.stat(shared))
  await assert.rejects(fs.stat(deleted), { code: 'ENOENT' })
})

test('successful artwork replacement leaves the new reference and removes the old file', async (t) => {
  const { owned, add } = await fixture(t)
  const oldArt = await add(owned, 'track.jpg')
  const newArt = await add(owned, 'track.png')
  await cleanupOrphanedArtwork(owned, [newArt], fs)
  await assert.doesNotReject(fs.stat(newArt))
  await assert.rejects(fs.stat(oldArt), { code: 'ENOENT' })
})

test('cleanup only unlinks entries in the owned directory and never their outside symlink targets', async (t) => {
  const { owned, outside, add } = await fixture(t)
  const external = await add(outside, 'external.png')
  await fs.symlink(external, path.join(owned, 'orphan-link.png'))
  await add(outside, 'unrelated.png')
  const removed = await cleanupOrphanedArtwork(owned, [], fs)
  assert.equal(removed, 1)
  await assert.doesNotReject(fs.stat(external))
  await assert.doesNotReject(fs.stat(path.join(outside, 'unrelated.png')))
})

test('failed scans and failed writes never run artwork cleanup', async () => {
  let cleanups = 0
  await assert.rejects(persistThenCleanup(async () => { throw new Error('scan failed') }, async () => { cleanups += 1 }))
  await assert.rejects(persistThenCleanup(async () => { throw new Error('write failed') }, async () => { cleanups += 1 }))
  assert.equal(cleanups, 0)
})

test('read-only persistence does not run artwork cleanup', async () => {
  let cleanups = 0
  const persisted = await persistThenCleanup(async () => false, async () => { cleanups += 1 })
  assert.equal(persisted, false)
  assert.equal(cleanups, 0)
})
