export interface SearchEngine {
  id: string;
  name: string;
  shortLabel: string;
  placeholder: string;
  buildUrl: (query: string) => string;
  suggestEngine?: 'bing' | 'baidu' | 'google';
}

export const SEARCH_ENGINES: SearchEngine[] = [
  {
    id: 'bing',
    name: '必应搜索',
    shortLabel: '必应',
    placeholder: '在必应搜索，或直接输入作品名称...',
    buildUrl: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
    suggestEngine: 'bing',
  },
  {
    id: 'google',
    name: 'Google',
    shortLabel: 'Google',
    placeholder: '在 Google 搜索，或输入作品关键词...',
    buildUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
    suggestEngine: 'google',
  },
  {
    id: 'baidu',
    name: '百度搜索',
    shortLabel: '百度',
    placeholder: '在百度搜索，或输入作品关键词...',
    buildUrl: (q) => `https://www.baidu.com/s?wd=${encodeURIComponent(q)}`,
    suggestEngine: 'baidu',
  },
  {
    id: 'github',
    name: 'GitHub',
    shortLabel: 'GitHub',
    placeholder: '搜索 GitHub 仓库与代码...',
    buildUrl: (q) => `https://github.com/search?q=${encodeURIComponent(q)}`,
    suggestEngine: 'bing',
  },
  {
    id: 'crates',
    name: 'Crates.io',
    shortLabel: 'Crates',
    placeholder: '搜索 Rust Crate...',
    buildUrl: (q) => `https://crates.io/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'bilibili',
    name: '哔哩哔哩',
    shortLabel: 'B站',
    placeholder: '搜索哔哩哔哩视频...',
    buildUrl: (q) => `https://search.bilibili.com/all?keyword=${encodeURIComponent(q)}`,
    suggestEngine: 'baidu',
  },
  {
    id: 'kaifa',
    name: '开发者搜索',
    shortLabel: '开发者',
    placeholder: '在开发者搜索查找技术文档...',
    buildUrl: (q) => `https://kaifa.baidu.com/searchPage?wd=${encodeURIComponent(q)}`,
    suggestEngine: 'baidu',
  },
];

export function getSearchEngine(id: string): SearchEngine {
  return SEARCH_ENGINES.find((e) => e.id === id) ?? SEARCH_ENGINES[0];
}
