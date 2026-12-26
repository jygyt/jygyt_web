use std::cmp::Reverse;

use url::Url;

use crate::error::{AppError, AppResult};
use crate::models::software::{CheckUpdateResponse, SoftwareRelease};

pub fn normalize_arch(raw: &str) -> String {
    let norm = raw.trim().to_ascii_lowercase();
    match norm.as_str() {
        "arm64-v8a" | "aarch64" | "arm64" => "arm64".to_string(),
        "armeabi-v7a" | "armeabi" | "armv7" => "armv7".to_string(),
        "x86_64" | "amd64" | "x64" => "x64".to_string(),
        "x86" | "i686" => "x86".to_string(),
        "universal" => "universal".to_string(),
        "any" => "any".to_string(),
        _ => norm,
    }
}

pub fn parse_arch_list(raw: Option<&str>) -> Vec<String> {
    let mut arches = Vec::new();
    if let Some(input) = raw {
        for part in input.split(',') {
            let trimmed = part.trim();
            if trimmed.is_empty() {
                continue;
            }
            let normalized = normalize_arch(trimmed);
            if !arches.iter().any(|existing| existing == &normalized) {
                arches.push(normalized);
            }
        }
    }
    if arches.is_empty() {
        arches.push("any".to_string());
    }
    arches
}

pub fn validate_channel(raw: &str) -> AppResult<&str> {
    match raw {
        "stable" | "beta" => Ok(raw),
        _ => Err(AppError::BadRequest(
            "无效的发布通道，仅支持 stable 或 beta".into(),
        )),
    }
}

pub fn validate_optional_package_name(raw: Option<String>) -> AppResult<Option<String>> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > 255 {
        return Err(AppError::BadRequest("包名长度不能超过 255 个字符".into()));
    }
    let mut segments = trimmed.split('.');
    let mut count = 0usize;
    for seg in &mut segments {
        count += 1;
        let mut chars = seg.chars();
        let Some(first) = chars.next() else {
            return Err(AppError::BadRequest(
                "包名格式不正确，请使用反向域名格式（如 com.example.app）".into(),
            ));
        };
        if !first.is_ascii_alphabetic() || !chars.all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return Err(AppError::BadRequest(
                "包名格式不正确，各段须以英文字母开头且仅包含字母、数字和下划线".into(),
            ));
        }
    }
    if count < 2 {
        return Err(AppError::BadRequest(
            "包名至少需包含两段反向域名（如 com.example.app）".into(),
        ));
    }
    Ok(Some(trimmed.to_string()))
}

pub fn validate_version_code(code: Option<i32>, label: &str) -> AppResult<Option<i32>> {
    if let Some(v) = code
        && v <= 0
    {
        return Err(AppError::BadRequest(format!("{label} 必须为大于 0 的整数")));
    }
    Ok(code)
}

fn is_valid_sha256(sha256: &str) -> bool {
    sha256.len() == 64 && sha256.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn validate_external_update_policy(
    url: &str,
    sha256: &str,
    version_code: Option<i32>,
    update_enabled: bool,
) -> AppResult<()> {
    if !update_enabled {
        return Ok(());
    }
    let parsed = Url::parse(url.trim()).map_err(|_| {
        AppError::BadRequest("启用自动更新的外部版本必须提供有效的 HTTPS 链接".into())
    })?;
    if !parsed.scheme().eq_ignore_ascii_case("https") {
        return Err(AppError::BadRequest(
            "启用自动更新的外部版本仅支持 https:// 下载链接".into(),
        ));
    }
    if !is_valid_sha256(sha256) {
        return Err(AppError::BadRequest(
            "启用自动更新的外部版本必须提供 64 位十六进制 SHA-256 校验值".into(),
        ));
    }
    if !version_code.is_some_and(|v| v > 0) {
        return Err(AppError::BadRequest(
            "启用自动更新的外部版本必须填写大于 0 的 versionCode".into(),
        ));
    }
    Ok(())
}

pub fn strip_v_prefix(version: &str) -> &str {
    let trimmed = version.trim();
    trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed)
}

fn arch_rank(release_arch: &str, requested_arches: &[String], any_only: bool) -> Option<usize> {
    let norm = normalize_arch(release_arch);
    if any_only {
        return match norm.as_str() {
            "universal" => Some(0),
            "any" => Some(1),
            _ => Some(2),
        };
    }
    if let Some(idx) = requested_arches.iter().position(|a| a == &norm) {
        return Some(idx);
    }
    match norm.as_str() {
        "universal" => Some(requested_arches.len()),
        "any" => Some(requested_arches.len() + 1),
        _ => None,
    }
}

pub fn select_update(
    candidates: &[SoftwareRelease],
    platform: &str,
    requested_arches: &[String],
    current_version_code: i32,
    channel: &str,
) -> CheckUpdateResponse {
    let allow_beta = channel == "beta";

    let eligible: Vec<&SoftwareRelease> = candidates
        .iter()
        .filter(|r| {
            if !r.is_visible || !r.update_enabled {
                return false;
            }
            if !r.version_code.is_some_and(|v| v > 0) {
                return false;
            }
            if !is_valid_sha256(&r.sha256) {
                return false;
            }
            if r.source_type == "external"
                && !r.file_path.to_ascii_lowercase().starts_with("https://")
            {
                return false;
            }
            if allow_beta {
                r.channel == "stable" || r.channel == "beta"
            } else {
                r.channel == "stable"
            }
        })
        .collect();

    let exact_platform: Vec<&SoftwareRelease> = eligible
        .iter()
        .copied()
        .filter(|r| r.platform == platform)
        .collect();
    let platform_pool: Vec<&SoftwareRelease> = if exact_platform.is_empty() {
        eligible
            .into_iter()
            .filter(|r| r.platform == "all")
            .collect()
    } else {
        exact_platform
    };

    let normalized_req: Vec<String> = requested_arches.iter().map(|a| normalize_arch(a)).collect();
    let any_only =
        normalized_req.is_empty() || (normalized_req.len() == 1 && normalized_req[0] == "any");

    let compatible: Vec<(&SoftwareRelease, usize)> = platform_pool
        .into_iter()
        .filter_map(|r| arch_rank(&r.arch, &normalized_req, any_only).map(|rank| (r, rank)))
        .collect();

    let Some((best, _)) = compatible.iter().max_by_key(|(r, rank)| {
        (
            r.version_code.unwrap_or(0),
            Reverse(*rank),
            r.created_at,
            r.id,
        )
    }) else {
        return CheckUpdateResponse {
            has_update: false,
            force_update: false,
            channel: channel.to_string(),
            latest_version: None,
            version_code: None,
            min_supported_code: None,
            platform: None,
            arch: None,
            release_id: None,
            file_name: None,
            file_size: None,
            sha256: None,
            changelog: None,
            download_path: None,
            published_at: None,
        };
    };

    let best_code = best.version_code.unwrap_or(0);
    let has_update = best_code > current_version_code;
    let force_update = has_update
        && compatible.iter().any(|(r, _)| {
            let code = r.version_code.unwrap_or(0);
            code > current_version_code
                && code <= best_code
                && (r.force_update
                    || r.min_supported_code
                        .is_some_and(|min_code| current_version_code < min_code))
        });

    CheckUpdateResponse {
        has_update,
        force_update,
        channel: channel.to_string(),
        latest_version: Some(best.version.clone()),
        version_code: Some(best_code),
        min_supported_code: best.min_supported_code,
        platform: Some(best.platform.clone()),
        arch: Some(best.arch.clone()),
        release_id: Some(best.id),
        file_name: Some(best.file_name.clone()),
        file_size: Some(best.file_size),
        sha256: Some(best.sha256.clone()),
        changelog: Some(best.changelog.clone()),
        download_path: Some(format!("/api/public/downloads/{}", best.id)),
        published_at: Some(best.created_at),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{DateTime, TimeZone, Utc};

    const VALID_SHA256: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    fn ts(secs: i64) -> DateTime<Utc> {
        Utc.timestamp_opt(1_700_000_000 + secs, 0).unwrap()
    }

    #[allow(clippy::too_many_arguments)]
    fn make_release(
        id: i64,
        version: &str,
        version_code: Option<i32>,
        channel: &str,
        platform: &str,
        arch: &str,
        source_type: &str,
        file_path: &str,
        sha256: &str,
    ) -> SoftwareRelease {
        SoftwareRelease {
            id,
            app_id: 1,
            version: version.to_string(),
            version_code,
            channel: channel.to_string(),
            platform: platform.to_string(),
            arch: arch.to_string(),
            source_type: source_type.to_string(),
            file_path: file_path.to_string(),
            file_name: format!("app-{version}-{arch}.apk"),
            file_size: 1024,
            sha256: sha256.to_string(),
            changelog: format!("changelog {version}"),
            download_count: 0,
            is_latest: false,
            update_enabled: true,
            force_update: false,
            min_supported_code: None,
            is_visible: true,
            created_at: ts(id),
            updated_at: ts(id),
        }
    }

    #[test]
    fn normalizes_and_deduplicates_arch_aliases() {
        assert_eq!(normalize_arch(" arm64-v8a "), "arm64");
        assert_eq!(normalize_arch("AARCH64"), "arm64");
        assert_eq!(normalize_arch("armeabi-v7a"), "armv7");
        assert_eq!(normalize_arch("armeabi"), "armv7");
        assert_eq!(normalize_arch("x86_64"), "x64");
        assert_eq!(normalize_arch("amd64"), "x64");
        assert_eq!(normalize_arch("i686"), "x86");
        assert_eq!(normalize_arch("UNIVERSAL"), "universal");
        assert_eq!(normalize_arch("any"), "any");
        assert_eq!(normalize_arch(" riscv64 "), "riscv64");

        assert_eq!(
            parse_arch_list(Some(" arm64-v8a, aarch64, armeabi-v7a, , x86_64, arm64 ")),
            vec!["arm64", "armv7", "x64"]
        );
        assert_eq!(parse_arch_list(None), vec!["any"]);
        assert_eq!(parse_arch_list(Some(" ,  ")), vec!["any"]);
    }

    #[test]
    fn prefers_highest_version_code_over_more_specific_arch_and_breaks_ties_by_arch_rank() {
        let arm64_v10 = make_release(
            1,
            "1.0.0",
            Some(10),
            "stable",
            "android",
            "arm64-v8a",
            "local",
            "/uploads/releases/1.apk",
            VALID_SHA256,
        );
        let universal_v11 = make_release(
            2,
            "1.1.0",
            Some(11),
            "stable",
            "android",
            "universal",
            "local",
            "/uploads/releases/2.apk",
            VALID_SHA256,
        );
        let any_v12 = make_release(
            3,
            "1.2.0",
            Some(12),
            "stable",
            "android",
            "any",
            "local",
            "/uploads/releases/3.apk",
            VALID_SHA256,
        );
        let universal_v12 = make_release(
            4,
            "1.2.0",
            Some(12),
            "stable",
            "android",
            "universal",
            "local",
            "/uploads/releases/4.apk",
            VALID_SHA256,
        );
        let arm64_v12 = make_release(
            5,
            "1.2.0",
            Some(12),
            "stable",
            "android",
            "arm64",
            "local",
            "/uploads/releases/5.apk",
            VALID_SHA256,
        );
        let armv7_v12 = make_release(
            6,
            "1.2.0",
            Some(12),
            "stable",
            "android",
            "armv7",
            "local",
            "/uploads/releases/6.apk",
            VALID_SHA256,
        );

        let arches = parse_arch_list(Some("arm64-v8a,armeabi-v7a"));

        // Highest versionCode wins even when less specific arch (universal v11 beats arm64 v10).
        let res = select_update(&[arm64_v10, universal_v11], "android", &arches, 5, "stable");
        assert!(res.has_update);
        assert_eq!(res.release_id, Some(2));
        assert_eq!(res.version_code, Some(11));
        assert_eq!(
            res.download_path.as_deref(),
            Some("/api/public/downloads/2")
        );

        // Same versionCode breaks tie by requested arch priority > universal > any.
        let res_tie = select_update(
            &[any_v12, universal_v12, armv7_v12, arm64_v12],
            "android",
            &arches,
            12,
            "stable",
        );
        assert!(!res_tie.has_update);
        assert_eq!(res_tie.release_id, Some(5));
        assert_eq!(res_tie.latest_version.as_deref(), Some("1.2.0"));
        assert_eq!(res_tie.published_at, Some(ts(5)));
    }

    #[test]
    fn isolates_stable_from_beta_while_beta_includes_stable_and_falls_back_to_all_platform() {
        let stable_v10 = make_release(
            1,
            "1.0.0",
            Some(10),
            "stable",
            "android",
            "arm64",
            "local",
            "/uploads/releases/1.apk",
            VALID_SHA256,
        );
        let beta_v11 = make_release(
            2,
            "1.1.0-beta.1",
            Some(11),
            "beta",
            "android",
            "arm64",
            "local",
            "/uploads/releases/2.apk",
            VALID_SHA256,
        );
        let all_platform_v20 = make_release(
            3,
            "2.0.0",
            Some(20),
            "stable",
            "all",
            "any",
            "local",
            "/uploads/releases/3.bin",
            VALID_SHA256,
        );

        let arches = parse_arch_list(Some("arm64"));

        // Stable ignores beta AND does not fall back to platform="all" when an android release exists.
        let stable = select_update(
            &[
                stable_v10.clone(),
                beta_v11.clone(),
                all_platform_v20.clone(),
            ],
            "android",
            &arches,
            5,
            "stable",
        );
        assert!(stable.has_update);
        assert_eq!(stable.release_id, Some(1));
        assert_eq!(stable.channel, "stable");

        // Beta picks beta v11 over stable v10.
        let beta = select_update(
            &[stable_v10.clone(), beta_v11],
            "android",
            &arches,
            5,
            "beta",
        );
        assert!(beta.has_update);
        assert_eq!(beta.release_id, Some(2));
        assert_eq!(beta.channel, "beta");

        // Beta also sees stable when stable is newer.
        let stable_v15 = make_release(
            4,
            "1.5.0",
            Some(15),
            "stable",
            "android",
            "arm64",
            "local",
            "/uploads/releases/4.apk",
            VALID_SHA256,
        );
        let beta_sees_stable = select_update(&[stable_v15], "android", &arches, 11, "beta");
        assert!(beta_sees_stable.has_update);
        assert_eq!(beta_sees_stable.release_id, Some(4));

        // When no eligible release exists for requested platform, falls back to "all".
        let fallback = select_update(
            &[all_platform_v20],
            "linux",
            &["x64".to_string()],
            5,
            "stable",
        );
        assert!(fallback.has_update);
        assert_eq!(fallback.release_id, Some(3));
    }

    #[test]
    fn propagates_force_update_and_min_supported_code_across_intermediate_compatible_releases() {
        let mut v11_force = make_release(
            1,
            "1.1.0",
            Some(11),
            "stable",
            "android",
            "universal",
            "local",
            "/uploads/releases/1.apk",
            VALID_SHA256,
        );
        v11_force.force_update = true;

        let mut v12_x86_force = make_release(
            2,
            "1.2.0",
            Some(12),
            "stable",
            "android",
            "x86",
            "local",
            "/uploads/releases/2.apk",
            VALID_SHA256,
        );
        v12_x86_force.force_update = true;

        let v13_normal = make_release(
            3,
            "1.3.0",
            Some(13),
            "stable",
            "android",
            "arm64",
            "local",
            "/uploads/releases/3.apk",
            VALID_SHA256,
        );

        let arches = parse_arch_list(Some("arm64"));

        // Skipping past v11_force triggers force_update even though v13 is normal.
        let from_10 = select_update(
            &[v11_force.clone(), v12_x86_force.clone(), v13_normal.clone()],
            "android",
            &arches,
            10,
            "stable",
        );
        assert!(from_10.has_update);
        assert!(from_10.force_update);
        assert_eq!(from_10.release_id, Some(3));

        // Client already on v11 only skips incompatible x86 v12_force -> NOT forced.
        let from_11 = select_update(
            &[v11_force, v12_x86_force, v13_normal],
            "android",
            &arches,
            11,
            "stable",
        );
        assert!(from_11.has_update);
        assert!(!from_11.force_update);

        // min_supported_code forces clients below threshold.
        let mut v20_min = make_release(
            4,
            "2.0.0",
            Some(20),
            "stable",
            "android",
            "arm64",
            "local",
            "/uploads/releases/4.apk",
            VALID_SHA256,
        );
        v20_min.min_supported_code = Some(15);
        assert!(select_update(&[v20_min.clone()], "android", &arches, 14, "stable").force_update);
        assert!(!select_update(&[v20_min], "android", &arches, 15, "stable").force_update);
    }

    #[test]
    fn excludes_invalid_external_and_disabled_or_unhashed_releases() {
        let http_ext = make_release(
            1,
            "2.0.0",
            Some(20),
            "stable",
            "android",
            "arm64",
            "external",
            "http://example.com/app.apk",
            VALID_SHA256,
        );
        let bad_sha_ext = make_release(
            2,
            "2.0.0",
            Some(20),
            "stable",
            "android",
            "arm64",
            "external",
            "https://example.com/app.apk",
            "deadbeef",
        );
        let mut disabled = make_release(
            3,
            "2.0.0",
            Some(20),
            "stable",
            "android",
            "arm64",
            "local",
            "/uploads/releases/3.apk",
            VALID_SHA256,
        );
        disabled.update_enabled = false;
        let mut hidden = make_release(
            4,
            "2.0.0",
            Some(20),
            "stable",
            "android",
            "arm64",
            "local",
            "/uploads/releases/4.apk",
            VALID_SHA256,
        );
        hidden.is_visible = false;
        let no_code = make_release(
            5,
            "2.0.0",
            None,
            "stable",
            "android",
            "arm64",
            "local",
            "/uploads/releases/5.apk",
            VALID_SHA256,
        );
        let valid_https_ext = make_release(
            6,
            "1.5.0",
            Some(15),
            "stable",
            "android",
            "arm64",
            "external",
            "https://cdn.example.com/app.apk",
            VALID_SHA256,
        );

        let arches = parse_arch_list(Some("arm64"));
        let res = select_update(
            &[
                http_ext,
                bad_sha_ext,
                disabled,
                hidden,
                no_code,
                valid_https_ext,
            ],
            "android",
            &arches,
            10,
            "stable",
        );
        assert!(res.has_update);
        assert_eq!(res.release_id, Some(6));
    }

    #[test]
    fn validates_external_update_policy_package_name_channel_version_code_and_v_prefix() {
        // When update_enabled is false, external release policy allows http/missing hash/no code.
        assert!(
            validate_external_update_policy("http://example.com/a.exe", "", None, false).is_ok()
        );

        // When update_enabled is true, all checks apply.
        assert!(
            validate_external_update_policy(
                "https://cdn.example.com/a.apk",
                VALID_SHA256,
                Some(1),
                true
            )
            .is_ok()
        );
        assert!(
            validate_external_update_policy(
                "HTTPS://cdn.example.com/a.apk",
                VALID_SHA256,
                Some(1),
                true
            )
            .is_ok()
        );
        assert!(
            validate_external_update_policy(
                "http://cdn.example.com/a.apk",
                VALID_SHA256,
                Some(1),
                true
            )
            .is_err()
        );
        assert!(
            validate_external_update_policy(
                "https://cdn.example.com/a.apk",
                "short",
                Some(1),
                true
            )
            .is_err()
        );
        assert!(
            validate_external_update_policy(
                "https://cdn.example.com/a.apk",
                VALID_SHA256,
                Some(0),
                true
            )
            .is_err()
        );
        assert!(
            validate_external_update_policy(
                "https://cdn.example.com/a.apk",
                VALID_SHA256,
                None,
                true
            )
            .is_err()
        );

        // Package name validation
        assert_eq!(validate_optional_package_name(None).unwrap(), None);
        assert_eq!(
            validate_optional_package_name(Some("   ".into())).unwrap(),
            None
        );
        assert_eq!(
            validate_optional_package_name(Some(" cn.jiapu.jiapu_app2 ".into())).unwrap(),
            Some("cn.jiapu.jiapu_app2".into())
        );
        assert!(validate_optional_package_name(Some("single".into())).is_err());
        assert!(validate_optional_package_name(Some("com.1bad".into())).is_err());
        assert!(validate_optional_package_name(Some("com.my-app".into())).is_err());
        assert!(validate_optional_package_name(Some("com..app".into())).is_err());
        assert!(validate_optional_package_name(Some(format!("a.{}", "b".repeat(254)))).is_err());

        // Channel, version code, and strip_v_prefix
        assert_eq!(validate_channel("stable").unwrap(), "stable");
        assert_eq!(validate_channel("beta").unwrap(), "beta");
        assert!(validate_channel("nightly").is_err());

        assert_eq!(validate_version_code(None, "versionCode").unwrap(), None);
        assert_eq!(
            validate_version_code(Some(5), "versionCode").unwrap(),
            Some(5)
        );
        assert!(validate_version_code(Some(0), "versionCode").is_err());
        assert!(validate_version_code(Some(-1), "versionCode").is_err());

        assert_eq!(strip_v_prefix(" v1.2.3 "), "1.2.3");
        assert_eq!(strip_v_prefix("V2.0.0"), "2.0.0");
        assert_eq!(strip_v_prefix("vv1.0.0"), "v1.0.0");
        assert_eq!(strip_v_prefix("1.0.0"), "1.0.0");
    }
}
