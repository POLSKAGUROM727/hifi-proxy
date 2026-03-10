# hifi-proxy

A lightweight Node.js proxy server that sits in front of [hifi-api](https://github.com/binimum/hifi-api)
and your music player, solving the two problems that make a pure browser app impossible:

1. **CORS on Tidal CDN** — audio files are fetched server-side and streamed back, so the
   browser never touches Tidal's CDN directly. Seeking works because Range headers are forwarded.
2. **Downloads** — the proxy sets `Content-Disposition: attachment` so the browser saves
   the file instead of playing it in a new tab.

```
Browser  ──→  /api/*        ──→  hifi-api  ──→  Tidal API
         ──→  /proxy?url=…  ──→  Tidal CDN (audio bytes stream back)
         ──→  /             ──→  index.html (player UI)
```

---

## Quick start (Docker — recommended)

```bash
# 1. Clone / copy this folder onto your server
# 2. (Optional) edit docker-compose.yml to change the hifi-api URL or port
docker compose up --build -d
# Player is now at http://your-server-ip:3000
```

To change the hifi-api backend, edit `HIFI_API_URL` in `docker-compose.yml`:

```yaml
environment:
  - HIFI_API_URL=https://api.monochrome.tf   # ← change this
```

---

## Quick start (without Docker)

```bash
node --version   # needs v18+
npm install
node server.js
# or for auto-restart on changes:
node --watch server.js
```

Set the hifi-api URL via environment variable:

```bash
HIFI_API_URL=https://api.monochrome.tf PORT=3000 node server.js
```

---

## Reverse proxy with Nginx (optional)

If you want it on port 80/443 behind a domain:

```nginx
server {
    listen 80;
    server_name music.yourdomain.com;

    location / {
        proxy_pass         http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection 'upgrade';
        proxy_set_header   Host $host;
        proxy_cache_bypass $http_upgrade;

        # Important: allow large audio file proxying
        proxy_buffering    off;
        proxy_read_timeout 300s;
    }
}
```

Then add SSL with `certbot --nginx -d music.yourdomain.com`.

---

## Environment variables

| Variable       | Default                        | Description                          |
|----------------|--------------------------------|--------------------------------------|
| `PORT`         | `3000`                         | Port the proxy listens on            |
| `HIFI_API_URL` | `https://api.monochrome.tf`    | hifi-api backend URL                 |

---

## Notes

- The player at `public/index.html` auto-detects whether it's being served from
  this proxy (via `http://`) or opened as a local file (`file://`). In proxy mode
  it uses `/api/*` and `/proxy?url=…` routes. In file mode it falls back to direct
  API calls (streaming and downloads won't work in file mode).
- No Tidal credentials are stored here — auth lives in your hifi-api instance.
- The `/proxy` endpoint only allows Tidal CDN domains (`*.audio.tidal.com`,
  `resources.tidal.com`). Other domains are rejected with a 403.
