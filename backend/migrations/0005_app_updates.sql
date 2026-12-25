ALTER TABLE software_apps
    ADD COLUMN IF NOT EXISTS package_name VARCHAR(255);

ALTER TABLE software_releases
    ADD COLUMN IF NOT EXISTS version_code INT CHECK (version_code IS NULL OR version_code > 0),
    ADD COLUMN IF NOT EXISTS channel VARCHAR(16) NOT NULL DEFAULT 'stable' CHECK (channel IN ('stable', 'beta')),
    ADD COLUMN IF NOT EXISTS update_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS force_update BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS min_supported_code INT CHECK (min_supported_code IS NULL OR min_supported_code > 0);

CREATE INDEX IF NOT EXISTS idx_software_releases_update_lookup
    ON software_releases (app_id, platform, channel, is_visible, update_enabled, version_code DESC, id DESC);

CREATE TABLE IF NOT EXISTS publish_tokens (
    id           BIGSERIAL PRIMARY KEY,
    name         VARCHAR(64) NOT NULL,
    app_id       BIGINT REFERENCES software_apps(id) ON DELETE CASCADE,
    token_prefix VARCHAR(16) NOT NULL,
    token_hash   VARCHAR(64) NOT NULL UNIQUE,
    created_by   BIGINT REFERENCES sys_users(id) ON DELETE SET NULL,
    last_used_at TIMESTAMPTZ,
    expires_at   TIMESTAMPTZ,
    is_revoked   BOOLEAN NOT NULL DEFAULT FALSE,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_publish_tokens_app ON publish_tokens (app_id);
