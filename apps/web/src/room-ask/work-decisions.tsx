import { useEffect, useState, type FormEvent } from "react";
import { DelegateAsk } from "./delegate-ask";
import { askViewUrl, parseWorkLink, workUrl } from "./link";
import { roomBrowserSession } from "./session";

import { DecisionDiff, type DiffSource, type DiffSelection } from "./decision-diff";

type Scope = NonNullable<ReturnType<typeof parseWorkLink>>;
type Session = Awaited<ReturnType<typeof roomBrowserSession>>;
type Evidence = string | { diff?: string; testOutput?: string; citations?: { path: string; line: number; endLine?: number; quote: string }[] };
type Gate = {
  askId: string; goal: string; revision: string; status: string;
  authority?: "requester" | "assigned_agent";
  assignments?: { askId: string; role: "builder" | "reviewer"; memberId: string; displayName?: string; vendor: string;
    state: string; reason?: string | null }[];
  verified?: { actorId: string; revision: string; evidence: Evidence } | null;
  originalEvidence: Evidence; originalRevision?: string; currentEvidence?: Evidence; viewerId?: string;
  reviews: { actorId: string; revision: string; vendor: string; claim: string; evidence: Evidence }[];
  reason: string; unblocks: string; canDecide: boolean;
  decision?: { choice: string; actorId: string; rationale: string; defect: string; revision: string } | null;
};
type Choice = "both_hold" | "accept_first" | "accept_second";
type Command = { choice: Choice; expectedRevision: string; rationale: string; defect: string; requestId: string };

function EvidenceView({ evidence, selection, source }: { evidence: Evidence; selection: DiffSelection; source: DiffSource }) {
  if (typeof evidence === "string") return <pre>{evidence}</pre>;
  return <>
    {evidence?.citations?.map((cite, i) => <figure key={i}><figcaption>{cite.path}:{cite.line}{cite.endLine && cite.endLine !== cite.line ? "–" + cite.endLine : ""}</figcaption><pre>{cite.quote}</pre></figure>)}
    {evidence?.diff && <DecisionDiff selection={selection} source={source} patch={evidence.diff} />}
    {evidence?.testOutput && <details open><summary>Test output</summary><pre>{evidence.testOutput}</pre></details>}
  </>;
}
function endpoint(scope: Scope) {
  const path = "/api/rooms/" + encodeURIComponent(scope.room) + "/decision-gates";
  return new URL(path + (scope.decision ? "/" + encodeURIComponent(scope.decision) : scope.needsYou ? "?focus=needs_you" : "?focus=work"), scope.origin);
}
function Compare({ scope, gate, session, refresh }: { scope: Scope; gate: Gate; session: Session; refresh: () => void }) {
  const selection = { ...scope, askId:gate.askId, revision:gate.revision, viewerId:gate.viewerId ?? "" };
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Command | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !gate.canDecide) return;
    const data = new FormData(event.currentTarget);
    const command = pending ?? { choice: String(data.get("choice")) as Choice, expectedRevision: gate.revision,
      rationale: String(data.get("rationale")).trim(), defect: String(data.get("defect")).trim(), requestId: crypto.randomUUID() };
    setBusy(true); setPending(command); setMessage("");
    try {
      const res = await session.request(endpoint(scope), command);
      if (res.status === 409) { refresh(); return; }
      if ([401, 403, 404].includes(res.status)) { refresh(); return; }
      if (!res.ok) throw new Error();
      refresh();
    } catch { setMessage("Delivery unconfirmed. Retry the same decision."); }
    finally { setBusy(false); }
  }
  return <>
    <nav><a href={workUrl({ ...scope, needsYou: false }).href}>Work</a> · <a href={workUrl({ ...scope, needsYou: true }).href}>Work / Needs you</a></nav>
    <h1>{gate.goal}</h1>
    <p>{gate.reason}</p>
    <p>Unblocks {gate.unblocks}</p>
    <p>Current revision <code>{gate.revision}</code></p>
    <a href={askViewUrl({ ...scope, ask: gate.askId }, true).href}>Original Ask</a>
    {Boolean(gate.assignments?.length) && <section aria-label="Assignments" className="decision-assignments">
      <h2>Assignments</h2>
      <ul>{gate.assignments?.map(row => <li key={row.askId}>
        <strong>{row.displayName || row.memberId}</strong> <span>{row.role} · {row.vendor} · {row.state}</span>
        {row.reason && <small>{row.reason}</small>}
      </li>)}</ul>
    </section>}
    <h2>Original evidence</h2>
    {gate.originalRevision && <code>{gate.originalRevision}</code>}
    <EvidenceView selection={selection} source={"original"} evidence={gate.originalEvidence} />
    {gate.currentEvidence && gate.originalRevision !== gate.revision && <>
      <h2>Current evidence</h2><code>{gate.revision}</code><EvidenceView selection={selection} source={"current"} evidence={gate.currentEvidence} />
    </>}
    <div className="reviews">{gate.reviews.map(review => <article key={review.actorId}>
      <h3>{review.actorId} · {review.vendor}</h3><code>{review.revision}</code>
      <p>{review.claim}</p><EvidenceView selection={selection} source={{ reviewer:review.actorId }} evidence={review.evidence} />
    </article>)}</div>
    {gate.decision && <div><h2>Decision</h2><p>{gate.decision.rationale}</p><p>{gate.decision.defect}</p>
      <p>{gate.decision.actorId} · <code>{gate.decision.revision}</code></p></div>}
    {gate.verified && <section><h2>Verified result</h2><p>{gate.verified.actorId} · <code>{gate.verified.revision}</code></p><EvidenceView selection={selection} source={"verified"} evidence={gate.verified.evidence} /></section>}
    {gate.authority !== "assigned_agent" && !gate.canDecide && !scope.account && ["awaitingInput","stale"].includes(gate.status) &&
      <a href={workUrl({ ...scope, account: true },gate.askId).href}>Open with my account</a>}
    {gate.canDecide && gate.authority !== "assigned_agent" && <form onSubmit={submit}>
      <p>Deciding as {gate.viewerId}</p>
      <fieldset disabled={Boolean(pending)}><legend>Which findings hold?</legend>
        {([["both_hold","Both hold in their stated scopes"],["accept_first","Accept first finding"],["accept_second","Accept second finding"]] as const).map(([value, label]) =>
          <label key={value}><input type="radio" value={value} name="choice" required />{label}</label>)}
        <label>Reasoning<textarea required name="rationale" maxLength={4000} /></label>
        <label>Defect to fix<textarea required name="defect" maxLength={4000} /></label>
      </fieldset>
      <button disabled={busy}>{pending ? "Retry same decision" : "Record decision"}</button>
      {message && <p role="alert">{message}</p>}
    </form>}
    {!gate.canDecide && <p role="status">{gate.status}</p>}
  </>;
}
export function WorkDecisions({ scope }: { scope: Scope }) {
  const [result, setResult] = useState<{ session: Session; gates: Gate[] } | null>(null);
  const [error, setError] = useState("");
  const [refreshCount, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null); setError("");
    let timer: ReturnType<typeof setTimeout>;
    async function observe() {
      try {
        const session = await roomBrowserSession(scope, controller.signal);
        const res = await session.request(endpoint(scope));
        if (!res.ok) throw new Error([401,403,404].includes(res.status) ? "This decision is unavailable to this session." : "Room could not read these decisions.");
        const body = await res.json();
        const gates: Gate[] = scope.decision ? [body] : body.items;
        if (!Array.isArray(gates) || gates.some(gate => !gate?.askId || !gate.goal || !Array.isArray(gate.reviews)) ||
            (scope.decision && gates[0]?.askId !== scope.decision)) throw new Error("Room could not verify this decision.");
        if (!controller.signal.aborted) { setResult({ session, gates }); setError(""); }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setResult(null);
          setError(cause instanceof Error ? cause.message : "Unable to reach Room.");
        }
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(observe, 3000);
      }
    }
    void observe();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [scope, refreshCount]);
  return <section className="decision-work">
    {error ? <p role="alert">{error}</p> : !result ? <p role="status">Reading Work…</p> :
      scope.decision ? <Compare key={result.gates[0]?.revision + "/" + result.gates[0]?.viewerId} scope={scope} gate={result.gates[0]!} session={result.session} refresh={() => refresh(n => n + 1)} /> :
      <><h1>Work</h1><nav><a href={workUrl({ ...scope, needsYou: false }).href}>All work</a> · <a href={workUrl({ ...scope, needsYou: true }).href}>Needs you</a></nav>{!scope.needsYou && result.session.account && <DelegateAsk key={result.session.principal} scope={scope} session={result.session} />}<h2>{scope.needsYou ? "Needs you" : "Decisions"}</h2>{result.gates.length ? <ul>{result.gates.map(gate =>
        <li key={gate.askId}><a href={workUrl(scope, gate.askId).href}>{gate.goal}</a><p>{gate.reason} · <code>{gate.revision}</code> · {gate.status === "complete" ? "Verified" : "Unblocks " + gate.unblocks}</p></li>)}</ul> : <p>{scope.needsYou ? "No decisions need your attention." : "No decisions yet."}</p>}</>}
  </section>;
}
