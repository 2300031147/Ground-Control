# Stage 1: Build TypeScript & generate MAVLink protocol definitions
FROM node:24-bookworm-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY third-party ./third-party

RUN npm run generate:mavlink && npm run build

# Stage 2: Production runtime
FROM node:24-bookworm-slim AS runtime

WORKDIR /app

ENV NODE_ENV=production \
    GCS_CONTAINER=docker \
    GCS_HOST=0.0.0.0 \
    GCS_PORT=48080 \
    GCS_DB_PATH=/app/data/gcs.sqlite \
    GCS_RECORDINGS_DIR=/app/recordings \
    GCS_CORS_ORIGIN=http://localhost:5173 \
    GCS_ALLOW_FLIGHT_CONTROL=false

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

RUN mkdir -p /app/data /app/recordings && chown -R node:node /app

USER node

EXPOSE 48080/tcp
EXPOSE 14550/udp

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "const port=Number(process.env.GCS_PORT||48080);const tok=process.env.GCS_API_TOKEN;if(tok){fetch('http://127.0.0.1:'+port+'/api/health',{headers:{Authorization:'Bearer '+tok}}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1));}else{const net=require('node:net');const s=net.connect(port,'127.0.0.1',()=>{s.end();process.exit(0);});s.on('error',()=>process.exit(1));}"

CMD ["node", "dist/api/server-main.js"]
