type Scope = { origin: string; room: string; account?: boolean };

export async function roomBrowserSession(scope: Scope, signal: AbortSignal) {
  if (scope.origin !== location.origin) throw new Error("Open this Ask on its Room.");
  const options: RequestInit = {
    credentials: "same-origin", redirect: "error", cache: "no-store", signal,
  };
  const unavailable = "This Ask is unavailable to this session. Open it in Room to check access.";
  const headers = new Headers();
  let csrf: string | undefined;
  let account = Boolean(scope.account);
  let principal = "";
  if (!account) {
    const res = await fetch("/api/session", options);
    if (!res.ok && ![401, 403].includes(res.status)) throw new Error("Room could not verify this session.");
    const session = res.ok ? await res.json() : null;
    account = session?.roomId !== scope.room;
    if (!account) csrf = session.csrf;
  }
  if (account) {
    const res = await fetch("/api/account-session", options);
    if (!res.ok) throw new Error(unavailable);
    const session = await res.json();
    if (!session.authenticated || !session.account?.id || !session.sessionBinding) throw new Error(unavailable);
    principal = session.account.id;
    headers.set("X-Project-Room-Auth", "account");
    headers.set("X-Session-Binding", session.sessionBinding);
    csrf = session.csrf;
  }
  return {
    account, principal,
    async request(resource: URL, body?: object) {
      if (resource.origin !== scope.origin || !resource.pathname.startsWith("/api/rooms/" + encodeURIComponent(scope.room) + "/"))
        throw new Error("Open this Ask on its Room.");
      if (body === undefined) return fetch(resource, { ...options, headers });
      if (!csrf) throw new Error("Refresh to confirm your current Room session.");
      const writeHeaders = new Headers(headers);
      writeHeaders.set("Content-Type", "application/json");
      writeHeaders.set("X-CSRF-Token", csrf);
      return fetch(resource, { ...options, headers: writeHeaders, method: "POST", body: JSON.stringify(body) });
    },
  };
}
