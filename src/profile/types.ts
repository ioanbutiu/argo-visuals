export interface MeasurementPoint {
  pressure: number;
  temperature: number;
  salinity: number;
}

export interface ProfileData {
  id: string;
  measurements: MeasurementPoint[];
  maxPressure: number;
  minPressure: number;
  lon: number;
  lat: number;
  timestamp: string;
}
