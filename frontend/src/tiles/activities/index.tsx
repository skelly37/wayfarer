import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ActivityListItem } from "../../api/types";
import { t } from "../../i18n";
import { fmtDate, fmtDuration, fmtTime } from "../../utils/format";
import { Delta, Empty, Shell, Stat, sum, usePrefs } from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";

const BADGE_ICON: Record<ActivityListItem["kind"], string> = {
  gps: "📍",
  training: "🏋️",
  activity: "⌚",
};

function countByType(items: ActivityListItem[]): { name: string; count: number }[] {
  const map = new Map<string, number>();
  for (const it of items) {
    map.set(it.name, (map.get(it.name) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

function TypeFilterBar({
  counts,
  active,
  onToggle,
}: {
  counts: { name: string; count: number }[];
  active: string | null;
  onToggle: (name: string) => void;
}) {
  if (!counts.length) return null;
  return (
    <div className="tl-act-filters">
      {counts.map((c) => (
        <button
          key={c.name}
          type="button"
          className={`tl-act-chip${active === c.name ? " active" : ""}`}
          onClick={(e) => {
            e.stopPropagation();
            onToggle(c.name);
          }}
        >
          {c.name} <span className="cnt">[{c.count}]</span>
        </button>
      ))}
    </div>
  );
}

function ActivityList({ items, showDate = true }: { items: ActivityListItem[]; showDate?: boolean }) {
  const p = usePrefs();
  const navigate = useNavigate();

  if (!items.length) return <Empty />;
  return (
    <ul className="tl-acts">
      {items.map((it) => (
        <li
          key={it.id}
          className="tl-act"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/activities/${encodeURIComponent(it.id)}`);
          }}
        >
          <span className="nm">{it.name}</span>
          {showDate && <span className="dt">{fmtDate(it.startTime, p)}</span>}
          <span className="tm">{fmtTime(it.startTime, p)}</span>
          <span className="du">{fmtDuration(it.durationSec)}</span>
          <span className={`tl-badge ${it.kind}`}>
            {BADGE_ICON[it.kind]} {t(`tiles.activities.kind.${it.kind}`)}
          </span>
          <span className="go">→</span>
        </li>
      ))}
    </ul>
  );
}

const totalDurationSec = (items: ActivityListItem[]): number | null => {
  const durs = items.map((a) => a.durationSec).filter((d): d is number => d != null && d > 0);
  return durs.length > 0 ? sum(durs) : null;
};

function Tile({ size, data, onOpen }: TileProps) {
  const [activeType, setActiveType] = useState<string | null>(null);
  const title = t("tiles.activities.title");
  const items = data.activities ?? [];
  const typeCounts = useMemo(() => countByType(items), [items]);
  const active = activeType && typeCounts.some((c) => c.name === activeType) ? activeType : null;
  const shownItems = active && data.mode === "summaries" && size === "2x2" ? items.filter((it) => it.name === active) : items;
  const shownTotalSec = totalDurationSec(shownItems);

  if (size === "1x1") {
    const prevSec = data.mode === "summaries" ? totalDurationSec(data.prevActivities ?? []) : null;
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tl-big">{t("tiles.activities.count", { count: items.length })}</div>
        <div className="tl-sub">{fmtDuration(shownTotalSec)}</div>
        {data.mode === "summaries" && <Delta cur={items.length} prev={data.prevActivities.length || null} />}
        {data.mode === "summaries" && shownTotalSec != null && prevSec != null && (
          <div className="tl-sub"><Delta cur={shownTotalSec} prev={prevSec} /></div>
        )}
      </Shell>
    );
  }

  return (
    <Shell title={title} size={size} onClick={onOpen}>
      {data.mode === "summaries" && (
        <div className="tl-sub" style={{ display: "flex", gap: 12 }}>
          <span>{t("tiles.activities.count", { count: shownItems.length })}</span>
          {shownTotalSec != null && <span>{fmtDuration(shownTotalSec)}</span>}
        </div>
      )}
      {data.mode === "summaries" && size === "2x2" && (
        <TypeFilterBar
          counts={typeCounts}
          active={active}
          onToggle={(name) => setActiveType((prev) => (prev === name ? null : name))}
        />
      )}
      <ActivityList items={shownItems} showDate={data.mode === "summaries"} />
    </Shell>
  );
}

function Modal({ data }: ModalContentProps) {
  const [activeType, setActiveType] = useState<string | null>(null);
  const items = data.activities ?? [];
  const typeCounts = useMemo(() => countByType(items), [items]);
  const active = activeType && typeCounts.some((c) => c.name === activeType) ? activeType : null;
  const shownItems = active && data.mode === "summaries" ? items.filter((it) => it.name === active) : items;
  const shownPrevItems =
    data.mode === "summaries"
      ? active
        ? data.prevActivities.filter((it) => it.name === active)
        : data.prevActivities
      : [];
  const totalSec = totalDurationSec(shownItems);
  const prevCount = data.mode === "summaries" ? shownPrevItems.length || null : null;
  const prevSec = data.mode === "summaries" ? totalDurationSec(shownPrevItems) : null;

  return (
    <div className="tl-modal">
      <div className="tl-stats">
        <Stat label={t("tiles.activities.total_activities")} value={shownItems.length} />
        <Stat label={t("tiles.activities.total_duration")} value={fmtDuration(totalSec)} />
        {data.mode === "summaries" && prevCount != null && (
          <Stat label={t("tiles.common.delta_vs_previous")} value={<Delta cur={shownItems.length} prev={prevCount} />} />
        )}
        {data.mode === "summaries" && totalSec != null && prevSec != null && (
          <Stat label={`${t("tiles.activities.total_duration")} (${t("tiles.common.delta_vs_previous")})`} value={<Delta cur={totalSec} prev={prevSec} />} />
        )}
      </div>
      {data.mode === "summaries" && (
        <div style={{ marginBottom: 8 }}>
          <TypeFilterBar
            counts={typeCounts}
            active={active}
            onToggle={(name) => setActiveType((prev) => (prev === name ? null : name))}
          />
        </div>
      )}
      <ActivityList items={shownItems} showDate={data.mode === "summaries"} />
    </div>
  );
}

const def: TileDefinition = {
  id: "activities",
  titleKey: "tiles.activities.title",
  sizes: ["1x1", "2x1", "2x2"],
  Tile,
  Modal,
};

export default def;
