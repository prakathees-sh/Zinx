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

The app remains local-first: there is no account system, payment flow, cloud database, streaming provider, local file scanner, or playback engine.

## Milestones

- **M0 — Project Foundation:** project setup, responsive shell, design tokens, domain contracts, and desktop entry point.
- **M1 — Visual Interface:** Home, Search, and Your Library views; typed mock music data; interactive player controls; a toggleable Now Playing panel; and artwork-driven accent colors.
- **M2 — Playback Core:** local audio playback, queue behavior, and playback state integration.

M1 uses local mock data and generated CSS artwork. It does not scan local files or play audio; those belong to M2.
