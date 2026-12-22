-- 软件产品主表
CREATE TABLE IF NOT EXISTS software_apps (
    id              BIGSERIAL PRIMARY KEY,
    slug            VARCHAR(64) NOT NULL UNIQUE,
    name            VARCHAR(128) NOT NULL,
    summary         VARCHAR(255) NOT NULL DEFAULT '',
    description     TEXT NOT NULL DEFAULT '',
    icon_type       VARCHAR(16) NOT NULL DEFAULT 'lucide'
                    CHECK (icon_type IN ('image', 'text', 'lucide')),
    icon_value      TEXT NOT NULL DEFAULT 'Package',
    icon_bg         VARCHAR(32) NOT NULL DEFAULT '#059669',
    homepage_url    TEXT,
    repo_url        TEXT,
    tags            JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_downloads BIGINT NOT NULL DEFAULT 0,
    sort_order      INT NOT NULL DEFAULT 0,
    is_featured     BOOLEAN NOT NULL DEFAULT FALSE,
    is_visible      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_software_apps_sort ON software_apps (sort_order, id);
CREATE INDEX IF NOT EXISTS idx_software_apps_visible ON software_apps (is_visible);

DROP TRIGGER IF EXISTS trg_software_apps_updated_at ON software_apps;
CREATE TRIGGER trg_software_apps_updated_at
BEFORE UPDATE ON software_apps
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 软件版本与安装包表
CREATE TABLE IF NOT EXISTS software_releases (
    id              BIGSERIAL PRIMARY KEY,
    app_id          BIGINT NOT NULL REFERENCES software_apps(id) ON DELETE CASCADE,
    version         VARCHAR(64) NOT NULL,
    platform        VARCHAR(32) NOT NULL DEFAULT 'windows'
                    CHECK (platform IN ('windows', 'macos', 'linux', 'android', 'ios', 'all')),
    arch            VARCHAR(32) NOT NULL DEFAULT 'x64',
    source_type     VARCHAR(16) NOT NULL DEFAULT 'local'
                    CHECK (source_type IN ('local', 'external')),
    file_path       TEXT NOT NULL,
    file_name       VARCHAR(255) NOT NULL,
    file_size       BIGINT NOT NULL DEFAULT 0,
    sha256          VARCHAR(64) NOT NULL DEFAULT '',
    changelog       TEXT NOT NULL DEFAULT '',
    download_count  BIGINT NOT NULL DEFAULT 0,
    is_latest       BOOLEAN NOT NULL DEFAULT TRUE,
    is_visible      BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_software_releases_app ON software_releases (app_id, is_latest DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_software_releases_updated_at ON software_releases;
CREATE TRIGGER trg_software_releases_updated_at
BEFORE UPDATE ON software_releases
FOR EACH ROW EXECUTE FUNCTION set_updated_at();
