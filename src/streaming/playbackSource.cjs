/* global module, URL */
const { isValidEntityId } = module.require('../library/sourceIdentity.cjs')

function isTrustedAudiusStreamUrl(track, rawUrl) {
  if (!track || track.sourceId !== 'audius' || !isValidEntityId(track.id) || typeof rawUrl !== 'string') return false
  try {
    const url = new URL(rawUrl)
    return url.protocol === 'https:' &&
      url.hostname === 'api.audius.co' &&
      !url.port &&
      !url.username &&
      !url.password &&
      url.pathname === `/v1/tracks/${encodeURIComponent(track.id)}/stream` &&
      !url.hash &&
      [...url.searchParams.keys()].length === 1 &&
      url.searchParams.get('app_name') === 'ZINX'
  } catch {
    return false
  }
}

module.exports = { isTrustedAudiusStreamUrl }
