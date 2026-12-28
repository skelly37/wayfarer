import { formatAverage, formatDistanceAverageMm, formatDistanceMm } from "../../utils/format";
import { makeMetricTile } from "../_shared/metric";

export default makeMetricTile({
  id: "distance",
  goalKey: "goal_distance",
  field: "distanceSoFar",
  dayVal: (day) => day.distanceMillimeters,
  goalToNative: (goalMeters) => goalMeters * 1000, // meters -> mm
  toDisplay: (millimeters, preferences) => (preferences.units === "metric" ? millimeters / 1e6 : millimeters / 1609344),
  fmt: (millimeters, preferences) => formatDistanceMm(millimeters, preferences),
  fmtAvg: (millimeters, preferences) => formatDistanceAverageMm(millimeters, preferences),
  fmtDisplay: (value, preferences) => `${formatAverage(value, preferences, 2)} ${preferences.units === "metric" ? "km" : "mi"}`,
});
