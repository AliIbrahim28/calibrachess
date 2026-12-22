/** Shown for the moment a lazily loaded screen is still on its way. */
export function ScreenLoading({ label }: { label: string }) {
  return (
    <div className="tab-loading-state" role="status">
      <span className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}
