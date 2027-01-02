# Changelog

## Not released (fix/refused-alpha)

- **A change a proxy always refuses (403) was tried for ever** when its connection closed while the models were loaded back (often
  with little processor): the mark that says it was refused, and for which connection, was dropped while its request was on its
  way. Refused again, it was taken for a change of the connection still open, and tried every 30 s, each time with one more
  session on the hub. It is given up as the others, with one line `LOST`, and the program takes the state of the hub back.
  A change given up is no longer sent again by the answer of a load that was on its way.
- **The connection that stays open gives up too, when the hub takes its other changes**: a change refused alone by a 403 ten
  times, 30 s apart (5 min or more), another change taken between two of them, is given up with one line `LOST`. Before: tried as
  long as the program ran. A proxy that refuses everything, or every change, loses nothing however long it does: nothing tells
  then that it is this change, it waits. Refused as too large (413), or without an answer: kept as before.
- **A proxy that refuses what changes something (403) and lets the rest pass**: no new session at each try any more (20 s of it
  was about 1,700 requests and 400 sessions). After a few refusals in a row one request is tried for all, every 30 s.
- **A value refused for longer than `replay_window`, set again, then a new session**: the old value of the hub was taken for a
  change of another program and replaced the one of here, without a word. What did not leave yet is no longer forgotten.
- **An `add()` made while the one before waits for the state of the hub, that cannot be read**: the one before was lost.
- **A change of a graph node a proxy refuses (401, 403)** was sent again about 80 times a second, for ever, and no other change of the
  program was saved. It leaves alone, and is given up as the other changes are, when others pass: one line `LOST`, its promise
  rejects (`dropped`), the nodes are asked to the hub. The changes of the same nodes wait for it, the rest goes on.
- **500 with `X-Spinal-Error: request_late`** (hubs to come: a numbered request that comes after a later one of its session is not
  run). Received for a request still waited for, that request was dropped with a line in the log; a pushed item was lost or left
  a hole in the list (beta). Now a new session reads everything again: what ran is not made twice, what did not run is made,
  the loads are asked again. A session given to the program (no credentials) is kept, its changes are compared with the
  hub. At most 3 times in a row, then the request is dropped as before.
  Limit: a value another program changed since keeps the value of the other one.
  Limit: without credentials, a `store()` or a load whose request the hub says it of is not made again: its error callback is called.
- **An item pushed, its request run but its answer lost, then a new session: twice in the list** with the hubs from 4.6.15 on
  (`list-delta`). It is recognised now, as with the other hubs.
- **After a second reading**:
  - A node made in a graph whose request ran and whose answer was lost (a new session, `request_late`, a restart, a connection closed)
    was made again and refused by the hub: the promise rejected, and the program went on with a node that is not the one of the graph, its
    next changes answered "made" and seen by nobody. The hub is asked first what ran: the promise resolves, the node is the one there.
    A node of another program with the same static id is never taken for it.
  - Two requests in a row without an answer, or a hub that restarted in between: an item pushed could be there twice. What each
    request took is kept until the lists come back.
  - Without credentials, while what a request left is compared: a push of another program replaced the changes of this one (items,
    `add()`), here and on the hub; an item whose push came at that moment stayed an empty object.
  - `request_late` is counted again from zero after a change is dropped, and after a request that proves to have run: the next change
    was dropped the first time.
  - A value `set()` then refused by a 403, the program adds to it, then a new session: only what was added was kept (2 in place of 42).
  - A change refused by a 403 through two connections in turn was counted at each turn, and given up though the proxy let nothing pass.
  Limit, as before: a load a proxy refuses each time (403) holds back what is changed after it, until it passes.
- Test: `test/gatewayRefuses.test.js`, `test/requestLate.test.js`, `test/nodeRefused.test.js`, `test/graphNodeLate.test.js`, and two cases of `test/closeFaults.test.js`.

## Not released (opt/addfix-alpha)

- **Several programs `add()` to the same number and the hub restarts**: additions were lost, up to half of them after an outage of
  12 s. The request without an answer went again in text, where an `add()` is the whole value of the program, and after the
  comparison with the hub that whole value was put back: over what the other programs had added. The program now keeps what it
  added in its last requests and the values the hub answered, and adds only what the hub lacks. Nothing is lost after a clean
  stop or a lost link; after a kill, at most the last half second the hub had answered. Hubs from 4.5.0 on.
  The hub ran the request and its answer was lost: not added twice when something tells that it ran: the number itself when no
  other program changed it, or another change of the same request (a value set, a list, an attribute). When a new session is
  opened, up to 20 of these values are read first, in a session of its own (two requests more, only then).
  `set()` is as before: the last word.
  A program with several connections to the same hub: as before, its whole value is put back.
  Limits: a request with nothing but `add()`s to numbers the other programs add to as well, run by the hub, its answer lost, and
  the hub restarted before the program came back: these are added twice (at a clean stop too, when the hub stops between the two:
  10 of about 137,000 in 240 stops). The same request never run, and another program adds
  exactly as much, for the first time, before the program is back: taken as run, these are not added. A hub before 4.5.0 does not add: each program writes its
  whole value, and several programs undo each other even without a restart.

## Not released (opt/listfix-alpha)

- **A list changed by place just before the hub was killed** (`pop`, `shift`, `splice`, `insert`, `clear`, `set`, emptied and
  filled again), its request never answered: back, the program sent its whole list again, over what the other programs had
  done in it meanwhile (after `clear()` the list was emptied for everyone). It is compared with the list of the hub, as the
  pushes and removes were, and only its own changes are made again. With the hubs before 4.5.0 too, where every list was
  written again whole.
  Limits: a list put in another order puts each of its items in it again, so one that another program took out comes back.
- **The attributes of a model** (`add_attr`, `rem_attr`, `mod_attr`) changed just before the hub was killed: the same fault, with
  every hub, and the same correction.
- **The hub ran a request, its answer was lost (the network, a proxy), and it restarted**: what the request created is there under
  ids the program never got. Compared with that list, an item added was there twice, one added then taken out came back, and an
  attribute added then set had its older value again. These models are recognised now, by their type and all their texts and
  values, each once, and the ones of the program take their place: an equal item another program pushed stays too.
  Limits: an item with no text nor value (a pointer alone) is not recognised, and is there twice. Two equal items pushed
  at the same moment by two programs, one of the two requests lost and the other one never told to the first program: one is left.
  With the hubs before 4.2.19 the same when the other program pushes its own after the restart.
- **A program that closes one of its connections to a hub and goes on writing at once**:
  - its lists could get another order, and the changes by place made next took other items: an older state of the list, given
    as the models are loaded back, was merged in place of being recognised as its own; the changes made meanwhile on the very list the hub gives leave as they are;
  - a value it `add()`s to was written whole, over what the other programs had added. It is put back without being sent, and
    the hub is asked for the value it has (hubs from 4.5.0 on, before 4.6.15: the later ones were right);
  - a push the closed connection had received before, still waiting, is not applied after the other one took over.
  A value set while an `add()` of it is on its way is not replaced by the answer.
  Limit: until the hub answers, the program may see its counter without the last additions.

## Next (opt/ha-conn-alpha, opt/settled, opt/kidscb, opt/ts7-conn-alpha, opt/tls-conn-alpha, opt/stale-alpha)

- **Several hubs of a pair** (SpinalHub 4.8.0 alpha, `--replica-quorum`; step C1 of the high-availability plan). See the
  README, "Several hubs".
  - `spinalCore.connect` and `connectWithSessionId` take a list of addresses; `SPINAL_HUBS` gives it in Node; the hub
    that writes completes it (`X-Spinal-Hubs`). One address of a hub without a pair: the same requests as before.
  - The hub that writes is found (503 with `X-Spinal-Role`, `not_writer`, a cut connection, a hub that answers nothing),
    with waits that grow and vary; the session is exchanged (`s <old> S n E`), the credentials only if that is refused.
  - What the hub that stopped had lost is made again, what it had done is not done twice: values, `add()`, lists,
    models created, changes of nodes, commands. A newer value of another program is never overwritten.
  - `getConnectionStatus()`: `hubs`, `term`, `switches`, `lastSwitch`. `FileSystem.hub_look_timeout`,
    `FileSystem.hub_watch_interval`.
  - A hub killed while it writes its changes has a part of the last requests. When they created models or were large, the
    program asks which models it has, creates the others again and compares what they changed, instead of trusting the
    receipts. A list of thousands of items ended empty, on the hub and in the program. A small program beside one
    that writes much is told too (by the receipts there and what the list of the ledger names).
  - A pair taken apart, or made again from the start, is noticed after a while (`FileSystem.hub_apart_delay`).
  - `FileSystem.receipts = 'always'`: the receipts with one hub without a pair too (`'pair'` by default),
    from SpinalHub 4.7.1 on (the garbage collector of the older ones frees them).
  - With several hubs no request follows a redirection (time series, files). What goes to the account commands in
    https does not go to another hub in http.
- **Rights**: `HubRefusedError` for a load the hub refuses (`X-Spinal-Refused`), `load_or_make_dir` makes nothing in the
  place of a folder refused, the second account of a program is refused on a hub that enforces rights
  (`rights-enforced`; `FileSystem.several_accounts`, `'refuse'` by default), an account with limited rights gets its models back after a
  restart (by the paths it loaded, then by what holds them).
- **Fixed, around the restart of one hub too**:
  - a proxy that gives a session and refuses at once (403) what is sent with it: the connection opened new sessions about
    120 times a second for as long as it lasted. It waits between them, as for a hub that does not answer;
  - with several connections to the hub: the changes of a request on its way for more than 10 s as the hub was killed. The
    connection that opened its session first loaded the models back, and the state of the hub was put over changes that
    another one still had to send;
  - the same with receipts (`FileSystem.receipts = 'always'`, or a pair of hubs): what a request answered just before had
    changed, when the connection that sent it came back after another one, or closed. With three connections, what it had
    added to a value could be added twice;
  - an item pushed while the models are loaded back was twice in the list, and a value changed by `add()` was written
    whole, over what the others had added;
  - a value changed while the request that creates its model was on its way, changed again and lost with the hub, was
    taken for a change of another program: the older one stayed;
  - a value changed while the models are loaded back, then lost by a second restart, was not sent again;
  - a list the hub lost changes of was written whole, over what other programs pushed at the same moment: the items are
    pushed and taken out again instead (hubs with `list-ops`);
  - an item inserted at an index, lost with a hub that comes back with a part of a request, goes back to its index and
    not to the end of the list (when no other program changed it);
  - an attribute lost by the hub was not sent again when the hub gives the attributes in another order than the one
    they were made in;
  - a load answered by the hub whose data was to come by the long poll never settled when the hub died: it is asked
    again in the next session;
  - an item another program had pushed or taken out, lost by a second restart, was put back by this one; so was one that
    this program had only put back after the first restart (it was noted as its own change);
  - with the hubs that take pushes but not the changes at an index (4.5.0 to 4.6.14), an item pushed while the models
    are loaded back, and answered, was twice in the list; and the request the hub did not answer was sent again with the
    whole list, over what the other programs had done in it since the restart;
  - with the same hubs, an older state of a list that came after a push of this program was answered made it write the whole
    list, over what the others had done in it;
  - an item pushed again after a restart, that the hub lost for good, took the others pushed with it away (the hub
    ignores a whole push that names a model it does not have);
  - in a list other programs change too, an item put before theirs that the hub lost made this program write the whole
    list, over what the others were sending as they came back. The item goes at the end of the list instead;
  - a list only this program changes could come back in another order after a restart, when an item was put at an index
    more than 10 s before and the hub came back with a part of the last request: its own state was taken for the one
    of another program;
  - with receipts, a request the hub had written without its receipt (it writes while it runs the requests) was made again
    when it created no model: an item was twice in a list, one taken out came back. The lists are compared with the state
    of the hub. With one hub, an `add()` of the request the hub was running is not made again either when only this
    program adds to the value; in the other cases it still counts twice. When another program adds as much between the
    restart and the return of this one, one of the two additions is lost, as before (the hub cannot tell). With a pair,
    the receipts tell;
  - a value changed by a program that changes or creates more than 10,000 other models meanwhile could go back to an older
    one in that program, until its next change (a push of the hub that came after the answer; hubs from 4.4.0 on).
- **One hub without receipts, as before**: a new model made in the last second before a kill is not made again (what was
  pushed with it is), a value several programs `add()` to around a kill may count one twice or not at all. An item that
  another program takes out of a list in the 10 s after this one pushed it, around a restart, may come back.
- `FileSystem.hasPendingChanges()` is true too while changes wait for the state of the hub after a restart.
- What is kept of the changes of a list while the hub is away is one note per item, not one per change.
- **Two connections of one program to one hub (same address): a push and an `add()` were done twice on the hub**, with no
  restart: each connection wrote the same request. A model created then stopped the program ("Cannot set properties of
  undefined (setting '_server_id')"). One connection per hub writes the changes now (hubs that name `request-ids`), and all of them get the pushes. What the
  others ask (a load) leaves once these changes are answered: it sees them. Two
  addresses of one hub (`localhost` and `127.0.0.1`, a gateway) are still two hubs for the program.
- **A connection closed, given up or refused while its last request was on its way, another one to the same hub staying
  open: the changes of that request were lost** (the counter, the pushes, the new models and their files), or stopped the
  other connections for ever when that request could not pass (too large for a proxy, forbidden, an error page, no answer,
  the session or the password refused). Now:
  - the request is not sent again. The hub is asked what became of it, with its number and nothing of the program in the
    question (hubs that name `request-ids`, 4.2.28 included): it gives the answer of the first run, or marks the number as
    used, and that request does not run later. The other connections wait for that answer only, 2 s at most
    (10 s when it closed and had created models: they would be there twice), and as long as the hub says that it still
    runs that request;
  - what the hub does not have is compared with its state, then made again through a connection the hub answers. A value
    another program changed since stays. That state is read with the user and the password of the connection. When it cannot
    be (a session given by the program, a password changed since), a value another program sent meanwhile stays, and what
    cannot be told is given up with a line `LOST`;
  - a hub that does not number the requests (4.0.13) cannot be asked: there each connection writes the changes, as whole
    lists and values, and one that closes gives nothing to the others. As before;
  - these changes leave in requests of their own. Refused (413, 403), they are cut in two down to the model that is
    refused; without an answer, tried 8 times (about 30 s). Then they are given up, with one line `LOST` in the log, and the
    program takes the state of the hub back. The connection still open keeps what it could not send, tried every 30 s (refused by a 403: 10 times);
  - **an open connection whose requests fail** steps back after 0.5 s: another one to the same hub writes in its place, until
    the hub answers it again. A request refused in session after session (401, 403) no longer opens a new session for
    each try, for ever;
  - with no other connection open nothing waits; the next one opened to that hub, by the same program, goes on. A
    program that closes all its connections ends as before, and what it had not saved is lost as before;
  - with a pair, a change of the hub that writes meanwhile: the receipts of the closed connection tell what is made again. What
    is made again counts as not saved (`hasPendingChanges()`) until the hub has it.
- **A request lost by the network (a connection cut, an error page of a proxy), the hub not restarted, was sent again as
  whole lists and whole values**, over what the other programs had pushed, taken out and added since. In every version so
  far. Now:
  - a hub that names `request-ids` (4.2.28, 4.5.0 on) gets the same request again, with its number: it runs it once, as it
    was. For 4 min: the hub forgets its answer after 5, and would run it again. Past that, or when the clock of the machine
    was changed, it goes as before, as whole lists and values: nothing is there twice, what other programs did in these
    lists during the outage is lost, as before. While the hub says that it still runs it, it goes every `stuck_request_timeout` (15 s)
    only;
  - with receipts, a new session is opened instead, once the hub does not run it anymore, and the receipt tells whether it ran;
  - the older ones (4.0.13) get it again as before. Those hubs, and 4.2, are always sent whole lists: two programs that change one
    list at the same moment can undo each other, with or without a lost request. Only a hub from 4.5.0 on ends that.
- Test: `test/lostRequest.test.js` (a real hub, a network that loses requests).
- **A graph node moved from parent to parent around a restart of the hub could end with no parent**: `addChildren` was refused
  by the program itself, "a child is already in the relation" (status 1). In a new session the first whole copy of a node can
  be one the hub wrote before a change it has answered since: a child taken out was seen in its old parent for
  good. What is answered before that copy comes is made again on it now.
- **Not covered when a connection closes**: when it cannot be told whether the hub ran the last request (its session is refused
  too, no answer in 2 s), an `add()` of it may count twice or not at all, and a new
  model may be there twice. A request of an open connection that *hangs* (no answer, no error) still holds the
  others, as before. Two hubs in one program: a model has the id of the first hub that answered, its later changes do
  not reach the other one; as before, closed connection or not.
- What waited for the state of the hub in the closed connection (`add()`, pushes, after a restart) goes on in the other one.
- An answer that names a model of this program before the program knows its id (told first by another connection): the
  place is held by a stand-in, and the model takes it back wherever it is as soon as its id comes. The list kept the
  stand-in until its next change.
- Tests: `test/closeOnTheWay.test.js` and `test/closeFaults.test.js` (a real hub, a network that fails), `test/closeSwitch.test.js` (a pair).
- Tests: `test/twoConnections.test.js` (a real hub).
- Tests: `test/hubAddresses.test.js` (no hub), `test/hubSwitch.test.js`, `test/hubSwitchKeep.test.js`,
  `test/hubSwitchLoad.test.js`, `test/hubFront.test.js`, `test/hubRights.test.js` (pairs of real hubs),
  `test/restartKeep.test.js` (one hub), `test/cutRound.test.js` (killed while it writes), `test/hubLedger.test.js`, `test/restartFuzz.test.js` (random changes
  through restarts and changes of writer; `FUZZ_ROUNDS`, `FUZZ_SEED`, `FUZZ_FAMILY` for a long run).

- **A new connection (or the one left open) follows the models a closed connection loaded.** The models are kept in
  one table for the program, by server id. After `close()` (or a connection that gave up) and a new
  `spinalCore.connect` to the same hub, a model reached through a pointer (`File.load`, `Ptr.load`, `load_ptr`,
  `load_ptrs`, so `spinalCore.load` too) was given from memory without asking the hub, which sent its changes to no
  session: it stayed as it was when the first connection closed (`/etc/Status` frozen at `elapsed_time` 0 after a
  restart and a second connect; any model, with or without a restart of the hub). Now another open connection to the
  same hub loads them back at once; with none, the next connection to that hub does once its session is open, as after
  a restart of the hub (state `resyncing`, then `connected`; `lastResync` filled). Only a connection that sent
  something besides opening its session (a load, a change, any command) hands them over: one that only opened a
  session and closed hands nothing over. A program that used several hubs (another url) loads nothing back on its own
  and says so once. The automatic reconnection of one connection was not affected (it already loaded every model
  back).
- Tests: `test/staleModels.test.js` (a real hub: the reconnection, a second connection with and without a restart,
  two connections), `test/modelsLeft.test.js` (no hub); the todo of `test/timeseriesReducedHub.test.js` (the counters
  after a restart) removed: it passes.

- **The long retention of the time series** (SpinalHub 4.8.0 alpha naming `timeseries-batch`: buckets past 31 days,
  the rule of a series, B). See the README, "Time series kept for long by the hub".
  - `TimeSeries.range()` page: optional `reduced` (the widest bucket of the range, -1 for kept changes), asked with
    `G r` in the same request on such a hub only (`TimeSeries.say_reduced`); the values and types as before.
  - `read(start, end, { resolution: 'auto' | 'raw' | 'buckets', step })` → `{ values, rows, reduced }`; `rows()`,
    `rowsGen()` (Q flag 16 with a step: binary code 35; the limit in rows, any page size paged), `reducedSpans()` (GET /ts/<id>?figures=r), `reducedWidth()`.
  - `getRule()`, `setRule(rule)`, `clearRule()` (the fifth word of C, read back from GET /ts/<id>?info=1; refused:
    `TimeSeriesError` `'rule-refused'`), `info()`.
  - `TimeSeries.addMany(items, { timeout })`: command B (text, JSON, binary code 34), results per item with typed
    reasons and errors; chunks of 20,000 values / 5,000 series. `TimeSeries.batch_adds` (off by default) and
    `TimeSeries.on_add_refused` for the single adds.
  - `TimeSeries.hubCounters()`: the `timeseries` counters of /etc/Status, typed (`TimeSeriesHubCounters`).
  - Older hubs: `TimeSeriesNotSupportedError` (code `'unsupported'`) from every new call, nothing sent;
    `TimeSeries.hasLongRetention()`.
  - Types and helpers exported: `TimeSeriesRow`, `TimeSeriesRead`, `TimeSeriesReducedSpan`, `TimeSeriesRule`,
    `TimeSeriesInfo`, `TimeSeriesAddResult`, `TimeSeriesError`, ... (`src/Models/TimeSeriesLong.ts`).
- Tests: `test/timeseriesLong.test.js` (no hub), `test/timeseriesLongHub.test.js` (a hub of stage 2, or the typed
  refusals on an older one), `test/timeseriesReducedHub.test.js` (the reduced past read back against what was sent,
  the hub's test clock).

- **`graphSettled()` returns at once when the program has no connection** (none opened yet, or every one closed:
  `FileSystem.close()`). Nothing can leave or be answered then; it used to wait for ever on the changes of links of
  nodes that have a server id (the unit tests of the API server on the layout of a converted hub hung on it). The
  changes still waiting are neither confirmed nor refused; the refusals met so far are returned as before. A
  connection whose hub does not answer is still waited for.
- Tests: `test/modelGraph.test.js`, "returns at once without a connection, with the refusals met so far" (hangs on
  2.10.2); the test of the memory while waiting now waits on a connection.

- **`onChildren` and `onParents` on a node of the hub** (`GraphNode`, entry point `graph`): a callback once per
  relation whose children (parent links) changed, in the round of the `bind` callbacks of the node:
  `{ node, relation, added, removed, addedStaticIds, removedStaticIds, count, listed, local, refused?, created?,
  deleted? }`; `onChildren(relation, cb)` for one relation; each gives the function that stops it. A change made here
  is told once (not again when the hub confirms it), a refused one is told undone (`refused`), a change of another
  program is told with its ids even for a relation that is not listed (the hub sends them, no hub change). Only a node
  the hub sends whole with a relation that is not listed (or stops being listed) gives `added`/`removed` `undefined`
  with the new `count`. See the README.
- **`SpinalNode.onChildren([relation,] cb)`** (entry point `model-graph`), on both layouts: the events above with the
  static ids (`added`, `removed`; the server ids in `addedServerIds`, `removedServerIds`) and `relationType`, `layout`.
  A classic node (a classic hub, 4.2 to 4.6 too): computed from the relation models at each round where one changed
  (`getChildrenIds()` of that relation compared with the last one told: O(children of the relation) per change round,
  and the static ids of the followed relations kept in memory); `listed` is always true, `refused` never set (a classic
  hub refuses nothing), `local` false when the hub and the program changed the relation in the same round. A node made
  classic before the program knew its hub, that becomes a node of the hub later, keeps the classic watch: call
  `graphReady(conn)` first.
- Tests: `test/graphNode.test.js` ("onChildren and onParents", and the fuzz now checks the events of every node it
  follows end equal to the node), `test/modelGraph.test.js` ("SpinalNode.onChildren", both layouts),
  `test/graphNodeHub.test.js` (two programs, listed and not, a refusal, a restart of the hub).

- **Client certificates (Node) for a hub serving HTTPS itself** (SpinalHub `--tls-cert`, alpha line after 4.8.0,
  with `--tls-client-cert optional|required`): `spinalCore.connect(url, token, { tls: { cert, key, ca, passphrase } })`,
  `FileSystem.tls`, or `SPINAL_TLS_CERT` / `_KEY` / `_CA` / `_PASSPHRASE`. Every request to the hub presents it (session,
  long poll, files of the Paths, account commands); the files are read again when they change, so a renewed
  certificate is used without a restart. Plain http hubs and browsers: nothing changes. README "Client certificates".
- Tests: `test/mtls.test.js` (needs `SPINALHUB_TLS_BIN`, a hub with native TLS; certificates made by `openssl` at run
  time).

## 2.10.2 (2026-12-23)

- **A change made while the models are loaded back after a restart of the hub is no longer undone in the program.**
  The long poll that brings the state of the loads (SpinalHub 4.4.0 and later) may be written by the hub before a
  change of the program reaches it. The change stayed protected from that state only until the hub answered the
  request carrying it: when that answer was applied first (the long poll answer arrived while the request was on its
  way, or just after its answer), the older state was put over the change in the program, while the hub kept the
  change. The two then differed until the next change of the model, and at the next restart of the hub the older
  state was sent again as a change the hub lost, over the newer one. Rule: during a resync, a local change stays
  protected until the hub answered it and the long poll on its way when it was made was applied. A value the hub
  numbers after the last answered change of this program (another program's newer change, 4.4.0) still wins.
- **After a restart, a value or a pointer is no longer sent again over the last state this program wrote, when the
  hub has it.** The hub then lost nothing of this program; the state in the program came from the hub since, and
  sending it again put an older state over the hub's.
- Tests: `test/connectionFixes.test.js`, "a change made while the models are loaded back, answered before the long
  poll brings their state" (fail on 2.10.1).
