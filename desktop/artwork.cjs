const path = require('node:path')

async function cleanupOrphanedArtwork(directory, artworkPaths, fs) {
  const root = path.resolve(directory)
  const referenced = new Set(artworkPaths.filter((item) => typeof item === 'string').map((item) => path.resolve(item)))
  const entries = await fs.readdir(root, { withFileTypes: true })
  let removed = 0
  for (const entry of entries) {
    if (!entry.isFile() && !entry.isSymbolicLink()) continue
    const candidate = path.resolve(root, entry.name)
    if (path.dirname(candidate) !== root || referenced.has(candidate)) continue
    await fs.unlink(candidate)
    removed += 1
  }
  return removed
}

async function persistThenCleanup(persist, cleanup) {
  const persisted = await persist()
  if (!persisted) return false
  await cleanup()
  return true
}

module.exports = { cleanupOrphanedArtwork, persistThenCleanup }
