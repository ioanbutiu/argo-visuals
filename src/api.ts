import type { ArgoFloat } from './types.ts';

const API_BASE = 'https://argovis-api.colorado.edu';

export async function fetchRecentFloats(days: number = 10): Promise<ArgoFloat[]> {
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000);

  const params = new URLSearchParams({
    compression: 'minimal',
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
  });

  const url = `${API_BASE}/argo?${params}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Argovis API error: ${response.status} ${response.statusText}`);
  }

  const data: unknown[][] = await response.json();

  return data.map((row) => ({
    id: row[0] as string,
    lon: row[1] as number,
    lat: row[2] as number,
    timestamp: row[3] as string,
    sources: row[4] as string[],
    platformId: (row[5] as string[])[0] ?? '',
  }));
}
