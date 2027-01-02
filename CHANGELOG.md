# Changelog

## Not released (fix/refused-beta)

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
- **500 with `X-Spinal-Error: request_late`** (hubs to come: a numbered request that comes after a later one of its session is not
  run). Received for a request still waited for, that request was dropped with a line in the log; a pushed item was lost or left
  a hole in the list (beta). Now a new session reads everything again: what ran is not made twice, what did not run is made,
  the loads are asked again. A session given to the program (no credentials) is kept, its changes are compared with the
  hub. At most 3 times in a row, then the request is dropped as before.
  Limit: a value another program changed since keeps the value of the other one.
  Limit: without credentials, a `store()` or a load whose request the hub says it of is not made again: its error callback is called.
- **After a second reading**:
  - Two requests in a row without an answer, or a hub that restarted in between: an item pushed could be there twice. What each
    request took is kept until the lists come back.
  - Without credentials, while what a request left is compared: a push of another program replaced the changes of this one (items,
    `add()`), here and on the hub; an item whose push came at that moment stayed an empty object.
  - `request_late` is counted again from zero after a change is dropped, and after a request that proves to have run: the next change
    was dropped the first time.
  - A value `set()` then refused by a 403, the program adds to it, then a new session: only what was added was kept (2 in place of 42).
  - A change refused by a 403 through two connections in turn was counted at each turn, and given up though the proxy let nothing pass.
  Limit, as before: a load a proxy refuses each time (403) holds back what is changed after it, until it passes.
- Test: `test/gatewayRefuses.test.js`, `test/requestLate.test.js`, and two cases of `test/closeFaults.test.js`.

## Not released (opt/addfix-beta)

- **Several programs `add()` to the same number and the hub restarts**: additions were lost, up to half of them after an outage of
  12 s. The request without an answer went again in text, where an `add()` is the whole value of the program, and after the
  comparison with the hub that whole value was put back: over what the other programs had added. The program now keeps what it
  added in its last requests and the values the hub answered, and adds only what the hub lacks. Nothing is lost after a clean
  stop or a lost link; after a kill, at most the last half second the hub had answered. Hubs from 4.5.0 on.
  The same for a planned switch of a pair of hubs (about 100 additions lost by three programs at each one).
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

## Not released (opt/listfix-beta-20270101)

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
    as the models are loaded back, was merged in place of being recognised as its own;
  - a value it `add()`s to was written whole, over what the other programs had added. It is put back without being sent, and
    the hub is asked for the value it has (hubs from 4.5.0 on; with the older ones an `add()` is a whole value anyway);
  - a push the closed connection had received before, still waiting, is not applied after the other one took over.
  A value set while an `add()` of it is on its way is not replaced by the answer.
  Limit: until the hub answers, the program may see its counter without the last additions.

## Not released (opt/restart-fix-beta, opt/stale-beta)

- **Changes lost by a hub that is killed (or loses its power), and not sent again by the program:**
  - a proxy that gives a session and refuses at once (403) what is sent with it: the connection opened new sessions about
    120 times a second for as long as it lasted. It waits between them, as for a hub that does not answer;
  - with several connections to the hub: the changes of a request on its way for more than 10 s as the hub was killed. The
    connection that opened its session first loaded the models back, and the state of the hub was put over changes that
    another one still had to send;
  - a value changed while the models are loaded back after a restart, answered, then lost by a second restart: the
    state of the hub was put over it in the program too;
  - an attribute replaced twice, the second time while the hub is away, when an attribute was taken out too: the hub
    gives the attributes in another order, which was taken for the state of another program, whose value is newer;
  - a value changed while the request that creates its model was on its way, changed again and lost with the hub: the
    older one stayed;
  - a load answered by the hub whose data was to come by the long poll (4.4.0 and later) never settled when the hub
    died: it is asked again in the next session;
  - a value changed by a program that changes or creates more than 10,000 other models meanwhile could go back to an older
    one in that program, until its next change (a push of the hub that came after the answer; hubs from 4.4.0 on);
  - with hubs that take pushes and `add()` as such (4.5.0 on): a push, a remove or an `add()` answered just before, when
    the same list or value was changed again while the hub was away (what was changed since was sent, and hid the loss).
    They are compared with the state of the hub now, and sent again together, as pushes and removes;
  - with the same hubs, in a list that other programs change too: the request the hub did not answer was sent again with
    the whole list, over what the others had done since the restart, and a list the hub had lost changes of was written
    whole too. An item another program had pushed or taken out was put back by this one;
  - with the same hubs, an older state of a list that came, while the models are loaded back, after a push of this program
    was answered made it write the whole list, over what the others had done in it;
  - with the same hubs, such a state that came while other changes of the list waited took the pushes answered since out of
    the list of the program for a moment: one it removed then was not removed, and came back;
  - in a list other programs change too, an item put before theirs that the hub lost made this program write the whole
    list, over what the others were sending as they came back. The item goes at the end of the list instead;
  - a list only this program changes could come back in another order, when an item was put at an index more than 10 s
    before and the hub came back with a part of the last request: its own state was taken for the one of another program.
  With the older hubs (4.2) a list is written whole, as before: of two programs that change one list around a restart,
  the last one to write it wins.
- **Not covered, as before**: a new model made in the last second before a kill is not made again (what was pushed with
  it is); a value two programs `add()` to around a kill may count one twice or not at all; an item that another program
  takes out of a list in the 10 s after this one pushed it, around a restart, may come back.
- `FileSystem.hasPendingChanges()` is true too while changes wait for the state of the hub after a restart.
- Tests: `test/restartKeep.test.js` (a real hub); `test/restartFuzz.js` (random changes through restarts, started by
  hand).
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
    program that closes all its connections ends as before, and what it had not saved is lost as before.
- **A request lost by the network (a connection cut, an error page of a proxy), the hub not restarted, was sent again as
  whole lists and whole values**, over what the other programs had pushed, taken out and added since. In every version so
  far. Now:
  - a hub that names `request-ids` (4.2.28, 4.5.0 on) gets the same request again, with its number: it runs it once, as it
    was. For 4 min: the hub forgets its answer after 5, and would run it again. Past that, or when the clock of the machine
    was changed, it goes as before, as whole lists and values: nothing is there twice, what other programs did in these
    lists during the outage is lost, as before. While the hub says that it still runs it, it goes every `stuck_request_timeout` (15 s)
    only;
  - the older ones (4.0.13) get it again as before. Those hubs, and 4.2, are always sent whole lists: two programs that change one
    list at the same moment can undo each other, with or without a lost request. Only a hub from 4.5.0 on ends that.
- Test: `test/lostRequest.test.js` (a real hub, a network that loses requests).
- **Not covered when a connection closes**: when it cannot be told whether the hub ran the last request (its session is refused
  too, no answer in 2 s), an `add()` of it may count twice or not at all, and a new
  model may be there twice. A request of an open connection that *hangs* (no answer, no error) still holds the
  others, as before. Two hubs in one program: a model has the id of the first hub that answered, its later changes do
  not reach the other one; as before, closed connection or not. A list or a value several programs change, loaded through a
  connection just opened as a change of it is on its way through another one, or just after one closed: the older state can
  be shown, or an `add()` of the other programs written over. As before, less often; the alpha line asks the hub again.
- What waited for the state of the hub in the closed connection (`add()`, pushes, after a restart) goes on in the other one.
- An answer that names a model of this program before the program knows its id (told first by another connection): the
  place is held by a stand-in, and the model takes it back wherever it is as soon as its id comes. The list kept the
  stand-in until its next change.
- Tests: `test/closeOnTheWay.test.js` and `test/closeFaults.test.js` (a real hub, a network that fails).
- Tests: `test/twoConnections.test.js` (a real hub).
- **A new connection (or the one left open) follows the models a closed connection loaded.** The models are kept in
  one table for the program, by server id. After `close()` (or a connection that gave up) and a new
  `spinalCore.connect` to the same hub, a model reached through a pointer (`File.load`, `Ptr.load`, `load_ptr`, so
  `spinalCore.load` too) was given from memory without asking the hub, which sent its changes to no session: it stayed
  as it was when the first connection closed (`/etc/Status` frozen after a restart and a second connect; any model,
  with or without a restart of the hub). Now another open connection to the same hub loads them back at once; with
  none, the next connection to that hub does once its session is open, as after a restart of the hub (state
  `resyncing`, then `connected`; `lastResync` filled). Only a connection that sent something besides opening its
  session (a load, a change, any command) hands them over: one that only opened a session and closed hands nothing
  over. A program that used several hubs (another url) loads nothing back on its own and says so once. The automatic
  reconnection of one connection was not affected.
- Tests: `test/staleModels.test.js` (a real hub), `test/modelsLeft.test.js` (no hub).

## 2.7.10 (2026-12-23)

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
  poll brings their state" (fail on 2.7.9).
