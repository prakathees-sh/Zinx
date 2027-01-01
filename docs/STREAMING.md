# ZINX Streaming Provider Architecture (M10.1)

ZINX defines a provider-independent, platform-neutral contract under `src/streaming/` for future **official, licensed online music integrations**.

No real streaming provider is implemented in M10.1.

## Modules

- `src/streaming/contract.cjs` / `.d.cts`:
  - Strict streaming provider contract (`contractVersion: 1`, `kind: 'authorized-service'`).
  - Reuses source-qualified entity identity from `src/library/sourceIdentity.cjs` (`isValidSourceId`, `isValidEntityId`, `createSourceEntityReference`, `serializeSourceEntityReference`).
  - Reuses availability and error primitives from `src/music-sources/contract.cjs` (`toMusicSourceAdapter`).
- `src/streaming/registry.cjs` / `.d.cts`:
  - `StreamingProviderRegistry` for isolated provider adapter registration, lookup, removal, region availability checks, and adaptation into `MusicSourceRegistry`.

## Supported Capabilities

Every capability flag must match its corresponding method 1:1:

| Capability | Method |
| --- | --- |
| `browseTracks` | `listTracks` |
| `browseAlbums` | `listAlbums` |
| `browseArtists` | `listArtists` |
| `browsePlaylists` | `listPlaylists` |
| `search` | `search` |
| `playbackHandoff` | `createPlaybackHandoff` |

## Availability & Region Handling

Supported availability statuses: `loading`, `available`, `unavailable`, `failed`, and `unsupported-region`.

- `failed` and `unsupported-region` require a fixed, user-safe error object.
- `evaluateProviderRegionAvailability(provider, regionCode)` checks optional ISO-3166 alpha-2 `supportedRegions` and reports `unsupported-region` when outside supported regions.

## Authentication & Secret Safety

- `createProviderAuthSnapshot` produces a frozen, renderer-safe snapshot (`providerId`, `status`, `accountLabel`, `expiresAt`, `scopes`, `hasSession`).
- `assertNoSecrets` recursively rejects sensitive credential fields (`accessToken`, `refresh_token`, `clientSecret`, `apiKey`, `password`, `authorization`, `cookie`, `credential`, etc.) so secrets are never exposed to the renderer or logs.

## Playback Handoff Contract

- `createPlaybackHandoffRequest` validates provider availability, `playbackHandoff` capability, authentication requirement, matching `sourceId`, handoff mode (`official-embed`, `external-app`, `licensed-stream`), and non-negative `startPositionSeconds`.
- Providers **must not** return arbitrary/scraped/protected stream URLs (`getPlayableUrl`, `extractStream`, `bypassAds`, and `scrape` are explicitly rejected).

## Security & Policy Boundaries

- No website scraping, DRM/stream extraction, subscription bypass, or ad circumvention.
- No third-party provider code execution in the Electron main process.
- Only `https://` artwork URLs without embedded credentials are permitted in normalized tracks.
- Electron renderer isolation (`contextIsolation`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`) remains unchanged.

## M10.2 — Provider Discovery & Search (`src/streaming/search.cjs` / `.d.cts`)

- `searchProviders(options)` runs registered streaming provider searches concurrently alongside existing local search (`src/library/search.cjs` or a `localSource`).
- Normalizes results through M10.1 contracts (`normalizeProviderSearchResult`) and resilient metadata normalization (`normalizeProviderTrackMetadata`).
- Isolates provider failures into user-safe `StreamingError` outcomes without leaking raw exceptions or secrets.
- Handles `loading`, `empty`, `populated`, `partial`, `unavailable`, `unsupported-region`, `failed`, and `cancelled` states.
- `deduplicateTracksByIdentity(tracks)` deduplicates strictly by source-qualified identity (`[entityType, sourceId, id]`) and never merges distinct sources.
- `createSearchCoordinator(options)` manages cancellation via `AbortController` and monotonic `requestId` stale-response protection.

## M10.3 — Track Metadata, Artwork & Identity (`src/streaming/metadata.cjs` / `.d.cts`)

- Normalizes provider track, album, and artist metadata while preserving source-qualified identities throughout.
- Handles incomplete or missing metadata gracefully (`isIncomplete`, safe fallback labels).
- Validates artwork URLs (`validateArtworkUrl` / `normalizeArtworkUrl`) allowing only `https://` URLs without embedded credentials or control characters.
- `toTrackDisplayMetadata` converts normalized provider tracks into ZINX's existing `Track` display shape without merging cross-source tracks.
- `createMetadataCache(options)` provides bounded LRU + TTL caching keyed strictly by `identityKey`, supports provider-scoped invalidation (`invalidateProvider`, `notifyProviderUpdated`) and global clearing (`invalidateAll`), and reuses `createArtworkAccentCache` / `resolveArtworkAccent` from `src/ui/utils/artworkAccent.cjs`.

## Current Limitations

- Contracts, registry, `MusicSource` adapter bridge, concurrent discovery/search coordinator, metadata normalization, and caching only; no live streaming provider, OAuth flow, or UI wiring is implemented yet.
