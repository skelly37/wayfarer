import { useSearchParams } from "react-router-dom";
import { t } from "../../i18n";
import { Modal } from "../Modal";
import { TILES } from "../../tiles/registry";
import { newUid } from "./layout";
import type { GridLayoutState } from "./useGridLayout";
import "./grid.css";

interface Props {
  grid: GridLayoutState;
  onRefresh?: () => void;
  refreshing?: boolean;
}

const VITALS = [
  { key: "hrv", labelKey: "tiles.vitals_hub.hrv" },
  { key: "spo2", labelKey: "tiles.vitals_hub.spo2" },
  { key: "br", labelKey: "tiles.vitals_hub.br" },
] as const;

/** ↻ Refresh + ✎ Edit layout, or Add tile / Cancel / Done while editing. */
export function LayoutActions({ grid, onRefresh, refreshing }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const picker = searchParams.get("modal") === "add-tile";

  const openPicker = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("modal", "add-tile");
    setSearchParams(nextParams);
  };

  const closePicker = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("modal");
    setSearchParams(nextParams, { replace: true });
  };

  if (grid.editing) {
    return (
      <div className="grid-actions">
        {grid.error && <span className="error">{t("grid.edit.save_failed")}</span>}
        <button className="btn" onClick={openPicker}>
          + {t("common.actions.add_tile")}
        </button>
        <button className="btn" onClick={grid.cancel} disabled={grid.saving}>
          {t("common.actions.cancel_edit")}
        </button>
        <button className="btn primary" onClick={() => void grid.done()} disabled={grid.saving}>
          ✓ {grid.saving ? t("grid.edit.layout_saving") : t("common.actions.save_layout")}
        </button>
        {picker && (
          <Modal title={t("grid.edit.add_title")} onClose={closePicker}>
            <div className="tile-picker">
              {TILES.flatMap((tileDefinition) =>
                tileDefinition.id === "vital_single"
                  ? VITALS.map((vital) => (
                      <button
                        key={`${tileDefinition.id}-${vital.key}`}
                        className="btn"
                        onClick={() => {
                          grid.setDraft([
                            ...grid.layout,
                            {
                              uid: newUid(tileDefinition.id),
                              tile: tileDefinition.id,
                              size: tileDefinition.sizes[0] ?? "1x1",
                              config: { vital: vital.key },
                            },
                          ]);
                          closePicker();
                        }}
                      >
                        {t(tileDefinition.titleKey)}: {t(vital.labelKey)}
                      </button>
                    ))
                  : [
                      <button
                        key={tileDefinition.id}
                        className="btn"
                        onClick={() => {
                          grid.setDraft([
                            ...grid.layout,
                            {
                              uid: newUid(tileDefinition.id),
                              tile: tileDefinition.id,
                              size: tileDefinition.sizes[0] ?? "1x1",
                              config: tileDefinition.defaultConfig,
                            },
                          ]);
                          closePicker();
                        }}
                      >
                        {t(tileDefinition.titleKey)}
                      </button>,
                    ],
              )}
            </div>
          </Modal>
        )}
      </div>
    );
  }
  return (
    <div className="grid-actions">
      {onRefresh && (
        <button className="btn" onClick={onRefresh} disabled={refreshing} title={t("common.actions.refresh_tooltip")} aria-label={t("common.actions.refresh")}>
          ↻ <span className="btn-label">{t("common.actions.refresh")}</span>
        </button>
      )}
      <button className="btn" onClick={grid.start} aria-label={t("common.actions.edit_layout")}>
        ✎ <span className="btn-label">{t("common.actions.edit_layout")}</span>
      </button>
    </div>
  );
}
