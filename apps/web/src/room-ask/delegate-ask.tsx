import { useEffect, useState, type FormEvent } from "react";
import { workUrl } from "./link";
import { roomBrowserSession } from "./session";

type Session = Awaited<ReturnType<typeof roomBrowserSession>>;
type Role = { memberId: string; displayName?: string; vendor: string };
type Team = { primary: Role; builder: Role; reviewers: Role[]; standby: Role; fixer: Role; verifier: Role };
type Command = { expectedTeam: string; requestId: string; goal: string; settles: string; revision: string; evidence: Record<string, string> };

export function DelegateAsk({ scope, session }: {
  scope: { origin: string; room: string; account?: boolean }; session: Session;
}) {
  const [preview, setPreview] = useState<{team: Team; teamRevision: string} | null>(null);
  const [pending, setPending] = useState<Command | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const url = new URL("/api/rooms/" + encodeURIComponent(scope.room) + "/decision-delegations", scope.origin);
  useEffect(() => {
    let active = true;
    session.request(url).then(async res => {
      const body = res.ok ? await res.json() : null;
      if (active) setPreview(body);
    }).catch(() => { if (active) setPreview(null); });
    return () => { active = false; };
  }, [session, scope.room, scope.origin]);
  if (!preview) return null;
  const team = preview.team;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !preview) return;
    const fields = new FormData(event.currentTarget);
    const field = (name: string) => String(fields.get(name) ?? "").trim();
    const command = pending ?? { requestId: crypto.randomUUID(), expectedTeam: preview.teamRevision,
      goal: field("goal"), settles: field("settles"), revision: field("revision"), evidence: { [field("kind")]: field("evidence") } };
    setPending(command); setBusy(true); setMessage("");
    try {
      const res = await session.request(url, command);
      if (res.status === 422 || res.status === 409) {
        setPending(null); setMessage(res.status === 409 ? "Review the current recipients and submit again." : "Check the revision and keep the combined brief under 2,600 characters."); return;
      }
      if ([401,403,404].includes(res.status)) { setPreview(null); return; }
      if (!res.ok) throw new Error();
      const { askId } = await res.json();
      if (typeof askId !== "string" || !askId) throw new Error();
      location.assign(workUrl({ ...scope, account: true }, askId).href);
    } catch { setMessage("Delivery unconfirmed. Retry to recover this Ask."); }
    finally { setBusy(false); }
  }
  const recipients = [team.primary, team.builder, ...team.reviewers, team.standby, team.fixer, team.verifier].filter((seat, i, seats) => seats.findIndex(s => s.memberId === seat.memberId) === i);
  return <details><summary>Delegate an Ask</summary><form onSubmit={submit}>
    <p>Your brief will be shared with {recipients.map((seat, i) => <span key={seat.memberId} title={seat.memberId}>{i > 0 && ", "}{seat.displayName || seat.memberId} ({seat.vendor})</span>)}.</p>
    <fieldset disabled={Boolean(pending)}>
      <label>What should the team do?<textarea name="goal" required maxLength={1800} /></label>
      <label>What would settle it?<input name="settles" required maxLength={512} /></label>
      <label>Git revision<input name="revision" required pattern="([a-f0-9]{40}|[a-f0-9]{64})" /></label>
      <label>Evidence type<select name="kind"><option value="testOutput">Test output</option><option value="diff">Diff</option></select></label>
      <label>Shared evidence<textarea name="evidence" required maxLength={2600} /></label>
    </fieldset>
    <button disabled={busy}>{pending ? "Retry same Ask" : "Delegate"}</button>
    {message && <p role="alert">{message}</p>}
  </form></details>;
}
