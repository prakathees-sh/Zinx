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

## M10.4 — Playback Integration & Queue Handoff (`src/streaming/playback.cjs` / `.d.cts`)

- `createProviderPlaybackCoordinator(options)` integrates ZINX's existing queue system (`src/library/queue.cjs`), local playback adapter, M10.1 playback handoff contract, and M10.5 authentication snapshots.
- Supports all three M10.1 handoff modes: `official-embed`, `external-app`, and `licensed-stream`.
- Preserves source-qualified track identity across search → selection → queue → playback.
- Enforces provider capabilities (`playbackHandoff`), region availability, and authentication before requesting playback.
- Exposes playback controls (`play`, `pause`, `seek`, `stop`) only when explicitly permitted by the provider's handoff response.
- Prevents duplicate sessions and stale callbacks via monotonic `sessionId` and `AbortController`.
- Delegates local tracks directly to `localPlayback` without altering existing local audio playback behavior.

## M10.5 — Provider Authentication & Account States (`src/streaming/auth.cjs` / `.d.cts`)

- Defines provider-neutral authentication adapter (`assertAuthAdapter`) and credential storage (`assertCredentialStorageAdapter`) contracts.
- Supports `disconnected`, `connecting`, `connected`, `refreshing`, `expired`, `revoked`, and `failed` states.
- `createInMemoryCredentialStorage()` provides an honest ephemeral fallback (`isPersistent: false`, `isEncrypted: false`) without inventing OS secure-storage guarantees.
- `createAuthLifecycleManager(options)` isolates per-provider auth state, guards against stale async callbacks, validates required scopes, handles expiry/refresh/revocation, and always emits frozen renderer-safe snapshots via `createProviderAccountSnapshot` (mapped to M10.1 via `toContractAuthSnapshot`).
- `redactSecrets` recursively redacts sensitive credential fields before logging or diagnostics.

## M10.6 — Error Handling, Availability & Resilience (`src/streaming/resilience.cjs` / `.d.cts`)

- Normalized provider error contract (`createNormalizedProviderError`, `normalizeProviderError`) covering `network`, `timeout`, `authentication`, `authorization`, `rate-limited`, `unavailable`, `unsupported-region`, `unsupported-capability`, `invalid-response`, `cancelled`, and `internal`.
- Safe diagnostic context sanitization strips secrets, tokens, cookies, and authorization headers via `redactSecrets`.
- Bounded retry policy (`executeWithRetry`, `computeRetryDelayMs`) with configurable limits, exponential backoff, jitter, `Retry-After` parsing (`parseRetryAfterMs`), per-attempt timeout, and cancellation-aware waiting. Permanent errors (`authentication`, `authorization`, `invalid-response`, `unsupported-capability`, `unsupported-region`, `cancelled`, `internal`) are never retried automatically.
- Per-provider circuit breakers (`createCircuitBreaker`) implementing `closed`, `open`, and `half-open` transitions with isolated failure accounting to prevent retry storms.
- `createProviderResilienceManager` tracks `available`, `degraded`, `unavailable`, and `recovering` availability states per provider, guards against stale async responses using generation counters, and exposes renderer-safe diagnostic snapshots (`getDiagnosticSnapshot`).

## M10.7 — Integration Testing & Security Validation

- Cross-module integration and security tests live under `desktop/streaming-integration.test.cjs`, complementing `streaming-contracts.test.cjs`, `streaming-search.test.cjs`, `streaming-metadata.test.cjs`, `streaming-playback.test.cjs`, and `streaming-auth.test.cjs`.
- Tests use fake clocks, controlled promises, and injected timers with zero real network calls or provider accounts.
- Enforces platform-neutral boundaries (no `node:`, `electron`, `eval`, or `new Function` under `src/streaming/`), credential redaction, renderer-safe JSON serialization, and unchanged Electron IPC boundaries.

## M10.8 — Official Provider Adapters (`src/streaming/adapters/`)

All provider-specific endpoints and payload mappers are isolated under `src/streaming/adapters/` and integrate directly with `StreamingProviderRegistry`, `createSearchCoordinator`, `createMetadataCache`, `createProviderPlaybackCoordinator`, `createAuthLifecycleManager`, and `createProviderResilienceManager`.

| Provider | Module | Official API | Auth Required | Permitted Playback Handoff | Status |
| --- | --- | --- | --- | --- | --- |
| **Audius** | `src/streaming/adapters/audius.cjs` | `https://api.audius.co/v1/tracks/search` & `/v1/tracks/{id}/stream` | None for public read/search (optional `apiKey` for higher rate limits) | `external-app` (`https://audius.co/...`), `licensed-stream` | Implemented adapter (tested with mocked responses; live playback unverified) |
| **Deezer** | `src/streaming/adapters/deezer.cjs` | `https://api.deezer.com/search` | None for public catalog search | `external-app` (`https://www.deezer.com/track/{id}`), `official-embed` (`https://widget.deezer.com/widget/dark/track/{id}`); full-track streaming explicitly rejected without Deezer SDK + OAuth | Implemented adapter (tested with mocked responses; live playback unverified) |
| **Spotify** | `src/streaming/adapters/spotify.cjs` | `https://api.spotify.com/v1/search` | OAuth Bearer token (`getAccessToken` injected outside renderer) | `official-embed`, `external-app`, `licensed-stream` (Web Playback SDK URI handoff requiring Premium + `streaming`, `user-read-private`, `user-modify-playback-state` scopes) | Implemented adapter (requires developer app credentials & user OAuth; live playback unverified) |

## Current Limitations

- All M10.1–M10.8 modules remain platform-neutral and avoid scraping, DRM bypass, ad/subscription circumvention, or credential exposure to the renderer.
- Live playback has **not** been verified against live provider accounts.
- OAuth flows, OS keychain credential storage, live Web Playback SDK embedding, and UI wiring are not yet implemented.
- Credentials/approvals still required for live use: Spotify developer app Client ID + OAuth PKCE flow + user Premium account for Web Playback SDK; Deezer OAuth + official SDK approval for full-track playback; optional Audius API key for higher rate limits.
