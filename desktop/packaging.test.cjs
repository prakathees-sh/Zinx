const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const ROOT = path.join(__dirname, '..')

test('M7.5/M7.6: vite config uses relative base path and dist/index.html loads relative assets with strict production CSP', () => {
  const viteConfig = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8')
  assert.match(viteConfig, /base:\s*['"]\.\/['"]/)

  const distIndexPath = path.join(ROOT, 'dist/index.html')
  if (fs.existsSync(distIndexPath)) {
    const html = fs.readFileSync(distIndexPath, 'utf8')
    assert.doesNotMatch(html, /(?:src|href)="\/assets\//)
    assert.match(html, /(?:src|href)="\.\/assets\//)
    assert.match(html, /Content-Security-Policy/)
    assert.doesNotMatch(html, /127\.0\.0\.1:5173/)
    assert.doesNotMatch(html, /unsafe-eval/)
  }
})

test('M7.5/M7.6: electron-builder.yml configures Linux and Windows x64 targets safely and excludes dev/test files', () => {
  const config = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8')
  assert.match(config, /appId:\s*com\.zinx\.player/)
  assert.match(config, /productName:\s*ZINX/)
  assert.match(config, /asar:\s*true/)

  // Linux targets
  assert.match(config, /target:\s*AppImage/)
  assert.match(config, /target:\s*deb/)
  assert.match(config, /StartupWMClass:\s*zinx/)
  assert.match(config, /category:\s*Audio;Music;Player;/)

  // Windows targets
  assert.match(config, /target:\s*nsis/)
  assert.match(config, /target:\s*portable/)
  assert.match(config, /deleteAppDataOnUninstall:\s*false/)

  // Exclusions
  assert.match(config, /"!\*\*\/\*\.test\.cjs"/)
  assert.match(config, /"!\.env\*"/)
  assert.match(config, /"!docs\/\*\*"/)
  assert.match(config, /"!scripts\/\*\*"/)
})

test('M7.5/M7.6: application icon is a valid 256x256 PNG and package.json exposes packaging scripts', () => {
  const iconPath = path.join(ROOT, 'build/icon.png')
  assert.equal(fs.existsSync(iconPath), true)
  const buf = fs.readFileSync(iconPath)
  // PNG signature
  assert.deepEqual([...buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  assert.equal(width, 256)
  assert.equal(height, 256)

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  assert.equal(typeof pkg.scripts['package:linux'], 'string')
  assert.equal(typeof pkg.scripts['package:windows'], 'string')
  assert.equal(typeof pkg.scripts['package:dir'], 'string')
  assert.equal(pkg.main, 'desktop/main.cjs')
  assert.ok(pkg.author)
})

test('M7.5/M7.6: Electron main process preserves security boundaries and production file loading', () => {
  const mainSource = fs.readFileSync(path.join(ROOT, 'desktop/main.cjs'), 'utf8')
  assert.match(mainSource, /contextIsolation:\s*true/)
  assert.match(mainSource, /nodeIntegration:\s*false/)
  assert.match(mainSource, /sandbox:\s*true/)
  assert.match(mainSource, /path\.join\(__dirname,\s*'\.\.\/dist\/index\.html'\)/)
  assert.match(mainSource, /app\.getPath\('userData'\)/)
})
