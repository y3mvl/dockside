# Dockside

A lightweight web UI for Docker on Linux and WSL2. It replaces the handful of `docker` commands you reach for all day with a browser page: containers, images, networks, volumes, logs and pruning.

Built with SvelteKit (Svelte 5) and the Node adapter. There is no database and no extra service: SvelteKit server routes talk straight to the Docker Engine API over the local Unix socket (or TCP, if you set `DOCKER_HOST`).

## What it can do

- **Containers** — list running and stopped containers, start / stop / restart / pause / resume, remove (with confirmation), inspect raw JSON, and a streamed log viewer (tail size, timestamps, follow, copy, save to file) with CPU, memory, network and PID stats. Compose projects are grouped with start / stop / restart-all, and the Run form covers name, ports, environment, volumes and restart policy.
- **Images** — list images with tags, IDs, size, age and container usage; filter used/unused; pull images with per-layer progress; run a container from an image; remove images.
- **Networks** — list driver, scope, subnet and attached container count; remove user-defined networks.
- **Volumes** — list size, usage count and mountpoint; remove volumes with a data-loss warning.
- **System** — daemon version, API version, host details, disk usage (`docker system df`), and safe prune actions:
  - stopped containers
  - dangling images
  - all unused images
  - unused networks
  - unused volumes
  - build cache

The UI auto-refreshes every 6 seconds (toggle in the header), runs entirely on your machine, and needs no Docker CLI at runtime.

## Requirements

- Node.js 20 or newer
- Docker Engine on Linux, or Docker Desktop on Windows with WSL2 integration enabled

## Run it

```bash
npm install
npm run dev
```

Open <http://localhost:5173>.

For a production-style server:

```bash
npm run build
HOST=127.0.0.1 PORT=3000 node build
```

Then open <http://localhost:3000>.

### WSL2

1. In Docker Desktop: **Settings → Resources → WSL integration**, enable your distro.
2. Inside WSL, `ls -l /var/run/docker.sock` should succeed.
3. Run `npm run dev` inside WSL and open the printed URL in your Windows browser (`http://localhost:5173` normally works through WSL port forwarding).

### Socket permissions

If the page reports *Permission denied* for `/var/run/docker.sock`, add yourself to the `docker` group and start a new login session:

```bash
sudo usermod -aG docker "$USER"
# log out and back in, then:
docker info
```

## Configuration

| Variable        | Default                   | Purpose                                                                 |
| --------------- | ------------------------- | ----------------------------------------------------------------------- |
| `DOCKER_HOST`   | unset                     | `unix:///var/run/docker.sock` or `tcp://127.0.0.1:2375`                  |
| `DOCKER_SOCKET` | `/var/run/docker.sock`    | Socket path used when `DOCKER_HOST` is unset                              |
| `HOST`          | `0.0.0.0` (adapter-node)  | Bind address for the built server; use `127.0.0.1` to keep it local       |
| `PORT`          | `3000`                    | Port for the built server                                                 |

TLS-protected TCP daemons are not supported; use the local socket.

## Security note

Anything that can reach this UI can control the Docker daemon, which is effectively root on the host. Keep it bound to `127.0.0.1` (the dev server already does) and do not expose it to a network or the internet without putting an authenticating proxy in front of it.

## Project layout

```
src/lib/server/docker.ts       minimal Docker Engine API client (Unix socket / TCP)
src/lib/server/mappers.ts      Docker payload -> app types
src/lib/server/http.ts         API error mapping
src/routes/api/*/+server.ts    REST endpoints used by the UI
src/lib/components/*.svelte    views and drawers
src/routes/+page.svelte        shell, tabs, connection state
```

API routes map closely to the CLI:

| UI action                | Endpoint                                        |
| ------------------------ | ----------------------------------------------- |
| `docker ps -a`           | `GET /api/containers?all=1`                      |
| `docker start/stop/...`  | `POST /api/containers/{id}/action`               |
| `docker logs`            | `GET /api/containers/{id}/logs`                  |
| `docker stats` (one shot)| `GET /api/containers/{id}/stats`                 |
| `docker inspect`         | `GET /api/containers/{id}`                       |
| `docker images`          | `GET /api/images`                                |
| `docker pull`            | `POST /api/images/pull` (streamed JSON lines)    |
| `docker run`             | `POST /api/containers`                           |
| `docker network ls`      | `GET /api/networks`                              |
| `docker volume ls`       | `GET /api/volumes`                               |
| `docker system df`       | `GET /api/disk`                                  |
| `docker * prune`         | `POST /api/prune` with `{ "target": "..." }`     |
