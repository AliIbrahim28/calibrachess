/** Shown while a panel tab's code is on its way. */
export function TabLoading({ label }: { label: string }) {
  return (
    <div className="tab-loading-state" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>Loading {label}…</span>
    </div>
  );
}
