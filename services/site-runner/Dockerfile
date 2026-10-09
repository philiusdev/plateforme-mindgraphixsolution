FROM node:22-alpine@sha256:0a7108bf6c7bf5de370ffb1a3ed6be93d405b43ff159f681a8d18c0e2bc2e402

RUN apk add --no-cache docker-cli

WORKDIR /app
COPY --chown=node:node docker-daemon.mjs docker-runtime.mjs nonce-store.mjs policy.mjs server.mjs ./
USER node

ENV HOST=0.0.0.0
ENV PORT=8787
EXPOSE 8787

CMD ["node", "server.mjs"]
