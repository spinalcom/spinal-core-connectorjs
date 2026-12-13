## What is spinalcore?

SpinalCore is a library built for Fog computing that synchronizes objects in real-time.

## Features

- **Fog computing ready** - SpinalCore runs on IoT gateways, development cards, edge servers and provide every fog application components required: database, event manager, replication system, etc.
- **Simple & Fast** - SpinalCore allows you to design and implement flexible IoT system in minutes. It offer open, simple and documented APIs.
- **Interoperable** - SpinalCore enable powerful virtualization, object management, data replication and workflow orchestration between all your devices and applications.

## Installation

```
npm install -S https://github.com/spinalcom/spinal-core-connectorjs
```

## QuickStart

For a quick start, checkout the files in the folder [example](https://github.com/spinalcom/spinal-core-connectorjs/blob/master/example):

- [publisher](https://github.com/spinalcom/spinal-core-connectorjs/blob/master/example/publisher.ts)
- [publisherWithAuthOrgan](https://github.com/spinalcom/spinal-core-connectorjs/blob/master/example/publisherWithAuthOrgan.ts)
- [subcriber](https://github.com/spinalcom/spinal-core-connectorjs/blob/master/example/subscriber.ts)
- [subscriberWithAuthOrgan](https://github.com/spinalcom/spinal-core-connectorjs/blob/master/example/subscriberWithAuthOrgan.ts)
- [subscriberWithAuthBrowser](https://github.com/spinalcom/spinal-core-connectorjs/blob/master/example/subscriberWithAuthBrowser.ts)

## Connection to the hub : outages and restarts

The hub keeps its sessions in memory, so a restarted hub no longer knows the
session of a program. The connection keeps going instead of giving up
(`src/FileSystem/HubConnection.ts`) :

- **the hub is not up yet** : the connection waits for it.
- **the hub does not answer** : the program keeps running with what it has in
  memory ; what could not be sent is kept, and sent once the hub answers again.
  A model changed many times meanwhile is kept once and sent with its last
  state, and what the program asked meanwhile (loads...) is sent after it, so
  the memory used during an outage depends on the number of models changed,
  not on the number of changes. It is only kept in memory : an outage the
  program does not survive (crash, restart) loses it.
  A long poll left unanswered (a dead TCP connection) is sent again.
- **the hub restarted** : the connection opens a new session with the
  credentials of `spinalCore.connect`, sends what changed meanwhile, then loads
  back the models in memory. They keep their instances, so the references and
  the binds of the program stay valid, they get the changes the other programs
  made meanwhile, and the hub sends their changes again.
- a restarting hub drops the changes it acknowledged during its last seconds :
  the connection sends again the ones the program made during the last
  `replay_window` before the hub stopped answering.

The `[hub]` lines of the logs follow it, and `getConnectionStatus()` gives its
state (`connecting`, `connected`, `disconnected`, `reconnecting`, `resyncing`,
`closed`) :

```ts
const conn = spinalCore.connect(`http://${user}:${password}@${host}:${port}/`);
conn.getConnectionStatus(); // { state, since, hub, disconnections, sessionsOpened, lastError, lastResync }

// called on every change of state ; the default one shows the popup in a browser
FileSystem.onConnectionStateChange = (status, fs) => console.log(status.state);
```

`FileSystem.onConnectionError(code)` is now only called when the connection
gives up : `auto_reconnect` turned off, or a connection opened with a session id
(no credentials to open another one). Its default handler still exits the
process in Node, so a handler exiting on any code no longer stops the program
during an outage it recovers from.

```ts
FileSystem.auto_reconnect = true;       // false : give up like before (after _timeout_reconnect, or when the hub restarts)
FileSystem.poll_timeout = 120000;       // ms a long poll may stay unanswered, the hub answers them every 30s
FileSystem.send_timeout = 600000;       // ms a request sending data may stay unanswered, 0 waits forever
FileSystem.reconnect_max_delay = 10000; // longest wait between two attempts to reach the hub
FileSystem.resync_batch_size = 1000;    // models loaded back per request after the hub restarted
FileSystem.replay_window = 10000;       // ms of local changes sent again after the hub restarted, 0 disables it
FileSystem.max_batch_size = 1000000;    // characters a request sending data aims at, the changes left wait for the next one
```

## Channel over a WebSocket (2.8.0, SpinalHub 4.6 alpha)

A hub started with `--websocket on` names `websocket` in its answers. The connector then opens a WebSocket to
`/sceen/_` once its session is open (by a POST, as before), sends `s <session>` as its first message and, once the hub
took the session, gets the pushes of the hub through it and sends its requests there (the changes, the loads, binary
or text commands) instead of a long poll and a POST each. The files (Path), the time series and the account commands
stay HTTP. Browsers use their WebSocket, Node 22 and later its global one ; an older Node keeps the long poll.

- **the socket closes** (the hub stopped, the network, a proxy) : the long poll takes over at once. A request sent
  through the socket and not answered is sent again by POST at once, as a POST whose answer was lost (a value sent
  twice is harmless) ; then the models in memory are loaded back with the load-if-different hashes (`H`, only what
  differs : the last push may have been lost), in full from a hub without resync hashes ; then the socket is opened
  again after 1 s, 2 s, 4 s ... 60 s (from 1 s again after a minute open). `getConnectionStatus().lastResync.after`
  says `websocket` for these.
- the hub no longer knows the session (`4401`) : a new session, as on a 401. Another socket took the session (`4409`,
  another tab sharing it) : the long poll, not fought for, until a new session.
- an upgrade that fails 3 times in a row while the hub answers (no WebSocket behind this url : a proxy without
  `upgrade=websocket`) : the long poll for an hour, or until a new session.
- a request over `FileSystem.websocket_message_max` bytes (15 MB, under the 16 MB of `--websocket-message-mb`) goes by
  POST ; once the hub closed the socket for one (`1009`, a lower limit on the hub, or a socket lost with a request of
  more than 1 MB unanswered), the requests of more than 1 MB of that connection go by POST.
- a socket quiet for `websocket_idle_check` ms is checked with an empty request : no answer within
  `websocket_check_timeout` ms and it is closed (a connection dead without a close : a NAT, a proxy).
- the answers of the socket are binary : with `FileSystem.answer_format` other than `binary` the long poll is used.

```ts
FileSystem.websocket = false;            // the long poll only (SPINAL_WEBSOCKET=0 in the environment, Node)
spinalCore.connect(url, undefined, { websocket: false }); // the long poll only for this connection
conn.getConnectionStatus().channel;      // 'websocket' or 'long poll' ; .websockets : { opened, closed }
FileSystem.websocket_message_max = 15000000; // bytes of a request through the socket at most, the larger go by POST
FileSystem.websocket_idle_check = 60000;     // ms without a frame before the socket is checked, 0 : never
FileSystem.websocket_check_timeout = 20000;  // ms the check may take before the socket is closed
```

Over HTTPS the socket is `wss://`, with the client certificate below (Node 22 : a dispatcher of its undici built with
it ; a Node whose WebSocket can't take one keeps the long poll).

## Client certificates (Node)

A hub with native TLS (SpinalHub 4.6.3, `--tls-cert`) may ask for a client certificate (`--tls-client-cert optional`
or `required`, with `--tls-ca`). A Node program presents one, as PEM files :

```ts
spinalCore.connect(`https://${user}:${password}@hub.example:8443/`, undefined, {
  tls: { cert: '/etc/organ/cert.pem', key: '/etc/organ/key.pem', ca: '/etc/organ/ca.pem' },
});
FileSystem.tls = { cert, key, ca, passphrase }; // every connection without its own, and the account commands
FileSystem.tls_check_interval = 1000;          // ms between two checks of the files
```

or `SPINAL_TLS_CERT`, `SPINAL_TLS_KEY`, `SPINAL_TLS_CA` (and `SPINAL_TLS_PASSPHRASE`) in the environment, read when
neither is set. `ca` : the authorities the certificate of the hub is checked against, instead of the ones of the
system (a private authority). The certificate goes with every request of the connector to the hub : the session and
the long poll, the WebSocket (`wss`), the files of the Paths, the account commands (`spinalCore.auth`,
`createSession`, `SpinalUserManager`, with `FileSystem.tls` or the environment).

The files are read again when they change (their date, size or inode, checked at most every
`tls_check_interval` ms) : a short-lived certificate renewed in place is used by the next connections, without
restarting the program ; the connections open keep the certificate they started with, which the hub accepted. Files
that can't be used (a key of another certificate, a key written before its certificate) keep the previous ones, with
one line in the logs ; at the start, the requests fail and are tried again, said by `getConnectionStatus().lastError`.
The logs name the files, never their contents. Browsers present the certificates of the browser : nothing to set.

## Files (Path models)

A `Path` holds a file stored next to the database of the hub. It is sent once
the hub gave the Path its id, and read back with `download()` :

```ts
const path = new Path(file);            // a File / Blob in a browser, a Buffer in Node
spinalCore.store(conn, new File('report.pdf', path), '/__users__/admin/report.pdf');
path.remaining.get();                   // bytes not sent yet : counts down while the file goes, 0 once the hub has it

const data = await path.download();     // Buffer in Node, Uint8Array in a browser
const blob = await path.downloadBlob(); // a Blob, typed as the hub serves it (browser)
await path.saveAs('report.pdf');        // into the downloads of the browser
await path.saveAs('big.iso', { direct: true }); // the browser downloads it itself, without holding it in memory
await path.download({ onProgress: (loaded, total) => console.log(loaded, total), signal: controller.signal });
```

`downloadPath(path | serverId, options)`, `downloadPathBlob` and
`savePathAs` do the same from a server id.

For what cannot send a header, or fetches the file itself :

```ts
img.src = path.fileUrl();               // or pathFileUrl(serverId) : ?u=<id>&s=<session> for the hubs from 4.3.0
const { url, headers } = path.fileRequest(); // or pathFileRequest(serverId) : the session in X-Spinal-Session
await axios.get(url, { headers, responseType: 'arraybuffer' });
```

A hub started with `--files-need-session` (4.3.0 and later) refuses a file read
without the session. The hubs before 4.3.0 get no session with a file : they
take any `GET` with `s=` for a long poll. The URL holds the session of the moment
: compute it again after a reconnection.

Through network interruptions :

- an upload cut or stalled is sent again from the start (the hub keeps the file
  it had until an upload is complete, from 4.3.0) ; given up after
  `transfer_retries` failures in a row, or at once when the hub refuses it :
  `path.upload_error` says why and `path.upload()` tries again.
- an interrupted download resumes where it stopped when the hub can send the
  rest of the same file (4.3.0 and later), else starts again ; it rejects with a
  `PathTransferError` when the hub has no file for the Path (its upload is not
  finished : status 404) or after `transfer_retries` failures in a row.
- a session the hub lost (restart) is opened again, as for the long poll.

The session goes in the `X-Spinal-Session` header (hubs from 4.3.0 : the
session stays out of the URLs), and in the URL for the older hubs, except for
the files : they took a GET with `s=` for a long poll. A page on another origin
than the hub gives it in the URL, to avoid a CORS preflight.

```ts
FileSystem.transfer_retries = 8;            // failed attempts in a row before an upload or a download gives up
FileSystem.transfer_stall_timeout = 60000;  // ms without a byte moving before an upload or a download is tried again, 0 waits forever
FileSystem.upload_progress_interval = 1000; // ms between two updates of path.remaining while the file goes, 0 : only once done
```

## Sending the changes

The changed models are written into a request when it leaves, once the hub
answered the previous one : a model the previous request created then has its
real id. Until 2.5.24 they were written when queued, and a change to a model
whose creation was still in flight carried its temporary id, which the hub
only knows in the request that created it (hubs before 4.2.13 dropped such a
change : an attribute, a list item or a pointer lost, or the new value).

- A request aims at `max_batch_size` characters : the changed models left wait
  for the next one, and the new models of a container are created first, the
  container being written once they all have their id. A single value or list
  bigger than that is sent whole.
- A request the hub refuses as malformed (HTTP 400) is not sent again : the
  commands of the program in it are dropped and logged, its loads fail, and the
  changes it carried are sent again alone. No new session is opened.
- A request a proxy refuses as too large (HTTP 413) is sent again alone until
  the proxy takes it : raise its limit (`client_max_body_size` for nginx) or
  lower `max_batch_size`.
- A request answered later than `send_timeout` : the next attempts wait twice
  as long, the hub ran it again on each attempt.
- `add_attr` throws for a name with a space, a comma, a colon, a quote or a
  backslash : the hub can't store it.
- A string with half of a surrogate pair (an emoji cut in two) is sent with
  U+FFFD in its place.
- `share_model` of a model without an id yet (just attached, or attached
  nowhere) waits for the request that creates it (2.5.25 sent it without an
  id, and the hub refused the request).

Each request sending data tells the hub which connector sends it
(`FileSystem.CONNECTOR`, `spinal-core-connectorjs/2.5.26`), in the
`X-Spinal-Connector` header : hub 4.2.14 and later log the connectors older
than they expect, once per session, with the user and the address. When the
page is not on the origin of the hub (a cordova app, an absolute
`FileSystem.url_com`), it goes in the `connector` parameter of the URL
instead : a header would need a CORS preflight, which the hubs before 4.2.14
refuse.

What the program cannot make up for, the hub has to : a restarting hub also
drops some of the models created during its last 5 to 15 seconds, and a crashed
hub loses everything since its last dump. The program then mirrors what the hub
kept, and logs the models of its memory the hub no longer has.

## Answers of the hub

Since 2.7.0 the connector asks the hub to answer in binary (`X-Spinal-Answer: binary`, or `answer=binary` in the
URL from a page on another origin) and applies the answer without `eval`: a page no longer needs `unsafe-eval` in
its Content-Security-Policy for the hubs that answer so (SpinalHub 4.4.0 and later). An older hub answers
JavaScript, which is evaluated as before: the connector reads the format of each answer from its `Content-Type`.

```js
FileSystem.answer_format = 'binary';     // the default
FileSystem.answer_format = 'json';       // readable answers, in the network tab of a browser, while debugging
FileSystem.answer_format = 'javascript'; // the answers of the hubs before 4.4.0, from every hub
```

On a load of 180,000 models (Node 20), the binary answer is 5.4 MB and applied in 360 ms, the JSON one 9.9 MB in
370 ms, the JavaScript one 18.1 MB in 570 ms. An answer changing a model the program does not have is applied
without it (logged); the JavaScript stopped at that model. A malformed answer is applied up to the fault and
logged, like an error of the JavaScript.

The requests go the same way: to a hub that says 4.4.0 or later the changes are written in binary
(`Content-Type: application/x-spinal-commands`), about half the size of the text and written 3 times faster; the
session is opened in text, and a request the hub refuses in binary is sent again in text (an older hub after a
restart).

```js
FileSystem.request_format = 'binary'; // the default
FileSystem.request_format = 'json';   // readable requests while debugging
FileSystem.request_format = 'text';   // the requests of before, to every hub
```

A value comes back as the number the program wrote: with SpinalHub 4.4.0, an integer of 20 or 21 digits, `Infinity`
and `-Infinity` are kept (older hubs stored 1e20 as 7766279631452241920 and Infinity as 0), and every value is read
as the decimal literal it was written with (older hubs gave `man*(10**exp)`, which turns 856.9 into
856.9000000000001).

A load (`FileSystem.load`, `load_ptr`) from a hub 4.4.0 or later comes through the long poll, in chunks of 4 MB: the
request answers at once, so the other changes of the program are not held behind a large load, and the hub no longer
builds the whole load in memory. The callback comes when every model of the load is applied, in the order the loads
were asked; a model that does not exist gets its error callback at once, as before.

```js
FileSystem.load_channel = true;  // the default
FileSystem.load_channel = false; // loads in the answer of the request, as with the hubs before 4.4.0
```

Several users changing the same item at the same moment all end with the value the hub keeps. Before, a change sent by
the program could reach the hub just after the hub had sent the program an older value of that item: the older value
replaced the change on the screen, and the hub, which kept the change, never sent it back. The program kept the older
value until the next change of the item. With SpinalHub 4.4.0, in binary or JSON, the hub says the order of the changes
and of the values it sends: a value older than a change of the program not answered yet is dropped. Nothing to set.

After a restart of the hub, the program loads back every model it holds, in full. A check mode prepares loading back
only what changed: the program sends the hash of what it holds, the hub (SpinalHub 4.4.0 with resync hashes) says what
it has the same, the models are still loaded in full, and the program checks that nothing the hub said was the same
changed. It logs what would have been saved and any difference the hashes missed, which must stay at 0. With `on`, the
hub sends only what differs, and the later changes of everything as before; a hub without resync hashes loads in full.

```js
FileSystem.resync_hashes = 'check'; // or SPINAL_RESYNC_HASHES=check in the environment (Node)
FileSystem.resync_hashes = 'on';    // only what differs is sent back (SPINAL_RESYNC_HASHES=on)
FileSystem.resync_hashes = 'off';   // the default
```

A list of many small items (more than twice `FileSystem.resync_hash_branch` models) is also sent in chunks of
consecutive items to a hub that hashes them (SpinalHub 4.5.0, `resync-chunks`): one item changed meanwhile no longer
brings the whole list back (a root list of 20,000 nodes: 287 KB instead of 12.8 MB for one changed value).

### Several programs on the same list or counter

Each program writes the whole value of a model: two programs pushing to the same list at once kept one item, two
adding 1 to the same value gave one more. With SpinalHub 4.5.0 (`list-ops`, `add`), `push`, `remove` and `remove_ref`
on a list and `add` on a `Val` go to the hub as such, and every change is kept (six programs pushing at once: six
items; five adding 1 forty times: 200). Any other change of a list (`splice`, `insert`, `set`...) writes it whole,
as before; so does a `set` of the value. Only with binary or JSON requests (the default). To write whole values
always:

```js
FileSystem.merge_ops = false;
```

## Models in memory

A program keeps every model it loaded from the hub. Since 2.5.27 it can keep
more of them, and since 2.5.28 in less memory : the preload of an api-bos-config
loading 11.1 million models froze at 8.4 million with 2.5.26. It ends with 3.8
GB of heap with 2.5.27 (360 bytes per model), and 2.6 GB with 2.5.28 (249
bytes per model), under the 4 GB Node gives by default.

- **the models by server id** : `FileSystem._models` spreads them over 64
  Maps. V8 makes an object with more than 2^23 keys unusable (each new key
  takes seconds), and a Map refuses its 2^23th entry. `FileSystem._objects[id]`
  works as before, through a proxy, but `Object.keys` and `for...in` on it are
  slow, take a lot of memory and throw past 2^23 models : walk the models with
  `FileSystem.forEachModel((model, serverId) => ...)`.
- **shared arrays** (`ModelArrays`) : the models with the same attribute names
  share one `_attribute_names` (a graph has a few hundred lists of names), the
  brothers having only the same parent share one `_parents`, and the models
  without a process share one empty `_processes`. These arrays are frozen : the
  connector gives a model that changes another array, it never changes a shared
  one. An array read before a change is the one of before, and changing one
  outside the connector throws. A model with more than
  `ModelArrays.max_shared_names` (32) attribute names, a big map or set, keeps
  an array of its own, and so do the lists of names past the first
  `ModelArrays.max_layouts` (16384).
- the arrays of their own the models of an answer of the hub keep (several
  parents, more names than `max_shared_names`) hold only what they need : V8
  gives an array 17 slots at its first push, and most of these models never
  change. A later change grows them again.

`npm test` runs the models in memory without a hub, the decoders of the answers (`SPINAL_SLOW_TESTS=1` also
fills the table past 2^23 models), the connection through restarts of a
throwaway hub, and the batches of changes sent to it through a proxy that
delays or refuses them. The hub is started on free ports with an empty
database : set `SPINALHUB_BIN` to a spinalhub binary. `SPINALHUB_TLS_BIN` (a hub with native TLS, 4.6.3) runs the
client certificate tests, `SPINALHUB_WS_BIN` (a hub with the WebSocket channel) the WebSocket ones (the certificates
are made with `openssl`) ; `SPINALHUB_ARGS='--websocket on'` with such a hub in `SPINALHUB_BIN` runs the tests of the
connection through restarts over the WebSocket. On a shared machine, `SPINAL_TEST_PORTS=18800-18899 NODE_OPTIONS=--require=./test/ports.js`
with `node --test --test-concurrency=1` and the files of `npm test` keeps the hubs and servers of the tests in that
range of ports.

## What a hub can make the program do

The connector treats what a hub answers as data, except the JavaScript answers of the hubs before 4.4.0, which are
run with `eval`. Since 2.7.3 :

- **JavaScript answers** : a hub that says, in the answer opening the session, that it answers in binary or JSON
  (SpinalHub 4.4.0 and later) gets its JavaScript answers refused until the next session : they are not run, the
  request is tried again later, as when the hub does not answer. A hub before 4.4.0 still answers JavaScript, run
  as before. To refuse every JavaScript answer (every hub of the program is 4.4.0 or later, answering binary or
  JSON) :

  ```js
  FileSystem.strict_answers = true; // or SPINAL_STRICT_ANSWERS=1 in the environment (Node)
  ```

  Without it, a hub that pretends to be older than 4.4.0 from the start of a session, or a man in the middle of a
  plain HTTP connection, can still make the program run JavaScript : use HTTPS, and `strict_answers` once the hubs
  are 4.4.0 or later.
- **type names** : a type the program did not register becomes a `Model` whose class has that name ; the name is
  never run as code. A name that is not a plain identifier is not registered in `spinal` (a warning says so).
- **attribute names** : an attribute can't be named `__proto__`, `constructor`, `prototype`, like a field of the
  connector (`_parents`, `_server_id`, `model_id`...) or like a member of the model (`set_or_push`, `trim`,
  `destructor`, `mod_attr`, `toString`, `set`, `get`, `size`...). `add_attr` throws for such a name ; in what
  the hub sends, the attribute is left out, with a warning, and the rest applies.
- **redirects** : a request to the hub (session, long poll, files, account commands in Node) follows one redirect
  only : the upgrade to https of the same host (`http://<host>/` behind a gateway answering `https://<host>/`, port
  80 to 443 or the same port given ; a POST or a PUT only on a 307 / 308, which keep its body). Any other redirect
  (another host, https to http, another port, a second hop) is an error of the request : it sent the request again
  there with its body (the `U user password` opening a session). In a browser the redirects are followed by the
  browser itself.
- the password of the hub is no longer in the `sent ->` lines of `FileSystem._disp`.

## API Documentation

https://spinalcom.github.io/spinal-core-connectorjs/

## More info

Visit us in [www.spinalcom.com](http://www.spinalcom.com)

## License

Please read all of the following terms and conditions of the Free Software license Agreement ("Agreement") carefully.
This Agreement is a legally binding contract between the Licensee (as defined below) and SpinalCom that sets forth the terms and conditions that govern your use of the Program. By installing and/or using the Program, you agree to abide by all the terms and conditions stated or referenced herein.
If you do not agree to abide by these terms and conditions, do not demonstrate your acceptance and do not install or use the Program.

[Full License Agreement](http://resources.spinalcom.com/licenses.pdf)
