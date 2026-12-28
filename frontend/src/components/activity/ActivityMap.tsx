import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import { t } from "../../i18n";
import type { Prefs } from "../../utils/format";
import { fmtElevationM } from "../../utils/format";
import type { HrZone } from "../../utils/heartRate";
import type { Pt } from "./helpers";
import { downsample, zoneIndex } from "./helpers";

type LayerKind = "hybrid" | "topo" | "satellite";
type ColorBy = "hr" | "elev";

const TOPO_MAX_ZOOM = 17;
const DEFAULT_MAX_ZOOM = 18;

function elevColor(alt: number, min: number, max: number): string {
  const ratio = max > min ? (alt - min) / (max - min) : 0.5;
  const hue = Math.round(120 - ratio * 120); // green -> red
  return `hsl(${hue}, 75%, 45%)`;
}

interface Props {
  pts: Pt[];
  zones: HrZone[];
  hlZone?: string | null;
  maxElevIdx: number | null;
  hoverIdx: number | null;
  onHover: (idx: number | null) => void;
  prefs: Prefs;
}

function MapController({ layer }: { layer: LayerKind }) {
  const map = useMap();
  const savedZoomRef = useRef<number | null>(null);
  const prevLayerRef = useRef<LayerKind>(layer);

  useEffect(() => {
    const el = map.getContainer();
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);
    return () => {
      ro.disconnect();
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

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

function getFullscreenEl(): Element | null {
  return document.fullscreenElement ?? (document as FsDoc).webkitFullscreenElement ?? null;
}

export function ActivityMap({ pts, zones, hlZone, maxElevIdx, hoverIdx, onHover, prefs }: Props) {
  const [layer, setLayer] = useState<LayerKind>("hybrid");
  const [colorBy, setColorBy] = useState<ColorBy>("hr");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const cardRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(getFullscreenEl() === cardRef.current);
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !getFullscreenEl()) setIsFullscreen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFullscreen]);

  const toggleFullscreen = async () => {
    const el = cardRef.current as FsEl | null;
    if (!el) return;
    if (getFullscreenEl() === el) {
      const doc = document as FsDoc;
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
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else {
        setIsFullscreen(true);
      }
    } catch {
      setIsFullscreen(true);
    }
  };

  const gpsPts = useMemo(
    () =>
      pts
        .map((pt, origIdx) => ({ pt, origIdx }))
        .filter(({ pt }) => pt.latitude !== 0 || pt.longitude !== 0),
    [pts],
  );
  const sampled = useMemo(() => downsample(gpsPts, 500), [gpsPts]);

  const segments = useMemo(() => {
    if (sampled.length < 2) return [];
    const alts = sampled.map((s) => s.item.pt.altitude);
    const minAlt = Math.min(...alts);
    const maxAlt = Math.max(...alts);
    const out: { positions: [number, number][]; color: string; opacity: number; weight: number; idx: number }[] = [];
    for (let i = 0; i < sampled.length - 1; i++) {
      const a = sampled[i].item;
      const b = sampled[i + 1].item;
      let color = "#4285f4";
      let zKey: string | null = null;
      if (zones.length > 0 && a.pt.hr > 0) {
        const z = zones[zoneIndex(a.pt.hr, zones)];
        zKey = z.type;
        if (colorBy === "hr") color = z.color;
      }
      if (colorBy === "elev") {
        color = elevColor(a.pt.altitude, minAlt, maxAlt);
      }
      const dimmed = hlZone != null && zKey !== hlZone;
      const focused = hlZone != null && zKey === hlZone;
      out.push({
        positions: [
          [a.pt.latitude, a.pt.longitude],
          [b.pt.latitude, b.pt.longitude],
        ],
        color: focused ? zones.find((z) => z.type === hlZone)?.color ?? color : color,
        opacity: dimmed ? 0.25 : 1,
        weight: focused ? 6 : 4,
        idx: a.origIdx,
      });
    }
    return out;
  }, [sampled, colorBy, zones, hlZone]);

  if (!gpsPts.length) return null;

  const bounds = L.latLngBounds(gpsPts.map(({ pt }) => [pt.latitude, pt.longitude] as [number, number]));
  const start = gpsPts[0].pt;
  const finish = gpsPts[gpsPts.length - 1].pt;
  const maxPt = maxElevIdx != null && pts[maxElevIdx] ? pts[maxElevIdx] : null;
  const hoverPt = hoverIdx != null && pts[hoverIdx] ? pts[hoverIdx] : null;

  return (
    <section ref={cardRef} className={`act-card act-map-card${isFullscreen ? " is-fullscreen" : ""}`}>
      <div className="act-map-bar">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(["hybrid", "topo", "satellite"] as LayerKind[]).map((k) => (
            <button key={k} className={`btn${layer === k ? " primary" : ""}`} onClick={() => setLayer(k)}>
              {t(`activity.map.layers.${k}`)}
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

      <div className="act-map-wrap">
        <button
          type="button"
          className="act-map-fs"
          aria-label={t(isFullscreen ? "activity.map.fullscreen_exit" : "activity.map.fullscreen_enter")}
          title={t(isFullscreen ? "activity.map.fullscreen_exit" : "activity.map.fullscreen_enter")}
          onClick={(e) => {
            e.stopPropagation();
            void toggleFullscreen();
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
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

          {segments.map((seg, i) => (
            <Polyline
              key={i}
              positions={seg.positions}
              pathOptions={{ color: seg.color, weight: seg.weight, opacity: seg.opacity }}
              eventHandlers={{
                mouseover: () => onHover(seg.idx),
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
          {maxPt && (maxPt.latitude !== 0 || maxPt.longitude !== 0) && (
            <CircleMarker
              center={[maxPt.latitude, maxPt.longitude]}
              radius={6}
              pathOptions={{ color: "#fff", fillColor: "#fbbc04", fillOpacity: 1 }}
            >
              <Popup>{t("activity.map.markers.max_elevation", { alt: fmtElevationM(maxPt.altitude, prefs) })}</Popup>
            </CircleMarker>
          )}
          {hoverPt && (hoverPt.latitude !== 0 || hoverPt.longitude !== 0) && (
            <CircleMarker
              center={[hoverPt.latitude, hoverPt.longitude]}
              radius={8}
              pathOptions={{ color: "#fff", fillColor: "#4285f4", fillOpacity: 1, weight: 2 }}
            />
          )}
        </MapContainer>
      </div>
    </section>
  );
}
