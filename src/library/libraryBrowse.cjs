/* global module */
const { groupAlbumsByKey, groupArtistsByKey } = module.require('./grouping.cjs')

const MAX_NAVIGATION_HISTORY = 50

function extractYear(track, album) {
  if (typeof track?.year === 'number' && Number.isInteger(track.year) && track.year > 0) {
    return track.year
  }
  const releaseDate = album?.releaseDate
  if (typeof releaseDate === 'string') {
    const match = /^(\d{4})/.exec(releaseDate.trim())
    if (match) {
      const parsed = Number.parseInt(match[1], 10)
      if (parsed > 0) return parsed
    }
  }
  return undefined
}

function compareStrings(left, right) {
  return String(left ?? '').localeCompare(String(right ?? ''), undefined, { sensitivity: 'base' })
}

function compareOptionalDesc(left, right) {
  const hasLeft = typeof left === 'number' && Number.isFinite(left)
  const hasRight = typeof right === 'number' && Number.isFinite(right)
  if (hasLeft && hasRight) return right - left
  if (hasLeft) return -1
  if (hasRight) return 1
  return 0
}

function maxAddedAt(tracks) {
  let max
  for (const track of tracks) {
    if (typeof track?.addedAt === 'number' && Number.isFinite(track.addedAt)) {
      if (max === undefined || track.addedAt > max) max = track.addedAt
    }
  }
  return max
}

function sortAlbumTracks(tracks) {
  return [...tracks].sort((left, right) => {
    const leftDisc = Number.isInteger(left.discNumber) && left.discNumber > 0 ? left.discNumber : Number.MAX_SAFE_INTEGER
    const rightDisc = Number.isInteger(right.discNumber) && right.discNumber > 0 ? right.discNumber : Number.MAX_SAFE_INTEGER
    if (leftDisc !== rightDisc) return leftDisc - rightDisc
    const leftTrack = Number.isInteger(left.trackNumber) && left.trackNumber > 0 ? left.trackNumber : Number.MAX_SAFE_INTEGER
    const rightTrack = Number.isInteger(right.trackNumber) && right.trackNumber > 0 ? right.trackNumber : Number.MAX_SAFE_INTEGER
    if (leftTrack !== rightTrack) return leftTrack - rightTrack
    return compareStrings(left.title, right.title)
  })
}

function aggregateAlbums(tracks) {
  const groups = groupAlbumsByKey(tracks)
  return groups.map((group) => {
    const sortedTracks = sortAlbumTracks(group.tracks)
    const firstWithYear = sortedTracks.find((track) => extractYear(track, group.album) !== undefined)
    const year = extractYear(firstWithYear, group.album)
    const albumArtist = sortedTracks.find((track) => typeof track.albumArtist === 'string' && track.albumArtist.trim())?.albumArtist?.trim()
      ?? group.album.artists?.[0]?.name
      ?? 'Unknown artist'
    return {
      key: group.key,
      sourceId: group.sourceId,
      album: group.album,
      albumArtist,
      ...(year !== undefined ? { year } : {}),
      tracks: sortedTracks,
      trackCount: sortedTracks.length,
      ...(maxAddedAt(sortedTracks) !== undefined ? { addedAt: maxAddedAt(sortedTracks) } : {}),
    }
  })
}

function aggregateArtists(tracks) {
  const albumGroups = aggregateAlbums(tracks)
  const albumKeysByTrack = new Map()
  for (const albumEntry of albumGroups) {
    for (const track of albumEntry.tracks) {
      albumKeysByTrack.set(track, albumEntry.key)
    }
  }
  const artistGroups = groupArtistsByKey(tracks)
  return artistGroups.map((group) => {
    const albumKeysSet = new Set()
    for (const track of group.tracks) {
      const albumKey = albumKeysByTrack.get(track)
      if (albumKey) albumKeysSet.add(albumKey)
    }
    const albumKeys = [...albumKeysSet]
    const addedAt = maxAddedAt(group.tracks)
    return {
      key: group.key,
      sourceId: group.sourceId,
      artist: group.artist,
      tracks: [...group.tracks],
      trackCount: group.tracks.length,
      albumKeys,
      albumCount: albumKeys.length,
      ...(addedAt !== undefined ? { addedAt } : {}),
    }
  })
}

function sortTracks(items, sortMode) {
  const list = [...items]
  if (sortMode === 'Alphabetical') {
    return list.sort((left, right) =>
      compareStrings(left.title, right.title)
      || compareStrings(left.artists?.[0]?.name, right.artists?.[0]?.name)
      || compareStrings(left.id, right.id))
  }
  if (sortMode === 'Release year') {
    return list.sort((left, right) =>
      compareOptionalDesc(extractYear(left, left.album), extractYear(right, right.album))
      || compareStrings(left.title, right.title))
  }
  if (sortMode === 'Recently added') {
    return list.sort((left, right) => compareOptionalDesc(left.addedAt, right.addedAt))
  }
  return list
}

function sortAlbums(items, sortMode) {
  const list = [...items]
  if (sortMode === 'Alphabetical') {
    return list.sort((left, right) =>
      compareStrings(left.album.title, right.album.title)
      || compareStrings(left.albumArtist, right.albumArtist)
      || compareStrings(left.key, right.key))
  }
  if (sortMode === 'Release year') {
    return list.sort((left, right) =>
      compareOptionalDesc(left.year, right.year)
      || compareStrings(left.album.title, right.album.title))
  }
  if (sortMode === 'Track count') {
    return list.sort((left, right) =>
      right.trackCount - left.trackCount
      || compareStrings(left.album.title, right.album.title))
  }
  if (sortMode === 'Recently added') {
    return list.sort((left, right) =>
      compareOptionalDesc(left.addedAt, right.addedAt)
      || compareStrings(left.album.title, right.album.title))
  }
  return list
}

function sortArtists(items, sortMode) {
  const list = [...items]
  if (sortMode === 'Track count') {
    return list.sort((left, right) =>
      right.trackCount - left.trackCount
      || compareStrings(left.artist.name, right.artist.name))
  }
  if (sortMode === 'Recently added') {
    return list.sort((left, right) =>
      compareOptionalDesc(left.addedAt, right.addedAt)
      || compareStrings(left.artist.name, right.artist.name))
  }
  return list.sort((left, right) =>
    compareStrings(left.artist.name, right.artist.name)
    || compareStrings(left.key, right.key))
}

function sortPlaylists(items, sortMode) {
  const list = [...items]
  if (sortMode === 'Track count') {
    return list.sort((left, right) =>
      right.trackKeys.length - left.trackKeys.length
      || compareStrings(left.name, right.name))
  }
  if (sortMode === 'Recently added') {
    return list.sort((left, right) =>
      compareOptionalDesc(left.updatedAt ?? left.createdAt, right.updatedAt ?? right.createdAt)
      || compareStrings(left.name, right.name))
  }
  return list.sort((left, right) =>
    compareStrings(left.name, right.name)
    || compareStrings(left.key, right.key))
}

function routesEqual(left, right) {
  if (!left || !right || left.page !== right.page) return false
  if (left.page === 'Home') return true
  if (left.page === 'Search') return (left.query ?? '') === (right.query ?? '')
  return left.filter === right.filter
    && left.detail?.kind === right.detail?.kind
    && left.detail?.key === right.detail?.key
}

function cloneRoute(route) {
  if (route.page === 'Home') return { page: 'Home' }
  if (route.page === 'Search') return { page: 'Search', query: typeof route.query === 'string' ? route.query : '' }
  return {
    page: 'Your Library',
    filter: route.filter ?? 'All',
    ...(route.detail ? { detail: { kind: route.detail.kind, key: route.detail.key } } : {}),
  }
}

function createNavigationHistory(initialRoute = { page: 'Home' }) {
  return { entries: [cloneRoute(initialRoute)], index: 0 }
}

function getCurrentRoute(history) {
  return history.entries[history.index] ?? { page: 'Home' }
}

function canGoBack(history) {
  return history.index > 0
}

function canGoForward(history) {
  return history.index < history.entries.length - 1
}

function pushNavigation(history, route) {
  const nextRoute = cloneRoute(route)
  const current = getCurrentRoute(history)
  if (routesEqual(current, nextRoute)) return history
  const entries = [...history.entries.slice(0, history.index + 1), nextRoute]
  const trimmed = entries.length > MAX_NAVIGATION_HISTORY ? entries.slice(entries.length - MAX_NAVIGATION_HISTORY) : entries
  return { entries: trimmed, index: trimmed.length - 1 }
}

function replaceCurrentNavigation(history, route) {
  const nextRoute = cloneRoute(route)
  const current = getCurrentRoute(history)
  if (routesEqual(current, nextRoute)) return history
  const entries = [...history.entries]
  entries[history.index] = nextRoute
  return { entries, index: history.index }
}

function goBack(history) {
  if (!canGoBack(history)) return history
  return { entries: history.entries, index: history.index - 1 }
}

function goForward(history) {
  if (!canGoForward(history)) return history
  return { entries: history.entries, index: history.index + 1 }
}

function reconcileNavigationRoute(route, available) {
  if (!route || route.page !== 'Your Library' || !route.detail) return route
  const { kind, key } = route.detail
  if (kind === 'playlist' && !available.playlistKeys.has(key)) {
    return { page: 'Your Library', filter: 'Playlists' }
  }
  if (kind === 'album' && !available.albumKeys.has(key)) {
    return { page: 'Your Library', filter: 'Albums' }
  }
  if (kind === 'artist' && !available.artistKeys.has(key)) {
    return { page: 'Your Library', filter: 'Artists' }
  }
  return route
}

module.exports = {
  MAX_NAVIGATION_HISTORY,
  aggregateAlbums,
  aggregateArtists,
  canGoBack,
  canGoForward,
  createNavigationHistory,
  getCurrentRoute,
  goBack,
  goForward,
  pushNavigation,
  reconcileNavigationRoute,
  replaceCurrentNavigation,
  routesEqual,
  sortAlbums,
  sortArtists,
  sortPlaylists,
  sortTracks,
}
