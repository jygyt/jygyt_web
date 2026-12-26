use std::borrow::Cow;
use std::collections::BTreeSet;
use std::fs::File;
use std::io::Read;
use std::path::Path;

use zip::ZipArchive;

use crate::error::{AppError, AppResult};

const MAX_MANIFEST_BYTES: u64 = 4 * 1024 * 1024;

const RES_XML_TYPE: u16 = 0x0003;
const RES_STRING_POOL_TYPE: u16 = 0x0001;
const RES_XML_RESOURCE_MAP_TYPE: u16 = 0x0180;
const RES_XML_START_ELEMENT_TYPE: u16 = 0x0102;
const UTF8_FLAG: u32 = 0x0100;

const ATTR_VERSION_CODE: u32 = 0x0101021b;
const ATTR_VERSION_NAME: u32 = 0x0101021c;
const ATTR_VERSION_CODE_MAJOR: u32 = 0x01010576;

const TYPE_STRING: u8 = 0x03;
const TYPE_INT_DEC: u8 = 0x10;
const TYPE_INT_HEX: u8 = 0x11;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApkMetadata {
    pub package_name: String,
    pub version_name: String,
    pub version_code: i32,
    pub detected_arch: String,
    pub abis: Vec<String>,
}

pub fn parse_apk_file(path: &Path) -> AppResult<ApkMetadata> {
    let file =
        File::open(path).map_err(|e| AppError::BadRequest(format!("无法打开 APK 文件: {e}")))?;
    let mut archive = ZipArchive::new(file)
        .map_err(|e| AppError::BadRequest(format!("无效的 APK 压缩包: {e}")))?;

    let abis = collect_abis(archive.file_names());
    let detected_arch = detect_arch(&abis);

    let manifest_bytes = read_manifest_bytes(&mut archive)?;
    let (package_name, version_name, version_code) = parse_manifest_axml(&manifest_bytes)?;

    Ok(ApkMetadata {
        package_name,
        version_name,
        version_code,
        detected_arch,
        abis,
    })
}

fn collect_abis<'a>(names: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut abis = BTreeSet::new();
    for name in names {
        if let Some(rest) = name.strip_prefix("lib/")
            && let Some((abi, file)) = rest.split_once('/')
            && !abi.is_empty()
            && abi != "."
            && abi != ".."
            && !file.is_empty()
            && !file.contains('/')
            && file.len() > 3
            && file.ends_with(".so")
        {
            abis.insert(abi.to_string());
        }
    }
    abis.into_iter().collect()
}

fn detect_arch(abis: &[String]) -> String {
    match abis {
        [single] => match single.as_str() {
            "arm64-v8a" => "arm64",
            "armeabi-v7a" => "armv7",
            "x86_64" => "x64",
            "x86" => "x86",
            _ => "universal",
        },
        _ => "universal",
    }
    .to_string()
}

fn read_manifest_bytes(archive: &mut ZipArchive<File>) -> AppResult<Vec<u8>> {
    let entry = archive
        .by_name("AndroidManifest.xml")
        .map_err(|_| AppError::BadRequest("APK 缺少 AndroidManifest.xml".into()))?;
    if entry.size() > MAX_MANIFEST_BYTES {
        return Err(AppError::BadRequest(
            "AndroidManifest.xml 体积超过 4 MiB 上限".into(),
        ));
    }

    let mut buf = Vec::new();
    entry
        .take(MAX_MANIFEST_BYTES + 1)
        .read_to_end(&mut buf)
        .map_err(|e| AppError::BadRequest(format!("读取 AndroidManifest.xml 失败: {e}")))?;
    if buf.len() as u64 > MAX_MANIFEST_BYTES {
        return Err(AppError::BadRequest(
            "AndroidManifest.xml 体积超过 4 MiB 上限".into(),
        ));
    }
    Ok(buf)
}

fn bad_axml(msg: &str) -> AppError {
    AppError::BadRequest(format!("无效的 AndroidManifest.xml: {msg}"))
}

fn read_u16(data: &[u8], offset: usize) -> AppResult<u16> {
    let end = offset
        .checked_add(2)
        .ok_or_else(|| bad_axml("偏移量溢出"))?;
    let slice = data
        .get(offset..end)
        .ok_or_else(|| bad_axml("二进制数据意外截断"))?;
    Ok(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32(data: &[u8], offset: usize) -> AppResult<u32> {
    let end = offset
        .checked_add(4)
        .ok_or_else(|| bad_axml("偏移量溢出"))?;
    let slice = data
        .get(offset..end)
        .ok_or_else(|| bad_axml("二进制数据意外截断"))?;
    Ok(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_i32(data: &[u8], offset: usize) -> AppResult<i32> {
    Ok(read_u32(data, offset)? as i32)
}

fn read_utf8_len(data: &[u8], pos: &mut usize, end: usize) -> AppResult<usize> {
    if *pos >= end {
        return Err(bad_axml("UTF-8 字符串长度越界"));
    }
    let first = data[*pos] as usize;
    *pos += 1;
    if first & 0x80 != 0 {
        if *pos >= end {
            return Err(bad_axml("UTF-8 扩展字符串长度越界"));
        }
        let second = data[*pos] as usize;
        *pos += 1;
        Ok(((first & 0x7f) << 8) | second)
    } else {
        Ok(first)
    }
}

fn read_utf16_len(data: &[u8], pos: &mut usize, end: usize) -> AppResult<usize> {
    let first = read_u16(data, *pos)? as usize;
    *pos += 2;
    if *pos > end {
        return Err(bad_axml("UTF-16 字符串长度越界"));
    }
    if first & 0x8000 != 0 {
        let second = read_u16(data, *pos)? as usize;
        *pos += 2;
        if *pos > end {
            return Err(bad_axml("UTF-16 扩展字符串长度越界"));
        }
        Ok(((first & 0x7fff) << 16) | second)
    } else {
        Ok(first)
    }
}

struct StringPool<'a> {
    data: &'a [u8],
    offsets_start: usize,
    string_count: usize,
    strings_base: usize,
    chunk_end: usize,
    is_utf8: bool,
}

impl<'a> StringPool<'a> {
    fn parse(
        data: &'a [u8],
        offset: usize,
        header_size: usize,
        chunk_end: usize,
    ) -> AppResult<Self> {
        if header_size < 28 || offset.checked_add(28).is_none_or(|e| e > chunk_end) {
            return Err(bad_axml("字符串池头部长度非法"));
        }

        let string_count = read_u32(data, offset + 8)? as usize;
        let flags = read_u32(data, offset + 16)?;
        let strings_start = read_u32(data, offset + 20)? as usize;

        let offsets_start = offset
            .checked_add(header_size)
            .ok_or_else(|| bad_axml("字符串池偏移溢出"))?;
        let offsets_bytes = string_count
            .checked_mul(4)
            .ok_or_else(|| bad_axml("字符串数量溢出"))?;
        let offsets_end = offsets_start
            .checked_add(offsets_bytes)
            .ok_or_else(|| bad_axml("字符串偏移表溢出"))?;
        if offsets_end > chunk_end {
            return Err(bad_axml("字符串偏移表超出块边界"));
        }

        let strings_base = offset
            .checked_add(strings_start)
            .ok_or_else(|| bad_axml("字符串数据起始位置溢出"))?;
        if (string_count > 0 && strings_base < offsets_end) || strings_base > chunk_end {
            return Err(bad_axml("字符串数据起始位置超出块边界"));
        }

        Ok(Self {
            data,
            offsets_start,
            string_count,
            strings_base,
            chunk_end,
            is_utf8: (flags & UTF8_FLAG) != 0,
        })
    }

    fn locate_entry(&self, idx: usize) -> AppResult<Option<(usize, usize)>> {
        if idx >= self.string_count {
            return Ok(None);
        }
        let rel_off = read_u32(self.data, self.offsets_start + idx * 4)? as usize;
        let mut pos = self
            .strings_base
            .checked_add(rel_off)
            .ok_or_else(|| bad_axml("字符串项偏移溢出"))?;
        if pos > self.chunk_end {
            return Err(bad_axml("字符串项超出块边界"));
        }

        let byte_len = if self.is_utf8 {
            let _char_len = read_utf8_len(self.data, &mut pos, self.chunk_end)?;
            read_utf8_len(self.data, &mut pos, self.chunk_end)?
        } else {
            let unit_len = read_utf16_len(self.data, &mut pos, self.chunk_end)?;
            unit_len
                .checked_mul(2)
                .ok_or_else(|| bad_axml("UTF-16 字符串长度溢出"))?
        };

        let str_end = pos
            .checked_add(byte_len)
            .ok_or_else(|| bad_axml("字符串长度溢出"))?;
        if str_end > self.chunk_end {
            return Err(bad_axml("字符串超出块边界"));
        }

        Ok(Some((pos, str_end)))
    }

    fn eq_ascii(&self, idx: usize, expected: &str) -> AppResult<bool> {
        let Some((pos, str_end)) = self.locate_entry(idx)? else {
            return Ok(false);
        };
        let bytes = &self.data[pos..str_end];
        if self.is_utf8 {
            Ok(bytes == expected.as_bytes())
        } else {
            Ok(bytes.len() == expected.len() * 2
                && bytes
                    .as_chunks::<2>()
                    .0
                    .iter()
                    .zip(expected.bytes())
                    .all(|(pair, b)| pair[0] == b && pair[1] == 0))
        }
    }

    fn get(&self, idx: usize) -> AppResult<Option<Cow<'a, str>>> {
        let Some((pos, str_end)) = self.locate_entry(idx)? else {
            return Ok(None);
        };
        let bytes = &self.data[pos..str_end];
        if self.is_utf8 {
            let s = std::str::from_utf8(bytes).map_err(|_| bad_axml("UTF-8 字符串编码非法"))?;
            Ok(Some(Cow::Borrowed(s)))
        } else {
            let units: Vec<u16> = bytes
                .as_chunks::<2>()
                .0
                .iter()
                .map(|&pair| u16::from_le_bytes(pair))
                .collect();
            let s = String::from_utf16(&units).map_err(|_| bad_axml("UTF-16 字符串编码非法"))?;
            Ok(Some(Cow::Owned(s)))
        }
    }
}

#[derive(Clone, Copy)]
struct AttrValue {
    raw_value_idx: i32,
    val_type: u8,
    val_data: u32,
}

fn parse_resource_map(
    data: &[u8],
    offset: usize,
    header_size: usize,
    chunk_end: usize,
) -> AppResult<Vec<u32>> {
    let payload_start = offset
        .checked_add(header_size)
        .ok_or_else(|| bad_axml("资源映射偏移溢出"))?;
    if payload_start > chunk_end {
        return Err(bad_axml("资源映射头部超出块边界"));
    }
    let payload_len = chunk_end - payload_start;
    if !payload_len.is_multiple_of(4) {
        return Err(bad_axml("资源映射表长度非法"));
    }
    let count = payload_len / 4;
    let mut ids = Vec::with_capacity(count);
    for i in 0..count {
        ids.push(read_u32(data, payload_start + i * 4)?);
    }
    Ok(ids)
}

fn resolve_string_attr<'a>(
    strings: &StringPool<'a>,
    attr: AttrValue,
) -> AppResult<Option<Cow<'a, str>>> {
    if attr.val_type == TYPE_STRING
        && let Some(s) = strings.get(attr.val_data as usize)?
    {
        return Ok(Some(s));
    }
    if attr.raw_value_idx >= 0 {
        return strings.get(attr.raw_value_idx as usize);
    }
    Ok(None)
}

fn parse_manifest_axml(data: &[u8]) -> AppResult<(String, String, i32)> {
    if data.len() < 8 {
        return Err(bad_axml("文件过短"));
    }
    let root_type = read_u16(data, 0)?;
    let root_header_size = read_u16(data, 2)? as usize;
    let root_size = read_u32(data, 4)? as usize;

    if root_type != RES_XML_TYPE {
        return Err(bad_axml("根节点不是二进制 XML"));
    }
    if root_header_size < 8 || root_size < root_header_size || root_size > data.len() {
        return Err(bad_axml("根块长度非法"));
    }

    let mut offset = root_header_size;
    let mut string_pool: Option<StringPool<'_>> = None;
    let mut resource_ids: Vec<u32> = Vec::new();

    while offset < root_size {
        if offset.checked_add(8).is_none_or(|e| e > root_size) {
            return Err(bad_axml("子块头部越界"));
        }
        let chunk_type = read_u16(data, offset)?;
        let header_size = read_u16(data, offset + 2)? as usize;
        let chunk_size = read_u32(data, offset + 4)? as usize;
        if header_size < 8 || chunk_size < header_size {
            return Err(bad_axml("子块长度非法"));
        }
        let chunk_end = offset
            .checked_add(chunk_size)
            .ok_or_else(|| bad_axml("子块偏移溢出"))?;
        if chunk_end > root_size {
            return Err(bad_axml("子块超出文件边界"));
        }

        match chunk_type {
            RES_STRING_POOL_TYPE => {
                if string_pool.is_none() {
                    string_pool = Some(StringPool::parse(data, offset, header_size, chunk_end)?);
                }
            }
            RES_XML_RESOURCE_MAP_TYPE => {
                resource_ids = parse_resource_map(data, offset, header_size, chunk_end)?;
            }
            RES_XML_START_ELEMENT_TYPE => {
                let strings = string_pool
                    .as_ref()
                    .ok_or_else(|| bad_axml("缺少字符串池"))?;
                return parse_manifest_element(
                    data,
                    offset,
                    header_size,
                    chunk_end,
                    strings,
                    &resource_ids,
                );
            }
            _ => {}
        }

        offset = chunk_end;
    }

    Err(bad_axml("未找到 <manifest> 节点"))
}

fn parse_manifest_element(
    data: &[u8],
    offset: usize,
    header_size: usize,
    chunk_end: usize,
    strings: &StringPool<'_>,
    resource_ids: &[u32],
) -> AppResult<(String, String, i32)> {
    if header_size < 16 {
        return Err(bad_axml("元素节点头部过短"));
    }
    let ext = offset
        .checked_add(header_size)
        .ok_or_else(|| bad_axml("元素节点偏移溢出"))?;
    if ext.checked_add(20).is_none_or(|e| e > chunk_end) {
        return Err(bad_axml("元素扩展头部越界"));
    }

    let name_idx = read_i32(data, ext + 4)?;
    let is_manifest = usize::try_from(name_idx)
        .ok()
        .map(|idx| strings.eq_ascii(idx, "manifest"))
        .transpose()?
        .unwrap_or(false);
    if !is_manifest {
        return Err(bad_axml("根节点不是 <manifest>"));
    }

    let attr_start = read_u16(data, ext + 8)? as usize;
    let attr_size = read_u16(data, ext + 10)? as usize;
    let attr_count = read_u16(data, ext + 12)? as usize;

    if attr_count > 0 && attr_size < 20 {
        return Err(bad_axml("属性项长度非法"));
    }
    let attrs_base = ext
        .checked_add(attr_start)
        .ok_or_else(|| bad_axml("属性起始偏移溢出"))?;
    let attrs_len = attr_count
        .checked_mul(attr_size)
        .ok_or_else(|| bad_axml("属性表长度溢出"))?;
    let attrs_end = attrs_base
        .checked_add(attrs_len)
        .ok_or_else(|| bad_axml("属性表结束偏移溢出"))?;
    if attrs_end > chunk_end {
        return Err(bad_axml("属性表超出块边界"));
    }

    let mut package_attr: Option<AttrValue> = None;
    let mut version_name_attr: Option<AttrValue> = None;
    let mut version_code_attr: Option<AttrValue> = None;
    let mut version_code_major_str_attr: Option<AttrValue> = None;

    for i in 0..attr_count {
        let a = attrs_base + i * attr_size;
        let attr_ns = read_i32(data, a)?;
        let attr_name_idx = read_i32(data, a + 4)?;
        let val = AttrValue {
            raw_value_idx: read_i32(data, a + 8)?,
            val_type: data[a + 15],
            val_data: read_u32(data, a + 16)?,
        };

        let name_usize = usize::try_from(attr_name_idx).ok();
        let res_id = name_usize.and_then(|idx| resource_ids.get(idx)).copied();

        if res_id == Some(ATTR_VERSION_NAME) {
            version_name_attr = Some(val);
        } else if res_id == Some(ATTR_VERSION_CODE_MAJOR) {
            if matches!(val.val_type, TYPE_INT_DEC | TYPE_INT_HEX) {
                if val.val_data != 0 {
                    return Err(AppError::BadRequest(
                        "暂不支持包含非零 64 位 versionCodeMajor 的 APK".into(),
                    ));
                }
            } else {
                version_code_major_str_attr = Some(val);
            }
        } else if res_id == Some(ATTR_VERSION_CODE) {
            version_code_attr = Some(val);
        } else if let Some(idx) = name_usize {
            if attr_ns == -1 && strings.eq_ascii(idx, "package")? {
                package_attr = Some(val);
            } else if version_name_attr.is_none() && strings.eq_ascii(idx, "versionName")? {
                version_name_attr = Some(val);
            } else if version_code_major_str_attr.is_none()
                && strings.eq_ascii(idx, "versionCodeMajor")?
            {
                if matches!(val.val_type, TYPE_INT_DEC | TYPE_INT_HEX) {
                    if val.val_data != 0 {
                        return Err(AppError::BadRequest(
                            "暂不支持包含非零 64 位 versionCodeMajor 的 APK".into(),
                        ));
                    }
                } else {
                    version_code_major_str_attr = Some(val);
                }
            } else if version_code_attr.is_none() && strings.eq_ascii(idx, "versionCode")? {
                version_code_attr = Some(val);
            }
        }
    }

    if let Some(major_attr) = version_code_major_str_attr {
        let major: i64 = resolve_string_attr(strings, major_attr)?
            .and_then(|s| s.trim().parse::<i64>().ok())
            .ok_or_else(|| AppError::BadRequest("无法解析 APK 的 versionCodeMajor 属性".into()))?;
        if major != 0 {
            return Err(AppError::BadRequest(
                "暂不支持包含非零 64 位 versionCodeMajor 的 APK".into(),
            ));
        }
    }

    let package_name = package_attr
        .ok_or_else(|| AppError::BadRequest("APK 缺少 package 属性".into()))
        .and_then(|attr| {
            resolve_string_attr(strings, attr)?
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::BadRequest("APK 缺少有效的 package 属性".into()))
        })?;

    let version_name = version_name_attr
        .ok_or_else(|| AppError::BadRequest("APK 缺少 versionName 属性".into()))
        .and_then(|attr| {
            resolve_string_attr(strings, attr)?
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::BadRequest("APK 缺少有效的 versionName 属性".into()))
        })?;

    let version_code = match version_code_attr {
        Some(attr) => match attr.val_type {
            TYPE_INT_DEC | TYPE_INT_HEX => attr.val_data as i32,
            _ => resolve_string_attr(strings, attr)?
                .and_then(|s| s.trim().parse::<i32>().ok())
                .ok_or_else(|| AppError::BadRequest("无法解析 APK 的 versionCode 属性".into()))?,
        },
        None => {
            return Err(AppError::BadRequest(
                "APK 缺少有效的 versionCode（必须大于 0）".into(),
            ));
        }
    };

    if version_code <= 0 {
        return Err(AppError::BadRequest(
            "APK 缺少有效的 versionCode（必须大于 0）".into(),
        ));
    }

    Ok((package_name, version_name, version_code))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::path::PathBuf;
    use uuid::Uuid;
    use zip::write::SimpleFileOptions;
    use zip::{CompressionMethod, ZipWriter};

    const RES_XML_TYPE: u16 = 0x0003;
    const RES_STRING_POOL_TYPE: u16 = 0x0001;
    const RES_XML_RESOURCE_MAP_TYPE: u16 = 0x0180;
    const RES_XML_START_ELEMENT_TYPE: u16 = 0x0102;
    const UTF8_FLAG: u32 = 0x0100;

    const ATTR_VERSION_CODE: u32 = 0x0101021b;
    const ATTR_VERSION_NAME: u32 = 0x0101021c;
    const ATTR_VERSION_CODE_MAJOR: u32 = 0x01010576;

    const TYPE_STRING: u8 = 0x03;
    const TYPE_INT_DEC: u8 = 0x10;
    const TYPE_INT_HEX: u8 = 0x11;

    struct TestAttr {
        ns: i32,
        name: String,
        res_id: Option<u32>,
        value: TestAttrValue,
    }

    enum TestAttrValue {
        Str(String),
        IntDec(i32),
        IntHex(u32),
    }

    struct TempFile(PathBuf);

    impl TempFile {
        fn new(ext: &str) -> Self {
            Self(std::env::temp_dir().join(format!("apk-parser-test-{}.{ext}", Uuid::new_v4())))
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    fn push_utf8_len(out: &mut Vec<u8>, len: usize) {
        if len >= 0x80 {
            out.push(0x80 | ((len >> 8) as u8));
            out.push((len & 0xff) as u8);
        } else {
            out.push(len as u8);
        }
    }

    fn push_utf16_len(out: &mut Vec<u8>, len: usize) {
        if len >= 0x8000 {
            let hi = 0x8000 | ((len >> 16) as u16);
            let lo = (len & 0xffff) as u16;
            out.extend_from_slice(&hi.to_le_bytes());
            out.extend_from_slice(&lo.to_le_bytes());
        } else {
            out.extend_from_slice(&(len as u16).to_le_bytes());
        }
    }

    fn build_string_pool_chunk(strings: &[String], utf8: bool) -> Vec<u8> {
        let mut offsets = Vec::with_capacity(strings.len() * 4);
        let mut data = Vec::new();
        for s in strings {
            offsets.extend_from_slice(&(data.len() as u32).to_le_bytes());
            if utf8 {
                let char_len = s.encode_utf16().count();
                push_utf8_len(&mut data, char_len);
                push_utf8_len(&mut data, s.len());
                data.extend_from_slice(s.as_bytes());
                data.push(0);
            } else {
                let units: Vec<u16> = s.encode_utf16().collect();
                push_utf16_len(&mut data, units.len());
                for u in units {
                    data.extend_from_slice(&u.to_le_bytes());
                }
                data.extend_from_slice(&0u16.to_le_bytes());
            }
        }
        while data.len() % 4 != 0 {
            data.push(0);
        }

        let header_size = 28u16;
        let strings_start = header_size as usize + offsets.len();
        let chunk_size = strings_start + data.len();

        let mut chunk = Vec::with_capacity(chunk_size);
        chunk.extend_from_slice(&RES_STRING_POOL_TYPE.to_le_bytes());
        chunk.extend_from_slice(&header_size.to_le_bytes());
        chunk.extend_from_slice(&(chunk_size as u32).to_le_bytes());
        chunk.extend_from_slice(&(strings.len() as u32).to_le_bytes());
        chunk.extend_from_slice(&0u32.to_le_bytes()); // style_count
        chunk.extend_from_slice(&(if utf8 { UTF8_FLAG } else { 0 }).to_le_bytes());
        chunk.extend_from_slice(&(strings_start as u32).to_le_bytes());
        chunk.extend_from_slice(&0u32.to_le_bytes()); // styles_start
        chunk.extend_from_slice(&offsets);
        chunk.extend_from_slice(&data);
        chunk
    }

    fn build_axml(
        root_name: &str,
        attrs: Vec<TestAttr>,
        utf8: bool,
        include_res_map: bool,
        extra_strings: &[&str],
    ) -> Vec<u8> {
        // Put resource-mapped attribute names first so resource map indices align cleanly.
        let mut strings: Vec<String> = Vec::new();
        let mut res_map: Vec<u32> = Vec::new();

        for attr in &attrs {
            if let Some(id) = attr.res_id {
                strings.push(attr.name.clone());
                res_map.push(id);
            }
        }

        let intern = |pool: &mut Vec<String>, s: &str| -> i32 {
            if let Some(idx) = pool.iter().position(|item| item == s) {
                idx as i32
            } else {
                pool.push(s.to_string());
                (pool.len() - 1) as i32
            }
        };

        for s in extra_strings {
            intern(&mut strings, s);
        }

        let mut encoded_attrs = Vec::new();
        let mut mapped_cursor = 0i32;
        for attr in &attrs {
            let name_idx = if attr.res_id.is_some() {
                let idx = mapped_cursor;
                mapped_cursor += 1;
                idx
            } else {
                intern(&mut strings, &attr.name)
            };
            let (raw_val, val_type, val_data) = match &attr.value {
                TestAttrValue::Str(s) => {
                    let idx = intern(&mut strings, s);
                    (idx, TYPE_STRING, idx as u32)
                }
                TestAttrValue::IntDec(v) => (-1, TYPE_INT_DEC, *v as u32),
                TestAttrValue::IntHex(v) => (-1, TYPE_INT_HEX, *v),
            };
            encoded_attrs.extend_from_slice(&attr.ns.to_le_bytes());
            encoded_attrs.extend_from_slice(&name_idx.to_le_bytes());
            encoded_attrs.extend_from_slice(&raw_val.to_le_bytes());
            encoded_attrs.extend_from_slice(&8u16.to_le_bytes()); // TypedValue size
            encoded_attrs.push(0u8); // res0
            encoded_attrs.push(val_type);
            encoded_attrs.extend_from_slice(&val_data.to_le_bytes());
        }

        let root_name_idx = intern(&mut strings, root_name);

        let string_pool = build_string_pool_chunk(&strings, utf8);

        let res_map_chunk = if include_res_map && !res_map.is_empty() {
            let size = 8 + res_map.len() * 4;
            let mut c = Vec::with_capacity(size);
            c.extend_from_slice(&RES_XML_RESOURCE_MAP_TYPE.to_le_bytes());
            c.extend_from_slice(&8u16.to_le_bytes());
            c.extend_from_slice(&(size as u32).to_le_bytes());
            for id in res_map {
                c.extend_from_slice(&id.to_le_bytes());
            }
            c
        } else {
            Vec::new()
        };

        let start_elem_size = 16 + 20 + encoded_attrs.len();
        let mut start_elem = Vec::with_capacity(start_elem_size);
        start_elem.extend_from_slice(&RES_XML_START_ELEMENT_TYPE.to_le_bytes());
        start_elem.extend_from_slice(&16u16.to_le_bytes()); // node header size
        start_elem.extend_from_slice(&(start_elem_size as u32).to_le_bytes());
        start_elem.extend_from_slice(&1u32.to_le_bytes()); // lineNumber
        start_elem.extend_from_slice(&(-1i32).to_le_bytes()); // comment
        start_elem.extend_from_slice(&(-1i32).to_le_bytes()); // ns
        start_elem.extend_from_slice(&root_name_idx.to_le_bytes());
        start_elem.extend_from_slice(&20u16.to_le_bytes()); // attrStart
        start_elem.extend_from_slice(&20u16.to_le_bytes()); // attrSize
        start_elem.extend_from_slice(&(attrs.len() as u16).to_le_bytes());
        start_elem.extend_from_slice(&0u16.to_le_bytes()); // idIndex
        start_elem.extend_from_slice(&0u16.to_le_bytes()); // classIndex
        start_elem.extend_from_slice(&0u16.to_le_bytes()); // styleIndex
        start_elem.extend_from_slice(&encoded_attrs);

        let total_size = 8 + string_pool.len() + res_map_chunk.len() + start_elem.len();
        let mut doc = Vec::with_capacity(total_size);
        doc.extend_from_slice(&RES_XML_TYPE.to_le_bytes());
        doc.extend_from_slice(&8u16.to_le_bytes());
        doc.extend_from_slice(&(total_size as u32).to_le_bytes());
        doc.extend_from_slice(&string_pool);
        doc.extend_from_slice(&res_map_chunk);
        doc.extend_from_slice(&start_elem);
        doc
    }

    fn write_apk(path: &Path, manifest: Option<&[u8]>, extra_entries: &[&str]) {
        let file = std::fs::File::create(path).unwrap();
        let mut zip = ZipWriter::new(file);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        if let Some(bytes) = manifest {
            zip.start_file("AndroidManifest.xml", opts).unwrap();
            zip.write_all(bytes).unwrap();
        }
        for entry in extra_entries {
            zip.start_file(*entry, opts).unwrap();
            zip.write_all(b"stub").unwrap();
        }
        zip.finish().unwrap();
    }

    #[test]
    fn parses_utf8_axml_and_single_arm64_abi() {
        let long_extra = "x".repeat(140);
        let axml = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: -1,
                    name: "package".into(),
                    res_id: None,
                    value: TestAttrValue::Str("com.example.demo".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionName".into(),
                    res_id: Some(ATTR_VERSION_NAME),
                    value: TestAttrValue::Str("2.3.4-beta.1".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCode".into(),
                    res_id: Some(ATTR_VERSION_CODE),
                    value: TestAttrValue::IntDec(20304),
                },
            ],
            true,
            true,
            &[&long_extra],
        );
        let apk = TempFile::new("apk");
        write_apk(&apk.0, Some(&axml), &["lib/arm64-v8a/libapp.so"]);

        let meta = parse_apk_file(&apk.0).unwrap();
        assert_eq!(
            meta,
            ApkMetadata {
                package_name: "com.example.demo".into(),
                version_name: "2.3.4-beta.1".into(),
                version_code: 20304,
                detected_arch: "arm64".into(),
                abis: vec!["arm64-v8a".into()],
            }
        );
    }

    #[test]
    fn parses_utf16_axml_and_multi_abi_as_universal() {
        let axml = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: -1,
                    name: "package".into(),
                    res_id: None,
                    value: TestAttrValue::Str("com.example.multi".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionName".into(),
                    res_id: Some(ATTR_VERSION_NAME),
                    value: TestAttrValue::Str("5.0.0".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCode".into(),
                    res_id: Some(ATTR_VERSION_CODE),
                    value: TestAttrValue::IntHex(0x1f4),
                },
            ],
            false,
            true,
            &[],
        );
        let apk = TempFile::new("apk");
        write_apk(
            &apk.0,
            Some(&axml),
            &[
                "lib/x86_64/libflutter.so",
                "lib/arm64-v8a/libapp.so",
                "lib/armeabi-v7a/libapp.so",
                "lib/arm64-v8a/libflutter.so",
            ],
        );

        let meta = parse_apk_file(&apk.0).unwrap();
        assert_eq!(
            meta,
            ApkMetadata {
                package_name: "com.example.multi".into(),
                version_name: "5.0.0".into(),
                version_code: 500,
                detected_arch: "universal".into(),
                abis: vec!["arm64-v8a".into(), "armeabi-v7a".into(), "x86_64".into(),],
            }
        );
    }

    #[test]
    fn detects_armv7_x64_and_no_native_libs() {
        let axml = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: -1,
                    name: "package".into(),
                    res_id: None,
                    value: TestAttrValue::Str("com.example.abi".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionName".into(),
                    res_id: None,
                    value: TestAttrValue::Str("1.0.0".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCode".into(),
                    res_id: None,
                    value: TestAttrValue::Str("7".into()),
                },
            ],
            true,
            false,
            &[],
        );

        let cases = [
            (
                vec!["lib/armeabi-v7a/libcore.so"],
                "armv7",
                vec!["armeabi-v7a"],
            ),
            (vec!["lib/x86_64/libcore.so"], "x64", vec!["x86_64"]),
            (vec!["lib/x86/libcore.so"], "x86", vec!["x86"]),
            (
                vec!["classes.dex", "lib/arm64-v8a/readme.txt"],
                "universal",
                vec![],
            ),
        ];

        for (entries, expected_arch, expected_abis) in cases {
            let apk = TempFile::new("apk");
            write_apk(&apk.0, Some(&axml), &entries);
            let meta = parse_apk_file(&apk.0).unwrap();
            assert_eq!(meta.version_code, 7);
            assert_eq!(meta.detected_arch, expected_arch);
            assert_eq!(
                meta.abis,
                expected_abis
                    .into_iter()
                    .map(ToString::to_string)
                    .collect::<Vec<_>>()
            );
        }
    }

    #[test]
    fn resolves_obfuscated_attr_names_via_resource_id_map() {
        let axml = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: -1,
                    name: "package".into(),
                    res_id: None,
                    value: TestAttrValue::Str("com.example.obf".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "".into(),
                    res_id: Some(ATTR_VERSION_NAME),
                    value: TestAttrValue::Str("3.1.0".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "".into(),
                    res_id: Some(ATTR_VERSION_CODE),
                    value: TestAttrValue::IntDec(310),
                },
            ],
            true,
            true,
            &[],
        );
        let apk = TempFile::new("apk");
        write_apk(&apk.0, Some(&axml), &[]);
        let meta = parse_apk_file(&apk.0).unwrap();
        assert_eq!(meta.version_name, "3.1.0");
        assert_eq!(meta.version_code, 310);
    }

    #[test]
    fn rejects_non_zip_missing_manifest_bad_axml_zero_version_code_and_nonzero_major() {
        // Non-ZIP
        let non_zip = TempFile::new("apk");
        std::fs::write(&non_zip.0, b"not a zip archive").unwrap();
        assert!(matches!(
            parse_apk_file(&non_zip.0),
            Err(AppError::BadRequest(_))
        ));

        // Missing AndroidManifest.xml
        let no_manifest = TempFile::new("apk");
        write_apk(&no_manifest.0, None, &["classes.dex"]);
        assert!(matches!(
            parse_apk_file(&no_manifest.0),
            Err(AppError::BadRequest(_))
        ));

        // Malformed AXML header
        let bad_axml = TempFile::new("apk");
        write_apk(&bad_axml.0, Some(b"<manifest/>"), &[]);
        assert!(matches!(
            parse_apk_file(&bad_axml.0),
            Err(AppError::BadRequest(_))
        ));

        // Truncated chunk size
        let truncated_axml = TempFile::new("apk");
        let mut trunc = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: -1,
                    name: "package".into(),
                    res_id: None,
                    value: TestAttrValue::Str("com.example.trunc".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionName".into(),
                    res_id: Some(ATTR_VERSION_NAME),
                    value: TestAttrValue::Str("1.0".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCode".into(),
                    res_id: Some(ATTR_VERSION_CODE),
                    value: TestAttrValue::IntDec(1),
                },
            ],
            true,
            true,
            &[],
        );
        trunc.truncate(20);
        write_apk(&truncated_axml.0, Some(&trunc), &[]);
        assert!(matches!(
            parse_apk_file(&truncated_axml.0),
            Err(AppError::BadRequest(_))
        ));

        // Zero versionCode
        let zero_vc = TempFile::new("apk");
        let zero_axml = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: -1,
                    name: "package".into(),
                    res_id: None,
                    value: TestAttrValue::Str("com.example.zero".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionName".into(),
                    res_id: Some(ATTR_VERSION_NAME),
                    value: TestAttrValue::Str("1.0".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCode".into(),
                    res_id: Some(ATTR_VERSION_CODE),
                    value: TestAttrValue::IntDec(0),
                },
            ],
            true,
            true,
            &[],
        );
        write_apk(&zero_vc.0, Some(&zero_axml), &[]);
        assert!(matches!(
            parse_apk_file(&zero_vc.0),
            Err(AppError::BadRequest(_))
        ));

        // Non-zero versionCodeMajor
        let major_vc = TempFile::new("apk");
        let major_axml = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: -1,
                    name: "package".into(),
                    res_id: None,
                    value: TestAttrValue::Str("com.example.major".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionName".into(),
                    res_id: Some(ATTR_VERSION_NAME),
                    value: TestAttrValue::Str("1.0".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCode".into(),
                    res_id: Some(ATTR_VERSION_CODE),
                    value: TestAttrValue::IntDec(1),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCodeMajor".into(),
                    res_id: Some(ATTR_VERSION_CODE_MAJOR),
                    value: TestAttrValue::IntDec(1),
                },
            ],
            true,
            true,
            &[],
        );
        write_apk(&major_vc.0, Some(&major_axml), &[]);
        match parse_apk_file(&major_vc.0) {
            Err(AppError::BadRequest(msg)) => {
                assert!(
                    msg.contains("versionCodeMajor"),
                    "unexpected message: {msg}"
                );
            }
            other => panic!("expected BadRequest mentioning versionCodeMajor, got {other:?}"),
        }

        // Missing package
        let no_pkg = TempFile::new("apk");
        let no_pkg_axml = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: 0,
                    name: "versionName".into(),
                    res_id: Some(ATTR_VERSION_NAME),
                    value: TestAttrValue::Str("1.0".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCode".into(),
                    res_id: Some(ATTR_VERSION_CODE),
                    value: TestAttrValue::IntDec(1),
                },
            ],
            true,
            true,
            &[],
        );
        write_apk(&no_pkg.0, Some(&no_pkg_axml), &[]);
        assert!(matches!(
            parse_apk_file(&no_pkg.0),
            Err(AppError::BadRequest(_))
        ));

        // Missing versionName
        let no_vn = TempFile::new("apk");
        let no_vn_axml = build_axml(
            "manifest",
            vec![
                TestAttr {
                    ns: -1,
                    name: "package".into(),
                    res_id: None,
                    value: TestAttrValue::Str("com.example.novn".into()),
                },
                TestAttr {
                    ns: 0,
                    name: "versionCode".into(),
                    res_id: Some(ATTR_VERSION_CODE),
                    value: TestAttrValue::IntDec(1),
                },
            ],
            true,
            true,
            &[],
        );
        write_apk(&no_vn.0, Some(&no_vn_axml), &[]);
        assert!(matches!(
            parse_apk_file(&no_vn.0),
            Err(AppError::BadRequest(_))
        ));
    }

    #[test]
    fn rejects_manifest_exceeding_size_limit() {
        let big = TempFile::new("apk");
        let file = std::fs::File::create(&big.0).unwrap();
        let mut zip = ZipWriter::new(file);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        zip.start_file("AndroidManifest.xml", opts).unwrap();
        zip.write_all(&vec![0u8; 4 * 1024 * 1024 + 1]).unwrap();
        zip.finish().unwrap();

        assert!(matches!(
            parse_apk_file(&big.0),
            Err(AppError::BadRequest(_))
        ));
    }

    #[test]
    fn ignores_invalid_utf8_in_unreferenced_and_aliased_pool_entries() {
        // Entry 0 is invalid UTF-8 (simulating CESU-8 / unrelated bad bytes), and 10,000
        // unreferenced entries alias to offset 0.
        let mut strings: Vec<String> = Vec::new();
        let mut res_map: Vec<u32> = Vec::new();

        strings.push("versionName".into());
        res_map.push(ATTR_VERSION_NAME);
        strings.push("versionCode".into());
        res_map.push(ATTR_VERSION_CODE);
        strings.push("package".into());
        strings.push("com.example.alias".into());
        strings.push("4.2.0".into());
        strings.push("manifest".into());
        let bad_idx = strings.len();

        let alias_count = 10_000usize;
        let total_strings = bad_idx + alias_count;

        let mut offsets = Vec::with_capacity(total_strings * 4);
        let mut pool_data = Vec::new();
        for s in &strings {
            offsets.extend_from_slice(&(pool_data.len() as u32).to_le_bytes());
            push_utf8_len(&mut pool_data, s.encode_utf16().count());
            push_utf8_len(&mut pool_data, s.len());
            pool_data.extend_from_slice(s.as_bytes());
            pool_data.push(0);
        }
        let bad_offset = pool_data.len() as u32;
        push_utf8_len(&mut pool_data, 2);
        push_utf8_len(&mut pool_data, 2);
        pool_data.extend_from_slice(&[0xff, 0xfe, 0x00]);
        for _ in 0..alias_count {
            offsets.extend_from_slice(&bad_offset.to_le_bytes());
        }
        while pool_data.len() % 4 != 0 {
            pool_data.push(0);
        }

        let header_size = 28u16;
        let strings_start = header_size as usize + offsets.len();
        let pool_size = strings_start + pool_data.len();
        let mut sp = Vec::with_capacity(pool_size);
        sp.extend_from_slice(&RES_STRING_POOL_TYPE.to_le_bytes());
        sp.extend_from_slice(&header_size.to_le_bytes());
        sp.extend_from_slice(&(pool_size as u32).to_le_bytes());
        sp.extend_from_slice(&(total_strings as u32).to_le_bytes());
        sp.extend_from_slice(&0u32.to_le_bytes());
        sp.extend_from_slice(&UTF8_FLAG.to_le_bytes());
        sp.extend_from_slice(&(strings_start as u32).to_le_bytes());
        sp.extend_from_slice(&0u32.to_le_bytes());
        sp.extend_from_slice(&offsets);
        sp.extend_from_slice(&pool_data);

        let rm_size = 8 + res_map.len() * 4;
        let mut rm = Vec::with_capacity(rm_size);
        rm.extend_from_slice(&RES_XML_RESOURCE_MAP_TYPE.to_le_bytes());
        rm.extend_from_slice(&8u16.to_le_bytes());
        rm.extend_from_slice(&(rm_size as u32).to_le_bytes());
        for id in res_map {
            rm.extend_from_slice(&id.to_le_bytes());
        }

        let mut encoded_attrs = Vec::new();
        for (ns, name_idx, raw_val, val_type, val_data) in [
            (-1i32, 2i32, 3i32, TYPE_STRING, 3u32),
            (0i32, 0i32, 4i32, TYPE_STRING, 4u32),
            (0i32, 1i32, -1i32, TYPE_INT_DEC, 420u32),
            // Unrelated attribute whose name & value point to the invalid aliased entry.
            (
                0i32,
                bad_idx as i32,
                bad_idx as i32,
                TYPE_STRING,
                bad_idx as u32,
            ),
        ] {
            encoded_attrs.extend_from_slice(&ns.to_le_bytes());
            encoded_attrs.extend_from_slice(&name_idx.to_le_bytes());
            encoded_attrs.extend_from_slice(&raw_val.to_le_bytes());
            encoded_attrs.extend_from_slice(&8u16.to_le_bytes());
            encoded_attrs.push(0u8);
            encoded_attrs.push(val_type);
            encoded_attrs.extend_from_slice(&val_data.to_le_bytes());
        }

        let se_size = 16 + 20 + encoded_attrs.len();
        let mut se = Vec::with_capacity(se_size);
        se.extend_from_slice(&RES_XML_START_ELEMENT_TYPE.to_le_bytes());
        se.extend_from_slice(&16u16.to_le_bytes());
        se.extend_from_slice(&(se_size as u32).to_le_bytes());
        se.extend_from_slice(&1u32.to_le_bytes());
        se.extend_from_slice(&(-1i32).to_le_bytes());
        se.extend_from_slice(&(-1i32).to_le_bytes());
        se.extend_from_slice(&5i32.to_le_bytes()); // "manifest"
        se.extend_from_slice(&20u16.to_le_bytes());
        se.extend_from_slice(&20u16.to_le_bytes());
        se.extend_from_slice(&4u16.to_le_bytes());
        se.extend_from_slice(&0u16.to_le_bytes());
        se.extend_from_slice(&0u16.to_le_bytes());
        se.extend_from_slice(&0u16.to_le_bytes());
        se.extend_from_slice(&encoded_attrs);

        let total = 8 + sp.len() + rm.len() + se.len();
        let mut axml = Vec::with_capacity(total);
        axml.extend_from_slice(&RES_XML_TYPE.to_le_bytes());
        axml.extend_from_slice(&8u16.to_le_bytes());
        axml.extend_from_slice(&(total as u32).to_le_bytes());
        axml.extend_from_slice(&sp);
        axml.extend_from_slice(&rm);
        axml.extend_from_slice(&se);

        let apk = TempFile::new("apk");
        write_apk(&apk.0, Some(&axml), &[]);
        let meta = parse_apk_file(&apk.0).unwrap();
        assert_eq!(meta.package_name, "com.example.alias");
        assert_eq!(meta.version_name, "4.2.0");
        assert_eq!(meta.version_code, 420);
    }

    #[test]
    fn handles_massive_aliased_utf16_pool_without_amplification() {
        // One 40,000-code-unit UTF-16LE string (80 KiB, using the extended 2-u16 length prefix)
        // aliased by 50,000 unreferenced pool entries (~4 GiB if decoded eagerly), plus 1,000
        // unrelated <manifest> attributes referencing that same entry (~80 MiB if attribute names
        // were decoded eagerly).
        let strings: Vec<String> = vec![
            "versionName".into(),
            "versionCode".into(),
            "package".into(),
            "com.example.huge".into(),
            "9.0.0".into(),
            "manifest".into(),
        ];
        let res_map = [ATTR_VERSION_NAME, ATTR_VERSION_CODE];
        let alias_idx = strings.len();
        let alias_count = 50_000usize;
        let total_strings = alias_idx + alias_count;

        let mut offsets = Vec::with_capacity(total_strings * 4);
        let mut pool_data = Vec::new();
        for s in &strings {
            offsets.extend_from_slice(&(pool_data.len() as u32).to_le_bytes());
            let units: Vec<u16> = s.encode_utf16().collect();
            push_utf16_len(&mut pool_data, units.len());
            for u in units {
                pool_data.extend_from_slice(&u.to_le_bytes());
            }
            pool_data.extend_from_slice(&0u16.to_le_bytes());
        }
        let giant_offset = pool_data.len() as u32;
        let giant_units = 40_000usize;
        push_utf16_len(&mut pool_data, giant_units);
        pool_data.resize(pool_data.len() + giant_units * 2, 0x41);
        // Zero out high bytes to make valid UTF-16LE 'A' chars, and place an unpaired surrogate
        // inside the entry to verify unrelated entries are never UTF-16 decoded.
        let giant_start = giant_offset as usize + 4;
        for pair in pool_data[giant_start..].as_chunks_mut::<2>().0 {
            pair[1] = 0x00;
        }
        let last_unit = pool_data.len() - 2;
        pool_data[last_unit..].copy_from_slice(&0xD800u16.to_le_bytes());
        pool_data.extend_from_slice(&0u16.to_le_bytes());
        for _ in 0..alias_count {
            offsets.extend_from_slice(&giant_offset.to_le_bytes());
        }
        while pool_data.len() % 4 != 0 {
            pool_data.push(0);
        }

        let header_size = 28u16;
        let strings_start = header_size as usize + offsets.len();
        let pool_size = strings_start + pool_data.len();
        let mut sp = Vec::with_capacity(pool_size);
        sp.extend_from_slice(&RES_STRING_POOL_TYPE.to_le_bytes());
        sp.extend_from_slice(&header_size.to_le_bytes());
        sp.extend_from_slice(&(pool_size as u32).to_le_bytes());
        sp.extend_from_slice(&(total_strings as u32).to_le_bytes());
        sp.extend_from_slice(&0u32.to_le_bytes());
        sp.extend_from_slice(&0u32.to_le_bytes()); // UTF-16LE
        sp.extend_from_slice(&(strings_start as u32).to_le_bytes());
        sp.extend_from_slice(&0u32.to_le_bytes());
        sp.extend_from_slice(&offsets);
        sp.extend_from_slice(&pool_data);

        let rm_size = 8 + res_map.len() * 4;
        let mut rm = Vec::with_capacity(rm_size);
        rm.extend_from_slice(&RES_XML_RESOURCE_MAP_TYPE.to_le_bytes());
        rm.extend_from_slice(&8u16.to_le_bytes());
        rm.extend_from_slice(&(rm_size as u32).to_le_bytes());
        for id in res_map {
            rm.extend_from_slice(&id.to_le_bytes());
        }

        let mut encoded_attrs = Vec::new();
        let mut attr_count = 3u16;
        for (ns, name_idx, raw_val, val_type, val_data) in [
            (-1i32, 2i32, 3i32, TYPE_STRING, 3u32),
            (0i32, 0i32, 4i32, TYPE_STRING, 4u32),
            (0i32, 1i32, -1i32, TYPE_INT_DEC, 900u32),
        ] {
            encoded_attrs.extend_from_slice(&ns.to_le_bytes());
            encoded_attrs.extend_from_slice(&name_idx.to_le_bytes());
            encoded_attrs.extend_from_slice(&raw_val.to_le_bytes());
            encoded_attrs.extend_from_slice(&8u16.to_le_bytes());
            encoded_attrs.push(0u8);
            encoded_attrs.push(val_type);
            encoded_attrs.extend_from_slice(&val_data.to_le_bytes());
        }
        for _ in 0..1_000 {
            attr_count += 1;
            encoded_attrs.extend_from_slice(&0i32.to_le_bytes());
            encoded_attrs.extend_from_slice(&(alias_idx as i32).to_le_bytes());
            encoded_attrs.extend_from_slice(&(alias_idx as i32).to_le_bytes());
            encoded_attrs.extend_from_slice(&8u16.to_le_bytes());
            encoded_attrs.push(0u8);
            encoded_attrs.push(TYPE_STRING);
            encoded_attrs.extend_from_slice(&(alias_idx as u32).to_le_bytes());
        }

        let se_size = 16 + 20 + encoded_attrs.len();
        let mut se = Vec::with_capacity(se_size);
        se.extend_from_slice(&RES_XML_START_ELEMENT_TYPE.to_le_bytes());
        se.extend_from_slice(&16u16.to_le_bytes());
        se.extend_from_slice(&(se_size as u32).to_le_bytes());
        se.extend_from_slice(&1u32.to_le_bytes());
        se.extend_from_slice(&(-1i32).to_le_bytes());
        se.extend_from_slice(&(-1i32).to_le_bytes());
        se.extend_from_slice(&5i32.to_le_bytes()); // "manifest"
        se.extend_from_slice(&20u16.to_le_bytes());
        se.extend_from_slice(&20u16.to_le_bytes());
        se.extend_from_slice(&attr_count.to_le_bytes());
        se.extend_from_slice(&0u16.to_le_bytes());
        se.extend_from_slice(&0u16.to_le_bytes());
        se.extend_from_slice(&0u16.to_le_bytes());
        se.extend_from_slice(&encoded_attrs);

        let total = 8 + sp.len() + rm.len() + se.len();
        let mut axml = Vec::with_capacity(total);
        axml.extend_from_slice(&RES_XML_TYPE.to_le_bytes());
        axml.extend_from_slice(&8u16.to_le_bytes());
        axml.extend_from_slice(&(total as u32).to_le_bytes());
        axml.extend_from_slice(&sp);
        axml.extend_from_slice(&rm);
        axml.extend_from_slice(&se);

        let apk = TempFile::new("apk");
        write_apk(&apk.0, Some(&axml), &[]);
        let meta = parse_apk_file(&apk.0).unwrap();
        assert_eq!(meta.package_name, "com.example.huge");
        assert_eq!(meta.version_name, "9.0.0");
        assert_eq!(meta.version_code, 900);
    }

    #[test]
    fn smoke_parses_real_local_apk_if_present() {
        let path = Path::new(r"c:\Users\yunzai\gitSpace\jiapu-app\release\jiapu-5.0.0-debug.apk");
        if !path.exists() {
            return;
        }
        let meta = parse_apk_file(path).unwrap();
        assert!(!meta.package_name.is_empty());
        assert_eq!(meta.version_name, "5.0.0");
        assert!(meta.version_code > 0);
        println!("real apk metadata: {meta:?}");
    }
}
