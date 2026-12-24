import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Clock, CornerDownLeft, Search, Trash2, X } from 'lucide-react';
import { fetchSearchSuggestions } from '@/api/public';
import { getSearchEngine, SEARCH_ENGINES } from '@/config/searchEngines';
import { useLocalPrefStore } from '@/stores/useLocalPrefStore';
import type { NavSite, SoftwareApp } from '@/types/portal';
import { pickFallbackColor, resolveLucideIcon } from '@/utils/iconFallback';

interface SearchBarProps {
  sites: NavSite[];
  software: SoftwareApp[];
  defaultEngineId: string;
  enableSuggest: boolean;
  enableLocalFilter: boolean;
  openInNewTab: boolean;
  onOpenSite: (site: NavSite) => void;
  onSelectSoftware: (app: SoftwareApp) => void;
}

type NavigableItem =
  | { kind: 'software'; app: SoftwareApp }
  | { kind: 'site'; site: NavSite }
  | { kind: 'suggest'; text: string }
  | { kind: 'history'; text: string };

export function SearchBar({
  sites,
  software,
  defaultEngineId,
  enableSuggest,
  enableLocalFilter,
  openInNewTab,
  onOpenSite,
  onSelectSoftware,
}: SearchBarProps) {
  const selectedEngineId = useLocalPrefStore((s) => s.selectedEngineId);
  const setSelectedEngineId = useLocalPrefStore((s) => s.setSelectedEngineId);
  const searchHistory = useLocalPrefStore((s) => s.searchHistory);
  const addSearchHistory = useLocalPrefStore((s) => s.addSearchHistory);
  const clearSearchHistory = useLocalPrefStore((s) => s.clearSearchHistory);

  const engine = getSearchEngine(selectedEngineId ?? defaultEngineId);

  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [engineOpen, setEngineOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [activeIdx, setActiveIdx] = useState(-1);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 全局 `/` 快捷键聚焦搜索框
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 点击外部收起下拉
  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setFocused(false);
        setEngineOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // 防抖拉取后端代理的搜索联想词
  useEffect(() => {
    const trimmed = query.trim();
    if (!enableSuggest || !engine.suggestEngine || !trimmed) {
      setSuggestions([]);
      setActiveIdx(-1);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetchSearchSuggestions(engine.suggestEngine!, trimmed, controller.signal)
        .then((list) => {
          setSuggestions(list);
          setActiveIdx(-1);
        })
        .catch(() => {});
    }, 220);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, enableSuggest, engine.suggestEngine]);

  const matchedSites = useMemo(() => {
    if (!enableLocalFilter) return [];
    const kw = query.trim().toLowerCase();
    if (!kw) return [];
    return sites
      .filter(
        (s) =>
          s.title.toLowerCase().includes(kw) ||
          s.description.toLowerCase().includes(kw) ||
          s.url.toLowerCase().includes(kw) ||
          s.tags.some((t) => t.toLowerCase().includes(kw)),
      )
      .slice(0, 6);
  }, [enableLocalFilter, query, sites]);

  const matchedSoftware = useMemo(() => {
    if (!enableLocalFilter) return [];
    const kw = query.trim().toLowerCase();
    if (!kw) return [];
    return software
      .filter(
        (a) =>
          a.name.toLowerCase().includes(kw) ||
          a.summary.toLowerCase().includes(kw) ||
          a.slug.toLowerCase().includes(kw) ||
          a.tags.some((t) => t.toLowerCase().includes(kw)),
      )
      .slice(0, 4);
  }, [enableLocalFilter, query, software]);

  // Unified list for ArrowDown / ArrowUp / Enter keyboard navigation across software, sites, suggestions, and history
  const navItems = useMemo<NavigableItem[]>(() => {
    if (!query.trim()) {
      return searchHistory.map((text) => ({ kind: 'history', text }));
    }
    return [
      ...matchedSoftware.map((app): NavigableItem => ({ kind: 'software', app })),
      ...matchedSites.map((site): NavigableItem => ({ kind: 'site', site })),
      ...suggestions.map((text): NavigableItem => ({ kind: 'suggest', text })),
    ];
  }, [query, searchHistory, matchedSoftware, matchedSites, suggestions]);

  useEffect(() => {
    setActiveIdx(-1);
  }, [query]);

  const runSearch = (rawTerm: string) => {
    const term = rawTerm.trim();
    if (!term) return;
    addSearchHistory(term);
    const targetUrl = engine.buildUrl(term);
    if (openInNewTab) {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    } else {
      window.location.href = targetUrl;
    }
    setFocused(false);
  };

  const executeItem = (item: NavigableItem) => {
    if (item.kind === 'software') {
      onSelectSoftware(item.app);
      setFocused(false);
    } else if (item.kind === 'site') {
      onOpenSite(item.site);
      setFocused(false);
    } else {
      runSearch(item.text);
    }
  };

  const showDropdown = focused && !engineOpen && navItems.length > 0;
  const swOffset = 0;
  const siteOffset = matchedSoftware.length;
  const suggestOffset = matchedSoftware.length + matchedSites.length;

  return (
    <div ref={wrapperRef} className="relative mx-auto w-full max-w-xl">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (activeIdx >= 0 && navItems[activeIdx]) {
            executeItem(navItems[activeIdx]);
          } else {
            runSearch(query);
          }
        }}
        className="portal-glass flex h-12 items-center gap-2 rounded-full px-2.5 shadow-lg transition-all duration-180 focus-within:border-white/40 focus-within:bg-white/20"
      >
        <button
          type="button"
          onClick={() => setEngineOpen((v) => !v)}
          aria-label="切换搜索引擎"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-white/15 px-3 text-xs font-medium text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <span>{engine.shortLabel}</span>
          <ChevronDown className="size-3.5 opacity-80" />
        </button>

        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => {
            setFocused(true);
            setEngineOpen(false);
          }}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && navItems.length > 0) {
              e.preventDefault();
              setFocused(true);
              setActiveIdx((i) => (i + 1) % navItems.length);
            } else if (e.key === 'ArrowUp' && navItems.length > 0) {
              e.preventDefault();
              setFocused(true);
              setActiveIdx((i) => (i <= 0 ? navItems.length - 1 : i - 1));
            } else if (e.key === 'Escape') {
              setFocused(false);
              setActiveIdx(-1);
              inputRef.current?.blur();
            }
          }}
          placeholder={engine.placeholder}
          aria-label="搜索关键词或站内作品"
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-white placeholder:text-zinc-300/80 focus:outline-none"
        />

        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label="清空搜索词"
            className="inline-flex size-7 items-center justify-center rounded-full text-zinc-200 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <X className="size-3.5" />
          </button>
        )}

        <button
          type="submit"
          aria-label="执行搜索"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          <Search className="size-4" />
        </button>
      </form>

      {/* 搜索引擎切换面板 */}
      {engineOpen && (
        <div className="portal-glass-panel absolute left-0 right-0 top-14 z-30 rounded-2xl p-2 shadow-2xl">
          <div className="mb-1.5 px-2 text-[11px] font-medium text-zinc-400">选择搜索引擎</div>
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {SEARCH_ENGINES.map((item) => {
              const active = item.id === engine.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedEngineId(item.id);
                    setEngineOpen(false);
                    inputRef.current?.focus();
                  }}
                  className={`rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                    active
                      ? 'bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/50'
                      : 'text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  {item.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 站内作品即时匹配 + 搜索联想 / 历史 */}
      {showDropdown && (
        <div className="portal-glass-panel absolute left-0 right-0 top-14 z-30 overflow-hidden rounded-2xl shadow-2xl">
          {(matchedSites.length > 0 || matchedSoftware.length > 0) && (
            <div className="border-b border-white/10 p-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                站内匹配作品与软件 ({matchedSites.length + matchedSoftware.length})
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {matchedSoftware.map((app, i) => {
                  const Icon = resolveLucideIcon(app.iconValue);
                  const isSelected = activeIdx === swOffset + i;
                  return (
                    <button
                      key={`sw-${app.id}`}
                      type="button"
                      onClick={() => {
                        onSelectSoftware(app);
                        setFocused(false);
                      }}
                      className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        isSelected ? 'bg-white/20 ring-1 ring-emerald-400/50' : 'hover:bg-white/15'
                      }`}
                    >
                      <span
                        className="flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold text-white"
                        style={{
                          backgroundColor:
                            app.iconType === 'image'
                              ? 'rgba(255,255,255,0.12)'
                              : app.iconBg || pickFallbackColor(app.name),
                        }}
                      >
                        {app.iconType === 'image' && app.iconValue ? (
                          <img src={app.iconValue} alt="" className="size-5 rounded object-contain" />
                        ) : app.iconType === 'lucide' ? (
                          <Icon className="size-4" />
                        ) : (
                          app.iconValue || app.name.slice(0, 1)
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-100">
                        {app.name}
                      </span>
                      <span className="shrink-0 rounded bg-emerald-500/25 px-1 text-[9px] text-emerald-200">
                        软件
                      </span>
                    </button>
                  );
                })}
                {matchedSites.map((site, i) => {
                  const Icon = resolveLucideIcon(site.iconValue);
                  const isSelected = activeIdx === siteOffset + i;
                  return (
                    <button
                      key={site.id}
                      type="button"
                      onClick={() => {
                        onOpenSite(site);
                        setFocused(false);
                      }}
                      className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        isSelected ? 'bg-white/20 ring-1 ring-emerald-400/50' : 'hover:bg-white/15'
                      }`}
                    >
                      <span
                        className="flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-semibold text-white"
                        style={{
                          backgroundColor:
                            site.iconType === 'image'
                              ? 'rgba(255,255,255,0.12)'
                              : site.iconBg || pickFallbackColor(site.title),
                        }}
                      >
                        {site.iconType === 'image' && site.iconValue ? (
                          <img src={site.iconValue} alt="" className="size-5 rounded object-contain" />
                        ) : site.iconType === 'lucide' ? (
                          <Icon className="size-4" />
                        ) : (
                          site.iconValue || site.title.slice(0, 1)
                        )}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-zinc-100">
                        {site.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {suggestions.length > 0 && (
            <ul className="py-1.5">
              {suggestions.map((text, idx) => (
                <li key={text}>
                  <button
                    type="button"
                    onClick={() => runSearch(text)}
                    className={`flex w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm transition-colors ${
                      suggestOffset + idx === activeIdx
                        ? 'bg-white/15 text-white'
                        : 'text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Search className="size-3.5 shrink-0 text-zinc-400" />
                      <span className="truncate">{text}</span>
                    </span>
                    <CornerDownLeft className="size-3 shrink-0 text-zinc-500" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          {!query.trim() && searchHistory.length > 0 && (
            <div className="p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  最近搜索（仅本地）
                </span>
                <button
                  type="button"
                  onClick={clearSearchHistory}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
                >
                  <Trash2 className="size-3" />
                  清空
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {searchHistory.map((item, idx) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => runSearch(item)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-zinc-200 transition-colors ${
                      activeIdx === idx
                        ? 'bg-white/25 ring-1 ring-emerald-400/50'
                        : 'bg-white/10 hover:bg-white/20'
                    }`}
                  >
                    <Clock className="size-3 text-zinc-400" />
                    {item}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
