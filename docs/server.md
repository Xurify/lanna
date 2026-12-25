# Running Lanna on an always-on machine

This guide puts the server on a machine that stays on, so the phone and the iPad work while the PC is off. The plan and the reasons are in [plans/always-on-server.md](plans/always-on-server.md) and [research/always-on-server.md](research/always-on-server.md). The decision is E91.

The server runs as a container. The image holds the app, Node and yt-dlp, and no browser: nothing in the server starts one. Your data, keys and cheatsheets stay in three folders on the machine and never go into the image.

```
/srv/lanna/            LANNA_HOME: everything that is yours
  data/  keys/  sheets/      mounted into the container
  backups/  state/  logs/    made by the scripts
  repo/                      the git checkout (compose.yaml, scripts, .env)
```

## 0. Three checks first (about 10 minutes)

Run these before you set anything up. They decide where the server goes.

1. **YouTube from the VPS.** Watch needs YouTube to accept the machine's address. On the VPS:

   ```bash
   curl -L -o /tmp/yt-dlp https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux && chmod +x /tmp/yt-dlp
   ```

   ```bash
   /tmp/yt-dlp --skip-download --list-subs "https://www.youtube.com/watch?v=jNQXAC9IVRw"
   ```

   A table of subtitle languages means YouTube accepts the address today. "Sign in to confirm you're not a bot" means it does not, and Watch could not prepare new videos from that machine (videos already prepared still play). Run it two or three times over a day, because an address's reputation changes. Home addresses (the NAS) are usually accepted.

2. **Memory on the VPS.** Run `free -h` and read the `available` column. The app uses about 260 MiB idle (measured). The compose file caps the container at 2 GB. Building the image needs about 3 GB, so build elsewhere if `available` is under that (section 2, step 8 shows how).
3. **The NAS model.** In DSM open Control Panel → Info Center and note the model and the memory. Then open Package Center and look for **Container Manager**. If it is not offered, the NAS cannot run the server. Most Plus models can; j and value models often cannot. An ARM model needs the image built for arm64 (section 2, step 8).

## 1. The VPS

1. **Docker.** Install Docker Engine and the compose plugin from Docker's own instructions for your distribution. Check with `docker compose version`.
2. **A user for the server.** One user owns the files and runs the scripts. Its number is 10001, the same as the user inside the container, so no file ever needs a different owner.

   ```bash
   sudo useradd --system --uid 10001 --create-home --home-dir /srv/lanna --shell /usr/sbin/nologin lanna
   sudo usermod -aG docker lanna
   sudo -u lanna mkdir -p /srv/lanna/data /srv/lanna/keys /srv/lanna/sheets
   ```

   Membership of the `docker` group is the same as root on this machine. If flags.games runs here, keep that in mind; rootless Docker avoids it but is a separate setup.

3. **The code.**

   ```bash
   sudo -u lanna git clone https://github.com/Xurify/lanna.git /srv/lanna/repo
   ```

   If the repository is private, the server needs a read-only deploy key (GitHub → the repository's Settings → Deploy keys), and the clone uses the `git@github.com:` address.

4. **Settings.** Create `/srv/lanna/repo/.env` (it is not in git):

   ```
   LANNA_HOME=/srv/lanna
   TZ=Europe/Bratislava
   ```

   For a public address (7b) add `LANNA_PUBLIC_HOST` and `LANNA_PROXY_SECRET` as shown there. Other settings, all optional: `LANNA_PORT` (default 3010), `LANNA_MEM_LIMIT` (default 2g), `LANNA_YOUTUBE_PROXY` (optional `http://`, `https://`, `socks5://` or `socks5h://` relay for YouTube and `yt-dlp` YouTube calls only; off by default), `LANNA_UPDATE_YTDLP=1` (update yt-dlp each time the container starts, instead of using the version pinned in the image), `LANNA_DOCKER_BUILD_ARGS` (extra `docker build` arguments, such as `--build-arg NODE_IMAGE=mirror.gcr.io/library/node:26-bookworm-slim --build-arg RUNTIME_IMAGE=mirror.gcr.io/library/debian:bookworm-slim --build-arg BUN_IMAGE=mirror.gcr.io/oven/bun:1.5.0-slim` when Docker Hub refuses with "429 Too Many Requests").

5. **First start.** The update script builds the image, runs the boot check, and starts the container (use `node /srv/lanna/repo/scripts/server-update.mjs` or `/srv/lanna/repo/scripts/update-server.sh`):

   ```bash
   sudo -u lanna node /srv/lanna/repo/scripts/server-update.mjs
   ```

   The first build takes several minutes. Afterwards, `sudo -u lanna node /srv/lanna/repo/scripts/server-update.mjs status` shows what runs.

6. **The port.** The container's port is published on the VPS's loopback only (`127.0.0.1:3010`). Never change that to `3010:3010`: Docker writes its own firewall rules, so ufw would not stop the world from reaching it.
7. **Reaching it.** Two ways.

   **a. Over Tailscale (works now).** Install Tailscale on the VPS and sign in, then run `tailscale serve --bg 3010`. The first pairing code has to come from "this computer", and the VPS has no window. Open an SSH tunnel from the PC, and use the app through it once:

   ```bash
   ssh -L 3010:127.0.0.1:3010 you@your-vps
   ```

   Open `http://localhost:3010` on the PC, go to Settings → Devices, turn on Remote access, and make a code. Then pair the phone and the iPad through the Tailscale address, as in [remote-access.md](remote-access.md). `docker compose exec lanna node cli/remote-code.mjs` prints a pairing code on the server, so the tunnel is only needed if you prefer Settings.

   **b. A public address with a password.** The app at `https://learn.example.com`, with no Tailscale app on the phone. The rules are in E93; the proxy details and the day-to-day commands are in [remote-access.md](remote-access.md#at-a-public-address-a-server-with-a-domain).

   1. Make a secret that only the proxy and the app know, and add both lines to `/srv/lanna/repo/.env`:

      ```bash
      openssl rand -hex 32
      ```

      ```
      LANNA_PUBLIC_HOST=learn.example.com
      LANNA_PROXY_SECRET=<the 64 characters from the command above>
      ```

   2. Add a DNS record for `learn.example.com` that points at the VPS, and add the name to the reverse proxy flags.games already uses. Every header line matters: the app refuses a request that lacks the secret, the right `Host`, or `X-Forwarded-Proto https`.

      Caddy (not run):

      ```
      learn.example.com {
      	reverse_proxy 127.0.0.1:3010 {
      		header_up Host {host}
      		header_up X-Forwarded-Host {host}
      		header_up X-Forwarded-Proto https
      		header_up X-Lanna-Proxy-Secret "<the same 64 characters>"
      	}
      }
      ```

      nginx (certificates from certbot; the headers were run against nginx 1.24 on plain HTTP):

      ```
      server {
      	listen 80;
      	server_name learn.example.com;
      	return 301 https://$host$request_uri;
      }
      server {
      	listen 443 ssl;
      	http2 on;
      	server_name learn.example.com;
      	ssl_certificate     /etc/letsencrypt/live/learn.example.com/fullchain.pem;
      	ssl_certificate_key /etc/letsencrypt/live/learn.example.com/privkey.pem;
      	client_max_body_size 13m;
      	location / {
      		proxy_pass http://127.0.0.1:3010;
      		proxy_http_version 1.1;
      		proxy_set_header Host $host;
      		proxy_set_header X-Forwarded-Host $host;
      		proxy_set_header X-Forwarded-Proto https;
      		proxy_set_header X-Forwarded-For $remote_addr;
      		proxy_set_header X-Real-IP $remote_addr;
      		proxy_set_header X-Lanna-Proxy-Secret "<the same 64 characters>";
      		proxy_set_header Connection "";
      		proxy_buffering off;
      		proxy_read_timeout 300s;
      	}
      }
      ```

      `proxy_buffering off` and the long read timeout are for the tutor's streaming answers. `client_max_body_size` is above the 12 MB cap on a spoken line (12.25 MB with multipart framing).

   3. Start the container with the new settings, then set the password. It asks twice and shows nothing as you type. The first password also turns web access on:

      ```bash
      cd /srv/lanna/repo
      sudo -u lanna docker compose up -d
      sudo -u lanna docker compose exec lanna node cli/web-password.mjs
      ```

      The same container ships `node cli/remote-code.mjs` (prints a pairing code for a Tailscale device) and `node cli/remote-access-off.mjs` (immediately disables web/remote access and revokes every session).

   4. Open `https://learn.example.com`, sign in, and on the phone choose Share, then Add to Home Screen.

   **c. If YouTube blocks the VPS address (optional relay).** Set `LANNA_YOUTUBE_PROXY` in `/srv/lanna/repo/.env` to a small HTTP or SOCKS5 proxy running on your home NAS over Tailscale (for example `LANNA_YOUTUBE_PROXY=socks5h://nas.your-tailnet.ts.net:1080` or `LANNA_YOUTUBE_PROXY=http://nas.your-tailnet.ts.net:8888`), then recreate the container (`docker compose up -d`). Only YouTube caption/metadata/Discover/oEmbed fetches and `yt-dlp` YouTube calls use this proxy; TikTok, AI providers, and normal web fetches stay direct. Leave it unset when the VPS address works.

8. **Updates and backups on a timer.** As root, create these four files.

   `/etc/systemd/system/lanna-update.service`:

   ```
   [Unit]
   Description=Update Lanna to the newest main
   After=docker.service network-online.target
   Wants=network-online.target

   [Service]
   Type=oneshot
   User=lanna
   ExecStart=/srv/lanna/repo/scripts/update-server.sh
   SuccessExitStatus=75
   ```

   `/etc/systemd/system/lanna-update.timer`:

   ```
   [Unit]
   Description=Check for a newer Lanna every 10 minutes

   [Timer]
   OnBootSec=5min
   OnUnitActiveSec=10min

   [Install]
   WantedBy=timers.target
   ```

   `/etc/systemd/system/lanna-backup.service`:

   ```
   [Unit]
   Description=Back up the Lanna data

   [Service]
   Type=oneshot
   User=lanna
   ExecStart=/srv/lanna/repo/scripts/backup-data.sh backup --push-to nas-user@your-nas:/volume1/lanna-backups
   ```

   `/etc/systemd/system/lanna-backup.timer`:

   ```
   [Unit]
   Description=Back up the Lanna data every night

   [Timer]
   OnCalendar=*-*-* 03:30:00
   RandomizedDelaySec=15min
   Persistent=true

   [Install]
   WantedBy=timers.target
   ```

   Then `sudo systemctl daemon-reload && sudo systemctl enable --now lanna-update.timer lanna-backup.timer`. The `--push-to` part copies the snapshots to the NAS over ssh; it needs a key for the `lanna` user that the NAS accepts (`ssh-copy-id`). Leave `--push-to` out for a local-only backup. Read the results with `journalctl -u lanna-update` and `/srv/lanna/logs/update.log`.

## 2. The Synology NAS

Everything in section 1 applies, with these changes. Nothing here has been run on a NAS yet.

1. **Packages.** In Package Center install Container Manager, Tailscale, and Git Server (it provides `git`). Sign Tailscale in to your account.
2. **A shared folder.** In Control Panel → Shared Folder create `lanna`. Turn on snapshots for it in Snapshot Replication (daily, keep 14 or more). Inside it make `data`, `keys`, `sheets` and `backups`.
3. **Who owns the files.** Over SSH, run `id your-user` and note the numbers. Put them in `.env` as `LANNA_UID` and `LANNA_GID`, and make that user the owner of the three folders. The container starts with an error that names the folder when it cannot write to one.
4. **The code.** Clone the repo into `/volume1/docker/lanna-repo` and create `.env` there with `LANNA_HOME=/volume1/lanna`, `LANNA_UID`, `LANNA_GID` and `TZ`.
5. **Docker needs root on DSM.** Run the scripts as root (`sudo -i`). The first start is `bash scripts/update-server.sh`.
6. **Tailscale.** The package's command is `/var/packages/Tailscale/target/bin/tailscale`. Run `serve --bg 3010` with it, and pair as in section 1, step 7a.
7. **Timers.** Systemd is not available to you. In Control Panel → Task Scheduler create two scheduled tasks, run as root. The first runs every 10 minutes: `cd /volume1/docker/lanna-repo && bash scripts/update-server.sh`. The second runs daily at 03:30: `cd /volume1/docker/lanna-repo && bash scripts/backup-data.sh backup`. Add a Hyper Backup task for `lanna/backups` to an external disk or cloud if you want a copy off the box.
8. **If the NAS is too small to build.** Build on the PC (Docker Desktop), then load the image on the NAS. Use `linux/arm64` for an ARM model:

   ```bash
   docker buildx build --platform linux/amd64 -t lanna:manual --output type=docker,dest=lanna.tar .
   ```

   Copy `lanna.tar` to the NAS, run `docker load -i lanna.tar` there, then put `LANNA_IMAGE=lanna:manual` in `.env` and run `docker compose up -d`. The update script is not used in this case, so updates are manual.

## 3. Moving your data from the PC

The order matters. The point is that two copies never run at the same time, and the PC's copy is the last thing to change.

1. Quit Lanna on the PC, including the desktop window.
2. Copy these from the PC's project folder to your own login on the server (PowerShell has `scp`), because the `lanna` user cannot log in:
   - the `data` folder;
   - `auth.json`;
   - `subscriptions.json`, but only if it exists.

   ```powershell
   ssh you@your-vps mkdir lanna-import
   scp -r data auth.json you@your-vps:lanna-import/
   ```

   Then on the server, put them in place:

   ```bash
   sudo cp -a ~/lanna-import/data/. /srv/lanna/data/
   sudo cp ~/lanna-import/auth.json /srv/lanna/keys/auth.json
   ```

   Keys that exist only in `.env.local` do not move. Enter them in Settings → API keys on the server afterwards. Do not paste keys into a chat (E5).

3. Give the files to the container's user, then delete the import folder:

   ```bash
   sudo chown -R 10001:10001 /srv/lanna/data /srv/lanna/keys
   rm -r ~/lanna-import
   ```

4. Start the server (section 1, step 5) and open it. Check Today, your streak and one lesson.
5. Only then, on the PC, rename the `data` folder to `data-moved-<date>`, so nothing on the PC can write to it again.

## 4. Rollback and the restore drill

**Roll back an update.** `node scripts/server-update.mjs rollback` (or `scripts/update-server.sh rollback`) switches to the previous image and checks out its commit. The commit you rolled back from is not deployed again until a newer commit arrives, or you run the update with `--force`. `rollback <tag>` picks an older image from the three that are kept (`status` lists them).

**What happens by itself.** A build that fails, a boot check that fails, and a container that never turns healthy all leave the old version running (the last one switches back to it). The reason is in `logs/update.log`.

**Restore drill.** Do this once, now, and again after any change to the backup. The one-command drill restores `latest` into a temporary folder, parses every JSON and JSONL file, and cleans up afterwards:

```bash
sudo -u lanna node /srv/lanna/repo/scripts/restore-drill.mjs
```

Or inspect and keep a restored copy by hand:

```bash
sudo -u lanna /srv/lanna/repo/scripts/backup-data.sh list
```

```bash
sudo -u lanna /srv/lanna/repo/scripts/backup-data.sh restore latest --into /srv/lanna/restore-test
```

The restore reads every JSON file back and prints the count with problems. To see it in the app, start a throwaway container on the restored copy and open it through an SSH tunnel to port 3020:

```bash
docker run --rm -p 127.0.0.1:3020:3010 --read-only --tmpfs /tmp:exec,mode=1777 --tmpfs /app/.next/cache:mode=1777 -v /srv/lanna/restore-test/data:/data -v /srv/lanna/restore-test/keys:/keys -v /srv/lanna/restore-test/sheets:/sheets lanna:local
```

Use the image tag `update-server.sh status` shows if `lanna:local` does not exist. Delete `restore-test` afterwards.

**Reading the backup's exit code.** 0 is done. 3 means a JSON file stopped parsing since the night before; the snapshot is kept, and `DAMAGED` inside it names the files. 4 means the copy to the other machine failed while the local snapshot is fine. Damage the app already tolerated (it skips unreadable lines) does not raise 3 again, only new damage does.

## 5. How the app sees a request

Read this before you make the server public.

- The container sees every connection from Docker's bridge address (`172.17.0.1` here), whatever the real sender. The app never uses the sender's address.
- **Without `LANNA_PUBLIC_HOST` (Tailscale, or this computer).** The app decides from the `Host` header and the headers a proxy adds (`Forwarded`, `X-Real-IP`, Tailscale's identity headers). A request with a loopback `Host` and none of those headers is treated as coming from this computer, and is let in without pairing. A request addressed to a public name is refused (403), and so is a loopback `Host` that carries `X-Real-IP` or `Forwarded`.
- **With `LANNA_PUBLIC_HOST` set.** Nothing counts as this computer, whatever the `Host`. A request passes the gate only if it carries `LANNA_PROXY_SECRET` in `X-Lanna-Proxy-Secret`, names the public host in both `Host` and `X-Forwarded-Host`, and has `X-Forwarded-Proto: https`. Anything else gets 403. A request that passes still needs a session: pages go to `/login`, the API answers 401, and a change must come from the page's own origin.
- So a reverse proxy that leaves `Host` at its default (nginx sends `127.0.0.1:3010` when you leave out `proxy_set_header Host $host`) is refused, not let in.
- The boot check starts the server twice. The second time is in public mode: it sets a throwaway password with the bundled command, then checks the refusals above, signs in over HTTP with the proxy's headers set by hand, and checks the cookie and the API. The update script will not switch to an image that fails it.

**After you point a name at the server, test it from a machine outside the VPS, such as your phone on mobile data:**

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://learn.example.com/api/settings
```

It must print 401, 403 or a redirect (301 to 308), never 200. Do the same for `/`.

## 6. What is not verified

Checked on the build machine (Docker 29, Debian-based image, x86-64; its network re-signs HTTPS, so the image was built from a copy of the Dockerfile that trusts that certificate): the image builds; the boot check, including public mode and a sign-in, passes inside it with no network, a read-only filesystem, no capabilities and user 10001; compose starts it healthy with the port on loopback only; a connection through the host's other address is refused; the container refuses to start with a clear message when a mounted folder is not writable; `update-server.sh` runs update, a second update, rollback and the skip after a rollback against real Docker; backup and restore run on real files; the tests in `tests/server-scripts.test.ts` run the scripts against temporary git repos, a stand-in `docker` and real rsync.

Not checked:

- A real NAS: Container Manager, the Tailscale package's command, `flock` and `rsync` on DSM, Task Scheduler, snapshots, Hyper Backup.
- Anything on the VPS: your Docker version, a reverse proxy in front of the container (the Caddy and nginx snippets were not run), certbot, and whether YouTube accepts the address.
- An arm64 image. The Dockerfile has a checksum for the arm64 yt-dlp (read from the release's checksum list, not downloaded), and the lockfile has the arm64 native packages, but no arm64 build was made.
- The systemd units. There is no systemd here.
- `LANNA_UPDATE_YTDLP=1` when it succeeds. Here the update failed because this machine's network replaces TLS certificates, so only the fallback to the pinned version ran.
- `--push-to` over ssh. It ran against a local folder; the ssh path was only run to the point of failing.
- Memory while the tutor drives Chromium, and how a 2 GB cap fares under that.
- Moving real data. Nothing was moved from the PC.
- The public address on a real domain: a certificate, a real reverse proxy in front of this image, Caddy at all (nginx 1.24 was run in front of the app on plain HTTP, not in front of this image), and a phone. The boot check runs the gate and the sign-in inside the image over plain HTTP, with the proxy's headers set by hand.
