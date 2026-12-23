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

## 精选作品和软件详情

在后台编辑站点时打开「标记为重点推荐作品」，首页会按原有排序单独展示这些作品。分类内仍可找到它们。软件下载中心地址为 `/software`，独立详情页地址为 `/software/<slug>`。修改软件标识会改变分享链接。

## 完整备份与恢复

适用于本仓库的 Docker Compose 部署。要求 Python 3.11 以上、Docker Compose v2 和已运行的 db、api、web 服务。在项目根目录执行。备份与恢复期间会暂停 web 和 api，完成后自动启动。大文件较多时请预留维护时间。

```sh
python scripts/portal_backup.py backup
python scripts/portal_backup.py verify backups/portal-示例.zip
python scripts/portal_backup.py restore backups/portal-示例.zip --confirm
```

- 将示例文件名替换为备份命令输出的路径。ZIP 包含 PostgreSQL 数据库和 data/uploads 中的安装包、图标、壁纸等文件。账号、密码哈希等敏感数据也在其中，请限制访问并加密异地保存。外部下载链接仅保存地址。
- 环境变量、Redis 数据和应用代码不在备份中，请单独保管 .env 并记录应用版本。迁移到新主机时先启动相同版本的项目。恢复不会清空现有 Redis 会话，跨环境恢复请使用独立的 Redis 实例。
- verify 解包并校验文件清单和 SHA-256，无需启动服务。校验不证明来源可信。只恢复可信的备份，恢复会覆盖现有应用数据。预留空间用于解包、数据库临时文件和恢复前备份。
- restore 先校验，再自动备份当前数据并用 PostgreSQL 单事务恢复。数据库恢复报错时撤回上传目录切换。成功后旧上传目录保留在 data/previous-portal-*。核对登录、导航、图片和实际下载后再清理。异常断电后请检查数据库和目录是否对应，再决定是否需要恢复上一次备份。
- 后台 JSON 导入导出和快照只处理导航配置，不包含软件、账号或文件。
