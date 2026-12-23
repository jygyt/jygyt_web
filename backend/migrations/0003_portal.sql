ALTER TABLE software_apps ADD COLUMN IF NOT EXISTS showcase JSONB NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS software_links (
    slug TEXT PRIMARY KEY,
    app_id BIGINT NOT NULL REFERENCES software_apps(id) ON DELETE CASCADE
);

INSERT INTO software_links (slug, app_id)
SELECT slug, id FROM software_apps
ON CONFLICT (slug) DO NOTHING;

CREATE OR REPLACE FUNCTION remember_software_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO software_links (slug, app_id) VALUES (NEW.slug, NEW.id)
    ON CONFLICT (slug) DO UPDATE SET app_id = EXCLUDED.app_id
    WHERE software_links.app_id = EXCLUDED.app_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'slug reserved by another app' USING ERRCODE = '23505';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS remember_link ON software_apps;
CREATE TRIGGER remember_link AFTER INSERT OR UPDATE OF slug ON software_apps
FOR EACH ROW EXECUTE FUNCTION remember_software_link();

DROP TRIGGER IF EXISTS trg_software_apps_updated_at ON software_apps;
CREATE TRIGGER trg_software_apps_updated_at BEFORE UPDATE ON software_apps
FOR EACH ROW WHEN ((to_jsonb(OLD) - 'total_downloads') IS DISTINCT FROM (to_jsonb(NEW) - 'total_downloads'))
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_software_releases_updated_at ON software_releases;
CREATE TRIGGER trg_software_releases_updated_at BEFORE UPDATE ON software_releases
FOR EACH ROW WHEN ((to_jsonb(OLD) - 'download_count') IS DISTINCT FROM (to_jsonb(NEW) - 'download_count'))
EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS portal_activity (
    day DATE NOT NULL DEFAULT CURRENT_DATE,
    kind TEXT NOT NULL,
    target BIGINT NOT NULL DEFAULT 0,
    hits BIGINT NOT NULL DEFAULT 1,
    PRIMARY KEY(day, kind, target)
);
