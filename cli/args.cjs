
function parseCliArgs(argv = []) {
  const args = Array.isArray(argv) ? argv.map((value) => String(value)) : []
  if (!args.length) {
    return { command: 'tui', args: [] }
  }

  const [first, ...rest] = args
  const cmd = first.trim()

  if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
    return { command: 'help', args: [] }
  }
  if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
    return { command: 'version', args: [] }
  }
  if (cmd === 'scan') {
    const directory = rest.join(' ').trim()
    if (!directory) return { command: 'error', error: 'Usage: zinx scan <directory>' }
    return { command: 'scan', directory }
  }
  if (cmd === 'library' || cmd === 'list') {
    return { command: 'library', args: rest }
  }
  if (cmd === 'search') {
    const query = rest.join(' ').trim()
    if (!query) return { command: 'error', error: 'Usage: zinx search <query>' }
    return { command: 'search', query }
  }
  if (cmd === 'play') {
    const selector = rest.join(' ').trim()
    if (!selector) return { command: 'error', error: 'Usage: zinx play <track>' }
    return { command: 'play', selector }
  }
  if (cmd === 'queue') {
    if (!rest.length || rest[0] === 'show' || rest[0] === 'list') {
      return { command: 'queue-show' }
    }
    const sub = rest[0]
    const selector = rest.slice(1).join(' ').trim()
    if (sub === 'add') {
      if (!selector) return { command: 'error', error: 'Usage: zinx queue add <track>' }
      return { command: 'queue-add', selector }
    }
    if (sub === 'next') {
      if (!selector) return { command: 'error', error: 'Usage: zinx queue next <track>' }
      return { command: 'queue-next', selector }
    }
    if (sub === 'clear') {
      return { command: 'queue-clear' }
    }
    return { command: 'error', error: `Unknown queue subcommand "${sub}". Use: add, next, clear.` }
  }
  if (cmd === 'status') {
    return { command: 'status' }
  }
  if (cmd === 'stop') {
    return { command: 'stop' }
  }
  if (cmd === 'tui') {
    return { command: 'tui', args: [] }
  }
  if (cmd === 'repl' || cmd === 'interactive') {
    return { command: 'repl' }
  }

  return { command: 'error', error: `Unknown command "${cmd}". Run "zinx --help" for usage.` }
}

function tokenizeReplLine(line) {
  const input = typeof line === 'string' ? line.trim() : ''
  if (!input) return []
  const tokens = []
  let current = ''
  let quote = null
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]
    if ((ch === '"' || ch === "'") && !quote) {
      quote = ch
      continue
    }
    if (ch === quote) {
      quote = null
      continue
    }
    if (/\s/.test(ch) && !quote) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += ch
  }
  if (current) tokens.push(current)
  return tokens
}

module.exports = {
  parseCliArgs,
  tokenizeReplLine,
}
