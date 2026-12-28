import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ActivityListItem } from "../../api/types";
import { t } from "../../i18n";
import { formatDate, formatDuration, formatTime } from "../../utils/format";
import { Delta, Empty, Shell, Stat, sum, usePreferences } from "../_shared/common";
import type { ModalContentProps, TileDefinition, TileProps } from "../types";

const BADGE_ICON: Record<ActivityListItem["kind"], string> = {
  gps: "📍",
  training: "🏋️",
  activity: "⌚",
};

function countByType(items: ActivityListItem[]): { name: string; count: number }[] {
  const map = new Map<string, number>();
  for (const item of items) {
    map.set(item.name, (map.get(item.name) ?? 0) + 1);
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
    <div className="tile-activity-filters">
      {counts.map((entry) => (
        <button
          key={entry.name}
          type="button"
          className={`tile-activity-chip${active === entry.name ? " active" : ""}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(entry.name);
          }}
        >
          {entry.name} <span className="tile-activity-chip-count">[{entry.count}]</span>
        </button>
      ))}
    </div>
  );
}

function ActivityList({ items, showDate = true, loading }: { items: ActivityListItem[]; showDate?: boolean; loading?: boolean }) {
  const preferences = usePreferences();
  const navigate = useNavigate();

  if (!items.length) return <Empty loading={loading} />;
  return (
    <ul className="tile-activity-list">
      {items.map((item) => (
        <li
          key={item.id}
          className="tile-activity-item"
          onClick={(event) => {
            event.stopPropagation();
            navigate(`/activities/${encodeURIComponent(item.id)}`);
          }}
        >
          <span className="tile-activity-name">{item.name}</span>
          {showDate && <span className="tile-activity-date">{formatDate(item.startTime, preferences)}</span>}
          <span className="tile-activity-time">{formatTime(item.startTime, preferences)}</span>
          <span className="tile-activity-duration">{formatDuration(item.durationSeconds)}</span>
          <span className={`tile-activity-badge ${item.kind}`}>
            {BADGE_ICON[item.kind]} {t(`tiles.activities.kind.${item.kind}`)}
          </span>
          <span className="tile-activity-arrow">→</span>
        </li>
      ))}
    </ul>
  );
}

const totalDurationSec = (items: ActivityListItem[]): number | null => {
  const durations = items.map((activity) => activity.durationSeconds).filter((duration): duration is number => duration != null && duration > 0);
  return durations.length > 0 ? sum(durations) : null;
};

function Tile({ size, data, onOpen }: TileProps) {
  const [activeType, setActiveType] = useState<string | null>(null);
  const title = t("tiles.activities.title");
  const items = data.activities ?? [];
  const typeCounts = useMemo(() => countByType(items), [items]);
  const active = activeType && typeCounts.some((entry) => entry.name === activeType) ? activeType : null;
  const shownItems = active && data.mode === "summaries" && size === "2x2" ? items.filter((item) => item.name === active) : items;
  const shownTotalDurationSec = totalDurationSec(shownItems);

  if (size === "1x1") {
    const prevDurationSec = data.mode === "summaries" ? totalDurationSec(data.prevActivities ?? []) : null;
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tile-value-primary">{t("tiles.activities.count", { count: items.length })}</div>
        <div className="tile-subtitle">{formatDuration(shownTotalDurationSec)}</div>
        {data.mode === "summaries" && <Delta current={items.length} previous={data.prevActivities.length || null} />}
        {data.mode === "summaries" && shownTotalDurationSec != null && prevDurationSec != null && (
          <div className="tile-subtitle"><Delta current={shownTotalDurationSec} previous={prevDurationSec} /></div>
        )}
      </Shell>
    );
  }

  return (
    <Shell title={title} size={size} onClick={onOpen}>
      {data.mode === "summaries" && (
        <div className="tile-subtitle" style={{ display: "flex", gap: 12 }}>
          <span>{t("tiles.activities.count", { count: shownItems.length })}</span>
          {shownTotalDurationSec != null && <span>{formatDuration(shownTotalDurationSec)}</span>}
        </div>
      )}
      {data.mode === "summaries" && size === "2x2" && (
        <TypeFilterBar
          counts={typeCounts}
          active={active}
          onToggle={(name) => setActiveType((prev) => (prev === name ? null : name))}
        />
      )}
      <ActivityList items={shownItems} showDate={data.mode === "summaries"} loading={data.loading} />
    </Shell>
  );
}

function Modal({ data }: ModalContentProps) {
  const [activeType, setActiveType] = useState<string | null>(null);
  const items = data.activities ?? [];
  const typeCounts = useMemo(() => countByType(items), [items]);
  const active = activeType && typeCounts.some((entry) => entry.name === activeType) ? activeType : null;
  const shownItems = active && data.mode === "summaries" ? items.filter((item) => item.name === active) : items;
  const shownPrevItems =
    data.mode === "summaries"
      ? active
        ? data.prevActivities.filter((item) => item.name === active)
        : data.prevActivities
      : [];
  const totalSec = totalDurationSec(shownItems);
  const prevCount = data.mode === "summaries" ? shownPrevItems.length || null : null;
  const prevSec = data.mode === "summaries" ? totalDurationSec(shownPrevItems) : null;

  return (
    <div className="tile-modal">
      <div className="tile-stats">
        <Stat label={t("tiles.activities.total_activities")} value={shownItems.length} />
        <Stat label={t("tiles.activities.total_duration")} value={formatDuration(totalSec)} />
        {data.mode === "summaries" && prevCount != null && (
          <Stat label={t("tiles.common.delta_vs_previous")} value={<Delta current={shownItems.length} previous={prevCount} />} />
        )}
        {data.mode === "summaries" && totalSec != null && prevSec != null && (
          <Stat
            label={`${t("tiles.activities.total_duration")} (${t("tiles.common.delta_vs_previous")})`}
            value={<Delta current={totalSec} previous={prevSec} />}
          />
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
      <ActivityList items={shownItems} showDate={data.mode === "summaries"} loading={data.loading} />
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
