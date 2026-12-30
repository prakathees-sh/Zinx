const path = require('node:path')

function normalizeComparablePath(folderPath) {
  const normalized = path.normalize(path.resolve(folderPath))
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

function isValidFolderPathString(value) {
  return typeof value === 'string' && value.trim().length > 0 && !value.includes('\0') && path.isAbsolute(value)
}

function containsPath(directory, candidate) {
  if (!isValidFolderPathString(directory) || !isValidFolderPathString(candidate)) return false
  const relative = path.relative(path.resolve(directory), path.resolve(candidate))
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}

function findSavedFolder(savedFolders, targetPath) {
  if (!isValidFolderPathString(targetPath) || !Array.isArray(savedFolders)) return null
  const targetKey = normalizeComparablePath(targetPath)
  for (const folder of savedFolders) {
    if (isValidFolderPathString(folder) && normalizeComparablePath(folder) === targetKey) {
      return folder
    }
  }
  return null
}

function countTracksByFolder(roots, tracks) {
  const counts = new Map()
  for (const root of roots) {
    const seenIds = new Set()
    for (const track of tracks) {
      if (!track?.filePath || seenIds.has(track.id)) continue
      if (containsPath(root, track.filePath)) {
        seenIds.add(track.id)
      }
    }
    counts.set(root, seenIds.size)
  }
  return counts
}

function removeFolderFromLibrary({ savedFolders, tracks, targetFolder }) {
  const matched = findSavedFolder(savedFolders, targetFolder)
  if (!matched) {
    throw new Error('Folder is not in saved library')
  }
  const matchedKey = normalizeComparablePath(matched)
  const remainingFolders = savedFolders.filter((folder) => normalizeComparablePath(folder) !== matchedKey)
  const remainingTracks = []
  const removedTrackIds = []
  for (const track of tracks) {
    const stillOwned = remainingFolders.some((folder) => containsPath(folder, track.filePath))
    if (stillOwned) remainingTracks.push(track)
    else removedTrackIds.push(track.id)
  }
  return {
    removedFolder: matched,
    folders: remainingFolders,
    tracks: remainingTracks,
    removedTrackIds,
  }
}

function mergeSingleFolderScan({ targetFolder, previousTracks, scannedTracks, previousStats = new Map(), scannedStats = new Map() }) {
  const mergedTracks = new Map()
  const mergedStats = new Map()
  for (const track of previousTracks) {
    if (containsPath(targetFolder, track.filePath)) continue
    mergedTracks.set(track.id, track)
    const stat = previousStats.get(track.id)
    if (stat) mergedStats.set(track.id, stat)
  }
  for (const track of scannedTracks) {
    if (!containsPath(targetFolder, track.filePath)) continue
    mergedTracks.set(track.id, track)
    const stat = scannedStats.get(track.id)
    if (stat) mergedStats.set(track.id, stat)
  }
  return {
    tracks: [...mergedTracks.values()],
    fileStats: mergedStats,
  }
}

function reconcileScanWithSavedFolders({ savedFolders, tracks, fileStats = new Map(), projectedStatuses = [] }) {
  const retainedTracks = tracks.filter((track) => savedFolders.some((folder) => containsPath(folder, track.filePath)))
  const retainedIds = new Set(retainedTracks.map((track) => track.id))
  const retainedStats = new Map([...fileStats].filter(([id]) => retainedIds.has(id)))
  const retainedStatuses = projectedStatuses.filter((entry) => findSavedFolder(savedFolders, entry.path) !== null)
  return {
    tracks: retainedTracks,
    fileStats: retainedStats,
    projectedStatuses: retainedStatuses,
  }
}

module.exports = {
  containsPath,
  countTracksByFolder,
  findSavedFolder,
  isValidFolderPathString,
  mergeSingleFolderScan,
  normalizeComparablePath,
  reconcileScanWithSavedFolders,
  removeFolderFromLibrary,
}
