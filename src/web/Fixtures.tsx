import { useState } from "react";
import { Extraction } from "../core/schema";
import { Reader } from "../reader/Reader";

const images = import.meta.glob<string>("../../fixtures/*/image.png", { eager: true, import: "default" });
const files = import.meta.glob<unknown>("../../fixtures/*/{truth,extractions/*}.json", { eager: true, import: "default" });

const charts = new Map<string, { imageUrl: string; sources: Map<string, Extraction> }>();
for (const [path, imageUrl] of Object.entries(images)) charts.set(path.split("/")[3]!, { imageUrl, sources: new Map() });
for (const [path, json] of Object.entries(files)) {
  const parsed = Extraction.safeParse(json);
  const name = path.endsWith("truth.json") ? "Annotated by hand" : path.split("/").pop()!.replace(/\.json$/, "");
  if (parsed.success) charts.get(path.split("/")[3]!)?.sources.set(name, parsed.data);
}
const available = [...charts].filter(([, chart]) => chart.sources.size > 0);

export default function Fixtures() {
  const params = new URLSearchParams(location.search);
  const [chartName, setChartName] = useState(params.get("chart") ?? available[0]?.[0] ?? "");
  const [sourceName, setSourceName] = useState(params.get("source") ?? "");
  const chart = charts.get(chartName);
  const sources = [...(chart?.sources.keys() ?? [])];
  const source = sources.includes(sourceName) ? sourceName : sources[0];
  const extraction = source ? chart?.sources.get(source) : undefined;
  const choose = (nextChart: string, nextSource: string) => {
    setChartName(nextChart);
    setSourceName(nextSource);
    history.replaceState(null, "", "?" + new URLSearchParams({ chart: nextChart, source: nextSource }));
  };
  return (
    <>
      <div className="picker">
        <label>
          Chart
          <select value={chartName} onChange={(event) => choose(event.target.value, source ?? "")}>
            {available.map(([name]) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label>
          Read by
          <select value={source} onChange={(event) => choose(chartName, event.target.value)}>
            {sources.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
      {chart && extraction && <div style={{ height: "calc(100dvh - 60px)" }}><Reader key={chartName + source} extraction={extraction} imageUrl={chart.imageUrl} home="/" reading={params.has("reading")} finishing={params.has("finishing")} /></div>}
    </>
  );
}
