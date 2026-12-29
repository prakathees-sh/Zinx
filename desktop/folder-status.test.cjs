const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { projectFolderStatuses } = require('./folder-status.cjs')

test('projects available, partial, and inaccessible root status without persisting it', () => {
  const available = path.resolve('/music/available')
  const partial = path.resolve('/music/partial')
  const failed = path.resolve('/music/offline')
  const counters = {
    failedRoots: [failed],
    inaccessibleFolders: [path.join(partial, 'unreadable-subfolder')],
  }
  assert.deepEqual(projectFolderStatuses([available, partial, failed], counters), [
    { path: available, status: 'available' },
    { path: partial, status: 'partial' },
    { path: failed, status: 'inaccessible' },
  ])
})

test('does not mark a root partial for an inaccessible sibling path', () => {
  const root = path.resolve('/music/root')
  const sibling = path.resolve('/music/root-other/private')
  assert.deepEqual(projectFolderStatuses([root], { failedRoots: [], inaccessibleFolders: [sibling] }), [
    { path: root, status: 'available' },
  ])
})
