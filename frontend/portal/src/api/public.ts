import type { ApiResponse, BootstrapData } from '@/types/portal';

export async function fetchBootstrap(): Promise<BootstrapData> {
  const res = await fetch('/api/public/bootstrap');
  if (!res.ok) {
    throw new Error(`加载站点数据失败 (${res.status})`);
  }
  const json = (await res.json()) as ApiResponse<BootstrapData>;
  if (json.code !== 0) {
    throw new Error(json.message || '加载站点数据失败');
  }
  return json.data;
}

export async function fetchSearchSuggestions(
  engine: string,
  q: string,
  signal?: AbortSignal,
): Promise<string[]> {
  const params = new URLSearchParams({ engine, q });
  const res = await fetch(`/api/public/suggest?${params.toString()}`, { signal });
  if (!res.ok) return [];
  const json = (await res.json()) as ApiResponse<string[]>;
  return json.code === 0 && Array.isArray(json.data) ? json.data : [];
}

export async function activity(kind: 'view' | 'open' | 'broken', id = 0) {
  const response = await fetch(`/api/public/activity/${kind}/${id}`, { method: 'POST', keepalive: true });
  if (!response.ok) throw new Error('提交失败');
}
