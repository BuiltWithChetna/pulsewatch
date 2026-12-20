const WIDTH = 120;
const HEIGHT = 28;
const PADDING = 4;

/**
 * Splits the values into drawable pieces, so that an hour without data leaves a
 * gap instead of a misleading straight line.
 */
function toSegments(values) {
  const known = values.filter((value) => value !== null);
  const min = Math.min(...known);
  const span = Math.max(...known) - min;
  const step = (WIDTH - 2 * PADDING) / (values.length - 1);

  const segments = [];
  let current = null;
  values.forEach((value, index) => {
    if (value === null) {
      current = null;
      return;
    }
    if (!current) {
      current = [];
      segments.push(current);
    }
    // Identical values are drawn through the middle.
    const height = span === 0 ? 0.5 : (value - min) / span;
    const x = PADDING + index * step;
    const y = HEIGHT - PADDING - height * (HEIGHT - 2 * PADDING);
    current.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  return segments;
}

/** The shape of the last 24 hours of latency. Exact numbers are on the detail page. */
export default function Sparkline({ values, label }) {
  if (values.every((value) => value === null)) {
    return <span className="muted small">No data</span>;
  }
  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      width={WIDTH}
      height={HEIGHT}
      role="img"
      aria-label={label}
    >
      {toSegments(values).map((points) =>
        points.length === 1 ? (
          <circle key={points[0]} cx={points[0].split(',')[0]} cy={points[0].split(',')[1]} r="2" />
        ) : (
          <polyline key={points[0]} points={points.join(' ')} />
        ),
      )}
    </svg>
  );
}
