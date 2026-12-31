# ZINX Packaging & Distribution

ZINX uses [`electron-builder`](https://www.electron.build/) as its single packaging framework, configured in `electron-builder.yml`.

## Prerequisites

Install `electron-builder` when building distributables:

```bash
npm install --save-dev electron-builder
```

## Production Renderer Base Path

`vite.config.ts` sets `base: './'` so packaged Electron builds load assets via relative `./assets/...` paths from `file://.../app.asar/dist/index.html` instead of failing on root-absolute `/assets/...` paths.

## Linux Distribution (x64)

Build targets configured in `electron-builder.yml`:
- **AppImage** (`release/ZINX-<version>.AppImage`) — recommended for Arch Linux and cross-distro portability.
- **Debian package** (`.deb`) — for Debian/Ubuntu derivatives (requires `dpkg-deb` or electron-builder's bundled `fpm`).

```bash
npm run package:linux
```

### Arch Linux Notes
- Run the AppImage directly (`chmod +x ZINX-*.AppImage && ./ZINX-*.AppImage`). On Arch Linux, ensure `fuse2` is installed if FUSE2 mounting is needed, or pass `--appimage-extract-and-run`.
- Runtime audio uses Chromium's audio stack (PipeWire / PulseAudio / ALSA).
- Desktop entry metadata (`Name=ZINX`, `Categories=Audio;Music;Player;`, `StartupWMClass=zinx`) and `build/icon.png` (256×256) are bundled automatically.
- User data lives outside the installation directory at `~/.config/zinx/` (`zinx-library.json` and `artwork/`). Uninstalling or replacing the AppImage/package never deletes user music or library data.

## Windows Distribution (x64)

Build targets configured in `electron-builder.yml`:
- **NSIS installer** (`oneClick: false`, user-selectable install dir, `deleteAppDataOnUninstall: false`).
- **Portable executable** (`release/ZINX-<version>-portable-x64.exe`).

```bash
npm run package:windows
```

> **Note:** Building Windows NSIS/portable installers from Linux requires `wine` + `nsis` or a Windows CI runner (`windows-latest`). Verify Windows builds in CI before shipping releases.

- User data lives at `%APPDATA%\zinx\` (`zinx-library.json` and `artwork/`). Uninstalling does **not** remove user music or library metadata.

## Security Guarantees

Packaged builds preserve all Electron hardening in `desktop/main.cjs` and `desktop/security.cjs`:
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`
- Production CSP strictly forbids `unsafe-inline` scripts, `unsafe-eval`, and dev server origins
- Custom `zinx-audio://` and `zinx-art://` protocols validate strict 40-char hex IDs and confine `realpath` targets
- `electron-builder.yml` excludes `**/*.test.cjs`, `.env*`, `docs/**`, `scripts/**`, and `cli/**` from the desktop ASAR bundle
