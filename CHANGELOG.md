# Changelog

## Not released (opt/settled, opt/kidscb)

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
