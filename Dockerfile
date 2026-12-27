# Euno on any container host (Fly, Oracle, a home server, Cloud Run and similar).
# With HTTPS, the easy way: compose.yaml (docs/setup.md). By hand:
# Build:  docker build -t euno .
# Run:    docker run -p 8080:8080 -v euno-data:/app/data euno     (the setup code is printed in the log)
# What the site needs to run is an environment variable (docs/architecture/multi-host.md); service keys are typed on the site.
# The volume at /app/data holds the database and the audio and pictures (/app/data/media), unless a bucket is added on the site.
# Behind a proxy, set CLIENT_ADDRESS_HEADER to the header your proxy sets with the visitor's address, or every
# visitor counts as one for the rate limits. The app compresses its pages itself.
# Built and started once with compose.yaml on one machine (2026-12-27); not yet run on a public server or another host
# (roadmap, "Host Tests & Deploy Buttons").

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
