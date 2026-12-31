const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { loadStoreFile, normalizeFolderPaths, writeStoreAtomic } = require('../desktop/store.cjs')
const { scanLibrary } = require('../desktop/scanner.cjs')
const { createEmptyQueue, reconcileQueueWithLibrary } = require('../src/library/queue.cjs')
const { getTrackIdentityKey } = require('../src/library/rendererIdentity.cjs')

const DEFAULT_PREFERENCES = Object.freeze({
  volume: 68,
  muted: false,
  shuffle: false,
  repeat: 0,
  currentTrackId: null,
  position: 0,
})

function resolveCliDataDir(env = process.env) {
  if (typeof env.ZINX_CLI_DATA_DIR === 'string' && env.ZINX_CLI_DATA_DIR.trim()) {
    return path.resolve(env.ZINX_CLI_DATA_DIR.trim())
  }
  const xdg = typeof env.XDG_DATA_HOME === 'string' && env.XDG_DATA_HOME.trim()
    ? env.XDG_DATA_HOME.trim()
    : path.join(os.homedir(), '.local', 'share')
  return path.join(xdg, 'zinx')
}

function getCliPaths(dataDir = resolveCliDataDir()) {
  return {
    dataDir,
    storeFile: path.join(dataDir, 'cli-store.json'),
    queueFile: path.join(dataDir, 'cli-queue.json'),
  }
}

async function loadCliStore(paths = getCliPaths()) {
  await fs.mkdir(paths.dataDir, { recursive: true })
  const store = await loadStoreFile(paths.storeFile, DEFAULT_PREFERENCES, null)
  return {
    ...store,
    tracks: (store.tracks ?? []).map((track) => ({
      ...track,
      sourceId: track.sourceId ?? 'local-library',
    })),
  }
}

async function saveCliStore(store, paths = getCliPaths()) {
  await fs.mkdir(paths.dataDir, { recursive: true })
  return writeStoreAtomic(paths.storeFile, store)
}

async function loadCliQueue(tracks = [], paths = getCliPaths()) {
  try {
    const raw = await fs.readFile(paths.queueFile, 'utf8')
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.trackKeys)) {
      return createEmptyQueue()
    }
    const byKey = new Map(tracks.map((track) => [getTrackIdentityKey(track), track]))
    const items = parsed.trackKeys.map((key) => byKey.get(key)).filter(Boolean)
    const currentIndex = Number.isInteger(parsed.currentIndex) && parsed.currentIndex >= 0 && parsed.currentIndex < items.length
      ? parsed.currentIndex
      : items.length > 0 ? 0 : -1
    const baseQueue = {
      items,
      currentIndex,
      context: parsed.context ?? null,
      generation: Number.isInteger(parsed.generation) ? parsed.generation : 0,
    }
    return reconcileQueueWithLibrary(baseQueue, tracks)
  } catch {
    return createEmptyQueue()
  }
}

async function saveCliQueue(queue, paths = getCliPaths()) {
  await fs.mkdir(paths.dataDir, { recursive: true })
  const payload = {
    trackKeys: (queue?.items ?? []).map((track) => getTrackIdentityKey(track)),
    currentIndex: Number.isInteger(queue?.currentIndex) ? queue.currentIndex : -1,
    context: queue?.context ?? null,
    generation: Number.isInteger(queue?.generation) ? queue.generation : 0,
  }
  const tmpFile = `${paths.queueFile}.tmp`
  await fs.writeFile(tmpFile, JSON.stringify(payload, null, 2), 'utf8')
  await fs.rename(tmpFile, paths.queueFile)
}

async function scanDirectoryIntoCliStore(directory, paths = getCliPaths()) {
  const resolvedDir = path.resolve(directory)
  const stat = await fs.stat(resolvedDir)
  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${resolvedDir}`)
  }

  const current = await loadCliStore(paths)
  if (current.readOnly) {
    throw new Error('CLI store is read-only due to an unsupported schema version.')
  }
  const folders = normalizeFolderPaths([...current.folders, resolvedDir])
  const result = await scanLibrary(folders, current.tracks, {})
  const nextStore = {
    ...current,
    folders,
    tracks: result.tracks,
  }
  await saveCliStore(nextStore, paths)
  return {
    directory: resolvedDir,
    store: nextStore,
    counters: result.counters,
    filesFound: result.filesFound,
  }
}

function resolveTrackSelector(tracks, selector) {
  const list = Array.isArray(tracks) ? tracks : []
  if (!list.length || !selector) return null
  const needle = selector.trim()

  // 1) 1-based numeric index
  if (/^\d+$/.test(needle)) {
    const index = Number(needle) - 1
    if (index >= 0 && index < list.length) return list[index]
  }

  // 2) Exact source-qualified key or raw ID
  const exact = list.find((track) => (
    getTrackIdentityKey(track) === needle || track.id === needle
  ))
  if (exact) return exact

  // 3) Case-insensitive title match (exact first, then substring)
  const lower = needle.toLowerCase()
  const exactTitle = list.find((track) => String(track.title ?? '').toLowerCase() === lower)
  if (exactTitle) return exactTitle

  return list.find((track) => String(track.title ?? '').toLowerCase().includes(lower)) ?? null
}

module.exports = {
  DEFAULT_PREFERENCES,
  getCliPaths,
  loadCliQueue,
  loadCliStore,
  resolveCliDataDir,
  resolveTrackSelector,
  saveCliQueue,
  saveCliStore,
  scanDirectoryIntoCliStore,
}
