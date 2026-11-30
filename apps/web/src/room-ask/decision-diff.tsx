import { useEffect, useRef, useState } from "react";
import { roomBrowserSession } from "./session";

export type DiffSource = "original" | "current" | "verified" | { reviewer: string };
type Evidence = { diff?: string } | string;
type RecordView = {
  askId: string; revision: string; viewerId: string;
  originalEvidence: Evidence; currentEvidence?: Evidence; verified?: {evidence: Evidence};
  reviews: {actorId: string; evidence: Evidence}[];
};
export type DiffSelection = {
  room: string; origin: string; account?: boolean; askId: string; revision: string; viewerId: string;
};

export function DecisionDiff({ selection, source, patch }: { selection: DiffSelection; source: DiffSource; patch: string }) {
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState(false);
  const [status, setStatus] = useState("");
  const host = useRef<HTMLDivElement>(null);
  const reviewer = typeof source === "object" ? source.reviewer : null;
  const section = typeof source === "string" ? source : null;
  const { room, origin, askId, revision, viewerId, account } = selection;
  useEffect(() => {
    if (!open || !host.current) return;
    const controller = new AbortController();
    const container = host.current;
    let dispose: (() => void) | undefined;
    setRaw(false);
    setStatus("Reading diff…");
    async function authorize() {
      const session = await roomBrowserSession({room, origin, account},controller.signal);
      const url = new URL("/api/rooms/" + encodeURIComponent(room) + "/decision-gates/" + encodeURIComponent(askId),origin);
      const res = await session.request(url);
      if (!res.ok) throw Error();
      const gate: RecordView = await res.json();
      const evidence = section === "original" ? gate.originalEvidence : section === "current" ? gate.currentEvidence :
        section === "verified" ? gate.verified?.evidence : gate.reviews.find(r => r.actorId === reviewer)?.evidence;
      if (gate.askId !== askId || gate.revision !== revision || gate.viewerId !== viewerId ||
          !evidence || typeof evidence === "string" || evidence.diff !== patch) throw Error();
    }
    async function load() {
      await authorize();
      if (controller.signal.aborted) return;
      const renderer = await import("./patch-viewer").catch(() => null);
      // The chunk may have spent seconds in transit. Recheck before either
      // rendering path can paint data from the earlier grant.
      await authorize();
      if (controller.signal.aborted) return;
      try {
        if (!renderer) throw Error();
        const { showPatch } = renderer;
        if (controller.signal.aborted) return;
        dispose = showPatch(container, patch);
      } catch {
        if (!controller.signal.aborted) setRaw(true);
      }
      if (!controller.signal.aborted) setStatus("");
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setStatus("This diff is unavailable.");
    });
    return () => { controller.abort(); dispose?.(); container.replaceChildren(); };
  }, [open, room, origin, account, viewerId, askId, revision, section, reviewer, patch]);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Diff</summary>
    {open && <><div ref={host} />{status && <p role="status">{status}</p>}{raw && <pre>{patch}</pre>}</>}
  </details>;
}
