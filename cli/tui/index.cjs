const readline = require('node:readline')
const pkg = require('../../package.json')
const { createTuiState, handleTuiKey } = require('./state.cjs')
const { renderTuiFrame } = require('./render.cjs')
const { loadCliQueue, loadCliStore, saveCliQueue } = require('../storage.cjs')

async function runTui({ stdin = process.stdin, stdout = process.stdout, paths, audio, version = pkg.version } = {}) {
  if (!stdin.isTTY || !stdout.isTTY) {
    stdout.write('ZINX interactive TUI requires a TTY terminal.\n')
    stdout.write('Use CLI commands such as "zinx library", "zinx search <query>", or "zinx --help".\n')
    return 1
  }

  const useColor = Boolean(stdout.isTTY && !process.env.NO_COLOR)
  const store = await loadCliStore(paths)
  const queue = await loadCliQueue(store.tracks ?? [], paths)
  let state = createTuiState({
    tracks: store.tracks ?? [],
    playlists: store.playlists ?? [],
    queue,
  })

  let restored = false
  let renderTimer = null
  let resolveDone = null

  function restoreTerminal() {
    if (restored) return
    restored = true
    if (renderTimer) {
      globalThis.clearInterval(renderTimer)
      renderTimer = null
    }
    try {
      stdin.setRawMode?.(false)
    } catch {
      // Ignore raw-mode restore error.
    }
    stdin.pause?.()
    stdout.write('\x1b[?25h\x1b[?1049l')
  }

  function render() {
    if (restored) return
    const cols = stdout.columns || 100
    const rows = stdout.rows || 28
    const frame = renderTuiFrame(state, audio.getStatus(), { cols, rows, useColor, version })
    stdout.write(`\x1b[H${frame}`)
  }

  function playTrackWithAutoAdvance(track) {
    const started = audio.play(track, {
      onExit: () => {
        if (restored || state.shouldQuit) return
        const nextResult = handleTuiKey(state, { sequence: 'n', name: 'n' }, { supportsPause: audio.getStatus().backend.supportsPause })
        if (nextResult.effect?.type === 'play') {
          state = nextResult.state
          void saveCliQueue(nextResult.effect.queue, paths)
          playTrackWithAutoAdvance(nextResult.effect.track)
        }
        render()
      },
      onError: (error) => {
        state = { ...state, notice: `Playback error: ${error.message}` }
        render()
      },
    })
    if (!started.started) {
      state = { ...state, notice: started.reason }
    }
  }

  function cleanupAndQuit(code = 0) {
    stdin.removeListener('keypress', onKeypress)
    stdout.removeListener('resize', onResize)
    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
    process.removeListener('exit', restoreTerminal)
    audio.dispose()
    restoreTerminal()
    resolveDone?.(code)
  }

  const onResize = () => render()
  const onSignal = () => cleanupAndQuit(0)

  const onKeypress = (_str, key) => {
    const status = audio.getStatus()
    const result = handleTuiKey(state, key ?? { sequence: _str }, {
      supportsPause: status.backend.supportsPause,
    })
    state = result.state
    const effect = result.effect

    if (effect?.type === 'quit') {
      cleanupAndQuit(0)
      return
    }
    if (effect?.type === 'play') {
      void saveCliQueue(effect.queue, paths)
      playTrackWithAutoAdvance(effect.track)
    } else if (effect?.type === 'toggle-pause') {
      const toggled = audio.togglePause()
      if (!toggled.changed && toggled.reason) {
        state = { ...state, notice: toggled.reason }
      } else if (toggled.changed) {
        state = { ...state, notice: toggled.paused ? 'Paused.' : 'Resumed.' }
      }
    } else if (effect?.type === 'save-queue') {
      void saveCliQueue(effect.queue, paths)
    } else if (effect?.type === 'clear-queue') {
      audio.stop()
      void saveCliQueue(effect.queue, paths)
    }

    render()
  }

  readline.emitKeypressEvents(stdin)
  stdin.setRawMode?.(true)
  stdin.resume?.()
  stdout.write('\x1b[?1049h\x1b[?25l\x1b[2J')

  stdin.on('keypress', onKeypress)
  stdout.on('resize', onResize)
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)
  process.once('exit', restoreTerminal)

  render()
  renderTimer = globalThis.setInterval(() => {
    if (audio.getStatus().playing) render()
  }, 500)
  if (typeof renderTimer.unref === 'function') renderTimer.unref()

  return await new Promise((resolve) => {
    resolveDone = resolve
  })
}

module.exports = {
  runTui,
}
