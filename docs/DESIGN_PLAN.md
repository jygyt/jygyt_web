# 个人作品与资源导航站 — 完整系统方案设计

> **参考标杆**：[明航个人导航站](https://www.pmhs.top/)（基于 mTab 书签系统部署）
> **核心定位**：偏重「对外展示个人作品与精选资源」的高颜值起始页风格导航门户
> **技术栈**：前台 `React + Vite + Tailwind CSS` ｜ 后台 `Shadcn Admin (React + shadcn/ui + TanStack Router/Table)` ｜ 后端 `Rust (Axum + SQLx + sa-token-rust)` ｜ 存储 `PostgreSQL 16 (+ 可选 Redis 7)` ｜ 编排 `Docker Compose`

---

## 1. 项目背景与产品定位

### 1.1 参考站点核心体验拆解

对标 [明航个人导航站](https://www.pmhs.top/)，其核心视觉与交互亮点可归纳为 5 点：

1. **沉浸式桌面级视觉**：全屏暗调风景壁纸 + 可调模糊与遮罩层；顶部居中大号实时时钟（含公历/星期/农历）；毛玻璃胶囊搜索框；主体为简洁无边框圆角图标阵列（桌面端多列自适应，移动端 2 列垂直滚动）。
2. **一键极简模式**：点击时钟或右上角图标，隐藏所有导航网格，仅保留壁纸、时钟与搜索框，兼具浏览器主页美学。
3. **聚合搜索与本地直达**：支持多搜索引擎切换，输入关键词时**同步实时过滤站内已收录项目 + 展示搜索联想词**。
4. **高效导航交互**：自动隐藏式左侧分类栏、拖拽排序、右键菜单（编辑/移动分类/切换多规格卡片/删除）、支持新标签页或内嵌窗口打开，以及右上角一键切换**「外网优先 / 内网优先」**地址。
5. **配置可管理与可回滚**：支持壁纸与布局自定义、配置导入/导出以及最近 10 次变更快照回滚。

### 1.2 本项目定位与差异化增强

原站面向多用户个人书签同步（含注册、微信登录等重型模块），而本项目**偏重对外展示个人作品/资源**，因此采用更聚焦的 **「访客免登录极速浏览 + 单站长在线维护（预留 RBAC 多角色扩展）」** 架构：

- **前后台彻底解耦、同源单入口部署**：前台展示站（`/`）零后台管理代码包袱，首屏加载极快；后台管理端（`/admin`）直接基于 **Shadcn Admin** 架构构建，拥有现代化的仪表盘、数据表格、全局命令面板（`Ctrl+K`）与分栏设置页；两者编译后由同一个 Nginx 容器同源托管，天然兼容 `sa-token` 的 `HttpOnly Cookie` 鉴权且无需额外容器。
- **访客零门槛**：无需注册登录，首屏 1 次聚合请求即渲染完整作品与资源列表；访客对壁纸模糊度、极简模式、默认搜索引擎、内外网偏好的调整仅存各自浏览器 `localStorage`，不污染站长数据。
- **作品展示增强**：除 `1x1` 精致图标外，支持 `2x1` / `2x2` 重点作品卡片（展示简介、标签如 `自研`/`开源`/`在线工具`、源码仓库链接与在线探活状态角标）。
- **轻量高性能与高可控**：后端使用 Rust (Axum) + PostgreSQL + `sa-token-rust`，所有网站图标由后端自动抓取并本地持久化缓存，避免第三方 Favicon 接口超时裂图。

---

## 2. 核心功能需求清单

### 2.1 访客端功能（公开访问）

| 模块 | 功能点 | 详细说明 |
| :--- | :--- | :--- |
| **视觉与壁纸** | 全屏壁纸与遮罩 | 加载站长默认壁纸；访客可在本地微调模糊度、暗色遮罩透明度，支持切换预设壁纸 |
| **时钟与极简模式** | 实时时钟 + 农历 | 支持 12/24 小时制、秒针开关、公历/星期/农历显示；点击时钟或右上角按钮切换「极简模式」 |
| **聚合搜索栏** | 多引擎 + 站内过滤 + 联想 | 内置必应/Google/百度/GitHub/B站/开发者搜索等引擎；输入时顶部即时匹配站内作品卡片，下方展示后端代理的搜索联想词，支持本地搜索历史 |
| **分类导航** | 自动隐藏侧栏 / 移动抽屉 | 桌面端左侧分类导航（支持默认常驻或边缘悬停自动隐藏）；移动端收起为左上角抽屉菜单 |
| **作品与资源网格** | 多规格卡片展示 | 支持 `1x1`（标准图标+名称）、`2x1`（横向作品卡：图标+名称+简介+标签）、`2x2`（重点推荐卡：含演示/源码双入口与探活状态） |
| **快捷交互** | 双链切换与打开方式 | 右上角一键切换「外网优先 / 内网优先」；卡片悬停展示完整简介 Tooltip；支持新标签打开、当前页打开、iframe 内嵌预览 |
| **站点在线状态** | 探活状态角标（可选） | 展示自建项目最近一次探测状态（绿点在线 / 灰点离线 / 延迟毫秒数），由后端定时任务刷新 |
| **底部与关于** | 站点信息 | 展示站长签名、联系方式、GitHub 主页、ICP 备案号（可后台配置）、关于与赞赏弹窗 |

### 2.2 站长管理端功能（Shadcn Admin + `sa-token` 鉴权保护，路径 `/admin`）

| 菜单模块 | 路由 | 核心能力说明 |
| :--- | :--- | :--- |
| **登录认证** | `/admin/login` | Shadcn 风格极简登录页；对接 `sa-token-rust` 登录、Token 自动续期与登出 |
| **概览仪表盘** | `/admin/` | KPI 统计卡片（作品总数、分类数、探活正常率、最近快照时间）、异常站点告警列表、快捷操作入口（新增作品 / 立即探活 / 导出备份） |
| **作品与资源管理** | `/admin/sites` | 基于 **TanStack Table** 的高级数据表格：多维筛选（分类/标签/卡片规格/草稿态/探活态）、搜索、批量上下架/改分类/删除；提供「表单抽屉（含一键抓标题/简介/Favicon 与上传）」及「可视化网格拖拽排序模式」 |
| **分类管理** | `/admin/groups` | 分类表格与拖拽排序、Lucide 图标可视化挑选、显隐开关、关联站点数统计 |
| **素材库** | `/admin/media` | 管理 `/uploads/icons/` 与 `/uploads/wallpapers/` 中的图片，支持预览、上传、一键设为默认壁纸、清理未引用孤儿文件 |
| **快照与备份** | `/admin/snapshots` | 展示最近 10 次数据变动历史与详情预览，支持一键事务回滚；支持全量配置 JSON 导出与导入恢复 |
| **系统设置** | `/admin/settings/*` | Shadcn Admin 经典分栏设置页：`站点信息`（站名/ICP/关于）、`默认主题`（壁纸/模糊度/列数）、`时钟与搜索`、`探活与安全`（探活间隔、修改密码、`sa-token` 在线会话查看与强制下线） |
| **全局体验** | 全局 | 响应式可折叠侧栏、面包屑导航、明暗主题切换、`cmdk` 全局命令面板（`Ctrl+K` 快速跳转与搜站点） |

### 2.3 分期规划

- **V1（MVP，首发可用）**：完整访客起始页体验（`/`）、Shadcn Admin 后台基础版（`/admin` 登录、仪表盘、分类/站点 DataTable + 拖拽排序、一键抓图上传、分栏系统设置、JSON 备份导出/导入）、PostgreSQL 持久化、`sa-token` 鉴权与 Docker Compose 一键部署。
- **V2（增强能力）**：10 次快照回滚与 Diff 预览、后台定时 HTTP 探活与异常告警、素材库孤儿文件清理、重点作品 `2x2` 特色卡片与详情抽屉、`sa-token` 在线会话管理与多角色 RBAC 权限细分。

---

## 3. 总体架构与技术栈选型

### 3.1 系统架构图

```mermaid
flowchart LR
    User["访客 / 站长浏览器"] -->|"HTTP / HTTPS (80/443)"| Web["Web 容器 (Nginx 双 SPA 统一托管)"]
    Web -->|"/ -> 前台展示站 (Portal SPA)"| User
    Web -->|"/admin/* -> 后台管理端 (Shadcn Admin SPA)"| User
    Web -->|"/uploads/* (本地图标与壁纸只读挂载)"| Uploads[("宿主机卷 ./data/uploads")]
    Web -->|"/api/* 反向代理"| Api["API 容器 (Rust Axum :3000)"]

    subgraph Backend["Rust 后端核心模块"]
        Api --> Auth["sa-token-plugin-axum 路由鉴权层"]
        Auth --> PublicRoutes["公开接口 (Bootstrap / Suggest / Health)"]
        Auth --> AdminRoutes["管理接口 (Dashboard / CRUD / Media / Backup)"]
        AdminRoutes --> Fetcher["Meta & Favicon 安全抓取器 (SSRF防护)"]
        Api --> Monitor["Tokio 后台定时探活任务 (可选)"]
    end

    PublicRoutes --> PG[("PostgreSQL 16 (业务数据 + 迁移)")]
    AdminRoutes --> PG
    Monitor --> PG
    Fetcher --> Uploads
    AdminRoutes --> Uploads

    Auth -.->|"标准版: Token & 缓存"| Redis[("Redis 7 (可选)")]
    PublicRoutes -.->|"联想词 / Bootstrap 短缓存"| Redis
```

### 3.2 技术栈明细

| 层级 | 选型 | 选型理由 |
| :--- | :--- | :--- |
| **前台展示站 (`/`)** | React 18/19 + TypeScript + Vite + Tailwind CSS + Zustand + `lucide-react` + `lunar-javascript` | 极致轻量、无后台组件冗余，专注毛玻璃视觉、聚合搜索、农历时钟与响应式作品卡片 |
| **后台管理端 (`/admin`)** | **Shadcn Admin**（[satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin) 范式）：React + Vite + TypeScript + **shadcn/ui (Radix + Tailwind)** + **TanStack Router** + **TanStack Table** + **TanStack Query** + **React Hook Form + Zod** + **`cmdk`** + **`@dnd-kit`** | 开箱即用的高颜值现代管理面板架构，类型安全路由、强大数据表格、表单强校验与 `Ctrl+K` 全局命令面板一步到位，组件源码完全掌控 |
| **后端框架** | Rust + Axum + Tokio + `tower-http` | 内存占用极低（~15–30MB）、高并发、路由与中间件抽象清晰 |
| **鉴权框架** | `sa-token-rust` (`sa-token-core` + `sa-token-plugin-axum` `0.2.x`) | 延续 Java Sa-Token 心智模型，原生提供 Axum `SaTokenLayer`、`PathAuthConfig`、`SaTokenExtractor`、Token 续期与 RBAC |
| **数据库与驱动** | PostgreSQL 16 + `sqlx` (`postgres` + `migrate`) | 强事务、原生 `JSONB` + `GIN` 索引存储标签与配置、`TIMESTAMPTZ` 时区安全、编译期/启动期迁移 |
| **密码与网络** | `argon2` + `reqwest` + `scraper` | Argon2id 抗暴力破解；`reqwest` + `scraper` 负责元信息抓图与搜索联想代理 |
| **部署编排** | Docker Multi-stage Build + Docker Compose + Nginx | 宿主机零环境依赖，仅对外暴露单一 Web 端口，数据全部落盘到命名卷与挂载目录 |

### 3.3 `sa-token` 存储模式选择（标准 4 容器 vs 精简 3 容器）

`sa-token-rust` 将存储层抽象为 `SaStorage` 接口，本项目通过环境变量 `SA_TOKEN_STORAGE=redis|database|memory` 支持平滑切换：

| 方案 | 容器构成 | `sa-token` 存储插件 | 优点 | 适用场景 |
| :--- | :--- | :--- | :--- | :--- |
| **标准版（推荐）** | `web` + `api` + `db` + `redis` | `sa-token-storage-redis` (`0.2.x`) | Token 重启不丢失、过期自动清理、原生支持踢人/多端会话，且 Redis 可复用为联想词与首页数据缓存 | 内存 ≥ 1GB 的 VPS / 云服务器 |
| **精简版** | `web` + `api` + `db` | `sa-token-storage-database` (`0.2.x`，基于 SQLx + PostgreSQL) 或 `sa-token-storage-memory` | 少维护 1 个 Redis 容器，架构极简 | 低配服务器或追求最少容器数 |

---

## 4. 数据库详细设计（PostgreSQL 16）

### 4.1 实体关系图（ER Diagram）

```mermaid
erDiagram
    SYS_USERS {
        bigserial id PK
        varchar username UK
        text password_hash
        jsonb roles
        boolean is_enabled
        timestamptz created_at
        timestamptz updated_at
    }

    SITE_SETTINGS {
        varchar key PK
        jsonb value
        timestamptz updated_at
    }

    NAV_GROUPS {
        bigserial id PK
        varchar name
        varchar icon
        int sort_order
        boolean is_visible
        timestamptz created_at
        timestamptz updated_at
    }

    NAV_SITES {
        bigserial id PK
        bigint group_id FK
        varchar title
        text description
        text url
        text intranet_url
        text repo_url
        varchar icon_type
        text icon_value
        varchar icon_bg
        varchar card_size
        varchar open_mode
        jsonb tags
        boolean is_featured
        boolean enable_health_check
        varchar health_status
        int latency_ms
        timestamptz last_checked_at
        int sort_order
        boolean is_visible
        timestamptz created_at
        timestamptz updated_at
    }

    NAV_SNAPSHOTS {
        bigserial id PK
        varchar summary
        bigint operator_id FK
        jsonb payload
        timestamptz created_at
    }

    NAV_GROUPS ||--o{ NAV_SITES : "包含"
    SYS_USERS ||--o{ NAV_SNAPSHOTS : "操作记录"
```

### 4.2 初始化迁移 SQL（`backend/migrations/0001_init.sql`）

```sql
-- 自动更新 updated_at 触发器函数
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. 管理员/用户表（预留 roles JSONB 支持 RBAC 扩展）
CREATE TABLE sys_users (
    id            BIGSERIAL PRIMARY KEY,
    username      VARCHAR(64) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    nickname      VARCHAR(64) NOT NULL DEFAULT '站长',
    roles         JSONB NOT NULL DEFAULT '["admin"]'::jsonb,
    is_enabled    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_sys_users_updated_at
BEFORE UPDATE ON sys_users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. 全局站点配置表（KV + JSONB）
CREATE TABLE site_settings (
    key        VARCHAR(64) PRIMARY KEY,
    value      JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_site_settings_updated_at
BEFORE UPDATE ON site_settings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. 导航分类表
CREATE TABLE nav_groups (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(64) NOT NULL,
    icon        VARCHAR(128) NOT NULL DEFAULT 'LayoutGrid',
    sort_order  INT NOT NULL DEFAULT 0,
    is_visible  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_nav_groups_sort ON nav_groups (sort_order, id);

CREATE TRIGGER trg_nav_groups_updated_at
BEFORE UPDATE ON nav_groups
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. 作品与资源站点表
CREATE TABLE nav_sites (
    id                  BIGSERIAL PRIMARY KEY,
    group_id            BIGINT NOT NULL REFERENCES nav_groups(id) ON DELETE CASCADE,
    title               VARCHAR(128) NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    url                 TEXT NOT NULL,
    intranet_url        TEXT,
    repo_url            TEXT,
    icon_type           VARCHAR(16) NOT NULL DEFAULT 'image'
                        CHECK (icon_type IN ('image', 'text', 'lucide')),
    icon_value          TEXT NOT NULL DEFAULT '',
    icon_bg             VARCHAR(32) NOT NULL DEFAULT '',
    card_size           VARCHAR(8) NOT NULL DEFAULT '1x1'
                        CHECK (card_size IN ('1x1', '2x1', '2x2')),
    open_mode           VARCHAR(16) NOT NULL DEFAULT 'new_tab'
                        CHECK (open_mode IN ('new_tab', 'current', 'iframe')),
    tags                JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_featured         BOOLEAN NOT NULL DEFAULT FALSE,
    enable_health_check BOOLEAN NOT NULL DEFAULT FALSE,
    health_status       VARCHAR(16) NOT NULL DEFAULT 'unknown'
                        CHECK (health_status IN ('up', 'down', 'unknown')),
    latency_ms          INT,
    last_checked_at     TIMESTAMPTZ,
    sort_order          INT NOT NULL DEFAULT 0,
    is_visible          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_nav_sites_group_sort ON nav_sites (group_id, sort_order, id);
CREATE INDEX idx_nav_sites_visible    ON nav_sites (is_visible);
CREATE INDEX idx_nav_sites_tags_gin   ON nav_sites USING GIN (tags);

CREATE TRIGGER trg_nav_sites_updated_at
BEFORE UPDATE ON nav_sites
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. 配置变更快照表（仅保留最近 10 条，供一键回滚）
CREATE TABLE nav_snapshots (
    id          BIGSERIAL PRIMARY KEY,
    summary     VARCHAR(128) NOT NULL,
    operator_id BIGINT REFERENCES sys_users(id) ON DELETE SET NULL,
    payload     JSONB NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_nav_snapshots_created ON nav_snapshots (created_at DESC);
```

### 4.3 默认配置键值约定（`site_settings`）

| `key` | `value`（JSONB 结构示例） |
| :--- | :--- |
| `site_profile` | `{"title": "我的个人导航站", "subtitle": "作品与常用资源聚合", "icp": "", "email": "", "github": "", "footerNote": ""}` |
| `default_theme` | `{"wallpaperUrl": "/wallpapers/default-dune.webp", "blur": 0, "maskOpacity": 0.32, "columns": 6, "iconSize": 56, "iconRadius": 16, "sidebarAutoHide": true}` |
| `clock_config` | `{"visible": true, "is24Hour": true, "showSeconds": true, "showLunar": true}` |
| `search_config` | `{"defaultEngine": "bing", "enableSuggest": true, "enableLocalFilter": true, "openInNewTab": true}` |
| `health_check` | `{"enabled": false, "intervalSeconds": 300, "timeoutMs": 4000}` |

---

## 5. 鉴权与安全设计

### 5.1 `sa-token-rust` 集成方案

1. **初始化与存储注入**：
   - 使用 `SaTokenState::builder()` 构建全局状态：
     - `token_name("Authorization")`（同时支持从 Header `Authorization: Bearer <token>` 与 `HttpOnly Cookie` 读取）
     - `timeout(604800)`（默认 7 天有效期）与活跃续期配置
     - 根据 `SA_TOKEN_STORAGE` 注入 `RedisStorage` 或 `DatabaseStorage` / `MemoryStorage`
2. **统一路由拦截（`PathAuthConfig`）**：
   - `include`: `["/api/admin/**", "/api/auth/me", "/api/auth/logout", "/api/auth/password"]`
   - `exclude`: `["/api/public/**", "/api/auth/login", "/health"]`
3. **管理员首次启动种子逻辑**：
   - 应用启动执行完 SQLx 迁移后检查 `sys_users` 是否为空；若为空，读取环境变量 `ADMIN_USERNAME` 与 `ADMIN_PASSWORD`，用 `Argon2id` + 随机盐生成 `password_hash` 写入管理员记录（密码明文绝不落库、不打日志）。
4. **登录与会话流程**：
   - `POST /api/auth/login` 校验用户名和密码（防时序泄露），通过后调用 `StpUtil::login(&user.id.to_string())` 生成 Token，同时写入 `Set-Cookie: sa_token=...; HttpOnly; SameSite=Lax; Path=/` 并在响应体返回用户信息与权限角色。
   - 保护路由的 Handler 通过 `SaTokenExtractor` / `LoginIdExtractor` 直接提取登录态，并结合用户角色校验 `admin` 权限。

### 5.2 关键安全防线

| 风险场景 | 防护策略 |
| :--- | :--- |
| **`fetch-meta` SSRF 攻击** | 仅允许 `http://` / `https://` 协议；先解析域名对应所有 IP，严格拒绝环回 (`127.0.0.0/8`, `::1`)、私网 (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `fc00::/7`)、链路本地 (`169.254.0.0/16`, `fe80::/10`)；限制最多 3 次跳转（每跳重新校验 IP）、超时 5s、单响应最大 2MB |
| **文件上传与 SVG XSS** | 白名单扩展名（`png/jpg/jpeg/webp/ico/svg`）+ 文件头魔数校验 + 单文件大小上限（图标 ≤ 1MB，壁纸 ≤ 8MB）；文件名强制改写为 `UUID + 扩展名` 防路径穿越；Nginx 对 `/uploads/` 返回 `X-Content-Type-Options: nosniff`，对 `.svg` 附加 `Content-Security-Policy: default-src 'none'; sandbox` |
| **暴力破解登录** | 对 `POST /api/auth/login` 按客户端 IP + 用户名做滑动窗口限流（例如 15 分钟内最多失败 5 次，触发短暂锁定） |
| **搜索联想代理滥用** | 对 `GET /api/public/suggest` 做 IP 限流 + 参数长度限制（≤ 64 字符）+ 关键词短缓存（TTL 10 分钟） |
| **内网隔离** | Docker Compose 仅映射 `web` 服务的 HTTP 端口，PostgreSQL (`5432`)、Redis (`6379`)、Rust API (`3000`) 均仅在 Docker 内部网络可达 |

---

## 6. 前后端接口契约（RESTful API）

### 6.1 统一响应格式

```json
// 成功
{
  "code": 0,
  "message": "ok",
  "data": { ... }
}

// 失败（同时返回规范 HTTP 状态码：400/401/403/404/429/500）
{
  "code": 40101,
  "message": "未登录或登录已过期",
  "data": null
}
```

### 6.2 公开接口（访客免登录）

| 方法与路径 | 说明 | 核心参数 / 返回 |
| :--- | :--- | :--- |
| `GET /health` | 容器健康检查 | 返回 `{"status":"ok","db":"up"}` |
| `GET /api/public/bootstrap` | **首屏聚合初始化** | 一次返回 `settings`（全部站点配置）、可见 `groups` 列表、可见 `sites` 列表（含探活状态） |
| `GET /api/public/suggest` | 搜索联想代理 | Query: `engine=bing\|baidu\|google&q=关键字` → 返回 `string[]`（最多 10 条） |

`GET /api/public/bootstrap` 返回示例：
```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "settings": {
      "site_profile": { "title": "我的个人导航站", "icp": "苏ICP备xxxxxxxx号" },
      "default_theme": { "wallpaperUrl": "/uploads/wallpapers/dune.webp", "blur": 0, "maskOpacity": 0.3 }
    },
    "groups": [
      { "id": 1, "name": "个人作品", "icon": "Sparkles", "sortOrder": 0 },
      { "id": 2, "name": "常用工具", "icon": "Wrench", "sortOrder": 1 }
    ],
    "sites": [
      {
        "id": 101,
        "groupId": 1,
        "title": "个人技术博客",
        "description": "记录 Rust、前端工程化与自建服务实践",
        "url": "https://blog.example.com",
        "intranetUrl": "http://192.168.1.10:4000",
        "repoUrl": "https://github.com/example/blog",
        "iconType": "image",
        "iconValue": "/uploads/icons/blog.webp",
        "iconBg": "",
        "cardSize": "2x1",
        "openMode": "new_tab",
        "tags": ["自研", "博客"],
        "isFeatured": true,
        "healthStatus": "up",
        "latencyMs": 42,
        "sortOrder": 0
      }
    ]
  }
}
```

### 6.3 鉴权接口

| 方法与路径 | 说明 | 请求体 / 行为 |
| :--- | :--- | :--- |
| `POST /api/auth/login` | 管理员登录 | `{"username":"admin","password":"..."}` → `sa-token` 签发 Token 与 Cookie |
| `POST /api/auth/logout` | 退出登录 | 销毁当前 Token 会话并清除 Cookie |
| `GET /api/auth/me` | 获取当前会话 | 返回当前管理员基本信息与角色列表 |
| `PUT /api/auth/password` | 修改密码 | `{"oldPassword":"...","newPassword":"..."}` → 更新密码并踢出其他在线会话 |

### 6.4 站长管理接口（需 `sa-token` 鉴权，供 Shadcn Admin 调用）

| 模块 | 方法与路径 | 说明 |
| :--- | :--- | :--- |
| **仪表盘** | `GET /api/admin/dashboard/stats` | 返回作品数、分类数、探活在线率、异常站点列表、最近变更快照摘要 |
| **分类** | `GET /api/admin/groups` | 获取全部分类（含隐藏项及各自关联站点数） |
| | `POST /api/admin/groups` | 新建分类 |
| | `PUT /api/admin/groups/:id` | 编辑分类 |
| | `DELETE /api/admin/groups/:id` | 删除分类（级联或先迁移站点） |
| | `PUT /api/admin/groups/reorder` | 批量更新分类排序 `{"ids":[2,1,3]}` |
| **站点** | `GET /api/admin/sites` | 支持分页/搜索/多维过滤（供 TanStack Table 使用），返回全部站点含草稿 |
| | `POST /api/admin/sites` | 新增站点卡片 |
| | `PUT /api/admin/sites/:id` | 更新站点卡片 |
| | `DELETE /api/admin/sites/:id` | 删除站点卡片 |
| | `POST /api/admin/sites/batch` | 批量操作（批量上下架、批量移动分类、批量删除） |
| | `PUT /api/admin/sites/reorder` | 拖拽排序/跨分类移动 `{"items":[{"id":101,"groupId":1,"sortOrder":0}]}` |
| **抓图/素材** | `POST /api/admin/fetch-meta` | `{"url":"https://..."}` → 返回抓取的 `title`、`description` 及本地图标路径 `iconPath` |
| | `POST /api/admin/upload` | `multipart/form-data`（`type=icon\|wallpaper`, `file=...`）→ 返回 `/uploads/...` |
| | `GET /api/admin/media` | 列出 `/uploads/` 下的图标与壁纸及是否被引用 |
| | `DELETE /api/admin/media` | 删除指定未引用素材或一键清理孤儿文件 |
| **全局配置** | `PUT /api/admin/settings` | 批量更新 `site_settings` 键值并清理首页缓存 |
| **快照回滚** | `GET /api/admin/snapshots` | 查询最近 10 次数据变动快照 |
| | `POST /api/admin/snapshots/:id/restore` | 在单个 PostgreSQL 事务中回滚至指定快照 |
| **备份恢复** | `GET /api/admin/backup/export` | 导出完整 JSON 备份文件 |
| | `POST /api/admin/backup/import` | 校验 Schema 后事务级全量导入（导入前自动生成快照） |
| **探活/会话** | `POST /api/admin/health-check/run` | 手动立即触发一次站点在线探活 |
| | `GET /api/admin/sessions` & `DELETE /api/admin/sessions/:token` | 查看 `sa-token` 当前在线会话并支持强制踢下线 |

---

## 7. 前端双应用架构与交互规范（Portal + Shadcn Admin）

前端拆分为两个独立的 Vite React 子应用（放在 `frontend/portal/` 与 `frontend/admin/`，可用 pnpm/npm workspaces 共享基础 TypeScript 类型），由同一个 Nginx 容器分别挂载在 `/` 与 `/admin/`：

### 7.1 前台展示站（`frontend/portal/`，路由 `/`）

1. **视觉质感与性能**：
   - 背景层：`fixed inset-0` 全屏壁纸 + 独立遮罩层（`background: rgba(0,0,0, opacity)` + `backdrop-filter: blur(...)`），保障深浅壁纸下白色文字始终有 ≥ 4.5:1 可读对比度。
   - 玻璃态节制：仅在搜索框、联想下拉层、自动隐藏侧栏、轻量本地设置弹窗使用 `backdrop-filter` 毛玻璃；主网格中图标保持透明底 + 柔和投影，避免低端设备掉帧。
   - 卡片动效：悬停轻微上浮（`translateY(-3px)`）+ 图标微缩放（`scale(1.04)`），过渡时长 `180ms ease-out`。
   - 右上角提供简洁的「后台管理」入口图标（点击跳转 `/admin`），不在前台混入重型表单与表格逻辑。
2. **响应式断点**：
   - `≥ 1536px`：默认 6~8 列（可随全局设置调整）
   - `1024px ~ 1535px`：默认 5~6 列
   - `640px ~ 1023px`：4 列
   - `< 640px`（移动端）：2 列垂直滚动；隐藏左侧常驻栏改为左上角菜单抽屉；保留底部 ICP 备案与页脚备注自动换行展示以符合合规要求；大卡片 `2x1`/`2x2` 自动折合为通栏 2 列宽。
3. **状态分层（Zustand）**：
   - `usePortalStore`：保存 `/api/public/bootstrap` 拉取的只读公开数据（`settings` / `groups` / `sites`）。
   - `useLocalPrefStore`（`persist` 到 `localStorage`）：保存访客个体偏好（`minimalMode`、`networkMode: 'public'|'intranet'`、`selectedEngineId`、`searchHistory`、本地壁纸模糊/遮罩微调）。

### 7.2 后台管理端（`frontend/admin/`，基于 Shadcn Admin，路由 `/admin/`）

基于 **[satnaing/shadcn-admin](https://github.com/satnaing/shadcn-admin)** 架构定制，配置 Vite `base: '/admin/'` 与 TanStack Router `basepath: '/admin'`：

1. **认证与路由守卫**：
   - TanStack Router 根路由在 `_authenticated` 布局路由的 `beforeLoad` 中调用 `GET /api/auth/me` 校验 `sa-token` 会话；未登录自动重定向到 `/admin/login?redirect=...`。
   - 请求封装统一监听 `401` 响应，自动清空本地会话态并跳回登录页。
2. **数据与表单体系**：
   - **TanStack Query**：统一管理后台列表查询、乐观更新与缓存失效（新增/编辑/排序后自动刷新列表与仪表盘统计）。
   - **TanStack Table**：驱动 `/admin/sites` 作品资源管理页，支持列显隐、状态/分类 Faceted Filter、关键词检索、批量勾选操作。
   - **React Hook Form + Zod**：站点编辑抽屉（集成“输入网址 → 一键抓取标题/简介/Favicon”按钮）、分类弹窗与分栏系统设置表单的强类型校验。
   - **`@dnd-kit/sortable`**：在 `/admin/sites` 提供「表格模式 / 网格排序模式」切换开关，让站长既能批量管数据，又能像真实首页一样直观拖拽排序。
   - **`cmdk` 全局命令面板**：按 `Ctrl+K` / `Cmd+K` 快速跳转任意后台页面、搜索站点并直达编辑，或一键切换深浅主题 / 返回前台首页。

### 7.3 前端目录结构

```text
frontend/
├── Dockerfile                        # 一次构建 portal + admin 两个产物并打入 Nginx
├── nginx.conf                        # / -> portal, /admin/ -> admin, /api/ -> api
├── shared/
│   └── tokens.css                    # 前后台共享 OKLCH 语义 Design Tokens 与动效约束
├── portal/                           # 前台展示站（轻量无管理代码）
│   ├── package.json
│   ├── vite.config.ts                # base: '/'
│   └── src/
│       ├── api/public.ts             # bootstrap, suggest
│       ├── stores/                   # usePortalStore, useLocalPrefStore
│       ├── config/searchEngines.ts
│       ├── components/
│       │   ├── WallpaperLayer.tsx    # 全屏壁纸 + 遮罩层
│       │   ├── TopBarActions.tsx     # 极简模式、内外网切换、访客外观微调、跳转 /admin
│       │   ├── ClockWidget.tsx       # 数字时钟 + 农历 + 点击切换极简模式
│       │   ├── SearchBar.tsx         # 引擎切换 + 本地作品匹配 + 防抖远程联想
│       │   ├── SideNav.tsx           # 桌面自动隐藏侧栏 + 移动端抽屉
│       │   ├── SiteGrid.tsx          # 响应式网格
│       │   ├── SiteCard.tsx          # 1x1 / 2x1 / 2x2 卡片 + 探活角标 + 首字母兜底
│       │   ├── GuestPrefsModal.tsx   # 访客本地偏好设置 & 关于弹窗
│       │   └── IframePreviewModal.tsx
│       └── utils/                    # lunar.ts, iconFallback.ts
└── admin/                            # 后台管理端（Shadcn Admin 架构）
    ├── package.json
    ├── vite.config.ts                # base: '/admin/'
    ├── components.json               # shadcn/ui 配置
    └── src/
        ├── main.tsx                  # QueryClientProvider + RouterProvider
        ├── lib/api.ts                # 请求封装（自动携带 sa-token Cookie & 401 跳转）
        ├── components/
        │   ├── ui/                   # shadcn/ui 基础组件 (Button, Table, Sheet, Dialog, Command...)
        │   └── layout/               # AppSidebar, Header, SearchCommand (cmdk), ThemeSwitch
        ├── routes/
        │   ├── __root.tsx
        │   ├── (auth)/login.tsx      # /admin/login
        │   └── _authenticated/       # 统一 sa-token 登录守卫布局
        │       ├── route.tsx         # Sidebar + TopHeader 壳子
        │       ├── index.tsx         # /admin/ 概览仪表盘
        │       ├── sites/index.tsx   # /admin/sites 表格管理 + 拖拽排序视图
        │       ├── groups/index.tsx  # /admin/groups 分类管理
        │       ├── media/index.tsx   # /admin/media 图标与壁纸素材库
        │       ├── snapshots/index.tsx # /admin/snapshots 快照回滚与备份
        │       └── settings/         # /admin/settings/* 分栏设置（站点/主题/时钟搜索/安全）
        └── features/                 # 按领域拆分的 columns、Zod schemas、表单抽屉与 API hooks
            ├── sites/
            ├── groups/
            ├── media/
            ├── snapshots/
            └── settings/
```

---

## 8. `ui-craft` 视觉工艺与 Design Tokens 规范（Tailwind CSS + CSS Variables）

本章基于 `ui-craft`（三大仪表盘心法 + *Refactoring UI* 核心原则）制定前后台统一的视觉工艺标准，确保前台展示站（`/`）与后台 Shadcn Admin（`/admin`）**摆脱默认模板感**，达到作品集级别的细节质感。

### 8.1 视觉诊断先行：规避“业余仪表盘”三大信号

编码前与每次页面迭代时，先按以下三大维度审视布局、层级、颜色、间距与组件一致性，严禁落入默认模板反模式：

| 核心原则 | 常见默认模板反模式（严禁） | 本项目落地做法（必须） |
| :--- | :--- | :--- |
| **1. 数据驱动 UI** | 把所有数据塞进千篇一律的全灰表格；时间戳历史也用表格；数字居中/左对齐；长文本直接换行撑爆行高 | 枚举值用语义 Chip；数值/延迟列右对齐 + `tabular-nums`；长标题 `min-w-0 truncate` + Tooltip；`/admin/snapshots` 快照历史采用**垂直时间轴（Timeline）**而非表格；隐藏/草稿行整体 `opacity-60` 降噪 |
| **2. 渐进式披露** | 表格每行常驻 3~4 个彩色操作按钮；所有元信息摊在屏幕上；悬停操作毫无提示或无键盘焦点可达性 | 按使用频次分级：全局主操作常驻页头、行级常用操作 `group-hover:opacity-100 focus-visible:opacity-100` 渐进显现、破坏性删除收入 Kebab 菜单并二次确认、高频高级操作进右键菜单与 `Ctrl+K` 命令面板 |
| **3. 隐藏 UI 完备** | 只写“有数据的理想路径”；无骨架屏、无空状态、无错误重试；纯图标按钮无 Tooltip / `aria-label`；操作完成无反馈 | 每个异步区块标配 **Loading 骨架屏 + Empty 四要素空态 + Error 重试态**；所有纯图标按钮强制配 `aria-label` + Tooltip；静默操作全部配 Sonner Toast（破坏性操作附 5 秒撤销 Undo） |

### 8.2 去模板化布局：少卡片、少边框、克制阴影与渐变

1. **拒绝卡片套娃与边框泛滥**：
   - 用**背景明度分层**（亮色：`bg-zinc-50` 画布 → `bg-white` 卡片 → `bg-zinc-100/60` 选中态；暗色：`bg-zinc-950` → `bg-zinc-900` → `bg-zinc-800`）与**留白间距分组**建立结构，而非给每个小块套 `border` + `rounded-lg` + `shadow`。
   - 表格禁止使用竖向列边框，仅保留横向 `divide-y divide-border`；侧栏导航激活态优先使用 **2px 品牌色左强调边线**（`border-l-2 border-primary bg-muted/50`）替代大面积高饱和色块。
2. **内容驱动容器宽度，拒绝僵硬 12 列栅格**：
   - 侧栏固定宽度 `w-60`（240px），不随 4K 屏幕拉伸；设置页与表单页内容容器限制 `max-w-3xl` / `max-w-4xl` 居中，保证行宽处于舒适阅读范围（`45–75ch`）；数据表格容器上限 `max-w-screen-2xl mx-auto`。
   - 多区域页面使用明确轨道的 CSS Grid（如 `grid-template-columns: 240px minmax(0, 1fr)`）与 `repeat(auto-fit, minmax(240px, 1fr))`，避免机械的 `col-span-*` 断点阶梯。
3. **单一光源与克制投影 / 禁用花哨渐变**：
   - 全局统一**正上方单一光源**，严格遵守海拔层级：Flush（页面底/内容区无阴影）→ Resting（`shadow-sm`，输入框与默认卡片）→ Lifted（`shadow-md`，悬停卡片与吸顶栏）→ Floating（`shadow-lg`，Popover/下拉菜单/Tooltip）→ Modal（`shadow-2xl`，Dialog/Sheet）。
   - **禁止**在表格行上加阴影，**禁止**按钮阴影层级高于弹窗，**禁止**在后台使用装饰性多色渐变背景；前台仅允许壁纸之上的功能性暗色遮罩以保障白色文字可读性。

### 8.3 统一的 CSS Design Tokens 与 OKLCH 色彩体系

前后台共用同一套基于 **OKLCH** 与 **单一中性色族（统一 `zinc` 冷灰，绝不与 `slate`/`stone` 混用）** 的语义化 Token，组件内严禁硬编码 Hex：

```css
/* frontend/shared/tokens.css（Portal 与 Shadcn Admin 共享语义基座） */
:root {
  /* 表面与层级（通过明度差自然分层，减少边框依赖） */
  --background: oklch(0.985 0 0);           /* zinc-50：画布底色 */
  --foreground: oklch(0.141 0.005 285.8);   /* zinc-950：主文本 */
  --card: oklch(1 0 0);                     /* white：卡片表面 */
  --card-foreground: oklch(0.141 0.005 285.8);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.141 0.005 285.8);

  /* 语义强调与弱化 */
  --primary: oklch(0.546 0.149 162.5);      /* emerald-600：主操作与焦点强调 */
  --primary-foreground: oklch(1 0 0);
  --secondary: oklch(0.967 0.001 286.4);    /* zinc-100 */
  --secondary-foreground: oklch(0.21 0.006 285.9);
  --muted: oklch(0.967 0.001 286.4);        /* zinc-100 */
  --muted-foreground: oklch(0.552 0.016 285.9); /* zinc-500，白底对比度 ≈ 5.0:1 达 AA */
  --accent: oklch(0.967 0.001 286.4);
  --accent-foreground: oklch(0.21 0.006 285.9);
  --destructive: oklch(0.577 0.245 27.3);   /* red-600 */
  --destructive-foreground: oklch(1 0 0);

  /* 边框、输入与焦点环 */
  --border: oklch(0.92 0.004 286.3);        /* zinc-200 */
  --input: oklch(0.92 0.004 286.3);
  --ring: oklch(0.546 0.149 162.5);

  /* 统一圆角与布局密度 Token */
  --radius-sm: 0.375rem;   /* 6px：Badge / 小按钮 / 输入框 */
  --radius-md: 0.5rem;     /* 8px：卡片 / 下拉面板 */
  --radius-lg: 0.75rem;    /* 12px：弹窗 / 抽屉 / 作品大卡 */
  --sidebar-width: 15rem;  /* 240px 固定侧栏宽 */
  --transition-fast: 150ms;
  --transition-base: 180ms;
}

.dark {
  --background: oklch(0.141 0.005 285.8);   /* zinc-950 */
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.21 0.006 285.9);          /* zinc-900 */
  --card-foreground: oklch(0.985 0 0);
  --popover: oklch(0.21 0.006 285.9);
  --popover-foreground: oklch(0.985 0 0);
  --primary: oklch(0.696 0.17 162.5);       /* emerald-500 */
  --primary-foreground: oklch(0.141 0.005 285.8);
  --secondary: oklch(0.274 0.006 286.0);    /* zinc-800 */
  --secondary-foreground: oklch(0.985 0 0);
  --muted: oklch(0.274 0.006 286.0);
  --muted-foreground: oklch(0.705 0.015 286.1); /* zinc-400 */
  --accent: oklch(0.274 0.006 286.0);
  --accent-foreground: oklch(0.985 0 0);
  --destructive: oklch(0.637 0.237 25.3);
  --destructive-foreground: oklch(0.985 0 0);
  --border: oklch(0.274 0.006 286.0);
  --input: oklch(0.274 0.006 286.0);
  --ring: oklch(0.696 0.17 162.5);
}

/* 尊重系统减弱动态效果设置 */
@media (prefers-reduced-motion: reduce) {
  *, ::before, ::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

#### 五色数据信号规范（Color is never the only signal）
颜色必须承载可解码语义，且**永远配图标或文本作为第二信号**；同时禁止在有色背景上使用中性灰文字（必须使用同色相深色文字）：

| 语义 Tone | 亮色 / 暗色 Tailwind 组合 | 配套图标 | 典型使用场景 |
| :--- | :--- | :--- | :--- |
| `success` | `bg-emerald-100 text-emerald-700 ring-1 ring-emerald-500/30 dark:bg-emerald-950 dark:text-emerald-300` | `CheckCircle2` / 绿点 | 站点探活在线（`up`）、保存成功、已发布 |
| `error` | `bg-red-100 text-red-700 ring-1 ring-red-500/30 dark:bg-red-950 dark:text-red-300` | `XCircle` | 站点探活异常（`down`）、校验报错、危险确认 |
| `warning` | `bg-amber-100 text-amber-700 ring-1 ring-amber-500/30 dark:bg-amber-950 dark:text-amber-300` | `AlertTriangle` | 高延迟告警、未引用孤儿素材提示 |
| `info` | `bg-sky-100 text-sky-700 ring-1 ring-sky-500/30 dark:bg-sky-950 dark:text-sky-300` | `Info` / `Sparkles` | 重点推荐标记、内网双链标识、新特性提示 |
| `neutral` | `bg-zinc-100 text-zinc-700 ring-1 ring-zinc-500/30 dark:bg-zinc-800 dark:text-zinc-300` | `CircleDashed` | 草稿/隐藏状态、未探测（`unknown`）、普通标签 |

### 8.4 排版、字体与间距刻度规范

1. **字号与字重刻度（禁止随意发明中间字号）**：
   - 字体栈：无衬线 `Inter`（或系统现代中文字体栈 `PingFang SC / Microsoft YaHei`），代码/延迟/URL/快捷键用 `JetBrains Mono` / `ui-monospace`；后台禁用衬线体与 `font-light (300)`。
   - 工作刻度：`text-[10px]`（`kbd` 提示/极细元信息）→ `text-xs`（12px，表格次要文本/时间戳/Chip）→ `text-sm`（14px，表格主文本/表单/导航项）→ `text-base`（16px，正文说明）→ `text-lg`（18px，分区标题）→ `text-2xl` / `text-3xl`（页标题与 KPI 大数字，`font-semibold tracking-tight leading-tight`）。
   - **层级优先级**：先用「字重（`font-medium`/`font-semibold`）+ 色彩（`text-foreground` vs `text-muted-foreground`）」区分主次，再调字号，最后才用背景/边框装饰。大数字配小型单位时采用 `items-baseline` 基线对齐（如 `42`<small>`ms`</small>）。
2. **4px 基准非线间距系统（Gap-first + 邻近分组）**：
   - 全部使用 Tailwind 标准刻度（`1`/`1.5`/`2`/`3`/`4`/`5`/`6`/`8`/`12`），**禁止** `mt-[13px]` 等任意像素魔数。
   - **容器优先用 `gap`**，禁止给 Flex/Grid 子元素逐个写 `mr-2`；`margin` 仅用于跨区域边界（如标题下方 `mt-6`）。
   - **消除歧义间距（邻近原则）**：
     - 表单标签与输入框：`gap-1.5`（6px）
     - 同组相邻字段：`space-y-4`（16px）
     - 表单大分区之间：`space-y-6` ~ `space-y-8`（24~32px）
     - 卡片内边距：标准 `p-5` ~ `p-6`（20~24px），绝不紧贴边缘
     - 后台列表/表格行内边距：默认紧凑 `py-2.5 px-4`，行内图标与文字 `gap-2`

### 8.5 核心组件工艺细则

| 组件 | `ui-craft` 精细要求 |
| :--- | :--- |
| **标题与页头** | 区分语义标签（`<h1>`/`<h2>`）与视觉样式；页头仅放「标题 + 1 句弱化副标题（`text-sm text-muted-foreground`）+ 右侧 1 个主操作按钮」；分区小标题弱化为 `text-xs font-semibold uppercase tracking-wider text-muted-foreground` |
| **KPI 统计卡** | 仪表盘顶部限 3~4 张，避免堆砌；采用「左上小号弱化标签 + 右上带方向图标的环比/状态 Chip + 中部 `text-3xl font-semibold tabular-nums tracking-tight` 数值 + 底部 1 行辅助说明」；有时间维度时可配极简 Sparkline |
| **数据表格（`/admin/sites` 等）** | 8 项必备工艺：① `sticky top-0 bg-muted/40` 吸顶表头；② 身份列「本地图标 + 主标题 `font-medium truncate` + 次行 URL/简介 `text-xs text-muted-foreground truncate`」且带 `min-w-0`；③ 状态/规格用语义 Chip（色+图标+文）；④ 延迟/排序/计数列 `text-right tabular-nums`；⑤ 相对时间弱化显示（Hover 展示完整时间）；⑥ 隐藏/草稿行 `opacity-60`；⑦ 行操作 `opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity`；⑧ 顶部单行 Filter Bar（带数量角标的状态 Toggle Group + 分类/标签 Combobox + 右侧紧凑搜索框） |
| **快照时间轴（`/admin/snapshots`）** | 弃用表格，改用左侧垂直连接线 Timeline：节点圆点 + `ring-4 ring-background` 镂空层次、操作摘要、操作人、相对时间与一键「查看 Diff / 事务回滚」按钮 |
| **表单与抽屉** | 站点增改使用右侧 `Sheet` 抽屉（不打断列表上下文）；标签居上左对齐且弱于输入值；网址框右侧集成「一键抓取 Meta/图标」按钮（执行中显示 Spinner）；必填项配星号 + 具体错误说明文字，提交按钮防重复点击 |
| **按钮与微交互** | 同一操作区仅允许 **1 个实心 `default` 主按钮**，其余次要动作降级为 `outline` 或 `ghost`；工具栏/筛选按钮统一 `size="sm"`；所有纯图标按钮强制配 `aria-label` + Tooltip（表格行内优先 `side="left"`）；所有交互态必须具备 `:focus-visible` 焦点环（`ring-2 ring-ring ring-offset-2`）与 `150–200ms` 过渡 |
| **空状态（Empty State）** | 列表为空、搜索无结果、素材库为空均必须具备 4 要素：① 单色柔和圆形图标（`size-12 rounded-full bg-muted text-muted-foreground`）；② 现在时清晰标题（如「还没有收录作品」）；③ 解释原因与下一步指引的副标题；④ 唯一主行动按钮（如「新增第一个作品」或「重置筛选条件」），文案克制真诚 |
| **加载态（Loading）与错误态（Error）** | 表格、KPI 卡片、前台作品网格统一使用**镜像真实布局的 Skeleton 骨架屏**（延迟 200ms 后显示防快网闪烁，相邻行交错 `animation-delay`）；按钮内局部动作使用小型 Spinner；接口异常渲染清晰 Alert + 「重新加载」按钮，禁止裸露技术栈报错或白屏 |

### 8.6 前后台视觉协同约定

- **后台 Shadcn Admin（`/admin`）**：完整遵循上述亮/暗双模式 OKLCH Token，默认偏向信息高密度与高可读性，保证站长日常增删改与排序高效顺手。
- **前台展示站（`/`）**：共享相同的字号、间距、圆角、状态语义色（如在线探活绿点/离线灰点）与交互动效时长（`180ms ease-out`），但在全屏风景壁纸上叠加专用暗色玻璃前景变量（`--portal-glass-bg`、`--portal-glass-border`、`--portal-text-shadow`），确保任何壁纸下图标标签、时钟与毛玻璃搜索栏都具备清晰层次与无障碍对比度。

---

## 9. 后端工程结构与核心模块（Rust + Axum）

### 9.1 后端目录结构

```text
backend/
├── Cargo.toml
├── Cargo.lock
├── Dockerfile
├── migrations/
│   └── 0001_init.sql
└── src/
    ├── main.rs                     # 启动入口、日志初始化、迁移、路由组装与优雅停机
    ├── config.rs                   # 强类型环境变量解析
    ├── error.rs                    # 统一 AppError -> HTTP 状态码与 JSON 映射
    ├── state.rs                    # AppState (PgPool, Option<RedisClient>, SaTokenState, Config)
    ├── db/
    │   └── seed.rs                 # 首次启动初始化管理员账号与默认 site_settings / 示例数据
    ├── auth/
    │   ├── mod.rs                  # sa-token 初始化（Redis/DB/Memory 适配）与 PathAuthConfig
    │   └── password.rs             # Argon2id 哈希与校验
    ├── models/
    │   ├── group.rs
    │   ├── site.rs
    │   ├── settings.rs
    │   └── snapshot.rs
    ├── routes/
    │   ├── mod.rs
    │   ├── public.rs               # /health, /api/public/bootstrap, /api/public/suggest
    │   ├── auth.rs                 # /api/auth/*
    │   └── admin.rs                # /api/admin/*
    └── services/
        ├── meta_fetcher.rs         # SSRF 校验 + HTML 解析 + Favicon 下载落盘
        ├── suggest_proxy.rs        # 搜索引擎联想代理 + 缓存
        ├── snapshot.rs             # 事务级快照写入（自动裁剪保留 10 条）与回滚
        ├── upload.rs               # 魔数校验 + 落盘管理
        └── health_check.rs         # Tokio interval 并发有限度（Semaphore）探活任务
```

### 9.2 核心 Crate 依赖参考（`backend/Cargo.toml`）

```toml
[dependencies]
axum = { version = "0.8", features = ["multipart"] }
tokio = { version = "1", features = ["full"] }
tower = "0.5"
tower-http = { version = "0.6", features = ["cors", "trace", "compression-gzip", "limit"] }

# 数据库（PostgreSQL + 自动迁移）
sqlx = { version = "0.8", features = ["runtime-tokio-rustls", "postgres", "chrono", "json", "migrate"] }

# sa-token 鉴权与存储插件（实际编码时锁定 crates.io 最新兼容小版本）
sa-token-core = "0.2"
sa-token-plugin-axum = "0.2"
sa-token-storage-redis = "0.2"
# 若使用精简无 Redis 模式，可改用 sa-token-storage-database = "0.2"

# 密码哈希 / 序列化 / 时间 / UUID
argon2 = "0.5"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
chrono = { version = "0.4", features = ["serde"] }
uuid = { version = "1", features = ["v4"] }

# 网络抓取、HTML 解析与日志
reqwest = { version = "0.12", default-features = false, features = ["rustls-tls", "json", "gzip"] }
scraper = "0.22"
url = "2"
infer = "0.16"        # 上传文件魔数校验
thiserror = "2"
tracing = "0.1"
tracing-subscriber = { version = "0.3", features = ["env-filter"] }
```

> 注：实际初始化工程时需核对 `sa-token-plugin-axum` 对 `axum` 主版本（`0.7` 或 `0.8`）的依赖要求，确保两者版本完全匹配。

---

## 10. Docker Compose 部署与运维方案

### 10.1 `docker-compose.yml`（标准 4 容器版）

```yaml
services:
  db:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: ${POSTGRES_DB:-nav_portal}
      POSTGRES_USER: ${POSTGRES_USER:-nav_user}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?请在 .env 中配置 POSTGRES_PASSWORD}
      TZ: Asia/Shanghai
    volumes:
      - pg_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-nav_user} -d ${POSTGRES_DB:-nav_portal}"]
      interval: 5s
      timeout: 5s
      retries: 10
    networks:
      - internal

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    command: ["redis-server", "--appendonly", "yes", "--requirepass", "${REDIS_PASSWORD:?请在 .env 中配置 REDIS_PASSWORD}"]
    volumes:
      - redis_data:/data
    healthcheck:
      test: ["CMD", "redis-cli", "-a", "${REDIS_PASSWORD}", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10
    networks:
      - internal

  api:
    build:
      context: ./backend
      dockerfile: Dockerfile
    restart: unless-stopped
    env_file: .env
    environment:
      BIND_ADDR: 0.0.0.0:3000
      DATABASE_URL: postgres://${POSTGRES_USER:-nav_user}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB:-nav_portal}
      REDIS_URL: redis://:${REDIS_PASSWORD}@redis:6379/0
      SA_TOKEN_STORAGE: ${SA_TOKEN_STORAGE:-redis}
      UPLOAD_DIR: /data/uploads
      RUST_LOG: ${RUST_LOG:-info,nav_backend=debug}
    volumes:
      - ./data/uploads:/data/uploads
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_healthy
    healthcheck:
      test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:3000/health || exit 1"]
      interval: 10s
      timeout: 3s
      retries: 5
    networks:
      - internal

  web:
    build:
      context: ./frontend
      dockerfile: Dockerfile
    restart: unless-stopped
    ports:
      - "${APP_PORT:-8080}:80"
    volumes:
      - ./data/uploads:/usr/share/nginx/html/uploads:ro
    depends_on:
      api:
        condition: service_healthy
    networks:
      - internal

volumes:
  pg_data:
  redis_data:

networks:
  internal:
    driver: bridge
```

> **若需切换为精简 3 容器版（无 Redis）**：移除 `redis` 服务及 `api.depends_on.redis`，将 `.env` 中 `SA_TOKEN_STORAGE=database`（使用 `sa-token-storage-database` 落盘到 PostgreSQL）即可。

### 10.2 环境变量模板（`.env.example`）

```env
# 对外访问端口
APP_PORT=8080

# PostgreSQL
POSTGRES_DB=nav_portal
POSTGRES_USER=nav_user
POSTGRES_PASSWORD=replace_with_strong_pg_password

# Redis（标准 4 容器版使用）
REDIS_PASSWORD=replace_with_strong_redis_password

# 首次启动初始化站长账号（仅当 sys_users 为空时生效）
ADMIN_USERNAME=admin
ADMIN_PASSWORD=replace_with_strong_admin_password

# sa-token 配置
SA_TOKEN_STORAGE=redis
SA_TOKEN_TIMEOUT_SECS=604800

# 日志与探活
RUST_LOG=info
ENABLE_HEALTH_CHECK=false
```

### 10.3 多阶段 Dockerfile 参考

#### 后端 `backend/Dockerfile`（`cargo-chef` 缓存依赖，二次构建极快）
```dockerfile
FROM rust:1-bookworm AS chef
RUN cargo install cargo-chef --locked
WORKDIR /app

FROM chef AS planner
COPY . .
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS builder
COPY --from=planner /app/recipe.json recipe.json
RUN cargo chef cook --release --recipe-path recipe.json
COPY . .
RUN cargo build --release --bin nav-backend

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates wget \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=builder /app/target/release/nav-backend /usr/local/bin/nav-backend
RUN mkdir -p /data/uploads/icons /data/uploads/wallpapers
EXPOSE 3000
CMD ["nav-backend"]
```

#### 前端 `frontend/Dockerfile`（同时构建 Portal 与 Shadcn Admin，单 Nginx 托管）
```dockerfile
FROM node:22-alpine AS portal-builder
WORKDIR /app/portal
COPY portal/package*.json ./
RUN npm ci
COPY portal/ .
RUN npm run build

FROM node:22-alpine AS admin-builder
WORKDIR /app/admin
COPY admin/package*.json ./
RUN npm ci
COPY admin/ .
RUN npm run build

FROM nginx:1.27-alpine AS runtime
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=portal-builder /app/portal/dist /usr/share/nginx/html/portal
COPY --from=admin-builder  /app/admin/dist  /usr/share/nginx/html/admin
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

### 10.4 Nginx 配置参考（`frontend/nginx.conf`）

```nginx
server {
    listen 80;
    server_name _;

    client_max_body_size 10m;
    gzip on;
    gzip_types text/plain text/css application/json application/javascript image/svg+xml;

    # 1. 反代 Rust API
    location /api/ {
        proxy_pass http://api:3000/api/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # 2. 本地上传/缓存的 SVG 图标强制沙箱防 XSS
    location ~* ^/uploads/.*\.svg$ {
        root /usr/share/nginx/html;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Content-Security-Policy "default-src 'none'; sandbox" always;
        expires 30d;
        add_header Cache-Control "public, max-age=2592000";
    }

    # 3. 本地上传/缓存的其他图标与壁纸
    location /uploads/ {
        root /usr/share/nginx/html;
        add_header X-Content-Type-Options "nosniff" always;
        expires 30d;
        add_header Cache-Control "public, max-age=2592000";
    }

    # 4. 后台管理端 Shadcn Admin SPA (/admin/)
    location = /admin {
        return 301 /admin/;
    }

    location /admin/assets/ {
        root /usr/share/nginx/html;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location /admin/ {
        root /usr/share/nginx/html;
        index index.html;
        try_files $uri $uri/ /admin/index.html;
    }

    # 5. 前台展示站静态资源强缓存
    location /assets/ {
        root /usr/share/nginx/html/portal;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # 6. 前台展示站 SPA (/)
    location / {
        root /usr/share/nginx/html/portal;
        index index.html;
        try_files $uri $uri/ /index.html;
    }
}
```

### 10.5 运维、HTTPS 与本地开发注意事项

1. **HTTPS 接入**：生产环境建议在宿主机前端加一层 **Caddy**（自动申请与续期 Let's Encrypt 证书）或已有宿主机 Nginx 反代至 `127.0.0.1:8080`。
2. **定期完整备份与恢复**：使用仓库内置的 `python scripts/portal_backup.py backup` / `verify` / `restore --confirm`，在维护窗口内自动暂停 `web` 与 `api`、导出自定义压缩格式 PostgreSQL 备份并归档 `data/uploads/`（含 SHA-256 清单校验、归档 `0600` 权限保护以及单事务失败自动回滚目录切换）。
3. **国内部署合规**：若部署在中国大陆境内服务器并绑定域名对外公开，需完成工信部 ICP 备案并在站长设置中填入备案号（页脚自动链接至 `beian.miit.gov.cn`）。
4. **当前本机工具链提示**：
   - 本机已安装 `rustc 1.100.1`、`cargo 1.100.1`、`Docker 29.8.2`，可直接编译 Rust 与执行 `docker compose up --build`。
   - 本机宿主机 `Node.js` 为 `v14.21.3`：容器构建使用 `node:22-alpine` 不受影响；如需在宿主机本地热更新调试 React，建议通过 `nvm-windows` 或 `fnm` 安装 Node 20/22 LTS。

---

## 11. 实施里程碑与验收清单

### 11.1 分阶段里程碑

| 阶段 | 核心交付物 | 验收标准 |
| :--- | :--- | :--- |
| **Phase 1：工程骨架与容器基座** | Monorepo 目录、`docker-compose.yml`、`.env.example`、`0001_init.sql`、健康检查接口、共享 `tokens.css` | `docker compose up --build` 冷启动成功，PG 自动建表并生成默认站长账号与示例数据 |
| **Phase 2：Rust 后端核心 API** | `sa-token` 登录拦截、公开聚合 & 联想代理、分类/站点 CRUD & 拖拽排序、SSRF 安全抓图、上传、备份导出导入 | 未登录访问 `/api/admin/*` 返回 `401`；登录后可增删改站点并自动抓取远程图标落盘；SSRF 内网地址被拒绝 |
| **Phase 3：前台 Portal + 后台 Shadcn Admin** | 前台壁纸遮罩、时钟/农历 + 极简模式、多引擎聚合搜索、响应式作品网格、内外网切换；后台基于 **Shadcn Admin + `ui-craft` 规范** 交付登录页、仪表盘、站点 TanStack Table + 拖拽排序视图、分类管理、分栏设置与备份 | 桌面端 `1440×900` 与移动端 `390×844` 前后台布局无错位；未登录访问 `/admin/*` 自动跳登录；后台增删改与排序即时同步到前台 `/`；满足 11.2 全部 `ui-craft` 运行时验收项 |
| **Phase 4：V2 增强与上线打磨** | 最近 10 次快照 Timeline 回滚与 Diff、素材库管理与孤儿清理、可选定时在线探活角标、`sa-token` 在线会话踢出、生产安全头核查 | 快照回滚后数据一致；全链路重启容器数据与登录态不丢失；亮暗双模式与无障碍核查全部通过 |

### 11.2 运行时页面与 `ui-craft` 质量验收清单

每次前端开发或改版完成后，**必须运行项目并在真实浏览器检查页面与控制台**，逐项确认：

- [ ] **控制台与网络零异常**：前台 `/` 与后台 `/admin/*` 所有页面 Console 无报错/无 React Hydration 或 Key 警告，Network 无非预期 4xx/5xx 请求。
- [ ] **视觉层级与克制检查**：每屏 1 秒内能分辨主焦点；同操作区仅 1 个实心 Primary 按钮；无嵌套多层边框卡片、无表格阴影、无后台花哨渐变、无有色背景上的灰色文字。
- [ ] **数据驱动与对齐检查**：表格数值/延迟列右对齐并启用 `tabular-nums`；长文本正确截断并带 Tooltip；隐藏/草稿行以 `opacity-60` 弱化；状态全部采用「颜色 + 图标 + 文本」组合；快照历史采用时间轴而非表格。
- [ ] **渐进披露与隐藏 UI 检查**：行级操作支持 `group-hover` 与键盘 `focus-visible` 显现；所有纯图标按钮含 `aria-label` 与 Tooltip；每个异步区域具备 Skeleton 骨架屏、4 要素空状态与 Error 重试态；保存/删除/排序均触发 Sonner Toast。
- [ ] **亮暗模式、响应式与键盘可达性**：亮/暗模式切换无硬编码颜色错乱；`1440×900` 与 `390×844` 视口无横向溢出；全程 Tab 键有清晰 `:focus-visible` 焦点环；`Ctrl+K` / `Cmd+K` 命令面板可正常唤起并导航。

---

## 12. 已落地扩展模块与架构演进记录

在 V1/V2 导航门户基座之上，项目已完整演进并落地以下核心生产特性：

1. **软件发布与下载中心（`0002_software_releases.sql`）**：
   - 新增 `software_apps` 与 `software_releases` 表，支持最大 512MB 安装包流式上传（自动计算 SHA-256、失败自动清理 `PendingFile`）与外部直链发布。
   - 按 `(app_id, platform, LOWER(arch))` 独立维护各平台/架构的最新版本，隐藏或删除最新版本时自动晋升同槽位次新版本。
   - 生产环境通过 Nginx `X-Accel-Redirect` (`/internal-releases/`) 零拷贝断点续传下载；本地开发直连 API 时自动切换为支持 HTTP `Range` (`206 Partial Content`) 且豁免全局 Gzip 的流式传输，并带 10 秒同 IP 下载计数防刷冷却。
   - 后台支持软件列表行首拖拽调整 `sort_order`、上传过程中随时取消（`AbortSignal`）以及将软件截图独立归档至 `/uploads/screenshots/`。

2. **历史标识保留、访客统计与多首页布局（`0003_portal.sql` & `0004_hardening.sql`）**：
   - `software_links` 表配合触发器与 `idx_software_links_app_id` 索引自动记录历史 `slug`；修改软件英文标识后，访问旧分享链接可无闪烁跳转至新地址，并支持后台手动释放历史标识。
   - `portal_activity` 表按天统计首页浏览（`view`）、作品点击（`open`）与失效链接反馈（`broken`），内置独立冷却池与 90 天自动留存清理；后台仪表盘可一键跳转至对应作品或软件管理项。
   - `site_settings.site_profile` 支持 `navigation` / `portfolio` / `software` / `custom` 四种首页布局模式及内网地址公开开关（`publishIntranet` 默认关闭）。

3. **服务端 SEO / OpenGraph 元信息注入（Nginx SSI + `/api/public/seo-meta`）**：
   - 前台 `index.html` 内置 Nginx SSI 指令 `<!--# include virtual="/_seo_meta" stub="seo_fallback" -->`，Nginx 内部子请求转发原始 `X-Original-URI` 至 Rust `/api/public/seo-meta`。
   - 服务端针对 `/`、`/software` 与 `/software/<slug>` 动态输出经严格 HTML 转义的 `<title>`、`<meta property="og:*">` 与 `<link rel="icon">`，使微信、Telegram、飞书、X 等不执行 JS 的爬虫也能抓取完整分享卡片。

4. **生产安全、性能与离线备份加固**：
   - **可信代理链**：Nginx 默认仅对 `127.0.0.1` / `::1` 及显式配置的 `TRUSTED_PROXY_CIDR` 启用 `real_ip_header`，Rust 后端结合 `ConnectInfo<SocketAddr>` 与 `TRUSTED_PROXIES` 校验直接连接对端，彻底杜绝伪造 `X-Forwarded-For` 绕过限流或无代理头时共享 `"unknown"` 限流桶。
   - **运行时与容器降权**：Argon2id 密码哈希与校验全部卸载至 `tokio::task::spawn_blocking`；定时探活支持配置保存后 `Notify` 实时唤醒与单飞互斥，并过滤隐藏分类；API 容器通过 `gosu` 初始化卷权限后降权至非 root 用户 `navapp (10001)` 运行。
   - **完整离线备份（`scripts/portal_backup.py`）**：支持 `backup` / `verify` / `restore --confirm` 以及 GitHub Actions 全链路 CI（`rustfmt`、`clippy -D warnings`、`cargo test`、双前端生产构建与 Python 备份单测）。
