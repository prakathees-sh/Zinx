
function createStyler(useColor = Boolean(process.stdout.isTTY && !process.env.NO_COLOR)) {
  const wrap = (code, text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : String(text))
  return {
    bold: (text) => wrap('1', text),
    dim: (text) => wrap('2', text),
    accent: (text) => wrap('37', text),
    error: (text) => wrap('31', text),
  }
}

function formatDuration(durationMs) {
  const totalSeconds = Math.max(0, Math.floor((Number.isFinite(durationMs) ? durationMs : 0) / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function formatArtists(track) {
  if (!track || !Array.isArray(track.artists)) return 'Unknown artist'
  const names = track.artists.map((artist) => artist?.name).filter(Boolean)
  return names.length ? names.join(', ') : 'Unknown artist'
}

function formatTrackLine(track, index, activeKey = null, getKey = null, styler = createStyler(false)) {
  const key = getKey ? getKey(track) : `${track.sourceId ?? 'local-library'}:${track.id}`
  const marker = activeKey && key === activeKey ? styler.bold('>') : ' '
  const num = String(index + 1).padStart(2, '0')
  const title = track.title || 'Untitled'
  const artist = formatArtists(track)
  const album = track.album?.title ? ` · ${track.album.title}` : ''
  const duration = formatDuration(track.durationMs)
  return `${marker} ${styler.dim(num)}  ${title}  ${styler.dim(`${artist}${album}`)}  ${styler.dim(duration)}`
}

function formatHeader(version, styler = createStyler(false)) {
  return `${styler.bold('ZINX')} ${styler.dim(`v${version} · Arch Linux CLI`)}`
}

function formatHelp(version, styler = createStyler(false)) {
  return [
    formatHeader(version, styler),
    '',
    styler.bold('Usage:'),
    '  zinx                   Launch interactive full-screen TUI',
    '  zinx <command> [arguments]',
    '',
    styler.bold('Commands:'),
    '  tui                    Launch interactive full-screen TUI',
    '  --help, -h             Show this help message',
    '  --version, -v          Show version information',
    '  scan <directory>       Scan a local directory for audio files',
    '  library                List tracks in the local CLI library',
    '  search <query>         Search library tracks by title, artist, or album',
    '  play <track>           Play a track by number, ID, or title match',
    '  queue                  Show the current playback queue',
    '  queue add <track>      Append a track to the queue',
    '  queue next <track>     Insert a track to play next',
    '  queue clear            Clear the queue',
    '  status                 Show current track, backend, and queue status',
    '  stop                   Stop active playback',
    '  repl                   Start interactive terminal mode',
  ].join('\n')
}

function formatStatus({ track, backend, queue, playing }, styler = createStyler(false)) {
  const lines = [styler.bold('Status')]
  const stateLabel = playing ? 'Playing' : track ? 'Idle (selected)' : 'Idle'
  lines.push(`  Playback : ${stateLabel}`)
  lines.push(`  Backend  : ${backend.supported ? backend.name : `Unavailable (${backend.reason})`}`)
  if (track) {
    lines.push(`  Track    : ${track.title}`)
    lines.push(`  Artist   : ${formatArtists(track)}`)
    if (track.album?.title) lines.push(`  Album    : ${track.album.title}`)
    lines.push(`  Duration : ${formatDuration(track.durationMs)}`)
  } else {
    lines.push('  Track    : None')
  }
  const upcomingCount = queue && queue.currentIndex >= 0 ? Math.max(0, queue.items.length - queue.currentIndex - 1) : 0
  lines.push(`  Queue    : ${queue?.items?.length ?? 0} total, ${upcomingCount} upcoming`)
  if (queue?.context) {
    lines.push(`  Context  : ${queue.context.type} · ${queue.context.label}`)
  }
  return lines.join('\n')
}

module.exports = {
  createStyler,
  formatArtists,
  formatDuration,
  formatHeader,
  formatHelp,
  formatStatus,
  formatTrackLine,
}
