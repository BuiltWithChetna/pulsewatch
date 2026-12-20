/** Each status has its own shape as well as its own colour. */
const STATUSES = {
  up: { label: 'Up', icon: 'M4 8.5l2.5 2.5L12 5.5' },
  down: { label: 'Down', icon: 'M5 5l6 6M11 5l-6 6' },
  pending: { label: 'Waiting', icon: 'M5 8h.01M8 8h.01M11 8h.01' },
  paused: { label: 'Paused', icon: 'M6 5v6M10 5v6' },
  maintenance: { label: 'Maintenance', icon: 'M8 4.5v4M8 11.2v.01' },
};

export default function StatusBadge({ status, label }) {
  const { label: defaultLabel, icon } = STATUSES[status];
  return (
    <span className={`status status-${status}`}>
      <svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true">
        <circle cx="8" cy="8" r="8" />
        <path d={icon} />
      </svg>
      {label ?? defaultLabel}
    </span>
  );
}
