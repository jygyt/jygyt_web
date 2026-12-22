FROM rust:1-bookworm AS builder
WORKDIR /app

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
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates wget \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/target/release/nav-backend /usr/local/bin/nav-backend
RUN mkdir -p /data/uploads/icons /data/uploads/wallpapers /data/uploads/releases
EXPOSE 3000
CMD ["nav-backend"]
