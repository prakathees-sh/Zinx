# ZINX

ZINX is a personal desktop music player foundation built with React, TypeScript, Vite, and Electron. The interface uses a neutral charcoal base and a restrained silver brand treatment. It is designed to keep the renderer light for integrated graphics and modest memory systems.

## Requirements

- Node.js 20 or newer
- npm

## Setup

```sh
npm install
npm run dev
```

The browser development server runs at the local URL printed by Vite. To launch the Electron shell with the Vite renderer:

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

## Architecture

- `src/ui` contains the React shell and reusable interface styling.
- `src/player` defines playback state contracts, separate from the UI.
- `src/library` defines tracks, albums, artists, and playlists.
- `src/music-sources` defines a provider boundary for authorized services and local music.
- `src/storage` defines the persistence adapter contract.
- `desktop` contains Electron process code. The renderer runs with context isolation, sandboxing, and Node integration disabled.

M0 only establishes these contracts and a visual shell. There is no account system, payment flow, cloud database, streaming provider, local file scanner, or playback engine.

## Roadmap

- **M0 — Project Foundation:** project setup, responsive shell, design tokens, domain contracts, and desktop entry point.
- **M1 — Local Library:** authorized folder selection, local audio discovery, and library browsing.
- **M2 — Playback Core:** local playback controls, queue behavior, and playback state integration.
- **M3 — Library Experience:** search, sorting, playlists, and collection management.
- **M4 — Artwork Themes:** artwork color extraction and accessible dynamic accent colors.
- **M5 — Listening Details:** metadata, lyrics-ready presentation, and richer now-playing views.
- **M6 — Desktop Polish:** platform-specific integration, keyboard support, and packaging for Linux and Windows.
- **M7 — Quality and Release:** performance tuning, accessibility review, regression coverage, and release readiness.

The roadmap is directional; future milestones are not implemented in M0.
