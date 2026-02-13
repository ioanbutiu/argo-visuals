import type { MeasurementPoint } from '../profile/types.ts';

const API_BASE = 'https://argovis-api.colorado.edu';

export interface CycleData {
  id: string;
  cycleNumber: number;
  timestamp: string;
  lon: number;
  lat: number;
  measurements: MeasurementPoint[];
  maxPressure: number;
}

export interface FloatData {
  platform: string;
  cycles: CycleData[];
  maxPressure: number;
}

export async function fetchFloatData(platform: string): Promise<FloatData> {
  const params = new URLSearchParams({ data: 'all', platform });
  const url = `${API_BASE}/argo?${params}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Argovis API error: ${response.status} ${response.statusText}`);
  }

  const profiles = await response.json();

  if (!profiles || profiles.length === 0) {
    throw new Error(`No profiles found for platform: ${platform}`);
  }

  const cycles: CycleData[] = [];

  for (const profile of profiles) {
    const fieldNames: string[] = profile.data_info[0];
    const pressureIdx = fieldNames.indexOf('pressure');
    const tempIdx = fieldNames.indexOf('temperature');
    const salinityIdx = fieldNames.indexOf('salinity');

    if (pressureIdx === -1 || tempIdx === -1 || salinityIdx === -1) {
      continue;
    }

    const pressures: (number | null)[] = profile.data[pressureIdx];
    const temperatures: (number | null)[] = profile.data[tempIdx];
    const salinities: (number | null)[] = profile.data[salinityIdx];

    const measurements: MeasurementPoint[] = [];
    for (let i = 0; i < pressures.length; i++) {
      const p = pressures[i];
      const t = temperatures[i];
      const s = salinities[i];
      if (p !== null && t !== null && s !== null) {
        measurements.push({ pressure: p, temperature: t, salinity: s });
      }
    }

    if (measurements.length === 0) continue;

    measurements.sort((a, b) => a.pressure - b.pressure);

    const [lon, lat] = profile.geolocation.coordinates as [number, number];

    cycles.push({
      id: profile._id as string,
      cycleNumber: profile.cycle_number as number,
      timestamp: profile.timestamp as string,
      lon,
      lat,
      measurements,
      maxPressure: measurements[measurements.length - 1].pressure,
    });
  }

  if (cycles.length === 0) {
    throw new Error(`No valid cycles found for platform: ${platform}`);
  }

  // Sort by timestamp ascending
  cycles.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const maxPressure = Math.max(...cycles.map((c) => c.maxPressure));

  return { platform, cycles, maxPressure };
}
