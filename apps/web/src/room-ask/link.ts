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
