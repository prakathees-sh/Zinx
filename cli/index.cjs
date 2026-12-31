#!/usr/bin/env node
const readline = require('node:readline')
const core = require('../src/core/index.cjs')
const pkg = require('../package.json')
const { parseCliArgs, tokenizeReplLine } = require('./args.cjs')
const { createLinuxAudioAdapter } = require('./audioAdapter.cjs')
const {
  createStyler,
  formatHeader,
  formatHelp,
  formatStatus,
  formatTrackLine,
} = require('./format.cjs')
const {
  getCliPaths,
  loadCliQueue,
  loadCliStore,
  resolveTrackSelector,
  saveCliQueue,
  scanDirectoryIntoCliStore,
} = require('./storage.cjs')
const { runTui } = require('./tui/index.cjs')

const { getTrackIdentityKey } = core.rendererIdentity
const {
  appendToQueue,
  clearQueue,
  getCurrentTrack,
  insertNextInQueue,
  selectQueueTrack,
  setQueue,
} = core.queue
const { searchTracks } = core.search

function createCliRunner(options = {}) {
  const stdout = options.stdout ?? process.stdout
  const stderr = options.stderr ?? process.stderr
  const styler = options.styler ?? createStyler(Boolean(stdout.isTTY && !process.env.NO_COLOR))
  const paths = options.paths ?? getCliPaths()
  const audio = options.audio ?? createLinuxAudioAdapter()
  const version = options.version ?? pkg.version

  const writeOut = (text) => stdout.write(`${text}\n`)
  const writeErr = (text) => stderr.write(`${styler.error(text)}\n`)

  async function execute(argv, { waitForPlayback = false } = {}) {
    const parsed = parseCliArgs(argv)

    if (parsed.command === 'error') {
      writeErr(parsed.error)
      return 1
    }
    if (parsed.command === 'help') {
      writeOut(formatHelp(version, styler))
      return 0
    }
    if (parsed.command === 'version') {
      writeOut(`zinx ${version}`)
      return 0
    }
    if (parsed.command === 'scan') {
      try {
        const result = await scanDirectoryIntoCliStore(parsed.directory, paths)
        writeOut(`Scanned ${result.directory}`)
        writeOut(`  Tracks : ${result.store.tracks.length} total (${result.filesFound} audio files found)`)
        return 0
      } catch (error) {
        writeErr(`Scan failed: ${error.message}`)
        return 1
      }
    }

    const store = await loadCliStore(paths)
    const tracks = store.tracks ?? []
    const queue = await loadCliQueue(tracks, paths)
    const currentTrack = getCurrentTrack(queue)
    const activeKey = currentTrack ? getTrackIdentityKey(currentTrack) : null

    if (parsed.command === 'library') {
      if (!tracks.length) {
        writeOut('Library is empty. Run "zinx scan <directory>" to add music.')
        return 0
      }
      writeOut(`${styler.bold('Library')} ${styler.dim(`(${tracks.length} tracks)`)}`)
      tracks.forEach((track, index) => {
        writeOut(formatTrackLine(track, index, activeKey, getTrackIdentityKey, styler))
      })
      return 0
    }

    if (parsed.command === 'search') {
      const results = searchTracks(tracks, parsed.query)
      if (!results.length) {
        writeOut(`No tracks matched "${parsed.query}".`)
        return 0
      }
      writeOut(`${styler.bold('Search')} ${styler.dim(`"${parsed.query}" (${results.length} results)`)}`)
      results.forEach((track, index) => {
        writeOut(formatTrackLine(track, index, activeKey, getTrackIdentityKey, styler))
      })
      return 0
    }

    if (parsed.command === 'queue-show') {
      if (!queue.items.length) {
        writeOut('Queue is empty. Add tracks with "zinx queue add <track>" or "zinx play <track>".')
        return 0
      }
      writeOut(`${styler.bold('Queue')} ${styler.dim(`(${queue.items.length} tracks)`)}`)
      if (queue.context) {
        writeOut(styler.dim(`  Context: ${queue.context.type} · ${queue.context.label}`))
      }
      queue.items.forEach((track, index) => {
        writeOut(formatTrackLine(track, index, activeKey, getTrackIdentityKey, styler))
      })
      return 0
    }

    if (parsed.command === 'queue-add' || parsed.command === 'queue-next') {
      const track = resolveTrackSelector(tracks, parsed.selector)
      if (!track) {
        writeErr(`Track not found: "${parsed.selector}".`)
        return 1
      }
      const nextQueue = parsed.command === 'queue-next'
        ? insertNextInQueue(queue, [track])
        : appendToQueue(queue, [track])
      await saveCliQueue(nextQueue, paths)
      writeOut(parsed.command === 'queue-next'
        ? `Queued next: ${track.title}`
        : `Added to queue: ${track.title}`)
      return 0
    }

    if (parsed.command === 'queue-clear') {
      await saveCliQueue(clearQueue(queue), paths)
      audio.stop()
      writeOut('Queue cleared.')
      return 0
    }

    if (parsed.command === 'status') {
      const audioStatus = audio.getStatus()
      writeOut(formatStatus({
        track: audioStatus.track ?? currentTrack,
        backend: audioStatus.backend,
        queue,
        playing: audioStatus.playing,
      }, styler))
      return 0
    }

    if (parsed.command === 'stop') {
      const stopped = audio.stop()
      writeOut(stopped ? 'Playback stopped.' : 'Nothing is playing.')
      return 0
    }

    if (parsed.command === 'play') {
      const track = resolveTrackSelector(tracks, parsed.selector)
      if (!track) {
        writeErr(`Track not found: "${parsed.selector}".`)
        return 1
      }
      const trackKey = getTrackIdentityKey(track)
      const nextQueue = queue.items.some((item) => getTrackIdentityKey(item) === trackKey)
        ? selectQueueTrack(queue, trackKey)
        : setQueue(tracks, { startTrackKey: trackKey, context: { type: 'library', label: 'Library' } }, queue.generation)
      await saveCliQueue(nextQueue, paths)

      if (waitForPlayback) {
        return await new Promise((resolve) => {
          const started = audio.play(track, {
            onExit: () => resolve(0),
            onError: (error) => {
              writeErr(`Playback failed: ${error.message}`)
              resolve(1)
            },
          })
          if (!started.started) {
            writeErr(`Cannot play track: ${started.reason}`)
            resolve(1)
            return
          }
          writeOut(`Playing (${started.backend}): ${track.title}`)
        })
      }

      const started = audio.play(track, {
        onError: (error) => writeErr(`Playback failed: ${error.message}`),
      })
      if (!started.started) {
        writeErr(`Cannot play track: ${started.reason}`)
        return 1
      }
      writeOut(`Playing (${started.backend}): ${track.title}`)
      return 0
    }

    if (parsed.command === 'repl') {
      await runRepl()
      return 0
    }

    if (parsed.command === 'tui') {
      return await runTui({
        stdin: options.stdin ?? process.stdin,
        stdout,
        paths,
        audio,
        version,
      })
    }

    return 1
  }

  async function runRepl() {
    writeOut(formatHeader(version, styler))
    writeOut(styler.dim('Type "help" for commands, "exit" or Ctrl+D to quit.'))
    const rl = readline.createInterface({
      input: process.stdin,
      output: stdout,
      prompt: 'zinx> ',
    })

    const shutdown = () => {
      audio.dispose()
      rl.close()
    }
    const onSignal = () => shutdown()
    process.once('SIGINT', onSignal)
    process.once('SIGTERM', onSignal)

    rl.prompt()
    for await (const line of rl) {
      const tokens = tokenizeReplLine(line)
      if (!tokens.length) {
        rl.prompt()
        continue
      }
      if (tokens[0] === 'exit' || tokens[0] === 'quit') {
        break
      }
      if (tokens[0] === 'repl') {
        writeOut('Already in interactive mode.')
        rl.prompt()
        continue
      }
      await execute(tokens, { waitForPlayback: false })
      rl.prompt()
    }

    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
    audio.dispose()
    writeOut('Goodbye.')
  }

  function dispose() {
    audio.dispose()
  }

  return { execute, dispose, audio }
}

if (require.main === module) {
  const runner = createCliRunner()
  const onSignal = () => {
    runner.dispose()
    process.exit(0)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)

  const argv = process.argv.slice(2)
  const waitForPlayback = argv[0] === 'play'
  runner.execute(argv, { waitForPlayback }).then((code) => {
    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
    runner.dispose()
    process.exit(code)
  }).catch((error) => {
    process.stderr.write(`${error?.message ?? error}\n`)
    runner.dispose()
    process.exit(1)
  })
}

module.exports = {
  createCliRunner,
}
