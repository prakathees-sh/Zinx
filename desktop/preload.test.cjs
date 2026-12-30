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
  assert.deepEqual(Object.keys(bridge).sort(), ['addMusicFolder', 'getLibrary', 'removeMusicFolder', 'rescanFolder', 'rescanFolders', 'savePreferences'])

  const preferences = { volume: 55, muted: false, shuffle: true, repeat: 0, currentTrackId: null, position: 12 }
  await bridge.getLibrary()
  await bridge.addMusicFolder()
  await bridge.rescanFolders()
  await bridge.rescanFolder('/music/one')
  await bridge.removeMusicFolder('/music/one')
  await bridge.savePreferences(preferences)
  assert.deepEqual(calls.slice(0, 5), [
    ['library:get'],
    ['library:add-folder'],
    ['library:rescan'],
    ['library:rescan-folder', '/music/one'],
    ['library:remove-folder', '/music/one'],
  ])
  assert.equal(calls[5][0], 'preferences:save')
  assert.deepEqual(JSON.parse(JSON.stringify(calls[5][1])), preferences)
})
