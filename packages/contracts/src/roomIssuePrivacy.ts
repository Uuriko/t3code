/** The Room integration uses the stable Room and Ask IDs as scope and key. All display
 * content, including a tracker-supplied URL, is scoped to the reader who fetched it. */
export const ROOM_TRACKER = "room";
export const ROOM_HANDOFF_REFUSAL =
  "Open the original Ask in Project Room on the other Host. Its private conversation cannot be transferred.";

export function issueLinkPresentation(link: {
  readonly tracker: string;
  readonly url: string;
  readonly displayKey: string;
  readonly title: string;
}) {
  if (link.tracker === ROOM_TRACKER) {
    // An authorized detail read supplies the live navigation target.
    return { url: "about:blank", displayKey: "Ask", title: "Room Ask" };
  }
  return { url: link.url, displayKey: link.displayKey, title: link.title };
}

/** A native link can open the Hub without moving the current session's title or body. */
export function roomIssueTarget(link: { host: string; scope: string; key: string }) {
  try {
    const url = new URL("https://" + link.host);
    // A tracker host is a bare authority. Do not promote paths or embedded userinfo to links.
    if (
      url.host !== link.host ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return "about:blank";
    }
    if (
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
      url.hostname.endsWith(".localhost")
    ) {
      url.protocol = "http:";
    }
    url.pathname = "/room-ask.html";
    url.searchParams.set("room", link.scope);
    url.hash = "#pr-record/message/" + encodeURIComponent(link.key);
    return url.href;
  } catch {
    return "about:blank";
  }
}

/** Room's Host runner reserves this exact launch label before executing an Ask. */
export function roomHostTitle(title: string) {
  return /^room-ask-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(title);
}

// MCP text blocks and a copied JSON receipt can also be embedded in prose.
// Visit balanced JSON object spans once, respecting escaped braces in excerpts.
function* embeddedObjects(text: string) {
  let depth = 0,
    start = 0,
    quoted = false,
    escaped = false;
  for (let index = 0; index < text.length; index++) {
    const c = text[index];
    if (depth && quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === "{") {
      if (depth === 0) start = index;
      depth++;
    } else if (depth && c === '"') quoted = true;
    else if (depth && c === "}" && --depth === 0) {
      const candidate = text.slice(start, index + 1);
      if (candidate.includes("requestMessageId")) {
        try {
          yield JSON.parse(candidate);
        } catch {
          /* Plain prose can include braces. */
        }
      }
    }
  }
}

// Recognize Room-published envelopes, including the two MCP result encodings.
// Ordinary JSON, and other tools with a view named catch_up, remain portable.
export function containsRoomHostContext(text: string): boolean {
  if (!text.includes("requestMessageId")) return false;
  const stack: unknown[] = [text];
  while (stack.length) {
    const value = stack.pop();
    if (typeof value === "string") {
      if (value.includes("requestMessageId"))
        for (const object of embeddedObjects(value)) stack.push(object);
      continue;
    }
    if (value === null || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    if (typeof row.requestMessageId === "string") {
      if (
        typeof row.hostInstruction === "string" &&
        Array.isArray(row.conversation) &&
        Object.hasOwn(row, "goal")
      )
        return true;
      const pointer = row.fullRead as
        | { tool?: unknown; arguments?: { requestMessageId?: unknown; view?: unknown } }
        | undefined;
      if (
        row.view === "catch_up" &&
        typeof row.roomId === "string" &&
        typeof row.text === "string" &&
        pointer?.tool === "room_read_request" &&
        pointer.arguments?.requestMessageId === row.requestMessageId &&
        pointer.arguments?.view === "full"
      )
        return true;
    }
    for (const child of Object.values(row)) stack.push(child);
  }
  return false;
}
