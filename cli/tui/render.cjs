const core = require('../../src/core/index.cjs')
const { formatArtists, formatDuration } = require('../format.cjs')
const { SIDEBAR_ITEMS, getCurrentListItems } = require('./state.cjs')

const { getTrackIdentityKey } = core.rendererIdentity
const { getCurrentTrack, getUpcomingTracks } = core.queue

function stripAnsi(text) {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (text.charCodeAt(i) === 27 && text[i + 1] === '[') {
      i += 2
      while (i < text.length && !((text[i] >= 'A' && text[i] <= 'Z') || (text[i] >= 'a' && text[i] <= 'z'))) {
        i += 1
      }
      i += 1
      continue
    }
    out += text[i]
    i += 1
  }
  return out
}

function padOrTruncate(text, width) {
  const plain = String(text ?? '')
  if (width <= 0) return ''
  if (plain.length > width) {
    return width > 1 ? `${plain.slice(0, width - 1)}…` : plain.slice(0, width)
  }
  return plain + ' '.repeat(width - plain.length)
}

function createPalette(useColor) {
  if (!useColor) {
    const id = (text) => text
    return {
      bg: '',
      reset: '',
      accent: id,
      bold: id,
      dim: id,
      selected: (text) => `> ${text.slice(2)}`,
      muted: id,
    }
  }
  const reset = '\x1b[0m'
  const bg = '\x1b[48;2;20;21;23m'
  return {
    bg,
    reset,
    accent: (text) => `\x1b[38;2;167;139;250m${text}${reset}${bg}`,
    bold: (text) => `\x1b[1;38;2;232;233;236m${text}${reset}${bg}`,
    dim: (text) => `\x1b[38;2;130;132;140m${text}${reset}${bg}`,
    muted: (text) => `\x1b[38;2;96;98;106m${text}${reset}${bg}`,
    selected: (text) => `\x1b[48;2;39;36;52;38;2;236;236;242m${text}${reset}${bg}`,
  }
}

function formatProgressBar(positionSec, durationSec, width) {
  const barWidth = Math.max(8, width)
  const ratio = durationSec > 0 ? Math.max(0, Math.min(1, positionSec / durationSec)) : 0
  const filled = Math.round(ratio * barWidth)
  return `${'━'.repeat(filled)}${'─'.repeat(Math.max(0, barWidth - filled))}`
}

function renderSmallFallback(state, audioStatus, cols, rows, palette) {
  const track = audioStatus?.track ?? getCurrentTrack(state.queue)
  const stateLabel = audioStatus?.playing ? 'Playing' : audioStatus?.paused ? 'Paused' : 'Idle'
  const lines = [
    palette.bold(padOrTruncate('ZINX TUI', cols)),
    palette.dim(padOrTruncate(`Terminal too small (${cols}x${rows}; min 60x14)`, cols)),
    padOrTruncate(`State: ${stateLabel}`, cols),
    padOrTruncate(`Track: ${track ? track.title : 'None'}`, cols),
    palette.dim(padOrTruncate('Resize terminal or press Q to quit.', cols)),
  ]
  return lines.slice(0, Math.max(1, rows)).map((line) => `${palette.bg}${line}${palette.reset}`).join('\n')
}

function renderOverlayLines(state, width, maxRows, palette) {
  if (state.overlay === 'help') {
    const help = [
      palette.accent(padOrTruncate('KEYBOARD SHORTCUTS', width)),
      '',
      padOrTruncate('  ↑/↓ or j/k    Navigate list', width),
      padOrTruncate('  ←/→ or Tab    Switch sidebar / main', width),
      padOrTruncate('  Enter         Play / open selection', width),
      padOrTruncate('  Space         Pause / resume (mpv IPC)', width),
      padOrTruncate('  n / p         Next / previous in queue', width),
      padOrTruncate('  a / x         Add to queue / play next', width),
      padOrTruncate('  c             Clear queue (Queue view)', width),
      padOrTruncate('  /             Search library', width),
      padOrTruncate('  Esc           Back / close overlay', width),
      padOrTruncate('  ?             Toggle this help', width),
      padOrTruncate('  q / Ctrl+C    Quit', width),
    ]
    return help.slice(0, maxRows)
  }

  if (state.overlay === 'search') {
    const items = getCurrentListItems(state)
    const lines = [
      palette.accent(padOrTruncate(`SEARCH: ${state.searchQuery}_`, width)),
      palette.muted('─'.repeat(width)),
    ]
    if (!items.length) {
      lines.push(palette.dim(padOrTruncate('No matching tracks.', width)))
    } else {
      const visible = Math.max(1, maxRows - 2)
      const start = Math.max(0, state.searchIndex - Math.floor(visible / 2))
      for (let i = start; i < Math.min(items.length, start + visible); i += 1) {
        const track = items[i].track
        const raw = padOrTruncate(`  ${track.title} · ${formatArtists(track)}`, width)
        lines.push(i === state.searchIndex ? palette.selected(raw) : raw)
      }
    }
    return lines.slice(0, maxRows)
  }

  return null
}

function renderTuiFrame(state, audioStatus = {}, { cols = 100, rows = 28, useColor = false, version = '0.1.0' } = {}) {
  const safeCols = Math.max(20, Math.floor(cols))
  const safeRows = Math.max(5, Math.floor(rows))
  const palette = createPalette(useColor)

  if (safeCols < 60 || safeRows < 14) {
    return renderSmallFallback(state, audioStatus, safeCols, safeRows, palette)
  }

  const showRightPanel = safeCols >= 96 && safeRows >= 18
  const sidebarWidth = 16
  const rightWidth = showRightPanel ? 30 : 0
  const sepCount = showRightPanel ? 2 : 1
  const mainWidth = Math.max(20, safeCols - sidebarWidth - rightWidth - sepCount)
  const bodyRows = safeRows - 4 // header + sep + sep + footer

  const track = audioStatus?.track ?? getCurrentTrack(state.queue)
  const activeKey = track ? getTrackIdentityKey(track) : null
  const backend = audioStatus?.backend ?? { supported: false, name: null, supportsPause: false }
  const stateLabel = audioStatus?.playing
    ? 'PLAYING'
    : audioStatus?.paused
      ? 'PAUSED'
      : backend.supported
        ? 'IDLE'
        : 'NO BACKEND'

  // Header
  const headerLeft = ` ZINX v${version}`
  const headerRight = `${stateLabel}${backend.name ? ` · ${backend.name}` : ''} `
  const headerGap = Math.max(1, safeCols - headerLeft.length - headerRight.length)
  const headerLine = `${palette.accent(palette.bold(headerLeft))}${' '.repeat(headerGap)}${palette.dim(headerRight)}`

  // Main lines
  const items = getCurrentListItems(state)
  const overlayLines = renderOverlayLines(state, mainWidth, bodyRows, palette)
  const mainLines = []

  if (overlayLines) {
    for (const line of overlayLines) mainLines.push(line)
  } else {
    const titleText = state.detail
      ? `${state.detail.kind.toUpperCase()} · ${state.detail.label}`
      : state.view.toUpperCase()
    mainLines.push(palette.bold(padOrTruncate(titleText, mainWidth)))
    mainLines.push(palette.muted('─'.repeat(mainWidth)))
    if (!items.length) {
      const emptyMsg = state.view === 'queue'
        ? 'Queue is empty. Press a to add or Enter to play.'
        : state.tracks.length === 0
          ? 'Library is empty. Run "zinx scan <dir>" first.'
          : 'No items in this view.'
      mainLines.push(palette.dim(padOrTruncate(emptyMsg, mainWidth)))
    } else {
      const visible = Math.max(1, bodyRows - 2)
      const start = Math.max(0, state.mainIndex - Math.floor(visible / 2))
      for (let i = start; i < Math.min(items.length, start + visible); i += 1) {
        const entry = items[i]
        let label = ''
        if (entry.kind === 'track' || entry.kind === 'queue-track') {
          const isCurrent = activeKey && getTrackIdentityKey(entry.track) === activeKey
          const prefix = isCurrent ? '▶ ' : '  '
          const dur = formatDuration(entry.track.durationMs)
          const titleSpace = Math.max(8, mainWidth - dur.length - 4)
          label = `${prefix}${padOrTruncate(`${entry.track.title} · ${formatArtists(entry.track)}`, titleSpace)} ${dur}`
        } else {
          label = padOrTruncate(`  ${entry.label}  (${entry.subtitle})`, mainWidth)
        }
        const padded = padOrTruncate(label, mainWidth)
        mainLines.push(state.focus === 'main' && i === state.mainIndex ? palette.selected(padded) : padded)
      }
    }
  }

  // Sidebar lines
  const sideLines = [palette.muted(padOrTruncate('NAVIGATE', sidebarWidth)), palette.muted('─'.repeat(sidebarWidth))]
  for (let i = 0; i < SIDEBAR_ITEMS.length; i += 1) {
    const item = SIDEBAR_ITEMS[i]
    const prefix = state.view === item.id ? '▸ ' : '  '
    const padded = padOrTruncate(`${prefix}${item.label}`, sidebarWidth)
    sideLines.push(state.focus === 'sidebar' && i === state.sidebarIndex ? palette.selected(padded) : padded)
  }

  // Right panel (Now Playing + Queue + Honest Static Spectrum Indicator)
  const rightLines = []
  if (showRightPanel) {
    rightLines.push(palette.accent(padOrTruncate('NOW PLAYING', rightWidth)))
    rightLines.push(palette.muted('─'.repeat(rightWidth)))
    if (track) {
      rightLines.push(palette.bold(padOrTruncate(track.title, rightWidth)))
      rightLines.push(palette.dim(padOrTruncate(formatArtists(track), rightWidth)))
      if (track.album?.title) {
        rightLines.push(palette.muted(padOrTruncate(track.album.title, rightWidth)))
      }
    } else {
      rightLines.push(palette.dim(padOrTruncate('Nothing selected', rightWidth)))
    }
    const pos = audioStatus?.positionSeconds ?? 0
    const dur = audioStatus?.durationSeconds || (track ? track.durationMs / 1000 : 0)
    rightLines.push('')
    rightLines.push(palette.accent(formatProgressBar(pos, dur, rightWidth)))
    rightLines.push(palette.dim(padOrTruncate(`${formatDuration(pos * 1000)} / ${formatDuration(dur * 1000)}`, rightWidth)))
    rightLines.push('')
    rightLines.push(palette.muted(padOrTruncate('SPECTRUM (no live PCM)', rightWidth)))
    rightLines.push(palette.muted(padOrTruncate('▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁▁', rightWidth)))
    rightLines.push('')
    const upcoming = getUpcomingTracks(state.queue)
    rightLines.push(palette.bold(padOrTruncate(`UP NEXT (${upcoming.length})`, rightWidth)))
    for (let i = 0; i < Math.min(upcoming.length, Math.max(0, bodyRows - rightLines.length)); i += 1) {
      rightLines.push(palette.dim(padOrTruncate(`${i + 1}. ${upcoming[i].title}`, rightWidth)))
    }
  }

  // Assemble rows
  const out = [
    headerLine,
    palette.muted('─'.repeat(safeCols)),
  ]
  for (let r = 0; r < bodyRows; r += 1) {
    const s = sideLines[r] ?? padOrTruncate('', sidebarWidth)
    const m = mainLines[r] ?? padOrTruncate('', mainWidth)
    if (showRightPanel) {
      const rp = rightLines[r] ?? padOrTruncate('', rightWidth)
      out.push(`${s}${palette.muted('│')}${m}${palette.muted('│')}${rp}`)
    } else {
      out.push(`${s}${palette.muted('│')}${m}`)
    }
  }

  // Footer
  out.push(palette.muted('─'.repeat(safeCols)))
  const footerText = state.notice
    ? ` ${state.notice}   |   ? Help · / Search · Q Quit`
    : ' ↑↓ Nav · Enter Play · Space Pause · n/p Skip · a Queue · / Search · ? Help · Q Quit'
  out.push(palette.dim(padOrTruncate(footerText, safeCols)))

  return out.map((line) => `${palette.bg}${line}${palette.reset}`).join('\n')
}

module.exports = {
  createPalette,
  formatProgressBar,
  renderTuiFrame,
  stripAnsi,
}
