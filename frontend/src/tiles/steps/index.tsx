import { fmtNumber } from "../../utils/format";
import { makeMetricTile } from "../_shared/metric";

export default makeMetricTile({
  id: "steps",
  goalKey: "goal_steps",
  field: "stepsSoFar",
  dayVal: (d) => d.steps,
  goalToNative: (g) => g,
  toDisplay: (n) => n,
  fmt: (n, p) => fmtNumber(n, p, 0),
  fmtDisplay: (v, p) => fmtNumber(v, p, 0),
});
