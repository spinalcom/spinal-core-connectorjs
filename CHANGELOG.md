# Changelog

## 2.8.0 (2026-12-13)

- **Channel over a WebSocket** (SpinalHub 4.6 alpha, `--websocket on`, PowerBy `websocket`) : once the session is open
  by a POST, the connector opens a WebSocket to `/sceen/_`, sends `s <session>`, and from the ready frame gets the
  pushes there and sends its requests there (binary or text commands, without the session) instead of a long poll and
  a POST each. Browsers and Node 22+ (global WebSocket) ; an older Node keeps the long poll. On any close the long
  poll takes over at once, a request without its answer is sent again by POST, the models in memory are loaded back
  with the load-if-different hashes (`H`, in full from a hub without them : a push may be lost), and the socket is
  opened again after 1 s, 2 s ... 60 s. `4401` : a new session ; `4409` (another socket took the session) : the long
  poll until a new session ; an upgrade failing 3 times while the hub answers : the long poll for an hour ; `1009` :
  the larger requests go by POST. `FileSystem.websocket` (`SPINAL_WEBSOCKET=0` : off), `spinalCore.connect(url,
  token, { websocket: false })`, `websocket_message_max`, `websocket_idle_check`, `websocket_check_timeout` ;
  `getConnectionStatus()` gives `channel` and `websockets` ; `lastResync.after`.
- **Client certificates (mTLS), Node** : for a hub with native TLS asking for one (SpinalHub 4.6.3,
  `--tls-client-cert optional|required`). `spinalCore.connect(url, token, { tls: { cert, key, ca, passphrase } })`
  (PEM files), `FileSystem.tls` for every connection and the account commands, or `SPINAL_TLS_CERT`,
  `SPINAL_TLS_KEY`, `SPINAL_TLS_CA`, `SPINAL_TLS_PASSPHRASE`. Every request to the hub presents it : session, long
  poll, WebSocket (`wss`), files of the Paths, `spinalCore.auth` / `createSession`, `SpinalUserManager`. The files are
  read again when they change (`FileSystem.tls_check_interval`, 1 s) : a renewed certificate is used by the next
  connections without a restart ; files that can't be used keep the previous ones, logged by name, never by contents.
  Browsers : no change (the certificates of the browser).
- Tests : `test/mtls.test.js` (`SPINALHUB_TLS_BIN`), `test/websocket.test.js` (`SPINALHUB_WS_BIN`), and
  `test/ports.js` to keep the tests in a range of ports (`SPINAL_TEST_PORTS`).

## 2.7.3 (2026-12-13)

What a hub (or a man in the middle of a plain HTTP connection) sends can no longer:

- **have its JavaScript run when it said it answers binary / JSON** : the connector asks for binary (or JSON) ; a
  hub that says 4.4.0 or later in the answer opening the session gets its JavaScript answers refused (not run,
  the request tried again later) until the next session. New `FileSystem.strict_answers` (or
  `SPINAL_STRICT_ANSWERS=1` in Node, off by default) refuses every JavaScript answer, of any hub.
- **run code through a type name**, in every format (JavaScript, binary, JSON) : a type the program did not
  register was made with `new Function("return class " + name + " extends ...")`. It is now a `Model` subclass
  named with `Object.defineProperty`, never evaluated ; a name that is not a plain identifier (at most 128
  characters, no reserved word) is kept aside instead of being registered in `spinal`, with a warning. A type name
  only finds the classes the program registered (own entries of `_def`, model classes of `spinal`).
- **replace a member of a model** : an attribute named `__proto__`, `constructor`, `prototype`, like a field of the
  connector (`_parents`, `_par`, `_server_id`, `model_id`, `_processes`, `_attribute_names`,
  `_date_last_modification`) or like a member of the model (`set_or_push`, `trim`, `destructor`, `mod_attr`,
  `toString`, `set`, `get`, `size`...) is refused : `add_attr` throws (as for a space), `set_attr` and `_set_state`
  leave it out with a warning (once per type and name) and apply the rest. In the binary and JSON answers a
  `__proto__` key stays a key (refused), it no longer sets the prototype of the map.
- **get the hub login sent to another host** : the requests to the hub follow one redirect only, the upgrade to
  https of the same host (same host name, http to https, port 80 to 443 or the same port ; a POST or a PUT only on
  a 307 / 308) ; every other one (another host, https to http, another port, a second hop) fails the request. The
  account commands (`sendXhr`) go through axios in Node with the same rule, instead of xhr2, which followed every
  redirect with its headers (the token of `createSession`, the session of an admin). The files sent in Node
  (`Path`) follow the same rule.

Also: the password is replaced by `***` in the `sent ->` lines of `FileSystem._disp`.

Still open: without `strict_answers`, a hub that says it is older than 4.4.0 when the session opens (or a man in
the middle of a plain HTTP connection) still gets its JavaScript run ; see the README (What a hub can make the
program do).
