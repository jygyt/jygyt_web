FROM node:22-alpine AS portal-builder
ARG NPM_REGISTRY=
WORKDIR /app/portal
COPY shared /app/shared
COPY portal/package*.json ./
RUN if [ -n "${NPM_REGISTRY}" ]; then \
      npm config set registry "${NPM_REGISTRY}" && \
      sed -i "s|https://registry.npmjs.org/|${NPM_REGISTRY%/}/|g" package-lock.json; \
    fi \
    && npm ci --no-audit --no-fund
COPY portal/ .
RUN npm run build

FROM node:22-alpine AS admin-builder
ARG NPM_REGISTRY=
WORKDIR /app/admin
COPY shared /app/shared
COPY admin/package*.json ./
RUN if [ -n "${NPM_REGISTRY}" ]; then \
      npm config set registry "${NPM_REGISTRY}" && \
      sed -i "s|https://registry.npmjs.org/|${NPM_REGISTRY%/}/|g" package-lock.json; \
    fi \
    && npm ci --no-audit --no-fund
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
