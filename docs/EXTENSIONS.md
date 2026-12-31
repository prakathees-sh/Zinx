# ZINX Extension Architecture (M9.4 & M9.5)

ZINX defines a strict, platform-neutral extension contract, registry, lifecycle state machine, and permission model under `src/extensions/`.

## Status & Scope

This milestone implements the **contracts, validation, registry, lifecycle state machine, permission enforcement, and persistence schema**. It does **not** include:

- An extension marketplace or remote installation pipeline.
- A full extension-management UI.
- Execution of third-party extension JavaScript/code in the Electron main process or renderer.

## Manifest Format (`manifestVersion: 1`)

Every extension is described by a plain, versioned manifest validated by `src/extensions/manifest.cjs`:

```json
{
  "manifestVersion": 1,
  "id": "zinx.example-extension",
  "name": "Example Extension",
  "version": "1.0.0",
  "description": "Concise summary of the extension.",
  "author": "Author Name",
  "apiVersion": 1,
  "zinxVersion": "^0.1.0",
  "capabilities": ["library.read"],
  "permissions": ["library:read"],
  "dependencies": [],
  "conflicts": []
}
```

### Validation Rules

- `manifestVersion`: Must equal `1`.
- `id`: Lowercase start, 2–64 characters matching `[a-z0-9._-]`, no `..`.
- `name` / `author`: Non-empty string, max 80 characters.
- `description`: Non-empty string, max 300 characters.
- `version`: Strict `MAJOR.MINOR.PATCH` semver.
- `apiVersion`: Positive integer matching the host API version (`1`).
- `zinxVersion`: Semver range (`=x.y.z`, `x.y.z`, `>=x.y.z`, `^x.y.z`, or `~x.y.z`).
- `capabilities` / `permissions`: Deduplicated arrays containing only known values. Every declared capability must have its matching permission explicitly declared in `permissions`.
- `dependencies` / `conflicts`: Optional arrays of valid extension IDs; self-references and overlapping dependency/conflict IDs are rejected.
- Unknown fields are rejected.

## Supported Capabilities & Permissions

| Capability | Required Permission | Purpose |
| --- | --- | --- |
| `library.read` | `library:read` | Read-only access to tracks, albums, and artists |
| `playback.read` | `playback:read` | Read-only access to playback state |
| `playback.control` | `playback:control` | Play, pause, next, previous, and validated seek |
| `ui.theme` | `ui:theme` | Contribute validated theme presets |
| `storage.scoped` | `storage:scoped` | Per-extension scoped key-value storage |
| `diagnostics.emit` | `diagnostics:emit` | Emit structured diagnostic events |

No unrestricted Node, Electron, filesystem, shell, network, or arbitrary IPC capabilities exist.

## Registry (`src/extensions/registry.cjs`)

`ExtensionRegistry` is the centralized, in-memory store for validated manifests:

- `register(manifest)`: Validates manifest and host compatibility, rejects duplicate IDs, and stores a frozen copy.
- `get(id)` / `has(id)` / `list()` / `remove(id)`: Stable ID-based lookup, enumeration, and removal.
- `validateRelations(manifest)`: Detects missing dependencies and bidirectional conflicts.

## Lifecycle State Machine (`src/extensions/lifecycle.cjs`)

Valid states: `discovered`, `installed`, `enabled`, `disabled`, `failed`, `uninstalled`.

| Action | Allowed From | Target State | Notes |
| --- | --- | --- | --- |
| `install` | `discovered`, `uninstalled`, `failed` | `installed` | Checks compatibility, dependencies, and conflicts; transitions to `failed` on error |
| `enable` | `installed`, `disabled` | `enabled` | Re-checks compatibility and relations; runs cleanup hook and transitions to `failed` if `onEnable` throws |
| `disable` | `enabled`, `failed` | `disabled` | Always runs cleanup and settles in `disabled` |
| `uninstall` | `installed`, `disabled`, `failed` | `uninstalled` | Revokes all granted permissions and runs cleanup; must `disable` before uninstalling an `enabled` extension |

All other transitions throw an error.

## Permission Model (`src/extensions/permissions.cjs`)

- Permissions use a strict frozen vocabulary matching the declared capabilities 1:1.
- Extensions must declare every permission they may request in their manifest.
- Permissions are **never** implicitly granted on discovery, install, or state migration.
- `grantPermissions(id, list)` rejects unknown permissions and any permission not declared in the manifest.
- `revokePermissions(id, list)` removes granted permissions immediately.
- `assertCapabilityAuthorized(record, capability)` is enforced at the **host API boundary** (`src/extensions/hostApi.cjs`), checking that the extension is `enabled`, declares the capability, and has the required permission explicitly granted before invoking any host adapter callback.

## Persistence & Migration (`src/extensions/stateStorage.cjs`)

Extension state is stored under `preferences.extensions` in Store v2 (schema `version: 1`):

- Only validated extension records (`id`, `version`, `state`, `declaredPermissions`, `grantedPermissions`, `lastError`) are accepted by `desktop/store.cjs` and `desktop/security.cjs`.
- On migration from unversioned/v0 payloads or incompatible versions, `grantedPermissions` is reset to `[]` and legacy `enabled` records are forced to `disabled` so permissions are never silently granted.
- Unknown extensions restored from disk are kept disabled with no granted permissions.
- Corrupted entries are dropped safely without breaking unrelated Store v2 data.

## Management UI (M9.6)

ZINX provides an **Extensions** tab inside the Settings popover (`src/ui/components/AppearancePopover.tsx` → `src/ui/components/ExtensionsSection.tsx`, backed by `src/ui/hooks/useExtensions.ts`):

- **Installed extensions list**: Displays name, ID, version, description, lifecycle state badge (`Discovered`, `Installed`, `Enabled`, `Disabled`, `Failed`, `Uninstalled`), compatibility status, capability/permission counts, and failure messages.
- **Manifest installation workflow**: Expand **Install manifest**, paste a JSON manifest, and click **Validate & install**. Invalid JSON or malformed/incompatible manifests are rejected with an inline alert (`role="alert"`) and never registered or executed.
- **Extension details view**: Shows author, API version, ZINX version range, dependencies, conflicts, declared vs. granted permissions, diagnostics (`lastError`), and available lifecycle actions.
- **Lifecycle controls**: Respects all `ExtensionLifecycleManager` transition rules. Incompatible extensions cannot be enabled. Uninstalling requires an explicit two-step confirmation (**Uninstall** → **Confirm uninstall** / **Cancel**) and revokes all granted permissions.
- **Permission approval**: Lists only declared permissions as accessible switches (`role="switch"`). Permissions are **never** automatically granted, and undeclared permissions cannot be granted.

## Security Boundaries & Current Limitations

- **Electron isolation preserved**: Renderer remains `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- **No third-party code execution**: ZINX does not use `eval`, `new Function`, arbitrary dynamic `import()`, or load extension code in the Electron main process.
- **No claimed sandbox**: Because no isolated execution runtime (e.g. hardened worker/VM/process sandbox) has been implemented yet, ZINX does **not** claim to sandbox third-party extension code. Host API enforcement currently protects host adapter calls made through `createExtensionHostApi`.
- **Narrowly scoped IPC validation**: `desktop/preload.cjs` and `desktop/main.cjs` expose only `extensions:get-state`, `extensions:revoke-permissions`, and `extensions:uninstall`, each guarded by trusted-sender checks and `desktop/security.cjs` validators (`validateExtensionIdArgs`, `validateExtensionPermissionArgs`, and `validateExtensionState` via `preferences:save`).
