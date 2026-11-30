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

/** Room's Host runner reserves this exact launch label before executing an Ask. */
export function roomHostTitle(title: string) {
  return /^room-ask-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(title);
}

export function containsRoomHostContext(text: string) {
  if (!text.includes('"requestMessageId"') || !text.includes('"hostInstruction"')) return false;
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value.requestMessageId === "string" &&
      typeof value.hostInstruction === "string" && Array.isArray(value.conversation) &&
      Object.hasOwn(value, "goal");
  } catch {
    return false;
  }
}
