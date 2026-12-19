import { useState } from 'react';
import { formatDay, formatUptime } from '../utils/format.js';

/** Worse days get a shorter bar too, so the chart also works without colour. */
function levelOf(uptime) {
  if (uptime === null) return 'none';
  if (uptime >= 99.9) return 'good';
  return uptime >= 95 ? 'warning' : 'critical';
}

/** One bar per day. Pointing at a bar shows that day below the chart. */
export default function UptimeBars({ name, days, uptime }) {
  const [selected, setSelected] = useState(null);
  const problemDays = days.filter((day) => day.uptime !== null && day.uptime < 99.9).length;
  const summary =
    uptime === null
      ? `${name}: no data yet`
      : `${name}: ${uptime}% uptime over ${days.length} days, ${problemDays} days with problems`;

  return (
    <div>
      <div
        className="bars"
        role="img"
        aria-label={summary}
        onPointerLeave={() => setSelected(null)}
      >
        {days.map((day) => (
          // The full-height wrapper is easier to point at than a short bar.
          <span key={day.day} className="bar" onPointerEnter={() => setSelected(day)}>
            <span className={`bar-fill bar-${levelOf(day.uptime)}`} />
          </span>
        ))}
      </div>
      <p className="bars-caption">
        {selected ? (
          <span>
            {formatDay(selected.day)}: {formatUptime(selected.uptime)}
          </span>
        ) : (
          <>
            <span>{days.length} days ago</span>
            <span>Today</span>
          </>
        )}
      </p>
    </div>
  );
}
