/* global module */
const {
  assertMusicSource,
  assertSourceEntities,
  assertSourceTracks,
  createMusicSourceError,
} = module.require('./contract.cjs')

const DEFAULT_LOCAL_SOURCE_ID = 'local-library'
const DEFAULT_LOCAL_SOURCE_NAME = 'Local Library'

function createLocalMusicSource(options = {}) {
  const {
    id = DEFAULT_LOCAL_SOURCE_ID,
    name = DEFAULT_LOCAL_SOURCE_NAME,
    initialStatus = 'loading',
    getTracks,
    getAlbums,
    getArtists,
    getPlaylists,
    searchTracks,
  } = options

  if (typeof getTracks !== 'function') {
    throw new TypeError('Local music source requires a getTracks function')
  }

  const capabilities = Object.freeze({
    browse: Object.freeze({
      tracks: true,
      albums: typeof getAlbums === 'function',
      artists: typeof getArtists === 'function',
      playlists: typeof getPlaylists === 'function',
    }),
    canSearch: typeof searchTracks === 'function',
  })

  const availability = initialStatus === 'failed'
    ? Object.freeze({ status: 'failed', error: createMusicSourceError('unavailable', true) })
    : Object.freeze({ status: initialStatus })

  const source = {
    id,
    name,
    kind: 'local',
    capabilities,
    availability,
    async listTracks() {
      try {
        const tracks = await getTracks()
        return assertSourceTracks(source, tracks)
      } catch (error) {
        if (error instanceof TypeError) throw error
        throw createMusicSourceError('unavailable', true)
      }
    },
  }

  if (typeof getAlbums === 'function') {
    source.listAlbums = async () => {
      try {
        const albums = await getAlbums()
        return assertSourceEntities(source, 'album', albums)
      } catch (error) {
        if (error instanceof TypeError) throw error
        throw createMusicSourceError('unavailable', true)
      }
    }
  }

  if (typeof getArtists === 'function') {
    source.listArtists = async () => {
      try {
        const artists = await getArtists()
        return assertSourceEntities(source, 'artist', artists)
      } catch (error) {
        if (error instanceof TypeError) throw error
        throw createMusicSourceError('unavailable', true)
      }
    }
  }

  if (typeof getPlaylists === 'function') {
    source.listPlaylists = async () => {
      try {
        const playlists = await getPlaylists()
        return assertSourceEntities(source, 'playlist', playlists)
      } catch (error) {
        if (error instanceof TypeError) throw error
        throw createMusicSourceError('unavailable', true)
      }
    }
  }

  if (typeof searchTracks === 'function') {
    source.search = async (query) => {
      try {
        const tracks = await searchTracks(typeof query === 'string' ? query : '')
        return assertSourceTracks(source, tracks)
      } catch (error) {
        if (error instanceof TypeError) throw error
        throw createMusicSourceError('unavailable', true)
      }
    }
  }

  return assertMusicSource(source)
}

module.exports = {
  DEFAULT_LOCAL_SOURCE_ID,
  DEFAULT_LOCAL_SOURCE_NAME,
  createLocalMusicSource,
}
