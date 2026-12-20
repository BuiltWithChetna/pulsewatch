import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDateTime, formatDay, formatLatency, formatUptime } from '../utils/format.js';

/** The 30 day chart has one point per calendar day, the others one per hour. */
const isDay = (t) => t.length === 10;
const formatPoint = (t) => (isDay(t) ? formatDay(t) : formatDateTime(t));

function formatTick(t, range) {
  if (isDay(t)) {
    const options = { day: 'numeric', month: 'short', timeZone: 'UTC' };
    return new Date(t).toLocaleDateString(undefined, options);
  }
  const options = range === '24h' ? { timeStyle: 'short' } : { day: 'numeric', month: 'short' };
  return new Date(t).toLocaleString(undefined, options);
}

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <strong>{formatLatency(point.avgLatencyMs)}</strong>
      <span>{formatPoint(point.t)}</span>
      <span>
        Uptime {formatUptime(point.uptime)}, {point.checks} checks
      </span>
    </div>
  );
}

/** Marks a point with no neighbours, which a line alone would leave invisible. */
function LonePoint({ cx, cy, index, points }) {
  const hasValue = (point) => point?.value?.[1] !== undefined && point.value[1] !== null;
  if (!hasValue(points?.[index])) return null;
  if (hasValue(points[index - 1]) || hasValue(points[index + 1])) return null;
  return <circle cx={cx} cy={cy} r="4" fill="var(--series)" />;
}

export default function LatencyChart({ series, range }) {
  if (series.every((point) => point.avgLatencyMs === null)) {
    return <p className="chart-empty muted">No successful checks in this period yet.</p>;
  }

  return (
    <>
      <div className="chart">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis
              dataKey="t"
              tickFormatter={(t) => formatTick(t, range)}
              minTickGap={48}
              stroke="var(--line-strong)"
              tick={{ fill: 'var(--ink-muted)', fontSize: 12 }}
              tickLine={false}
            />
            <YAxis
              width={64}
              tickFormatter={(ms) => `${ms.toLocaleString()} ms`}
              axisLine={false}
              tick={{ fill: 'var(--ink-muted)', fontSize: 12 }}
              tickLine={false}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'var(--line-strong)' }} />
            <Area
              dataKey="avgLatencyMs"
              stroke="var(--series)"
              strokeWidth={2}
              fill="var(--series)"
              fillOpacity={0.1}
              dot={<LonePoint />}
              activeDot={{ r: 5, stroke: 'var(--surface)', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <details>
        <summary>Show as table</summary>
        <div className="table-scroll table-tall">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th className="number">Average latency</th>
                <th className="number">Uptime</th>
                <th className="number">Checks</th>
              </tr>
            </thead>
            <tbody>
              {series.toReversed().map((point) => (
                <tr key={point.t}>
                  <td>{formatPoint(point.t)}</td>
                  <td className="number">{formatLatency(point.avgLatencyMs)}</td>
                  <td className="number">{formatUptime(point.uptime)}</td>
                  <td className="number">{point.checks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
