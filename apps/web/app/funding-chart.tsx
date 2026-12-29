"use client";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { projectName } from "./project-explorer";

export function FundingChart({
  projects,
}: {
  projects: { id: string; uri: string; direct: string }[];
}) {
  const data = projects.map((p) => ({
    id: p.id,
    name: projectName(p.uri) || p.id,
    units: p.direct,
    display: Number(BigInt(p.direct)),
  }));
  return (
    <figure className="funding-chart">
      <figcaption>Direct contributions in token base units</figcaption>
      <div aria-hidden="true" className="chart-frame">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={data}
            margin={{ top: 12, right: 20, bottom: 12, left: 12 }}
          >
            <CartesianGrid stroke="#30403e" vertical={false} />
            <XAxis
              dataKey="name"
              tick={{ fill: "#a8bdb5", fontSize: 12 }}
              interval={0}
            />
            <YAxis tick={{ fill: "#a8bdb5", fontSize: 12 }} width={65} />
            <Tooltip
              contentStyle={{
                background: "#172224",
                border: "1px solid #466057",
              }}
              formatter={(_, __, item) => [item.payload.units, "Base units"]}
            />
            <Bar dataKey="display" fill="#72b99b" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table>
        <caption>Contribution amounts</caption>
        <thead>
          <tr>
            <th scope="col">Project</th>
            <th scope="col">Base units</th>
          </tr>
        </thead>
        <tbody>
          {data.map((p) => (
            <tr key={p.id}>
              <td>{p.name}</td>
              <td>{p.units}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
