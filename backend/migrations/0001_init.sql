-- 自动更新 updated_at 触发器函数
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 1. 管理员/用户表（预留 roles JSONB 支持 RBAC 扩展）
CREATE TABLE IF NOT EXISTS sys_users (
    id            BIGSERIAL PRIMARY KEY,
    username      VARCHAR(64) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    nickname      VARCHAR(64) NOT NULL DEFAULT '站长',
    roles         JSONB NOT NULL DEFAULT '["admin"]'::jsonb,
    is_enabled    BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_sys_users_updated_at ON sys_users;
CREATE TRIGGER trg_sys_users_updated_at
BEFORE UPDATE ON sys_users
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 2. 全局站点配置表（KV + JSONB）
CREATE TABLE IF NOT EXISTS site_settings (
    key        VARCHAR(64) PRIMARY KEY,
    value      JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_site_settings_updated_at ON site_settings;
CREATE TRIGGER trg_site_settings_updated_at
BEFORE UPDATE ON site_settings
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. 导航分类表
CREATE TABLE IF NOT EXISTS nav_groups (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(64) NOT NULL,
    icon        VARCHAR(128) NOT NULL DEFAULT 'LayoutGrid',
    sort_order  INT NOT NULL DEFAULT 0,
    is_visible  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_nav_groups_sort ON nav_groups (sort_order, id);

DROP TRIGGER IF EXISTS trg_nav_groups_updated_at ON nav_groups;
CREATE TRIGGER trg_nav_groups_updated_at
BEFORE UPDATE ON nav_groups
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 4. 作品与资源站点表
CREATE TABLE IF NOT EXISTS nav_sites (
    id                  BIGSERIAL PRIMARY KEY,
    group_id            BIGINT NOT NULL REFERENCES nav_groups(id) ON DELETE CASCADE,
    title               VARCHAR(128) NOT NULL,
    description         TEXT NOT NULL DEFAULT '',
    url                 TEXT NOT NULL,
    intranet_url        TEXT,
    repo_url            TEXT,
    icon_type           VARCHAR(16) NOT NULL DEFAULT 'text'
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

CREATE INDEX IF NOT EXISTS idx_nav_sites_group_sort ON nav_sites (group_id, sort_order, id);
CREATE INDEX IF NOT EXISTS idx_nav_sites_visible    ON nav_sites (is_visible);
CREATE INDEX IF NOT EXISTS idx_nav_sites_tags_gin   ON nav_sites USING GIN (tags);

DROP TRIGGER IF EXISTS trg_nav_sites_updated_at ON nav_sites;
CREATE TRIGGER trg_nav_sites_updated_at
BEFORE UPDATE ON nav_sites
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 5. 配置变更快照表（仅保留最近 10 条，供一键回滚）
CREATE TABLE IF NOT EXISTS nav_snapshots (
    id          BIGSERIAL PRIMARY KEY,
    summary     VARCHAR(128) NOT NULL,
    operator_id BIGINT REFERENCES sys_users(id) ON DELETE SET NULL,
    payload     JSONB NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_nav_snapshots_created ON nav_snapshots (created_at DESC);
