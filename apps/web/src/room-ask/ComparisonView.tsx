import {
  applyOwnerDecision,
  buildComparisonView,
  type ComparisonInput,
} from "./comparison";
import "./comparison-view.css";

type Props = {
  input: ComparisonInput;
  onApply?: (candidateId: string) => void;
  onReconfirm?: () => void;
};

export function ComparisonView({ input, onApply, onReconfirm }: Props) {
  const view = buildComparisonView(input);

  function apply() {
    const result = applyOwnerDecision(view);
    if (result.applied && result.candidateId) onApply?.(result.candidateId);
  }

  return (
    <section className="room-comparison" data-testid="comparison-view">
      <div className="room-comparison-grid">
        {view.candidates.map((candidate) => (
          <article
            key={candidate.id}
            className="room-comparison-candidate"
            data-candidate={candidate.id}
            data-conflict={candidate.conflictingScopeKeys.length > 0}
          >
            <h2>{candidate.label}</h2>
            <p>{candidate.outcome}</p>
            <h3>Scoped claims</h3>
            <ul className="room-comparison-claims">
              {candidate.claims.map((claim) => (
                <li
                  key={claim.scopeKey + claim.statement}
                  data-scope={claim.scopeKey}
                  data-conflict={candidate.conflictingScopeKeys.includes(
                    claim.scopeKey,
                  )}
                >
                  {claim.statement} ({claim.scopeKey})
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>

      {view.conflict && (
        <p className="room-comparison-status" role="status" data-state="conflict">
          Conflict: both candidates hold a claim on the same scope. No automatic
          pick.
        </p>
      )}

      {view.defects.map((defect) => (
        <article
          key={defect.id}
          className="room-comparison-defect"
          role="alert"
          data-kind="defect"
          data-hidden="false"
          data-candidate={defect.candidateId}
        >
          <h3>Defect in {defect.candidateLabel}</h3>
          <p>{defect.summary}</p>
          <ul className="room-comparison-evidence">
            {defect.evidence.map((item) => (
              <li key={item.ref}>
                {item.label}: {item.ref}
              </li>
            ))}
          </ul>
        </article>
      ))}

      <p
        className="room-comparison-decision"
        role="status"
        data-state={view.decision.stale ? "stale" : "current"}
        data-apply-enabled={view.decision.applyEnabled}
      >
        {view.decision.statusLabel}
        {view.decision.stale
          ? " at revision " +
            view.decision.revision +
            ", older than current revision " +
            view.decision.currentRevision +
            ". Re-confirm before it can apply."
          : null}
      </p>

      <aside className="room-comparison-needs-you" aria-label="Needs you">
        <h2>Needs you</h2>
        {view.needsYou.length === 0 ? (
          <p className="room-comparison-muted">Nothing needs you on this comparison.</p>
        ) : (
          view.needsYou.map((item) => (
            <section key={item.id} data-needs-you={item.id}>
              <p className="room-comparison-question">{item.question}</p>
              <ul className="room-comparison-options">
                {item.options.map((option) => (
                  <li key={option.id}>
                    <strong>{option.label}</strong>
                    <span className="room-comparison-muted">
                      {" "}
                      {option.consequence}
                    </span>
                  </li>
                ))}
              </ul>
              <ul className="room-comparison-evidence">
                {item.evidence.map((evidence) => (
                  <li key={evidence.label + evidence.ref}>
                    {evidence.label}: {evidence.ref}
                  </li>
                ))}
              </ul>
              {item.agentLean && (
                <p className="room-comparison-lean">
                  {item.agentLean.label}. {item.agentLean.reason} This is the
                  agent’s disclosed lean, not a recorded owner decision.
                </p>
              )}
              <p className="room-comparison-undo">{item.undoable}</p>
            </section>
          ))
        )}
        <div className="room-comparison-actions">
          <button
            type="button"
            disabled={!view.decision.canApply}
            onClick={apply}
          >
            Apply decision
          </button>
          {view.decision.requiresReconfirm && (
            <button type="button" onClick={() => onReconfirm?.()}>
              Re-confirm
            </button>
          )}
        </div>
      </aside>
    </section>
  );
}

export { applyOwnerDecision, buildComparisonView };
export type { ComparisonInput };
