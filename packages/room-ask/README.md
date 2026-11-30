# Room Ask in T3 Web

The T3 command palette action **Open a Room Ask** opens the link reader. It accepts a canonical Room message permalink. The browser changes to the Room’s origin before any API request. The reader accepts only an authorized formal Ask and reads its opening, current request state and Host attempt. **Open in Room** returns to the conversation.

The full T3 web build includes `room-ask.html`. To mount the same reader on a Room Hub without shipping the rest of T3 Web, use an empty output directory:

```sh
node packages/room-ask/build.mjs /path/to/empty-output
node packages/room-ask/verify.mjs /path/to/empty-output /path/to/room-source
```

The builder uses the pinned web workspace's React, React DOM and Vite versions. Serve exactly `/room-ask.html` and its generated `/room-ask-assets/` files on the Hub. Serve source maps and other T3 assets only under the deployment’s own policy. Keep the Hub’s session cookies, content security policy, same-origin API and existing authorization in place. The reader cannot sign a new user in. An unauthenticated reader can use **Open in Room** to enter their existing session. The shared link grants no permissions.

The verification starts a disposable Room, creates a genuine private Ask through Room commands, claims it, and uses Chromium with a separate launcher hostname. It checks the participant sees both Host states, an unrelated signed-in member receives a denial, and the launcher receives neither session credentials nor API calls. The Room checkout needs the party-scoped `current.hostAttempt` API and its normal test dependencies. Verification uses real localhost credential exchange and removes all fixture state.

The contributor web entry is Room-owned. T3 provider packages, orchestration, permissions and the authenticated T3 client are unchanged by this integration.
