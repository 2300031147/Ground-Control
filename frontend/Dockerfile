# Stage 1: Build Vite/React production bundle
FROM node:24-bookworm-slim AS dependencies

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --include=dev --include=optional

COPY index.html vite.config.ts tsconfig.json ./
COPY src ./src

# Windows development runs Vite here and opens COM ports in the native engine.
FROM dependencies AS development
RUN chown node:node /app/node_modules
USER node
ENV CHOKIDAR_USEPOLLING=true
CMD ["node", "node_modules/vite/bin/vite.js", "--host", "0.0.0.0", "--port", "5174", "--strictPort"]

FROM dependencies AS builder
ARG VITE_GCS_API_URL=""
ARG VITE_GCS_API_TOKEN=dev-local-secret-token-change-me
ENV VITE_GCS_API_URL=$VITE_GCS_API_URL \
    VITE_GCS_API_TOKEN=$VITE_GCS_API_TOKEN

RUN npm run typecheck:app && npm run build

# Stage 2: Serve static UI + reverse proxy /api & /ws via Nginx
FROM nginx:1.27-alpine AS runtime

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:80/ >/dev/null 2>&1 || exit 1

CMD ["nginx", "-g", "daemon off;"]
