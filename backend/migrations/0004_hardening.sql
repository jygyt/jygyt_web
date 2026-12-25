CREATE INDEX IF NOT EXISTS idx_software_links_app_id ON software_links (app_id);

UPDATE software_releases
SET arch = BTRIM(arch),
    platform = LOWER(BTRIM(platform))
WHERE arch <> BTRIM(arch) OR platform <> LOWER(BTRIM(platform));
