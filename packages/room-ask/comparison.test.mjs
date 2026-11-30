import assert from "node:assert/strict";
import test from "node:test";
import {
  applyOwnerDecision,
  buildComparisonView,
} from "../../apps/web/src/room-ask/comparison.ts";

const scope = "https://example.com/repo/install#rev2::Cite the missing step";

const bothHoldInput = {
  currentRevision: 4,
  candidates: [
    {
      id: "alpha",
      label: "Candidate A",
      outcome: "Proceed with the documented install path.",
      claims: [
        {
          scopeKey: scope,
          statement: "The install path is complete as written.",
        },
      ],
    },
    {
      id: "beta",
      label: "Candidate B",
      outcome: "Hold the install path until the missing step is cited.",
      claims: [
        {
          scopeKey: scope,
          statement: "The same scoped evidence is missing a required step.",
        },
      ],
    },
  ],
  agentLean: {
    candidateId: "beta",
    reason: "The later observation names a missing step.",
  },
};

test("both candidates holding scoped claims show a conflict, no auto-pick, and a Needs you item", () => {
  const view = buildComparisonView(bothHoldInput);
  assert.equal(view.conflict, true);
  assert.equal(view.autoPick, null);
  assert.deepEqual(view.scopedConflicts, [
    { scopeKey: scope, candidateIds: ["alpha", "beta"] },
  ]);
  const item = view.needsYou.find((entry) => entry.id === "both-hold-conflict");
  assert.ok(item, "expected a Needs you item for the scoped-claim conflict");
  assert.match(item.question, /both candidates hold a claim/i);
  assert.ok(item.options.length >= 2);
  for (const option of item.options) {
    assert.ok(option.consequence);
  }
  assert.equal(
    item.agentLean?.label,
    "Agent's lean: Candidate B",
  );
  assert.equal(view.decision.canApply, false);
});

test("an actual defect is surfaced as a defect with evidence and is not hidden", () => {
  const view = buildComparisonView({
    currentRevision: 4,
    candidates: [
      {
        id: "alpha",
        label: "Candidate A",
        outcome: "Ship the host runner change.",
        claims: [],
        defects: [
          {
            id: "oversize-drop",
            summary: "An oversized answer was treated as success.",
            evidence: [
              {
                label: "Host journal",
                ref: "tests/fixtures/oversize-answer.journal",
              },
              { label: "Cap", ref: "MAX_REPLY_RESPONSE_CHARS=8192" },
            ],
          },
        ],
      },
      {
        id: "beta",
        label: "Candidate B",
        outcome: "Reject the oversized answer and keep the Ask open.",
        claims: [],
      },
    ],
  });
  assert.equal(view.defects.length, 1);
  const defect = view.defects[0];
  assert.equal(defect.kind, "defect");
  assert.equal(defect.hidden, false);
  assert.equal(defect.candidateId, "alpha");
  assert.equal(defect.summary, "An oversized answer was treated as success.");
  assert.deepEqual(defect.evidence, [
    {
      label: "Host journal",
      ref: "tests/fixtures/oversize-answer.journal",
    },
    { label: "Cap", ref: "MAX_REPLY_RESPONSE_CHARS=8192" },
  ]);
  const item = view.needsYou.find((entry) => entry.id === "defect-review");
  assert.ok(item);
  assert.equal(item.evidence.length, 2);
});

test("a stale decision is marked stale, disables apply, and cannot be applied until re-confirmed", () => {
  const view = buildComparisonView({
    currentRevision: 7,
    candidates: bothHoldInput.candidates,
    decision: { revision: 5, chosenCandidateId: "alpha" },
  });
  assert.equal(view.decision.present, true);
  assert.equal(view.decision.stale, true);
  assert.equal(view.decision.revision, 5);
  assert.equal(view.decision.currentRevision, 7);
  assert.equal(view.decision.applyEnabled, false);
  assert.equal(view.decision.requiresReconfirm, true);
  assert.equal(view.decision.canApply, false);
  assert.equal(view.decision.statusLabel, "Stale decision");
  const item = view.needsYou.find((entry) => entry.id === "stale-decision");
  assert.ok(item);
  assert.match(item.question, /older than the current revision/);
  assert.deepEqual(applyOwnerDecision(view), {
    applied: false,
    reason: "stale-decision",
  });
});

test("a current decision can apply, and a same-revision decision is not stale", () => {
  const view = buildComparisonView({
    currentRevision: 5,
    candidates: [
      {
        id: "alpha",
        label: "Candidate A",
        outcome: "Accepted path.",
        claims: [{ scopeKey: "scope-a", statement: "Only A holds this scope." }],
      },
      {
        id: "beta",
        label: "Candidate B",
        outcome: "Alternate path.",
        claims: [{ scopeKey: "scope-b", statement: "Only B holds this scope." }],
      },
    ],
    decision: { revision: 5, chosenCandidateId: "alpha" },
  });
  assert.equal(view.conflict, false);
  assert.equal(view.decision.stale, false);
  assert.equal(view.decision.canApply, true);
  assert.equal(view.decision.requiresReconfirm, false);
  assert.deepEqual(applyOwnerDecision(view), {
    applied: true,
    candidateId: "alpha",
  });
});
