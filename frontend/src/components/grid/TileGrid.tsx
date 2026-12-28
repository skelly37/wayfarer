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
  const query = "(max-width: 1023px)";
  const [matches, setMatches] = useState(() => typeof matchMedia === "function" && matchMedia(query).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const mediaQuery = matchMedia(query);
    const handleChange = () => setMatches(mediaQuery.matches);
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }, []);
  return matches;
}

/** a crashing tile must not take the whole page down */
class Boundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn("tile crashed", error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function Placeholder({ size }: { size: TileSize }) {
  return <div className="tile-placeholder muted">{t("common.grid.placeholder_title", { size })}</div>;
}

const moveItem = <T,>(items: T[], fromIndex: number, toIndex: number): T[] => {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length) return items;
  const copy = items.slice();
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
};

interface Props {
  grid: GridLayoutState;
  data: TileData;
}

export function TileGrid({ grid, data }: Props) {
  const { layout, editing, setDraft } = grid;
  const narrow = useNarrow();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const detailUid = searchParams.get("detail");
  const detailItem = detailUid ? layout.find((item) => item.uid === detailUid) : undefined;
  const detailDefinition = detailItem ? tileById(detailItem.tile) : undefined;
  const detailOpen = !editing && !!detailItem && !!detailDefinition?.Modal;

  const open = useCallback(
    (uid: string) => {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("detail", uid);
      setSearchParams(nextParams, { state: { detailPushed: true } }); // push -> browser Back closes
    },
    [searchParams, setSearchParams],
  );
  const close = useCallback(() => {
    if ((location.state as { detailPushed?: boolean } | null)?.detailPushed) navigate(-1);
    else {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("detail");
      setSearchParams(nextParams, { replace: true });
    }
  }, [location.state, navigate, searchParams, setSearchParams]);

  // drop stale ?detail= (unknown uid / tile without modal / entered edit mode)
  useEffect(() => {
    if (detailUid && !detailOpen && !editing) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("detail");
      setSearchParams(nextParams, { replace: true });
    }
  }, [detailUid, detailOpen, editing, searchParams, setSearchParams]);

  if (layout.length === 0) {
    return <div className="grid-empty muted">{t("common.grid.empty_state")}</div>;
  }

  const resize = (index: number, size: TileSize) =>
    setDraft(layout.map((item, itemIndex) => (itemIndex === index ? { ...item, size } : item)));
  const remove = (index: number) => setDraft(layout.filter((_, itemIndex) => itemIndex !== index));

  const renderTile = (item: LayoutItem) => {
    const tileDefinition = tileById(item.tile);
    const size = effectiveSize(item);
    if (!tileDefinition) return <Placeholder size={size} />;
    const Tile = tileDefinition.Tile;
    // banner reflows to 2x2 on tablet/mobile
    const shownSize: TileSize = size === "4x1" && narrow ? "2x2" : size;
    return (
      <Boundary fallback={<Placeholder size={size} />}>
        <Tile
          size={shownSize}
          data={data}
          config={item.config ?? tileDefinition.defaultConfig}
          onOpen={!editing && tileDefinition.Modal ? () => open(item.uid) : undefined}
        />
      </Boundary>
    );
  };

  return (
    <>
      <div className={"tile-grid" + (editing ? " editing" : "")}>
        {layout.map((item, index) => {
          const tileDefinition = tileById(item.tile);
          const size = effectiveSize(item);
          const sizes = tileDefinition?.sizes ?? [size];
          return (
            <div
              key={item.uid}
              className={`tile-cell tile-size-${size}${editing ? " editing" : ""}${overIndex === index && dragIndex !== index ? " drop-target" : ""}${dragIndex === index ? " dragging" : ""}`}
              draggable={editing}
              onDragStart={(event) => {
                if (!editing) return;
                setDragIndex(index);
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", item.uid);
              }}
              onDragOver={(event) => {
                if (dragIndex === null) return;
                event.preventDefault();
                setOverIndex(index);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragIndex !== null) setDraft(moveItem(layout, dragIndex, index));
                setDragIndex(null);
                setOverIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setOverIndex(null);
              }}
            >
              <div className="tile-body">{renderTile(item)}</div>
              {editing && (
                <>
                  <div className="tile-edit-bar">
                    <button
                      className="btn tile-move-btn"
                      onClick={() => setDraft(moveItem(layout, index, index - 1))}
                      disabled={index === 0}
                      aria-label={t("grid.edit.move_up")}
                      title={t("grid.edit.move_up")}
                    >
                      ↑
                    </button>
                    <button
                      className="btn tile-move-btn"
                      onClick={() => setDraft(moveItem(layout, index, index + 1))}
                      disabled={index === layout.length - 1}
                      aria-label={t("grid.edit.move_down")}
                      title={t("grid.edit.move_down")}
                    >
                      ↓
                    </button>
                    <span className="tile-edit-spacer" />
                    <button className="btn danger" onClick={() => remove(index)} aria-label={t("grid.edit.remove")} title={t("grid.edit.remove")}>
                      ✕
                    </button>
                  </div>
                  <div className="tile-size-bar" role="group" aria-label={t("common.grid.resize_label")}>
                    {sizes.map((sizeOption) => (
                      <button key={sizeOption} className={"btn" + (sizeOption === size ? " primary" : "")} onClick={() => resize(index, sizeOption)}>
                        {sizeOption}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      {detailOpen && detailDefinition?.Modal && detailItem && (
        <Modal title={t(detailDefinition.titleKey)} onClose={close}>
          <Boundary fallback={<p className="muted">{t("common.error")}</p>}>
            <detailDefinition.Modal data={data} config={detailItem.config ?? detailDefinition.defaultConfig} />
          </Boundary>
        </Modal>
      )}
    </>
  );
}
