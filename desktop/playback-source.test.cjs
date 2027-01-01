const test = require('node:test')
const assert = require('node:assert/strict')

const { createAudiusProviderAdapter } = require('../src/streaming/adapters/audius.cjs')
const { createSpotifyProviderAdapter } = require('../src/streaming/adapters/spotify.cjs')
const { createDeezerProviderAdapter } = require('../src/streaming/adapters/deezer.cjs')
const { isTrustedAudiusStreamUrl } = require('../src/streaming/playbackSource.cjs')
const { getTrackIdentityKey } = require('../src/library/rendererIdentity.cjs')
const { setQueue, getNextTrack, reconcileQueueWithLibrary } = require('../src/library/queue.cjs')

function track(sourceId, id, title = id) {
  return { sourceId, id, title, artists: [{ id: `${sourceId}-artist`, name: 'Artist' }], durationMs: 120000 }
}

test('Audius playback uses only the official stream endpoint and preserves provider identity', async () => {
  const adapter = createAudiusProviderAdapter()
  const ref = { sourceId: 'audius', id: 'aud-42' }
  const handoff = await adapter.createPlaybackHandoff({ trackRef: ref, mode: 'licensed-stream' })
  const audiusTrack = track('audius', 'aud-42')

  assert.equal(handoff.accepted, true)
  assert.equal(handoff.providerId, 'audius')
  assert.equal(handoff.controls.play, true)
  assert.equal(handoff.controls.pause, true)
  assert.equal(handoff.controls.seek, true)
  assert.equal(handoff.controls.stop, true)
  assert.equal(isTrustedAudiusStreamUrl(audiusTrack, handoff.endpoint), true)
  assert.equal(isTrustedAudiusStreamUrl(track('spotify', 'aud-42'), handoff.endpoint), false)
  assert.equal(isTrustedAudiusStreamUrl(audiusTrack, 'https://evil.example/v1/tracks/aud-42/stream?app_name=ZINX'), false)
  assert.equal(isTrustedAudiusStreamUrl(audiusTrack, handoff.endpoint.replace('app_name=ZINX', 'app_name=ZINX&token=secret')), false)
})

test('Spotify and Deezer hand off to official players without claiming in-player audio', async () => {
  const spotify = createSpotifyProviderAdapter({ authState: { providerId: 'spotify', status: 'authenticated' } })
  const deezer = createDeezerProviderAdapter()
  const spotifyHandoff = await spotify.createPlaybackHandoff({ trackRef: { sourceId: 'spotify', id: 'sp-1' }, mode: 'external-app' })
  const deezerHandoff = await deezer.createPlaybackHandoff({ trackRef: { sourceId: 'deezer', id: 'dz-1' }, mode: 'external-app' })
  const deezerStream = await deezer.createPlaybackHandoff({ trackRef: { sourceId: 'deezer', id: 'dz-1' }, mode: 'licensed-stream' })

  assert.equal(spotifyHandoff.externalUrl, 'https://open.spotify.com/track/sp-1')
  assert.equal(spotifyHandoff.controls.play, false)
  assert.equal(deezerHandoff.externalUrl, 'https://www.deezer.com/track/dz-1')
  assert.equal(deezerHandoff.controls.play, false)
  assert.equal(deezerStream.accepted, false)
})

test('provider queue identity survives local refresh and advances by source-qualified identity', () => {
  const local = track('local-library', 'same-id', 'Local')
  const audius = track('audius', 'same-id', 'Audius')
  const spotify = track('spotify', 'sp-2', 'Spotify')
  const queue = setQueue([local, audius, spotify], { startTrackKey: getTrackIdentityKey(audius) })
  const refreshedLocal = { ...local, title: 'Local refreshed' }
  const reconciled = reconcileQueueWithLibrary(queue, [refreshedLocal, audius, spotify])
  const next = getNextTrack(reconciled, { repeat: 0, shuffle: false })

  assert.equal(reconciled.items.length, 3)
  assert.equal(reconciled.items[reconciled.currentIndex].sourceId, 'audius')
  assert.equal(next.track.sourceId, 'spotify')
  assert.notEqual(getTrackIdentityKey(local), getTrackIdentityKey(audius))
})
