const fs = require('node:fs/promises')
const path = require('node:path')

function createEncryptedCredentialStorage({ safeStorage, filePath, filesystem = fs }) {
  if (!safeStorage || typeof safeStorage.isEncryptionAvailable !== 'function' || typeof safeStorage.encryptString !== 'function' || typeof safeStorage.decryptString !== 'function') {
    throw new TypeError('Electron safeStorage is required')
  }
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) throw new TypeError('Credential path must be absolute')
  const available = () => {
    if (!safeStorage.isEncryptionAvailable()) return false
    return typeof safeStorage.getSelectedStorageBackend !== 'function' || safeStorage.getSelectedStorageBackend() !== 'basic_text'
  }
  let operationQueue = Promise.resolve()
  function serialize(operation) {
    const next = operationQueue.then(operation, operation)
    operationQueue = next.catch(() => {})
    return next
  }
  async function read() {
    if (!available()) throw new Error('Secure credential storage is unavailable')
    try {
      const encrypted = await filesystem.readFile(filePath)
      const decoded = JSON.parse(safeStorage.decryptString(encrypted))
      return decoded && typeof decoded === 'object' && !Array.isArray(decoded) ? decoded : {}
    } catch (error) {
      if (error.code === 'ENOENT') return {}
      throw new Error('Secure credential storage could not be read')
    }
  }
  return Object.freeze({
    kind: 'electron-safeStorage',
    isPersistent: true,
    get isEncrypted() { return available() },
    get(providerId) { return serialize(async () => {
      const records = await read()
      return Object.hasOwn(records, providerId) ? records[providerId] : null
    }) },
    set(providerId, record) { return serialize(async () => {
      if (!available()) throw new Error('Secure credential storage is unavailable')
      const records = await read()
      records[providerId] = record
      await filesystem.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 })
      const tempPath = `${filePath}.${process.pid}.tmp`
      await filesystem.writeFile(tempPath, safeStorage.encryptString(JSON.stringify(records)), { mode: 0o600 })
      await filesystem.rename(tempPath, filePath)
      if (process.platform !== 'win32') await filesystem.chmod(filePath, 0o600)
    }) },
    delete(providerId) { return serialize(async () => {
      const records = await read()
      if (!Object.hasOwn(records, providerId)) return false
      delete records[providerId]
      if (Object.keys(records).length === 0) {
        await filesystem.rm(filePath, { force: true })
      } else {
        await filesystem.mkdir(path.dirname(filePath), { recursive: true, mode: 0o700 })
        const tempPath = `${filePath}.${process.pid}.tmp`
        await filesystem.writeFile(tempPath, safeStorage.encryptString(JSON.stringify(records)), { mode: 0o600 })
        await filesystem.rename(tempPath, filePath)
        if (process.platform !== 'win32') await filesystem.chmod(filePath, 0o600)
      }
      return true
    }) },
  })
}

module.exports = { createEncryptedCredentialStorage }
