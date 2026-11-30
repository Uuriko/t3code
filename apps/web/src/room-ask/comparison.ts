export type Evidence = {
  label: string;
  ref: string;
};

export type ScopedClaim = {
  scopeKey: string;
  statement: string;
};

export type CandidateDefect = {
  id: string;
  summary: string;
  evidence: Evidence[];
};

export type Candidate = {
  id: string;
  label: string;
  outcome: string;
  claims: ScopedClaim[];
  defects?: CandidateDefect[];
};

export type OwnerDecision = {
  revision: number;
  chosenCandidateId: string;
};

export type AgentLean = {
  candidateId: string;
  reason: string;
};

export type ComparisonInput = {
  currentRevision: number;
  question?: string;
  candidates: readonly Candidate[];
  decision?: OwnerDecision | null;
  agentLean?: AgentLean | null;
};

export type NeedsYouOption = {
  id: string;
  label: string;
  consequence: string;
};

export type NeedsYouItem = {
  id: "both-hold-conflict" | "defect-review" | "stale-decision";
  question: string;
  options: NeedsYouOption[];
  evidence: Evidence[];
  agentLean: { label: string; reason: string } | null;
  undoable: string;
};

export type ComparisonViewModel = {
  candidates: {
    id: string;
    label: string;
    outcome: string;
    claims: ScopedClaim[];
    conflictingScopeKeys: string[];
  }[];
  conflict: boolean;
  autoPick: string | null;
  scopedConflicts: { scopeKey: string; candidateIds: string[] }[];
  defects: {
    id: string;
    candidateId: string;
    candidateLabel: string;
    kind: "defect";
    summary: string;
    evidence: Evidence[];
    hidden: false;
  }[];
  decision: {
    present: boolean;
    stale: boolean;
    revision: number | null;
    currentRevision: number;
    chosenCandidateId: string | null;
    applyEnabled: boolean;
    requiresReconfirm: boolean;
    canApply: boolean;
    statusLabel: string;
  };
  needsYou: NeedsYouItem[];
};

const UNDOABLE =
  "You can change this while the Ask is open. A later revision makes the recorded choice stale until you re-confirm.";

function leanLabel(
  input: ComparisonInput,
): { label: string; reason: string } | null {
  const lean = input.agentLean;
  if (!lean) return null;
  const candidate = input.candidates.find((item) => item.id === lean.candidateId);
  return {
    label: "Agent's lean: " + (candidate?.label ?? lean.candidateId),
    reason: lean.reason,
  };
}

export function buildComparisonView(input: ComparisonInput): ComparisonViewModel {
  const holders = new Map<string, string[]>();
  for (const candidate of input.candidates) {
    const seen = new Set<string>();
    for (const claim of candidate.claims) {
      if (seen.has(claim.scopeKey)) continue;
      seen.add(claim.scopeKey);
      const list = holders.get(claim.scopeKey) ?? [];
      list.push(candidate.id);
      holders.set(claim.scopeKey, list);
    }
  }

  const scopedConflicts = [...holders.entries()]
    .filter(([, candidateIds]) => candidateIds.length >= 2)
    .map(([scopeKey, candidateIds]) => ({ scopeKey, candidateIds }));
  const conflict = scopedConflicts.length > 0;
  const conflictScopes = new Set(scopedConflicts.map((item) => item.scopeKey));

  const defects = input.candidates.flatMap((candidate) =>
    (candidate.defects ?? []).map((defect) => ({
      id: defect.id,
      candidateId: candidate.id,
      candidateLabel: candidate.label,
      kind: "defect" as const,
      summary: defect.summary,
      evidence: defect.evidence,
      hidden: false as const,
    })),
  );

  const decision = input.decision ?? null;
  const present = Boolean(decision);
  const stale = Boolean(
    decision && decision.revision < input.currentRevision,
  );
  const canApply = present && !stale;

  const needsYou: NeedsYouItem[] = [];
  const disclosedLean = leanLabel(input);

  if (conflict) {
    needsYou.push({
      id: "both-hold-conflict",
      question:
        input.question ??
        "Both candidates hold a claim on the same scope. Which outcome should stand?",
      options: input.candidates.map((candidate) => ({
        id: candidate.id,
        label: "Choose " + candidate.label,
        consequence:
          "Record an owner choice for " +
          candidate.label +
          ". The other candidate’s scoped claim is not dropped automatically.",
      })),
      evidence: scopedConflicts.map((item) => ({
        label: "Scoped claim held by more than one candidate",
        ref: item.scopeKey,
      })),
      agentLean: disclosedLean,
      undoable: UNDOABLE,
    });
  }

  if (defects.length > 0) {
    needsYou.push({
      id: "defect-review",
      question: "A defect was found in a candidate outcome. How should we treat it?",
      options: [
        {
          id: "acknowledge-defect",
          label: "Keep the defect visible and do not ship this outcome as-is",
          consequence: "The defect and its evidence stay on the comparison.",
        },
        {
          id: "defer-defect",
          label: "Defer a decision until the defect is addressed",
          consequence: "No candidate is applied until you return to this item.",
        },
      ],
      evidence: defects.flatMap((defect) => defect.evidence),
      agentLean: disclosedLean,
      undoable: UNDOABLE,
    });
  }

  if (stale && decision) {
    const chosen =
      input.candidates.find((item) => item.id === decision.chosenCandidateId)
        ?.label ?? decision.chosenCandidateId;
    needsYou.push({
      id: "stale-decision",
      question:
        "This owner decision was recorded at revision " +
        decision.revision +
        ", which is older than the current revision " +
        input.currentRevision +
        ". Re-confirm before it can apply?",
      options: [
        {
          id: "reconfirm",
          label: "Re-confirm " + chosen + " against the current revision",
          consequence:
            "Applies only after you re-confirm. The stale decision cannot be applied as-is.",
        },
        {
          id: "withdraw",
          label: "Withdraw the stale decision",
          consequence: "Leaves the comparison unresolved until you choose again.",
        },
      ],
      evidence: [
        {
          label: "Decision revision",
          ref: String(decision.revision),
        },
        {
          label: "Current revision",
          ref: String(input.currentRevision),
        },
      ],
      agentLean: disclosedLean,
      undoable: UNDOABLE,
    });
  }

  return {
    candidates: input.candidates.map((candidate) => ({
      id: candidate.id,
      label: candidate.label,
      outcome: candidate.outcome,
      claims: candidate.claims,
      conflictingScopeKeys: candidate.claims
        .map((claim) => claim.scopeKey)
        .filter((scopeKey) => conflictScopes.has(scopeKey)),
    })),
    conflict,
    // Shared scoped claims are a conflict; this view never auto-picks a winner.
    autoPick: null,
    scopedConflicts,
    defects,
    decision: {
      present,
      stale,
      revision: decision?.revision ?? null,
      currentRevision: input.currentRevision,
      chosenCandidateId: decision?.chosenCandidateId ?? null,
      applyEnabled: canApply,
      requiresReconfirm: stale,
      canApply,
      statusLabel: stale
        ? "Stale decision"
        : present
          ? "Recorded decision"
          : "No recorded decision",
    },
    needsYou,
  };
}

export function applyOwnerDecision(view: ComparisonViewModel): {
  applied: boolean;
  candidateId?: string;
  reason?: "stale-decision" | "no-decision";
} {
  if (view.decision.stale || !view.decision.canApply && view.decision.present) {
    return { applied: false, reason: "stale-decision" };
  }
  if (!view.decision.present || !view.decision.chosenCandidateId) {
    return { applied: false, reason: "no-decision" };
  }
  return { applied: true, candidateId: view.decision.chosenCandidateId };
}
