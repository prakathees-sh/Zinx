const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')
const {
  createPlatformCapabilities,
  createSupportedCapability,
  createUnsupportedCapability,
} = require('../src/platform/capabilities.cjs')

const CANDIDATE_BACKENDS = Object.freeze([
  Object.freeze({
    name: 'mpv',
    supportsIpc: true,
    buildArgs: (filePath, ipcSocketPath) => [
      '--no-video',
      '--really-quiet',
      '--audio-display=no',
      ...(ipcSocketPath ? [`--input-ipc-server=${ipcSocketPath}`] : []),
      '--',
      filePath,
    ],
  }),
  Object.freeze({
    name: 'ffplay',
    supportsIpc: false,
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
        supportsIpc: backend.supportsIpc,
        buildArgs: backend.buildArgs,
      }
    }
  }
  return {
    supported: false,
    name: null,
    supportsIpc: false,
    buildArgs: null,
    reason: 'No supported Linux audio backend found (install mpv or ffplay).',
  }
}

function unlinkSafe(filePath) {
  if (!filePath) return
  try {
    fs.unlinkSync(filePath)
  } catch {
    // Ignore missing or already-removed socket file.
  }
}

function createLinuxAudioAdapter(options = {}) {
  const backend = options.backend ?? detectLinuxAudioBackend(options.hasBinary)
  const spawnFn = options.spawn ?? spawn
  const useIpc = Boolean(
    backend.supported
    && backend.supportsIpc
    && (options.ipc ?? !options.spawn),
  )

  let activeProcess = null
  let activeTrack = null
  let activeSocketPath = null
  let ipcSocket = null
  let ipcBuffer = ''
  let ipcRequestId = 1
  let pollTimer = null
  let paused = false
  let positionSeconds = 0
  let durationSeconds = 0
  let disposed = false

  function cleanupIpc() {
    if (pollTimer) {
      globalThis.clearInterval(pollTimer)
      pollTimer = null
    }
    if (ipcSocket) {
      try {
        ipcSocket.destroy()
      } catch {
        // Ignore socket destroy errors.
      }
      ipcSocket = null
    }
    ipcBuffer = ''
    if (activeSocketPath) {
      unlinkSafe(activeSocketPath)
      activeSocketPath = null
    }
  }

  function sendIpcCommand(command) {
    if (!ipcSocket || ipcSocket.destroyed || !ipcSocket.writable) return false
    const id = ipcRequestId++
    try {
      ipcSocket.write(`${JSON.stringify({ command, request_id: id })}\n`)
      return id
    } catch {
      return false
    }
  }

  const pendingProps = new Map()

  function requestProperty(name) {
    const id = sendIpcCommand(['get_property', name])
    if (id) pendingProps.set(id, name)
  }

  function connectIpc(socketPath, child) {
    let attempts = 0
    const tryConnect = () => {
      if (disposed || activeProcess !== child || activeSocketPath !== socketPath) return
      attempts += 1
      const client = net.createConnection(socketPath)
      client.once('connect', () => {
        if (disposed || activeProcess !== child) {
          client.destroy()
          return
        }
        ipcSocket = client
        client.on('data', (chunk) => {
          ipcBuffer += chunk.toString('utf8')
          let newlineIndex
          while ((newlineIndex = ipcBuffer.indexOf('\n')) !== -1) {
            const line = ipcBuffer.slice(0, newlineIndex).trim()
            ipcBuffer = ipcBuffer.slice(newlineIndex + 1)
            if (!line) continue
            try {
              const msg = JSON.parse(line)
              const prop = pendingProps.get(msg.request_id)
              if (prop) {
                pendingProps.delete(msg.request_id)
                if (msg.error === 'success') {
                  if (prop === 'pause' && typeof msg.data === 'boolean') paused = msg.data
                  if (prop === 'time-pos' && typeof msg.data === 'number' && Number.isFinite(msg.data)) positionSeconds = Math.max(0, msg.data)
                  if (prop === 'duration' && typeof msg.data === 'number' && Number.isFinite(msg.data)) durationSeconds = Math.max(0, msg.data)
                }
              }
            } catch {
              // Ignore malformed IPC line.
            }
          }
        })
        client.once('close', () => {
          if (ipcSocket === client) ipcSocket = null
        })
        client.once('error', () => {
          if (ipcSocket === client) ipcSocket = null
        })
        pollTimer = globalThis.setInterval(() => {
          if (!ipcSocket || activeProcess !== child) return
          requestProperty('pause')
          requestProperty('time-pos')
          requestProperty('duration')
        }, 500)
        if (typeof pollTimer.unref === 'function') pollTimer.unref()
      })
      client.once('error', () => {
        client.destroy()
        if (attempts < 10 && !disposed && activeProcess === child) {
          const timer = globalThis.setTimeout(tryConnect, 60)
          if (typeof timer.unref === 'function') timer.unref()
        }
      })
    }
    const initial = globalThis.setTimeout(tryConnect, 50)
    if (typeof initial.unref === 'function') initial.unref()
  }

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
    cleanupIpc()
    pendingProps.clear()
    paused = false
    positionSeconds = 0
    durationSeconds = 0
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

  function togglePause() {
    if (!activeProcess) {
      return { supported: useIpc, changed: false, paused: false, reason: 'Nothing is playing.' }
    }
    if (!useIpc || !ipcSocket) {
      return {
        supported: false,
        changed: false,
        paused: false,
        reason: backend.name === 'mpv'
          ? 'mpv IPC control socket is not connected yet.'
          : `Pause/resume is not supported by ${backend.name ?? 'this backend'}.`,
      }
    }
    const nextPaused = !paused
    const sent = sendIpcCommand(['set_property', 'pause', nextPaused])
    if (!sent) {
      return { supported: true, changed: false, paused, reason: 'Could not send pause command to mpv.' }
    }
    paused = nextPaused
    return { supported: true, changed: true, paused }
  }

  function seek(seconds) {
    if (!activeProcess || !useIpc || !ipcSocket || typeof seconds !== 'number' || !Number.isFinite(seconds)) {
      return { supported: useIpc, changed: false }
    }
    const target = Math.max(0, durationSeconds > 0 ? Math.min(seconds, durationSeconds) : seconds)
    const sent = sendIpcCommand(['seek', target, 'absolute'])
    if (sent) positionSeconds = target
    return { supported: true, changed: Boolean(sent), positionSeconds }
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

    const socketPath = useIpc
      ? path.join(os.tmpdir(), `zinx-mpv-${process.pid}-${crypto.randomBytes(6).toString('hex')}.sock`)
      : null
    const args = backend.buildArgs(track.filePath, socketPath)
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
    activeSocketPath = socketPath
    paused = false
    positionSeconds = 0
    durationSeconds = typeof track.durationMs === 'number' && Number.isFinite(track.durationMs)
      ? Math.max(0, track.durationMs / 1000)
      : 0

    if (socketPath) {
      connectIpc(socketPath, child)
    }

    child.once('exit', (code) => {
      if (activeProcess === child) {
        cleanupIpc()
        pendingProps.clear()
        activeProcess = null
        activeTrack = null
        paused = false
        positionSeconds = 0
        durationSeconds = 0
      }
      if (!disposed) callbacks.onExit?.(code)
    })

    child.once('error', (error) => {
      if (activeProcess === child) {
        cleanupIpc()
        pendingProps.clear()
        activeProcess = null
        activeTrack = null
        paused = false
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
        supportsPause: useIpc,
        supportsSeek: useIpc,
      },
      playing: Boolean(activeProcess) && !paused,
      paused: Boolean(activeProcess) && paused,
      positionSeconds,
      durationSeconds,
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
    togglePause,
    seek,
    getStatus,
    dispose,
  }
}

module.exports = {
  CANDIDATE_BACKENDS,
  createLinuxAudioAdapter,
  detectLinuxAudioBackend,
}
