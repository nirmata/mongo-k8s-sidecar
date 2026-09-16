FROM node:22.23.2-alpine AS builder

WORKDIR /opt/cvallance/mongo-k8s-sidecar

COPY package.json package-lock.json ./

# 'npm ci' installs strictly from the lockfile and fails if it has drifted from
# package.json, so the pinned versions that resolve the CVEs cannot be silently
# floated at build time.
RUN npm ci --omit=dev

FROM node:22.23.2-alpine

LABEL maintainer="Charles Vallance <vallance.charles@gmail.com>"

# Upgrade Alpine packages to fix OpenSSL CVEs, and drop the bundled npm CLI:
# it's only needed to install deps (done in the builder stage) and its own
# vendored dependencies (tar, sigstore, etc.) otherwise ship unused CVEs in
# the runtime image. Explicit >= pins ensure CI cannot ship stale libssl even
# when the node:22-alpine base layer is cached from an older index.
RUN apk update \
    && apk add --no-cache --upgrade \
         'libcrypto3>=3.5.8-r0' \
         'libssl3>=3.5.8-r0' \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

WORKDIR /opt/cvallance/mongo-k8s-sidecar

COPY --from=builder /opt/cvallance/mongo-k8s-sidecar/node_modules ./node_modules
COPY package.json ./
COPY ./src ./src

CMD ["node", "src/index.js"]
