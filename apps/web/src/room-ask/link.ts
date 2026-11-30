const id =
  /^(?!constructor$|prototype$|__proto__$)[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;

export function parseRoomAskLink(raw: string) {
  try {
    const url = new URL(raw);
    const local = ["localhost", "[::1]", "127.0.0.1"].includes(url.hostname);
    const room = url.searchParams.get("room") ?? "";
    const ask = decodeURIComponent(
      /^#pr-record\/message\/([^/]+)$/.exec(url.hash)?.[1] ?? "",
    );
    if (
      (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username ||
      url.password ||
      !["/", "/room-ask.html"].includes(url.pathname) ||
      url.searchParams.getAll("room").length !== 1 ||
      [...url.searchParams.keys()].some(key => !["account", "room"].includes(key)) ||
      (url.searchParams.has("account") && url.searchParams.getAll("account").join() !== "1") ||
      !id.test(room) ||
      !id.test(ask)
    )
      return null;
    return { origin: url.origin, room, ask, ...(url.searchParams.has("account") ? { account: true } : {}) };
  } catch {
    return null;
  }
}

export function askViewUrl(
  link: NonNullable<ReturnType<typeof parseRoomAskLink>>,
  native = false,
) {
  const url = new URL(native ? "/" : "/room-ask.html", link.origin);
  url.searchParams.set("room", link.room);
  if (link.account) url.searchParams.set("account", "1");
  url.hash = "#pr-record/message/" + encodeURIComponent(link.ask);
  return url;
}

// A cookie's host scope has no port component. A separate application on the
// same hostname is not an isolated credential recipient merely by changing ports.
export function supportsRoomDestination(launcher: URL, destination: URL) {
  return (
    launcher.origin === destination.origin ||
    launcher.hostname.replace(/\.$/, "") !==
      destination.hostname.replace(/\.$/, "")
  );
}

export function parseWorkLink(raw: string) {
  try {
    const url = new URL(raw);
    const keys = ["room", "decision", "needsYou", "account"];
    const params = url.searchParams;
    const needsYou = params.has("needsYou");
    if (url.hash || (needsYou && params.get("needsYou") !== "1") ||
        [...params.keys()].some(key => !keys.includes(key) || params.getAll(key).length !== 1)) return null;
    const decision = params.get("decision");
    if (decision !== null && !id.test(decision)) return null;
    params.delete("decision");
    params.delete("needsYou");
    url.hash = "#pr-record/message/" + (decision ?? "work");
    const scope = parseRoomAskLink(url.href);
    return scope && { origin: scope.origin, room: scope.room, account: scope.account, decision, needsYou };
  } catch { return null; }
}

export function workUrl(scope: { origin: string; room: string; account?: boolean; needsYou?: boolean }, decision?: string | null) {
  const url = new URL("/room-ask.html", scope.origin);
  url.searchParams.set("room", scope.room);
  if (scope.needsYou && !decision) url.searchParams.set("needsYou", "1");
  if (scope.account) url.searchParams.set("account", "1");
  if (decision) url.searchParams.set("decision", decision);
  return url;
}
