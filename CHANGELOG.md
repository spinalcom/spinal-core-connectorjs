# Changelog

## Not released (opt/restart-fix-beta, opt/stale-beta)

- **Changes lost by a hub that is killed (or loses its power), and not sent again by the program:**
  - a value changed while the models are loaded back after a restart, answered, then lost by a second restart: the
    state of the hub was put over it in the program too;
  - an attribute replaced twice, the second time while the hub is away, when an attribute was taken out too: the hub
    gives the attributes in another order, which was taken for the state of another program, whose value is newer;
  - a value changed while the request that creates its model was on its way, changed again and lost with the hub: the
    older one stayed;
  - a load answered by the hub whose data was to come by the long poll (4.4.0 and later) never settled when the hub
    died: it is asked again in the next session;
  - a value changed by a program that changes or creates more than 10,000 other models meanwhile could go back to an older
    one in that program, until its next change (a push of the hub that came after the answer; hubs from 4.4.0 on).
- Tests: `test/restartKeep.test.js` (a real hub); `test/restartFuzz.js` (random changes through restarts, started by
  hand).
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
