# Streaming account setup

OAuth runs in Electron main. Provider credentials are written only to an encrypted credential file using Electron `safeStorage`. ZINX refuses account connections when the operating system does not provide an encrypted backend; it does not write plaintext tokens.

## Spotify

Create a Spotify developer app and set `ZINX_SPOTIFY_CLIENT_ID` in the environment used to launch ZINX. Register `http://127.0.0.1:43821/oauth/callback` as a redirect URI. The account flow uses Authorization Code with PKCE and the `user-read-private` scope. No client secret is used.

The local callback listener binds only to loopback. OAuth state is one-use and checked before exchanging the authorization code. Access tokens refresh through Spotify's token endpoint.

## Audius

Create an Audius developer app, set its API key as `ZINX_AUDIUS_API_KEY`, and register `http://127.0.0.1:43821/oauth/callback` as a redirect URI. The account flow requests the documented read scope, PKCE, and query response mode so the loopback listener can receive the authorization code. No client secret is used.

The API key is used by the documented authorization request and is not sent to renderer state. Audius refresh tokens are revoked on disconnect when the revocation endpoint is reachable; local encrypted credentials are deleted regardless.

## Deezer

Deezer catalog search and official external track handoff remain available. Account connection is disabled. The currently accessible official developer materials do not establish a safe public desktop flow that ZINX can implement without embedding an app secret or relying on an implicit token flow. ZINX will keep the account adapter boundary until Deezer confirms a supported public-client flow and application registration is available.

## Redirect and port

Spotify and Audius share the default loopback callback port, so connect one provider at a time. `ZINX_SPOTIFY_REDIRECT_URI` and `ZINX_AUDIUS_REDIRECT_URI` can set provider-specific callback URIs, but each must match the URI registered with that provider and the local URI must be available to ZINX. Do not place credentials in renderer environment variables or source files.
