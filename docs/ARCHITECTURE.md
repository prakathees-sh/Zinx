# ZINX Architecture

ZINX is structured in layered, testable modules with strict security and platform boundaries.

## Dependency Direction

```
Platform adapters (src/platform/electronAdapter.ts)
        ↓
Platform capability contracts (src/platform/types.ts, capabilities.cjs)
        ↓
Diagnostics & error contracts (src/diagnostics/)
        ↓
Music source runtime (src/music-sources/runtime.cjs, localSource.cjs)
        ↓  (reuses MusicSourceRegistry, MusicSourceLifecycleManager, contract.cjs)
Domain logic (src/library/*.cjs: identity, grouping, browse, navigation, queue, search)
        ↓
Renderer hooks & UI (src/ui/hooks/*, src/ui/components/*, src/ui/App.tsx)
```

## Module Responsibilities

- **`desktop/`**: Electron main process (`main.cjs`), frozen preload bridge (`preload.cjs`), sender/argument/URL/realpath validation (`security.cjs`), Store v2 atomic persistence and v1→v2 migration (`store.cjs`), local scanner (`scanner.cjs`), folder management (`folders.cjs`, `folder-status.cjs`), collection mutations (`collection.cjs`), and owned artwork cleanup (`artwork.cjs`).
- **`src/library/`**: Platform-neutral domain logic using source-qualified entity identity (`(entityType, sourceId, id)` tuple serialization via `sourceIdentity.cjs` and `rendererIdentity.cjs`). Includes grouping, browse/sort/navigation (`libraryBrowse.cjs`), search (`search.cjs`, `searchExperience.cjs`), playback lifecycle (`playbackLifecycle.cjs`), and immutable in-memory queue management (`queue.cjs`).
- **`src/music-sources/`**: Source contracts (`contract.cjs`), registry (`registry.cjs`), lifecycle state machine (`lifecycle.cjs`), local library source (`localSource.cjs`), and runtime facade (`runtime.cjs`) with monotonic version tracking to reject stale notifications.
- **`src/platform/`**: Platform-neutral capability declarations (`types.ts`, `capabilities.cjs`) and the Electron adapter (`electronAdapter.ts`) wrapping `window.zinx`. Unsupported capabilities fail explicitly with `UnsupportedPlatformCapabilityError`.
- **`src/diagnostics/`**: Structured user-safe error model (`errors.cjs`, interoperable with `MusicSourceError`) and bounded in-memory diagnostic ring buffer (`diagnostics.cjs`). Sensitive keys (`token`, `secret`, `password`, `credential`, `path`, `stack`, etc.) are stripped automatically.
- **`src/ui/`**: Thin composition root (`App.tsx`), 4 domain hooks (`useLibrary`, `useCollection`, `usePlayback`, `useNavigation`) plus `useMusicSources`, and focused view/primitive components.

## State Ownership & Persistence

- **Store v2 (persisted on disk)**: Music folders, scanned tracks, playlists, liked tracks, recently played history (capped at 50), and player preferences (volume, muted, shuffle, repeat, current track ID, position).
- **In-memory only**: Active playback queue & context (`queue.cjs`), navigation history (`libraryBrowse.cjs`), and bounded diagnostics log (`diagnostics.cjs`).

## Security Boundaries

- Electron renderer runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, and a strict production CSP.
- All IPC passes through the frozen `window.zinx` preload bridge and main-process sender/shape validation.
- Custom `zinx-audio://` and `zinx-art://` protocols validate strict URL shapes (40-char hex IDs) and confine resolved `realpath` targets inside authorized saved folders or the owned artwork directory.
