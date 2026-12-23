import type { SiteProfileSetting, SoftwareApp } from '@/types/portal';

function upsertMeta(selector: string, attrName: 'name' | 'property', key: string, content?: string) {
  let el = document.head.querySelector<HTMLMetaElement>(selector);
  if (!content || !content.trim()) {
    if (el) el.remove();
    return;
  }
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content.trim());
}

function isSafeAssetUrl(url?: string): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return /^(https?:\/\/|\/uploads\/)/i.test(trimmed);
}

export function applySiteProfileHead(profile?: SiteProfileSetting, overrideTitle?: string) {
  if (overrideTitle) {
    document.title = overrideTitle;
  } else if (profile?.title) {
    document.title = profile.title;
  }

  const description = profile?.subtitle || profile?.intro || '';
  upsertMeta('meta[name="description"]', 'name', 'description', description);
  upsertMeta('meta[name="keywords"]', 'name', 'keywords', profile?.keywords);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', overrideTitle || profile?.title);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', description);
  upsertMeta(
    'meta[property="og:image"]',
    'property',
    'og:image',
    isSafeAssetUrl(profile?.shareImage) ? profile?.shareImage : undefined,
  );

  if (isSafeAssetUrl(profile?.favicon)) {
    let link = document.head.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = profile!.favicon!.trim();
  }
}

export function applySoftwareHead(app: SoftwareApp, profile?: SiteProfileSetting) {
  const title = `${app.name} · 软件下载${profile?.title ? ` · ${profile.title}` : ''}`;
  document.title = title;
  const description = app.summary || app.description?.slice(0, 160) || profile?.subtitle || '';
  upsertMeta('meta[name="description"]', 'name', 'description', description);
  upsertMeta('meta[property="og:title"]', 'property', 'og:title', `${app.name} · 软件下载`);
  upsertMeta('meta[property="og:description"]', 'property', 'og:description', description);

  const previewImg =
    app.showcase?.screenshots?.find((s) => isSafeAssetUrl(s)) ||
    (app.iconType === 'image' && isSafeAssetUrl(app.iconValue) ? app.iconValue : undefined) ||
    (isSafeAssetUrl(profile?.shareImage) ? profile?.shareImage : undefined);
  upsertMeta('meta[property="og:image"]', 'property', 'og:image', previewImg);
}
