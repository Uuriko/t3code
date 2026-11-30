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
      [...url.searchParams.keys()].join() !== "room" ||
      !id.test(room) ||
      !id.test(ask)
    )
      return null;
    return { origin: url.origin, room, ask };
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
  url.hash = "#pr-record/message/" + encodeURIComponent(link.ask);
  return url;
}
