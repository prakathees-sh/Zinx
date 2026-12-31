const { execFileSync, spawn } = require('node:child_process')
const {
  createPlatformCapabilities,
  createSupportedCapability,
  createUnsupportedCapability,
} = require('../src/platform/capabilities.cjs')

const CANDIDATE_BACKENDS = Object.freeze([
  Object.freeze({
    name: 'mpv',
    buildArgs: (filePath) => ['--no-video', '--really-quiet', '--audio-display=no', '--', filePath],
  }),
  Object.freeze({
    name: 'ffplay',
    buildArgs: (filePath) => ['-nodisp', '-autoexit', '-loglevel', 'quiet', '--', filePath],
  }),
])

function commandExists(binary) {
  try {
    execFileSync('which', [binary], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function detectLinuxAudioBackend(hasBinary = commandExists) {
  for (const backend of CANDIDATE_BACKENDS) {
    if (hasBinary(backend.name)) {
      return {
        supported: true,
        name: backend.name,
        buildArgs: backend.buildArgs,
      }
    }
  }
  return {
    supported: false,
    name: null,
    buildArgs: null,
    reason: 'No supported Linux audio backend found (install mpv or ffplay).',
  }
}

function createLinuxAudioAdapter(options = {}) {
  const backend = options.backend ?? detectLinuxAudioBackend(options.hasBinary)
  const spawnFn = options.spawn ?? spawn
  let activeProcess = null
  let activeTrack = null
  let disposed = false

  function getCapabilities() {
    return createPlatformCapabilities({
      filesystemAccess: createSupportedCapability(),
      metadataAndArtwork: createSupportedCapability(),
      persistentStorage: createSupportedCapability(),
      appConfiguration: createSupportedCapability(),
      audioPlayback: backend.supported
        ? createSupportedCapability()
        : createUnsupportedCapability(backend.reason),
      folderSelection: createUnsupportedCapability('Interactive folder picker is not available in CLI mode; pass a directory path to "zinx scan".'),
      notifications: createUnsupportedCapability('Desktop notifications are not enabled in CLI mode.'),
    })
  }

  function stop() {
    if (!activeProcess) {
      activeTrack = null
      return false
    }
    const child = activeProcess
    activeProcess = null
    activeTrack = null
    try {
      child.kill('SIGTERM')
    } catch {
      // Process may have already exited.
    }
    return true
  }

  function play(track, callbacks = {}) {
    if (disposed) {
      return { started: false, reason: 'Audio adapter has been disposed.' }
    }
    if (!backend.supported) {
      return { started: false, reason: backend.reason }
    }
    if (!track || typeof track.filePath !== 'string' || !track.filePath.trim()) {
      return { started: false, reason: 'Track has no playable local file path.' }
    }

    stop()

    const args = backend.buildArgs(track.filePath)
    let child
    try {
      child = spawnFn(backend.name, args, {
        shell: false,
        stdio: 'ignore',
      })
    } catch (error) {
      return { started: false, reason: `Failed to start ${backend.name}: ${error.message}` }
    }

    activeProcess = child
    activeTrack = track

    child.once('exit', (code) => {
      if (activeProcess === child) {
        activeProcess = null
        activeTrack = null
      }
      if (!disposed) callbacks.onExit?.(code)
    })

    child.once('error', (error) => {
      if (activeProcess === child) {
        activeProcess = null
        activeTrack = null
      }
      if (!disposed) callbacks.onError?.(error)
    })

    return { started: true, backend: backend.name, track }
  }

  function getStatus() {
    return {
      backend: {
        supported: backend.supported,
        name: backend.name,
        reason: backend.reason ?? null,
      },
      playing: Boolean(activeProcess),
      track: activeTrack,
    }
  }

  function dispose() {
    if (disposed) return
    disposed = true
    stop()
  }

  return {
    getCapabilities,
    play,
    stop,
    getStatus,
    dispose,
  }
}

module.exports = {
  CANDIDATE_BACKENDS,
  createLinuxAudioAdapter,
  detectLinuxAudioBackend,
}
