import { formatAverage, formatNumber } from "../../utils/format";
import { makeMetricTile } from "../_shared/metric";

export default makeMetricTile({
  id: "steps",
  goalKey: "goal_steps",
  field: "stepsSoFar",
  dayVal: (day) => day.steps,
  goalToNative: (goal) => goal,
  toDisplay: (steps) => steps,
  fmt: (steps, preferences) => formatNumber(steps, preferences, 0),
  fmtAvg: (steps, preferences) => formatAverage(steps, preferences, 2),
  fmtDisplay: (value, preferences) => formatAverage(value, preferences, 2),
});
