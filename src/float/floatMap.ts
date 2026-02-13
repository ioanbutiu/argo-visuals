import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { FloatData } from './floatApi.ts';
import { getCycleHexColor } from './floatRenderer.ts';

// Calypso Deep — deepest point in the Mediterranean (~5,267 m)
const CALYPSO_DEEP: L.LatLngTuple = [36.50, 21.13];

export class FloatMap {
  private map: L.Map;
  private markers: L.Marker[] = [];
  private polyline: L.Polyline | null = null;
  private data: FloatData | null = null;

  constructor(container: HTMLElement) {
    this.map = L.map(container, {
      zoomControl: true,
      attributionControl: false,
      scrollWheelZoom: true,
    });

    L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 18 },
    ).addTo(this.map);

    // Calypso Deep marker (persistent, not cleared on rebuild)
    const calypsoIcon = L.divIcon({
      className: 'calypso-marker',
      html: '<div class="calypso-dot"></div><div class="calypso-label">Calypso Deep<br>5,267 m</div>',
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
    L.marker(CALYPSO_DEEP, { icon: calypsoIcon, interactive: false }).addTo(this.map);
  }

  setData(data: FloatData, highlightCycle: number): void {
    this.data = data;
    this.buildLayers(highlightCycle);

    // Fit bounds only on initial load
    const coords: L.LatLngTuple[] = data.cycles.map((c) => [c.lat, c.lon]);
    if (coords.length > 0) {
      const allPoints = [...coords, CALYPSO_DEEP];
      const bounds = L.latLngBounds(allPoints);
      this.map.fitBounds(bounds, { padding: [20, 20] });
    }
  }

  updateHighlight(highlightCycle: number): void {
    if (!this.data) return;
    this.buildLayers(highlightCycle);
  }

  private buildLayers(highlightCycle: number): void {
    const data = this.data!;
    const total = data.cycles.length;

    // Clear previous cycle layers
    for (const m of this.markers) {
      m.remove();
    }
    this.markers = [];
    if (this.polyline) {
      this.polyline.remove();
      this.polyline = null;
    }

    const coords: L.LatLngExpression[] = data.cycles.map((c) => [c.lat, c.lon]);

    // Polyline connecting all positions
    this.polyline = L.polyline(coords, {
      color: 'rgba(200, 220, 240, 0.4)',
      weight: 1.5,
    }).addTo(this.map);

    // Square markers for each cycle
    for (let i = 0; i < total; i++) {
      const c = data.cycles[i];
      const color = getCycleHexColor(i, total);
      const dimmed = highlightCycle !== -1 && highlightCycle !== i;
      const opacity = dimmed ? 0.3 : 0.9;
      const border = dimmed ? 'transparent' : 'rgba(255,255,255,0.4)';

      const icon = L.divIcon({
        className: 'cycle-marker',
        html: `<div style="width:5px;height:5px;background:${color};opacity:${opacity};border:1px solid ${border};"></div>`,
        iconSize: [5, 5],
        iconAnchor: [2.5, 2.5],
      });

      const marker = L.marker([c.lat, c.lon], { icon, interactive: false }).addTo(this.map);
      this.markers.push(marker);
    }
  }
}
