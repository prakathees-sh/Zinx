const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const vm = require('node:vm')
const path = require('node:path')

test('preload exposes only the frozen ZINX bridge and invokes the intended IPC channels', async () => {
  const source = await fs.readFile(path.join(__dirname, 'preload.cjs'), 'utf8')
  const calls = []
  const exposures = []
  const electronMock = {
    contextBridge: { exposeInMainWorld: (...args) => exposures.push(args) },
    ipcRenderer: { invoke: (...args) => { calls.push(args); return Promise.resolve({ ok: true }) } },
  }
  vm.runInNewContext(source, { require: (name) => {
    assert.equal(name, 'electron')
    return electronMock
  } })

  assert.equal(exposures.length, 1)
  assert.equal(exposures[0][0], 'zinx')
  const bridge = exposures[0][1]
  assert.equal(Object.isFrozen(bridge), true)
  assert.deepEqual(Object.keys(bridge).sort(), [
    'addMusicFolder',
    'addTrackToPlaylist',
    'cancelStreamingConnect',
    'connectStreamingAccount',
    'createPlaylist',
    'deletePlaylist',
    'disconnectStreamingAccount',
    'getAudiusStreamUrl',
    'getLibrary',
    'getStreamingAccounts',
    'handoffStreamingTrack',
    'recordPlayedTrack',
    'refreshStreamingAccount',
    'removeMusicFolder',
    'removeTrackFromPlaylist',
    'renamePlaylist',
    'reorderPlaylistTrack',
    'rescanFolder',
    'rescanFolders',
    'savePreferences',
    'searchStreaming',
    'toggleLikedTrack',
  ])

  const preferences = { volume: 55, muted: false, shuffle: true, repeat: 0, currentTrackId: null, position: 12 }
  const trackRef = { sourceId: 'local-library', id: 'a'.repeat(40) }
  await bridge.getLibrary()
  await bridge.addMusicFolder()
  await bridge.rescanFolders()
  await bridge.rescanFolder('/music/one')
  await bridge.removeMusicFolder('/music/one')
  await bridge.createPlaylist({ name: 'Mix' })
  await bridge.renamePlaylist({ id: 'pl-1', name: 'Renamed' })
  await bridge.deletePlaylist({ id: 'pl-1' })
  await bridge.addTrackToPlaylist({ id: 'pl-1', trackRef })
  await bridge.removeTrackFromPlaylist({ id: 'pl-1', trackRef })
  await bridge.reorderPlaylistTrack({ id: 'pl-1', fromIndex: 0, toIndex: 1 })
  await bridge.toggleLikedTrack(trackRef)
  await bridge.recordPlayedTrack(trackRef)
  await bridge.savePreferences(preferences)
  await bridge.searchStreaming('Query')
  await bridge.getAudiusStreamUrl({ sourceId: 'audius', id: 'aud-1' })
  await bridge.handoffStreamingTrack(trackRef)
  await bridge.getStreamingAccounts()
  await bridge.connectStreamingAccount('spotify')
  await bridge.cancelStreamingConnect('spotify')
  await bridge.disconnectStreamingAccount('spotify')
  await bridge.refreshStreamingAccount('spotify')
  assert.deepEqual(JSON.parse(JSON.stringify(calls.slice(0, 13))), [
    ['library:get'],
    ['library:add-folder'],
    ['library:rescan'],
    ['library:rescan-folder', '/music/one'],
    ['library:remove-folder', '/music/one'],
    ['collection:create-playlist', { name: 'Mix' }],
    ['collection:rename-playlist', { id: 'pl-1', name: 'Renamed' }],
    ['collection:delete-playlist', { id: 'pl-1' }],
    ['collection:add-playlist-track', { id: 'pl-1', trackRef }],
    ['collection:remove-playlist-track', { id: 'pl-1', trackRef }],
    ['collection:reorder-playlist-track', { id: 'pl-1', fromIndex: 0, toIndex: 1 }],
    ['collection:toggle-like', trackRef],
    ['collection:record-play', trackRef],
  ])
  assert.equal(calls[13][0], 'preferences:save')
  assert.deepEqual(JSON.parse(JSON.stringify(calls[13][1])), preferences)
  assert.deepEqual(JSON.parse(JSON.stringify(calls.slice(14))), [
    ['streaming:search', 'Query'],
    ['streaming:audius-stream', { sourceId: 'audius', id: 'aud-1' }],
    ['streaming:handoff', trackRef],
    ['streaming:accounts'],
    ['streaming:connect', 'spotify'],
    ['streaming:cancel-connect', 'spotify'],
    ['streaming:disconnect', 'spotify'],
    ['streaming:refresh', 'spotify'],
  ])
})
