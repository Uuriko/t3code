import { useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { askViewUrl, parseRoomAskLink } from "./link";
import "./style.css";

type Selection = NonNullable<ReturnType<typeof parseRoomAskLink>>;
type Read = {
  roomId: string;
  viewerId: string;
  request: {
    id: string;
    requesterId: string;
    recipientId: string;
    openingEventId: string;
    status: string;
    progressState?: string;
    progressNote?: string;
  };
  page: {
    items: {
      kind: string;
      eventId: string;
      message?: { body: string | null };
    }[];
  };
  current: { hostAttempt?: { state: string; updatedAt: number } };
};

const hostStates: Partial<Record<string, string>> = {
  working: "Reserved",
  unknown: "Connection stale",
  needs_attention: "Needs attention",
  result_ready: "Result saved, awaiting delivery",
  delivered: "Delivered",
};

function OpenAsk() {
  const [error, setError] = useState("");
  function open(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = event.currentTarget.querySelector("input");
    const link = parseRoomAskLink(input?.value.trim() ?? "");
    if (!link) return setError("Enter a Room link to the original Ask.");
    window.location.assign(askViewUrl(link).href);
  }
  return (
    <section>
      <h1>Open a Room Ask</h1>
      <form onSubmit={open}>
        <label htmlFor="ask-link">Ask link</label>
        <input id="ask-link" type="url" required autoComplete="off" />
        <button>Open Ask</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </section>
  );
}

function SelectedAsk({ selection }: { selection: Selection }) {
  const [record, setRecord] = useState<Read | null>(null);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { origin, room, ask } = selection;
    setRecord(null);
    setError("");
    async function read() {
      // Cookies stay at the Room serving this page. Neither the donor server
      // nor an agent, proxy, or cross-origin API receives an access credential.
      const url = new URL(
        "/api/rooms/" + encodeURIComponent(room) + "/reply-context",
        location.origin,
      );
      url.search = new URLSearchParams({
        requestMessageId: ask,
        limit: "1",
      }).toString();
      if (origin !== location.origin)
        throw new Error("Open this Ask on its Room.");
      const res = await fetch(url, {
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        signal: controller.signal,
      });
      if ([401, 403, 404].includes(res.status))
        throw new Error(
          "This Ask is unavailable to this session. Open it in Room to check access.",
        );
      if (!res.ok) throw new Error("Room could not read this Ask.");
      const value = (await res.json()) as Read;
      if (
        value.roomId !== room ||
        value.request?.id !== ask ||
        !value.current ||
        !value.viewerId ||
        ![value.request.recipientId, value.request.requesterId].includes(
          value.viewerId,
        ) ||
        !value.page?.items?.some(
          (entry) =>
            entry.kind === "opened" &&
            entry.eventId === value.request.openingEventId,
        )
      )
        throw new Error("Room could not verify this Ask.");
      if (!controller.signal.aborted) setRecord(value);
    }
    void read().catch((cause) => {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : "Unable to reach Room.",
        );
    });
    return () => controller.abort();
  }, [selection, revision]);
  const opening = record?.page.items.find((item) => item.kind === "opened")
    ?.message?.body;
  const host = record?.current.hostAttempt;
  return (
    <section>
      <nav>
        <a href={askViewUrl(selection, true).href}>Open in Room</a>
        <button
          type="button"
          onClick={() => refresh((previous) => previous + 1)}
        >
          Refresh
        </button>
      </nav>
      <h1>Ask</h1>
      {error ? (
        <p role="alert">{error}</p>
      ) : !record ? (
        <p role="status">Reading Ask…</p>
      ) : (
        <>
          <p className="ask-body">
            {opening ?? "The opening message is unavailable."}
          </p>
          <dl>
            <dt>Request</dt>
            <dd>{record.request.status}</dd>
            <dt>Recipient</dt>
            <dd>{record.request.recipientId}</dd>
            <dt>Host attempt</dt>
            <dd>
              {host
                ? (hostStates[host.state] ?? "Unknown")
                : "No recorded attempt"}
            </dd>
            {record.request.progressState && (
              <>
                <dt>Recipient activity</dt>
                <dd>{record.request.progressState.replaceAll("_", " ")}</dd>
              </>
            )}
            {record.request.progressNote && (
              <>
                <dt>Latest update</dt>
                <dd>{record.request.progressNote}</dd>
              </>
            )}
          </dl>
        </>
      )}
    </section>
  );
}

const root = createRoot(document.getElementById("room-ask")!);
function render() {
  const link = parseRoomAskLink(location.href);
  root.render(
    link ? <SelectedAsk key={location.href} selection={link} /> : <OpenAsk />,
  );
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) root.render(null);
  else render();
});
window.addEventListener("hashchange", render);
window.addEventListener("pagehide", () => root.render(null));
window.addEventListener("pageshow", render);
render();
