function reconcilePlayback(tracks, preferences) {
  const preferred = tracks.find((track) => track.id === preferences.currentTrackId)
  const selected = preferred ?? tracks[0] ?? null
  const preservePosition = Boolean(preferred)
  return {
    selected,
    position: preservePosition ? preferences.position : 0,
    preferences: {
      ...preferences,
      currentTrackId: selected?.id ?? null,
      position: preservePosition ? preferences.position : 0,
    },
  }
}

/* global module */
module.exports = { reconcilePlayback }
