/* global module */
const { getTrackIdentityKey } = module.require('./rendererIdentity.cjs')

function deduplicateTracksByIdentity(tracks) {
  const seen = new Set()
  const result = []
  for (const track of Array.isArray(tracks) ? tracks : []) {
    if (!track || typeof track !== 'object') continue
    const key = getTrackIdentityKey(track)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(track)
  }
  return result
}

function createEmptyQueue() {
  return {
    items: [],
    currentIndex: -1,
    context: null,
    generation: 0,
  }
}

function setQueue(tracks, options = {}, previousGeneration = 0) {
  const items = deduplicateTracksByIdentity(tracks)
  const generation = previousGeneration + 1
  if (!items.length) {
    return {
      items: [],
      currentIndex: -1,
      context: options.context ?? null,
      generation,
    }
  }
  let currentIndex = 0
  if (typeof options.startTrackKey === 'string' && options.startTrackKey) {
    const matched = items.findIndex((track) => getTrackIdentityKey(track) === options.startTrackKey)
    if (matched >= 0) currentIndex = matched
  } else if (Number.isInteger(options.startIndex) && options.startIndex >= 0 && options.startIndex < items.length) {
    currentIndex = options.startIndex
  }
  return {
    items,
    currentIndex,
    context: options.context ?? null,
    generation,
  }
}

function appendToQueue(queue, tracksToAppend) {
  const existingKeys = new Set(queue.items.map((track) => getTrackIdentityKey(track)))
  const added = []
  for (const track of Array.isArray(tracksToAppend) ? tracksToAppend : []) {
    if (!track || typeof track !== 'object') continue
    const key = getTrackIdentityKey(track)
    if (existingKeys.has(key)) continue
    existingKeys.add(key)
    added.push(track)
  }
  if (!added.length) return queue
  const items = [...queue.items, ...added]
  const wasEmpty = queue.currentIndex === -1
  return {
    ...queue,
    items,
    currentIndex: wasEmpty ? 0 : queue.currentIndex,
    generation: wasEmpty ? queue.generation + 1 : queue.generation,
  }
}

function removeFromQueue(queue, trackKey) {
  const index = queue.items.findIndex((track) => getTrackIdentityKey(track) === trackKey)
  if (index === -1) return queue
  const items = queue.items.filter((_, itemIndex) => itemIndex !== index)
  if (!items.length) {
    return {
      items: [],
      currentIndex: -1,
      context: queue.context,
      generation: queue.generation + 1,
    }
  }
  let currentIndex = queue.currentIndex
  let generation = queue.generation
  if (index < queue.currentIndex) {
    currentIndex = queue.currentIndex - 1
  } else if (index === queue.currentIndex) {
    currentIndex = Math.min(index, items.length - 1)
    generation = queue.generation + 1
  }
  return {
    ...queue,
    items,
    currentIndex,
    generation,
  }
}

function reorderQueue(queue, fromIndex, toIndex) {
  if (
    !Number.isInteger(fromIndex)
    || !Number.isInteger(toIndex)
    || fromIndex < 0
    || toIndex < 0
    || fromIndex >= queue.items.length
    || toIndex >= queue.items.length
    || fromIndex === toIndex
  ) {
    return queue
  }
  const items = [...queue.items]
  const [moved] = items.splice(fromIndex, 1)
  items.splice(toIndex, 0, moved)

  let currentIndex = queue.currentIndex
  if (queue.currentIndex === fromIndex) {
    currentIndex = toIndex
  } else if (fromIndex < queue.currentIndex && toIndex >= queue.currentIndex) {
    currentIndex = queue.currentIndex - 1
  } else if (fromIndex > queue.currentIndex && toIndex <= queue.currentIndex) {
    currentIndex = queue.currentIndex + 1
  }
  return {
    ...queue,
    items,
    currentIndex,
  }
}

function insertNextInQueue(queue, tracksToInsert) {
  const candidates = deduplicateTracksByIdentity(tracksToInsert)
  if (!candidates.length) return queue

  if (!queue || !queue.items.length || queue.currentIndex < 0) {
    return {
      items: candidates,
      currentIndex: 0,
      context: queue?.context ?? { type: 'queue', label: 'Queue' },
      generation: (queue?.generation ?? 0) + 1,
    }
  }

  const currentTrack = queue.items[queue.currentIndex]
  const currentKey = currentTrack ? getTrackIdentityKey(currentTrack) : null
  const insertItems = candidates.filter((track) => getTrackIdentityKey(track) !== currentKey)
  if (!insertItems.length) return queue

  const insertKeySet = new Set(insertItems.map((track) => getTrackIdentityKey(track)))
  const beforeAndCurrent = queue.items.slice(0, queue.currentIndex + 1)
  const beforeKeySet = new Set(beforeAndCurrent.map((track) => getTrackIdentityKey(track)))
  const filteredInsert = insertItems.filter((track) => !beforeKeySet.has(getTrackIdentityKey(track)))
  if (!filteredInsert.length) return queue

  const remainingUpcoming = queue.items
    .slice(queue.currentIndex + 1)
    .filter((track) => !insertKeySet.has(getTrackIdentityKey(track)))

  const items = [...beforeAndCurrent, ...filteredInsert, ...remainingUpcoming]
  return {
    ...queue,
    items,
    generation: queue.generation + 1,
  }
}

function clearUpcomingQueue(queue) {
  if (!queue || queue.currentIndex < 0 || !queue.items.length) {
    return clearQueue(queue)
  }
  const items = queue.items.slice(0, queue.currentIndex + 1)
  if (items.length === queue.items.length) return queue
  return {
    ...queue,
    items,
    generation: queue.generation + 1,
  }
}

function clearQueue(queue) {
  return {
    items: [],
    currentIndex: -1,
    context: null,
    generation: (queue?.generation ?? 0) + 1,
  }
}

function getCurrentTrack(queue) {
  if (!queue || queue.currentIndex < 0 || queue.currentIndex >= queue.items.length) return null
  return queue.items[queue.currentIndex]
}

function getUpcomingTracks(queue) {
  if (!queue || queue.currentIndex < 0 || queue.currentIndex >= queue.items.length - 1) return []
  return queue.items.slice(queue.currentIndex + 1)
}

function getNextTrack(queue, options = {}) {
  if (!queue || !queue.items.length || queue.currentIndex < 0) return null
  const repeat = options.repeat ?? 0
  const shuffle = Boolean(options.shuffle)
  if (repeat === 2 && !options.ignoreRepeatOne) {
    return { index: queue.currentIndex, track: queue.items[queue.currentIndex] }
  }
  if (shuffle && queue.items.length > 1) {
    const playedSet = options.playedKeys instanceof Set
      ? options.playedKeys
      : Array.isArray(options.playedKeys)
        ? new Set(options.playedKeys)
        : null

    let candidateIndices = []
    for (let index = 0; index < queue.items.length; index += 1) {
      if (index === queue.currentIndex) continue
      if (playedSet && playedSet.has(getTrackIdentityKey(queue.items[index]))) continue
      candidateIndices.push(index)
    }

    if (!candidateIndices.length) {
      if (repeat === 1 || (repeat === 2 && options.ignoreRepeatOne)) {
        for (let index = 0; index < queue.items.length; index += 1) {
          if (index !== queue.currentIndex) candidateIndices.push(index)
        }
      } else {
        return null
      }
    }

    const pick = typeof options.randomIndex === 'function'
      ? Math.floor(Math.max(0, Math.min(candidateIndices.length - 1, options.randomIndex(candidateIndices.length))))
      : Math.floor(Math.random() * candidateIndices.length)
    const nextIndex = candidateIndices[pick]
    return { index: nextIndex, track: queue.items[nextIndex] }
  }
  if (queue.currentIndex + 1 < queue.items.length) {
    const nextIndex = queue.currentIndex + 1
    return { index: nextIndex, track: queue.items[nextIndex] }
  }
  if (repeat === 1 || (repeat === 2 && options.ignoreRepeatOne)) {
    return { index: 0, track: queue.items[0] }
  }
  return null
}

function getPreviousTrack(queue, options = {}) {
  if (!queue || !queue.items.length || queue.currentIndex < 0) return null
  const repeat = options.repeat ?? 0
  if (repeat === 2 && !options.ignoreRepeatOne) {
    return { index: queue.currentIndex, track: queue.items[queue.currentIndex] }
  }
  if (queue.currentIndex - 1 >= 0) {
    const prevIndex = queue.currentIndex - 1
    return { index: prevIndex, track: queue.items[prevIndex] }
  }
  if (repeat === 1 || (repeat === 2 && options.ignoreRepeatOne)) {
    const lastIndex = queue.items.length - 1
    return { index: lastIndex, track: queue.items[lastIndex] }
  }
  return null
}

function selectQueueIndex(queue, index) {
  if (!Number.isInteger(index) || index < 0 || index >= queue.items.length) return queue
  return {
    ...queue,
    currentIndex: index,
    generation: queue.generation + 1,
  }
}

function selectQueueTrack(queue, trackKey) {
  const index = queue.items.findIndex((track) => getTrackIdentityKey(track) === trackKey)
  if (index === -1) return queue
  return selectQueueIndex(queue, index)
}

function reconcileQueueWithLibrary(queue, availableTracks) {
  const availableByKey = new Map()
  for (const track of Array.isArray(availableTracks) ? availableTracks : []) {
    availableByKey.set(getTrackIdentityKey(track), track)
  }
  const currentKey = getCurrentTrack(queue) ? getTrackIdentityKey(getCurrentTrack(queue)) : null
  const items = []
  let removedBeforeCurrent = 0
  let currentStillExists = false
  for (let index = 0; index < queue.items.length; index += 1) {
    const key = getTrackIdentityKey(queue.items[index])
    const fresh = availableByKey.get(key)
    if (fresh) {
      if (key === currentKey) currentStillExists = true
      items.push(fresh)
    } else if (index < queue.currentIndex) {
      removedBeforeCurrent += 1
    }
  }
  if (!items.length) {
    return {
      items: [],
      currentIndex: -1,
      context: queue.context,
      generation: queue.generation + (queue.items.length ? 1 : 0),
    }
  }
  if (currentStillExists) {
    const nextIndex = items.findIndex((track) => getTrackIdentityKey(track) === currentKey)
    return {
      ...queue,
      items,
      currentIndex: nextIndex,
    }
  }
  const nextIndex = Math.min(Math.max(0, queue.currentIndex - removedBeforeCurrent), items.length - 1)
  return {
    ...queue,
    items,
    currentIndex: nextIndex,
    generation: queue.generation + 1,
  }
}

function isCurrentPlaybackGeneration(queue, generation) {
  return queue.generation === generation
}

module.exports = {
  appendToQueue,
  clearQueue,
  clearUpcomingQueue,
  createEmptyQueue,
  getCurrentTrack,
  getNextTrack,
  getPreviousTrack,
  getUpcomingTracks,
  insertNextInQueue,
  isCurrentPlaybackGeneration,
  reconcileQueueWithLibrary,
  removeFromQueue,
  reorderQueue,
  selectQueueIndex,
  selectQueueTrack,
  setQueue,
}
