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
process in Node (with exit code 1 since 2.8.1, it was 0: a container that
restarts on failure left the program stopped), so a handler exiting on any
code no longer stops the program during an outage it recovers from.

```ts
FileSystem.auto_reconnect = true;       // false : give up like before (after _timeout_reconnect, or when the hub restarts)
FileSystem.poll_timeout = 120000;       // ms a long poll may stay unanswered, the hub answers them every 30s
FileSystem.send_timeout = 600000;       // ms a request sending data may stay unanswered, 0 waits forever
FileSystem.reconnect_max_delay = 10000; // longest wait between two attempts to reach the hub
FileSystem.resync_batch_size = 1000;    // models loaded back per request after the hub restarted
FileSystem.replay_window = 10000;       // ms of local changes sent again after the hub restarted, 0 disables it
FileSystem.max_batch_size = 1000000;    // characters a request sending data aims at, the changes left wait for the next one
FileSystem.change_delay = 250;          // ms without a new change before the changed models are sent
FileSystem.change_max_delay = 1000;     // ms a change waits at most while changes keep coming, 0: no limit (as before 2.8.1)
FileSystem.send_delay = 20;             // ms without a new command (a load, changes) before the request leaves
FileSystem.send_max_delay = 100;        // ms a command waits at most while commands keep coming, 0: no limit (as before 2.8.1)
FileSystem.send_asks_now = true;        // a load, a search, a read leave after the current task; false: after send_delay (as before 2.8.2)
```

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

- The changed models leave `change_delay` (250 ms) after the last change, so that the changes of a burst leave in
  one request, and at the latest `change_max_delay` (1 s) after the first of them: until 2.8.0 a program changing a
  model more often than every 250 ms, and loading nothing, sent nothing until it paused (and lost it all when it
  stopped first). The request then leaves `send_delay` (20 ms) after the last command queued (a load, changes), at
  the latest `send_max_delay` (100 ms) after the first. Nothing leaves in the middle of a task of the program: what
  it changes without giving the hand back (no `await`, no timer) always leaves together.
- What the program asks the hub and waits for (`load`, `load_ptr`, `load_ptrs`, `load_type`, `load_right`,
  `find_nodes`, a read of a time series) does not wait `send_delay`: the request leaves once the current task of the
  program ended, with the changes made before it. The loads asked in the same task still leave in one request. A
  program loading one model after the other waited 20 ms per load (measured with a hub on the same machine: 24 ms
  per load, 2.5 ms since 2.8.2). `FileSystem.send_asks_now = false` gives the former wait back.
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

### Changes of a list as such (2.8.4 alpha, SpinalHub 4.6.15 alpha)

A list still travelled whole in two cases: to the programs following it (one item pushed to a list of 100,000 items
sent the 100,000 ids to each of them, and each put the 100,000 items in place again), and from the program for any
change that is not a `push` or a `remove`. With a hub that counts the changes of its lists (`list-delta`), a program
receives what changed (the items put in and taken out, and where), and sends its own changes the same way: `insert`,
`unshift`, `splice`, `pop`, `shift`, an item replaced (`set_or_push`), as well as `push` and `remove`. Measured on a list of 100,000 items with a program following it: 79 bytes received per change instead of
680 KB, an `insert` in the middle sent in 71 bytes instead of 595 KB, 12 ms of CPU for the program that makes it
instead of 144 ms, 29 ms until the other program sees it instead of 192 ms.

Nothing to change in a program: same `Lst`, same `bind` callbacks, same order of the items. Each list keeps the
version the hub gave it; a change that does not fit that version (one was missed, the hub started again, the list was
changed here meanwhile) is never applied: the program asks the hub for the whole list. A change at an index made on a
list another program changed in the meantime is refused by the hub, and the list is then written whole as before (the
last one to write wins); pushes and removes merge as they did. More than 64 changes at an index waiting for one
request, a `set` of the list or a long list emptied write it whole.

With an older hub (the feature is not announced) everything goes as before; older connectors on the same hub get
whole lists as before, and follow the same lists. To do without:

```js
FileSystem.list_delta = false;
```

## Graph search on the hub

A hub naming `graph-search` in its `PowerBy` header (SpinalHub 4.6.6 alpha and later) walks the graph of a
SpinalTwin in its own memory and answers server ids, where spinal-model-graph loads every node on the way
(`findInContextByType`, a `dbid` lookup...). Same nodes, same order as the library's walk (breadth first, the root
first; in a context, a relation and its child both in the context). Load the nodes wanted with `load_ptrs`:

```js
const { ids, truncated } = await conn.find_nodes(spatialContext, {
  context: spatialContext,           // a SpinalContext, its server id or its info.id
  types: ['geographicRoom'],         // info.type
  name: { contains: 'réunion', caseInsensitive: true },
  // relations: [...], id: '...', info: { dbid: 1234, bimFileId: '...' }, maxDepth: 3,
  // limit: 10000 (100,000 at most), with: ['id', 'name', 'type'] (the info texts of each node, in meta)
});
const rooms = await conn.load_ptrs(ids); // one request; undefined for an id the hub no longer has
```

The root (and a context given as a model or a server id) must be loaded by the session, unless the user is an admin.
`find_nodes` rejects with a `GraphSearchError` whose `code` is `unsupported` on a hub without the feature (an older
hub: walking the graph on the client stays possible, it is the caller's choice), `refused` (root or context not
loaded), `unknown` (no such root or context), `bad-query` or `timeout`: no answer within 60 s
(`FileSystem.find_timeout`, or `find_nodes(root, query, { timeout: ms })` for one search, 0 to wait forever; an answer
coming later is ignored). `truncated` says the limit, or the budget of the hub (2 s or 2 million nodes walked by
default), stopped the walk early. Details: SpinalHub docs/feature-graph-search.md.

**Node query.** A hub naming `graph-search-data` (SpinalHub 4.6.6 alpha, review) also answers the data of each node
found, filtered and paged, as the API v2 node reads of spinal-organ-api-server give them (`getNodeData`,
`filterNodes`): no node is loaded by the client.

```js
const { ids, items, matched, truncated } = await conn.find_nodes(building, {
  context: spatialContext,
  relations: ['hasGeographicFloor', 'hasGeographicRoom'],
  minDepth: 2, maxDepth: 2,          // the rooms of the floors of the building
  data: { info: 'name,area', attributes: 'Spatial', attributesDate: false, element: 'false', parent: true },
  filter: { 'attributes.Spatial.area': { gte: 20 } }, // the API's filter (object or JSON text)
  offset: 0, limit: 200,             // a page of the API
  // count: true walks past the page to count every match in matched
});
// items: [{ dynamicId, parentDynamicId, info: { name, area }, attributes: { Spatial: { area: '25' } } }, ...]
```

The texts of `data` are the API's query parameters (`info`, `attributes`, `element`, `add-attributes-modification-date`).
On a hub without the feature a node query rejects with `unsupported` before sending anything; `bad-query` carries the
API's 400 message (`Unsupported filter field: info.x`), and `failed` its 500 (a node its code cannot read: a category
without a name...).

**Links** (a hub naming `graph-search-links`). A node can be in several groups of one group context (categories →
groups → items): the API's grouped reads list it once per group. `perParent: true` lists the nodes at `maxDepth` once per
link that reaches them from the depth above, each with that parent (`parentDynamicId`), and pages count the repeated
items; `parents: true` reads the parents of the root (each once, or every link with `perParent`); `relationTypes` keeps
the relations of those types; `data.relation` adds `relationType` and `relationName` to each item (what the grouped
reads group by: not part of the API's item); with `count`, `total` is the number of nodes found before `filter`.

```js
// the items of a group context, once per group
const { items, total } = await conn.find_nodes(groupContext, {
  context: groupContext, minDepth: 3, maxDepth: 3, perParent: true, count: true,
  data: { info: 'name', parent: true }, limit: 200,
});
// the parents of a node, every link with its relation (GET /api/v2/node/{id}/parent-relationships)
await conn.find_nodes(node, { parents: true, perParent: true, relationTypes: ['PtrLst', 'LstPtr', 'Ref'],
  data: { relation: true } });
```

Without the feature, a query using them rejects with `unsupported` before sending anything.

## Nodes of a graph as models of the hub (2.9.0 alpha, SpinalHub 4.7.0 alpha)

A node of spinal-model-graph is about 20 models of the hub, and a relation 12. A hub naming `graph-node` in its
`PowerBy` header (SpinalHub 4.7.0 alpha) keeps a node as one model, `GraphNode`: its `info` (a model as before), its
element, the contexts it is in, its parents and its relations with their children. The connector has the class and its
operations behind an entry point of their own, for the graph library to build on:

```js
const { spinalCore } = require('spinal-core-connectorjs');
const { GraphNode, graph } = require('spinal-core-connectorjs/graph');

const conn = spinalCore.connect('http://168:password@127.0.0.1:7777/');
const building = await spinalCore.load(conn, '/__users__/admin/building'); // a GraphNode
const floor = new GraphNode({ id: 'floor-1', name: 'Floor 1' });            // info: a model with those fields
await building.addChildren('hasFloor', [floor], context);                    // created and linked in one request
building.relation('hasFloor'); // { name, count, contexts, listed: true, children: [ids], staticIds: ['floor-1'] }
floor.parentLinks();           // [{ relation: 'hasFloor', id: <server id of building> }]
```

A program that does not load the entry point carries none of it (see the sizes below) and asks the hub for nothing
more: it reads a node as a model with one attribute, `info`. A program that loads it opens its first session alone
(one more request at the connection): what it loads at once, by path or by server id, leaves when the hub has said it
knows the nodes, and comes as nodes.

**What a node gives**, without a request: `info` (its only attribute), `nodeVersion()` (`undefined` while the hub has
not confirmed the node in this session), `elementId()` and `hasElement()`, `contextIds()`, `parentLinks()`,
`relationNames()`, `relation(name)`, `hasChild(relation, child)`. A link is a server id; while the hub has not given
its id to a node made here, the node itself stands in its place. A relation of at most 256 children
(`--graph-list-max` of the hub) is *listed*: the node holds its children and the static id (`info.id`) of each. A
larger one holds its count only: its children are read by page.

**Changes**: `addChildren(relation, children, context?)`, `removeChildren(relation, children)`,
`makeRelation(relation, context?)`, `removeRelation(relation)`, `addContexts(nodes)`, `removeContexts(nodes)`,
`addRelationContexts(relation, nodes)`, `removeRelationContexts(relation, nodes)`, `setElement(model | id | null)`,
`removeFromGraph()`. A child, a context is a `GraphNode` or a server id. A change is made at once on every node the
program holds (the parent and each child), the `bind` callbacks of those nodes run as for any model, and one command
leaves with the next request: the hub changes both sides of a link in one go, so two programs adding to the same
relation at the same moment both add. Each call gives a promise of the answer of the hub, `{ status, done }`: `status`
0, `done` the children added (`addChildren`) or removed (`removeChildren`), for the other changes a figure of the hub
for information; `status` 3 when the hub had run the request already (the change was made the first time, `done` is
then 0). It rejects with a `GraphError` when the hub refuses, nothing is changed, and the nodes the call named are
the ones the hub sends: `status` 1 a child is already in the relation, by its id or by its static id (`info.id`); the
whole call is refused, and one given twice or already listed is refused here, before any request (`local`), 2 an
unknown id or a model that is not a node, 4 a wrong argument, 5 the id 0 where a node is named (0 stays "no context"
in `addChildren` and `makeRelation`, "no element" in `setElement`; refused here, `local`). `addChildren` and
`addRelationContexts` make the relation when the node does not have it. A promise nobody waits for does not stop the
program when it rejects.

```js
try {
  await room.addChildren('hasEquipment', [equipment]);
} catch (error) {
  if (error.status === 1) { /* already there */ }
}
// 100,000 new children: one call, one command for the links
await context.addChildren('hasPoint', points);
```

**Reads**: `loadElement()`, `loadParents(relation?)`, `loadChildren(relation?, { offset, limit, staticIds, idsOnly })`
gives a page `{ total, offset, ids, staticIds?, nodes? }` (every relation when none is named; at most 100,000 children
per page; `idsOnly`: the nodes are not loaded). With nothing loaded, by server id:

```js
await graph.op(parentId, { kind: 'a', relation: 'hasFloor', children: [childId] });    // a change
const { total, ids } = await graph.children(parentId, 'hasFloor', { offset: 200, limit: 100, idsOnly: true });
const [rooms, none] = await graph.byStaticId(['room-12', 'no-such-id']);               // GraphNode[][], [] when none
graph.native(conn);     // the hub holds its nodes this way (graph-native): a library creates GraphNode
graph.supported(conn);  // the hub knows them (graph-node) and the answers are binary
```

The kinds of `graph.op`: `a` (`relation`, `children`, `context`), `x` (`relation`, `children`), `m` (`relation`,
`context`), `r` (`relation`), `c` and `d` (`contexts`), `C` and `D` (`relation`, `contexts`), `e` and `i` (`model`), `g`.

**A class of nodes** extends `GraphNode` and is registered as any model; the hub keeps its name:

```js
class SpinalNode extends GraphNode {}
spinalCore.register_models(SpinalNode, 'SpinalNode');
```

A node of a class the program did not register is still a `GraphNode`.

**Staying equal to the hub.** The hub counts the versions of a node from the first change a program other than the
one making it sees: a node only one program follows stays at version 0 (`nodeVersion()` is 0), and its changes cost
nothing more. From then on each node keeps the version the hub gave it. The hub tells the programs following a node
what changed (a child added: its id, its static id and the count), not the node; a change that does not fit the
version of the node (one was missed, the hub started again) is never applied: the program asks the hub for the whole
node. A change made here while another program changed the same node is made again on the node of the hub, in the
order of the hub. Whether a relation is listed is decided by the hub (`--graph-list-max`): one that passes the limit
by a change made here stays listed until the node the hub then sends says it is not. While the hub sends a node again
(a refusal, a relation that stops being listed or is listed again), `nodeVersion()` is `undefined` and the node shows
what was made here.

**Older hubs** (no `graph-node`: 4.2, 4.5, 4.6) and answers that are not binary (`FileSystem.answer_format`): the
connector asks for nothing, every change above rejects with a `GraphError` whose `code` is `unsupported`, and a
`GraphNode` made here is written as a model with its `info`. A library tests `graph.native(conn)` and creates its
classic nodes there, as before.

Sizes, for an application bundled for a browser (esbuild, minified; gzip in brackets): the connector without the
graph entry point 268.8 KB (95.2 KB), 6.3 KB (1.9 KB) more than 2.8.4; with it 303.2 KB (106.5 KB): the nodes cost
34.4 KB (11.3 KB) to the programs that use them. Details: SpinalHub docs/feature-graph-node.md.

## The graph library on both layouts (2.10.0 alpha, SpinalHub 4.7.0 alpha)

The classes of spinal-model-graph (`SpinalNode`, `SpinalContext`, `SpinalGraph`, the relation classes, `SpinalMap`,
`SpinalSet`, `SpinalNodePointer`, the constants) live here from 2.10.0, behind a second entry point. On the alpha
line the package spinal-model-graph (4.0.0) only gives them again under the names programs import today:

```js
const { SpinalGraph, SpinalContext, SpinalNode } = require('spinal-model-graph');             // as today
const { SpinalNode, graphReady, graphSettled } = require('spinal-core-connectorjs/model-graph'); // the same classes
```

One program works on both kinds of hub, with the calls it makes today:

- a hub that keeps a node as a model with attributes (every hub before 4.7.0, and a 4.7.0 hub that was not
  converted): the classes are the code of spinal-model-graph 3.1.0, unchanged; a node has its attributes `info`,
  `parents`, `children`, `contextIds`, `element`;
- a hub that keeps its nodes (it names `graph-native`: started with `--graph-native`, or converted with
  `--convert-graph to-native`): a node is one model of the hub with one attribute, `info`; its links are read from what
  the hub sent with the node and changed with one small command each.

The library chooses by the hub of the connection (`graphLayout()` answers `'classic'` or `'native'`,
`node.getLayout()` for one node). A hub is converted as a whole: the two layouts never mix in one graph.

### What a program author must know: migration note

**Nothing changes on a hub that was not converted.** The rest of this note is about a converted hub.

**What keeps working as it is called today**: `addChild`, `addChildInContext`, `getChildren`, `getChildrenInContext`,
`getChildrenGen`, `getParents`, `getParentsInContext`, `find*`, `forEach*`, `map*`, `visit*`, `browseAndClassify*`,
the `...OnHub` methods, `removeChild`, `removeChildren`, `removeRelation`, `removeFromGraph`, `getElement`,
`getRelationNames`, `hasRelation(s)`, `getNbChildren`, the context methods, `SpinalGraph.addContext / getContext`,
`SpinalContext`. The internals programs read are answered too: `node.children.PtrLst.<name>`,
`node.children.getElement(type).getElement(name)`, `for (const [, map] of node.children)`,
`relation.children.info.ids.length`, `relation.getParent()`, `node.parents.<name>` (a list of pointers:
`pointer.load()`, `pointer.ptr.load()`), `node.contextIds.has(id)`, `Object.keys(node.contextIds.get())`,
`node.element.load()`, `node.element.ptr.data.value`, `node.add_attr('element', new SpinalNodePointer(model))`.

**What differs, by decision:**

| Today | On a converted hub | Do instead |
| --- | --- | --- |
| A relation has a type (`Ref`, `LstPtr`, `PtrLst`, `LstPtrLst`) | A relation is its name. The type given to a call is checked and ignored; `relation.getType()` answers `'PtrLst'`; `node.children.Ref`, `.LstPtr`, `.LstPtrLst` and `.PtrLst` all give every relation of the node; `instanceof SpinalRelationPtrLst` is true, the three others false; nothing is upgraded to `LstPtrLst` | Name a relation by its name only |
| A relation is a model: it has a server id (`relation._server_id`, the "dynamic id" of a relation) | A relation is no model: its `_server_id` is 0. `relation.getId()` still gives a text (computed from the node and the name: the id the hub gives the relation if it is converted back) | Name a relation by the server id of its node and its name |
| `relation.getChildrenIds()` and `node.getChildrenIds()` always answer | They answer for a relation of at most 256 children (the hub lists those with the node, `--graph-list-max`), and for a longer one once the program holds all its children (after `getChildren`). Else they throw a `SpinalGraphDataError` whose `code` is `'children-not-listed'` | `relation.getNbChildren()` for the count (always exact, nothing loaded); `await relation.getChildrenIdsAsync()`; `await node.getChildren(name)`; one page: `await childrenPage(node, name, offset, limit)` |
| `addChild` resolves when the models are changed in the program | The same: it resolves when the change is made in the program and on its way (10,000 `addChild` in a loop leave in a few requests). A child already in the relation, by its node or by its `info.id`, is refused at once with the error of today. What only the hub can refuse (another program added the same child meanwhile) is taken back in the program, logged, and given by `await graphSettled()` | `await graphSettled()` where the program must know the hub took everything: it gives the changes refused since the last call |
| Two programs adding children to one relation at the same moment write the same list | Each `addChild` is one command of the hub, which changes both sides of the link: both add, nothing is lost | |
| `node.getContextIds()`, `node.contextIds`: texts kept in the node | A node names its contexts by their nodes. The texts are the `info.id` of those context nodes: the library loads the contexts a node names when the node arrives, and every node a call of the library gives has them. For a node got another way (`FileSystem._objects`, a load by server id) the call throws a `SpinalGraphDataError`, `code` `'context-not-loaded'`, until they came | `node.belongsToContext(context)` never needs a load; `await ensureContextsLoaded(nodes)` before the calls by id |
| `addContextId('any text')` keeps the text | A context id that names no node of the hub is not kept (a warning is logged) | Give the id of a context node |
| The children of several relations come by relation type, then by relation | They come by relation, in the order the relations were made | Name the relations in the order wanted |
| `relation.getChildren(offset, reverse, context)` of a `SpinalRelationLstPtrLst` counts the offset among the children of the context | As the three other classes: the offset is counted among all the children, then those of the context are kept | |
| `relation.removeChildren([nodes])` of a `SpinalRelationPtrLst` passes over a node that is no child | As the three other classes and the documentation: the children are removed, then an error is thrown | |
| `node._attribute_names` holds `parents`, `children`, `contextIds`, `element` | It holds `info`. `node.children`, `node.parents`, `node.contextIds` are made when read: they cannot be bound, and writing in them is an error, but `node.element` (`add_attr`, `rem_attr`, `=`, `setElement`). Reordering children by rewriting `relation.children.info.ids` does nothing | `bind` the node: it runs when a link of the node changes. Use the methods |
| A new relation object can live alone: `new SpinalRelationPtrLst(node, name)` | It gives the relation of that name of the node (made empty if missing) | `node._createRelation` is not needed: `addChild` makes the relation |
| `new SpinalNode()` before the connection answers is a node like another | It is made classic, and becomes a node of the hub when it gets its first link or is first written to the hub (with the new nodes it leads to). A node the hub already has as a classic model cannot be linked to a node of the hub | `await graphReady(conn)` after `spinalCore.connect` makes every node in its final layout from the start |

**New, on both layouts**: `graphReady(conn)` (the layout, once the hub is known), `graphLayout()`,
`node.getLayout()`, `graphSettled()`, `ensureContextsLoaded(nodes)`, `setGraphLayout('classic' | 'native' | 'auto')`
for tests without a hub, `SpinalGraphDataError`. **On a converted hub only** (they reject with an error whose `code`
is `'unsupported'` elsewhere): `nodesByStaticId(ids)` gives, for each `info.id`, the nodes that have it, from the
index of the hub and with nothing walked; `childrenPage(node, relationName, offset, limit)` gives one page of a
relation where it is on the hub (`{ total, offset, nodes, ids }`); `relation.getChildrenIdsAsync()`,
`relation.isListed()`.

```js
const conn = spinalCore.connect(url);
await graphReady(conn);                       // optional: see the last line of the table
const graph = await spinalCore.load(conn, '/__users__/admin/graph');
const [context] = await graph.getChildren();
const room = new SpinalNode('Room 12', 'geographicRoom');
await floor.addChildInContext(room, 'hasGeographicRoom', 'PtrLst', context);  // one command, nothing loaded
const refused = await graphSettled();         // [] when the hub took every change
const [[equipment]] = await nodesByStaticId(['SpinalNode-…']);                // on a converted hub
```

**A connection given an existing session id** (`spinalCore.connectWithSessionId`, the pages opened after a sign-in)
has no opening request to learn what the hub is: with one of the two graph entry points loaded, an empty request is
sent first, alone, and what the program asked leaves right after its answer (one request more at the start of such a
connection).

**Classes.** `SpinalNode` extends `HubNode`, the part of `GraphNode` that holds the links and talks to the hub; the
public methods of `GraphNode` (`contextIds()`, `removeChildren(relation, children)`...) are not on a `SpinalNode`,
whose own methods have those names. One class serves both layouts: an instance is classic when it has the attribute
`children`, a node of the hub otherwise. The three classes are registered under their names as before
(`SpinalNode`, `SpinalContext`, `SpinalGraph`): the hub keeps the name of the class of a node, and a program that
loaded this entry point gets its nodes as instances of them. The events of the nodes (`info.activeEventSender`) go to
the emitter given with `setEventEmitter` (spinal-model-graph gives the one of spinal-env-viewer-plugin-event-emitter).

Sizes, for an application bundled for a browser (esbuild, minified; gzip in brackets): the connector alone SIZE_MAIN;
with the graph entry point SIZE_GRAPH; with the model-graph entry point SIZE_MODEL. A program that loads neither
carries none of the graph code. An application that bundled spinal-model-graph 3.1.0 with the connector 2.9.0 weighed
SIZE_OLD; with the thin package 4.0.0 and this connector SIZE_NEW.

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
database : set `SPINALHUB_BIN` to a spinalhub binary.

## API Documentation

https://spinalcom.github.io/spinal-core-connectorjs/

## More info

Visit us in [www.spinalcom.com](http://www.spinalcom.com)

## License

Please read all of the following terms and conditions of the Free Software license Agreement ("Agreement") carefully.
This Agreement is a legally binding contract between the Licensee (as defined below) and SpinalCom that sets forth the terms and conditions that govern your use of the Program. By installing and/or using the Program, you agree to abide by all the terms and conditions stated or referenced herein.
If you do not agree to abide by these terms and conditions, do not demonstrate your acceptance and do not install or use the Program.

[Full License Agreement](http://resources.spinalcom.com/licenses.pdf)
