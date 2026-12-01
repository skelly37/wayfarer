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

function ActivityList({ items }: { items: ActivityListItem[] }) {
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
          <span className="dt">{fmtDate(it.startTime, p)}</span>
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
  const title = t("tiles.activities.title");
  const items = data.activities ?? [];
  const totalSec = totalDurationSec(items);

  if (size === "1x1") {
    const prevSec = data.mode === "summaries" ? totalDurationSec(data.prevActivities ?? []) : null;
    return (
      <Shell title={title} size={size} onClick={onOpen}>
        <div className="tl-big">{t("tiles.activities.count", { count: items.length })}</div>
        <div className="tl-sub">{fmtDuration(totalSec)}</div>
        {data.mode === "summaries" && <Delta cur={items.length} prev={data.prevActivities.length || null} />}
        {data.mode === "summaries" && totalSec != null && prevSec != null && (
          <div className="tl-sub"><Delta cur={totalSec} prev={prevSec} /></div>
        )}
      </Shell>
    );
  }

  return (
    <Shell title={title} size={size} onClick={data.mode === "summaries" ? onOpen : undefined}>
      {data.mode === "summaries" && (
        <div className="tl-sub" style={{ display: "flex", gap: 12 }}>
          <span>{t("tiles.activities.count", { count: items.length })}</span>
          {totalSec != null && <span>{fmtDuration(totalSec)}</span>}
        </div>
      )}
      <ActivityList items={items} />
    </Shell>
  );
}

function Modal({ data }: ModalContentProps) {
  const items = data.activities ?? [];
  const totalSec = totalDurationSec(items);
  const prevCount = data.mode === "summaries" ? data.prevActivities.length || null : null;
  const prevSec = data.mode === "summaries" ? totalDurationSec(data.prevActivities) : null;

  return (
    <div className="tl-modal">
      <div className="tl-stats">
        <Stat label={t("tiles.activities.total_activities")} value={items.length} />
        <Stat label={t("tiles.activities.total_duration")} value={fmtDuration(totalSec)} />
        {data.mode === "summaries" && prevCount != null && (
          <Stat label={t("tiles.common.delta_vs_previous")} value={<Delta cur={items.length} prev={prevCount} />} />
        )}
        {data.mode === "summaries" && totalSec != null && prevSec != null && (
          <Stat label={`${t("tiles.activities.total_duration")} (${t("tiles.common.delta_vs_previous")})`} value={<Delta cur={totalSec} prev={prevSec} />} />
        )}
      </div>
      <ActivityList items={items} />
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
