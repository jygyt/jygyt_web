# 个人作品与资源导航站（Nav Portal）

偏重「对外展示个人作品与精选资源」的高颜值起始页导航门户，采用前后台解耦、同源单入口部署架构：

- **前台展示站 (`/`)**：React 19 + TypeScript + Vite + Tailwind CSS v4 + Zustand（全屏暗调壁纸与可调遮罩、实时时钟与农历、一键极简模式、多引擎聚合搜索 + 站内作品实时匹配 + 后端代理联想、多规格作品卡片 `1x1`/`2x1`/`2x2`、外网/内网双链一键切换）
- **后台管理端 (`/admin/`)**：基于 **Shadcn Admin** 架构（shadcn/ui + TanStack Router / Table / Query + React Hook Form + Zod + `cmdk` `Ctrl+K` 命令面板 + `@dnd-kit` 拖拽排序），严格落实 `ui-craft` 视觉工艺规范与 OKLCH 语义 Design Tokens
- **后端服务 (`/api/*`)**：Rust + Axum 0.8 + SQLx (PostgreSQL 16) + **`sa-token-rust`**（支持 Redis / PostgreSQL / Memory 存储切换）+ SSRF 安全抓图与本地缓存 + 最近 10 次快照事务回滚 + 可选定时在线探活
- **部署编排**：Docker Compose 一键编排（`web` Nginx 双 SPA + `api` Rust + `db` PostgreSQL 16 + `redis` Redis 7）

完整方案设计详见 [docs/DESIGN_PLAN.md](docs/DESIGN_PLAN.md)。

## 快速启动（Docker Compose）

```bash
cp .env.example .env
# 按需修改 .env 中的数据库密码、Redis 密码与初始站长密码
docker compose up --build -d
```

启动完成后访问：
- 前台作品导航页：`http://localhost:8080/`
- 后台 Shadcn Admin：`http://localhost:8080/admin/`（默认账号密码见 `.env` 或 `docker-compose.yml`）
