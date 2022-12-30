FROM node:22-alpine AS builder
WORKDIR /app
COPY . .
RUN npm ci --no-audit --no-fund && npm run build
FROM nginx:alpine
COPY --chmod=644 nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/dist /usr/share/nginx/html
