FROM oven/bun:1-alpine
WORKDIR /app
COPY server.mjs ./
COPY public ./public
# uid 1000 = the "agent" user that owns the data; the chat outbox belongs to it as well.
USER 1000:1000
ENV PORT=3000 DATA_DIR=/data OUTBOX_DIR=/outbox
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["bun", "server.mjs"]
