# The agent container: Claude Code, Bun, Node.js, uv, git and gh, as a normal user.
FROM node:24-trixie-slim AS node
FROM ghcr.io/astral-sh/uv:0.9 AS uv

FROM debian:trixie-slim

ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends tmux curl ca-certificates git gh unzip procps less jq ripgrep python3 openssh-client \
 && rm -rf /var/lib/apt/lists/*

# A browser for screenshots and the Playwright tool, about 700 MB. Leave it out with
#   docker compose build --build-arg BROWSER=no chatforce
ARG BROWSER=yes
RUN [ "$BROWSER" = no ] || { apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-color-emoji \
 && rm -rf /var/lib/apt/lists/*; }

# Node.js for what the team builds and for tools started with npx, uv for tools started with uvx.
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
COPY --from=uv /uv /uvx /usr/local/bin/
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

ENV BUN_INSTALL=/usr/local
RUN curl -fsSL https://bun.sh/install | bash

# Installed outside $HOME because /home/agent is a volume that would hide it. Update by rebuilding the image.
RUN curl -fsSL https://claude.ai/install.sh | HOME=/opt/claude bash \
 && chmod -R a+rX /opt/claude \
 && ln -s /opt/claude/.local/bin/claude /usr/local/bin/claude
ENV DISABLE_AUTOUPDATER=1 PLAYWRIGHT_MCP_EXECUTABLE_PATH=/usr/bin/chromium BUN_INSTALL_CACHE_DIR=/home/agent/.bun/cache

RUN useradd -m -u 1000 -s /bin/bash agent
COPY --chown=agent:agent workspace/ /opt/workspace/
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh

USER agent
# The web app mounts this folder of the volume by itself, so it has to exist before that starts. A new volume begins
# with it; the entrypoint makes it in an older one.
RUN mkdir -p /home/agent/hq-outbox/settings /home/agent/hq-outbox/att
WORKDIR /home/agent
# Healthy = the web app can start: the outbox is there and the services are up.
HEALTHCHECK --interval=30s --start-period=60s --start-interval=1s --timeout=5s \
  CMD test -d "$HOME/hq-outbox/settings" && tmux has-session -t =svc-settings
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
