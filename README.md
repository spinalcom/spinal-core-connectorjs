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
- **a connection closed** (`close()`, or one that gave up) : the models it
  loaded stay in memory (one table for the program, by server id; a load by
  pointer gives them from there). Another open connection to the same hub loads
  them back at once, when the connection that closed loaded or changed
  something; with none, the next `spinalCore.connect` to that hub does once its
  session is open (state `resyncing`, as after a restart of the hub). Before
  this change (2026-12-24, after 2.5.39) they stayed as they were when the
  connection closed. A program that used several hubs (another url) loads
  nothing back on its own: load the models again through an open connection.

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
process in Node (with exit code 1 since 2.5.38, it was 0: a container that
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
FileSystem.change_max_delay = 1000;     // ms a change waits at most while changes keep coming, 0: no limit (as before 2.5.38)
FileSystem.send_delay = 20;             // ms without a new command (a load, changes) before the request leaves
FileSystem.send_max_delay = 100;        // ms a command waits at most while commands keep coming, 0: no limit (as before 2.5.38)
FileSystem.send_asks_now = true;        // a load leaves after the current task; false: after send_delay (as before 2.5.39)
```

## Sending the changes

The changed models are written into a request when it leaves, once the hub
answered the previous one : a model the previous request created then has its
real id. Until 2.5.24 they were written when queued, and a change to a model
whose creation was still in flight carried its temporary id, which the hub
only knows in the request that created it (hubs before 4.2.13 dropped such a
change : an attribute, a list item or a pointer lost, or the new value).

- The changed models leave `change_delay` (250 ms) after the last change, so that the changes of a burst leave in
  one request, and at the latest `change_max_delay` (1 s) after the first of them: until 2.5.37 a program changing a
  model more often than every 250 ms, and loading nothing, sent nothing until it paused (and lost it all when it
  stopped first). The request then leaves `send_delay` (20 ms) after the last command queued (a load, changes), at
  the latest `send_max_delay` (100 ms) after the first. Nothing leaves in the middle of a task of the program: what
  it changes without giving the hand back (no `await`, no timer) always leaves together.
- What the program asks the hub and waits for (`load`, `load_ptr`, `load_type`, `load_right`) does not wait
  `send_delay`: the request leaves once the current task of the program ended, with the changes made before it. The
  loads asked in the same task still leave in one request. A program loading one model after the other waited 20 ms
  per load (measured with a hub on the same machine: 23 ms per load, about 2 ms since 2.5.39).
  `FileSystem.send_asks_now = false` gives the former wait back.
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

`npm test` runs the models in memory without a hub (`SPINAL_SLOW_TESTS=1` also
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
