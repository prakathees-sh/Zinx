const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const SRC_ROOT = path.join(__dirname, '../src')

function collectFiles(dir, extensions) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) results.push(...collectFiles(fullPath, extensions))
    else if (extensions.some((ext) => entry.name.endsWith(ext))) results.push(fullPath)
  }
  return results
}

test('platform-neutral modules under src/ do not import Node or Electron APIs', () => {
  const dirs = [
    path.join(SRC_ROOT, 'core'),
    path.join(SRC_ROOT, 'library'),
    path.join(SRC_ROOT, 'music-sources'),
    path.join(SRC_ROOT, 'diagnostics'),
  ]
  const files = [
    ...dirs.flatMap((dir) => collectFiles(dir, ['.cjs', '.ts'])),
    path.join(SRC_ROOT, 'platform/capabilities.cjs'),
    path.join(SRC_ROOT, 'platform/types.ts'),
    path.join(SRC_ROOT, 'player/equalizer.cjs'),
    path.join(SRC_ROOT, 'player/visualizer.cjs'),
  ]
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8')
    assert.doesNotMatch(content, /require\(['"](node:|electron)/, `Unexpected Node/Electron import in ${file}`)
    assert.doesNotMatch(content, /from\s+['"](node:|electron)/, `Unexpected Node/Electron import in ${file}`)
  }
})

test('src/ CommonJS modules have no circular dependencies', () => {
  const cjsFiles = collectFiles(SRC_ROOT, ['.cjs'])
  const graph = new Map()
  const reqPattern = /(?:module\.)?require\(\s*['"](\.[^'"]+)['"]\s*\)/g

  for (const file of cjsFiles) {
    const content = fs.readFileSync(file, 'utf8')
    const deps = []
    let match
    while ((match = reqPattern.exec(content)) !== null) {
      deps.push(path.resolve(path.dirname(file), match[1]))
    }
    graph.set(path.resolve(file), deps)
  }

  const visiting = new Set()
  const visited = new Set()

  function visit(node, stack) {
    if (visiting.has(node)) {
      assert.fail(`Circular dependency detected: ${[...stack, node].join(' -> ')}`)
    }
    if (visited.has(node)) return
    visiting.add(node)
    for (const dep of graph.get(node) ?? []) {
      visit(dep, [...stack, node])
    }
    visiting.delete(node)
    visited.add(node)
  }

  for (const node of graph.keys()) {
    visit(node, [])
  }
})
