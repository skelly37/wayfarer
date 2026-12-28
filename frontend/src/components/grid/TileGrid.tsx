import { Component, useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { t } from "../../i18n";
import { Modal } from "../Modal";
import { tileById } from "../../tiles/registry";
import type { TileData } from "../../tiles/types";
import type { LayoutItem, TileSize } from "../../api/types";
import { effectiveSize } from "./layout";
import type { GridLayoutState } from "./useGridLayout";
import "./grid.css";

function useNarrow(): boolean {
  const q = "(max-width: 1023px)";
  const [m, setM] = useState(() => typeof matchMedia === "function" && matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mq = matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener("change", h);
    return () => mq.removeEventListener("change", h);
  }, []);
  return m;
}

/** a crashing tile must not take the whole page down */
class Boundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn("tile crashed", e);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Placeholder({ size }: { size: TileSize }) {
  return <div className="tile-placeholder muted">{t("common.grid.placeholder_title", { size })}</div>;
}

const move = <T,>(arr: T[], from: number, to: number): T[] => {
  if (from === to || from < 0 || to < 0 || from >= arr.length || to >= arr.length) return arr;
  const out = arr.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x);
  return out;
};

interface Props {
  grid: GridLayoutState;
  data: TileData;
}

export function TileGrid({ grid, data }: Props) {
  const { layout, editing, setDraft } = grid;
  const narrow = useNarrow();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);

  const detailUid = params.get("detail");
  const detailItem = detailUid ? layout.find((l) => l.uid === detailUid) : undefined;
  const detailDef = detailItem ? tileById(detailItem.tile) : undefined;
  const detailOpen = !editing && !!detailItem && !!detailDef?.Modal;

  const open = useCallback(
    (uid: string) => {
      const p = new URLSearchParams(params);
      p.set("detail", uid);
      setParams(p, { state: { detailPushed: true } }); // push -> browser Back closes
    },
    [params, setParams],
  );
  const close = useCallback(() => {
    if ((location.state as { detailPushed?: boolean } | null)?.detailPushed) navigate(-1);
    else {
      const p = new URLSearchParams(params);
      p.delete("detail");
      setParams(p, { replace: true });
    }
  }, [location.state, navigate, params, setParams]);

  // drop stale ?detail= (unknown uid / tile without modal / entered edit mode)
  useEffect(() => {
    if (detailUid && !detailOpen && !editing) {
      const p = new URLSearchParams(params);
      p.delete("detail");
      setParams(p, { replace: true });
    }
  }, [detailUid, detailOpen, editing, params, setParams]);

  if (layout.length === 0) {
    return <div className="grid-empty muted">{t("common.grid.empty_state")}</div>;
  }

  const resize = (i: number, size: TileSize) => setDraft(layout.map((l, k) => (k === i ? { ...l, size } : l)));
  const remove = (i: number) => setDraft(layout.filter((_, k) => k !== i));

  const renderTile = (item: LayoutItem) => {
    const def = tileById(item.tile);
    const size = effectiveSize(item);
    if (!def) return <Placeholder size={size} />;
    const Tile = def.Tile;
    // banner reflows to 2x2 on tablet/mobile
    const shown: TileSize = size === "4x1" && narrow ? "2x2" : size;
    return (
      <Boundary fallback={<Placeholder size={size} />}>
        <Tile
          size={shown}
          data={data}
          config={item.config ?? def.defaultConfig}
          onOpen={!editing && def.Modal ? () => open(item.uid) : undefined}
        />
      </Boundary>
    );
  };

  return (
    <>
      <div className={"tile-grid" + (editing ? " editing" : "")}>
        {layout.map((item, i) => {
          const def = tileById(item.tile);
          const size = effectiveSize(item);
          const sizes = def?.sizes ?? [size];
          return (
            <div
              key={item.uid}
              className={`tile-cell s-${size}${editing ? " editing" : ""}${overIdx === i && dragIdx !== i ? " drop-target" : ""}${dragIdx === i ? " dragging" : ""}`}
              draggable={editing}
              onDragStart={(e) => {
                if (!editing) return;
                setDragIdx(i);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", item.uid);
              }}
              onDragOver={(e) => {
                if (dragIdx === null) return;
                e.preventDefault();
                setOverIdx(i);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIdx !== null) setDraft(move(layout, dragIdx, i));
                setDragIdx(null);
                setOverIdx(null);
              }}
              onDragEnd={() => {
                setDragIdx(null);
                setOverIdx(null);
              }}
            >
              <div className="tile-body">{renderTile(item)}</div>
              {editing && (
                <>
                  <div className="tile-edit-bar">
                    <button
                      className="btn tile-move-btn"
                      onClick={() => setDraft(move(layout, i, i - 1))}
                      disabled={i === 0}
                      aria-label={t("grid.edit.move_up")}
                      title={t("grid.edit.move_up")}
                    >
                      ↑
                    </button>
                    <button
                      className="btn tile-move-btn"
                      onClick={() => setDraft(move(layout, i, i + 1))}
                      disabled={i === layout.length - 1}
                      aria-label={t("grid.edit.move_down")}
                      title={t("grid.edit.move_down")}
                    >
                      ↓
                    </button>
                    <span className="grow" />
                    <button className="btn danger" onClick={() => remove(i)} aria-label={t("grid.edit.remove")} title={t("grid.edit.remove")}>
                      ✕
                    </button>
                  </div>
                  <div className="tile-size-bar" role="group" aria-label={t("common.grid.resize_label")}>
                    {sizes.map((s) => (
                      <button key={s} className={"btn" + (s === size ? " primary" : "")} onClick={() => resize(i, s)}>
                        {s}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      {detailOpen && detailDef?.Modal && detailItem && (
        <Modal title={t(detailDef.titleKey)} onClose={close}>
          <Boundary fallback={<p className="muted">{t("common.error")}</p>}>
            <detailDef.Modal data={data} config={detailItem.config ?? detailDef.defaultConfig} />
          </Boundary>
        </Modal>
      )}
    </>
  );
}
