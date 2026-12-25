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

## 精选作品、软件详情与后台能力

- **精选作品与首页布局**：在后台编辑站点时打开「标记为重点推荐作品」，首页会按原有排序单独展示这些作品；后台「系统设置」支持切换首页布局（导航起始页 / 作品展示 / 软件发布优先 / 自定义模块顺序）、个人介绍、SEO 元信息、定时探活参数（保存即实时唤醒生效）以及是否对外公开内网地址（默认关闭）。
- **软件下载与历史链接保留**：软件下载中心地址为 `/software`，独立详情页地址为 `/software/<slug>`；支持后台行首拖拽调整软件展示顺序、软件截图（独立归档至 `/uploads/screenshots/`）、系统要求、使用说明、常见问题及多平台/多架构独立最新版本。修改软件标识后，旧链接会自动保留并跳转至新标识，可在后台软件编辑抽屉中按需释放历史标识。
- **通用公共 App 自动更新平台**：支持任意 Android / Flutter / Windows / macOS / Linux 应用接入——提供 `stable`/`beta` 双通道灰度隔离与一键晋升、`.apk` 清单自动解析（含 ABI 识别与 `packageName` 防错）、跨版本强更传递与 `minSupportedCode`、`ETag`/304 省流、SHA-256 校验、HTTP `Range` 断点续传、受作用域保护的 CI 发布令牌（Publish Tokens，支持 512MB 流式上传）以及后台在线模拟器。完整接入协议与 curl / PowerShell / GitHub Actions 示例详见 [docs/APP_UPDATE_INTEGRATION.md](docs/APP_UPDATE_INTEGRATION.md)。
- **服务端 SEO / OpenGraph 卡片渲染**：Docker 部署下 Nginx 通过 SSI 内部子请求（`/_seo_meta` -> `/api/public/seo-meta`）为首页、`/software` 与 `/software/<slug>` 注入服务端 `<title>` 与 OpenGraph 标签，确保微信、Telegram、飞书、X 等不执行 JS 的爬虫也能展示分享标题与封面。
- **访客统计与失效反馈**：前台支持无刷新单页导航、作品失效一键反馈，后台仪表盘展示近七天浏览趋势、热门作品、失效反馈与软件累计下载，并支持一键定位至对应管理项。
- **本地开发与生产下载**：Docker Compose 生产环境开启 `NGINX_ACCEL_REDIRECT=true` 走 Nginx 零拷贝下载；本地开发直连 Rust API 时自动切换为支持 HTTP `Range` 断点续传的流式文件传输，并内置 `/uploads/{icons,wallpapers,screenshots}` 静态兜底。
- **反向代理安全边界**：`web` 容器默认仅信任本机环回地址的 `X-Forwarded-For`（`TRUSTED_PROXY_CIDR=127.0.0.1`），防止直连伪造头部绕过限流；若前方部署了宿主机 Caddy/Nginx 反代，请在 `.env` 中将 `TRUSTED_PROXY_CIDR` 设为反代 IP 或网段。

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
