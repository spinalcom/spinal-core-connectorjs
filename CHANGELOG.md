# Changelog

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
