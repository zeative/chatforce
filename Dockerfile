FROM debian:trixie-slim

ARG DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends tmux curl ca-certificates git gh unzip procps less jq \
 && rm -rf /var/lib/apt/lists/*

ENV BUN_INSTALL=/usr/local
RUN curl -fsSL https://bun.sh/install | bash

# Installed outside $HOME because /home/agent is a volume that would hide it. Update by rebuilding the image.
RUN curl -fsSL https://claude.ai/install.sh | HOME=/opt/claude bash \
 && chmod -R a+rX /opt/claude \
 && ln -s /opt/claude/.local/bin/claude /usr/local/bin/claude
ENV DISABLE_AUTOUPDATER=1

RUN useradd -m -u 1000 -s /bin/bash agent
COPY --chown=agent:agent workspace/ /opt/workspace/
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/entrypoint.sh

USER agent
WORKDIR /home/agent
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
