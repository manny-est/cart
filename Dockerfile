FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY src ./src
COPY public ./public
COPY scripts ./scripts
RUN npm run build && npm prune --omit=dev

FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS runtime
ARG SOURCE_COMMIT=unknown
ARG VERSION=dev
LABEL org.opencontainers.image.title="Cart" \
      org.opencontainers.image.description="Shared-course golf cart co-op, Red vs Blue and phone/API controls" \
      org.opencontainers.image.source="https://github.com/manny-est/cart" \
      org.opencontainers.image.url="https://github.com/manny-est/cart" \
      org.opencontainers.image.version=$VERSION \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.revision=$SOURCE_COMMIT
ENV NODE_ENV=production PORT=3000 DATA_PATH=/data/cart.sqlite
WORKDIR /app
COPY --from=build /app/package*.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/src ./src
COPY LICENSE ./LICENSE
COPY third_party ./third_party
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.mjs"]
