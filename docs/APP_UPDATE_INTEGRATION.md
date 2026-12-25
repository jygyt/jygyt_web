# 通用 App 自动更新平台接入指南

本平台面向任意多端应用（Android / Flutter、Windows / macOS / Linux 桌面端、跨平台工具等）提供统一的**版本托管、双通道灰度发布、自动更新检查、断点续传下载与 SHA-256 完整性校验**能力。任何应用只需在后台创建一条软件记录，即可直接通过标准 HTTP 协议完成 CI 发版与客户端在线升级，无需额外开发独立更新服务。

> [!NOTE]
> 文档中的所有示例均以 `https://your-domain.example.com` 作为服务域名占位符，请替换为你的实际部署地址（如 `http://localhost:8080` 或线上 HTTPS 域名）。

---

## 1. 平台定位与快速接入（4 步清单）

核心能力：
- **通用多应用**：按 `slug` 隔离多个应用，互不干扰；支持历史 `slug` 自动解析（推荐客户端始终配置当前正式 `slug`）。
- **双通道灰度**：`beta` 测试通道与 `stable` 正式通道严格隔离，前台公共下载页 `/software` 仅展示 `stable` 版本。
- **零信任下载校验**：本地托管安装包流式计算并固化 SHA-256；外部直链启用自动更新时强制要求 `https://` + 64 位 SHA-256 + 正整数 `versionCode`。
- **APK 智能识别**：上传 `.apk` 自动解析 `AndroidManifest.xml` 与 `lib/<abi>/*.so`，自动补全版本号、构建号与架构，并支持包名防错校验。

**4 步完成接入：**

1. **创建软件并配置 `slug`**：登录后台 `/admin/` →「软件发布管理」→「新建软件」，设置稳定英文标识 `slug`（如 `my-awesome-app`）。若为 Android / Flutter 应用，建议同时填写「应用包名 / Application ID」（如 `com.example.myapp`），上传 APK 时将自动防误传。
2. **创建发布令牌（Publish Token）**：前往「系统设置 → 安全与会话」（或点击软件页右上角「发布令牌」），创建一个绑定到目标软件的令牌（`jyg_pub_...`），**立即复制保存明文**并写入 CI Secrets（明文仅展示一次）。
3. **发布首个版本**：在后台网页手动上传安装包，或通过 CI / 脚本调用 `POST /api/publish/software/{slug}/releases` 推送（推荐先推 `beta` 验证，确认无误后后台一键晋升 `stable`）。
4. **客户端对接检查更新**：应用启动或用户点击「检查更新」时请求 `GET /api/public/software/{slug}/check-update`，有更新时从 `downloadPath` 下载并校验 `sha256` 后拉起安装。

---

## 2. 检查更新协议 `GET /api/public/software/{slug}/check-update`

该接口为公开只读接口，无需鉴权。

### 2.1 请求参数（Query String）

| 参数 | 必填 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `platform` | 是 | string | — | 目标平台，仅支持：`android`、`windows`、`macos`、`linux`、`ios`、`all`（不区分大小写） |
| `versionCode` | 是 | integer | — | 客户端当前单调递增构建号，必须为大于 `0` 的 32 位整数（Android 对应 `versionCode` / Flutter `+buildNumber`） |
| `arch` | 否 | string | `any` | 客户端支持的架构，支持逗号分隔的优先级列表（如 `arm64-v8a,armeabi-v7a`），越靠前优先级越高 |
| `channel` | 否 | string | `stable` | 检查通道，仅支持 `stable` 或 `beta`（不区分大小写） |

### 2.2 ABI / 架构归一化对照表

服务端会对请求参数 `arch` 与版本记录的 `arch` 执行统一归一化（去首尾空白并转小写）：

| 原始输入值 | 归一化结果 | 常见来源 |
| --- | --- | --- |
| `arm64-v8a`、`aarch64`、`arm64` | `arm64` | Android 64 位 ARM、Apple Silicon、Linux ARM64 |
| `armeabi-v7a`、`armeabi`、`armv7` | `armv7` | Android 32 位 ARM |
| `x86_64`、`amd64`、`x64` | `x64` | Windows / Linux / macOS 64 位 x86 |
| `x86`、`i686` | `x86` | 32 位 x86 模拟器或旧设备 |
| `universal` | `universal` | 全架构胖包 / macOS Universal Binary |
| `any` | `any` | 架构无关包 |
| 其他自定义值 | 原值小写 | 仅做精确匹配 |

### 2.3 候选过滤、架构回退与版本优先规则

1. **可见性与安全过滤**：仅当软件 `isVisible = true`，且版本同时满足以下条件时，才会进入更新候选集：
   - `isVisible = true` 且 `updateEnabled = true`
   - `versionCode` 为大于 `0` 的整数
   - `sha256` 为合法的 64 位十六进制字符串
   - 若为外部直链（`sourceType = external`），下载链接必须以 `https://` 开头
2. **通道隔离规则**：
   - `channel=stable`：**仅**匹配 `stable` 版本，测试版绝不会推送给正式用户。
   - `channel=beta`：同时匹配 `beta` 与 `stable` 版本（当正式版构建号更高时，内测用户也能平滑追平正式版，避免停留在旧测试版）。
3. **平台回退规则**：优先在 `platform` 精确匹配的候选集中选择；**仅当该平台下没有任何符合条件的候选版本时**，才回退到 `platform=all`。若目标平台已有任意可用候选版本，不会混入 `platform=all`。
4. **架构兼容与排序规则**：
   - 若客户端传了明确架构列表（如 `arm64-v8a,armeabi-v7a`），仅保留列表内命中项及 `universal`、`any`；优先级为：**列表顺序精确匹配 → `universal` → `any`**。
   - 若客户端未传 `arch` 或仅传 `any`，可兼容所有架构，同版本下优先级为：`universal` → `any` → 其他架构。
   - 最终选取顺序：**`versionCode` 最大者优先（高构建号优先于更精确架构）**；若 `versionCode` 相同，再按架构优先级、`createdAt`、`id` 决胜。
5. **跨版本强更传递与 `minSupportedCode`**：
   - 当 `hasUpdate = true` 时，服务端会扫描所有满足 `currentVersionCode < r.versionCode <= latest.versionCode` 的**兼容候选版本**（不包含客户端不支持的其他架构）。
   - 只要其中任意一个版本标记了 `forceUpdate = true`，**或者**满足 `currentVersionCode < r.minSupportedCode`，最终响应的 `forceUpdate` 即为 `true`。
   - 这保证客户端即使跨越了某个强制过渡版本（如 `10 → 13` 跨过 `11`），仍会被正确触发强制更新；而无关架构的强更不会误伤当前设备。

### 2.4 `ETag` / `If-None-Match` 省流机制

接口响应会携带弱 ETag（形如 `W/"a1b2c3d4e5f6..."`）及 `Cache-Control: no-cache`。建议客户端本地持久化上一次的 `ETag` 与响应 JSON：

- 下次请求携带请求头：`If-None-Match: W/"a1b2c3d4e5f6..."`
- 若服务端内容未变化，将直接返回 **`304 Not Modified`**（空响应体），客户端直接复用本地缓存结果。
- 亦支持逗号分隔多 ETag 列表与 `*`。

### 2.5 响应结构与示例

所有 JSON 响应均采用统一信封 `{ "code": 0, "message": "ok", "data": ... }`。

| `data` 字段 | 类型 | 说明 |
| --- | --- | --- |
| `hasUpdate` | boolean | 是否存在高于客户端当前 `versionCode` 的可用更新 |
| `forceUpdate` | boolean | 是否要求强制更新（已综合跨版本强更与 `minSupportedCode` 计算） |
| `channel` | string | 本次查询的通道（`stable` / `beta`） |
| `latestVersion` | string \| null | 命中的目标版本展示名（如 `1.4.2` 或 `v1.4.2`） |
| `versionCode` | number \| null | 命中的目标构建号 |
| `minSupportedCode` | number \| null | 目标版本自身声明的最低兼容构建号（未设置时为 `null`） |
| `platform` | string \| null | 命中的目标平台 |
| `arch` | string \| null | 命中的目标架构 |
| `releaseId` | number \| null | 版本主键 ID（可用于去重或日志追踪） |
| `fileName` | string \| null | 展示文件名 |
| `fileSize` | number \| null | 文件字节数（外链未填写大小时可能为 `0`） |
| `sha256` | string \| null | 小写 64 位十六进制 SHA-256 校验值 |
| `changelog` | string \| null | 更新日志文本 |
| `downloadPath` | string \| null | 相对下载路径，形如 `/api/public/downloads/{releaseId}` |
| `publishedAt` | string \| null | ISO 8601 发布时间（UTC） |

**示例 A：有可用更新（含强更）**

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "hasUpdate": true,
    "forceUpdate": true,
    "channel": "stable",
    "latestVersion": "1.4.0",
    "versionCode": 14,
    "minSupportedCode": 10,
    "platform": "android",
    "arch": "arm64",
    "releaseId": 42,
    "fileName": "my-app-1.4.0-arm64.apk",
    "fileSize": 31457280,
    "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "changelog": "修复若干崩溃问题\n优化冷启动耗时",
    "downloadPath": "/api/public/downloads/42",
    "publishedAt": "2026-12-25T06:00:00Z"
  }
}
```

**示例 B：已是最新版本（仍返回当前最高兼容版本元数据）**

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "hasUpdate": false,
    "forceUpdate": false,
    "channel": "stable",
    "latestVersion": "1.4.0",
    "versionCode": 14,
    "minSupportedCode": 10,
    "platform": "android",
    "arch": "arm64",
    "releaseId": 42,
    "fileName": "my-app-1.4.0-arm64.apk",
    "fileSize": 31457280,
    "sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "changelog": "修复若干崩溃问题\n优化冷启动耗时",
    "downloadPath": "/api/public/downloads/42",
    "publishedAt": "2026-12-25T06:00:00Z"
  }
}
```

**示例 C：暂无满足条件的可推送版本**

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "hasUpdate": false,
    "forceUpdate": false,
    "channel": "stable",
    "latestVersion": null,
    "versionCode": null,
    "minSupportedCode": null,
    "platform": null,
    "arch": null,
    "releaseId": null,
    "fileName": null,
    "fileSize": null,
    "sha256": null,
    "changelog": null,
    "downloadPath": null,
    "publishedAt": null
  }
}
```

**示例 D：常见错误响应**

- HTTP `400`（参数非法，如 `versionCode=0`、不支持的 `platform` 或 `channel`）：

```json
{
  "code": 40000,
  "message": "versionCode 必须为大于 0 的整数",
  "data": null
}
```

- HTTP `404`（`slug` 不存在或软件未公开）：

```json
{
  "code": 40401,
  "message": "软件不存在或已下架",
  "data": null
}
```

---

## 3. 安装包下载与安全校验 `GET /api/public/downloads/{releaseId}`

### 3.1 `downloadPath` 拼接规则

服务端返回的 `downloadPath` 为站内相对路径（如 `/api/public/downloads/42`），客户端需将其与配置的服务 Origin 拼接为完整地址：

```text
https://your-domain.example.com/api/public/downloads/42
```

注意：**请勿**直接拼接 `/uploads/releases/...`，Nginx 已显式屏蔽直接访问（返回 `403`），所有下载必须经过公开下载接口。

### 3.2 `Range` 断点续传协议

本地托管安装包在 Docker 部署下通过 Nginx `X-Accel-Redirect` 零拷贝传输（本地直连 Rust API 时走单段字节流），均支持 HTTP 断点续传：

- 请求头：`Range: bytes=<已下载字节数>-`
- **`206 Partial Content`**：服务端支持续传，将返回 `Content-Range: bytes <start>-<end>/<total>` 与 `Content-Length`。客户端应从 `<start>` 字节追加写入临时文件。
- **`200 OK`**：服务端返回完整文件（如未带 `Range` 或上游忽略了 `Range`）。客户端若本地已有分片，**必须**截断清空后从头写入，切勿直接追加导致文件损坏！
- **`416 Range Not Satisfiable`**：请求偏移超出文件大小（可能文件已变化或本地分片已损坏）。应删除临时分片并重新发起无 `Range` 的完整下载。
- 下载计数防抖：服务端会对同一 IP + 同一版本在 `10 秒` 内去重，且忽略 `bytes=0-0` 探测请求与非 `bytes=0-` 的续传分片。

### 3.3 外部直链 `307 Temporary Redirect` 安全要求

当版本为外部直链托管时，下载接口会返回 **`307 Temporary Redirect`** 指向目标 CDN / Release URL。为防止中间人劫持与降级攻击，客户端**必须**遵守：

1. **关闭 HTTP 客户端自动重定向**，手动逐跳处理 `301`/`302`/`303`/`307`/`308`（建议限制最大跳数 ≤ 5）。
2. **严禁 `https://` → `http://` 协议降级**：任一跳的 `Location` 若为明文 `http://` 或非法协议，立即中止下载并报错。
3. **处理未知文件大小**：外链版本可能出现 `fileSize = 0` 或响应缺失 `Content-Length`，进度条需支持不确定进度（indeterminate）模式，且下载过程中建议设置最大体积阈值防止异常响应占满磁盘。

### 3.4 SHA-256 强制校验

无论是本地托管还是外部直链：
- 下载完成后，**必须**流式计算本地临时文件的 SHA-256 摘要，并与 `check-update` 返回的 `sha256` 进行大小写不敏感的精确比对。
- **校验不匹配时**：立即删除临时文件，拒绝拉起安装，并提示用户校验失败/重试。
- **仅当校验通过后**：才将临时文件原子重命名为正式安装包路径并拉起系统安装器。

---

## 4. CI / 脚本一键发版 `POST /api/publish/software/{slug}/releases`

### 4.1 鉴权、作用域与安全性

- 请求头：`Authorization: Bearer jyg_pub_<64位十六进制>`
- 令牌在后台「系统设置 → 安全与会话 → CI / 脚本发布令牌」创建，服务端仅存储其 SHA-256 哈希。
- **应用作用域**：令牌可设为「全部软件」或仅绑定单个软件；若跨应用推送将返回 HTTP `403`（`code: 40301`）。
- **过期与吊销**：支持设置 `30 / 90 / 365` 天或自定义有效期（API 参数 `expiresInDays` 范围 `1–3650` 天，留空为永不过期），也可随时在后台一键吊销，立即生效。

### 4.2 Multipart 表单字段表

Content-Type：`multipart/form-data`。

| 字段名 | 必填 | 默认值（Publish 接口） | 说明 |
| --- | --- | --- | --- |
| `file` | 是 | — | 安装包二进制文件（每次仅支持 1 个，上限 **512 MiB**） |
| `version` | `.apk` 可选，其他必填 | `.apk` 自动解析 | 展示版本号（1~64 字符，如 `1.4.0` 或 `v1.4.0`）；`.apk` 若填写则必须与清单 `versionName` 一致（自动忽略前导 `v`/`V`） |
| `versionCode` | 可选 | `.apk` 自动解析 | 正整数构建号；`.apk` 若填写则必须与清单 `versionCode` 一致 |
| `platform` | 可选 | `.apk` 为 `android`，其他为 `windows` | 目标平台：`windows`/`macos`/`linux`/`android`/`ios`/`all` |
| `arch` | 可选 | `.apk` 为 `auto`（自动识别），其他为 `x64` | 架构名；`.apk` 传 `auto` 或留空时由 `lib/<abi>/*.so` 自动推导 |
| `channel` | 可选 | **`beta`** | 发布通道：`stable` 或 `beta` |
| `changelog` | 否 | `""` | 更新日志（最多 10000 字符） |
| `isLatest` | 否 | `true` | 是否标记为同 `(平台, 架构, 通道)` 槽位最新版本（接受 `true`/`false`/`1`/`0`/`yes`） |
| `isVisible` | 否 | `true` | 是否可见 |
| `updateEnabled` | 否 | **`beta` 为 `true`，`stable` 为 `false`** | 是否立即参与客户端自动更新推送 |
| `forceUpdate` | 否 | `false` | 是否标记为强制更新 |
| `minSupportedCode` | 否 | `null` | 最低兼容构建号（正整数） |

> [!IMPORTANT]
> **默认值差异提醒**：为降低 CI 误发事故风险，Token 发版接口 `POST /api/publish/software/{slug}/releases` 默认 `channel=beta`；且 `beta` 默认 `updateEnabled=true`、`stable` 默认 `updateEnabled=false`（需后台核对后开启或显式传 `updateEnabled=true`）。后台网页表单上传则默认 `channel=stable` 且 `updateEnabled=true`。

> [!TIP]
> 同一 `(app, platform, arch, channel)` 槽位下，服务端会拒绝重复的可见 `versionCode`，请确保每次发版递增构建号。

### 4.3 `.apk` 自动解析与包名防错

上传文件名以 `.apk` 结尾时，服务端会自动解析包内结构：
- **读取 `AndroidManifest.xml`**（上限 4 MiB）：提取 `packageName`、`versionName`、`versionCode`。
- **扫描 `lib/<abi>/*.so`**：
  - 仅含单一 ABI 时映射为：`arm64-v8a → arm64`、`armeabi-v7a → armv7`、`x86_64 → x64`、`x86 → x86`。
  - 同时包含多个 ABI 或不含 `.so` 文件时映射为 `universal`。
- **防错校验**：若后台软件记录填写了 `packageName`，而上传的 APK 包名不匹配，服务端会直接拒绝（HTTP `400`）并清理临时文件。

### 4.4 支持的文件格式与大文件传输（Nginx 513MB）

- 允许扩展名：`exe`、`msi`、`zip`、`7z`、`rar`、`tar`、`gz`、`tar.gz`、`tgz`、`tar.xz`、`xz`、`bz2`、`dmg`、`pkg`、`appimage`、`deb`、`rpm`、`apk`、`ipa`、`jar`、`bin`、`pdf`、`txt`。
- 文件体积上限为 **512 MiB**。Docker 部署下的 Nginx 已为 `/api/publish/software/{slug}/releases` 与 `/api/admin/software/{appId}/releases/upload` 配置：
  - `client_max_body_size 513m;`（预留 1 MiB 给 multipart 边界与表单字段）
  - `proxy_request_buffering off;`（流式直传至后端，避免磁盘双倍缓冲）
  - `proxy_read_timeout 600s;` 与 `proxy_send_timeout 600s;`

### 4.5 可复制发版示例

#### 示例 1：`curl`（Linux / macOS / Git Bash）

```bash
curl --fail-with-body -X POST \
  "https://your-domain.example.com/api/publish/software/my-app/releases" \
  -H "Authorization: Bearer ${PUBLISH_TOKEN}" \
  -F "channel=beta" \
  -F "file=@./dist/app-arm64-v8a-release.apk" \
  -F "changelog=修复若干已知问题，提升启动速度"
```

桌面端（非 APK）请显式传 `version`、`versionCode`、`platform` 与 `arch`：

```bash
curl --fail-with-body -X POST \
  "https://your-domain.example.com/api/publish/software/my-desktop-app/releases" \
  -H "Authorization: Bearer ${PUBLISH_TOKEN}" \
  -F "channel=beta" \
  -F "version=1.4.0" \
  -F "versionCode=10400" \
  -F "platform=windows" \
  -F "arch=x64" \
  -F "file=@./dist/MyApp-Setup-1.4.0-x64.exe" \
  -F "changelog=新增暗色主题与自动更新"
```

#### 示例 2：Windows PowerShell（兼容 PowerShell 5.1 / 7+）

> 注意：Windows PowerShell 5.1 中 `curl` 是 `Invoke-WebRequest` 的别名，请务必使用 **`curl.exe`**。

```powershell
$ErrorActionPreference = "Stop"

$BaseUrl = "https://your-domain.example.com"
$Slug = "my-app"
$Token = $env:PUBLISH_TOKEN
$FilePath = ".\build\app-release.apk"
$Changelog = "修复若干问题"

if (-not $Token) {
  throw "请先设置环境变量 PUBLISH_TOKEN"
}

curl.exe --fail-with-body -X POST "$BaseUrl/api/publish/software/$Slug/releases" `
  -H "Authorization: Bearer $Token" `
  -F "channel=beta" `
  -F "file=@$FilePath" `
  -F "changelog=$Changelog"

if ($LASTEXITCODE -ne 0) {
  throw "发布失败，退出码: $LASTEXITCODE"
}
```

#### 示例 3：GitHub Actions Workflow

在仓库 Settings → Secrets and variables → Actions 中添加：
- `UPDATE_PLATFORM_URL`（如 `https://your-domain.example.com`）
- `UPDATE_PUBLISH_TOKEN`（后台创建的绑定该应用的 `jyg_pub_...` 令牌）

```yaml
name: Publish Release to Update Platform

on:
  push:
    tags:
      - "v*"

jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      # 此处替换为你的实际构建步骤（Android Gradle / Flutter / Electron / Tauri / Rust 等）
      - name: Build release artifact
        run: |
          echo "Build your .apk / .exe / .dmg / .AppImage into ./dist/"

      - name: Generate changelog
        run: |
          PREV_TAG=$(git describe --tags --abbrev=0 "${GITHUB_REF_NAME}^" 2>/dev/null || echo "")
          if [ -n "$PREV_TAG" ]; then
            git log --pretty=format:"- %s" "${PREV_TAG}..HEAD" > changelog.txt
          else
            git log -n 10 --pretty=format:"- %s" > changelog.txt
          fi

      - name: Upload beta release
        env:
          UPDATE_PLATFORM_URL: ${{ secrets.UPDATE_PLATFORM_URL }}
          UPDATE_PUBLISH_TOKEN: ${{ secrets.UPDATE_PUBLISH_TOKEN }}
          APP_SLUG: my-app
        run: |
          curl --fail-with-body -X POST \
            "${UPDATE_PLATFORM_URL%/}/api/publish/software/${APP_SLUG}/releases" \
            -H "Authorization: Bearer ${UPDATE_PUBLISH_TOKEN}" \
            -F "channel=beta" \
            -F "file=@./dist/app-release.apk" \
            -F "changelog=<changelog.txt"
```

---

## 5. 后台操作与灰度晋升工作流

推荐采用「先内测、后晋升、可秒停」的标准发版闭环：

```mermaid
flowchart LR
    A["CI / 脚本推送 Beta\n(默认 updateEnabled=true)"] --> B["测试机切换 Beta 通道\n实测覆盖安装与回退"]
    B -->|"验证通过"| C["后台点击「晋升正式版」\n(移入 stable 并启用推送)"]
    B -->|"发现问题"| D["点击「暂停推送」或删除版本\n修复后递增 versionCode 重推"]
    C -->|"线上突发严重缺陷"| E["一键「暂停推送」止损\n或发布修复版并开启强制更新 / minSupportedCode"]
```

关键说明：
- **在线联调**：在后台打开任意软件的「安装包」抽屉，顶部折叠卡片「自动更新接入与在线测试」可直接复制完整 `check-update` 地址与 `curl` 命令，并模拟不同平台/架构/通道/构建号实时测试返回结果。
- **一键晋升**：调用 `POST /api/admin/software/releases/{releaseId}/promote`，会将该 `beta` 版本原子移至 `stable`、设为对应槽位 `isLatest=true`、`isVisible=true`、`updateEnabled=true`，并自动为旧 `beta` 槽位重选最新记录。
- **前后台展示隔离**：前台公开门户 `/software` 与 `/software/{slug}` 仅展示 `stable` 通道版本，`beta` 测试包不会暴露给普通访客。

---

## 6. 多端客户端对接建议与上线核对清单

### 6.1 Android / Flutter 客户端

- **包名绑定**：在后台为软件填写 `applicationId` / `packageName`，避免 CI 误推其他包或不同 flavor 的 APK。
- **ABI 上报**：优先通过 `Build.SUPPORTED_ABIS`（如 `arm64-v8a,armeabi-v7a`）按顺序逗号拼接传入 `arch` 参数；若使用单包通用 APK（`universal`），也能自动命中。
- **首次从 Debug 切 Release 签名迁移提醒**：Android 禁止跨签名覆盖安装。若早期测试机安装的是 Debug 签名包，首次切换正式 Release 签名包时会提示「签名不一致 / 应用未安装」，请提前提醒测试用户**先卸载旧 Debug 包再安装正式包**，之后所有同签名 Release 版本即可无缝覆盖升级。
- **安装权限与 FileProvider**：
  - `AndroidManifest.xml` 声明 `android.permission.REQUEST_INSTALL_PACKAGES`（Android 8+ 需引导用户开启「安装未知应用」权限）。
  - 通过 `FileProvider` 生成 `content://` URI 拉起系统安装器（Android 7+ 禁止 `file://`），并附带 `FLAG_GRANT_READ_URI_PERMISSION`。
- **构建号规范**：严格递增 `versionCode`（Flutter 为 `pubspec.yaml` 中 `version: 1.4.0+14` 的 `+14`）。

### 6.2 Windows / macOS / Linux 桌面端

- **整型 `versionCode` 约定**：桌面端通常没有原生整数构建号，建议统一采用以下任一单调递增方案：
  - 语义化编码：`major * 10000 + minor * 100 + patch`（如 `1.4.2` → `10402`，每段不超过 `99`）。
  - CI 流水线编号：`GITHUB_RUN_NUMBER` 或构建时间戳偏移（确保跨分支发布不回退）。
- **推荐安装包格式与 `arch`**：
  - Windows：`exe` / `msi`（`x64` 或 `arm64`）
  - macOS：`dmg` / `pkg`（`arm64`、`x64` 或 `universal`）
  - Linux：`AppImage` / `deb` / `rpm` / `tar.gz`（`x64` 或 `arm64`）
- **安装方式**：下载至临时目录并完成 SHA-256 校验后，Windows/Linux 可启动安装器或替换 AppImage 并提示重启；macOS 可打开 `.dmg` 引导拖拽或执行 `.pkg` 安装流程。

### 6.3 上线安全核对清单

- [ ] 生产环境全站启用 HTTPS，客户端仅允许 HTTPS 连接更新接口与外链下载。
- [ ] 客户端严格校验响应中的 64 位 `sha256`，校验失败立即删包中止安装。
- [ ] 若支持外部直链下载，客户端已关闭自动重定向并拦截任何 `https://` → `http://` 降级跳板。
- [ ] Publish Token 已绑定最小必要作用域（指定软件），设置合理过期时间并保存在 CI Secrets 中（切勿提交至代码仓库）。
- [ ] Android 应用已在后台绑定 `packageName`，且所有正式包使用同一 Release Keystore 签名。
- [ ] 定期使用 `scripts/portal_backup.py` 备份 PostgreSQL 数据库（含版本元数据与 Token 哈希）及 `data/uploads/releases` 安装包文件。
