export interface ArgoFloat {
  id: string;
  lon: number;
  lat: number;
  timestamp: string;
  sources: string[];
  platformId: string;
}

export type ArgoFloatType = 'argo_core' | 'argo_bgc' | 'argo_deep';

export const FLOAT_COLORS: Record<ArgoFloatType, string> = {
  argo_core: '#00e5ff',
  argo_bgc: '#00e676',
  argo_deep: '#ff9100',
};

export function getFloatType(sources: string[]): ArgoFloatType {
  if (sources.includes('argo_deep')) return 'argo_deep';
  if (sources.includes('argo_bgc')) return 'argo_bgc';
  return 'argo_core';
}

export function getFloatColor(sources: string[]): string {
  return FLOAT_COLORS[getFloatType(sources)];
}
