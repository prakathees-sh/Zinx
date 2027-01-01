/* global Buffer, URL, clearTimeout, setTimeout */
const crypto = module.require('node:crypto')
const http = module.require('node:http')

function base64url(buffer) {
  return Buffer.from(buffer).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function createPkcePair(randomBytes = crypto.randomBytes) {
  const verifier = base64url(randomBytes(32))
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest())
  return Object.freeze({ verifier, challenge, method: 'S256' })
}

function constantTimeEqual(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  const a = Buffer.from(left)
  const b = Buffer.from(right)
  return a.length === b.length && crypto.timingSafeEqual(a, b)
}

function readSingleParam(params, key) {
  const values = params.getAll(key)
  if (values.length !== 1) return null
  const value = values[0]
  if (!value || value.length > 4096) return null
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 32 || code === 127) return null
  }
  return value
}

function validateOAuthCallback(rawUrl, expected) {
  let parsed
  try { parsed = new URL(rawUrl, expected.redirectUri) } catch { return { ok: false, error: 'malformed-callback' } }
  const redirect = new URL(expected.redirectUri)
  if (parsed.origin !== redirect.origin || parsed.pathname !== redirect.pathname || parsed.hash) return { ok: false, error: 'malformed-callback' }
  const state = readSingleParam(parsed.searchParams, 'state')
  if (!constantTimeEqual(state, expected.state)) return { ok: false, error: 'invalid-state' }
  if (parsed.searchParams.has('error')) {
    const error = readSingleParam(parsed.searchParams, 'error')
    return { ok: false, error: error === 'access_denied' ? 'cancelled' : 'authorization-failed' }
  }
  const code = readSingleParam(parsed.searchParams, 'code')
  if (!code || parsed.searchParams.has('error_description') || [...parsed.searchParams.keys()].some((key) => !['code', 'state'].includes(key))) {
    return { ok: false, error: 'malformed-callback' }
  }
  return { ok: true, code }
}

function listenForOAuthCallback(options = {}) {
  const redirect = new URL(options.redirectUri)
  if (redirect.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(redirect.hostname)) {
    throw new TypeError('OAuth redirect must use a loopback HTTP address')
  }
  if (!options.state || typeof options.state !== 'string') throw new TypeError('OAuth state is required')
  const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 180000
  let server
  let timer
  let settled = false
  let abortListener
  let resolveReady
  let rejectReady
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  const promise = new Promise((resolve, reject) => {
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (options.signal && abortListener) options.signal.removeEventListener('abort', abortListener)
      if (server?.listening) server.close()
      if (error) rejectReady(error)
      if (error) reject(error)
      else resolve(value)
    }
    server = http.createServer((request, response) => {
      if (request.method !== 'GET') {
        response.writeHead(405, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end('Method not allowed')
        return
      }
      const callback = validateOAuthCallback(request.url, options)
      response.writeHead(callback.ok ? 200 : 400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      response.end(callback.ok ? 'Authorization complete. You may return to ZINX.' : 'Authorization could not be completed. Return to ZINX.')
      if (!callback.ok) finish(Object.assign(new Error(callback.error), { code: callback.error }))
      else finish(null, callback.code)
    })
    server.on('error', (error) => { rejectReady(error); finish(error) })
    timer = setTimeout(() => finish(Object.assign(new Error('OAuth timed out'), { code: 'cancelled' })), timeoutMs)
    abortListener = () => finish(Object.assign(new Error('OAuth cancelled'), { code: 'cancelled' }))
    if (options.signal?.aborted) abortListener()
    else {
      options.signal?.addEventListener('abort', abortListener, { once: true })
      server.listen(Number(redirect.port || 80), redirect.hostname.replace(/^\[|\]$/g, ''), () => {
        resolveReady()
        if (typeof options.onReady === 'function') options.onReady(server.address())
      })
    }
  })
  return Object.freeze({ promise, ready, cancel: () => server?.close() })
}

module.exports = { createPkcePair, listenForOAuthCallback, validateOAuthCallback }
