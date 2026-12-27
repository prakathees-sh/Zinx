import { spawn } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const electronCommand = process.platform === 'win32' ? 'node_modules/.bin/electron.cmd' : 'node_modules/.bin/electron'
const server = spawn(npmCommand, ['run', 'dev', '--', '--host', '127.0.0.1'], { stdio: 'inherit' })
const serverUrl = 'http://127.0.0.1:5173'
let desktop

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) throw new Error('Vite exited before it became ready.')
    try {
      const response = await fetch(serverUrl)
      if (response.ok) return
    } catch {
      // Vite may still be starting; retry below.
    }
    await delay(250)
  }
  throw new Error('Vite did not become ready at ' + serverUrl)
}

function stop() {
  server.kill()
  desktop?.kill()
}

process.on('SIGINT', stop)
process.on('SIGTERM', stop)

try {
  await waitForServer()
  desktop = spawn(electronCommand, ['.'], {
    stdio: 'inherit',
    env: { ...process.env, ZINX_DEV_SERVER_URL: serverUrl },
  })
  desktop.on('exit', (code) => {
    server.kill()
    process.exitCode = code ?? 0
  })
  server.on('exit', (code) => {
    if (desktop && desktop.exitCode === null) desktop.kill()
    if (code && code !== 130) process.exitCode = code
  })
} catch (error) {
  stop()
  console.error(error)
  process.exitCode = 1
}
