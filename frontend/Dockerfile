FROM node:22-alpine AS portal-builder
WORKDIR /app/portal
COPY shared /app/shared
COPY portal/package*.json ./
RUN npm ci --no-audit --no-fund
COPY portal/ .
RUN npm run build

FROM node:22-alpine AS admin-builder
WORKDIR /app/admin
COPY shared /app/shared
COPY admin/package*.json ./
RUN npm ci --no-audit --no-fund
COPY admin/ .
RUN npm run build

FROM nginx:1.27-alpine AS runtime
ENV TRUSTED_PROXY_CIDR=127.0.0.1
ENV NGINX_ENVSUBST_FILTER=^TRUSTED_PROXY_
COPY nginx.conf /etc/nginx/templates/default.conf.template
COPY --from=portal-builder /app/portal/dist /usr/share/nginx/html/portal
COPY --from=admin-builder  /app/admin/dist  /usr/share/nginx/html/admin
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
