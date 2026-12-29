# Debian rather than Alpine: the embedding library needs glibc.
FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN ONNXRUNTIME_NODE_INSTALL=skip npm ci
COPY tsconfig*.json ./
COPY src ./src
RUN npm run build

FROM node:22-slim AS dashboard
WORKDIR /dashboard
COPY dashboard/package*.json ./
RUN npm ci
COPY dashboard ./
RUN npm run typecheck && npm run build

FROM node:22-slim
WORKDIR /app
COPY package*.json ./
# Embeddings run on the CPU, so skip the large download for NVIDIA cards.
RUN ONNXRUNTIME_NODE_INSTALL=skip npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=dashboard /dashboard/dist ./dashboard/dist
# A new volume mounted here gets this owner, so the worker can save the embedding model in it.
RUN mkdir /models && chown node /models
USER node
CMD ["node", "dist/api.js"]
