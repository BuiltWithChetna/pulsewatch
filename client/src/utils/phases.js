/** The stages of a status update, in their usual order. */
export const PHASES = [
  { value: 'investigating', label: 'Investigating' },
  { value: 'identified', label: 'Cause identified' },
  { value: 'monitoring', label: 'Monitoring the fix' },
  { value: 'resolved', label: 'Resolved' },
];

export function phaseLabel(value) {
  return PHASES.find((phase) => phase.value === value).label;
}
