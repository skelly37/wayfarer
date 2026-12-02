import { useEffect, useMemo, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, useMap } from "react-leaflet";
import { t } from "../../i18n";
import type { Prefs } from "../../utils/format";
import { fmtElevationM } from "../../utils/format";
import type { Pt, Zone } from "./helpers";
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
  zones: Zone[];
  hlZone?: string | null;
  maxElevIdx: number | null;
  hoverIdx: number | null;
  onHover: (idx: number | null) => void;
  prefs: Prefs;
}

function MapController({
  layer,
  mapRef,
  savedMaxZoomRef,
  savedZoomRef,
  prevLayerRef,
}: {
  layer: LayerKind;
  mapRef: MutableRefObject<L.Map | null>;
  savedMaxZoomRef: MutableRefObject<number>;
  savedZoomRef: MutableRefObject<number | null>;
  prevLayerRef: MutableRefObject<LayerKind>;
}) {
  const map = useMap();

  useEffect(() => {
    mapRef.current = map;
    const el = map.getContainer();
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el);
    return () => {
      ro.disconnect();
      mapRef.current = null;
    };
  }, [map, mapRef]);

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
  }, [map, layer, savedZoomRef]);

  useEffect(() => {
    if (prevLayerRef.current === "topo" && layer !== "topo") {
      map.setMaxZoom(savedMaxZoomRef.current);
      if (savedZoomRef.current != null) {
        map.setZoom(savedZoomRef.current, { animate: false });
        savedZoomRef.current = null;
      }
    }
    prevLayerRef.current = layer;
  }, [layer, map, savedMaxZoomRef, savedZoomRef, prevLayerRef]);

  return null;
}

export function ActivityMap({ pts, zones, hlZone, maxElevIdx, hoverIdx, onHover, prefs }: Props) {
  const [layer, setLayer] = useState<LayerKind>("hybrid");
  const [colorBy, setColorBy] = useState<ColorBy>("hr");
  const mapRef = useRef<L.Map | null>(null);
  const savedMaxZoomRef = useRef<number>(DEFAULT_MAX_ZOOM);
  const savedZoomRef = useRef<number | null>(null);
  const prevLayerRef = useRef<LayerKind>(layer);

  const handleLayerChange = (next: LayerKind) => {
    if (next === layer) return;
    if (next === "topo" && mapRef.current) {
      const m = mapRef.current;
      savedMaxZoomRef.current = m.getMaxZoom() || DEFAULT_MAX_ZOOM;
      if (m.getZoom() > TOPO_MAX_ZOOM) {
        savedZoomRef.current = m.getZoom();
        m.setZoom(TOPO_MAX_ZOOM, { animate: false });
      }
      m.setMaxZoom(TOPO_MAX_ZOOM);
    }
    setLayer(next);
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
        zKey = z.key;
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
        color: focused ? zones.find((z) => z.key === hlZone)?.color ?? color : color,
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
    <section className="act-card act-map-card">
      <div className="act-map-bar">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(["hybrid", "topo", "satellite"] as LayerKind[]).map((k) => (
            <button key={k} className={`btn${layer === k ? " primary" : ""}`} onClick={() => handleLayerChange(k)}>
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
        <MapContainer bounds={bounds} boundsOptions={{ padding: [20, 20] }} style={{ height: "100%", width: "100%" }}>
          <MapController
            layer={layer}
            mapRef={mapRef}
            savedMaxZoomRef={savedMaxZoomRef}
            savedZoomRef={savedZoomRef}
            prevLayerRef={prevLayerRef}
          />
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
