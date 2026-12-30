function normalizeGroupKey(value) {
  return typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : ''
}

function getArtistGroupKey(artistOrName) {
  const name = typeof artistOrName === 'string' ? artistOrName : artistOrName?.name
  return normalizeGroupKey(name)
}

function getAlbumGroupKey(albumArtistName, albumTitle) {
  return `${normalizeGroupKey(albumArtistName)}\0${normalizeGroupKey(albumTitle)}`
}

function getSourceArtistGroupKey(sourceId, artistOrName) {
  return JSON.stringify(['artist-group', sourceId, getArtistGroupKey(artistOrName)])
}

function getSourceAlbumGroupKey(sourceId, album) {
  const primaryArtist = album?.artists?.[0]?.name ?? ''
  return JSON.stringify(['album-group', sourceId, getAlbumGroupKey(primaryArtist, album?.title ?? '')])
}

function groupArtistsByKey(tracks) {
  const groups = new Map()
  for (const track of tracks) {
    if (!Array.isArray(track?.artists)) continue
    const sourceId = track.sourceId
    for (const artist of track.artists) {
      const name = typeof artist?.name === 'string' ? artist.name.trim() : ''
      if (!name) continue
      const key = getSourceArtistGroupKey(sourceId, name)
      const existing = groups.get(key)
      if (!existing) {
        groups.set(key, {
          key,
          sourceId,
          artist: { ...artist, name },
          tracks: [track],
        })
      } else if (!existing.tracks.includes(track)) {
        existing.tracks.push(track)
      }
    }
  }
  return [...groups.values()]
}

function groupAlbumsByKey(tracks) {
  const groups = new Map()
  for (const track of tracks) {
    if (!track?.album) continue
    const sourceId = track.sourceId
    const primaryArtist = track.albumArtist ?? track.album.artists?.[0]?.name ?? ''
    const albumForKey = { ...track.album, artists: primaryArtist ? [{ id: '', name: primaryArtist }] : [] }
    const key = getSourceAlbumGroupKey(sourceId, albumForKey)
    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, {
        key,
        sourceId,
        album: track.album,
        tracks: [track],
      })
    } else if (!existing.tracks.includes(track)) {
      existing.tracks.push(track)
    }
  }
  return [...groups.values()]
}

/* global module */
module.exports = {
  getAlbumGroupKey,
  getArtistGroupKey,
  getSourceAlbumGroupKey,
  getSourceArtistGroupKey,
  groupAlbumsByKey,
  groupArtistsByKey,
  normalizeGroupKey,
}
