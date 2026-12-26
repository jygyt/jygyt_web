FROM rust:1-bookworm AS builder
ARG CARGO_MIRROR=
ENV CARGO_NET_RETRY=6
WORKDIR /app

# 可选国内 Cargo 镜像源（例如 CARGO_MIRROR=rsproxy | tuna 或自定义 sparse 索引地址）
RUN if [ -n "${CARGO_MIRROR}" ]; then \
      mkdir -p /usr/local/cargo && \
      if [ "${CARGO_MIRROR}" = "rsproxy" ]; then \
        printf '[source.crates-io]\nreplace-with = "mirror"\n[source.mirror]\nregistry = "sparse+https://rsproxy.cn/index/"\n[net]\ngit-fetch-with-cli = true\nretry = 6\n' > /usr/local/cargo/config.toml; \
      elif [ "${CARGO_MIRROR}" = "tuna" ]; then \
        printf '[source.crates-io]\nreplace-with = "mirror"\n[source.mirror]\nregistry = "sparse+https://mirrors.tuna.tsinghua.edu.cn/crates.io-index/"\n[net]\ngit-fetch-with-cli = true\nretry = 6\n' > /usr/local/cargo/config.toml; \
      else \
        printf '[source.crates-io]\nreplace-with = "mirror"\n[source.mirror]\nregistry = "%s"\n[net]\ngit-fetch-with-cli = true\nretry = 6\n' "${CARGO_MIRROR}" > /usr/local/cargo/config.toml; \
      fi; \
    fi

# 先编译依赖层以复用 Docker 缓存
COPY Cargo.toml Cargo.lock ./
RUN mkdir -p src && echo "fn main() {}" > src/main.rs \
    && cargo build --release \
    && rm -rf src

# 再编译真实业务代码与 SQL 迁移
COPY migrations ./migrations
COPY src ./src
RUN touch src/main.rs && cargo build --release --bin nav-backend

FROM debian:bookworm-slim AS runtime
ARG APT_MIRROR=
RUN if [ -n "${APT_MIRROR}" ]; then \
      sed -i "s|deb.debian.org|${APT_MIRROR}|g; s|security.debian.org|${APT_MIRROR}|g" /etc/apt/sources.list.d/debian.sources 2>/dev/null || true; \
    fi \
    && apt-get update && apt-get install -y --no-install-recommends ca-certificates wget gosu \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 navapp \
    && useradd --system --uid 10001 --gid navapp --home-dir /app --no-create-home navapp
WORKDIR /app
COPY --from=builder /app/target/release/nav-backend /usr/local/bin/nav-backend
RUN mkdir -p /data/uploads/icons /data/uploads/wallpapers /data/uploads/screenshots /data/uploads/releases \
    && chown -R navapp:navapp /data/uploads \
    && printf '#!/bin/sh\nset -e\nmkdir -p /data/uploads/icons /data/uploads/wallpapers /data/uploads/screenshots /data/uploads/releases\nif [ "$(id -u)" = "0" ]; then\n  chown -R navapp:navapp /data/uploads\n  chmod 0755 /data/uploads /data/uploads/icons /data/uploads/wallpapers /data/uploads/screenshots /data/uploads/releases\n  exec gosu navapp "$@"\nfi\nexec "$@"\n' > /usr/local/bin/docker-entrypoint.sh \
    && chmod +x /usr/local/bin/docker-entrypoint.sh
EXPOSE 3000
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["nav-backend"]
