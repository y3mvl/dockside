# Dockside — Technical Specification

**Version** 1.0 · **Date** 6 December 2026 · **Status** implemented, not yet validated against a real daemon on the development Mac · **Audience** maintainers, reviewers, and anyone extending the app.

## 1. Scope

Dockside is a browser UI for **one** Docker Engine at a time. It talks to the daemon directly over the Docker Engine API (Unix socket or TCP) and replaces the small set of `docker` commands used most often: listing and controlling containers, reading logs, inspecting, pulling and running images, listing networks and volumes, measuring disk usage, and pruning unused resources.

The application is self-contained: a SvelteKit front end, SvelteKit server endpoints, and a thin Docker HTTP client. There is no database, no background worker, no queue, no Docker CLI invocation, and no third-party service.

### 1.1 Goals

| ID | Goal |
| --- | --- |
| G1 | Read and control a local Docker Engine without the CLI. |
| G2 | Stream logs live instead of polling, and stream pull progress per layer. |
| G3 | Make destructive operations explicit, confirmed, and honestly described. |
| G4 | Never misreport state — in particular, never call an image "unused" when Docker does not know its usage. |
| G5 | Run with a single `npm run dev`, or a built Node server, with no additional services. |
| G6 | Stay small: one transport module, one mapper module, one REST surface, no UI framework. |

### 1.2 Non-goals

- Authentication, authorisation, multi-user access, audit trails.
- TLS to the daemon, SSH or `npipe://` transports, remote multi-host management.
- Docker Swarm, Kubernetes, Compose file authoring or editing.
- Building images, `docker exec` shells, image history, registry browsing.
- Persisting application state (filters, preferences, sessions) across reloads.
- Running safely on an untrusted network; see §12.

### 1.3 Hard constraints

- Node.js **20 or newer** (`engines.node: ">=20"`).
- A reachable Docker Engine API; Linux or Docker Desktop with WSL2 integration.
- No mutation of daemon configuration, no privileged helpers, no shelling out.

## 2. System architecture

```
 ┌──────────────────────────── Browser ────────────────────────────┐
 │  Svelte 5 components (+page.svelte shell, views, drawers)       │
 │  src/lib/api.ts  — typed fetch client, streaming readers        │
 └───────────────────────────────┬─────────────────────────────────┘
                                 │  HTTP, same origin, /api/*
 ┌───────────────────────────────▼─────────────────────────────────┐
 │  SvelteKit server (adapter-node), Node ≥ 20                     │
 │  src/routes/api/**/+server.ts — validation, mapping, status     │
 │  src/lib/server/docker.ts     — Docker Engine HTTP client       │
 │  src/lib/server/mappers.ts    — daemon payload → app types      │
 │  src/lib/server/http.ts       — error envelope, JSON body read  │
 └───────────────────────────────┬─────────────────────────────────┘
                                 │  HTTP/1.1 over AF_UNIX or TCP
 ┌───────────────────────────────▼─────────────────────────────────┐
 │  dockerd  (Docker Engine API, unversioned paths)                │
 └─────────────────────────────────────────────────────────────────┘
```

### 2.1 Layers and responsibilities

| Layer | Files | Responsibility |
| --- | --- | --- |
| Presentation | `src/routes/+page.svelte`, `src/lib/components/*.svelte` | Layout, tabs, tables, drawers, dialogs, local UI state. |
| Client API | `src/lib/api.ts`, `src/lib/types.ts`, `src/lib/ui.svelte.ts`, `src/lib/format.ts` | Typed requests, streaming readers, error type, toasts/confirm store, formatting. |
| HTTP endpoints | `src/routes/api/**/+server.ts` | Parameter clamping, input validation, daemon calls, response shaping. |
| Docker transport | `src/lib/server/docker.ts` | Connection resolution, request construction, timeouts, streaming, log demultiplexing, ANSI stripping. |
| Mapping | `src/lib/server/mappers.ts` | Defensive conversion of untyped daemon JSON into the app's types. |
| Error envelope | `src/lib/server/http.ts` | Uniform `{ error, hint? }` bodies and HTTP status selection. |

### 2.2 Rendering and data flow

The page is server-rendered once into an empty shell (sidebar, top bar, loading states) and all data is fetched **after hydration** from the `/api/*` endpoints. There is no SvelteKit `load` function, no form action, and no SSR data dependency. Every fetch uses `cache: 'no-store'`.

- **Request/response calls** (lists, inspect, stats, actions) resolve to JSON.
- **Streamed calls** (log follow, image pull) return a `ReadableStream` that the browser reads incrementally; the server never buffers them.
- **Refresh** is driven by one integer, `refreshKey`, owned by the page: incrementing it re-runs the `$effect` in the mounted view, which refetches.

## 3. Runtime, build, and configuration

### 3.1 Toolchain

| Component | Version constraint | Notes |
| --- | --- | --- |
| Svelte | `^5.20.0` | Runes (`$state`, `$derived`, `$effect`, `$props`). |
| SvelteKit | `^2.20.0` | Server routes, `adapter-node`. |
| Vite | `^6.1.0` | Dev server and build. |
| TypeScript | `^5.7.3` | `strict: true`, `moduleResolution: bundler`. |
| `@sveltejs/adapter-node` | `^5.2.12` | Production server in `build/`. |
| svelte-check | `^4.1.4` | `npm run check` gate. |

No runtime dependencies are declared: the app uses SvelteKit, Svelte, and Node built-ins only.

### 3.2 npm scripts

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `vite dev` | Runs Vite with the SvelteKit plugin in development mode: the app is served from source, Vite's default host is `localhost` on port 5173. |
| `build` | `vite build` | Emits `build/` (adapter-node). |
| `preview` | `vite preview` | SvelteKit's preview of the built app in `build/`; requires `npm run build` first and does not serve raw Vite output. |
| `start` | `node build` | Runs the production server (`HOST`, `PORT` honoured). |
| `check` | `svelte-kit sync && svelte-check --tsconfig ./tsconfig.json` | Type and template check. |

### 3.3 Modes

**Development.** `npm run dev` starts Vite, which binds loopback only. No build artefacts are produced in this mode; the app runs from source.

**Production.** `npm run build && HOST=127.0.0.1 PORT=3000 node build`. The Node adapter defaults `HOST` to `0.0.0.0`; because the UI is root-equivalent on the daemon, deployments **must** set `HOST=127.0.0.1` unless an authenticating reverse proxy fronts it.

### 3.4 Environment variables

| Variable | Default | Consumed by | Semantics |
| --- | --- | --- | --- |
| `DOCKER_HOST` | unset | `resolveConnection()` | `unix://<path>`, `tcp://<host>[:port]`, `http://<host>[:port]`. Anything else (including `ssh://`, `https://`, `npipe://`) is rejected. |
| `DOCKER_SOCKET` | `/var/run/docker.sock` | `resolveConnection()` | Path used when `DOCKER_HOST` is unset or empty. |
| `HOST` | `0.0.0.0` (adapter-node default) | built server | Bind address; set to `127.0.0.1`. |
| `PORT` | `3000` | built server | Listen port. |
| `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS` | unset | `vite.config.ts` | Comma-separated extra dev-server allowed hostnames. Only applied when non-empty. |

`DOCKER_HOST` and `DOCKER_SOCKET` are read **per request**: `resolveConnection()` runs on every upstream call. `HOST` and `PORT` are read once by adapter-node at startup, and `__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS` once when `vite.config.ts` is loaded, so those three need a restart. `DOCKER_API_VERSION` is not honoured; paths are unversioned so the daemon negotiates its current API version.

### 3.5 Connection resolution

```
if DOCKER_HOST is unset/empty:
    socketPath = DOCKER_SOCKET.trim() || "/var/run/docker.sock"
elif DOCKER_HOST starts with "unix://":
    socketPath = rest || "/var/run/docker.sock"
elif DOCKER_HOST starts with "tcp://" or "http://":
    url = URL(DOCKER_HOST with tcp:// → http://)
    { host: url.hostname, port: Number(url.port || 2375) }
else:
    { unsupported: DOCKER_HOST }        → 503, never a silent local-socket fallback
```

The `unsupported` branch is deliberate: falling back to the local socket when the operator asked for `ssh://host` would silently control the wrong daemon.

`connectionLabel()` renders `socketPath` or `host:port`, and is the value shown in the sidebar footer and the System tab.

### 3.6 WSL2

Docker Desktop must have WSL integration enabled for the distro; `/var/run/docker.sock` then exists inside WSL. The dev server started inside WSL is reached from the Windows browser through WSL port forwarding. No Dockside-specific configuration is required. (Environment guidance: nothing in this section is verified by the repository.)

## 4. Docker transport layer

`src/lib/server/docker.ts` is the only module that opens sockets to the daemon.

### 4.1 Error taxonomy

| Class | Fields | Raised when |
| --- | --- | --- |
| `DockerUnavailableError` | `message`, `hint` | Socket missing (`ENOENT`), permission denied (`EACCES`/`EPERM`), connection refused (`ECONNREFUSED`), other connect errors, unsupported `DOCKER_HOST`. |
| `DockerApiError` | `message`, `status` | Daemon responded `>= 400`, or a request exceeded its timeout (constructed with status `504`). |

Each connection failure maps to a fixed hint:

| Errno | Message | Hint |
| --- | --- | --- |
| `ENOENT` | `Docker socket not found at <label>` | Start Docker; on WSL2 enable distro integration. |
| `EACCES`/`EPERM` | `Permission denied for <label>` | `sudo usermod -aG docker $USER`, then sign out/in or `newgrp docker`. |
| `ECONNREFUSED` | `Connection refused at <label>` | Daemon not accepting connections; start Docker. |
| other | `Cannot reach Docker at <label>` | Underlying message. |

### 4.2 Request construction

One primitive, `openUpstream(path, { method, body, timeoutMs })`, resolves as soon as **response headers** arrive. Both buffered and streamed calls use it, so headers, content length, and timeout behaviour are identical everywhere.

- Method defaults to `GET`; path is passed through verbatim, unversioned (`/containers/json`, not `/v1.47/containers/json`).
- Headers: `host: docker`, `accept: application/json`.
- With a JSON body: `content-type: application/json` and explicit `content-length`.
- Bodiless non-GET (start/stop/prune/delete): explicit `content-length: 0`, because some daemons reject chunked or absent lengths on actions.
- Timeout: `req.setTimeout(ms)`; on expiry the request is destroyed with `DockerApiError('The Docker daemon took too long to respond', 504)`.
- Transport selection: `{ socketPath }` or `{ host, port }`; no TLS options are ever set.
- No `agent` option is passed, so `http.request` uses Node's global agent; its connection key includes `socketPath` (or host and port), so two different daemons never share a socket. Connection reuse depends on the Node version in use and is not configured or tested by the repository.

Default timeout is **30 s** for buffered calls. Overrides:

| Call | Timeout |
| --- | --- |
| `GET /info`, `/version`, lists, inspect, actions, stats | 30 s |
| `GET /system/df` | 60 s |
| Snapshot logs | 60 s |
| Prune (`POST .../prune`) | 120 s |
| Streams (`follow`, pull) | none (bounded by client abort) |

### 4.3 Buffered calls

| Function | Behaviour |
| --- | --- |
| `getJson<T>(path, timeoutMs?)` | GET, reads the whole body, throws `apiError(res)` on `>= 400`, returns parsed JSON (or text if not JSON, or `null` if empty). |
| `postJson<T>(path, body?, timeoutMs?)` | POST with optional JSON body. |
| `postAction(path)` | POST with no body, discards the response. |
| `removeResource(path)` | DELETE, returns parsed body (`null` for empty). |

`parseBody` returns `null` for whitespace-only bodies, `JSON.parse` output when valid, otherwise the raw text.

`apiError` extracts the daemon's message: `body.message` when the body is a JSON object whose `message` is a non-empty string; otherwise, when the body parsed to a JSON **string** (which is what non-JSON text becomes), that text trimmed and sliced to 500 characters; otherwise `Docker daemon returned <status>`. A JSON object with no usable `message` — for example `{"error": …}` — therefore falls back to the status line.

### 4.4 Streaming calls

```ts
interface DockerStream { stream: ReadableStream<Uint8Array>; close: () => void }
```

`openBody(path, init)` opens the upstream request and, for `>= 400`, drains and converts the body into `DockerApiError` before any bytes reach the browser. This matters for pull: Docker answers `200` and reports failures as JSON lines inside the stream, but a daemon rejection (404 route, auth-proxy denial) still arrives as an HTTP error and is surfaced as a JSON error envelope.

`openStream(path, init)` exposes `Readable.toWeb(res)` and `close = () => res.destroy()`. `openLogStream(path)` pipes the same body through the log demultiplexer described below.

Backpressure is inherited from Node's `Readable` → web `ReadableStream` bridge; the route returns that stream directly, so the daemon's socket paces the HTTP response. Route handlers attach `request.signal`'s `abort` event to `close`, so a browser navigation or an aborted fetch tears down the upstream connection.

### 4.5 Log demultiplexing

Non-TTY containers send framed output:

```
byte 0      stream type (0 stdin, 1 stdout, 2 stderr)
bytes 1–3   zero
bytes 4–7   uint32 BE payload length
bytes 8…    payload
```

TTY containers send raw bytes, whose first bytes can accidentally satisfy that shape. The decoder therefore:

1. Reads the upstream `content-type`. `application/vnd.docker.multiplexed-stream` → framed mode immediately; otherwise mode is undecided.
2. Undecided: buffers until at least 8 bytes, then sniffs (`buffer[0] <= 2 && buffer[1..3] === 0`). Sniffing happens once per response.
3. Raw mode: forwards the pending buffer through a streaming `TextDecoder` (so multi-byte UTF-8 split across chunks survives), strips ANSI, encodes back to UTF-8, and clears the buffer.
4. Framed mode: extracts every complete frame, keeps any partial frame as `pending` for the next chunk, concatenates payloads, then decodes and strips ANSI.
5. `flush()` emits any leftover sniffer bytes (raw mode) and the decoder's final partial character.

The buffered variant (`getLogs`) applies the same content-type decision and frame parsing to a complete buffer, then strips ANSI.

ANSI removal uses one regular expression covering CSI sequences (`ESC [ … final byte`) and OSC sequences (`ESC ] … BEL` or `ESC \\`). Carriage-return progress spinners are not stripped; they remain as text.

## 5. HTTP API

All application endpoints live under `/api`. They are same-origin only, unauthenticated, and never cached.

### 5.1 Conventions

- Success bodies are JSON objects, except two streaming endpoints: `/api/containers/{id}/logs` returns `text/plain; charset=utf-8`, and `/api/images/pull` returns newline-delimited JSON (`application/x-ndjson; charset=utf-8`).
- Error bodies are `{ "error": string, "hint"?: string }`.
- Status selection (`apiErrorResponse`):

| Condition | Status |
| --- | --- |
| Validation in the route | `400` |
| Daemon `4xx` | same status (`404` missing container, `409` conflict, …) |
| Daemon `5xx` or timeout | `502` (timeout is presented internally as `504` but clamped to `502` because it is an upstream failure) |
| Daemon unreachable / unsupported host | `503` + hint |
| Unexpected exception | `500` |

- Request bodies are read with `readJsonBody`, which returns `{}` for a missing, malformed, or non-object body. Arrays are objects, so `[]` and `[1, 2]` are returned unchanged; routes read named properties off whatever they get, find none on an array, and answer with their own `400`. Validation never receives `null` or a primitive.
- Path segments are `encodeURIComponent`-escaped on both the client and the server side.
- Streams set `cache-control: no-store` and `x-accel-buffering: no` (nginx hint).

### 5.2 Endpoint index

| Method | Path | Upstream Engine API | Response |
| --- | --- | --- | --- |
| GET | `/api/system` | `GET /info`, `GET /version` (parallel) | `SystemSummary` |
| GET | `/api/disk` | `GET /system/df` | `DiskUsage` |
| GET | `/api/containers` | `GET /containers/json?all=1` | `{ containers: ContainerSummary[] }` |
| POST | `/api/containers` | `POST /containers/create[?name=]`, then `POST /containers/{id}/start` | `{ id, warnings }` |
| GET | `/api/containers/{id}` | `GET /containers/{id}/json` | raw inspect JSON |
| DELETE | `/api/containers/{id}?force=` | `DELETE /containers/{id}?force=` | `{ ok: true }` |
| POST | `/api/containers/{id}/action` | start / stop`?t=10` / restart`?t=10` / pause / unpause | `{ ok: true }` |
| GET | `/api/containers/{id}/logs` | `GET /containers/{id}/logs` | `text/plain` snapshot or stream |
| GET | `/api/containers/{id}/stats` | `GET /containers/{id}/stats?stream=false&one-shot=true` | `StatsSummary` |
| GET | `/api/images` | `GET /images/json` | `{ images: ImageSummary[] }` |
| DELETE | `/api/images/{id}?force=` | `DELETE /images/{id}?force=` | `{ ok: true }` |
| POST | `/api/images/pull` | `POST /images/create?fromImage&tag` | `application/x-ndjson` stream |
| GET | `/api/networks` | `GET /networks` | `{ networks: NetworkSummary[] }` |
| DELETE | `/api/networks/{id}` | `DELETE /networks/{id}` | `{ ok: true }` |
| GET | `/api/volumes` | `GET /volumes?verbose=true` | `{ volumes: VolumeSummary[] }` |
| DELETE | `/api/volumes/{name}?force=` | `DELETE /volumes/{name}?force=` | `{ ok: true }` |
| POST | `/api/prune` | `POST /containers\|images\|networks\|volumes\|build/prune` | `PruneResult` |

### 5.3 Endpoint contracts

#### GET /api/system

Issues `/info` and `/version` concurrently. Mapping is total: every field falls back to `0`, `''`, `'unknown'`, or `'docker'`, so a partially-featured daemon cannot break the page. `connectionLabel` is computed server-side from the process environment.

`200` → `SystemSummary`; `503` when the daemon is unreachable.

#### GET /api/disk

`/system/df` is the most expensive read in the API (it walks the image store), so it is called only on demand — see §9.5 — with a 60 s timeout.

`200` → `DiskUsage`.

#### GET /api/containers

Always `all=1`: the UI is explicitly about all containers, not just running ones. A non-array daemon response is treated as an empty list.

`200` → `{ containers: ContainerSummary[] }` sorted as the daemon returned them; the UI sorts only Compose groups.

#### POST /api/containers

Creates **and starts** a container. Request:

```json
{
  "image": "nginx:latest",
  "name": "my-web",
  "ports": ["8080:80", "5353:53/udp"],
  "env": ["TZ=UTC", "MODE=prod"],
  "volumes": ["/srv/data:/data", "pgdata:/var/lib/postgresql/data"],
  "restartPolicy": "unless-stopped"
}
```

Validation, in order:

| Field | Rule | Failure |
| --- | --- | --- |
| `image` | non-empty trimmed string | `400 An image reference is required` |
| `name` | optional; trimmed; passed as `?name=` | daemon decides validity (`409` name conflict) |
| `restartPolicy` | one of `no`, `always`, `unless-stopped`, `on-failure`; anything else silently becomes `no` | — |
| `ports[]` | each matches `host:container` or `host:container/udp`; both integers in `1–65535` | `400 Invalid port mapping "<spec>"` |
| `env[]` | entries without `=` are **dropped** | — |
| `volumes[]` | entries without `:` are **dropped** | — |

Non-string array entries and blank strings are removed before the rules above; a non-array value becomes `[]`. Duplicate host ports are not detected by Dockside; the daemon reports the conflict.

The create payload is minimal:

```json
{
  "Image": "nginx:latest",
  "Env": ["TZ=UTC"],
  "ExposedPorts": { "80/tcp": {} },
  "HostConfig": {
    "Binds": ["/srv/data:/data"],
    "PortBindings": { "80/tcp": [{ "HostPort": "8080" }] },
    "RestartPolicy": { "Name": "unless-stopped" }
  }
}
```

`Env`, `ExposedPorts`, `Binds`, and `PortBindings` are omitted entirely when empty. On success the container is started immediately (`POST /containers/{id}/start`); a start failure returns the daemon's status and leaves the container created but stopped.

`201`-equivalent `200` → `{ "id": "<full id>", "warnings": string[] }`. A create response without an `Id` yields `502 Docker did not return a container id`.

#### GET /api/containers/{id}

Returns the daemon's inspect object untouched (pretty-printed by the client). `404` when the container is gone.

#### DELETE /api/containers/{id}

`force` is `true` only for the literal query value `true`. The UI passes `force=true` when the container is running, paused, or restarting, which stops and removes it in one call. `409` if the daemon refuses.

#### POST /api/containers/{id}/action

Body `{ "action": "start" | "stop" | "restart" | "pause" | "unpause" }`. Unknown actions → `400 Unsupported container action "<action>"`. Stop and restart use a 10 s grace period (`?t=10`). Bulk Compose actions call this endpoint once per member container.

#### GET /api/containers/{id}/logs

| Query | Default | Rules |
| --- | --- | --- |
| `tail` | `500` | Truncated to an integer and clamped to `1…10000`; non-finite becomes `500`. |
| `timestamps` | `false` | literal `true` enables (`timestamps=1` upstream). |
| `follow` | `false` | literal `true` streams (`follow=1` upstream). |

Upstream is always `stdout=1&stderr=1`. Snapshot mode reads the full body with a 60 s timeout, demultiplexes, strips ANSI, and returns `text/plain; charset=utf-8` with `cache-control: no-store`. Follow mode returns the demuxed stream with the same headers plus `x-accel-buffering: no`; it ends when Docker closes the connection (normally because the container stopped) or when the client aborts.

#### GET /api/containers/{id}/stats

One-shot (`stream=false&one-shot=true`), never streamed, because the UI only needs a single sample every few seconds. `200` → `StatsSummary`.

#### GET /api/images

`/images/json` in its default form (no `all`), so intermediate layers are not listed as separate images. Non-array → empty list.

#### DELETE /api/images/{id}

`force` defaults to `false`, and the client always sends `force=false`. The confirm dialog does **not** describe untagging: it says Docker will refuse the removal while the counted containers exist, that removal may be refused when usage is unknown, or that the image and its layers will be deleted.

#### POST /api/images/pull

Body `{ "reference": "ghcr.io/team/app:1.2" }`. Reference splitting:

| Input | `fromImage` | `tag` |
| --- | --- | --- |
| `nginx` | `nginx` | `latest` |
| `nginx:1.27` | `nginx` | `1.27` |
| `ghcr.io/team/app` | `ghcr.io/team/app` | `latest` |
| `ghcr.io/team/app:1.2` | `ghcr.io/team/app` | `1.2` |
| `localhost:5000/app` | `localhost:5000/app` | `latest` |
| `app@sha256:…` | whole reference | omitted |

A colon counts as a tag separator only when it appears after the last slash. An empty tag is omitted and the daemon defaults to `latest`. Response is the daemon's newline-delimited JSON passed through unchanged as `application/x-ndjson; charset=utf-8`; a missing reference is `400` before any upstream call.

#### GET /api/networks, DELETE /api/networks/{id}

Networks are listed without filters. Deletion takes the network **ID**, not the name. Built-in networks are protected in the UI only; the daemon would also refuse them, returning `403`/`409`.

#### GET /api/volumes, DELETE /api/volumes/{name}

A single `/volumes?verbose=true` call provides size and ref count on API 1.42+; older daemons ignore the flag and the mapper omits those fields. Deletion keys on the volume **name** and defaults `force=false`, so Docker refuses volumes still in use.

#### POST /api/prune

Body `{ "target": "containers" | "dangling-images" | "unused-images" | "networks" | "volumes" | "build-cache" }`.

| Target | Upstream |
| --- | --- |
| `containers` | `POST /containers/prune` |
| `dangling-images` | `POST /images/prune?filters=<urlencoded {"dangling":["true"]}>` |
| `unused-images` | `POST /images/prune?filters=<urlencoded {"dangling":["false"]}>` |
| `networks` | `POST /networks/prune` |
| `volumes` | `POST /volumes/prune` |
| `build-cache` | `POST /build/prune` |

Filters are encoded as one JSON value then URI-encoded, so the daemon sees a valid `filters` argument. The response normalises the differing upstream shapes:

| Target | Removed items from | Reclaimed from |
| --- | --- | --- |
| containers | `ContainersDeleted` | `SpaceReclaimed` |
| images | `ImagesDeleted[].Deleted ?? Untagged` | `SpaceReclaimed` |
| networks | `NetworksDeleted` | `SpaceReclaimed` |
| volumes | `VolumesDeleted` | `SpaceReclaimed` |
| build cache | `CachesDeleted` | `SpaceReclaimed` |

`200` → `{ "removed": string[], "reclaimed": number }`. `400` for an unknown target. Timeout is 120 s.

## 6. Data model and mapping

### 6.1 Types (`src/lib/types.ts`)

```ts
interface ContainerSummary {
  id: string; name: string; image: string; created: number; // unix seconds
  state: string; status: string; ports: PortMapping[];
  composeProject?: string; composeService?: string;
}
interface PortMapping { ip?: string; private: number; public?: number; type: string }

interface ImageSummary {
  id: string; tags: string[]; digests: string[];
  created: number; size: number;
  containers?: number;   // undefined = Docker does not know, not zero
  dangling: boolean;
}

interface NetworkSummary {
  id: string; name: string; driver: string; scope: string;
  subnets: string[]; internal: boolean; containerCount: number;
}

interface VolumeSummary {
  name: string; driver: string; mountpoint: string;
  size?: number; refCount?: number;
}

interface StatsSummary {
  cpuPercent: number; memoryUsage: number; memoryLimit: number;
  memoryPercent: number; networkRx: number; networkTx: number; pids: number;
}

interface DiskUsage {
  layersSize: number;
  images: { total: number; active: number; size: number };
  containers: { total: number; active: number; size: number };
  volumes: { total: number; active: number; size: number };
  buildCache: { total: number; size: number };
}

interface SystemSummary {
  connectionLabel: string; name: string; serverVersion: string; apiVersion: string;
  os: string; architecture: string; kernelVersion: string;
  cpus: number; memoryTotal: number; storageDriver: string; dockerRootDir: string;
  containers: { total: number; running: number; paused: number; stopped: number };
  images: number;
}
```

### 6.2 Mapping rules

| App field | Daemon source | Rule |
| --- | --- | --- |
| `ContainerSummary.name` | `Names[0]` | Leading `/` removed; empty → first 12 chars of `Id`. |
| `ContainerSummary.ports` | `Ports[]` | `IP`, `PrivatePort`, `PublicPort` (present → number), `Type` (default `tcp`). |
| `composeProject` / `composeService` | labels `com.docker.compose.project` / `.service` | Only non-empty strings; empty labels are omitted. |
| `ImageSummary.tags` | `RepoTags` | Strings only; `<none>:<none>` removed; `dangling = tags.length === 0`. |
| `ImageSummary.containers` | `Containers` | Kept only when it is a number **and** `>= 0`; `-1`/missing → `undefined`. |
| `ImageSummary.digests` | `RepoDigests` | Passed through when an array. |
| `NetworkSummary.subnets` | `IPAM.Config[].Subnet` | Strings only; defaults to `[]`. |
| `NetworkSummary.containerCount` | `Containers` | `Object.keys(Containers ?? {}).length`: the number of containers currently attached, keyed by endpoint ID (`0` when the daemon omits `Containers`). |
| `VolumeSummary.size` / `refCount` | `UsageData.Size` / `UsageData.RefCount` | Present only when numeric. |
| `SystemSummary.*` | `/info` + `/version` | Numbers coerced with `Number(...)`; strings default to `''`; version prefers `/version.Version`, then `/info.ServerVersion`, then `unknown`. |

Every mapper accepts untyped input and defaults missing branches, so a daemon that omits a field yields a valid object rather than a runtime error.

### 6.3 Derived metrics

**CPU percent**

```
cpuDelta    = total_usage - precpu.total_usage
systemDelta = system_cpu_usage - precpu.system_cpu_usage
onlineCpus  = online_cpus || percpu_usage.length || 1
cpuPercent  = (cpuDelta > 0 && systemDelta > 0) ? cpuDelta / systemDelta * onlineCpus * 100 : 0
```

**Memory**

```
cache = stats.inactive_file ?? stats.total_inactive_file ?? stats.cache ?? 0
usage = max(memory_stats.usage - cache, 0)
percent = limit > 0 ? usage / limit * 100 : 0
```

**Network** — sums `rx_bytes` and `tx_bytes` across every entry in `networks`.

**Disk usage** — images: `active` counts entries with `Containers > 0`, `size` sums `Size`; containers: `active` counts `State === "running"`, `size` sums `SizeRw`; volumes: `active` counts `UsageData.RefCount > 0`, `size` sums `UsageData.Size`; build cache: count and sum of `Size`; `layersSize` is `LayersSize`.

## 7. Client API layer

`src/lib/api.ts` is the only module the components use to reach the server. It has no framework dependency, so the same functions could be exercised from a script.

### 7.1 Error type

```ts
export class ApiError extends Error {
  readonly status: number;
  readonly hint?: string;
}
```

`request<T>()` decodes the response by `content-type`: JSON when it contains `application/json` (a parse failure becomes `null`), otherwise text. Non-2xx responses become `ApiError` with `body.error` (or `Request failed (<status>)`) and `body.hint` when present.

### 7.2 Request helpers

| Helper | Behaviour |
| --- | --- |
| `request<T>(path, { method, body })` | `fetch` with `cache: 'no-store'`; adds `content-type: application/json` when a body is supplied. |
| `requestText(path)` | Text response, used for log snapshots. |
| `streamReader(path, init, signal)` | Checks `response.ok`, requires `response.body`, returns `ReadableStreamDefaultReader`. A missing body → `ApiError(501, 'This browser cannot stream responses')`. |
| `streamText(path, signal, onChunk)` | Decodes chunks with a streaming `TextDecoder`, calls `onChunk` as bytes arrive. |
| `streamLines(path, init, signal, onLine)` | Buffers text, splits on `\n`, trims, skips empty lines, and flushes a trailing unterminated line at end of stream. Used for pull NDJSON. |

Aborting is the caller's job: every stream accepts an `AbortSignal`, and an abort surfaces as a rejected read which callers ignore when `signal.aborted` is true.

### 7.3 Endpoint wrappers

| Function | Request | Returns |
| --- | --- | --- |
| `system()` | `GET /api/system` | `SystemSummary` |
| `disk()` | `GET /api/disk` | `DiskUsage` |
| `containers()` | `GET /api/containers?all=1` | `ContainerSummary[]` |
| `containerAction(id, action)` | `POST …/action` | `{ ok }` |
| `removeContainer(id, force)` | `DELETE …?force=` | `{ ok }` |
| `inspectContainer(id)` | `GET …/{id}` | raw object |
| `logs(id, tail, timestamps)` | `GET …/logs` | text |
| `followLogs(id, tail, timestamps, signal, onChunk)` | `GET …/logs?follow=true` | `Promise<void>` |
| `stats(id)` | `GET …/stats` | `StatsSummary` |
| `images()` | `GET /api/images` | `ImageSummary[]` |
| `removeImage(id, force = false)` | `DELETE /api/images/{id}` | `{ ok }` |
| `networks()` | `GET /api/networks` | `NetworkSummary[]` |
| `removeNetwork(id)` | `DELETE /api/networks/{id}` | `{ ok }` |
| `volumes()` | `GET /api/volumes` | `VolumeSummary[]` |
| `removeVolume(name, force = false)` | `DELETE /api/volumes/{name}` | `{ ok }` |
| `prune(target)` | `POST /api/prune` | `PruneResult` |
| `pullImage(ref, signal, onEvent)` | `POST /api/images/pull` | `Promise<void>` |
| `runContainer(input)` | `POST /api/containers` | `{ id }` |

`pullImage` parses each line as `PullEvent`; a line that is not JSON is delivered as `{ status: line }` so unexpected daemon output is still visible.

## 8. UI architecture

### 8.1 Shell

`src/routes/+page.svelte` owns the layout and all cross-view state:

| State | Type | Purpose |
| --- | --- | --- |
| `tab` | `'containers' \| 'images' \| 'networks' \| 'volumes' \| 'system'` | Active section. |
| `refreshKey` | `number` | Bumped to force the mounted view to refetch. |
| `autoRefresh` | `boolean` (default `true`) | 6 s interval that bumps `refreshKey`. |
| `system` | `SystemSummary \| null` | Daemon summary, also used for sidebar counts and the System tab. |
| `connectionError` | `{ message, hint? } \| null` | Non-null replaces the whole content area with the offline card. |
| `logsFor`, `inspectFor` | `ContainerSummary \| null` | Which drawer is open. |

Layout: a two-column grid (`grid-template-columns: 236px minmax(0, 1fr)`). The first column holds a 236 px sidebar that is `position: sticky; top: 0; height: 100vh` — it pins to the top and scrolls with the document; it is **not** `position: fixed` — containing the brand, five nav items with live counts for containers and images, and the connection footer. The second column holds the top bar (section title and description, host pill, auto-refresh checkbox, manual refresh) and the content area. Below 900 px the grid collapses to one column, the sidebar becomes a horizontal scrolling bar and the top bar stacks; below 520 px nav labels are hidden and only icons remain.

### 8.2 Refresh model

- On mount and on every `refreshKey` change, the page calls `GET /api/system`.
- When `autoRefresh` is on, a 6 s interval increments `refreshKey`; this refreshes the system summary **and** the active view only, because inactive views are unmounted by the `{#if}` chain.
- The manual refresh button increments `refreshKey` once, regardless of `autoRefresh`.
- Views never start their own polling. Actions refresh locally (`load()`), while create/pull/bulk actions call the page's `refresh()` through the `onChanged`/`oncreated`/`onpulled` callbacks.
- Per 6 s cycle while the Containers tab is open: 3 upstream calls (`/info`, `/version`, `/containers/json`). Images/Networks/Volumes: 3 as well (system pair + one list). System tab: 2, because disk usage is not polled.

### 8.3 View state contract

The list views share a pattern but not identical state. All of them have `loading`, `error`, a `query` string and a monotonic `loadToken` that discards responses from superseded requests; the list itself is named after the resource (`containers`, `images`, `networks`, `volumes`), while `SystemView` receives `system` as a prop. All four list views have a per-item `busy` map; its type differs: `Record<string, ContainerAction | 'remove'>` in `ContainersView`, `Record<string, boolean>` in `ImagesView`, `NetworksView` and `VolumesView`. Only `ContainersView` (All / Active / Stopped) and `ImagesView` (All / In use / Unused) have filter state. `ContainersView` and `ImagesView` also expose `afterChange()`, which calls the page callback when one was passed and otherwise reloads locally; `NetworksView` and `VolumesView` take no callback and reload directly.

### 8.4 Global stores and overlays

| Module | Content | Behaviour |
| --- | --- | --- |
| `toasts` (`$state`) | `{ id, kind, message, hint? }[]` | Appended bottom-right; success/info auto-dismiss after 4.2 s, errors after 9 s; manual dismiss. |
| `confirmState` | `{ open, title, message, confirmLabel?, danger?, resolve? }` | Promise-based `confirmAction()`, settled by `ConfirmHost`. |
| `Drawer` | Right-hand panel | Overlay button and Escape close it; width prop, capped at `100vw`; below 640 px it is full width. |
| `ConfirmHost` | Modal dialog | `role="alertdialog"`, `aria-modal`; Escape cancels; Enter confirms **only** when `danger` is false. |
| `Toasts` | Live region | `aria-live="polite"`, icons per kind. |

### 8.5 Design system

`src/app.css` defines a dark-only theme (`color-scheme: dark`) with tokens for surfaces (`--bg`, `--panel`, `--border`), text (`--text`, `--muted`, `--dim`), accents (`--accent`, `--green`, `--amber`, `--red`), radii, and the sans/mono stacks. Shared classes: `.btn` (with `primary`, `ghost`, `danger`, `icon`, `sm`), `.input`, `.check`, `.segmented`, `.badge` (tones and `state-*`), `.dot`, `.chip`, `.card`, `.table`, `.empty`, `.spinner`, `.loading-block`, `.inline-error`. Icons are inline SVGs from a 20-glyph set in `Icon.svelte` (`aria-hidden`, `focusable="false"`). No icon font, no CSS framework.

## 9. Interaction specifications

### 9.1 Containers view

**Data.** `GET /api/containers?all=1`, reloaded on `refreshKey`.

**Filters.** Segmented control: All / Active / Stopped. "Active" means state is one of `running`, `paused`, `restarting`; "Stopped" is everything else. Counts shown: total, active, stopped, plus "N shown".

**Search.** Case-insensitive substring over name, image, state, and a **prefix** match on the full ID. Empty query matches everything.

**Compose grouping.** Containers carrying `com.docker.compose.project` are grouped into sections sorted by project name (`localeCompare`); containers without the label form a final, unlabelled section. Each group header shows the project name, a `compose` badge, "N of M up", a chevron toggle, and Start / Stop / Restart actions.

- Collapse state is per project and session-only.
- Group membership (`members`) is always computed from the **unfiltered** container list, so actions apply to the whole project even when the filter or search hides some members.
- Group header counts also use unfiltered membership.

**Bulk actions.**

| Action | Targets | Pause handling |
| --- | --- | --- |
| Start | `exited`, `created`, `paused` | `unpause` first; a paused member that was merely paused completes there. |
| Stop | `running`, `paused`, `restarting` | `unpause` first, then `stop`. |
| Restart | `running`, `paused`, `restarting` | `unpause` first, then `restart`. |

All targets run concurrently (`Promise.all`). `bulkBusy` disables every group button while a bulk operation runs. Only the **first** failure is toasted (further failures are counted but not surfaced); a fully successful run toasts "Started/Stopped/Restarted N containers in <project>". The page is refreshed once at the end via `afterChange()`.

**Row rendering.** State dot and badge, name, image (monospace, truncated with tooltip), status string, relative creation time (tooltip with the absolute date), up to two port chips plus "+N more", and actions.

Port formatting deduplicates identical strings and renders:

- published: `<ip>:<public> → <private>/<type>` when `ip` is set and is neither `0.0.0.0` nor `::`; otherwise the address and its colon are omitted, so the usual Docker case renders `8080 → 80/tcp` (`formatPorts` in `src/lib/format.ts`);
- unpublished: `<private>/<type>`;
- none: "no published ports".

**Row actions.** Logs (opens drawer), and by state:

| State | Buttons |
| --- | --- |
| `running` | Stop, Restart, Pause (icons) |
| `paused` | Resume, Stop |
| anything else | Start |

Every row also has Inspect (raw JSON) and Remove. While a request is in flight the acting row's buttons are all disabled and a spinner appears — except for removal, which sets `busy[id] = 'remove'` and renders no spinner. Other rows stay interactive.

**Per-container action.** `POST …/action`, success toast ("Started/Stopped/Restarted/Paused/Resumed <name>"), then a local list reload. Failures toast the daemon message and the hint.

**Remove.** Always confirmed. `force=true` when the container is active, so Docker stops and deletes it in one call. The confirmation text always states that **anonymous volumes are kept** and that the action cannot be undone; for active containers it adds that the container will be stopped first. A local reload follows.

**Empty states.** No containers: "No containers found" with advice to run one from an image. Filtering to nothing: "Nothing matches that filter".

**Run entry point.** "Run container" in the toolbar opens `RunDialog` with an empty image field.

### 9.2 Images view

**Data.** `GET /api/images`.

**Scope control.** All / In use / Unused.

| Scope | Membership |
| --- | --- |
| All | every image, including unknown-usage ones |
| In use | `containers !== undefined && containers > 0` |
| Unused | `containers === 0` **only** |

An image whose count is unknown is therefore never shown as used or unused. Counts are displayed only on the All segment.

**Search.** Substring over tags and digests, prefix over the ID.

**Table.** Repository chips (first three tags, then "+N"), `untagged` badge when `dangling`, 12-character ID, size, relative created time, usage column, actions.

Usage column: `unknown` warning badge (tooltip "Docker returned no container count"), `N containers`, or an `unused` badge.

**Header summary.** Sum of all image sizes, rendered as "<size> on disk".

**Actions.** Run (opens `RunDialog` prefilled with the first tag, or the image ID when untagged) and Remove.

**Remove.** Confirmed, never forced. The confirmation adapts:

- unknown usage → warns Docker may refuse because usage is unknown;
- `containers > 0` → states that Docker will refuse while those containers exist;
- `0` → states the image and layers will be deleted permanently.

**Pull entry point.** "Pull image" opens `PullDialog`.

### 9.3 Networks view

**Data.** `GET /api/networks`. Search over name, driver, and ID prefix.

**Table.** Name with badges (`built-in` for `bridge`/`host`/`none`, `internal`), 10-character ID, driver chip, scope, comma-joined subnets or `—`, container count, remove action.

**Remove.** Disabled for the three built-in names. Confirmed; if `containerCount > 0` the message says the network is attached to N containers and they must be disconnected or removed first, otherwise warns of permanent deletion. Deletes by ID with `force=false` semantics (the route takes no force parameter).

### 9.4 Volumes view

**Data.** `GET /api/volumes` (one verbose call). Search over name and driver.

**Table.** Name, driver chip, size (or `—` when unknown), usage (`N containers` or `unused`), mountpoint (truncated with tooltip), remove.

The header shows the summed size **only when at least one volume reports a size**, so older daemons do not display "0 B".

**Remove.** Confirmed. If `refCount > 0`, the message says it is attached to N containers and they must be deleted first; otherwise it warns that everything stored in the volume is lost. Deletes by name, `force=false`.

### 9.5 System view and pruning

**Inputs.** The view does not fetch the daemon summary itself; it renders the `system` prop from the page. Disk usage is fetched on mount and recomputed only by the **Recalculate** button or after a prune, never on the 6 s cycle.

**Information cards.** Daemon (connection label, host name, server version, API version), Host (OS, kernel, architecture, CPU/RAM, storage driver, Docker root), Inventory (running, paused, stopped, images).

**Disk usage.** Five tiles: Images (size, active of total), Containers (size, running of total), Volumes (size, in use of total), Build cache (size, entries), Image layers (size).

**Prune cards.** Fixed set, each with a title, description, optional warning, and a confirm dialog before the call:

| Target | Label | Danger styling | Confirmation gist |
| --- | --- | --- | --- |
| `containers` | Stopped containers | no | all stopped containers removed; anonymous volumes kept |
| `dangling-images` | Dangling images | no | untagged, unused layers removed |
| `unused-images` | All unused images | yes | **tagged** images too; pull again later |
| `networks` | Unused networks | no | unused networks removed; built-ins kept |
| `volumes` | Unused volumes | yes | data lost permanently |
| `build-cache` | Build cache | no | "The Docker build cache will be cleared. Continue?" — the "next build slower" line is the card description, not the dialog |

Only one prune runs at a time (`pruning` non-null disables every button). Result handling:

- nothing removed → info toast "<title>: nothing to remove";
- otherwise success toast with the item count and, when `reclaimed > 0`, "<size> reclaimed" as the hint;
- then disk usage is recomputed and the page refreshes (`onPruned`).

### 9.6 Logs drawer

**Controls.** Tail (100 / 500 / 1 000 / 5 000 lines, default 500), Timestamps (default on), Follow (default on, disabled when the container is not active), Refresh, Copy, Save.

**State machine.**

```
loading ──(follow && active)──▶ live ──(daemon closes)──▶ ended
   │                              └──(error / abort)────▶ ready (+ error)
   └──(snapshot)──────────────────────────────────────▶ ready
```

- `live` is set **before** the stream is established, so the badge appears immediately.
- `ended` means Docker closed the stream (usually the container stopped) and is shown with a tooltip telling the user to Refresh to reconnect. There is no automatic reconnect.
- Changing container, tail, timestamps, follow, or the active state cancels the current stream and restarts loading.
- Closing the drawer aborts the stream and clears timers (`stop()` is the effect cleanup).

**Rendering pipeline.** Chunks are appended to a non-reactive `pending` string; an 80 ms timer flushes them into the reactive `logs` state, updates "updated at", and schedules an auto-scroll. This bounds DOM updates to about 12 per second regardless of output rate. Lines are not virtualised: the `<pre>` holds at most 2 000 000 JavaScript string characters (`MAX_LOG_CHARS`, not bytes), trimmed at the first newline at or after the cut point (or hard-sliced when no newline exists). A `requestAnimationFrame` scrolls to the bottom only while the user is within 48 px of it; scrolling away disables auto-follow until they return.

**Stats strip.** While the container is active, one-shot stats load immediately and then every 4 s, independently of the log stream. Failures are ignored (stats are optional). The strip shows CPU %, memory used with "% of limit", network RX/TX, and PIDs.

**Header.** Container state, line count (from the current buffer), and status: spinner (loading), green dot + "live", amber "stream ended", or "updated HH:MM:SS".

**Copy / Save.** Copy uses the Clipboard API with a success toast, and an error toast if permission is denied. Save downloads a `text/plain` blob named `<container-name>-logs.txt` via an object URL that is revoked immediately after the click.

**Empty state.** "No log output captured yet." once a load completes with nothing.

### 9.7 Pull dialog

**Input.** Free-text reference, default `nginx:latest`; Pull is disabled while empty or in progress. The drawer can be closed at any time, which aborts the stream.

**Progress model.** A plain `Map<layerId, { status, current, total }>` receives events; reactive state is republished at most every 150 ms, sorted by layer ID, so a busy pull does not thrash the DOM. Each layer shows the 12-character ID, status text, percent (only when `total > 0`), and a 4 px progress bar. Events without an `id` update the single status message instead.

**Errors.** `errorDetail.message` takes precedence over `error`. Any error sets the inline error and prevents the "Done" panel, even after the stream ends normally.

**Completion.** Only when the stream ends with no recorded error: the dialog marks `finished`, calls `onpulled()` (refreshes the images list), and shows "Pulled <reference>" with a Done button. Done and the drawer's close button both call `onclose`, which only unmounts the dialog; no routing is involved.

### 9.8 Run dialog

Fields: Image (required), Name (optional), Ports (textarea, one per line **or** comma-separated), Environment (one `KEY=value` per line), Volumes (one bind per line), Restart policy (`no`, `unless-stopped` — the default, `always`, `on-failure`).

- The dialog is mounted once per image; the prop is read via `untrack`, so a parent re-render cannot overwrite what the user typed.
- Client-side validation is limited to a non-empty image; everything else is validated by the server (and ultimately the daemon).
- Submit disables the fields and Cancel, shows a spinner, and on success toasts "Started <name or image>", calls `oncreated()`, and closes. Failures are shown inline and re-enable the form.
- The subtitle reads `docker run`; the helper text notes the image must already exist and that named volumes are allowed in the Volumes field.

### 9.9 Inspect drawer

Fetches `GET /api/containers/{id}` on open, pretty-prints the raw object with `JSON.stringify(data, null, 2)` into a `<pre>`, and offers Reload and Copy. Errors render as the standard inline error. Content is escaped by Svelte as text; no HTML is injected.

## 10. Behavioural invariants

These are deliberate product rules, not incidental behaviour. Changes that violate them are regressions.

| ID | Invariant | Where enforced |
| --- | --- | --- |
| I1 | An image with an unknown container count is never reported as used or unused. | `mapImage`, `ImagesView` scope filter |
| I2 | Compose bulk actions apply to every member of the project, not to the filtered or searched subset. | `ContainersView` `members` |
| I3 | Paused containers are unpaused before stop/restart; a paused container "started" is simply resumed. | `bulkAct` |
| I4 | Every destructive action is confirmed, and the copy states what is actually lost. | All views |
| I5 | Container removal states that anonymous volumes are kept. | `remove()` confirm text |
| I6 | Pruning uses only the six fixed targets; no free-form filters reach the daemon. | `/api/prune` |
| I7 | Log tail is clamped to 1…10 000 server-side. | `/logs` route |
| I8 | The browser receives clean text: no Docker frame headers, no ANSI escapes. | `logDemuxer`, `getLogs` |
| I9 | A closed drawer or aborted pull tears down the upstream socket. | `request.signal` → `close()` |
| I10 | Superseded list responses never overwrite newer ones. | `loadToken` |
| I11 | Disk usage is measured only on demand. | `SystemView` effect |
| I12 | Volume sizes use a single verbose list call. | `/api/volumes` |
| I13 | An unsupported `DOCKER_HOST` is an error, never a silent local-socket fallback. | `resolveConnection` |
| I14 | Image removal is never forced. | `removeImage(id, false)` |
| I15 | Compose grouping is driven only by the compose labels. | `mapContainer` |
| I16 | Unknown **image usage** renders as `unknown` and unknown **volume size** as `—`; neither is shown as zero or as "unused". Absent numbers elsewhere are deliberately coerced to `0` (`mapStats`, `mapDiskUsage`, the `?? 0` inventory fallbacks in `SystemView`), so this invariant covers usage and size, not every number on screen. | `mapImage`, `mapVolume`, `formatBytes`, `ImagesView`, `VolumesView` |

## 11. Failure handling

| Condition | Server response | UI surface |
| --- | --- | --- |
| Socket missing, permission denied, refused, unsupported host | `503 { error, hint }` | `/api/system` fails → the offline card replaces the content area, with the message, the hint, a Try again button, and a static checklist (Docker running, group membership, custom socket, WSL2 integration). |
| Daemon `4xx` (missing container, name conflict, in-use volume) | same status, daemon message | Inline error in a dialog, or toast for row actions. |
| Daemon `5xx` or timeout | `502` | Toast/inline message with the daemon or timeout text. |
| Malformed or missing JSON body | route-specific `400` | Inline error in the dialog. |
| List fetch failure while system is healthy | error envelope | Inline error **inside the view**; previously loaded rows are retained in state but the table is replaced by the error block. The sidebar keeps showing the daemon as connected. |
| Follow stream dies (container stopped) | stream ends normally | Badge switches to "stream ended"; no error toast. |
| Follow stream rejected | error envelope before streaming | Follow request throws; badge returns to `ready` with an inline error. |
| Pull layer/registry error | `200` stream with `error` JSON lines | Inline error in the pull dialog; no "Done" panel. |
| Pull HTTP rejection (proxy, 404) | `4xx/5xx` JSON | `pullImage` throws → inline error. |
| User closes drawer mid-stream / closes pull dialog | connection aborted | No error recorded; state discarded. |
| Stats fetch failure | — | Silently ignored; the strip keeps the last sample or stays hidden. |
| Clipboard denied | — | Error toast. |

Errors are never swallowed where they affect user-visible state, with the single documented exception of the optional stats poll.

## 12. Security model

### 12.1 Trust boundary

The Docker socket is root-equivalent on the host. Anything that can call this API can start a privileged container, mount the host filesystem, and take over the machine. Dockside therefore treats **network reachability as authorisation**: there is no login, no session, no per-user data, and no audit log.

### 12.2 Controls present

- **Loopback by default in development**; the production command in the README pins `HOST=127.0.0.1`.
- **No secrets** in the project: no Docker credentials, no registry tokens, no cookies, no `localStorage` usage.
- **No shell execution** and no Docker CLI; every action is a typed Engine API call with URL-encoded path segments.
- **No HTML injection**: log text, inspect JSON, container names, and error messages are rendered as text through Svelte interpolation. ANSI escapes are stripped server-side, so terminal control sequences cannot reach the page.
- **No arbitrary SQL/filesystem access**: the app never reads host files other than the socket.
- **Mutation bodies are JSON**, which forces a CORS preflight for cross-origin `fetch`; `readJsonBody` rejects form-encoded bodies by returning `{}` (route validation then fails with `400`). This is defence by content type, **not** a CSRF token.

### 12.3 Known gaps

| Gap | Consequence | Mitigation |
| --- | --- | --- |
| No authentication or authorisation | Any reachable client is root-equivalent. | Bind to loopback; put an authenticating reverse proxy in front for remote use. |
| No CSRF token and no `Origin`/`Host` validation | A malicious page cannot read responses cross-origin, but a crafted request that survives the preflight/content-type barrier could trigger actions; DNS rebinding is theoretically possible against a loopback service. | Keep the port loopback-only; use a proxy that validates origin and host. |
| No TLS to dockerd | `https://` is rejected as unsupported; remote daemons must be reached through a local tunnel or proxy. | Terminate TLS in a proxy, or use the Unix socket. |
| No rate limiting | A local client can hammer the daemon. | Out of scope for a single-user tool. |
| No security headers (CSP, `X-Frame-Options`) | Clickjacking and injected-content risks if embedded. | Run standalone; add headers at the proxy. |
| Prune is irreversible | Unused volumes and tagged images can be destroyed. | Explicit confirm dialogs with data-loss warnings. |

### 12.4 Recommendations for any non-local deployment

1. Bind the Node server to `127.0.0.1` and expose it through a reverse proxy that terminates TLS and authenticates every request.
2. Restrict access to a single operator or a trusted admin group; the app has no concept of read-only users.
3. Keep the proxy's buffering disabled for the log and pull endpoints (the app already sends `x-accel-buffering: no`, but the proxy must honour it).

## 13. Performance and resource limits

| Concern | Mechanism | Limit |
| --- | --- | --- |
| Idle polling | `refreshKey` interval | 6 s, user-toggleable |
| Upstream calls per poll | `/info`, `/version`, one list | 3 while a list tab is open; 2 on System |
| Disk measurement | `/system/df` | On mount, on Recalculate, after prune; never polled |
| Log snapshot | `tail` clamp | 1…10 000 lines, 60 s timeout |
| Live log buffer | `MAX_LOG_CHARS` | 2 000 000 string characters (not bytes), trimmed to a newline boundary |
| Log DOM updates | 80 ms pending-buffer flush | ≈12 updates/s |
| Log scrolling | `requestAnimationFrame` | At most one scroll per frame |
| Stats | One-shot poll while drawer is open and container active | Every 4 s |
| Pull rendering | 150 ms map → reactive flush | ≈6 updates/s, one row per layer |
| Buffered API timeout | `openUpstream` | 30 s default; 60 s for disk/logs; 120 s for prune |
| Bulk actions | `Promise.all` over members | **Unbounded** concurrency: one request per member, or two when a paused member is stopped or restarted (`unpause` then the action), so a 20-member project peaks at 40 parallel requests |
| Stale response protection | `loadToken`, `runId` | Older responses dropped, not rendered |

Notes:

- Lists are fetched in full and rendered in full; there is no pagination and no row virtualisation. A host with thousands of containers or images renders a large DOM. This is acceptable for the intended single-workstation scope but is the first thing to change for very large hosts.
- The log buffer keeps the newest output and silently discards the oldest, so a long-running follow session never grows memory without bound.
- The pull layer map is bounded by the number of layers in the image, and the completed map is discarded when the dialog closes.
- Every stream is tied to an `AbortController`; navigating away or closing a drawer releases the daemon-side connection rather than leaving it open.

## 14. Accessibility

Implemented:

- Navigation buttons expose `aria-current="page"` for the active section.
- Compose group toggles expose `aria-expanded` and a descriptive title.
- Icon-only buttons carry `aria-label` (e.g. "Remove container api") and titles.
- Decorative SVGs are `aria-hidden="true"` and `focusable="false"`.
- Toast container is `aria-live="polite"`.
- The confirm dialog uses `role="alertdialog"`, `aria-modal="true"`, and `aria-labelledby`.
- Keyboard: `Escape` closes drawers and cancels confirmations; `Enter` confirms a non-destructive confirmation (never a destructive one).
- Visible `:focus-visible` outline on buttons, inputs, and segmented controls.
- State is always conveyed by text as well as colour (badges, status strings, "unused"/"unknown" labels).
- The Run dialog's six fields and the log drawer's Tail select and two checkboxes are wrapped in `<label>` elements, so those labels are programmatically associated.
- The Images, Networks and Volumes views use real `<table>`/`<th>` markup with sticky header cells. The Containers view is a `<div>` grid of `<span>` cells with a sticky `.list-head` and no table semantics.
- The four list-search inputs and the pull dialog's reference input have **no** label or `aria-label`; only the placeholder names them.

Known gaps: no focus trap or focus restoration for the drawer/modal, no skip link, no `aria-busy` on loading regions, no `prefers-reduced-motion` handling for the drawer/toast/modal animations, and no explicit `aria-describedby` for error hints.

## 15. Compatibility and constraints

### 15.1 Runtime

- `engines.node` is `">=20"`. That is a policy floor rather than an API threshold: the server transport uses `node:http`, `node:stream` and `Readable.toWeb` (Node 17+), and the browser client uses the platform `fetch`, `ReadableStream`, `AbortController` and `TextDecoder`.
- Browsers must support `ReadableStream` response bodies, `AbortController`, and `TextDecoder` streaming; current Chrome, Firefox, Edge, and Safari do. A browser without response streaming receives the explicit "This browser cannot stream responses" error for logs/pull; everything else works.
- `navigator.clipboard` requires a secure context; on plain HTTP other than localhost the Copy buttons show an error toast rather than failing silently.

### 15.2 Docker

| Feature | Requirement | Degradation |
| --- | --- | --- |
| All endpoints | Engine API reachable over Unix socket or TCP | `503` with hint |
| Volume size / ref count | API 1.42+ (`/volumes?verbose=true`) | Fields omitted; UI shows `—` and hides the total size |
| Image container count | `Containers` present and `>= 0` | `unknown` badge; excluded from used/unused |
| Compose grouping | `com.docker.compose.project` labels (Compose v2/v1 both set them) | Container appears ungrouped |
| Stats | `cpu_stats`, `precpu_stats`, `memory_stats`, `networks`, `pids_stats` | Missing values become `0`; no error |
| Log framing | Content type or first-frame sniff | Raw text fallback |
| Path versioning | Unversioned paths | Daemon's current API is used; no pinning |

### 15.3 Host platforms

- **Linux:** direct Unix socket, optionally group membership.
- **WSL2:** Unix socket inside the distro; Windows browser via port forwarding.
- **macOS:** needs a running daemon reachable through a socket path Dockside is told about. Docker Desktop normally publishes `~/.docker/run/docker.sock`, selected with `DOCKER_SOCKET` or `DOCKER_HOST=unix://…`, because `/var/run/docker.sock` is often absent. (Environment guidance, not verified by the repository.)
- **Not supported:** Windows named pipes (`npipe://`), SSH (`ssh://`), TLS daemons, Docker contexts, Podman's compatibility socket (untested).

## 16. Verification

### 16.1 Current status

There is no committed automated test suite; the repository ships source, not tests. Verification to date:

| Check | Result |
| --- | --- |
| `npm run check` (`svelte-kit sync` + `svelte-check`) | 0 errors, 0 warnings |
| `npm run build` | exit 0 |
| Temporary stub-daemon smoke tests (run during development, deleted before the commit) | Reported at the time as passing for routing, query filters, `content-length: 0`, multiplexed demux, pull streaming timing, create payload mapping, compose labels and image usage tri-state. **Not reproducible from this revision** — no test files are committed — so this row is a historical note, not evidence. |
| Real daemon end-to-end | **Not verified** — no daemon was available on the development machine |
| Visual check in a browser | **Not performed** — the offline card is the only state observed |

### 16.2 Acceptance matrix for a real daemon

| ID | Scenario | Expected |
| --- | --- | --- |
| A1 | Start app with no daemon | Offline card, message names the socket, Try again re-checks |
| A2 | Run a stopped container | Row state becomes `running`; sidebar count increments |
| A3 | Follow logs of a chatty container | Output appears within ~100 ms batches; badge `live`; no ANSI codes or frame garbage |
| A4 | Stop the container while following | Badge becomes `stream ended`; Refresh shows the final tail |
| A5 | Pull an image with several layers | Per-layer bars advance independently; Done only after the stream closes |
| A6 | Pull a nonexistent tag | Inline error from `errorDetail`; no Done panel |
| A7 | Run image with `8080:80` and `TZ=UTC` | Container created, started, and listed with the port chip |
| A8 | Submit `8080` as a port | Dialog shows `Invalid port mapping "8080"` |
| A9 | Compose project with services partially stopped | Group header shows "n of m up" |
| A10 | Stop all from a group while a filter hides a member | Hidden member is stopped too |
| A11 | Remove a running container | Confirm mentions stop and anonymous volumes; container disappears |
| A12 | Remove an image used by a container | Daemon `409` surfaces as an error toast; image remains |
| A13 | Volume list on API < 1.42 | Sizes show `—`; no `0 B` total |
| A14 | Prune unused volumes with data | Confirm warns of permanent loss; toast reports count and reclaimed size |
| A15 | Close the logs drawer mid-stream | No console errors; daemon-side stream closed |
| A16 | Set `DOCKER_HOST=ssh://host` | `503 Unsupported DOCKER_HOST`, no local-socket fallback |

## 17. Known limitations and extension points

### 17.1 Deliberate limitations

- **No authentication, TLS, or multi-host support.** Security is delegated to the network boundary.
- **No `exec`, image build, Compose file authoring, Swarm, or Docker events.** These would each add a substantially different UI surface.
- **The Run form is intentionally small.** It supports image, name, ports, env, binds/named volumes, and restart policy only; no memory/CPU limits, capabilities, networks, labels, health checks, or `--rm`.
- **Port conflicts are not pre-checked.** The daemon is the authority; its error is shown.
- **Malformed env and volume lines are dropped silently** (only ports are rejected). This keeps pasted configs forgiving, but the user gets no warning that a line was ignored.
- **Bulk actions have no concurrency cap and report only the first failure.**
- **Log follow does not reconnect.** A stopped container ends the stream; the user must refresh.
- **Filters, tab, and collapse state are session-only.** A reload returns to Containers/All/expanded.
- **No light theme and no i18n.** Copy is English and the theme is dark-only.
- **The images empty state still suggests `docker pull` / `docker build`** even though the app now has a Pull button; this is a copy inconsistency, not a missing feature.

### 17.2 Extension points

| Change | Where |
| --- | --- |
| New daemon resource | Add a mapper in `mappers.ts`, a route under `src/routes/api/`, a wrapper in `api.ts`, an entry in the `tabs` array in `+page.svelte` (label, icon, description) **and** a matching `{:else if tab === '…'}` branch in that file's content chain — the `tabs` array alone mounts nothing. |
| New container action | Extend the `paths` table in `containers/[id]/action/+server.ts` and the `ContainerAction` union; the endpoint needs no other change, but the UI still needs a button in `ContainersView`, a `doneLabel` entry, and — if bulk actions should use it — an entry in `isStartable`/`isStoppable` and the `bulkAct` call. |
| New prune target | Add to `PruneTarget`, the `targets` table, `removedItems()`, and `pruneCards`. |
| Authentication | Put it in front (reverse proxy), or add a SvelteKit `handle` hook that checks an operator token before `/api/*`; the client already sends same-origin requests. |
| TLS to dockerd | Extend `resolveConnection` and `openUpstream` with an HTTPS agent; today `https://` is rejected as unsupported. |
| Richer run options | Extend `RunContainerInput`, the validation table, and the create payload; no transport change needed. |
| Large hosts | Add pagination/virtualisation to the tables and a bounded concurrency helper for bulk actions. |

## Appendix A — Sequence diagrams

### A.1 Follow logs

```
Browser            SvelteKit route              docker.ts                 dockerd
  │  GET logs?follow │                            │                        │
  ├─────────────────▶│  openLogStream(path)       │                        │
  │                  ├───────────────────────────▶│  http.request(AF_UNIX) │
  │                  │                            ├───────────────────────▶│
  │                  │                            │◀── 200 + stream ───────┤
  │                  │◀── ReadableStream(demuxed) ─┤                        │
  │◀── text chunks ──┤                            │                        │
  │  (80 ms batches) │                            │                        │
  │  close/abort ────┼───────────────────────────▶│  req.destroy()         │
  │                  │                            ├───────────────────────▶│
```

### A.2 Pull

```
Browser                /api/images/pull              dockerd
  │  POST {reference}     │                            │
  ├──────────────────────▶│ splitReference()           │
  │                       ├── POST /images/create ────▶│
  │                       │◀── 200, NDJSON ────────────┤
  │◀── NDJSON (verbatim) ─┤                            │
  │  parse per line, map layer ids, flush @150 ms      │
  │  stream end ──▶ “Done” (only if no error seen)      │
```

### A.3 Create and start

```
Browser                POST /api/containers           dockerd
  │  {image, ports, env, volumes, policy}              │
  ├──────────────────────▶ validate                    │
  │                       ├── POST /containers/create ▶│
  │                       │◀── { Id, Warnings } ───────┤
  │                       ├── POST /containers/{id}/start ▶
  │◀── { id, warnings } ──┤                            │
```

## Appendix B — Repository layout

```
src/
  app.css                          global theme, shared component classes
  app.html                         document shell, theme-color, favicon
  lib/
    api.ts                         typed fetch client + stream readers
    format.ts                      bytes, relative time, ports, short ids
    types.ts                       shared types (server + client)
    ui.svelte.ts                   toast/confirm stores, error description
    server/
      docker.ts                    Engine API transport, log demux, ANSI strip
      http.ts                      error envelope, tolerant JSON body reader
      mappers.ts                   daemon payload → app types
    components/
      ContainersView.svelte        table, filters, compose groups, bulk actions
      ImagesView.svelte            usage scopes, pull/run/remove
      NetworksView.svelte          list and remove (built-ins protected)
      VolumesView.svelte           size/usage list and remove
      SystemView.svelte            daemon/host cards, disk usage, prune cards
      LogsDrawer.svelte            follow stream, stats strip, copy/save
      InspectDrawer.svelte         raw inspect JSON
      PullDialog.svelte            per-layer pull progress
      RunDialog.svelte             create-and-start form
      Drawer.svelte                shared right-hand panel
      ConfirmHost.svelte           promise-based confirm modal
      Toasts.svelte                toast list
      Icon.svelte                  inline SVG icon set
  routes/
    +layout.svelte                 imports app.css, renders children
    +page.svelte                   shell, tabs, refresh, offline state
    api/
      system/+server.ts            /info + /version
      disk/+server.ts              /system/df
      containers/+server.ts        list, create + start
      containers/[id]/+server.ts   inspect, delete
      containers/[id]/action/+server.ts
      containers/[id]/logs/+server.ts
      containers/[id]/stats/+server.ts
      images/+server.ts            list
      images/[id]/+server.ts       delete
      images/pull/+server.ts       streamed pull
      networks/+server.ts, networks/[id]/+server.ts
      volumes/+server.ts, volumes/[name]/+server.ts
      prune/+server.ts             6 fixed targets
static/favicon.svg
svelte.config.js, vite.config.ts, tsconfig.json, package.json
```

## Appendix C — Glossary

| Term | Meaning here |
| --- | --- |
| Engine API | dockerd's HTTP API, reached over the socket or TCP. |
| Multiplexed stream | Docker's 8-byte frame header format used for non-TTY container logs. |
| Dangling image | An image with no tags (`dangling = tags.length === 0`). |
| Unknown usage | Docker reported `Containers` as `-1` or omitted it; not the same as unused. |
| Compose project | Containers sharing the `com.docker.compose.project` label. |
| One-shot stats | `/stats?stream=false&one-shot=true`, a single CPU/memory sample. |
| Reclaim | `SpaceReclaimed` from a prune response, displayed as a size. |
| Refresh key | Page-owned integer whose change re-runs each view's data effect. |

