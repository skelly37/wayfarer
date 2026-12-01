import { fmtDistanceMm, fmtNumber } from "../../utils/format";
import { makeMetricTile } from "../_shared/metric";

export default makeMetricTile({
  id: "distance",
  goalKey: "goal_distance",
  field: "distanceSoFar",
  dayVal: (d) => d.distanceMm,
  goalToNative: (g) => g * 1000, // meters -> mm
  toDisplay: (mm, p) => (p.units === "metric" ? mm / 1e6 : mm / 1609344),
  fmt: (mm, p) => fmtDistanceMm(mm, p),
  fmtDisplay: (v, p) => `${fmtNumber(v, p, 2)} ${p.units === "metric" ? "km" : "mi"}`,
});
