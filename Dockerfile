# syntax=docker/dockerfile:1
# docker buildx build --platform linux/amd64,linux/arm64 -t lanna:local .
# The base images come from Docker Hub, which rate-limits shared addresses:
# --build-arg NODE_IMAGE=mirror.gcr.io/library/node:26-bookworm-slim
# --build-arg RUNTIME_IMAGE=mirror.gcr.io/library/debian:bookworm-slim
# --build-arg BUN_IMAGE=mirror.gcr.io/oven/bun:1.5.0-slim use Google's mirror of them.
ARG NODE_IMAGE=node:26-bookworm-slim
ARG BUN_IMAGE=oven/bun:1.5.0-slim
ARG RUNTIME_IMAGE=debian:bookworm-slim

FROM ${BUN_IMAGE} AS bun

FROM ${NODE_IMAGE} AS ytdlp
ARG YTDLP_VERSION=2026.10.26
ARG YTDLP_SHA256_AMD64=767ba9dce7052aa196f8b12652f433d76de128ba168966fa84b6394d5e6c6795
ARG YTDLP_SHA256_ARM64=e87e9533e89fe5889abaa21f5114dfe7756d6aa6219b83551add04d48b18e483
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
	&& rm -rf /var/lib/apt/lists/*
RUN set -eu; \
	case "$(dpkg --print-architecture)" in \
		amd64) asset=yt-dlp_linux; sum="$YTDLP_SHA256_AMD64" ;; \
		arm64) asset=yt-dlp_linux_aarch64; sum="$YTDLP_SHA256_ARM64" ;; \
		*) echo "no yt-dlp build for $(dpkg --print-architecture)" >&2; exit 1 ;; \
	esac; \
	curl -fsSL -o /yt-dlp "https://github.com/yt-dlp/yt-dlp/releases/download/${YTDLP_VERSION}/${asset}"; \
	echo "${sum}  /yt-dlp" | sha256sum -c -; \
	chmod 0755 /yt-dlp

FROM ${NODE_IMAGE} AS build
WORKDIR /src
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock ./
# Electron's install script only downloads the desktop binary, which the server does not use.
# bun installs the musl and the glibc build of a native package side by side; the runtime is
# Debian (glibc), so the musl ones are dropped from the payload after the build.
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .
RUN bun run build \
	&& node scripts/smoke-provider-runtime.mjs \
	&& node scripts/build-server.mjs \
	&& bun build scripts/web-password.ts scripts/remote-code.ts scripts/remote-access-off.ts --target=node --format=esm --outdir=/src/cli --entry-naming='[name].mjs' \
	&& find .next/standalone/node_modules -mindepth 2 -maxdepth 2 -type d \( -name '*-linuxmusl-*' -o -name '*-musl' \) -prune -exec rm -rf {} +

# The node image's npm, corepack and yarn are build tools; the server needs only the node binary.
FROM ${RUNTIME_IMAGE} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates libatomic1 \
	&& rm -rf /var/lib/apt/lists/* /var/cache/debconf/*-old /usr/share/doc /usr/share/man /usr/share/info \
	&& groupadd --gid 10001 lanna \
	&& useradd --uid 10001 --gid 10001 --home-dir /home/lanna --create-home --shell /usr/sbin/nologin lanna \
	&& chmod 0777 /home/lanna \
	&& mkdir -p /data /keys /sheets /app/.next/cache \
	&& chown 10001:10001 /data /keys /sheets \
	&& chmod 1777 /app/.next/cache
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=ytdlp /yt-dlp /usr/local/bin/yt-dlp
COPY --chmod=0755 docker/entrypoint.sh /usr/local/bin/lanna-entrypoint
ENV NODE_ENV=production \
	NEXT_TELEMETRY_DISABLED=1 \
	PORT=3010 \
	HOSTNAME=0.0.0.0 \
	HOME=/home/lanna \
	LANNA_DATA_DIR=/data \
	LANNA_AUTH_FILE=/keys/auth.json \
	LANNA_REPO_CHEATSHEETS_DIR=/sheets
WORKDIR /app
COPY --from=build /src/.next/standalone ./
COPY --from=build /src/.claude/skills/slovak-language ./.claude/skills/slovak-language
COPY --from=build /src/scripts/boot-check.mjs /src/scripts/verify-data.mjs ./
COPY --from=build /src/cli ./cli
USER 10001:10001
EXPOSE 3010
ENTRYPOINT ["lanna-entrypoint"]
CMD ["node", "server.js"]
