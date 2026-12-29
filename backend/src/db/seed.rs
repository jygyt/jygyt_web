use serde_json::json;
use sqlx::PgPool;

use crate::auth::hash_password;
use crate::config::AppConfig;

pub async fn run_migrations_and_seed(pool: &PgPool, config: &AppConfig) -> Result<(), String> {
    sqlx::migrate!("./migrations")
        .run(pool)
        .await
        .map_err(|e| format!("database migration failed: {e}"))?;

    seed_admin_user(pool, config).await?;
    seed_default_settings(pool).await?;
    seed_default_content(pool).await?;
    Ok(())
}

async fn seed_admin_user(pool: &PgPool, config: &AppConfig) -> Result<(), String> {
    let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM sys_users")
        .fetch_one(pool)
        .await
        .map_err(|e| format!("failed to query sys_users count: {e}"))?;

    if count.0 == 0 {
        let password_hash =
            hash_password(&config.admin_password).map_err(|e| format!("hash failed: {e}"))?;
        sqlx::query(
            "INSERT INTO sys_users (username, password_hash, nickname, roles) VALUES ($1, $2, $3, $4)",
        )
        .bind(&config.admin_username)
        .bind(&password_hash)
        .bind("站长")
        .bind(json!(["admin"]))
        .execute(pool)
        .await
        .map_err(|e| format!("failed to seed admin user: {e}"))?;

        tracing::info!(
            username = %config.admin_username,
            "seeded initial admin account"
        );
    }

    Ok(())
}

async fn seed_default_settings(pool: &PgPool) -> Result<(), String> {
    let defaults = [
        (
            "site_profile",
            json!({
                "title": "个人作品与资源导航站",
                "subtitle": "独立项目、效率工具与精选技术资源聚合",
                "icp": "",
                "email": "",
                "github": "https://github.com/jygyt",
                "footerNote": "Powered by Rust + React"
            }),
        ),
        (
            "default_theme",
            json!({
                "wallpaperUrl": "preset:dune",
                "blur": 0,
                "maskOpacity": 0.34,
                "columns": 6,
                "iconSize": 58,
                "iconRadius": 16,
                "sidebarAutoHide": true
            }),
        ),
        (
            "clock_config",
            json!({
                "visible": true,
                "is24Hour": true,
                "showSeconds": true,
                "showLunar": true
            }),
        ),
        (
            "search_config",
            json!({
                "defaultEngine": "bing",
                "enableSuggest": true,
                "enableLocalFilter": true,
                "openInNewTab": true
            }),
        ),
        (
            "health_check",
            json!({
                "enabled": false,
                "intervalSeconds": 300,
                "timeoutMs": 4000
            }),
        ),
        (
            "studio_3d",
            json!({
                "enabled": true,
                "defaultMode": "2d",
                "timeMode": "auto",
                "weather": "clear",
                "enableAudio": true,
                "enableCat": true,
                "tagline": "PERSONAL STUDIO",
                "catName": "橘子"
            }),
        ),
    ];

    for (key, value) in defaults {
        sqlx::query(
            "INSERT INTO site_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING",
        )
        .bind(key)
        .bind(value)
        .execute(pool)
        .await
        .map_err(|e| format!("failed to seed setting {key}: {e}"))?;
    }

    Ok(())
}

async fn seed_default_content(pool: &PgPool) -> Result<(), String> {
    let (group_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM nav_groups")
        .fetch_one(pool)
        .await
        .map_err(|e| format!("failed to query nav_groups count: {e}"))?;
    let (snapshot_count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM nav_snapshots")
        .fetch_one(pool)
        .await
        .map_err(|e| format!("failed to query nav_snapshots count: {e}"))?;

    // Only seed sample groups/sites on a fresh database; if snapshots exist, the admin
    // deliberately cleared groups and demo items must not resurrect on restart.
    if group_count > 0 || snapshot_count > 0 {
        return Ok(());
    }

    let g1: (i64,) = sqlx::query_as(
        "INSERT INTO nav_groups (name, icon, sort_order, is_visible) VALUES ($1, $2, 0, TRUE) RETURNING id",
    )
    .bind("个人作品")
    .bind("Sparkles")
    .fetch_one(pool)
    .await
    .map_err(|e| format!("seed group 1 failed: {e}"))?;

    let g2: (i64,) = sqlx::query_as(
        "INSERT INTO nav_groups (name, icon, sort_order, is_visible) VALUES ($1, $2, 1, TRUE) RETURNING id",
    )
    .bind("效率工具")
    .bind("Wrench")
    .fetch_one(pool)
    .await
    .map_err(|e| format!("seed group 2 failed: {e}"))?;

    let g3: (i64,) = sqlx::query_as(
        "INSERT INTO nav_groups (name, icon, sort_order, is_visible) VALUES ($1, $2, 2, TRUE) RETURNING id",
    )
    .bind("技术文档")
    .bind("BookOpen")
    .fetch_one(pool)
    .await
    .map_err(|e| format!("seed group 3 failed: {e}"))?;

    let sample_sites = [
        (
            g1.0,
            "个人导航门户",
            "基于 Rust Axum + PostgreSQL + React + Shadcn Admin 构建的个人作品展示与导航系统",
            "https://github.com/jygyt/jygyt_web",
            None::<&str>,
            Some("https://github.com/jygyt/jygyt_web"),
            "lucide",
            "Compass",
            "#059669",
            "2x1",
            json!(["自研", "开源", "Rust"]),
            true,
            0,
        ),
        (
            g1.0,
            "技术博客",
            "系统架构、Rust 后端实践与前端设计工程笔记",
            "https://github.com",
            None,
            None,
            "lucide",
            "PenTool",
            "#0284c7",
            "1x1",
            json!(["博客", "专栏"]),
            false,
            1,
        ),
        (
            g1.0,
            "实时监控面板",
            "自建服务器与容器在线状态监测面板（支持内外网双地址切换）",
            "https://status.example.com",
            Some("http://192.168.1.10:3001"),
            None,
            "lucide",
            "Activity",
            "#7c3aed",
            "1x1",
            json!(["自建", "运维"]),
            false,
            2,
        ),
        (
            g1.0,
            "在线云笔记",
            "私有化部署的 Markdown 知识库与代码片段整理",
            "https://notes.example.com",
            Some("http://192.168.1.10:5230"),
            None,
            "lucide",
            "FileText",
            "#ea580c",
            "1x1",
            json!(["知识库"]),
            false,
            3,
        ),
        (
            g2.0,
            "Excalidraw 白板",
            "手绘风格架构图与流程图在线协作白板",
            "https://excalidraw.com",
            None,
            Some("https://github.com/excalidraw/excalidraw"),
            "lucide",
            "Shapes",
            "#4f46e5",
            "1x1",
            json!(["绘图", "开源"]),
            false,
            0,
        ),
        (
            g2.0,
            "CyberChef 工具箱",
            "编码、哈希、正则、JSON 与加解密一站式安全工具",
            "https://gchq.github.io/CyberChef/",
            None,
            Some("https://github.com/gchq/CyberChef"),
            "lucide",
            "Terminal",
            "#0d9488",
            "1x1",
            json!(["开发", "安全"]),
            false,
            1,
        ),
        (
            g2.0,
            "Regex101 正则调试",
            "交互式正则表达式编写、解释与性能分析工具",
            "https://regex101.com",
            None,
            None,
            "lucide",
            "Code2",
            "#2563eb",
            "1x1",
            json!(["调试"]),
            false,
            2,
        ),
        (
            g2.0,
            "Crates.io",
            "Rust 官方包管理与依赖检索平台",
            "https://crates.io",
            None,
            None,
            "lucide",
            "Package",
            "#d97706",
            "1x1",
            json!(["Rust"]),
            false,
            3,
        ),
        (
            g3.0,
            "Rust 官方文档",
            "Rust 编程语言权威手册与标准库 API 检索",
            "https://doc.rust-lang.org",
            None,
            None,
            "lucide",
            "BookMarked",
            "#b45309",
            "1x1",
            json!(["Rust", "文档"]),
            false,
            0,
        ),
        (
            g3.0,
            "PostgreSQL 文档",
            "PostgreSQL 16 官方手册与 SQL 性能调优参考",
            "https://www.postgresql.org/docs/16/",
            None,
            None,
            "lucide",
            "Database",
            "#1d4ed8",
            "1x1",
            json!(["PostgreSQL"]),
            false,
            1,
        ),
        (
            g3.0,
            "shadcn/ui 组件库",
            "可复制定制的 Radix + Tailwind 现代化 React 组件体系",
            "https://ui.shadcn.com",
            None,
            Some("https://github.com/shadcn-ui/ui"),
            "lucide",
            "Layers",
            "#18181b",
            "1x1",
            json!(["React", "UI"]),
            false,
            2,
        ),
        (
            g3.0,
            "Tailwind CSS",
            "原子化 CSS 框架与 OKLCH 现代设计系统文档",
            "https://tailwindcss.com/docs",
            None,
            None,
            "lucide",
            "Palette",
            "#0891b2",
            "1x1",
            json!(["CSS"]),
            false,
            3,
        ),
    ];

    for (
        group_id,
        title,
        desc,
        url,
        intranet,
        repo,
        icon_type,
        icon_val,
        icon_bg,
        card_size,
        tags,
        featured,
        sort_order,
    ) in sample_sites
    {
        sqlx::query(
            r#"
            INSERT INTO nav_sites (
                group_id, title, description, url, intranet_url, repo_url,
                icon_type, icon_value, icon_bg, card_size, open_mode,
                tags, is_featured, sort_order, is_visible
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'new_tab',$11,$12,$13,TRUE)
            "#,
        )
        .bind(group_id)
        .bind(title)
        .bind(desc)
        .bind(url)
        .bind(intranet)
        .bind(repo)
        .bind(icon_type)
        .bind(icon_val)
        .bind(icon_bg)
        .bind(card_size)
        .bind(tags)
        .bind(featured)
        .bind(sort_order)
        .execute(pool)
        .await
        .map_err(|e| format!("seed site {title} failed: {e}"))?;
    }

    tracing::info!("seeded initial groups and showcase sites");
    Ok(())
}
