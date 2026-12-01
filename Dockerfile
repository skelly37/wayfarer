# ── stage 1: build frontend ──────────────────────────────────────────────────
FROM node:22-alpine AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# ── stage 2: build backend ───────────────────────────────────────────────────
FROM golang:1.27-alpine AS backend-builder
WORKDIR /app/backend
COPY backend/go.mod backend/go.sum ./
RUN go mod download
COPY backend/ ./
RUN go build -o /wayfarer .

# ── stage 3: runtime (nginx + backend via supervisor) ────────────────────────
# nginx serves the React SPA and reverse-proxies /api → backend.
# The Go binary runs alongside nginx in the same container via supervisord.
FROM alpine:3.21
RUN apk add --no-cache ca-certificates nginx supervisor

COPY docker/nginx.conf /etc/nginx/nginx.conf

COPY docker/supervisord.conf /etc/supervisord.conf

COPY --from=frontend-builder /app/frontend/dist /app/frontend/dist

COPY --from=backend-builder /wayfarer /app/wayfarer

EXPOSE 80
CMD ["/usr/bin/supervisord", "-c", "/etc/supervisord.conf"]
