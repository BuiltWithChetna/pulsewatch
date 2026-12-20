export default function StatTile({ label, value, note }) {
  return (
    <div className="tile">
      <dt>{label}</dt>
      <dd>{value}</dd>
      {note && <dd className="tile-note">{note}</dd>}
    </div>
  );
}
