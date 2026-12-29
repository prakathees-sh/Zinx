const path = require('node:path')

function containsPath(directory, candidate) {
  const relative = path.relative(directory, candidate)
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}

function projectFolderStatuses(roots, counters) {
  return roots.map((root) => {
    if (counters.failedRoots.includes(root)) return { path: root, status: 'inaccessible' }
    const hasInaccessibleSubfolder = counters.inaccessibleFolders.some((folder) => containsPath(root, folder))
    return { path: root, status: hasInaccessibleSubfolder ? 'partial' : 'available' }
  })
}

module.exports = { projectFolderStatuses }
