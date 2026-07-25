FROM node:22.23.0-alpine AS builder

WORKDIR /opt/cvallance/mongo-k8s-sidecar

COPY package.json package-lock.json ./

RUN npm install --omit=dev

FROM node:22.23.0-alpine

LABEL maintainer="Charles Vallance <vallance.charles@gmail.com>"

# Upgrade Alpine packages to fix OpenSSL/musl/busybox CVEs, and drop the
# bundled npm CLI: it's only needed to install deps (done in the builder
# stage) and its own vendored dependencies (tar, sigstore, etc.) otherwise
# ship unused CVEs in the runtime image.
RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

WORKDIR /opt/cvallance/mongo-k8s-sidecar

COPY --from=builder /opt/cvallance/mongo-k8s-sidecar/node_modules ./node_modules
COPY package.json ./
COPY ./src ./src

CMD ["node", "src/index.js"]
