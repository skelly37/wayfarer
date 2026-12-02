import { fmtAvg, fmtNumber } from "../../utils/format";
import { makeMetricTile } from "../_shared/metric";

export default makeMetricTile({
  id: "steps",
  goalKey: "goal_steps",
  field: "stepsSoFar",
  dayVal: (d) => d.steps,
  goalToNative: (g) => g,
  toDisplay: (n) => n,
  fmt: (n, p) => fmtNumber(n, p, 0),
  fmtAvg: (n, p) => fmtAvg(n, p, 2),
  fmtDisplay: (v, p) => fmtAvg(v, p, 2),
});
