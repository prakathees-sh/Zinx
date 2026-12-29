function normalized(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function searchTracks(tracks, query) {
  const term = normalized(query)
  if (!term) return tracks.slice(0, 12)

  return tracks.filter((track) => {
    const artistNames = Array.isArray(track.artists)
      ? track.artists.map((artist) => normalized(artist?.name)).filter(Boolean).join(' ')
      : ''
    const searchableText = [normalized(track.title), artistNames, normalized(track.album?.title)].filter(Boolean).join(' ')
    return searchableText.includes(term)
  })
}

/* global module */
module.exports = { searchTracks }
