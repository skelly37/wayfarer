import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import { t } from "../../i18n";
import type { UserPreferences } from "../../utils/format";
import { formatElevationMeters } from "../../utils/format";
import type { HrZone } from "../../utils/heartRate";
import type { TimedTrackPoint } from "./helpers";
import { downsample, zoneIndex } from "./helpers";

type LayerKind = "hybrid" | "topo" | "satellite";
type ColorBy = "hr" | "elev";

const TOPO_MAX_ZOOM = 17;
const DEFAULT_MAX_ZOOM = 18;

function elevationColor(altitude: number, min: number, max: number): string {
  const ratio = max > min ? (altitude - min) / (max - min) : 0.5;
  const hue = Math.round(120 - ratio * 120); // green -> red
  return `hsl(${hue}, 75%, 45%)`;
}

interface Props {
  points: TimedTrackPoint[];
  zones: HrZone[];
  highlightedZone?: string | null;
  maxElevationIndex: number | null;
  hoverIndex: number | null;
  onHover: (index: number | null) => void;
  prefs: UserPreferences;
}

function MapController({ layer }: { layer: LayerKind }) {
  const map = useMap();
  const savedZoomRef = useRef<number | null>(null);
  const prevLayerRef = useRef<LayerKind>(layer);

  useEffect(() => {
    const container = map.getContainer();
    const resizeObserver = new ResizeObserver(() => map.invalidateSize());
    resizeObserver.observe(container);
    return () => {
      resizeObserver.disconnect();
    };
  }, [map]);

  useEffect(() => {
    const onZoomEnd = () => {
      if (layer === "topo" && map.getZoom() < TOPO_MAX_ZOOM) {
        savedZoomRef.current = null;
      }
    };
    map.on("zoomend", onZoomEnd);
    return () => {
      map.off("zoomend", onZoomEnd);
    };
  }, [map, layer]);

  useEffect(() => {
    const prev = prevLayerRef.current;
    if (prev !== "topo" && layer === "topo") {
      if (map.getZoom() > TOPO_MAX_ZOOM) {
        savedZoomRef.current = map.getZoom();
        map.setZoom(TOPO_MAX_ZOOM, { animate: false });
      }
      map.setMaxZoom(TOPO_MAX_ZOOM);
    } else if (prev === "topo" && layer !== "topo") {
      map.setMaxZoom(DEFAULT_MAX_ZOOM);
      if (savedZoomRef.current != null) {
        map.setZoom(savedZoomRef.current, { animate: false });
        savedZoomRef.current = null;
      }
    }
    prevLayerRef.current = layer;
  }, [layer, map]);

  return null;
}

type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function getFullscreenElement(): Element | null {
  return document.fullscreenElement ?? (document as FullscreenDocument).webkitFullscreenElement ?? null;
}

export function ActivityMap({ points, zones, highlightedZone, maxElevationIndex, hoverIndex, onHover, prefs }: Props) {
  const [layer, setLayer] = useState<LayerKind>("hybrid");
  const [colorBy, setColorBy] = useState<ColorBy>("hr");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(getFullscreenElement() === cardRef.current);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !getFullscreenElement()) setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen]);

  const toggleFullscreen = async () => {
    const cardElement = cardRef.current as FullscreenElement | null;
    if (!cardElement) return;
    if (getFullscreenElement() === cardElement) {
      const doc = document as FullscreenDocument;
      if (doc.exitFullscreen) {
        await doc.exitFullscreen().catch(() => {});
      } else {
        await doc.webkitExitFullscreen?.();
      }
      return;
    }
    if (isFullscreen) {
      setIsFullscreen(false);
      return;
    }
    try {
      if (cardElement.requestFullscreen) {
        await cardElement.requestFullscreen();
      } else if (cardElement.webkitRequestFullscreen) {
        await cardElement.webkitRequestFullscreen();
      } else {
        setIsFullscreen(true);
      }
    } catch {
      setIsFullscreen(true);
    }
  };

  const gpsPoints = useMemo(
    () =>
      points
        .map((point, originalIndex) => ({ point, originalIndex }))
        .filter(({ point }) => point.latitude !== 0 || point.longitude !== 0),
    [points],
  );
  const sampled = useMemo(() => downsample(gpsPoints, 500), [gpsPoints]);

  const segments = useMemo(() => {
    if (sampled.length < 2) return [];
    const altitudes = sampled.map((sample) => sample.item.point.altitude);
    const minAlt = Math.min(...altitudes);
    const maxAlt = Math.max(...altitudes);
    const result: { positions: [number, number][]; color: string; opacity: number; weight: number; idx: number }[] = [];
    for (let index = 0; index < sampled.length - 1; index++) {
      const startSample = sampled[index].item;
      const endSample = sampled[index + 1].item;
      let color = "#4285f4";
      let zoneKey: string | null = null;
      if (zones.length > 0 && startSample.point.heartRate > 0) {
        const zone = zones[zoneIndex(startSample.point.heartRate, zones)];
        zoneKey = zone.type;
        if (colorBy === "hr") color = zone.color;
      }
      if (colorBy === "elev") {
        color = elevationColor(startSample.point.altitude, minAlt, maxAlt);
      }
      const dimmed = highlightedZone != null && zoneKey !== highlightedZone;
      const focused = highlightedZone != null && zoneKey === highlightedZone;
      result.push({
        positions: [
          [startSample.point.latitude, startSample.point.longitude],
          [endSample.point.latitude, endSample.point.longitude],
        ],
        color: focused ? zones.find((zone) => zone.type === highlightedZone)?.color ?? color : color,
        opacity: dimmed ? 0.25 : 1,
        weight: focused ? 6 : 4,
        idx: startSample.originalIndex,
      });
    }
    return result;
  }, [sampled, colorBy, zones, highlightedZone]);

  if (!gpsPoints.length) return null;

  const bounds = L.latLngBounds(gpsPoints.map(({ point }) => [point.latitude, point.longitude] as [number, number]));
  const start = gpsPoints[0].point;
  const finish = gpsPoints[gpsPoints.length - 1].point;
  const maxElevationPoint = maxElevationIndex != null && points[maxElevationIndex] ? points[maxElevationIndex] : null;
  const hoverPoint = hoverIndex != null && points[hoverIndex] ? points[hoverIndex] : null;

  return (
    <section ref={cardRef} className={`activity-card activity-map-card${isFullscreen ? " is-fullscreen" : ""}`}>
      <div className="activity-map-bar">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(["hybrid", "topo", "satellite"] as LayerKind[]).map((layerOption) => (
            <button key={layerOption} className={`btn${layer === layerOption ? " primary" : ""}`} onClick={() => setLayer(layerOption)}>
              {t(`activity.map.layers.${layerOption}`)}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <span className="muted">{t("activity.map.color_by.label")}:</span>
          <button className={`btn${colorBy === "hr" ? " primary" : ""}`} onClick={() => setColorBy("hr")}>
            {t("activity.map.color_by.hr_zone")}
          </button>
          <button className={`btn${colorBy === "elev" ? " primary" : ""}`} onClick={() => setColorBy("elev")}>
            {t("activity.map.color_by.elevation")}
          </button>
        </div>
      </div>

      <div className="activity-map-container">
        <button
          type="button"
          className="activity-map-fullscreen-btn"
          aria-label={t(isFullscreen ? "activity.map.fullscreen_exit" : "activity.map.fullscreen_enter")}
          title={t(isFullscreen ? "activity.map.fullscreen_exit" : "activity.map.fullscreen_enter")}
          onClick={(event) => {
            event.stopPropagation();
            void toggleFullscreen();
          }}
          onMouseDown={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {isFullscreen ? (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />
            </svg>
          )}
        </button>
        <MapContainer bounds={bounds} boundsOptions={{ padding: [20, 20] }} maxZoom={DEFAULT_MAX_ZOOM} style={{ height: "100%", width: "100%" }}>
          <MapController layer={layer} />
          {layer === "topo" ? (
            <TileLayer
              key="topo"
              url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"
              attribution="OpenTopoMap"
              maxZoom={TOPO_MAX_ZOOM}
              maxNativeZoom={TOPO_MAX_ZOOM}
            />
          ) : (
            <>
              <TileLayer
                key="esri-imagery"
                url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
                attribution="Esri"
                maxZoom={DEFAULT_MAX_ZOOM}
              />
              {layer === "hybrid" && (
                <TileLayer
                  key="esri-ref"
                  url="https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"
                  maxZoom={DEFAULT_MAX_ZOOM}
                />
              )}
            </>
          )}

          {segments.map((segment, index) => (
            <Polyline
              key={index}
              positions={segment.positions}
              pathOptions={{ color: segment.color, weight: segment.weight, opacity: segment.opacity }}
              eventHandlers={{
                mouseover: () => onHover(segment.idx),
                mouseout: () => onHover(null),
              }}
            />
          ))}

          <CircleMarker center={[start.latitude, start.longitude]} radius={6} pathOptions={{ color: "#fff", fillColor: "#34a853", fillOpacity: 1 }}>
            <Popup>{t("activity.map.markers.start")}</Popup>
          </CircleMarker>
          <CircleMarker center={[finish.latitude, finish.longitude]} radius={6} pathOptions={{ color: "#fff", fillColor: "#ea4335", fillOpacity: 1 }}>
            <Popup>{t("activity.map.markers.finish")}</Popup>
          </CircleMarker>
          {maxElevationPoint && (maxElevationPoint.latitude !== 0 || maxElevationPoint.longitude !== 0) && (
            <CircleMarker
              center={[maxElevationPoint.latitude, maxElevationPoint.longitude]}
              radius={6}
              pathOptions={{ color: "#fff", fillColor: "#fbbc04", fillOpacity: 1 }}
            >
              <Popup>{t("activity.map.markers.max_elevation", { alt: formatElevationMeters(maxElevationPoint.altitude, prefs) })}</Popup>
            </CircleMarker>
          )}
          {hoverPoint && (hoverPoint.latitude !== 0 || hoverPoint.longitude !== 0) && (
            <CircleMarker
              center={[hoverPoint.latitude, hoverPoint.longitude]}
              radius={8}
              pathOptions={{ color: "#fff", fillColor: "#4285f4", fillOpacity: 1, weight: 2 }}
            />
          )}
        </MapContainer>
      </div>
    </section>
  );
}
