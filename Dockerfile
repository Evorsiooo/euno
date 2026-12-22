# Euno on any container host (Fly, Oracle, a home server, Cloud Run and similar).
# Build:  docker build -t euno .
# Run:    docker run -p 8080:8080 -v euno-data:/app/data -e SESSION_SECRET=... -e SETUP_CODE=... euno
# Every setting is an environment variable; see docs/architecture/multi-host.md.
# Behind a proxy, set CLIENT_ADDRESS_HEADER to the header your proxy sets with the visitor's address, or every
# visitor counts as one for the rate limits. The app compresses its pages itself.
# Behind a proxy, set CLIENT_ADDRESS_HEADER to the header your proxy sets with the visitor's address, or every
# visitor counts as one for the rate limits. The app compresses its pages itself.
# NOT YET TESTED: no Docker build or run is recorded (roadmap, "Host Tests & Deploy Buttons").

FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:node

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
# Production dependencies only. The app itself is inside the bundle; the libSQL client (native code) is the one package it loads from here.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist/node ./dist/node
COPY --from=build /app/dist/client ./dist/client
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV PORT=8080
EXPOSE 8080
CMD ["node", "dist/node/server.mjs"]
