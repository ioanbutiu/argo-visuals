import type { MeasurementPoint, ProfileData } from './types.ts';

const API_BASE = 'https://argovis-api.colorado.edu';

export async function fetchProfileData(profileId: string): Promise<ProfileData> {
  const params = new URLSearchParams({ data: 'all', id: profileId });
  const url = `${API_BASE}/argo?${params}`;
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Argovis API error: ${response.status} ${response.statusText}`);
  }

  const profiles = await response.json();
  const profile = profiles[0];

  if (!profile) {
    throw new Error(`No profile found for ID: ${profileId}`);
  }

  console.log('Raw API response:', profile);
  console.log('Available fields:', profile.data_info[0]);
  console.log('Field units:', profile.data_info[1]);
  console.log('Total depth levels:', profile.data[0].length);

  // data_info[0] contains field names
  const fieldNames: string[] = profile.data_info[0];
  const pressureIdx = fieldNames.indexOf('pressure');
  const tempIdx = fieldNames.indexOf('temperature');
  const salinityIdx = fieldNames.indexOf('salinity');

  if (pressureIdx === -1 || tempIdx === -1 || salinityIdx === -1) {
    throw new Error(
      `Required fields not found in profile. Available: ${fieldNames.join(', ')}`,
    );
  }

  // data is transposed: data[fieldIndex][depthLevel]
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

  // Sort by pressure ascending (shallowest first)
  measurements.sort((a, b) => a.pressure - b.pressure);

  if (measurements.length === 0) {
    throw new Error('Profile has no valid measurement points');
  }

  // geolocation is GeoJSON Point: { type: "Point", coordinates: [lon, lat] }
  const [lon, lat] = profile.geolocation.coordinates as [number, number];
  const timestamp: string = profile.timestamp;

  return {
    id: profileId,
    measurements,
    maxPressure: measurements[measurements.length - 1].pressure,
    minPressure: measurements[0].pressure,
    lon,
    lat,
    timestamp,
  };
}
