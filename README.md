# ZINX

ZINX is a local-first desktop music player built with React, TypeScript, Vite, and Electron. It scans only folders selected by the user and plays audio from those folders. The charcoal and silver interface uses lightweight, artwork-driven accents.

## Requirements

- Node.js 20 or newer
- npm

## Run ZINX

```sh
npm install
npm run dev
```

`npm run dev` runs the browser-only development preview with mock tracks. To use local folders and real playback, launch the Electron shell with the Vite renderer:

```sh
npm run dev:desktop
```

To build the renderer and type-check the project:

```sh
npm run build
```

To lint the source:

```sh
npm run lint
```

To open Electron against the last production build, run `npm run desktop` after `npm run build`.

In the desktop app, open **Your Library** and choose **Add folder**. Select one or more music folders; ZINX scans those folders and their subfolders for MP3, WAV, FLAC, OGG, and M4A files. Select a track to play it. Use **Rescan folders** after changing files in an imported folder. ZINX remembers selected folders, track metadata, volume, repeat and shuffle choices, and the paused track position locally in Electron's application data directory.

## Architecture

- `src/ui` contains the React shell and reusable interface styling.
- `src/player` contains the HTML audio playback engine and playback state contracts.
- `src/library` defines tracks, albums, artists, playlists, and the desktop bridge contract.
- `src/music-sources` defines a provider boundary for authorized services and local music.
- `src/storage` defines the persistence adapter contract.
- `desktop` contains the Electron main process and preload bridge. Folder scanning and metadata extraction stay in the main process; the renderer runs with context isolation, sandboxing, and Node integration disabled.

Library data and preferences are stored locally. ZINX does not use accounts, payments, a cloud database, streaming providers, or external music APIs.

## Milestones

- **M0 — Project Foundation:** project setup, responsive shell, design tokens, domain contracts, and desktop entry point.
- **M1 — Visual Interface:** Home, Search, and Your Library views; typed mock music data; interactive player controls; a toggleable Now Playing panel; and artwork-driven accent colors.
- **M2 — Local Library & Playback Core:** selected-folder discovery, metadata and embedded artwork, local persistence, and real playback controls.

M1 mock tracks remain available in the browser-only development preview. Electron uses the imported local library.
