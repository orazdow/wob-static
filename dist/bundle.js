(function(l, r) { if (!l || l.getElementById('livereloadscript')) return; r = l.createElement('script'); r.async = 1; r.src = '//' + (self.location.host || 'localhost').split(':')[0] + ':35729/livereload.js?snipver=1'; r.id = 'livereloadscript'; l.getElementsByTagName('head')[0].appendChild(r) })(self.document);
/**
 * Thrown by a tracked read whose value is currently pending (an async memo /
 * `createSignal(asyncFn)` / projection / store derivation that hasn't settled
 * yet). Surfacing through the reactive graph is what suspends the consumer
 * scope — the nearest enclosing `<Loading>` boundary catches the throw and
 * renders its fallback until the source resolves.
 *
 * App code rarely catches this directly; `<Loading>` is the canonical
 * handler. The error type is exposed for advanced cases — e.g. interop layers
 * that bridge Solid's pending-throw protocol to a different async strategy,
 * or tests that want to assert on the suspension shape.
 *
 * @example
 * ```ts
 * // Advanced: distinguish "not ready yet" from a real error in custom
 * // boundary plumbing. App code should rely on `<Loading>` / `<Errored>`.
 * try {
 *   const value = readReactiveSource();
 * } catch (err) {
 *   if (err instanceof NotReadyError) throw err; // re-throw to suspend
 *   reportError(err);
 * }
 * ```
 */
class NotReadyError extends Error {
    constructor(r) {
        // Control-flow throw: it happens on every read of a pending source, so in
        // production skip V8's eager stack capture (proportional to stack depth —
        // real cost under SSR) by zeroing the V8-specific stackTraceLimit around
        // super(). Dev keeps the stack for debuggability; non-V8 engines (no
        // stackTraceLimit) take the plain path.
        const o = Error;
        const t = o.stackTraceLimit;
        if (t) o.stackTraceLimit = 0;
        super();
        if (t) o.stackTraceLimit = t;
        this.source = r;
    }
}

class StatusError extends Error {
    constructor(r, o) {
        // Best-effort message: formatting must never replace the original (#4112).
        try {
            var t = String(o instanceof Error ? o.message : o);
        } catch {}
        super(t, {
            cause: o
        });
        this.source = r;
    }
}

/** Return the user's error from an internal status wrapper. */ function unwrapStatusError(r) {
    return r instanceof StatusError ? r.cause : r;
}

class NoOwnerError extends Error {
    constructor() {
        super("");
    }
}

class ContextNotFoundError extends Error {
    constructor() {
        super("");
    }
}

const REACTIVE_NONE = 0;

const REACTIVE_CHECK = 1 << 0;

const REACTIVE_DIRTY = 1 << 1;

const REACTIVE_RECOMPUTING_DEPS = 1 << 2;

const REACTIVE_IN_HEAP = 1 << 3;

const REACTIVE_IN_HEAP_HEIGHT = 1 << 4;

/** L2 — the node sits on its owner's parked frame (`_x._pendingFirstChild`):
 * it is the displayed frame until the owner's commit disposes it. Set by
 * `markDisposal` over the parked subtree; carried through every per-pass
 * flag wipe (#3543). Scheduling reads it once, at the heap pop: a zombie's
 * recompute is deferred past the seam (`deferZombie`). */ const REACTIVE_ZOMBIE = 1 << 5;

const REACTIVE_DISPOSED = 1 << 6;

/** L2 — this pass read the future (a tracked read of a CONFIG_HELD node).
 * Lives for the pass only: set by `read`, consumed by `recompute`'s publish
 * (a first pass that read the future is born held, F-7), wiped with the
 * pass's other per-pass bits. */ const REACTIVE_JOINED = 1 << 7;

const REACTIVE_SNAPSHOT_STALE = 1 << 8;

const REACTIVE_LAZY = 1 << 9;

const REACTIVE_MANUAL_WRITE = 1 << 10;

/** L2, rule 3 — the node's LAST pass was a render effect's read of the
 * future as committed (`frameRead`): the frame shows the committed world
 * beside a future it also derives from, and re-derives at the landing.
 * Survives its own pass's wipe; the next pass's wipe clears it (a pass that
 * re-derived the frame — in the future, or without the held read — owes the
 * landing nothing). The landing consumes it (the transaction's `_reruns`). */ const REACTIVE_FRAME_READ = 1 << 11;

/**
 * A dependency write landed while this subscriber was mid-recompute — a
 * nested pull committed beneath one of its reads (#3037). The heap refuses
 * RECOMPUTING nodes, so recompute's tail consumes this latch and reschedules:
 * values the pass read before the nested commit are stale. Only set for
 * links validated this pass (gen-current): a write to an untouched link is
 * either re-read later in the pass (fresh) or trimmed with it (not a dep).
 */ const REACTIVE_MISSED_WAKE = 1 << 12;

/** A `refresh()` asked this node to re-ask its question (F-9, D-23):
 * consumed by the next pass, which — going pending — classifies its flight
 * quiet (`_x._reask`). */ const REACTIVE_REASK = 1 << 13;

/** The pass was served a node's ambient staging — written this flush, not
 * held. If the flush parks, the pass is the frame's with it (the same sync
 * frame as the async): a verdict read cannot break it out. Per pass. */ const REACTIVE_STAGED_READ = 1 << 14;

/** Lanes — the node (a lane's member) was dirtied by the lane's own
 * re-staging (a re-guess, lane work re-derived): its next pass is the
 * lane's from the start (`recompute`), not a stale reader's re-run by an
 * unrelated write (#3460). Consumed by the pass. */ const REACTIVE_LANE_DIRTY = 1 << 16;

/** Lanes — the pass read a lane's value as lane work (`enterLane`): a
 * tracked derivation's read of displayed optimism, a verdict read routed
 * into the holder's verdict lane. A pass in a lane's seat that read none of
 * its world has left the lane (`recompute`'s tail). Per pass. */ const REACTIVE_LANE_READ = 1 << 17;

/** Lanes — a render effect in the frame's seat was served the screen
 * for a lane's node (`laneRead`: a stale reader of a lane that has not
 * shown). Its pass computing exactly what it last applied has nothing to
 * run — an effect has no comparator, and the guess's notification is not a
 * change it can see. Per pass. */ const REACTIVE_SCREEN_READ = 1 << 18;

/** A verdict reader whose probe was answered before the flush had a
 * transaction (verdict.ts `watchVerdict`): the seam re-runs it even if a
 * later read of the same pass routed it into a verdict lane — that was not
 * the probe's answer (lanes.ts). Per pass. */ const REACTIVE_PROBE_UNANSWERED = 1 << 19;

/** An observation-lifecycle node found unobserved by a settle (#2934) while
 * a pass of it was already queued — a source's landing re-enqueued the
 * `_blocked` reader it walks (`settlePendingSource`). The release waits for
 * that pass: a memo nobody read has still produced what the flushes it
 * missed gave it (D-22, #4474), so the queued pass runs, then `recompute`'s
 * tail releases the node. Survives the head wipe; the tail consumes it. */ const REACTIVE_RELEASE_AFTER = 1 << 22;

/** A computed its own owner reads (a memo reading the memo it created): the
 * owner sits below it (heights put owners first), so a wake of it wakes the
 * owner too — the owner's pass re-creates it and is what its readers see. */ const REACTIVE_OWNER_READS = 1 << 23;

// Static configuration bits packed into Owner/Computed/Signal _config.
const CONFIG_OWNED_WRITE = 1 << 0;

const CONFIG_NO_SNAPSHOT = 1 << 1;

const CONFIG_TRANSPARENT = 1 << 2;

const CONFIG_IN_SNAPSHOT_SCOPE = 1 << 3;

const CONFIG_CHILDREN_FORBIDDEN = 1 << 4;

const CONFIG_AUTO_DISPOSE = 1 << 5;

const CONFIG_SYNC = 1 << 6;

// CARVE 3: REACTIVE_ZOMBIE, CONFIG_AUTHORITATIVE_READ, CONFIG_DIRECT_COMMIT,
// CONFIG_HELD_CHILDREN, CONFIG_INPUTS_PUBLISHED and CONFIG_ADOPTED_UNFLUSHED
// (transaction holds, zombies, until()'s authoritative view) went with the
// transactions.
// L2 (step 2): four bits, all maintained by the node's commit.
/** The node has a pass awaiting commit: its live children (and `_disposal`)
 * are that pass's and were never shown — a re-pass tears them down on the
 * spot, while the frame parked on `_x._pendingFirstChild` keeps waiting for
 * the commit. Set by `recompute` when it queues the node. */ const CONFIG_STAGED = 1 << 7;

/** The node's staged state is in the future: the flush that staged it
 * parked. A write to it, a tracked read of it by a derivation, or a pass
 * over a derivation holding it joins the future (the flush parks). Render
 * effects are the frame, not derivations (rule 3): reading it outside a
 * parking flush they see the committed value and hold nothing, and are
 * re-derived at the landing. Set at the park seam on every staged node. */ const CONFIG_HELD = 1 << 8;

/** A member of the uncommitted frame a held pass built (ruling A): set at
 * the park seam on every computed under a staged node (`holdFrame`). Never
 * shown, it has no screen: its reads are its transaction's, whichever flush
 * runs it (`bornInto`, #4010). Cleared by its commit. */ const CONFIG_HELD_FRAME = 1 << 20;

/** F-1 (#3305): a commit published this flight's inputs
 * beneath it — the node was pending, nothing staged, when it committed — so
 * its committed value is torn against the visible frame. A render effect
 * revealing it cannot be a stale reader: it observes the flight (pends,
 * holds) instead of showing the pre-flight value. Outlives the flight that
 * earned it for as long as the node stays pending, and no longer: the
 * commit that lands a value clears it. */ const CONFIG_INPUTS_PUBLISHED = 1 << 10;

/** Lanes — the node has a lane's value (`_x._lane`): a written guess
 * (CONFIG_GUESS) or a lane pass's derivation of one. Its lane is
 * `_x._transaction`. The gate to the lane arm of `read`; `_value` stays the
 * committed truth and `_pendingValue` a transaction's staging throughout —
 * a value's world is where it lives, never a bit. */ const CONFIG_OVERRIDE = 1 << 11;

/** A store slot node (`slotSignal`): a leaf, presence, container or deep
 * witness of a store target. One literal, no `_x` at birth; the last-one-out
 * sweep dispatches it to the store's shared release hook (graph.ts) instead
 * of a per-node `_unobserved` closure. */ const CONFIG_SLOT_NODE = 1 << 12;

/** D-41: the staged value in `_pendingValue` is an error — an
 * answer of the held frame, published at its landing like a value. */ const CONFIG_STAGED_ERROR = 1 << 21;

/** Lanes — the node carries a written guess (`optimisticWrite`): its own
 * source recomputing it, or a plain write landing on it, is the truth
 * (`supersede`). A lane's derived staging is not. */ const CONFIG_GUESS = 1 << 13;

/** The node's pass read a verdict (`isPending`/`latest`): a dependency going
 * pending is a question for its next pass — the verdict changed — so the
 * propagation re-derives it instead of marking it pending (as a kept-tail
 * link does, D-10). Set at the window, never cleared: a reader that stopped
 * asking re-derives once and goes pending through its own read. The same
 * bit as REACTIVE_PROBED: a pass's probe (or a read of a verdict memo,
 * core.ts `read`) carries into the config at its end without a shift. */ const CONFIG_VERDICT = 1 << 15;

/** A dependency's status is a question for this node's pass, not a fact
 * about its current one: the propagation re-derives it instead of marking
 * it, for errors as for pending (as CONFIG_VERDICT). A boundary's output
 * (show the content, or the fallback) and its `on` node (boundaries.ts); a
 * promise over an expression (`resolve`/`until`, signals.ts: the pass reads
 * the error and rejects, or re-asks a pending source). */ const CONFIG_REDERIVE = 1 << 14;

/** An answered `createDeferred` node (deferred.ts): held because a
 * downstream hold staged its landing, its re-pass is a lagging question,
 * not an answer, and joins no transaction (D-40). */ const CONFIG_LAGS = 1 << 19;

// Presence bits (stage-3 hot-path monomorphism, DESIGN-PATCH-CHANNEL §11b):
// optional per-node slots (_overrideValue, _pendingSignal/_latestValueComputed,
// _snapshotValue, _optimisticLane) are NOT part of every node's hidden class —
// reading a missing property defeats V8's inline caches on the hottest write/
// notify loops. These bits live on the always-present `_config` so hot paths
// pay one monomorphic masked read and only touch the optional field when its
// installer flagged it. Bits are STICKY ("may be set") — the guarded field
// read remains authoritative.
const CONFIG_HAS_SNAPSHOT = 1 << 9;

/** Fresh-pull reader (awaitable `refresh()`'s waiter effect): a read of a
 * dirty source recomputes it inline even when the height gate defers to the
 * flush. Closes the same-flush ordering race where a waiter created
 * alongside a refresh() mark read the PRE-re-ask value as settled and
 * delivered stale; with the pull, the waiter either parks on the re-ask's
 * pending window (async — woken by the settle walk, which runs on every
 * landing including equal-value ones) or serves its sync answer. resolve()
 * deliberately keeps that race — its contract is "first settled value"
 * (#2930), not "next quiescent state". */ const CONFIG_FRESH_READ = 1 << 16;

/** F-10: the node was written inside a recompute that ran OUTSIDE a flush
 * (a creation-time compute — boundary machinery, a mapArray's first run). Such
 * a write is promoted at that recompute's end: readers in the same block see
 * it. Cleared when the next flush begins; set only on that rare path. */ const CONFIG_PROMOTED = 1 << 22;

/** The frame (rule 3, D-3): a render effect (set at creation, as
 * `EFFECT_RENDER << 23` — keep the two in step), and a boundary's tree and
 * output (boundaries.ts) — structure between the content and the render
 * effect that shows it, not a user derivation of the content. Outside a
 * hold's own flush it reads that hold's values as committed and is
 * re-derived at its landing, and a re-pass of it publishes mainline: it
 * joins nothing, so two mounts under one boundary made in separate flushes
 * keep their holds apart (D-4, S-5 rows 1′–3′, #4283). */ const CONFIG_FRAME = 1 << 23;

/** The node's last answering pass registered a flight: an async memo. Kept
 * by the verdict engine alone (verdict.ts `holdWork`), which reads it. */ const CONFIG_ASYNC = 1 << 29;

const STATUS_NONE = 0;

const STATUS_PENDING = 1 << 0;

const STATUS_ERROR = 1 << 1;

const STATUS_UNINITIALIZED = 1 << 2;

/** An error that answered a node's first read (no value has ever landed):
 * the error, not UNINITIALIZED, is its status while shown, but a re-ask
 * makes it uninitialized-pending again — it still has no value (#4244). */ const STATUS_NO_VALUE = 1 << 3;

/** `catchHook`'s answer when the catcher is a boundary re-armed by
 * `on` (truthy, as any catch): what it collects is its own, not the hold's. */ const CAUGHT_REARMED = 2;

const EFFECT_RENDER = 1;

const EFFECT_USER = 2;

const EFFECT_TRACKED = 3;

const NOT_PENDING = {};

const defaultContext = {};

/**
 * Brand symbol used by `Refreshable<T>` values (projection stores, async
 * memos) to expose their underlying computation to `refresh()`. Not part of
 * the user-facing API.
 *
 * @internal
 */ const $REFRESH = Symbol("refresh");

const NewSet = Set;

let attrHooks = null;

// L2 (step 2): the parked frame. A pass parks the previous frame's children
// and `_disposal` list on `_x._pendingFirstChild` / `_x._pendingDisposal`
// (`parkChildren`, core.ts); they keep reacting until the node's commit
// disposes them (`zombie` walk below) or the owner dies. `markDisposal` flags
// the parked subtree REACTIVE_ZOMBIE: the splice guard and the reawaken path
// key off it, and the heap defers a zombie's recompute past the seam (no
// second heap — the deferral list in scheduler.ts).
function markDisposal(e) {
    let n = e.pe;
    while (n) {
        n.R |= REACTIVE_ZOMBIE;
        markDisposal(n);
        n = n.Ge;
    }
}

// The first error a cleanup threw, boxed so a thrown `undefined` still
// counts. A throwing cleanup stops neither its siblings nor the rest of the
// tree: every cleanup runs. The error is rethrown once the teardown is over:
// by a root's dispose call outside a flush (`disposeRootSelf`), otherwise when
// the flush ends (`flush`; `runCleanup` schedules one), so a flush is never
// left half-applied. A halt drops it: the error that halted is the one
// reported, and a stale one must not surface from a later, unrelated dispose.
let cleanupError;

/** Runs a cleanup or `unobserved` hook; a throw is collected, not raised. @internal */ function runCleanup(e) {
    try {
        e();
    } catch (e) {
        cleanupError ||= [ e ];
        schedule();
    }
}

/** Rethrows the error `runCleanup` collected, once; `drop` discards it. @internal */ function rethrowCleanupError(e) {
    const n = cleanupError;
    cleanupError = undefined;
    if (n && !e) throw n[0];
}

function disposeChildren(e, n = false, r) {
    const t = e.R;
    if (t & REACTIVE_DISPOSED) return;
    // A parked frame dies with its owner (#3024): the commit that would retire
    // it never comes once the node is DISPOSED, so it drains here or its
    // cleanups never run and it stays subscribed, rerunning in a torn-down
    // tree (#3561). Death only (`self`): a re-pass leaves the frame reacting
    // until the commit.
        if (n) {
        if (!r && e.T !== null && (e.T.me !== null || e.T.Le !== null)) disposeChildren(e, false, true);
        e.R = t | REACTIVE_DISPOSED;
        if (e.X) {
            clearInFlight(e);
            // A death that can unblock the future (L2, `futureBlocked`): a held
            // flight's — a transaction's or a lane's (its `_x._transaction`) — or a
            // stale reader's (REACTIVE_FRAME_READ — a frame that derived from one).
            // An idle pending queue would also pin it until an unrelated flush.
            // Nothing else re-examines a dead node, so make sure a seam comes.
                        if (e.m & STATUS_PENDING && e.T?.Re != null || t & REACTIVE_FRAME_READ || pendingNodes.length) schedule();
        }
    }
    // Typed as a computed so the loop needs no cast alias (the minifier keeps one).
        let l = r ? e.T.me : e.pe;
    if (r) e.T.me = null; else e.pe = null;
    while (l) {
        // Owner teardown is death regardless of the child's own lifecycle
        // (#3024): strip AUTO_DISPOSE so a post-disposal read freezes at the
        // last committed value instead of reawakening in a torn-down tree.
        // Runs before the recursion so already-dormant children (whose
        // disposeChildren call early-returns on REACTIVE_DISPOSED) die too.
        // Only unobserved()'s own node keeps its dormancy — it is never in
        // this loop; its children are rebuilt fresh on reawaken.
        l.l &= ~CONFIG_AUTO_DISPOSE;
        // Heap removal must not be gated on `_deps`: a dependency-free
        // computation queued by refresh() has a null dep list but still sits in
        // the dirty heap, and left there the post-disposal flush recomputes it —
        // recompute() rewriting `_flags` clears REACTIVE_DISPOSED and the node
        // comes back to life (post-unmount runs, leaked cleanups, #2983).
        // deleteFromHeap self-guards on the in-heap flags (and tolerates plain
        // Owners, whose _flags is undefined), so no gate here.
                deleteFromHeap(l, dirtyQueue);
        clearDeps(l);
        // The chain is detached above so a node a cleanup links mid-drain lands
        // on the fresh head and survives. Pointing each drained child's prev at
        // itself routes its later splice onto the detached chain, never the head,
        // and keeps the dev owner-chain-head invariant honest for those children.
                l.Me = l;
        disposeChildren(l, true);
        // Read after, not before: a sibling this disposal made dormant spliced
        // itself out of the detached chain, and a cleanup may then have linked
        // it at the fresh head, which rewrote the `_nextSibling` a pre-read
        // would still be holding.
                l = l.Ge;
    }
    if (!r) e.be = 0;
    // O(1) splice out of parent's chain on individual dispose. Skipped during
    // batch dispose (parent already disposed) and for a zombie (it sits on the
    // parent's parked frame, drained whole by the commit). We leave
    // node._nextSibling intact so outer walks that already advanced past us
    // still reach later siblings.
        if (n && !r && !(t & REACTIVE_ZOMBIE) && e._parent !== null && !(e._parent.R & REACTIVE_DISPOSED)) {
        const n = e.Me;
        const r = e.Ge;
        if (n !== null) n.Ge = r; else e._parent.pe = r;
        if (r !== null) r.Me = n;
        e.Me = null;
    }
    runDisposal(e, r);
    // Final effect-returned cleanup fires at true disposal, after `_disposal`
    // to mirror rerun ordering (compute-phase teardown first, cleanup last).
        if (n && e.ze) {
        const n = e.ze;
        e.ze = undefined;
        runCleanup(n);
    }
}

function linkChild(e, n) {
    const r = e.pe;
    n.Me = null;
    n.Ge = r;
    if (r !== null) r.Me = n;
    e.pe = n;
}

function runDisposal(e, n) {
    // Detach the list BEFORE running it (#3601), as `_cleanup` is (#2813). A
    // cleanup that disposes an ancestor re-enters this node through the death
    // walk while the loop is still running; with the list still attached, that
    // walk ran every entry a second time. Detached, the re-entrant drain finds
    // nothing. The same shape latched a throwing cleanup: the list survived the
    // throw and every later drain re-ran and re-threw it.
    const r = n ? e.T.Le : e.ke;
    if (!r) return;
    if (n) e.T.Le = null; else e.ke = null;
    if (Array.isArray(r)) {
        // Unwind order (#3572, restores 1.x #1562): later registrations run
        // before earlier ones. Children have already been disposed by the caller,
        // so with LIFO a body that registers cleanup before creating its children
        // tears down after them — the same order a per-component owner gives.
        for (let e = r.length - 1; e >= 0; e--) {
            runCleanup(r[e]);
        }
    } else {
        runCleanup(r);
    }
}

function childId(e, n) {
    while (e.l & CONFIG_TRANSPARENT && e._parent) e = e._parent;
    if (e.id != null) return formatId(e.id, e.be++ );
    throw new Error;
}

/**
 * Allocates and returns the next stable child id for `owner`. Used by
 * hydration plumbing and `createUniqueId`. Not part of the user-facing API.
 *
 * @internal
 */ function getNextChildId(e) {
    return childId(e);
}

/**
 * The id a freshly-created node inherits: an explicit `options.id` wins;
 * transparent nodes share their parent's id; otherwise the parent's next
 * child id is consumed (or `undefined` outside an id-carrying tree).
 */ function inheritId(e, n, r) {
    return e?.id ?? (n ? r?.id : r?.id != null ? getNextChildId(r) : undefined);
}

function formatId(e, n) {
    const r = n.toString(36), t = r.length - 1;
    return e + (t ? String.fromCharCode(64 + t) : "") + r;
}

/**
 * Returns the currently-tracking observer (the computation that subscribes to
 * reactive reads at this point), or `null` if reads here would be untracked.
 * Used by reactive primitives that need to know whether they're inside a
 * tracking scope. App code rarely needs this — see `getOwner()` for the
 * lifecycle owner instead.
 *
 * @example
 * ```ts
 * // Library predicate: only register a hot-path subscription when the
 * // caller is inside a tracking scope (memo / effect compute / JSX).
 * function trackIfTracked(source: () => unknown) {
 *   if (getObserver()) source();
 * }
 * ```
 */ function getObserver() {
    return tracking ? context : null;
}

/**
 * Returns the current reactive **owner** — the lifecycle node that the next
 * `cleanup()` / `onCleanup()` / `createSignal()` etc. will be attached to.
 *
 * Returns `null` if called outside any owner. Capture the owner with
 * `getOwner()` and re-enter it later with `runWithOwner(owner, fn)` to attach
 * disposables created from a callback (event handler, async resolution, etc.)
 * back to a component's lifecycle.
 *
 * @example
 * ```ts
 * function defer<T>(fn: () => T) {
 *   const owner = getOwner();
 *   queueMicrotask(() => runWithOwner(owner, fn));
 * }
 * ```
 */ function getOwner() {
    return context;
}

/**
 * Low-level: registers `fn` as a disposal callback on the current owner.
 * Most code should use `onCleanup()` from `solid-js`, which adds dev-mode
 * checks. `cleanup()` is the unchecked primitive used by internals; `owner`
 * (internal) targets a specific owner's disposal list instead of the ambient
 * one.
 */ function cleanup(e, n = context) {
    if (!n) return e;
    if (!n.ke) n.ke = e; else if (Array.isArray(n.ke)) n.ke.push(e); else n.ke = [ n.ke, e ];
    return e;
}

function disposeRootSelf(e = true) {
    disposeChildren(this, e);
    // Outside a flush the dispose call rethrows; inside one, the flush does.
    // Kept out of `disposeChildren`, whose hot path it slows.
        if (cleanupError && !globalQueue.Y) rethrowCleanupError();
}

/**
 * Creates a fresh owner attached as a child of the current owner (or as a
 * detached root if there is none). Used by framework internals to group
 * cleanups; app code should use `createRoot()` (host a reactive scope outside
 * a component) or `runWithOwner()` (re-enter a captured owner).
 *
 * @internal
 */ function createOwner(e) {
    const n = context;
    const r = e?.transparent ?? false;
    // Prod and observe boilerplates (see core.ts computed()). The observe
    // literal carries the `_name` and `_loc` slots the rendering layer fills
    // with the component label and JSX site (`owner._name = "<App>"`,
    // `owner._loc = "src/App.tsx:3:5"`) — slots, so labelling a root is a
    // plain store rather than a shape fork between labelled and plain roots.
        const t = {
        id: inheritId(e, r, n),
        l: r ? CONFIG_TRANSPARENT : 0,
        // Present from birth: disposeChildren marks death here on roots too, and
        // a first store of a missing property is a shape transition plus a
        // properties-store allocation per root — on a 100×4 table teardown that
        // was 12 KB and most of disposal's time.
        R: REACTIVE_NONE,
        Qe: true,
        Ke: n?.Qe ? n.Ke : n,
        pe: null,
        Ge: null,
        Me: null,
        ke: null,
        A: n?.A || defaultContext,
        be: 0,
        T: null,
        _parent: n,
        dispose: disposeRootSelf
    };
    if (n) linkChild(n, t);
    return t;
}

/**
 * Creates a reactive root — an owner scope with its own `dispose()`. A root
 * created inside an existing owner is owned by it and is disposed when the
 * parent is disposed; call `dispose()` to tear it down earlier. To create a
 * root that outlives its creator, detach explicitly:
 * `runWithOwner(null, () => createRoot(...))`. Pass `id` to seed hydration
 * ids for the tree it owns.
 *
 * `dispose()` tears down every signal, memo, effect, and `onCleanup`
 * registered inside the root.
 *
 * Use this to host long-lived reactive scopes outside of a component (custom
 * controllers, app bootstrapping, tests). Inside a component, prefer
 * letting Solid's component lifecycle own things.
 *
 * @example
 * ```ts
 * // At module level there is no owner, so this root lives until disposed.
 * const dispose = createRoot(dispose => {
 *   const [n, setN] = createSignal(0);
 *   createEffect(() => n(), value => console.log(value));
 *   setInterval(() => setN(x => x + 1), 1000);
 *   return dispose;
 * });
 *
 * // Later, to tear everything down:
 * dispose();
 *
 * // Inside an owner (component, effect, another root), detach explicitly
 * // if the root must outlive its creator:
 * const detached = runWithOwner(null, () => createRoot(d => d));
 * ```
 *
 * @description https://docs.solidjs.com/reference/solid-js/advanced/owner-introspection/create-root
 */ function createRoot$1(e, n) {
    const r = createOwner(n);
    // A bound function, not an arrow: an arrow would share this scope, which
    // holds `init`, so keeping `dispose` would keep `init` and all it closes
    // over alive (#4095).
        return runWithOwner(r, e, disposeRootSelf.bind(r, true));
}

let laneStageHook = null;

/** core.ts `frameRead` served lane work or a verdict reader a held node's
 * committed value (lanes.ts `laneServed`). */ let laneServedHook = null;

/** A guess was written (guesses.ts `optimisticWrite`): the arms only a guess
 * reaches (CONFIG_GUESS) — a build without `createOptimistic` or
 * `createOptimisticStore` never sets it, and its bundler folds them. */ let guessing = false;

let freshHook = null;

/** Verdicts (verdict.ts). */ let observeFlightHook = null;

/** D-25's hold work (verdict.ts `holdWork`): on `source` going pending,
 * whether verdict reader `n` waits on it instead of re-deriving. */ let holdWorkHook = null;

/** D-8 (verdict engine), at the flush: the readers a tick netting to its
 * starting value woke are let go (verdict.ts `revert`). */ let revertHook = null;

let externalUntrackHook = undefined;

/** Live transactions — opened, unmerged, not landed. Scanned at every seam
 * while non-empty; nothing on the plain path. */ const transactions = [];

/** Observe tier: this flush parked its transaction (`holdStart` fired). */ let holding = false;

/** A transaction (listed here) or a lane (lanes.ts lists its own). */ function newTransaction(e, o = null) {
    const n = {
        ln: [],
        rn: [ [], [] ],
        fn: [],
        eo: null,
        _parent: o,
        P: e,
        Pe: null,
        tt: 0,
        nt: false,
        nn: null,
        Ue: false,
        un: false,
        I: null
    };
    transactions.push(n);
    return n;
}

// Lanes (plan sec. 28, 2026-10-02; lanes.ts). A lane is "a new base of a transition":
// the sub-frame an optimistic write opens in the transition of the frame it
// is made in. It sees the screen plus its own guesses (plan sec. 19), breaks out of
// the parent's hold — its effects run now — and holds itself if its own
// derivations hit async. It ends when the parent lands: a guess reverts to
// the truth it covered, or lands as the truth that superseded it. A frame
// that does not park has nothing to be optimistic over: the write is void.

// The seat of a pass is its node's: a node carrying a lane's value runs as
// the lane's whoever dirtied it; a derivation's tracked read of a lane's
// value moves its pass into the lane; a leaf's never does (it reads the
// screen). Lane work's values go to the lane slot, its runs to the lane's
// queues; the rest of the frame is the flush's.
/** The lane the running pass is work of; set at `recompute`'s head from the
 * node, moved by a derivation's lane read, saved and restored around the
 * pass. */ let passLane = null;

/** The transaction this flush parks into: set by the first join, merged
 * with every further one. Consumed at the seam. A join outside a flush (a
 * mount's pending observer, a write to a held node, an action opening)
 * schedules the seam that consumes it: membership is the tick's — the same
 * synchronous frame — and the next tick's writes are not this one's. */ let flushTransaction = null;

/** The transaction the passes running OUTSIDE a flush this tick derive from
 * (a mainline mount, a mainline re-pass): the passes' own (A29, creation-
 * time form — "the entry is the pass's alone"): their results are staged
 * into it, and nothing else in the tick is — a write made after the mount
 * is a mainline write, a render effect mounted beside it a stale reader.
 * Inside a flush, or in a tick that already has its transaction (an
 * action's body), the frame joins instead (`flushTransaction`) — except a
 * first pass a loading boundary that has not shown content catches (`own`,
 * A29's boundary exemption, #3540): it is the boundary's, not the tick's,
 * and a flush that has joined nothing keeps it pass-scoped as outside one.
 * Cleared by the flush the join schedules, and at the end of a flush that
 * set it. */ let passTx = null;

function joinPassTx(e, o) {
    if (globalQueue.Y && !o || flushTransaction !== null) return joinFuture(e);
    if (passTx === null) passTx = resolveTx(e); else merge(resolveTx(e), passTx);
    schedule();
}

/** The transaction holding a node (CONFIG_HELD set), resolved through
 * merges; the path is compressed. */ function txOf(e) {
    return e.T.Re = resolveTx(e.T.Re);
}

/** `t` resolved through merges while it is still parked or open; null once
 * it has landed. */ function liveTx(e) {
    e = resolveTx(e);
    return transactions.indexOf(e) !== -1 ? e : null;
}

function resolveTx(e) {
    while (e.eo !== null) e = e.eo;
    return e;
}

function joinFuture(e) {
    // A landed transaction holds nothing: a write to a node it still lists
    // (a cleanup its own landing ran) is the landing's, committed after it
    // (#4089). Joining it would park the flush in it, or merge it while it is
    // no longer in `transactions` (#5159). `liveTx` resolves the merges.
        const o = e && liveTx(e), n = flushTransaction;
    if (n === null) {
        if (e === null || o) flushTransaction = o || newTransaction(false);
    } else if (o) merge(o, n);
    if (!globalQueue.Y) schedule();
}

function merge(e, o) {
    // Both ends resolved: a stale pointer to a transaction already merged
    // into the other would close a cycle `resolveTx` never leaves.
    e = resolveTx(e);
    o = resolveTx(o);
    if (e === o || e.P || o.P) return;
    e.eo = o;
    o.tt += e.tt;
    o.nt ||= e.nt;
    append(o.ln, e.ln);
    append(o.rn[0], e.rn[0]);
    append(o.rn[1], e.rn[1]);
    append(o.fn, e.fn);
    if (e.I !== null) append(o.I ??= [], e.I);
    transactions.splice(transactions.indexOf(e), 1);
}

/** A15: a hold is a property of the async node — observed pending by a
 * render reader. A transaction is blocked while a node it holds, in flight,
 * has one: a pending render effect (the frame itself), or a pending held
 * node a render effect reads. A stale reader served the committed value
 * never went pending, but derives from the flight all the same (#3494) and
 * is still linked to it; a memo between them is pending, and held, too — so
 * one hop of `_subs` is the chain. Reads of the reader's LAST pass only (the
 * link's generation is the pass's): a tail kept for A30 — the committed
 * frame's dependency, awaiting the run that retires it — is not a read of
 * the flight, and a reader that stopped reading releases it (O3, #3494).
 * An errored pass (NotReady included) did not stop: it never got there, and
 * its full list stands (A30) — the reads it did not reach still observe. A
 * flight nobody renders holds nothing (A29). Only the nodes `t` still owns
 * count: one a lane took over since is the lane's to wait on. A guess whose
 * own truth is in flight blocks the lane's parent, not the lane — it stands
 * in for the flight (A17: "visible until its own fetch settles"). */ function blocked(e) {
    // An action still running in it holds it open (action.ts). Its lanes
    // (lanes.ts): a lane under `t` blocks it while blocked itself.
    return e.tt !== 0 || blockedBy(e.ln, e) || false;
}

/** `own`: the pending node's filter (`ownFlights` passes `ownSource`) — a
 * parameter, not a flag, so a build without lanes or guesses (the only
 * callers of `ownFlights`) does not retain `ownSource`. */ function blockedBy(e, o, n) {
    for (let t = 0; t < e.length; t++) {
        const l = e[t];
        if (!(l.m & STATUS_PENDING) || l.R & REACTIVE_DISPOSED || l.l & CONFIG_GUESS || l.T.Re !== null && txOf(l) !== o || n || 
        // A guess lane's member waiting on re-asks only (`reasks`) keeps what
        // it shows, and a `refresh()` holds nothing new (D-34 ¶3): it does not
        // keep the lane's other work off the screen (#4834: a memo over the
        // shown guess and a fresh answer stayed on its stale committed value).
        guessing) continue;
        // The frame's own pending observer (off screen: this one holds nothing;
        // the next listed node may).
                if (l.i === EFFECT_RENDER) {
            // #4544 (F-6): a frame born into the hold that is pending on what a
            // settled verdict reader's display-ahead value asked for (`read`,
            // CONFIG_AHEAD) does not hold it; the reader re-derives at the
            // landing, and the frame with it. A lane's reveal still waits (S-29).
            if (onScreen(l, o)) return true;
            continue;
        }
        for (let e = l.o; e !== null; e = e.t) {
            const n = e.u;
            // A frame reader: a render effect, or a stale reader of the flight
            // (REACTIVE_FRAME_READ — a verdict reader, `observeFlight`; lane work,
            // `frameRead`): served committed instead of going pending, it derives
            // from the flight all the same and is re-derived at the landing — the
            // frame's observation survives its reader becoming a lane's (a guess
            // over a held window, V5/A17). A probe alone does not hold. A
            // boundary showing content forwards the pending (its output pending,
            // CONFIG_REDERIVE): transparent, its readers hold through it (A33; the
            // lane-membership ruling, 2026-10-05). An output that never committed
            // shows nothing — a mount the frame has not revealed — and holds
            // nothing.
                        if ((n.i === EFFECT_RENDER && n.m & STATUS_PENDING && true || n.R & REACTIVE_FRAME_READ || n.l & CONFIG_REDERIVE && n.m === STATUS_PENDING) && (e.Ne === n.de || n.T?.U != null) && !(n.R & REACTIVE_DISPOSED) && onScreen(n, o)) return true;
        }
    }
    return false;
}

/** A frame reader whose say counts for `t`'s hold — `t` the transaction
 * being judged: not a zombie whose removal `t` stages (A15 #3463: a re-ask
 * in the unmount frame lands its pending on the zombie it unmounts — the
 * compiled <Show> of #3372; a zombie blocks every other judgment while it
 * is visible, a lane's reveal included: only the commit that disposes it
 * makes its say moot), and not behind a fallback (A33: a boundary showing its fallback is the display of
 * everything under it, so a reader there is not on screen and holds
 * nothing — boundaries.ts). */ function onScreen(e, o) {
    return !(e.R & REACTIVE_ZOMBIE && removalStagedBy(e, o));
}

/** A15 (#3463): a reader whose removal is staged — a zombie, parked by a
 * pass awaiting its commit — is still on screen and live for every hold,
 * except the transaction staging its removal: for that one its say is moot
 * (done, and the commit disposes it; not done, and it stays parked). The
 * staging transaction is the one holding the pass that parked the frame:
 * the nearest non-zombie ancestor. */ function removalStagedBy(e, o) {
    while (e?.R & REACTIVE_ZOMBIE) e = e._parent;
    return e?.l & CONFIG_HELD && e.T?.Re != null && txOf(e) === resolveTx(o);
}

/** Unchanged passes this flush whose stale dependency tail awaits the
 * flush's verdict (A30, #3469): trimmed when the flush commits, kept when
 * it parks — the committed frame still derives from the previous pass's
 * dependencies, and a write to one of them must reach the node until a
 * committing pass replaces it. */ const heldTrims = [];

function heldTrim(e) {
    heldTrims.push(e);
}

/** Zombies popped from the dirty heap this flush (`deferZombie`). The seam
 * decides their fate: a park cancels them (the writes that dirtied them are
 * held with it); a commit runs the survivors — the ones whose owner is still
 * awaiting its commit — in height order, after the commits that would have
 * disposed them (#3546). No second heap: the list is the deferral. */ const deferredZombies = [];

function deferZombie(e) {
    deleteFromHeap(e, dirtyQueue);
    e.R &= -4;
    deferredZombies.push(e);
}

/** Put a staged node in a transaction: flagged, stamped, on its landing
 * list. */ function holdNode(e, o) {
    e.l |= CONFIG_HELD;
    list(e, o);
}

/** Put a node on a transaction's list, once: a node's `_transaction` is the
 * transaction whose `_nodes` it is on (every site that sets one does the
 * other), so a re-pass, a re-landing or a re-staging adds nothing. */ function list(e, o) {
    const n = ext(e);
    if (n.Re === o) return;
    n.Re = o;
    o.ln.push(e);
}

/** Hold the (uncommitted) frame under a held pass: every computed in the
 * live child chain, recursively. Plain owners are walked through, not held
 * — nothing reads or re-passes them. Once per park, over the parked frames
 * only; recomputes pay nothing for it. A lane's node in the frame (listed on
 * a lane: a verdict reader broken out of this very hold — display-ahead — or
 * a derivation of a guess, CONFIG_OVERRIDE; a lane pass's effect) is the
 * lane's, as the seam's own loop has it: "lane work never makes its node
 * transaction work" (A15, #3698). Re-listed here it would carry the lane's
 * value on the transaction's list, where the landing nulls its transaction
 * and `dissolveLane` no longer finds it — a lane node with no lane, which the
 * next read of it trips over (`laneRead` → `txOf`). Its frame is the lane's
 * too (ruling A: a lane pass's children are the lane's), revealed and
 * retired at the lane's seam. */ function holdFrame(e, o) {
    for (let n = e.pe; n !== null; n = n.Ge) {
        if (n.T?.Re?.P) continue;
        if (n.X !== undefined) {
            if (!(n.l & CONFIG_HELD)) holdNode(n, o);
            n.l |= CONFIG_HELD_FRAME;
        }
        holdFrame(n, o);
    }
}

const dirtyQueue = {
    et: new Array(2e3).fill(undefined),
    p: false,
    Fe: 0,
    Et: 0
};

let clock = 0;

let scheduled = false;

let halted = false;

let haltNotified = false;

let syncDepth = 0;

// Dev: render effects that hit root while a flush is mid-heap (`globalQueue._running`);
// a higher-height `on` in the same flush may still arm its boundary and catch
// them before the pass settles (#5203). Checked after `settle()`.
let _unhandledAsync = null;

// Dev-only marker for the effect half of createEffect/createRenderEffect, so
// flush() can report the no-op instead of failing silently (React parity).
/** @internal Action bodies on the stack (action.ts): `flush()` is refused
 * inside one — the body's writes are its transaction's and commit when it
 * settles; a drain mid-step cannot reveal them, and dev says so. Read live
 * by `@solidjs/web`'s server function transport: a call made while it is
 * nonzero is the action's mutation (#4913). */ let actionDepth = 0;

function enterAction() {
    actionDepth++;
}

function exitAction() {
    actionDepth--;
}

/** Provenance (A18, #3331): the question being asked — an action's
 * sequence while a slice of its body and the flush that carries it run, 0
 * otherwise. A guess is stamped with it (lanes.ts; a mainline guess takes a
 * fresh sequence: the newest intent), a flight with the question that
 * started it (async.ts; mainline is always the current question). An
 * answer from an older question than the guess it lands on is stale: held
 * silently, it does not move the graph. */ let question = 0;

let questions = 0;

function setQuestion(e) {
    question = e;
}

function nextQuestion() {
    return ++questions;
}

const MAINLINE_QUESTION = 2147483647;

function schedule() {
    if (halted) {
        notifyHalted();
        return;
    }
    if (scheduled) return;
    scheduled = true;
    if (!syncDepth && !globalQueue.Y) {
        queueMicrotask(flush);
    }
}

/**
 * Permanently halts the reactive system. Called when a user error escapes
 * every boundary — app state is undefined at that point, so scheduling stops
 * entirely rather than limping along with a half-applied update.
 */
/**
 * The key a root owner carries its client error hook under (`render`'s
 * `onError`) — registered, so a runtime writes it with no import of the hook
 * module (core/error-hooks.ts) and no property mangling in the way. Defined
 * HERE, not there: a runtime that only writes the key must not retain the
 * hook machinery (pay-for-use).
 */ const ROOT_ERROR_HOOK = Symbol.for("solid-js/root-error-hook");

const HALTED = "[REACTIVITY_HALTED]";

function haltReactivity(e) {
    if (halted) return;
    halted = true;
    // A cleanup error collected before the halt is dropped (owner.ts).
        rethrowCleanupError(true);
    let o = HALTED;
    // Surface the cause here too: callers rethrow it, but a creation-time throw
    // unwinds through ancestor recomputes that convert it to status instead of
    // surfacing it (#2884), so the rethrow alone cannot guarantee visibility.
    // Where the platform has one, hand the cause to its uncaught-error channel
    // (`reportError` → `error` event → window.onerror / error monitoring): a
    // halt that only reaches console.error leaves a page that LOOKS alive with
    // nothing an app or its telemetry can act on (#3338 — an uncaught throw
    // during the hydration render). The rethrow may reach the top as well in
    // the non-swallowed cases; a duplicate report beats a silent one.
        const n = e !== undefined && globalThis.reportError;
    n || e === undefined ? console.error(o) : console.error(o, e);
    n && n(e);
}

// Logs on the first write after a halt so a frozen interaction is traceable.
function notifyHalted() {
    if (haltNotified) return;
    haltNotified = true;
    console.error(HALTED);
}

class GlobalQueue {
    rn=[ [], [] ];
    Y=false;
    flush() {
        if (this.Y) return;
        this.Y = true;
        // A28: companions of nodes written since the last flush mirror the
        // flushed world — re-synced inside the running window (the write is
        // "flushed" from here on).
                resyncUnflushedCompanions();
        passLane = null;
        passTx = null;
        try {
            // Sweep before the heap: unobserved() pulls swept nodes out of it, so
            // a dormant memo dirtied in the same tick is reclaimed instead of
            // recomputed; late subscribers (an effect reading a swept memo this
            // flush) revive it, which is the pay-for-use contract.
            sweepDormant();
            if (revertHook) ;
            runHeap(dirtyQueue, GlobalQueue._e);
            this.settle();
            clock++;
            if (false && _unhandledAsync !== null) ;
            // A write the commit sweep staged with no subscriber to dirty is work
            // too — the next round commits it.
                        scheduled = dirtyQueue.Et >= dirtyQueue.Fe || pendingNodes.length !== 0;
            this.run(EFFECT_RENDER);
            this.run(EFFECT_USER);
            if (false && holding) ;
            if (false && !scheduled) ;
            if (false) ;
        } finally {
            this.Y = false;
            passTx = null;
        }
    }
    /** L2 — the seam: end of the pure phase. Commit this flush's staged nodes,
     * or park them with the transaction the flush joined; then land every
     * transaction no frame is waiting on. The landing flush is an ordinary
     * flush: the settle walk (async.ts) re-ran the parked readers in its pure
     * phase, and here no flight the transaction holds has a frame deriving
     * from it (`blocked`). */    settle() {
        const e = flushTransaction;
        flushTransaction = null;
        // A lane's own flush (its flight landing, its reveal) parks nothing: the
        // lane's work reached it per pass; the frame's plain writes commit.
        // (Resolved: a guess over another transaction's guess merged them.)
                const o = e !== null && !e.P ? resolveTx(e) : null;
        if (o !== null) {
            // `t._nodes` grows under the walk (holdFrame pushes); the bound is
            // this flush's list, which does not.
            const e = pendingNodes.length;
            for (let n = 0; n < e; n++) {
                const e = pendingNodes[n];
                // Already held: the pass that re-staged it joined its transaction,
                // which is `t` (or merged into it). Lane work is the lane's (a
                // pending mark propagated onto it queued it here too).
                                if (!(e.l & (CONFIG_HELD | CONFIG_OVERRIDE)) && (e.T === null || e.T.Re === null || !e.T.Re.P)) {
                    // A loading source — pending with nothing staged and no committed
                    // value (A16, A19 exc. 1: uninitialized is loading, not pending)
                    // that is not an observer — is nobody's frame: not held. Its
                    // first landing is commit #0, not a resumption of this frame, and
                    // a write that reaches it later overlaps nothing (#2937: the
                    // stale stamp was the bridge that entangled unrelated updates
                    // with a never-resolving flight). Its observers are held and
                    // wait on its flight (`blocked`).
                    if (e.ue === NOT_PENDING && e.m & STATUS_UNINITIALIZED && e.i !== EFFECT_RENDER) continue;
                    // A34 (2): a tick whose writes net to the committed value made no
                    // proposal (`setShow(false); setShow(true)` on a committed true) —
                    // not staged, not held, pends nothing; a later write to it is
                    // plain mainline. (A node already held stays held when written
                    // back: A34 (1).)
                                        if (e.ue !== NOT_PENDING && !(e.m & (STATUS_PENDING | STATUS_UNINITIALIZED)) && e.T?.me == null && e.T?.Le == null && 
                    // A recovery to the last good value is a change of answer
                    // (D-41): the error it replaces stays the display until it
                    // commits, so it is held, not netted.
                    !e.T?.Te && 
                    // The comparator last: a pass that created children (an object
                    // owning a fresh async memo, #4111) must not have it read them.
                    // A NotReady read there is a change (`isSame`).
                    isSame(e, e.le, e.ue)) {
                        e.ue = NOT_PENDING;
                        e.l &= ~CONFIG_STAGED;
                        continue;
                    }
                    holdNode(e, o);
                }
                // A held pass's frame is held with it (ruling A, O2): the children it
                // created are the transaction's — they compute, and a pass over them
                // or a write that reaches them joins; they effect at the landing.
                                if (e.l & CONFIG_STAGED) holdFrame(e, o);
            }
            pendingNodes.length = 0;
            // (This flush's runs are stashed with `t` below — after the landings,
            // so a `t` that lands at this very seam runs them first, ahead of
            // the runs it held from earlier flushes.)
            // The batch joins: the writes that dirtied these are held with it — a
            // zombie never displays that world. A verdict reader among them does
            // (#3444: `latest()` inside a branch a held Show is removing peers
            // through like the same read outside): it re-runs now, as the
            // holder's verdict lane's work — before the lane seams, which reveal
            // it (nothing commits this seam that could dispose it).
            // (Verdict readers exist only with the verdict engine installed.)
                        deferredZombies.splice(0);
            // The unchanged passes' tails stay linked (A30, #3469): their inputs
            // are held, and the committed frame still derives from them — no trim.
                } else {
            commitPendingNodes();
            // The flush committed: an unchanged pass's stale tail goes now. Not
            // after a later pass this flush that threw (NotReady included — it
            // keeps its full list, `_depsTail` marking where it stopped) or that
            // left an effect owing a run (`runEffect` trims when the run applies):
            // `recompute`'s own gates.
                        for (let e = 0; e < heldTrims.length; e++) {
                const o = heldTrims[e];
                if (o.T?.U == null && !o.Ae) trimStaleDeps(o);
            }
        }
        // The list is the flush's either way. Reset only when there is something
        // to reset (`stagedReaders` below likewise): `length = 0` is a runtime
        // call even on an empty array, and the plain flush — no unchanged pass,
        // no lane work — has nothing in either.
                if (heldTrims.length) heldTrims.length = 0;
        // Lanes: a blocked one parks its frame (its own flight is up); an
        // unblocked one reveals this round's work. Then land every transaction
        // no frame is waiting on — its lanes end with it. Backwards: a landing
        // removes its entry.
        // This flush's own runs, the lanes' reveals, and the landings' held runs
        // are collected apart and ordered below.
                const n = this.rn;
        let t = null;
        this.rn = [ [], [] ];
        for (let e = transactions.length - 1; e >= 0; e--) {
            const o = transactions[e];
            if (blocked(o)) continue;
            // A landed transaction holds nothing (#5161): the flush stops calling
            // `u` its own before its lanes end and its commits run. A cleanup an
            // earlier landing ran can have opened it; a callback either step runs
            // (a cleanup, a guess's `equals`) that starts an action must start a
            // transaction of its own, not merge into `u` (#5233).
                        if (flushTransaction && resolveTx(flushTransaction) === o) flushTransaction = null;
            transactions.splice(e, 1);
            land(o);
            // A landing's commits can dispose a zombie a transaction judged above
            // was blocked on (#3463: live "until the commit that disposes it") —
            // judge them again.
                        e = transactions.length;
        }
        // Marks declared outside a transaction: the flush that carried them
        // parked (something async below) — the window is the frame's, the marks
        // are its transaction's; else they release at the seam, verdict-only,
        // nothing to show (affects.ts).
                const l = o && liveTx(o);
        // The effect phase: lane work first (displayed ahead of the frame), then
        // this flush's runs, then the runs the landings held from earlier
        // flushes — as one pass would have queued them (#3540: a shell
        // re-derived at the landing before a boundary swap held since the
        // write; #3528: a display-ahead swap before the count it is shown
        // beside). A parked frame's runs wait with its transaction instead: the
        // effect phase applies a committed frame.
                const s = l !== null;
        for (let e = 0; e < 2; e++) {
            if (s) append(l.rn[e], n[e]);
            // The plain flush — no reveal, no landing, not parked — has nothing to
            // order around its own runs: they are the queue as they stand (the
            // same array, not a copy; `run` takes it whole). Every other seam
            // builds the ordered queue above.
                        this.rn[e] = s || t?.[e].length || this.rn[e].length ? ([]).concat(s ? [] : n[e], this.rn[e]) : n[e];
        }
        if (deferredZombies.length !== 0) {
            // Survivors are the displayed frame of a held pass: they rerun for the
            // live write, parents before children.
            const e = deferredZombies.splice(0).sort((e, o) => e.he - o.he);
            for (let o = 0; o < e.length; o++) {
                if (!(e[o].R & REACTIVE_DISPOSED)) recompute(e[o]);
            }
        }
    }
    run(e) {
        const o = this.rn[e - 1];
        if (o.length) {
            this.rn[e - 1] = [];
            runQueue(o, e);
        }
    }
    enqueue(e, o, n = passLane) {
        // Lane work's runs are the lane's: they run at its reveal, not with
        // the frame (which may park). A lane pass that read the frame's own
        // staging is the frame's (`recompute` passes null): its run waits with
        // the frame. So is a run given a transaction that is not a lane (a
        // first run born held, `effect()`).
        if (e) (n?.P ? n : this).rn[e - 1].push(o);
        schedule();
    }
    /** Status reaching the root: pending is absorbed (the root mount defers —
     * dev records it for the ASYNC_OUTSIDE_LOADING_BOUNDARY FYI); an error is
     * unhandled (`false` → the caller halts).
     *
     * L2: this is where a transaction is registered. Pending that reaches an
     * observer (a render effect: the frame) is a frame that cannot show — the
     * flush parks, and the transaction waits on the flight while a frame
     * derives from it (`blocked`). Pending nobody observes holds nothing: a
     * memo in flight that no frame reads is not a frame waiting. (Base: the
     * queue's `_asyncReporters`, INV-3's one registration site.)
     *
     * A boundary between the observer and the root (boundaries.ts) is asked
     * first: a fallback catches what is not ready under it, and the root
     * never hears of it. */    notify(e, o, n, t) {
        if (o & STATUS_PENDING) {
            if (n & STATUS_PENDING) {
                // A pass that went pending holds its frame: the async's own
                // synchronous frame is not ready (A15 reveal corollary: a reveal
                // that discovers a flight whose inputs are visible holds and joins
                // it; one whose inputs are held is a stale reader and never gets
                // here — `read` serves it the committed value). The frame's, not the
                // observer's: a render effect belongs to whoever dirtied its pass
                // (A15 shared-hole, #3407) — one held by T1 and re-run by T2's write
                // pends for T2's flight, and the two stay parallel; a frame that is
                // T1's already joined T1 through the write or the memo that made it
                // so. Outside a flush — root setup, a mount — the frame is the
                // mount's: its pending observers are one transaction, and a flight
                // started in it resumes it when it lands (maintainer, #3461: "part
                // of the same one"); what the mount published synchronously stays
                // published. Lane work going pending holds the lane, not the frame:
                // `blocked(lane)` finds it in the lane's staging ("if further async
                // downstream is hit it holds like its own transition").
                if (passLane === null) joinFuture(null);
            }
            return true;
        }
        return false;
    }
}

/** A15's stale readers: a frame whose LAST pass read a held node as
 * committed re-derives on the landed world — next round, after the commits.
 * One re-derived since (any later pass cleared the bit: in the transaction,
 * or without the held read) owes nothing. A run this transaction stashed
 * for it is void (#3322: an effect has one value slot, and the stale pass
 * overwrote the value that run was for) — the re-derivation's run replaces
 * it. Truthy when an effect re-derives (`land`). */ function reruns(e) {
    let o;
    for (let n = 0; n < e.fn.length; n++) {
        const t = e.fn[n];
        // An errored reader's display is its error (D-39): the landing gives it
        // nothing to re-derive, and a re-run would be a read that retries the
        // errored source (#3945) — unless that source is errored no longer: the
        // reader was served a shown error the landing replaces (`throwShown`).
        // Nor is the reader's own error: its pass threw over the committed value
        // of what the landing carries, served as the screen (A10; a lane's node
        // reading its parent's hold, or a pass with no value yet reading a
        // staging, `stagedScreen`) — the landing is the new answer, and the
        // reader re-derives on it (A15; D-39). A first load read so has no other
        // run: its error would stay the screen (async-gen 91501 #1158, #119).
        // A boundary's structure (its tree, its output: CONFIG_FRAME, no effect
        // type) re-derives all the same: what it read as the screen is the
        // content the landing replaces, and only its pass links the new content
        // whose recovery must reach it (D-3, D-39, #4405).
                const l = t.T?.U?.source;
        if (t.R & REACTIVE_DISPOSED || t.m & STATUS_ERROR && (t.i || !(t.l & CONFIG_FRAME)) && l !== t && (l?.m ?? STATUS_ERROR) & STATUS_ERROR) continue;
        if (t.R & REACTIVE_FRAME_READ || observeFlightHook) {
            // A memo re-deriving its own error holds the release as an effect
            // does (`land`): run first, the held runs showed that error beside a
            // frame about to replace it (#4407; #4284: the grouping never changes
            // the screen). So does a memo the landing holds (CONFIG_HELD: its
            // staged value is in this frame): the held runs read it, so shown
            // first they showed the stale pass the re-derivation replaces — one
            // frame reveals the change (F-1, A15; #4648). And any other: a memo
            // that asks, or one over it (D-25: a memo over a verdict memo is a
            // verdict reader), was served the screen and asked the screen's
            // question (F-6, S-51); it asks the landed world's now — the held
            // runs park with that flight, never shown beside the answer it
            // replaces.
            o = 1;
            // A lane's reveal leaves the mark to the transaction: a reader that
            // also read a held node as committed (`staleReader`) still observes
            // that flight until it re-runs — cleared here, the transaction landed
            // at this seam with the flight up and voided the reveal's run (#4397).
                        if (!e.P) t.R &= ~REACTIVE_FRAME_READ;
            t.Ae = false;
            // Its frame is replaced by the re-derivation: a run one of its
            // children queued this flush (re-run by the same landing) is for the
            // frame being replaced — void too (#3404).
                        for (let e = t.pe; e !== null; e = e.Ge) if (e.i) e.Ae = false;
            enqueueSub(t);
        }
    }
    e.fn.length = 0;
    return o;
}

/** The landing: the held frame becomes the frame. */ function land(e) {
    const o = reruns(e);
    // Old children die in the commits (cleanups first), then the stashed
    // effects run ahead of this flush's own. A node a lane took over since
    // (a guess written over the staged truth) is the lane's to land.
        for (let o = 0; o < e.ln.length; o++) {
        const n = e.ln[o];
        if (n.T.Re === null || txOf(n) !== e) continue;
        n.T.Re = null;
        commitPendingNode(n);
    }
    // An effect re-derives next round (`reruns`): the held runs wait for it
    // (D-9, the A15 reveal corollary, #4071). Its re-derivation can discover a
    // flight — a stale reader whose mainline pass stopped reading it, now
    // reading the landed world — and a landing that showed its runs first
    // would reveal the held write beside a frame that can only show its old
    // value. Queued last in this effect phase, the release hands them to the
    // next round's own runs, ahead of the re-derivation's: they show with it,
    // or park with it in the hold its pending opens. The commits stand.
        if (o) globalQueue.rn[1].push(() => releaseQueues(e)); else releaseQueues(e);
}

/** The held runs join this flush's effect phase after its own runs (the
 * landing's re-passes, in height order): the frame's effects run as one
 * pass would have queued them — a shell re-derived at the landing before a
 * boundary swap held since the write (#3540's log order). */ function releaseQueues(e) {
    for (let o = 0; o < 2; o++) {
        append(globalQueue.rn[o], e.rn[o]);
        e.rn[o] = [];
    }
}

/** `a.push(...b)` without the argument-count limit. */ function append(e, o) {
    for (let n = 0; n < o.length; n++) e.push(o[n]);
}

/** Nodes staged this flush (`_pendingValue` set), committed at its end. */ const pendingNodes = [];

/** A15's stale reader: `c` was served the committed value of a node `t`
 * holds (a render effect, a verdict reader, lane work) and is re-derived
 * after `t`'s landing (`_reruns`). Called per read of a held node, so `t`'s
 * list holds one entry per such read, not one per pass: `reruns` re-runs the
 * reader at its first entry and skips the rest by the cleared flag. (A dedupe
 * here costs ~17-30 B minified in every client bundle, which the 10 KB
 * compiled floor cannot take; the repeats are inert and short-lived — the
 * list empties at the landing.) */ function staleReader(e, o) {
    // On each hold the pass reads committed from: one pass can read two (a memo
    // the flush's hold stages, a row another action's hold keeps), and each
    // landing re-runs it. Guarded by the flag alone, the reader was listed on
    // the first hold only and missed the second's landing (#4932).
    o.fn.push(e);
    e.R |= REACTIVE_FRAME_READ;
}

function queuePendingNode(e) {
    pendingNodes.push(e);
    if (!globalQueue.Y) markUnflushedStaged();
 // A28
}

/** §12d: bumped by every recompute and every new subscriber edge. A node's
 * staged-rewrite skip is sound only while NOTHING recomputed or linked since
 * its last notify — a mid-batch pull can clean a marked subscriber, and a
 * skipped re-write would leave it stale. */ let notifyEpoch = 0;

function bumpNotifyEpoch() {
    notifyEpoch++;
}

function insertSubs(e) {
    // §12d: stamp before walking — setSignal's staged-rewrite fast path skips
    // the next walk for this node while the epoch holds (marking is idempotent).
    e.we = notifyEpoch;
    // Presence bits gate the optional-slot probes (see constants.ts): one
    // masked read of the always-present _config instead of missing-property
    // lookups in the hottest notify loop.
        const o = e.l;
    const n = (o & CONFIG_HAS_SNAPSHOT) !== 0 && e.T?.De !== undefined;
    for (let o = e.o; o !== null; o = o.t) {
        const t = o.u;
        // Missed-wake latch (#3037): this write is landing while the subscriber
        // is mid-recompute (a nested pull committing beneath its reads), and the
        // heap refuses RECOMPUTING nodes. A gen-current link means the pass
        // already validated this dep — the value it read is now stale — so latch
        // for recompute's tail to reschedule. Untouched links need no latch (the
        // pass either re-reads them fresh or trims them), and neither does the
        // tail link: it is the read IN FLIGHT — read() links before it pulls, so
        // this very commit is what that read returns.
        // A signal's read returned before any write to it — the pass's own
        // owned write to what it just read is a missed wake too (F-10).
                if (t.R & REACTIVE_RECOMPUTING_DEPS && o.Ne === t.de && (o !== t._ || !e.X)) t.R |= REACTIVE_MISSED_WAKE;
        if (n && t.l & CONFIG_IN_SNAPSHOT_SCOPE) {
            t.R |= REACTIVE_SNAPSHOT_STALE;
            continue;
        }
        enqueueSub(t);
        if (t.R & REACTIVE_OWNER_READS) markNode(t._parent, REACTIVE_CHECK);
    }
}

/** An effect owes a run: marked, and its bound runner queued in its phase. */ function queueEffectRun(e) {
    e.Ae = true;
    globalQueue.enqueue(e.i, e.W ??= GlobalQueue.q.bind(null, e));
}

/** A staged value becomes the node's value: truthy when one was staged. */ function applyStaged(e) {
    return e.ue !== NOT_PENDING && (e.le = e.ue, e.ue = NOT_PENDING);
}

function superseded(e) {
    return !(e.m & STATUS_UNINITIALIZED) && !!e.T?.Ee && !e.T.Ve && (e.ue = NOT_PENDING, 
    true);
}

function commitPendingNode(e) {
    // L2: the commit is where a pass, held or not, stops being uncommitted —
    // unless it has no answer yet. A pass still in flight (pending, nothing
    // staged) stays uncommitted: a re-pass disposes its children on the spot,
    // and the frame it parked stays the frame until a pass of this node
    // commits a value.
    if (!e.X) {
        e.l &= -385;
        applyStaged(e);
        return;
    }
    // Computeds only from here (`_statusFlags` is not a signal field). A
    // commit beneath a flight publishes its inputs (A15 reveal corollary,
    // #3305): a reveal of it must observe, not show the pre-flight value.
    // A staged answer to a question a later pass of this hold replaced, its
    // own flight up for the new one, is not the frame's: the hold lands on the
    // answer to its own question (F-2, 2026-11-12) — the node stays in flight
    // on the committed value, and the stale staging goes.
    // (A cold helper: inline, the arm cost the commit loop its inlining.)
        const o = (e.m & STATUS_PENDING) !== 0 && (e.ue === NOT_PENDING || superseded(e));
    const n = e.l & CONFIG_STAGED_ERROR;
    // An answer commits: the error it replaces leaves the display (D-41).
        if (!o && e.T) e.T.Te = null;
    e.l = o ? e.l & -1048833 | CONFIG_INPUTS_PUBLISHED : e.l & -3147137;
    // D-41: the staged answer is an error — published now, when a value would
    // show, through the ordinary error path (`stageError`). Its readers first
    // see it in the cycle after this seam: a tracked re-read there is not a
    // retry (`read`), or a boundary re-derived by it would retry it forever.
        if (n) {
        const o = e.ue;
        e.ue = NOT_PENDING;
        e.ie = clock + 1;
        notifyStatus(e, STATUS_ERROR, o);
    } else if (applyStaged(e)) {
        // A node born staged (recompute) initializes at this commit.
        e.m &= ~STATUS_UNINITIALIZED;
        // A quiet re-ask's classification survives its landing and dies with
        // the landed value's commit (A19 exc. 2, #3178): verdict-quiet through
        // the reveal. (The sweep of a node still in flight is not a landing.)
        // The A28 stash goes with it.
                if (e.T != null) e.T.Ve = false, e.T.je = NOT_PENDING;
        // An effect with a staged value was born held (L2): its first run is
        // this commit's, not its creation's (A29) — queue it now.
                if (e.i && e.i !== EFFECT_TRACKED) queueEffectRun(e);
    }
    // The committed value is the first observable answer for a loading-window
    // node — the window closes here, not at compute time (#2990). Unconditional
    // store to an always-present computed slot.
        e.Ie = false;
    e.R &= ~REACTIVE_MANUAL_WRITE;
    // The dependencies of the pass that produced the value are the frame's now:
    // the previous frame's tail goes (A30, #3410; `recompute` left it for a
    // staged pass). Only after a clean pass: `_error` is cleared by a clean
    // pass or by the node's own landing (whose pass was clean), so a set
    // `_error` means the last pass threw, kept its full list, and `_depsTail`
    // marks where it stopped.
        if (e.T?.U == null) trimStaleDeps(e);
    if (!(e.m & STATUS_PENDING)) e.m &= ~STATUS_UNINITIALIZED;
    // L2: the children this commit publishes are the frame's now — the frame
    // they replace, parked by the pass (`recompute`), goes.
        if (!o && e.T != null && (e.T.me !== null || e.T.Le !== null)) GlobalQueue.Ce(e, false, true);
}

function commitPendingNodes() {
    for (let e = 0; e < pendingNodes.length; e++) {
        const o = pendingNodes[e];
        // A node a lane pass re-staged this round is the lane's to reveal; one
        // a transaction holds (born held by a mainline pass, `passTx`) is that
        // transaction's to commit, at its landing.
                if (!(o.l & (CONFIG_OVERRIDE | CONFIG_HELD))) commitPendingNode(o);
    }
    pendingNodes.length = 0;
}

const globalQueue = new GlobalQueue;

function flush(e) {
    if (actionDepth > 0) {
        return e ? e() : undefined;
    }
    if (e) {
        syncDepth++;
        try {
            return e();
        } finally {
            // Decrement even if the drain throws (a throwing effect): a leaked
            // syncDepth would stop `schedule()` from ever queuing a microtask again.
            try {
                flush();
            } finally {
                syncDepth--;
            }
        }
    }
    if (globalQueue.Y) {
        return;
    }
    if (halted) return;
    while (scheduled) {
        globalQueue.flush();
    }
    // A cleanup that threw during the drain, now that the drain is complete
    // (owner.ts).
        rethrowCleanupError();
}

function runQueue(e, o) {
    for (let n = 0; n < e.length; n++) e[n](o);
}

/**
 * Schedule one subscriber to re-run on the next flush: inserted into the
 * dirty heap with the `_min` cursor pulled down. Tracked effects ride the
 * heap too — the heap visit is their (empty) compute phase, which hands the
 * callback to the user queue once the pass has committed (see
 * GlobalQueue._update, #3291).
 */ function enqueueSub(e) {
    if (dirtyQueue.Fe > e.he) dirtyQueue.Fe = e.he;
    insertIntoHeap(e, dirtyQueue);
}

function actualInsertIntoHeap(e, t) {
    const E = (e._parent?.Qe ? e._parent.Ke?.he : e._parent?.he) ?? -1;
    if (E >= e.he) e.he = E + 1;
    const n = e.he;
    const I = t.et[n];
    if (I === undefined) t.et[n] = e; else {
        const t = I.We;
        t.ve = e;
        e.We = t;
        I.We = e;
    }
    if (n > t.Et) t.Et = n;
}

function insertIntoHeap(e, t) {
    let E = e.R;
    // RECOMPUTING refusals are not always losses: a genuinely missed wake (a
    // write to a link this pass already validated) is latched link-side in
    // insertSubs as REACTIVE_MISSED_WAKE for recompute's tail (#3037).
        if (E & (REACTIVE_IN_HEAP | REACTIVE_RECOMPUTING_DEPS)) return;
    if (E & REACTIVE_CHECK) {
        e.R = E & -4 | REACTIVE_DIRTY | REACTIVE_IN_HEAP;
    } else {
        e.R = E | REACTIVE_IN_HEAP;
        // An unmarked node entering an already-marked heap is marked on the
        // spot, keeping the markHeap memo valid. `_marked` is only reset by
        // runHeap, so a write between two mid-tick pulls (read-time markHeap +
        // updateIfNecessary) would otherwise leave this node unmarked and every
        // downstream pull stale until the next flush (#2922: the second
        // `latest()` returned the first write's value). Invalidating the memo
        // instead re-walked the WHOLE heap on the next pull — with N effects
        // parked in the heap for a synchronous mount (each row writing a ref
        // signal its effect subscribes to), mounting N rows was O(N²) (#3350).
        // markNode's own guard skips an already-DIRTY node.
                if (t.p) markNode(e);
    }
    if (!(E & REACTIVE_IN_HEAP_HEIGHT)) actualInsertIntoHeap(e, t);
}

function insertIntoHeapHeight(e, t) {
    let E = e.R;
    if (E & (REACTIVE_IN_HEAP | REACTIVE_RECOMPUTING_DEPS | REACTIVE_IN_HEAP_HEIGHT)) return;
    e.R = E | REACTIVE_IN_HEAP_HEIGHT;
    actualInsertIntoHeap(e, t);
}

function deleteFromHeap(e, t) {
    const E = e.R;
    if (!(E & (REACTIVE_IN_HEAP | REACTIVE_IN_HEAP_HEIGHT))) return;
    e.R = E & -25;
    const n = e.he;
    if (e.We === e) t.et[n] = undefined; else {
        const E = e.ve;
        const I = t.et[n];
        const i = E ?? I;
        if (e === I) t.et[n] = E; else e.We.ve = E;
        i.We = e.We;
    }
    e.We = e;
    e.ve = undefined;
}

function markHeap(e) {
    if (e.p) return;
    e.p = true;
    for (let t = 0; t <= e.Et; t++) {
        for (let E = e.et[t]; E !== undefined; E = E.ve) {
            if (E.R & REACTIVE_IN_HEAP) markNode(E);
        }
    }
}

function markNode(e, t = REACTIVE_DIRTY) {
    const E = e.R;
    if ((E & (REACTIVE_CHECK | REACTIVE_DIRTY)) >= t) return;
    e.R = E & -4 | t;
    for (let t = e.o; t !== null; t = t.t) {
        markNode(t.u, REACTIVE_CHECK);
    }
}

function runHeap(e, t) {
    e.p = false;
    for (e.Fe = 0; e.Fe <= e.Et; e.Fe++) {
        let E = e.et[e.Fe];
        while (E !== undefined) {
            if (E.R & REACTIVE_IN_HEAP) t(E); else adjustHeight(E, e);
            E = e.et[e.Fe];
        }
    }
    e.Et = 0;
}

function adjustHeight(e, t) {
    deleteFromHeap(e, t);
    let E = e.he;
    for (let t = e.C; t; t = t.G) {
        const e = t.S;
        if (e.X && e.he >= E) E = e.he + 1;
    }
    if (e.he !== E) {
        e.he = E;
        liftOwned(e, E);
        // (Not an owner reading it: it sits below its child by construction,
        // REACTIVE_OWNER_READS, and a seat below the cursor is never visited.)
                for (let E = e.o; E !== null; E = E.t) if (E.u !== e._parent) insertIntoHeapHeight(E.u, t);
    }
}

/**
 * A raised node's owned computations (through roots) move above it (#4848).
 * The heap places a node above its direct owner only, at insert, so an owner
 * raised after its children's birth left a grandchild at or below it, to run
 * before the owner whose run disposes it. Paid when a height changes, never
 * per insert. A child waiting in the heap keeps its seat this pass (its next
 * insert lifts it above its owner); what it owns moves either way.
 */ function liftOwned(e, t) {
    for (let E = e.pe; E; E = E.Ge) if (E.Qe) liftOwned(E, t); else if (E.he <= t) {
        // A child waiting in the heap moves with it: left at its seat it runs
        // before the owner whose run disposes it.
        const e = E.R & (REACTIVE_IN_HEAP | REACTIVE_IN_HEAP_HEIGHT);
        deleteFromHeap(E, dirtyQueue);
        E.he = t + 1;
        if (e) (e & REACTIVE_IN_HEAP ? insertIntoHeap : insertIntoHeapHeight)(E, dirtyQueue);
        liftOwned(E, t + 1);
    }
}

/** The store's shared slot-node release handler (store/store.ts installs it
 * once) — a live binding read directly by the sweep site: no wrapper frame,
 * no null check (a CONFIG_SLOT_NODE node existing implies the store module
 * loaded and registered it). */ let slotUnobservedHook;

// https://github.com/stackblitz/alien-signals/blob/v2.0.3/src/system.ts#L100
function unlinkSubs(e) {
    const n = e.S;
    const l = e.G;
    const o = e.t;
    const s = e.en;
    if (o !== null) o.en = s; else n.Ze = s;
    if (s !== null) s.t = o; else {
        n.o = o;
        if (o === null) {
            // Store slot nodes dispatch to the ONE shared hook — no per-node
            // unobserved closure, no NodeExtension to hold it.
            // A user hook that throws is collected like a cleanup (owner.ts): the
            // unlink and the teardown around it carry on.
            if (n.l & CONFIG_SLOT_NODE) slotUnobservedHook(n); else if (n.T?.Ye) runCleanup(n.T.Ye);
            // No more subscribers; only tear down if CONFIG_AUTO_DISPOSE is set.
            // A pending node is exempt: its in-flight async work is an observer —
            // tearing down would orphan the work and re-execute it on the next
            // read. The settle path runs this same last-one-out check when that
            // observer releases (the untracked-read dormancy sweep guards on
            // pending identically).
            // During a pass's teardown of its unfinished frame, the release waits
            // for the pass to end (`deferredReleases`, #4142).
            // (No cast alias for `dep`: the minifier keeps one.)
                        n.X && n.l & CONFIG_AUTO_DISPOSE && !(n.R & REACTIVE_ZOMBIE) && !(n.m & STATUS_PENDING) && (deferredReleases ? deferredReleases.push(n) : unobserved(n));
        }
    }
    return l;
}

function trimStaleDeps(e) {
    const n = e._;
    let l = n !== null ? n.G : e.C;
    if (l !== null) {
        do {
            l = unlinkSubs(l);
        } while (l !== null);
        if (n !== null) n.G = null; else e.C = null;
    }
}

// Shared by unobserved() and the disposeChildren child loop. The truthy guard
// (not `!== null`) matters: plain Owners in a child chain have no _deps field,
// and skipping early also avoids adding one (hidden-class churn) via the
// null-out below. With `_depsTail` cleared, `trimStaleDeps` unlinks the whole
// list and nulls `_deps`.
function clearDeps(e) {
    if (e.C) {
        e._ = null;
        trimStaleDeps(e);
    }
}

/**
 * Last-one-out releases held back while a pass tears down the frame of an
 * earlier pass that never committed (#4142). The pass is about to rebuild
 * the same children, which read the same lazy nodes again. Released on the
 * spot, a lazy async memo whose only reader was the old frame's child memo
 * was torn down, re-ran on the new child's read, went pending, and the cycle
 * repeated forever. `recompute` collects them around that teardown and
 * releases what is still unobserved when the pass ends.
 */ let deferredReleases = null;

const deferReleases = e => deferredReleases = e;

function unobserved(e) {
    deleteFromHeap(e, dirtyQueue);
    clearDeps(e);
    disposeChildren(e, true);
}

/**
 * Deferred dormancy for never-observed auto-dispose computeds (#3078).
 *
 * An untracked top-level read of a subscriber-less observation-lifecycle memo
 * used to call unobserved() inline at the end of read(). That kept the leak
 * closed (the compute links the memo into its deps' sub lists — without a
 * teardown point a never-observed memo is retained by its sources forever;
 * upstream alien-signals has exactly this retention), but it made reads
 * destructive: each read disposed the node, the next read revived it with a
 * full recompute in whatever ambient transition/lane context happened to be
 * current, so consecutive reads could return different answers with no write
 * in between.
 *
 * Instead, reads queue the node here and the scheduler sweeps at the top of
 * the next flush (before runHeap, so a same-tick dirtying is reclaimed
 * instead of recomputed). Reads become idempotent within a tick (the node
 * stays alive and serves its cache, uniform with observed memos) while
 * reclamation still happens within one microtask — the enqueue site arms
 * schedule(), so a flush is guaranteed even when no other work is queued.
 */ const dormantNodes = new NewSet;

function sweepDormant() {
    if (dormantNodes.size === 0) return;
    for (const e of dormantNodes) {
        // Re-validate at sweep time: the node may have gained a subscriber (its
        // lifecycle is the unlinkSubs cascade now), gone pending (in-flight async
        // is an observer; the settle path re-runs last-one-out), lost its
        // AUTO_DISPOSE bit (owner teardown strips it, #3024), or already been
        // torn down.
        if (!e.o && e.l & CONFIG_AUTO_DISPOSE && !(e.m & STATUS_PENDING) && !(e.R & (REACTIVE_DISPOSED | REACTIVE_ZOMBIE))) {
            unobserved(e);
        }
    }
    dormantNodes.clear();
}

// https://github.com/stackblitz/alien-signals/blob/v2.0.3/src/system.ts#L52
/** Truthy when it reuses the link `sub`'s last pass made: a re-read. */ function link(e, n) {
    const l = n._;
    if (l !== null && l.S === e) return;
    let o = null;
    const s = n.R & REACTIVE_RECOMPUTING_DEPS;
    if (s) {
        o = l !== null ? l.G : n.C;
        if (o !== null && o.S === e) {
            o.Ne = n.de;
            return n._ = o;
        }
    }
    // A link stamped with the current pass generation was created or reused
    // in-order during this recompute, i.e. it already sits in the validated
    // [deps.._depsTail] prefix — the O(1) equivalent of scanning the dep list
    // (the old alien-signals `isValidLink` walk, O(n²) when a computation
    // re-reads earlier deps non-consecutively, e.g. store leaf reads).
        const r = e.Ze;
    if (r !== null && r.u === n && (!s || r.Ne === n.de)) return;
    const t = n._ = e.Ze = {
        S: e,
        u: n,
        G: o,
        en: r,
        t: null,
        Ne: n.de
    };
    if (l !== null) l.G = t; else n.C = t;
    if (r !== null) r.t = t; else e.o = t;
    // New subscriber edge: staged-rewrite skips (§12d) must not miss it.
        bumpNotifyEpoch();
}

// One Set, created lazily, holds every pending source: a single slot
// promoted to a Set had dual state that stranded pending entries (#2893).
function addPendingSource(e, n) {
    if (e.T?.se?.has(n)) return false;
    (ext(e).se ??= new NewSet).add(n);
    return true;
}

function removePendingSource(e, n) {
    const t = e.T?.se;
    if (!t?.delete(n)) return false;
    if (!t.size) e.T.se = undefined;
    return true;
}

function clearInFlight(e) {
    if (e.T !== null) e.T.Ee = null;
}

function clearPendingSources(e) {
    // Node-owned and never shared: dropping the reference is the clear.
    if (e.T !== null) e.T.se = undefined;
}

// A rejection-pending clears only through the settle walk over the source's
// subscribers, so it can retry only when a live dep is the source or carries
// it. A disposed dep is unlinked and holds nothing (F-3, #5003). A source that
// has settled has no walk to come: linked directly, it holds nothing (F-2).
function retryReaches(e, n) {
    for (let t = e.C; t; t = t.G) {
        const e = t.S;
        if (!(e.R & REACTIVE_DISPOSED) && (e === n ? e.m & STATUS_PENDING : e.T?.se?.has(n))) return true;
    }
    return false;
}

/** Park a loading-window node on an unready source: registered for the
 * source's settle, with no visible pending and no propagation. */ function parkLoadingWindow(e, n) {
    ext(e).fe = true;
    if (n.source) addPendingSource(e, n.source);
    // A settled error stays the answer: overwriting it here would leak a
    // NotReadyError from an invisible park (#2989).
        if (!(e.m & STATUS_ERROR)) setPendingError(e, n.source, n);
}

function setPendingError(e, n, t) {
    if (!n) {
        if (e.T !== null) e.T.U = null;
        return;
    }
    const r = t instanceof NotReadyError && t.source === n ? t : e.T?.U;
    ext(e).U = r instanceof NotReadyError && r.source === n ? r : new NotReadyError(n);
}

function forEachDependent(e, n) {
    for (let t = e.o; t !== null; t = t.t) n(t.u, t);
}

/** Depth first. `fn` sees every arrival (`seen` on a diamond's second);
 * returning false leaves the node unmarked so a later branch may walk it. */ function walkDependents(e, n) {
    const t = new NewSet;
    const visit = e => {
        const r = t.has(e);
        if (n(e, r) !== false && !r) {
            t.add(e);
            forEachDependent(e, visit);
        }
    };
    forEachDependent(e, visit);
}

// A lazy node left with no subscribers while pending is kept alive by its
// flight, so whatever clears that pending must release it (#2934). A node
// already queued releases at its pass's tail, or it would miss the landing
// it was queued for (D-22, #4474).
function releaseIfSettledUnobserved(e) {
    if (e.X && e.l & CONFIG_AUTO_DISPOSE && !e.o && !(e.R & REACTIVE_ZOMBIE) && !(e.m & STATUS_PENDING)) e.R & REACTIVE_IN_HEAP ? e.R |= REACTIVE_RELEASE_AFTER : unobserved(e);
}

// After an error propagates, release stranded lazy nodes. Collect first so
// `unobserved()` never unlinks under the walk.
function releaseSettledDependents(e) {
    let n;
    walkDependents(e, (e, t) => {
        if (!t && !e.o && e.l & CONFIG_AUTO_DISPOSE) (n ??= []).push(e);
    });
    if (n) for (const e of n) releaseIfSettledUnobserved(e);
}

/** An error a held node's pass found is an answer of that frame, staged like
 * a value and published at the commit (D-41). Not for a lane pass, nor a
 * node born held. Returns whether it was staged. */ function stageError(e, n, t) {
    // Staged even before the flush joins a hold: the seam decides, as for a
    // value (#4109, S-38). Not a projection's derive: its family never sees the
    // commit's publish (#4189).
    if (!(e.l & CONFIG_HELD || t && e.R & REACTIVE_STAGED_READ && globalQueue.Y && !e.rr) || passLane) return false;
    // An error ends the wait (D-41); a shown error stays until the commit.
        clearPendingSources(e);
    if (e.T) e.T.fe = false;
    if (!((e.m &= STATUS_ERROR | STATUS_UNINITIALIZED) & STATUS_ERROR)) setPendingError(e);
    e.ue = n instanceof StatusError ? n : new StatusError(e, n);
    e.l |= CONFIG_STAGED | CONFIG_STAGED_ERROR;
    // Readers derive from the staging; verdict readers the walk wakes need a flush (#4106).
        settlePendingSource(e);
    schedule();
    return true;
}

function settleErroredDependents(e, n) {
    let t = false;
    walkDependents(e, (e, r) => {
        if (!r && e.T?.U === n) {
            enqueueSub(e);
            t = true;
        }
    });
    if (t) schedule();
}

// Retire `source` from pending along the dependents of `el`. With a distinct
// `source`, `el` recovered without it, so dependents with another path to it
// stay pending.
function settlePendingSource(e, n = e) {
    // A superseded re-park may keep an abandoned self entry; retire it with its copies.
    removePendingSource(e, n);
    let t = false;
    let r;
    walkDependents(e, (o, s) => {
        if (s || 
        // Another dependency may still carry the source. Not marked visited: that
        // dependency may be a later branch of this walk.
        n !== e && retryReaches(o, n) || !removePendingSource(o, n)) 
        // A verdict reader holds no pending of its own: the source settling is its
        // verdict changing, so it re-runs (F-9). A derivation of a staged error
        // carries it (D-41).
        return false;
        o.ie = clock;
        const i = o.T?.se?.values().next().value;
        // An errored loading-window park keeps its error through the settle (#2989).
                const f = o.m & STATUS_ERROR;
        if (i) {
            if (!f) setPendingError(o, i);
        } else {
            o.m &= ~STATUS_PENDING;
            if (!f) setPendingError(o);
            // A held reader's re-pass over the landing is its hold's work (D-1); never a
            // lane's (#4440). A source still in flight has not landed: a reader that
            // stopped carrying it joins nothing (F-2).
                        if (o.l & CONFIG_HELD && !(n.m & STATUS_PENDING)) joinFuture(txOf(o));
            if (o.T?.fe) {
                enqueueSub(o);
                t = true;
            }
            if (o.T !== null) o.T.fe = false;
            // Settled with no subscribers: released after the walk (#2934).
                        if (!o.o && o.l & CONFIG_AUTO_DISPOSE) (r ??= []).push(o);
        }
    });
    // Queued nodes release at their pass's tail (#4474).
        if (r) for (const e of r) releaseIfSettledUnobserved(e);
    if (t) schedule();
}

function isThenable(e) {
    return e != null && typeof e === "object" && typeof e.then === "function";
}

function releaseFlightTeardown(e) {
    const n = e.T?.Se;
    if (n != null) {
        e.T.Se = null;
        n();
    }
}

function handleAsync(e, n, 
// A store derive's landing (`landBySetter`); a callback, so a build
// without stores retains none of the arm (bundle size).
t, 
// `pending`: a NotReady rejection, not an error. A projection tells its leaves' readers.
r) {
    let o = false;
    let s = false;
    if (typeof n === "object" && n !== null) {
        untrack(() => {
            o = n[Symbol.asyncIterator];
            s = !o && isThenable(n);
        });
    }
    if (!s && !o) {
        if (e.T !== null) {
            e.T.Ee = null;
        }
        e.Ie = false;
        return n;
    }
    // Iterator teardown already ran in `recompute`'s supersede release (#3122).
    // A registration path outside `recompute` must release it here.
        ext(e).Ee = n;
    // Provenance (D-34): the question this flight answers.
        e.T.ce = question || MAINLINE_QUESTION;
    // The asking pass read every input, so earlier propagated pending does not
    // describe this answer; left, it would hold the node past it (#3373).
        e.T.se = undefined;
    let i;
    const handleError = t => {
        if (e.T?.Ee !== n) return;
        let o = t instanceof NotReadyError;
        if (o && e.Ie) {
            // Loading window: keep serving commit #0; release the flight so the error
            // retry can ask again.
            clearInFlight(e);
            parkLoadingWindow(e, t);
            e.ie = clock;
            return;
        }
        // A held node's error is staged (D-41), a derived store's derive's too (#4489).
                if (o || !stageError(e, t)) {
            notifyStatus(e, o ? STATUS_PENDING : STATUS_ERROR, t);
            // Published now, the error replaces the shown frame as a value's commit would.
                        if (!o) disposeChildren(e, false, true);
        }
        // A NotReady rejection lands into another pending source: hand over the self entry.
                if (o) settlePendingSource(e);
        e.ie = clock;
        // Release lazy dependents the error settled (#2934).
                if (!o) releaseSettledDependents(e);
    };
    const asyncWrite = (r, o) => {
        if (e.T?.Ee !== n) return;
        // A newer write re-runs the node. A first answer is still a produced value:
        // it lands before the re-ask (D-22, F-9). Only the verdict engine can tell.
                if (e.R & REACTIVE_DIRTY && true) return;
        e.m & STATUS_UNINITIALIZED;
        landStatus(e);
        {
            // A held node stages the answer into its hold (`setSignal`).
            setSignal(e, () => r);
        }
        // The loading window closes when the answer is observable: at the commit if
        // staged, so no one-frame pulse leaks (#2990).
                if (e.ue === NOT_PENDING) {
            e.Ie = false;
            // Trim the old dependency tail once published; a staging trims at its commit (#3410).
                        trimStaleDeps(e);
        }
        settlePendingSource(e);
        schedule();
        // A write's flush already queued carries this landing with the others ahead
        // of it (F-10, D-22). Flushing now would re-ask before their reactions ran (#4495).
                flush();
        o?.();
    };
    // A pending node's flight counts as an observer, so settling runs the
    // last-one-out check. Returns whether it released, so a stream stops (#2935).
        const settleAutodispose = () => {
        if (e.l & CONFIG_AUTO_DISPOSE && !e.o && !(e.m & STATUS_PENDING)) {
            unobserved(e);
            return true;
        }
        return false;
    };
    // Consume an AsyncIterable as this flight's values. Live (called inside the
    // read): a sync first yield is stashed for the caller. Deferred (a thenable
    // resolved to an iterable later): every step writes through `asyncWrite`
    // and close registers on `owner`. Returns whether a sync answer landed.
        const consumeIterator = (t, r) => {
        const o = t[Symbol.asyncIterator]();
        let s = false;
        let f = false;
        let u = !r;
        const close = () => {
            if (f) return;
            f = true;
            try {
                const e = o.return?.();
                if (isThenable(e)) e.then(undefined, () => {});
            } catch {}
        };
        cleanup(close, r);
        // Supersede stops the stream at once (#3122). Assigned, not chained, for bytes:
        // it replaces an earlier `onSupersede` teardown, which falls back to owner cleanup.
                ext(e).Se = close;
        // Release before each pull, or an unobserved stream pumps forever (#2935).
        // A protocol throw settles as this flight's error, not a rejection (#4112).
                const iterateOrRelease = () => {
            try {
                if (!settleAutodispose()) iterate();
            } catch (e) {
                handleError(e);
            }
        };
        const iterate = () => {
            let t, r, l = false, a = false, S = true;
            // Like `for await`, accept a bare IteratorResult as a settled step.
                        const E = o.next();
            const c = isThenable(E) ? E : {
                then: e => void e(E)
            };
            c.then(r => {
                // Only the initial drain has a caller for the stash; later sync steps write
                // through, or the value is dropped.
                if (S && u) {
                    t = r;
                    l = true;
                    if (r.done) f = true;
                } else if (e.T?.Ee !== n) {
                    return;
                } else if (!r.done) {
                    s = true;
                    asyncWrite(r.value, iterateOrRelease);
                } else {
                    f = true;
                    if (s) {
                        schedule();
                        flush();
                    } else {
                        asyncWrite(undefined);
                    }
                    settleAutodispose();
                }
            }, t => {
                if (S && u) {
                    r = t;
                    a = true;
                } else if (e.T?.Ee === n) {
                    f = true;
                    handleError(t);
                    settleAutodispose();
                }
            });
            S = false;
            if (a) {
                f = true;
                handleError(r);
                if (u) throw r;
                return true;
            }
            if (l && !t.done) {
                i = t.value;
                s = true;
                return iterate();
            }
            return l && t.done;
        };
        const l = iterate();
        // Later calls run from `asyncWrite`, where a rethrow would be unhandled.
                u = false;
        return s || l;
    };
    // Whether a live drain landed synchronously; null when none ran.
        let f = null;
    // A thenable that resolves to an AsyncIterable is consumed as the stream.
    // One level: A+ `then` already collapses nested thenables.
        const flattenIfIterable = (e, n) => {
        let t = false;
        if (typeof e === "object" && e !== null) {
            untrack(() => {
                t = e[Symbol.asyncIterator];
            });
        }
        if (!t) return false;
        i = undefined;
        const r = consumeIterator(e, n);
        if (!n) f = r;
        return true;
    };
    if (s) {
        let t = false, r = false, o, s = true;
        n.then(r => {
            if (s) {
                i = r;
                t = true;
            } else {
                // The first yield clears pending as a resolution would. A disposed node never
                // starts a pump. The ambient owner is gone, so close registers on `el`; a
                // protocol throw settles as this flight's error (#4112).
                try {
                    if (e.T?.Ee === n && !(e.R & REACTIVE_DISPOSED) && flattenIfIterable(r, e)) return;
                    asyncWrite(r);
                } catch (e) {
                    handleError(e);
                }
                settleAutodispose();
            }
        }, e => {
            if (s) {
                o = e;
                r = true;
            } else {
                handleError(e);
                settleAutodispose();
            }
        });
        s = false;
        if (r) {
            // Settle as a rejection does, then unwind so the read is not `undefined`.
            handleError(o);
            throw o;
        } else if (!t) {
            // Not landed: the tail suspends, or a loading window serves commit #0.
            f = false;
        } else if (!flattenIfIterable(i)) {
            e.Ie = false;
        }
    }
    if (o) flattenIfIterable(n);
    if (f !== null) {
        if (!f) {
            if (e.Ie) return e.le;
            throw new NotReadyError(context);
        }
        e.Ie = false;
    }
    return i;
}

function clearStatus(e, n = false) {
    if (e.T?.se) clearPendingSources(e);
    if (e.T?.fe) e.T.fe = false;
    e.m = n ? 0 : e.m & STATUS_UNINITIALIZED;
    if (e.T?.U) setPendingError(e);
    const t = statusNotifierOf(e);
    if (t) t.call(e);
}

/** A landing answers the node's own question: it retires the self entry, not
 * pending its sources propagated. With another source still pending the
 * node stays pending on it (#3373, #3376). `_blocked` clears, so an input
 * settling unchanged does not ask again; `_error` moves off self. */ function landStatus(e, n = false) {
    const t = e.T?.se;
    if (t && (t.delete(e), t.size)) {
        e.T.fe = false;
        if (n) e.m = STATUS_PENDING;
        setPendingError(e, t.values().next().value);
    } else clearStatus(e, n);
}

function notifyStatus(e, n, t) {
    if (n === STATUS_ERROR && !(t instanceof StatusError) && !(t instanceof NotReadyError)) t = new StatusError(e, t);
    const r = n === STATUS_PENDING && t instanceof NotReadyError && t.source;
    if (r) {
        // A re-ask of a shown error keeps it on display (D-41).
        if (e.m & STATUS_ERROR) e.T.Te = e.T.U;
        addPendingSource(e, r);
    } else clearPendingSources(e);
    // An error answering a node with no value keeps it uninitialized; a re-ask
    // is uninitialized again; a write gives it a value.
        e.m = n | (n === STATUS_ERROR ? e.m & (STATUS_UNINITIALIZED | STATUS_NO_VALUE) ? STATUS_NO_VALUE : 0 : n === STATUS_PENDING && e.m & STATUS_NO_VALUE ? STATUS_UNINITIALIZED : e.m & STATUS_UNINITIALIZED);
    // Readers park on the propagated source.
        if (r) setPendingError(e, r, t); else ext(e).U = t;
    const o = statusNotifierOf(e);
    if (o) {
        o.call(e);
        return;
    }
    propagateStatus(e, n, t);
}

/** The dependents' half of `notifyStatus`. Also used alone for a store
 * family's leaves, which are not the derive's dependents. */ function propagateStatus(e, n, t) {
    const r = n === STATUS_PENDING && t instanceof NotReadyError && t.source;
    forEachDependent(e, (o, s) => {
        o.ie = clock;
        // Re-derive instead of marking when:
        // - a pending mark arrives on a kept-tail link: it is a question for the next
        //   pass, not this one (#3494);
        // - the subscriber is a verdict reader or a boundary's output: its pass
        //   decides what the change means (D-23, D-25);
        // - it carries a staged error: the source asks again (#4109).
        // Not an async memo D-25 makes the hold's work: it waits like any
        // derivation and asks once, at the landing (F-9, #4397).
                if (o.l & CONFIG_REDERIVE || holdWorkHook || n === STATUS_PENDING && s.Ne !== o.de) {
            // A re-derived subscriber no longer waits on a settled source: retire the
            // entry there and on its dependents, or the subscriber stays pending on a
            // source that never settles again.
            if (n !== STATUS_PENDING && removePendingSource(o, e)) settlePendingSource(o, e);
            enqueueSub(o);
            schedule();
            return;
        }
        // Already pending on this source: nothing re-notifies, but the re-asking
        // write is held with the flight the observer waits on (D-9).
                if (r && o.T?.se?.has(r)) {
            if (passLane === null && (o.l & (CONFIG_HELD | CONFIG_OVERRIDE)) === CONFIG_HELD && globalQueue.Y && true) joinFuture(txOf(o));
            return;
        }
        if (r || n !== STATUS_PENDING && (o.T?.U !== t || o.T?.se)) {
            // Queued for the commit sweep, with the lane when the pass is lane work.
            {
                queuePendingNode(o);
                // Pending enters a held memo's hold without re-running it, so the write that
                // started the flight is held with it (D-9). A render effect's membership is
                // its pass's.
                                if (n === STATUS_PENDING && (o.l & (CONFIG_HELD | CONFIG_OVERRIDE)) === CONFIG_HELD && !o.i) joinFuture(txOf(o));
            }
            notifyStatus(o, n, t);
            // A derived store's derive is marked, not re-run: its family walks the leaves.
                        o.rr?.st(n, t);
        }
    });
}

// A tracked effect's heap visit is its empty compute phase, then the user
// queue: routing through the heap orders the run after the commit whatever
// phase the write came from (#3291).
GlobalQueue._e = e => {
    if (e.i === EFFECT_TRACKED) {
        deleteFromHeap(e, dirtyQueue);
        e.Ae = true;
        globalQueue.enqueue(EFFECT_USER, e.Z);
    }
    // A zombie's fate is the seam's; it runs now only for its lane's re-staging,
    // which shows ahead of any park (#3463).
     else if (e.R & REACTIVE_ZOMBIE && !(e.R & REACTIVE_LANE_DIRTY)) deferZombie(e);
    // A lane frame member follows mainline writes only: the lane's dirty is
    // cancelled (#3698, #4137). Folded away without the lane engine.
     else recompute(e);
};

GlobalQueue.Ce = disposeChildren;

let tracking = false;

let context = null;

function recompute(e, t = false) {
    // Any recompute can clean a marked subscriber: invalidate the skip (§12d).
    bumpNotifyEpoch();
    const n = e.i;
    let o;
    // An error a pass staged, which this pass replaces.
        const a = e.l & CONFIG_STAGED_ERROR;
    if (!t) {
        deleteFromHeap(e, dirtyQueue);
        if (e.T !== null) {
            e.T.Ee = null;
            // Supersede kills an iterator flight (#3122).
                        releaseFlightTeardown(e);
        }
        // A pass over a held derivation joins its hold (D-1); a node held with nothing
        // staged joins too. Not a render effect or boundary structure: outside its
        // hold's flush the frame publishes mainline (#4283). A frame born into the
        // hold keeps staging (#4010).
                if (e.l & CONFIG_HELD) {
            const t = txOf(e);
            // Under a blocked lane the frame joins nothing: a lane never holds a sync
            // write (#3460). An answered deferred node's re-pass lags and joins nothing
            // (D-40). A verdict reader born into the hold is its own work (D-25, D-12,
            // #4467). `EFFECT_RENDER << 23` is CONFIG_FRAME.
                        if (t.P || e.l & CONFIG_LAGS) ; else if (!(e.l & (CONFIG_VERDICT | EFFECT_RENDER << 23)) || observeFlightHook) joinPassTx(t, freshHook?.(e, e.m & STATUS_UNINITIALIZED)); else if (t !== flushTransaction && !(e.m & STATUS_UNINITIALIZED || e.l & CONFIG_HELD_FRAME)) {
                // Published mainline, the frame is replaced on the spot and the landing
                // re-derives a held one (#3404). Readers of the superseded staging re-derive
                // even if the value is unchanged (#4378).
                if ((e.ue) !== NOT_PENDING) insertSubs(e);
                e.ue = NOT_PENDING;
                e.l &= ~CONFIG_HELD;
            }
        }
        // Children of a pass still awaiting its commit were never shown and die now;
        // otherwise they are the frame and park until this pass commits.
                if (n === EFFECT_TRACKED || e.l & CONFIG_STAGED) {
            // Lazy nodes only those children read release at this pass's end unless
            // re-read (#4142). A throwing cleanup is rethrown when the flush ends.
            const t = deferredReleases;
            deferReleases(o = []);
            disposeChildren(e);
            deferReleases(t);
        } else if (e.pe !== null || e.ke !== null) parkChildren(e);
        if (e.l & CONFIG_STAGED_ERROR) {
            e.ue = NOT_PENDING;
            e.l ^= CONFIG_STAGED_ERROR;
        }
    }
    const I = e.m & STATUS_UNINITIALIZED;
    // Capture error and pending before the compute clears them: a dropped source
    // can leave blocked dependents outside its settle walk.
        const _ = e.m & STATUS_ERROR && e.T?.U;
    const N = (e.m & STATUS_PENDING) !== 0;
    const u = N && e.T?.se;
    // A node whose own flight parked dependents, superseded and settled
    // synchronously here, settles them here: its landing never will (#3181).
        const f = e.T?.se?.has(e);
    // This pass's error is staged, not published (D-41).
        let T = false;
    // A `refresh()` is quiet unless the question in flight is new (F-9), or a
    // guess's new question is still held (#4336). A held user write is not an
    // answer, so a refresh over it is a re-ask (D-34, #4887, #4888).
        let S = (e.R & REACTIVE_REASK) !== 0 && !(e.T !== null && !e.T.Ve && (e.m & STATUS_PENDING || e.ue !== NOT_PENDING && !e.T.Ht && !(e.R & REACTIVE_MANUAL_WRITE)));
    const A = context;
    context = e;
    e._ = null;
    e.de++;
    // REACTIVE_ZOMBIE is position (on its owner's parked frame), so every per-pass
    // wipe keeps it (#3543). A release found while queued is this pass's tail's (#4474).
        const c = e.R & REACTIVE_RELEASE_AFTER;
    e.R = REACTIVE_RECOMPUTING_DEPS | e.R & (REACTIVE_ZOMBIE | REACTIVE_REASK);
    e.ie = clock;
    // The previous value: the staging, else the committed value.
        let R = e.ue !== NOT_PENDING ? e.ue : e.le;
    let C = e.he;
    let O = false;
    // Whether this pass read the future, or for a lane's mount, this flush's staging (#3851, #4166).
        let d = false;
    let D = tracking;
    tracking = true;
    try {
        // The sync fast arm is prod-only, so dev checks sync nodes too (D-42).
        if (!false && e.l & CONFIG_SYNC) {
            R = e.X(R);
            if (e.T !== null) e.T.Ee = null;
            e.Ie = false;
        } else {
            // A projection self-registers its flight; its undefined return is not an answer.
            const t = e.T?.Ee;
            const n = e.X(R);
            const o = typeof n === "object" && n !== null;
            const E = e.T?.Ee !== t;
            // Dev: a body that returned after a read threw into it caught the throw,
            // unless it returned the flight the throw became (D-42).
                        if (false) ;
            R = E || !o ? n : handleAsync(e, n);
            if (!E && !o) {
                if (e.T !== null) {
                    e.T.Ee = null;
                    if (holdWorkHook) ;
                }
                // A sync return is the first real answer.
                                e.Ie = false;
            }
        }
        // No `_x` means no status to clear. Lane work served the committed value of a
        // flight in the air keeps its pending, so a boundary keeps its fallback
        // (F-4, #4862).
                if ((e.m !== 0 || e.T !== null) && !(laneServedHook && e.m & STATUS_PENDING && laneServedHook(e, null, true))) clearStatus(e, t);
    } catch (t) {
        const n = t instanceof NotReadyError;
        if (n && e.Ie) {
            // Loading window: register for the source's settle with no visible pending;
            // the loading value keeps serving and an error stays the answer.
            parkLoadingWindow(e, t);
        } else {
            // A held pass, or one that read this flush's staging, stages its error (D-41).
            if (n || !(T = stageError(e, t, true))) {
                if (n) ext(e).fe = true;
                notifyStatus(e, n ? STATUS_PENDING : STATUS_ERROR, t);
                // If no new flight re-owned self, retire the superseded flight's copies.
                                if (n && f && !e.T?.Ee) settlePendingSource(e);
            }
            // A re-park drops sources this pass no longer reaches, from dependents that
            // reached them only through here; their landing walk stops at this node and
            // would never find them (#3456, #4541). Dependents with another path keep
            // the source. A still-pending source has its own walk to come, unless it is
            // disposed: then it has none and holds nothing (F-3).
                        if ((n || T) && u) for (const t of u) if (t !== e && (t.R & REACTIVE_DISPOSED || !(e.T?.se?.has(t) && (t.m & STATUS_PENDING || retryReaches(e, t))))) settlePendingSource(e, t);
        }
    } finally {
        tracking = D;
        // Consume the missed-wake latch (#3037). The wipe below must not key off
        // DIRTY/CHECK, which `read`'s pull sets as bookkeeping.
                O = (e.R & REACTIVE_MISSED_WAKE) !== 0;
        // A mount's staged read joins it, except a nested derivation left pending: no
        // render effect reaches it, so it holds nothing (F-3, #4203, #4340).
                d = !!(e.R & (REACTIVE_JOINED));
        // REACTIVE_DISPOSED survives: the pass may have disposed its own owner (#3621).
        // REACTIVE_FRAME_READ is this pass's verdict for the landing.
                e.R = e.R & (REACTIVE_ZOMBIE | REACTIVE_DISPOSED | REACTIVE_FRAME_READ | REACTIVE_STAGED_READ | REACTIVE_LANE_READ | REACTIVE_SCREEN_READ | REACTIVE_PROBE_UNANSWERED) | (t ? e.R & REACTIVE_SNAPSHOT_STALE : 0);
        context = A;
        if (o) for (const e of o) releaseIfSettledUnobserved(e);
        if (e.T !== null) e.T.Ve = S && (e.m & STATUS_PENDING) !== 0;
    }
    // A node that died during its own pass is void: unlink the reads made after
    // `dispose()`, retire its flight, and publish nothing (#3024, #3621).
        if (e.R & REACTIVE_DISPOSED) {
        clearDeps(e);
        clearInFlight(e);
        return;
    }
    // The lane this pass is work of. A pass that read none of the lane's world
    // has left it; a guess never leaves this way.
        let p = null ;
    // False: the pass left the lane.
        const G = !!e.T?.U || T;
    if (!G) {
        // INV-11 (#3330): compare against the slot this run publishes to.
        const o = e.ue === NOT_PENDING;
        const E = !o ? e.ue : e.le;
        // A throwing comparator is contained in `isSame` (#2837, #4111). Replacing a
        // staged error is a new answer even at the committed value (D-41, #4403); a
        // re-pass equal to a first value staged this frame changes nothing (#4540).
                const s = flushTransaction ?? passTx;
        const r = o && I && !n || !!e.T?.Te || 
        // In a flush that joined a hold, a recovery to the last good value is a
        // change of answer (D-41, S-53).
        !!(_ && s) || !!a || 
        // Lane work on a node a held pass created has no screen: its value is a
        // change (F-11, #3835).
        p !== null || !isSame(e, E, R);
        // Effects use `_equals: false`; flag and enqueue here. `!create`: `effect()`
        // runs the first pass itself.
                if (n && r && 
        // A stale lane reader that computed what it last applied owes no run.
        !(e.R & REACTIVE_SCREEN_READ && !e.Ae && Object.is(e.ge, R)) && 
        // A re-staging pass owes no run: the commit replays the effect (#3802).
        o) {
            e.Ae = !e.T?.U;
            // One bound runner per effect. Lane work's run is the lane's; a first pass's
            // run is `effect()`'s to queue (#4557).
                        if (!t) globalQueue.enqueue(n, e.W ??= GlobalQueue.q.bind(null, e), p);
        }
        // A guess's own pass from the frame is its truth: staged under the lane's
        // parent, notifying only a correction (F-11, D-34). Hook first, so a build
        // without lanes folds it.
                if (G) ; else if (r) {
            // A first pass is born held (staged, committed with the hold) when the flush
            // has joined a hold and the pass read a held node, or a verdict lane's mount
            // read this flush's staging (#3851), or a held pass created it (D-1). Any
            // other first pass publishes and re-derives if the flush parks. An effect
            // with an uncommitted staging re-stages.
            if (t ? !(s !== null && (d || creatorPass(A)?.R & REACTIVE_JOINED)) : n && e.ue === NOT_PENDING) {
                // A first pass or an effect publishes directly. A memo stages even in a quiet
                // world: mid-batch pulls must see the fresh value while plain reads stay
                // committed until flush (#3009).
                e.le = R;
            } else {
                e.ue = R;
                // A staged recovery keeps the error on display until it commits (D-41).
                                if (_) e.T.Te = _;
                // Born held: a read of it this tick is a read of the hold's world.
                                if (t) {
                    holdNode(e, s);
                    // No committed value until the landing (F-9).
                                        e.m |= STATUS_UNINITIALIZED;
                }
            }
            // Lane work notifies its members as lane work (`laneDirty`).
                        if (e.o !== null) insertSubs(e);
        } else if (e.he != C) {
            for (let t = e.o; t !== null; t = t.t) insertIntoHeapHeight(t.u, dirtyQueue);
        }
        // Silent recovery to an unchanged value: re-run dependents still holding the
        // propagated error (#2949).
                if (!r && !e.T?.U) {
            if (_) settleErroredDependents(e, _);
            // Self-registration is the #3181 sweep's below.
                        if (u) for (const t of u) if (t !== e) settlePendingSource(e, t);
        }
        // A synchronous settle supersedes the old landing callback, so this pass
        // sweeps (#3181). An uninitialized node with no replacement stays parked.
                if (f && !(e.m & (STATUS_PENDING | STATUS_UNINITIALIZED))) settlePendingSource(e);
    }
    // A first pass gone pending where it would have been born held is held: its
    // answer is the hold's (D-1). Under a boundary that has not shown content it
    // is held but the hold does not wait for it (F-4, #3540); an `on` re-arm owns
    // it (D-12). A derivation left pending reaches no boundary (#4542).
        if (t && p === null && d && e.m & STATUS_PENDING) {
        const t = flushTransaction ?? passTx;
        t && !t.P && (n && freshHook?.(e) === CAUGHT_REARMED || holdNode(e, t));
    }
    // Dependencies are the committed frame's until it is replaced (D-10, #3410):
    // a staging leaves the old tail for `commitPendingNode` to trim. An errored
    // pass keeps its list. An effect trims when its run applies (#3438). An
    // unchanged pass waits on the flush's verdict (#3469). Creation passes and
    // tracked effects trim now; lane work counts as unchanged.
        if (!e.T?.U && (e.ue === NOT_PENDING) && !(n && e.Ae)) {
        if (t || n === EFFECT_TRACKED) trimStaleDeps(e); else heldTrim(e);
    }
    // Queue for this flush's commit: a staged value, a parked frame, or status
    // to settle. A first pass only when pending or born held. Its children stay
    // CONFIG_STAGED until then.
        if (e.ue !== NOT_PENDING || e.T !== null && (e.T.me !== null || e.T.Le !== null) || (e.m & (STATUS_PENDING | STATUS_UNINITIALIZED)) !== 0 && (!t || (e.m & STATUS_PENDING) !== 0)) {
        e.l |= CONFIG_STAGED;
        // Lane work is the lane's to reveal.
                queuePendingNode(e);
    }
    // Missed wake: values read before the nested commit are stale, so run again.
    // Equality gates keep it convergent.
        if (O) {
        enqueueSub(e);
        schedule();
    }
    // A release a settle deferred past this pass (#2934, #4474).
        if (c) releaseIfSettledUnobserved(e);
}

function updateIfNecessary(e) {
    // Never re-enter a computing node: its dep bookkeeping is live (#3037).
    // Never recompute a disposed node: it would come back alive (#2983).
    if (e.R & (REACTIVE_RECOMPUTING_DEPS | REACTIVE_DISPOSED)) return;
    if (e.R & REACTIVE_CHECK) {
        for (let t = e.C; t; t = t.G) {
            const n = t.S;
            if (n.X) {
                updateIfNecessary(n);
            }
            if (e.R & REACTIVE_DIRTY) {
                break;
            }
        }
    }
    if (e.R & REACTIVE_DIRTY || e.m & STATUS_PENDING && e.T?.U && e.ie < clock && !e.T?.Ee) {
        recompute(e);
    }
    // The pass may have disposed the node (#3621): carry the flag. The manual
    // write mark is state, lifted only by a re-deriving pass or the commit
    // (D-8, #3612); keep the last pass's landing verdicts too.
        e.R = e.R & (REACTIVE_SNAPSHOT_STALE | REACTIVE_IN_HEAP | REACTIVE_IN_HEAP_HEIGHT | REACTIVE_ZOMBIE | REACTIVE_DISPOSED | REACTIVE_MANUAL_WRITE | REACTIVE_FRAME_READ | REACTIVE_STAGED_READ | REACTIVE_LANE_READ | REACTIVE_SCREEN_READ | REACTIVE_PROBE_UNANSWERED);
}

function computed(e, t) {
    const n = t?.transparent ?? false;
    // `in`: an explicit `loadingValue: undefined` is a real commit #0.
        const o = t !== null && typeof t === "object" && "loadingValue" in t;
    // One literal per tier, chosen at build time. Observe adds `_name`/`_loc` as
    // literal slots: a later write forces a hidden-class transition on every
    // node. Keep the two in sync; the dist artifact test pins the key sets.
        const E = {
        id: inheritId(t, n, context),
        l: (n ? CONFIG_TRANSPARENT : 0) | (t?.ownedWrite ? CONFIG_OWNED_WRITE : 0) | (!context || t?.lazy ? CONFIG_AUTO_DISPOSE : 0) | (t?.sync ? CONFIG_SYNC : 0) | (t?.ae ? CONFIG_NO_SNAPSHOT : 0) | (t?.xe ?? 0) | (0),
        ye: t?.equals ?? isEqual,
        ke: null,
        A: context?.A ?? defaultContext,
        be: 0,
        X: e,
        le: o ? t.loadingValue : undefined,
        he: 0,
        ve: undefined,
        We: null,
        C: null,
        _: null,
        de: 0,
        o: null,
        Ze: null,
        _parent: context,
        Ge: null,
        Me: null,
        pe: null,
        R: t?.lazy ? REACTIVE_LAZY : REACTIVE_NONE,
        m: o ? 0 : STATUS_UNINITIALIZED,
        ie: clock,
        ue: NOT_PENDING,
        we: -1,
        Ie: o,
        // Cold fields live in `_x`: past ~39 in-object fields creation cost ~4x (§12).
        T: null
    };
    if (t?.unobserved) ext(E).Ye = t.unobserved;
    setupComputedNode(E, t);
    return E;
}

/** Lazily allocate the cold extension. Hot paths read `el._x?._field` behind
 * `_config` bits; never call `ext()` just to store a default. */ function ext(e) {
    return e.T ??= {
        Ee: null,
        Se: null,
        U: undefined,
        fe: undefined,
        se: undefined,
        Ye: undefined,
        De: undefined,
        me: null,
        Le: null,
        Re: null,
        Ve: false,
        je: NOT_PENDING,
        Be: -1,
        ce: 0,
        Ue: false,
        I: 0,
        Te: null
    };
}

function joinPass(e, t) {
    e.R |= REACTIVE_JOINED;
    // A new memo's first pass is the hold's work but not the tick's: the render
    // effect reading it decides (F-3, #3540).
        if (t.m & STATUS_UNINITIALIZED || e.i !== EFFECT_RENDER) joinPassTx(txOf(t), !e.i && e.m & STATUS_UNINITIALIZED || freshHook?.(e));
}

/** A frame reader of a node another hold holds is served the committed value,
 * publishes mainline and re-derives at that landing (D-25). Not one born
 * into that hold (#4010), nor a flight whose inputs already show: that would
 * tear (F-1, #3305). Lane work is a frame reader too: a lane sees the screen
 * plus its own guesses (F-6). */ function frameRead(e, t) {
    if (!((!(e.l & EFFECT_RENDER << 23) || t.l & CONFIG_INPUTS_PUBLISHED))) {
        const E = txOf(t);
        if (!(E === flushTransaction && true || bornInto(e, E))) {
            staleReader(e, E);
            return true;
        }
    }
    joinPass(e, t);
    return false;
}

/** Born into `t`: held and never committed, or a member of a frame its held
 * pass built. It reads `t`'s values in any flush and keeps staging (#4010). */ function bornInto(e, t) {
    return (e.m & STATUS_UNINITIALIZED || e.l & CONFIG_HELD_FRAME) && e.l & CONFIG_HELD && txOf(e) === t;
}

/** The computed a creation under `owner` belongs to, or null. */ function creatorPass(e) {
    return e !== null && e.Qe ? e.Ke : e;
}

/** Park the previous pass's children and disposal list until this node's
 * commit replaces them. */ function parkChildren(e) {
    markDisposal(e);
    const t = ext(e);
    t.Le = e.ke;
    t.me = e.pe;
    e.ke = null;
    e.pe = null;
    e.be = 0;
}

/** One literal with every effect field, so V8 sees the full shape at construction. */ function createEffectNode(e, t, n, o, E) {
    const s = E?.transparent ?? false;
    // See `computed()` for the observe slots.
        const r = {
        id: inheritId(E, s, context),
        l: 
        // CONFIG_FRAME for a render effect.
        o << 23 | (s ? CONFIG_TRANSPARENT : 0) | (E?.ownedWrite ? CONFIG_OWNED_WRITE : 0) | (E?.sync ? CONFIG_SYNC : 0) | (E?.xe ?? 0) | (0),
        ye: false,
        ke: null,
        A: context?.A ?? defaultContext,
        be: 0,
        X: e,
        le: undefined,
        he: 0,
        ve: undefined,
        We: null,
        C: null,
        _: null,
        de: 0,
        o: null,
        Ze: null,
        _parent: context,
        Ge: null,
        Me: null,
        pe: null,
        R: REACTIVE_LAZY,
        m: STATUS_UNINITIALIZED,
        ie: clock,
        ue: NOT_PENDING,
        we: -1,
        Ie: false,
        Ae: false,
        ge: undefined,
        qe: t,
        Je: n,
        ze: undefined,
        i: o,
        T: null
    };
    // Effects share one status notifier (`statusNotifierOf`): a per-node one
    // forced an `_x` on every effect (+23% creation).
        if (E?.unobserved) ext(r).Ye = E.unobserved;
    setupComputedNode(r, lazyOptions);
    return r;
}

/** The shared effect status notifier, installed by effect.ts. */ let effectStatusNotify = null;

function setEffectStatusNotify(e) {
    effectStatusNotify = e;
}

/** Effect nodes get the shared notifier; presence also marks a display consumer. */ function statusNotifierOf(e) {
    return e.i ? effectStatusNotify : null;
}

const lazyOptions = {
    lazy: true
};

function setupComputedNode(e, t) {
    e.We = e;
    const n = context?.Qe ? context.Ke : context;
    if (context) linkChild(context, e);
    if (n) e.he = n.he + 1;
    !t?.lazy && recompute(e, true);
}

function signal(e, t) {
    // See `computed()`. Observe adds `_name`, `_loc` and `_owner` (for owner paths).
    const n = {
        ye: t?.equals ?? isEqual,
        l: (t?.ownedWrite ? CONFIG_OWNED_WRITE : 0) | (t?.ae ? CONFIG_NO_SNAPSHOT : 0),
        le: e,
        o: null,
        Ze: null,
        ie: clock,
        ue: NOT_PENDING,
        // No `_time`/`_fn`/`_statusFlags`: stores make one signal per touched leaf,
        // so signal bytes are store bytes. Missing reads falsy on shared paths (§12e).
        we: -1,
        T: null
    };
    if (t?.unobserved) ext(n).Ye = t.unobserved;
    return n;
}

function isEqual(e, t) {
    return e === t;
}

/** Dev: when set to a component name, a reactive read outside a nested
 * tracking scope warns. Managed by `untrack(fn, strictReadLabel)`. */
/** The verdict windows' read, set while a window is open. */ let verdict = null;

/**
 * Runs `fn` outside of any reactive tracking — reads inside `fn` will not
 * subscribe the current scope. Returns whatever `fn` returns.
 *
 * Use `untrack` inside a memo or effect when you need to read a signal once
 * without making the surrounding computation depend on its future changes.
 *
 * In a component body, `untrack` marks a read as a deliberate one-time
 * snapshot and silences `STRICT_READ_UNTRACKED`. Use it only when the value
 * must never update and is never downstream of async: an async-derived value
 * can still be pending (the read throws) or mid-transition (the snapshot is
 * the old committed value). When it should follow its source, move the read
 * to where the value is used (JSX, a memo, an effect's compute, the event
 * handler, or an accessor passed to the hook that needs it) instead.
 *
 * `untrack` stops dependency tracking, not async settlement. Reading an
 * uninitialized async source still suspends the owning computation; it runs
 * again when that source first resolves. Afterward, the untracked read is a
 * snapshot and does not subscribe the computation to later changes.
 *
 * If the first read must return immediately, give the async source a
 * `loadingValue` before reading it with `untrack`. `isPending` and `latest`
 * inspect updates to an existing value; neither supplies a missing initial
 * value.
 *
 * Pass a `strictReadLabel` string to enable a dev-mode warning: any reactive
 * read inside `fn` that isn't inside a nested tracking scope will log a
 * warning naming the label.
 *
 * @example
 * ```ts
 * createEffect(
 *   () => trigger(),                 // tracks `trigger` only
 *   () => {
 *     const snapshot = untrack(() => state); // read once, untracked
 *     log(snapshot);
 *   }
 * );
 *
 * const color = createMemo<string>(() => fetchColor(), { loadingValue: "gray" });
 * const initialColor = untrack(color); // "gray" while the fetch is unresolved
 * ```
 */ function untrack(e, t) {
    const n = tracking;
    tracking = false;
    try {
        if (externalUntrackHook) ;
        return e();
    } finally {
        tracking = n;
    }
}

/** The innermost running ref's owner, `0` outside `runRefCallback` (a
 * shorter compare than `undefined`: bundle size). A ref born into a held
 * node's hold may read its staging (#4767, F-7). */ let refOwner = 0;

/** Runs a compiled `ref()` callback untracked in the creating pass's context
 * (#4761); in dev, creating a primitive there is PRIMITIVE_IN_EFFECT_CALLBACK.
 *
 * @internal */ function runRefCallback(e) {
    const t = refOwner;
    refOwner = context;
    try {
        if (false) ; else untrack(e);
    } finally {
        refOwner = t;
    }
}

/** A bookkeeping read on behalf of no node: it records no re-run link (#3528)
 * and no transaction entry (#3540) on `context`. */ let spectating = false;

function prepareComputed(e, t) {
    if (e.R & REACTIVE_LAZY) {
        e.R &= ~REACTIVE_LAZY;
        recompute(e, true);
    } else if (e.R & REACTIVE_DISPOSED) {
        // Two disposal lifecycles share the flag (#3024): a dormant auto-dispose node
        // wakes on read (pay-for-use); an owner-disposed one is dead and serves its
        // last committed value, since recomputing runs user code in a torn-down tree.
        if (e.l & CONFIG_AUTO_DISPOSE) {
            const t = e._parent;
            if (t !== null) {
                // A dormant node was off the chain when its owner died (#3024).
                if (t.R & REACTIVE_DISPOSED) {
                    e.l &= ~CONFIG_AUTO_DISPOSE;
                    return;
                }
                // A zombie never left its chain: relinking would put it on the live one too.
                                if (!(e.R & REACTIVE_ZOMBIE)) linkChild(t, e);
            }
            recompute(e, true);
        }
    } else ;
}

/** Does reader `c` see a staged node's committed value? Read's fast block
 * carries the same test inline. An untracked read and a frame-only reader
 * (createTrackedEffect / onSettled, D-29) see the committed frame. */ function readerSeesCommitted(e, t) {
    return !t || e.ue === NOT_PENDING || t.l & CONFIG_CHILDREN_FORBIDDEN;
}

/** Set when a node is staged outside a flush, cleared when a flush begins:
 * one module boolean keeps the F-10 arm free inside a flush. */ let unflushedStaged = false;

function markUnflushedStaged() {
    unflushedStaged = true;
}

/** A write is visible from the flush that carries it (F-10): outside a flush
 * a staged node serves its committed value. Promoted writes are exempt. */ function unflushedValue(e) {
    if (globalQueue.Y || e.ue === NOT_PENDING || e.l & CONFIG_PROMOTED) return NOT_PENDING;
    // A held node was flushed and parked: not unflushed unless rewritten since,
    // then the flushed staging is what the world sees until the next flush.
        if (e.l & CONFIG_HELD) return e.T.Be === clock ? e.T.je : NOT_PENDING;
    return e.le;
}

/** A held node rewritten outside a flush keeps the last flushed staging until
 * the flush that carries the rewrite (F-10); the clock stamps the stash. */ function stashFlushed(e) {
    const t = e.T;
    if (t.Be !== clock) {
        t.je = e.ue;
        t.Be = clock;
        unflushedStaged = true;
    }
}

const promotedWrites = [];

/** A derivation served the committed value because of an unflushed write runs
 * again in the flush that carries it: it linked after the write walked (F-10, #3337). */ function markLateLinker(e) {
    // A direct enqueue here would be wiped by the pass's flag reset.
    e.R |= REACTIVE_MISSED_WAKE;
    return true;
}

function resyncUnflushedCompanions() {
    unflushedStaged = false;
    // Length-guarded so the common flush allocates nothing.
        if (promotedWrites.length !== 0) {
        for (const e of promotedWrites) e.l &= ~CONFIG_PROMOTED;
        promotedWrites.length = 0;
    }
}

function pullComputed(e, t) {
    if (e.he >= dirtyQueue.Fe || e.R & REACTIVE_CHECK) {
        markNode(t);
        markHeap(dirtyQueue);
        updateIfNecessary(e);
    }
    // A fresh-pull waiter (awaitable refresh) recomputes a dirty source inline:
    // it must park on the re-ask, never read the pre-re-ask value as settled.
     else if (t.l & CONFIG_FRESH_READ) updateIfNecessary(e);
    const n = e.he;
    // parent check is shallow, might need to be recursive
        if (e._parent === t) e.R |= REACTIVE_OWNER_READS; else if (n >= t.he) liftOwned(t, t.he = n + 1);
}

/** @internal Compiler output (`@solidjs/web`): truthy while the running pass is
 * a stale reader of an open hold (D-9). A grouped stateful prop binding then
 * skips an unchanged write, so a sibling's re-run does not put the committed
 * value back over the field (#4872). */ function heldRead$1() {
    return context.R & REACTIVE_FRAME_READ;
}

// Typed `any` so `el` needs no cast alias: an alias the minifier keeps.
function read(e) {
    let t = context;
    if (t?.Qe) t = t.Ke;
    if (typeof e.X === "function") prepareComputed(e);
    if (!e.X && e.T?.De === undefined && true && (!unflushedStaged || e.ue === NOT_PENDING) && // F-10, see readNodeFast
    !(e.l & CONFIG_OVERRIDE) && // lanes: the slow path's one arm
    true) {
        if (t) {
            if (tracking) link(e, t);
            // A pass that reads a held value joins its hold, tracked or not (D-1): a
            // mainline derivation of a held write would tear (F-1). A first pass that
            // did is born held (F-7). Frame-only readers (D-29) and frame readers
            // (`frameRead`, D-25) see the committed value instead.
                        if (e.l & CONFIG_HELD && !(t.l & CONFIG_CHILDREN_FORBIDDEN)) {
                if (frameRead(t, e)) {
                    return e.le;
                }
            }
        }
        if (!t || e.ue === NOT_PENDING || t.l & CONFIG_CHILDREN_FORBIDDEN) {
            return e.le;
        }
        // Writes that netted are no proposal (D-8): not a read of the future, nor a
        // stale verdict read to re-run at the landing (#4485). `Object.is` too, for
        // signed zeros; `===` keeps an accepted NaN rewrite a proposal.
                const n = e.ue === e.le && Object.is(e.ue, e.le);
        // Lane work over a folded lane, once the frame has a transaction, reads the
        // screen (D-34).
                if (n || (laneStageHook)) {
            return e.le;
        }
        stagedRead(t);
        return e.ue;
    }
    // Decided after the pull below: a pull can join (D-25).
        let n = false;
    // Only a re-read retries an errored source (F-9).
        let o;
    if (t) {
        if (tracking) {
            o = link(e, t);
            if (e.X) {
                pullComputed(e, t);
            }
        }
        // A node born into the future has no committed value: every reader derives
        // from the future, a render effect included (D-1, F-7).
                if (e.l & CONFIG_HELD && !(e.l & CONFIG_OVERRIDE) && !(t.l & CONFIG_CHILDREN_FORBIDDEN)) {
            if (e.m & STATUS_UNINITIALIZED) joinPass(t, e); else n = frameRead(t, e);
        }
    }
    if (e.m & STATUS_PENDING && !n) {
        // Untracked, an uninitialized node has nothing to serve and throws. A
        // frame-only reader sees the frame (D-29), and so does a ref callback's
        // own read: a ref is imperative, like an event handler (F-1, #5098).
        if (t) {
            if (!(t.l & CONFIG_CHILDREN_FORBIDDEN || refOwner !== 0 && !tracking) || e.m & STATUS_UNINITIALIZED) {
                // An untracked read of a pending node still re-runs its reader when it
                // settles, unless nobody reads (`spectating`, #3528) or it reads itself.
                                if (!tracking && !spectating && e !== t) link(e, t);
                throw e.T?.U;
            }
        } else if (e.m & STATUS_UNINITIALIZED) {
            throw e.T?.U;
        }
    }
    // An errored derive throws for every reader, memo parity (D-41, #2897).
        if (e.X && e.m & STATUS_ERROR) {
        // Only a re-read retries an errored source (F-9): tracked, by a pass whose
        // last pass read it (#5002), on a later cycle, and not by a zombie, whose
        // retry livelocked the live frame's readers (S-58, #4405).
        if (o && e.ie < clock && !(e.R & REACTIVE_ZOMBIE)) {
            recompute(e);
            return read(e);
        }
        // A staged error is this flush's answer (D-41): a reader served the staging
        // throws it and stages its own; one served the screen throws the shown one
        // (#4404).
                if (!n && e.l & CONFIG_STAGED_ERROR) serve(e, t);
        throw e.T?.U;
    }
    // A reader served the screen throws the shown error (D-41).
        if (n || !t) throwShown(e);
    const E = serve(e, n ? null : t);
    if (!t && typeof e.X === "function" && e.l & CONFIG_AUTO_DISPOSE && !(e.m & STATUS_PENDING) && !e.o) {
        // Deferred: an inline unobserved() made consecutive untracked reads answer
        // differently with no write between (#3078). The flush sweep reclaims it.
        dormantNodes.add(e);
        schedule();
    }
    return E;
}

/** A reader served the screen reads a shown error until its replacement
 * commits (D-41). */ function throwShown(e) {
    if (e.T?.Te) {
        throw e.T.Te;
    }
}

/** The value reader `c` (null: untracked) is served from `el`; read's fast
 * block keeps its trivial ternary for speed. */ function serve(e, t) {
    // A node born staged has no committed value: an untracked, bookkeeping or
    // frame-only reader has nothing to serve and holds (F-9, D-29). A ref born
    // into this node's hold reads it as the hold's own work (D-25, #4767); one
    // mounted outside must not see it ahead of the commit (F-7).
    if (e.ue !== NOT_PENDING && e.m & STATUS_UNINITIALIZED && (!t || spectating || t.l & CONFIG_CHILDREN_FORBIDDEN)) {
        if (refOwner !== 0) {
            const t = creatorPass(context);
            if (t && e.l & CONFIG_HELD && bornInto(t, txOf(e))) {
                return e.ue;
            }
        }
        throw new NotReadyError(null);
    }
    const n = t && unflushedStaged ? unflushedValue(e) : NOT_PENDING;
    if (n !== NOT_PENDING) {
        markLateLinker(t);
        return n;
    }
    if (readerSeesCommitted(e, t) || observeFlightHook) {
        return e.le;
    }
    // Writes that netted are no proposal (D-8, #4452), as in read's fast block.
        stagedRead(t, e);
    if (e.l & CONFIG_STAGED_ERROR) {
        throw e.ue;
    }
    return e.ue;
}

/** A pass read a staging of this flush: the seam decides (D-25). Lane work
 * too: if the flush parks, the pass re-derives on the committed world and
 * its lane waits that round, so the held write never shows through it. A
 * folded lane only before the frame has a transaction (D-34). Not a node
 * born staged: a re-run would read the same staging every round (#3969). */ function stagedRead(e, t) {
    if (!(t?.m & STATUS_UNINITIALIZED)) {
        e.R |= REACTIVE_STAGED_READ;
    }
}

/** A write inside a recompute outside a flush is promoted at that pass's end. */ function notePromotedWrite(e) {
    if (globalQueue.Y || e.l & CONFIG_PROMOTED) return;
    e.l |= CONFIG_PROMOTED;
    promotedWrites.push(e);
}

/** The one guarded comparator call. A comparator that read unresolved async
 * reports a change (#4111); any other throw is `el`'s error, routed to its
 * boundary and answered "same" (D-38, #2837).
 * @internal */ function isSame(e, t, n) {
    if (e.ye === isEqual) return t === n;
    try {
        return e.ye && e.ye(t, n);
    } catch (t) {
        if (!(t instanceof NotReadyError)) return notifyStatus(e, STATUS_ERROR, t), true;
    }
}

function setSignal(e, t) {
    const n = e.ue === NOT_PENDING ? e.le : e.ue;
    if (typeof t === "function") t = t(n);
    // A write to a held slot is a second proposal: the writer's tick joins the
    // hold, before the equality gate (D-8).
        if (e.l & CONFIG_HELD) joinFuture(txOf(e));
    const E = !!(e.m & STATUS_UNINITIALIZED) || !!e.T?.Te || (!isSame(e, n, t));
    if (!E) return t;
    const s = e.ue !== NOT_PENDING;
    if (!s) queuePendingNode(e);
    // F-10: a held node rewritten outside a flush keeps its flushed staging.
     else if (e.l & CONFIG_HELD && !globalQueue.Y) stashFlushed(e);
    // A staged rewrite equal to the committed value nets to it (D-8, #4483).
    // Only the verdict engine reads the netting; under the default comparator
    // `v` already is the committed object.
        e.ue = t;
    if (context !== null) notePromotedWrite(e);
    // `_time` is computed-only: writing it on a signal forks the lean shape.
        if (e.X !== undefined) e.ie = clock;
    // A re-write whose subscribers were walked with nothing recomputed or linked
    // since re-stages and stops: the walk is idempotent.
        if (s && e.we === notifyEpoch) return t;
    insertSubs(e);
    schedule();
    return t;
}

/** User-facing setter for the memo form of `createSignal(fn)`. The write
 * stages like any other, and a later source change re-derives with it as
 * `prev` (D-8, CS-R31). REACTIVE_MANUAL_WRITE marks it a user proposal until
 * a pass re-derives it or the commit lands it. */ function setMemo(e, t) {
    // Is `el`'s staging a derivation another transaction holds? Then a setter
    // composes on the committed frame it was written against and becomes `prev`
    // for the hold's re-derivation (D-8, #3612).
    const n = e.l & CONFIG_HELD && !(e.R & REACTIVE_MANUAL_WRITE) && txOf(e) !== flushTransaction;
    if (n && typeof t === "function") {
        const n = t(e.le);
        t = () => n;
    }
    // A write replaces a failed derivation's outcome without re-running `_fn`,
    // so clear STATUS_ERROR here (#4110). The error shows until the write
    // commits (D-41).
        if (e.m & STATUS_ERROR) {
        e.T.Te = e.T.U;
        notifyStatus(e, STATUS_NONE);
    }
    t = setSignal(e, t);
    // A write replaces a staged error (D-41).
        e.l &= ~CONFIG_STAGED_ERROR;
    if (n) {
        // The staging it replaced came from inputs the writer never saw: the hold
        // re-derives over the write (D-8).
        e.R = e.R & ~REACTIVE_CHECK | REACTIVE_DIRTY;
        insertIntoHeap(e, dirtyQueue);
        schedule();
    } else if (e.ue !== NOT_PENDING) e.R |= REACTIVE_MANUAL_WRITE;
    return t;
}

// `arg` is `createRoot`'s only: `fn(arg)` without a closure per root. Not in the public type.
function runWithOwner(e, t, n) {
    const o = context;
    const E = tracking;
    context = e;
    tracking = false;
    try {
        return n === undefined ? t() : t(n);
    } finally {
        context = o;
        tracking = E;
    }
}

function staleValues(e, t = true) {
    try {
        return e();
    } finally {}
}

/** A slice of the body runs in the action's transaction: the flush that
 * carries its writes parks into it (`joinFuture` — merging whatever the tick
 * already joined: O1, an action that opens in a tick owns it; a second
 * action in the tick, or one called from the body, merges into the first).
 * A resumed slice drains at once: the seam parks what it wrote (the action
 * holds the transaction open) or, the body having returned, lands it. A
 * nested action resuming synchronously inside the outer body does not drain
 * — that would park the outer's remaining writes' frame mid-slice; the outer
 * step's own return does. */ function inTransaction(t, n, e) {
    // The slice and its flush ask this action's question (F-11):
    // the guesses it writes and the flights it starts are stamped with it.
    const i = question;
    setQuestion(n);
    joinFuture(t);
    const o = e();
    if (actionDepth === 0) flush();
    setQuestion(i);
    return o;
}

/**
 * The primitive for mutations: imperative async workflows whose *writes span
 * an async gap* — optimistic write, server round-trip, reconciling write —
 * where intermediate state must not leak and failure must revert cleanly
 * (pair with `createOptimistic` / `createOptimisticStore`).
 *
 * Navigation-shaped updates do not need an action. A plain setter call is
 * enough: reads pull the async, and downstream async computeds hold their
 * previous values per-node until the new ones are ready (`isPending` /
 * `latest` expose the in-flight state). Reach for `action` only when writes
 * happen *after* async work, not merely upstream of it.
 *
 * Framework-level actions (router form actions, server actions) are
 * specializations of this primitive: they are actions in exactly this sense —
 * the same transactional semantics — with form binding, serialization, and
 * submission tracking layered on top. The shared name is deliberate.
 *
 * Wraps a generator function so each invocation runs as a single transaction
 * that holds every signal/store write between yields. The surrounding UI sees
 * one atomic update when the action completes; nothing is committed until
 * every action in the transaction has returned.
 *
 * `yield` is the transaction-safe suspension point: the action waits for a
 * yielded promise and re-enters the transaction before running the code after
 * it. A plain `await` does NOT — the runtime has no hook into an async
 * generator's internal await continuations, so code between an `await` and
 * the next `yield` runs OUTSIDE the transaction: writes to fresh signals
 * commit immediately, and anything that creates a reader there — `until()`,
 * `latest()`, a memo or effect, a mount — is created mainline, where a read of
 * this action's held state makes it born held (F-7): staged with the
 * transaction and replayed at its commit. `await` is still the ergonomic
 * choice for typed results; just put a bare `yield` before any write or
 * reader creation that follows it — including the expression of the next
 * `yield`, which is evaluated before the step re-enters:
 *
 * ```ts
 * const saved = await api.createTodo(text); // typed result
 * yield; // re-enter the transaction before writing or reading
 * setTodos(t => { ... });
 * yield until(() => todos.some(t => t.id === saved.id));
 * ```
 *
 * The same holds inside an async helper the action yields
 * (`yield (async () => { ... })()`): everything after its first `await` runs
 * outside the transaction. An `await refresh(x)` or `await until(...)` there
 * waits for this action's commit, which waits on the helper, so it hangs
 * whenever `x` re-ran during the action (#4263) and works otherwise. Call
 * `refresh(x)` in the generator once the helper returns; `yield` it only when
 * the action needs the fresh value.
 *
 * (For the same reason, don't call `flush()` inside an action body — it
 * cannot reveal the held writes and is refused.)
 *
 * Each call returns a `Promise` that resolves with the generator's return
 * value, or rejects if it throws. Pair with `createOptimistic` /
 * `createOptimisticStore` to show guesses while the action runs. Guesses
 * always revert when the action settles, whether it succeeded or failed;
 * what stays is the source of truth the action writes or refreshes.
 *
 * @example
 * ```ts
 * const [todos, setTodos] = createOptimisticStore(() => api.listTodos(), []);
 *
 * const addTodo = action(async function* (text: string) {
 *   setTodos(t => { t.push({ id: crypto.randomUUID(), text, pending: true }); }); // guess
 *   const saved = await api.createTodo(text); // network round-trip, typed
 *   yield; // re-enter the transaction
 *   refresh(todos); // re-fetch the truth; the guess reverts onto it
 *   return saved;
 * });
 *
 * await addTodo("buy milk");
 * ```
 */ function action(t) {
    return (...n) => new Promise((e, i) => {
        const o = t(...n);
        // The action's transaction, held open until the body returns. The
        // first slice's writes are carried by the tick's scheduled flush.
                const r = newTransaction(false);
        r.tt = 1;
        r.nt = true;
        const s = nextQuestion();
        const done = (t, n, o = false) => {
            resolveTx(r).tt--;
            schedule();
            o ? i(n) : e(t);
        };
        const step = (t, n) => {
            let e;
            // The body is on the stack between these brackets: flush() is
            // refused inside (FLUSH_IN_ACTION, scheduler.ts).
                        enterAction();
            try {
                e = n ? o.throw(t) : o.next(t);
            } catch (t) {
                exitAction();
                return done(undefined, t, true);
            }
            exitAction();
            // A rejected iterator result (async generators) means the error already
            // escaped the generator body — it is completed, and throwing back in
            // would just reject again forever. Settle instead.
                        if (isThenable(e)) return void e.then(run, t => done(undefined, t, true));
            run(e);
        };
        const run = t => {
            if (t.done) return done(t.value);
            // Thenable assimilation can itself throw synchronously (a `then`
            // getter, or a `then()` method that throws — #2918). Match `await`
            // semantics: the failure is thrown back into the generator at the
            // yield point (catchable there); if uncaught, step()'s guard settles
            // the action. The settled flag implements A+ 2.3.3.3.4.1: a throw
            // after the thenable already called a callback is ignored.
                        let n = false;
            try {
                if (isThenable(t.value)) return void t.value.then(t => {
                    if (n) return;
                    n = true;
                    inTransaction(r, s, () => step(t));
                }, t => {
                    if (n) return;
                    n = true;
                    inTransaction(r, s, () => step(t, true));
                });
            } catch (t) {
                if (n) return;
                n = true;
                return void inTransaction(r, s, () => step(t, true));
            }
            inTransaction(r, s, () => step(t.value));
        };
        // The first slice's writes are carried by the tick's scheduled flush;
        // the slice itself asks the action's question (its guesses are stamped
        // at the write).
                joinFuture(r);
        const u = question;
        setQuestion(s);
        step();
        setQuestion(u);
    });
}

/**
 * Low-level owner-targeted context read. The user-facing read API is
 * `useContext` (in `solid-js`), which wraps this primitive. Exposed here for
 * cross-package wiring (e.g. hydration-aware context plumbing).
 *
 * @throws `NoOwnerError` in dev if there's no owner at the time of call; production
 *   reads the default instead (see below).
 * @throws `ContextNotFoundError` if a context value has not been set yet.
 *
 * @internal
 */ function getContext(e, t = getOwner()) {
    // `undefined` alone means unset — a provided `null` is a value (no `??`).
    let r;
    if (t) r = t.A[e.id];
    if (r === undefined) r = e.defaultValue;
    if (r === undefined) {
        // Dev names the context and why it has no value: no provider, or a
        // provider that passed `undefined` (the key is set, to `undefined`).
        throw new ContextNotFoundError;
    }
    return r;
}

/**
 * Low-level owner-targeted context write. The user-facing API is
 * `createContext` (in `solid-js`); its provider component wraps this
 * primitive. Exposed here for cross-package wiring.
 *
 * @throws `NoOwnerError` if there's no owner at the time of call.
 *
 * @internal
 */ function setContext(e, t, r = getOwner()) {
    if (!r) {
        throw new NoOwnerError;
    }
    // We're creating a new object to avoid child context values being exposed to parent owners. If
    // we don't do this, everything will be a singleton and all hell will break lose.
        r.A = {
        ...r.A,
        [e.id]: t === undefined ? e.defaultValue : t
    };
}

/**
 * Effects are the leaf nodes of our reactive graph. When their sources change, they are
 * automatically added to the queue of effects to re-execute, which will cause them to fetch their
 * sources and recompute
 */ function effect$1(e, t, E, f) {
    const u = !!f?.user;
    const o = createEffectNode(e, t, E, u ? EFFECT_USER : EFFECT_RENDER, f);
    recompute(o, true);
    // A first pass that read a staged value was staged itself (recompute: born
    // staged); the flush's commit replays this effect. Its first run is not this
    // creation's (F-7). A lane's node's run is the lane's: queued, not run
    // now — into its own pass's lane (its transaction: the creator's lane, or
    // the one a lane read moved the pass into, F-6/F-7) — and released at the
    // reveal (lanes.ts). Not a lane's node: the creator's (`enqueue`'s default
    // for no transaction; the frame for a transaction's).
    // `defer` skips the first run, whoever owes it. A node born staged
    // (#4543): its staged first value applies now, so the commit replays
    // nothing and the next pass gets it as `prev`, as on a plain mount (#4556;
    // D-12). A lane's node (#4557): it queues none.
        f?.defer ? applyStaged(o) : o.ue === NOT_PENDING && (o.T?.Re?.P || o.i === EFFECT_USER || f?.schedule ? globalQueue.enqueue(o.i, runEffect.bind(null, o), o.T?.Re) : // Type 0: the synchronous first render, not a queued run (D-19).
    runEffect(o));
}

function notifyEffectStatus() {
    const e = this.m;
    const t = this.T?.U;
    if (e & STATUS_ERROR) {
        globalQueue.notify(this, STATUS_PENDING, 0);
        if (this.i === EFFECT_USER) {
            // The error handler is the error arm of the effect phase (#2840 ruling):
            // queue it like the effect function. It runs in the same imperative,
            // writable scope and throws escalate the same way. No payload is queued — the node already carries `_statusFlags`/`_error`,
            // and the runner dispatches on them, so a recovery before the effect
            // phase takes the success arm instead. (Re-read: the boundary
            // notify above can run a redraw.)
            if (this.m & STATUS_ERROR) queueEffectRun(this);
            return;
        }
        // Dev locates the halt at the node that threw: the StatusError's
        // source, upstream of this effect when a computed failed. The rethrow is
        // the user's error, not the wrapper: the wrapper's `source` is a node, and
        // a reporter that serializes the throw walks the reactive graph.
                escalate(this, unwrapStatusError(t));
    } else if (
    // A user effect's run owed for a pass a new question has since made
    // pending is for a world that will not commit (F-1, F-2): void — the
    // effect re-runs when that question settles (`settlePendingSource`). A
    // quiet re-ask keeps it: the pass still answers the question asked (F-9).
    this.i === EFFECT_USER) {
        if (e & STATUS_PENDING && this.Ae && !t?.source?.T?.Ve) ext(this).fe = !(this.Ae = false);
    } else if (this.i === EFFECT_RENDER) {
        globalQueue.notify(this, STATUS_PENDING | STATUS_ERROR, e, t);
    }
}

/** An effect's error no boundary takes halts the system (boundary-or-halt):
 * halted with `cause` and rethrown; dev locates it at `subject` (default:
 * the effect). */ function escalate(e, t, E) {
    if (!globalQueue.notify(e, STATUS_ERROR, STATUS_ERROR)) {
        haltReactivity(t);
        throw t;
    }
}

function runEffect(e, t) {
    if (!e.Ae || e.R & REACTIVE_DISPOSED) return;
    // Error arm (#2840), user effects only: a compute-phase error that is still
    // the node's settled state at effect time runs the bundle's error handler in
    // this same imperative, writable scope. Unwrap the StatusError used for
    // source tracking — user code gets the error it threw, as boundaries do. No
    // handler: log and keep the system alive (the run was skipped). A handler
    // (or logging) consumes the error; a handler throw falls to the shared
    // catch below and escalates boundary-or-halt like any effect-phase throw.
    // Render effects bypass: their errors route to boundaries synchronously in
    // notifyEffectStatus, and a runner queued by an earlier valueChanged in the
    // same flush must not be hijacked by a later-arriving error status.
        if (e.m & STATUS_ERROR && e.i === EFFECT_USER) {
        const t = unwrapStatusError(e.T?.U);
        e.ge = e.le;
        e.Ae = false;
        try {
            e.Je ? e.Je(t, () => {
                const t = e.ze;
                e.ze = undefined;
                t?.();
            }) : console.error(t);
        } catch (t) {
            escalate(e, t);
        }
        return;
    }
    // Captured before the callback: its own throw errors the node below, but
    // the compute pass that produced `_value` was clean, so its tail still goes.
        const E = e.T?.U == null;
    const f = e.ze;
    e.ze = undefined;
    try {
        f?.();
        const t = e.qe(e.le, e.ge);
        if (false && t !== undefined && typeof t !== "function") ;
        // The final cleanup is invoked by disposeChildren at true disposal.
        // Dev throws above. Prod must not keep a non-function: the next run calls it (#5208).
                e.ze = typeof t === "function" ? t : undefined;
    } catch (t) {
        ext(e).U = new StatusError(e, t);
        e.m |= STATUS_ERROR;
        escalate(e, t);
    } finally {
        e.ge = e.le;
        e.Ae = false;
        // The run applied: this is the frame now, so the dependency tail the
        // compute pass left linked goes (D-10, #3438 — `recompute` defers an
        // effect's trim while a run is owed; the twin of `commitPendingNode`'s
        // trim for a staged pass). An errored compute kept its full list with
        // `_depsTail` marking where it stopped; leave it, as the commit does.
                if (E) trimStaleDeps(e);
    }
}

GlobalQueue.q = runEffect;

/**
 * Internal tracked effect - bypasses heap, goes directly to effect queue.
 * Runs as a leaf owner: child primitives and onCleanup are forbidden (false throws).
 * Uses stale reads.
 */ function trackedEffect(e, t) {
    // A run owed at a hold's landing (#4607): `land`, made on first need, is
    // queued with the hold's stashed runs; `owed` dedups it, and a later run
    // that reads nothing held clears it.
    let E = false, f;
    const run = () => {
        // `_modified` is NOT redundant with the heap: the heap dedups within a
        // pass, but several passes in one flush each enqueue `_run` into the same
        // user queue, and this gate is what collapses them into one run.
        if (!u.Ae || u.R & REACTIVE_DISPOSED) return;
        const e = notifyEpoch;
        E = false;
        try {
            u.Ae = false;
            recompute(u);
        } finally {}
        // A dep this run was served the committed value of (D-29) while a
        // different value is staged commits without a notify to it: its
        // subscriber walk predates the link. Re-run where that value commits
        // (F-1). Writes that net to the committed value stage no change.
                for (let t = u.C; t !== null; t = t.G) {
            const o = t.S;
            if (o.ue !== NOT_PENDING && !(o.l & CONFIG_OVERRIDE) && (o.ue !== o.le || !Object.is(o.ue, o.le))) {
                // Held: it commits at its hold's landing, which runs the hold's
                // stashed runs — but a run during the hold, for another dep, had
                // consumed the one queued for it (#4607). Re-run there, as a
                // stale reader would be (D-9); effect-phase code holds nothing (D-29).
                if (o.l & CONFIG_HELD) {
                    if (!E) {
                        E = true;
                        txOf(o).rn[EFFECT_USER - 1].push(f ||= () => {
                            if (E) {
                                u.Ae = true;
                                run();
                            }
                        });
                    }
                }
                // Staged this flush: the next round commits it. A memo is staged
                // by this run's own pull (`read` links, then pulls), whose walk
                // the recomputing run refuses (#4606); a signal written since the
                // epoch is the run's own write, never observed (#3006).
                 else if (o.we <= e || o.X) {
                    enqueueSub(u);
                    schedule();
                    // The re-run re-checks every dep, held ones included.
                                        break;
                }
            }
        }
    };
    const u = computed(() => {
        const t = u.ze;
        u.ze = undefined;
        t?.();
        const E = staleValues(e);
        u.ze = typeof E === "function" ? E : undefined;
    }, {
        ...t,
        lazy: true
    });
    u.ze = undefined;
    u.l = u.l & ~CONFIG_AUTO_DISPOSE | CONFIG_CHILDREN_FORBIDDEN;
    u.Ae = true;
    u.i = EFFECT_TRACKED;
    // Status dispatch rides the SHARED notifier (statusNotifierOf keys off
    // _type): its error arm is behavior-identical to the closure that used to
    // live here, without the per-node NodeExtension allocation.
        u.Z = run;
    // The first run rides the heap like every wake (GlobalQueue._update), so a
    // tracked effect created inside a render-effect callback runs after that
    // pass's staged writes commit, not before.
        enqueueSub(u);
    schedule();
}

// Install the shared effect status notifier (statusNotifierOf serves it to
// every effect node) — module-scope: any bundle that creates effects
// evaluates this module.
setEffectStatusNotify(notifyEffectStatus);

/** Brand keys the proxy answers directly (never user data). */
const $TRACK = Symbol(0), $PROXY = Symbol(0), $RECORD = Symbol(0);

/** The store engine's target brand. */ const $THIN = Symbol(0);

/** A store record's keys as its `ownKeys` trap answers them (store/thin.ts),
 * for utils.ts's merge and omit views to call without the Proxy's invariant
 * checks. Installed by the store engine, so a view over plain objects
 * carries none of it. */ let storeKeys = null;

/**
 * Low-level reactive-cleanup primitive. Registers a callback that runs when
 * the surrounding owner is disposed.
 *
 * **In 2.0 user code this is rare.** The two cases where you might reach for
 * it have better-shaped tools:
 *
 * - **Component lifecycle (mount/unmount, listeners, intervals):** use
 *   {@link onSettled} and **return** a cleanup function. Setup and teardown
 *   stay paired in one block. This replaces the 1.x `onMount` + `onCleanup`
 *   pairing.
 * - **Cleanup tied to an effect run:** `onCleanup` does not belong in
 *   `createEffect`'s apply phase. If a compute phase genuinely needs per-run
 *   teardown, that's usually a sign the work should be a memo/projection
 *   instead, or moved to `onSettled` if it's lifecycle-shaped.
 *
 * Where `onCleanup` is the right tool is **library / custom-primitive
 * internals** — coordinating disposal inside a `createRoot` body, or wiring
 * cleanup to a captured owner via `runWithOwner` from a custom factory.
 * Application code rarely needs to write any of those shapes directly.
 *
 * Must be called inside an owner. Calling outside an owner is a no-op (with a
 * dev-mode warning).
 *
 * Cannot be used inside `createTrackedEffect` or `onSettled` — return a
 * cleanup function from the callback body instead.
 *
 * Cleanups run in unwind order: an owner's children are disposed before its
 * own cleanups, and within one owner later registrations run before earlier
 * ones. In production a component body shares its enclosing owner, so
 * register cleanup before creating children when the order between them
 * matters.
 *
 * @example
 * ```ts
 * // Library shape: thread a resource's disposal into a *captured* owner
 * // from a factory that has no settle-phase setup of its own. `onSettled`
 * // would queue a callback we don't need; `onCleanup` is the leaner
 * // primitive when the only job is "register disposal on this owner".
 * function bindToOwner<T extends { dispose(): void }>(owner: Owner, resource: T): T {
 *   runWithOwner(owner, () => onCleanup(() => resource.dispose()));
 *   return resource;
 * }
 * ```
 */ function onCleanup(e) {
    return cleanup(e);
}

function accessor(e) {
    const t = read.bind(null, e);
    t[$REFRESH] = e;
    return t;
}

function createSignal$1(e, t) {
    if (typeof e === "function") {
        const r = computed(e, t);
        r.l &= ~CONFIG_AUTO_DISPOSE;
        return [ accessor(r), setMemo.bind(null, r) ];
    }
    const r = signal(e, t);
    return [ accessor(r), setSignal.bind(null, r) ];
}

function createMemo$1(e, t) {
    return accessor(computed(e, t));
}

/**
 * Creates a reactive computation that runs during the render phase as DOM elements
 * are created and updated but not necessarily connected.
 *
 * Same compute / effect split as `createEffect`, but scheduled inside the render
 * queue rather than after it. Reach for this only when authoring renderer
 * plumbing (custom DOM bindings, JSX-generated `insert()` / `spread()` calls).
 * App code should use `createEffect`.
 *
 * ```typescript
 * createRenderEffect<T>(compute, effectFn, options?: EffectOptions);
 * ```
 * @param compute a function that receives its previous value and returns a new value used to react on a computation
 * @param effectFn a function that receives the new value and is used to perform side effects
 * @param options `EffectOptions` -- name, defer, schedule, transparent
 *
 * @example
 * ```ts
 * // Custom directive: bind an element's textContent to a reactive source.
 * function bindText(el: HTMLElement, source: () => string) {
 *   createRenderEffect(
 *     () => source(),
 *     value => { el.textContent = value; }
 *   );
 * }
 * ```
 *
 * @description https://docs.solidjs.com/reference/solid-js/advanced/specialized-reactivity/create-render-effect
 */ function createRenderEffect$1(e, t, r) {
    effect$1(e, t, undefined, r);
}

/**
 * Schedules `callback` to run **once** after the reactive graph has fully
 * settled — i.e. once every pending async read inside the current owner has
 * resolved and the queue has flushed. Each call registers a single fire; it
 * does not create an ongoing subscription.
 *
 * The canonical lifecycle primitive in 2.0. Three main usages:
 *
 * - **Component-level setup-and-teardown** *(the most common shape)*: run
 *   setup after the component's first stable render and **return a cleanup
 *   function** to dispose it on owner disposal. This is the replacement for
 *   the 1.x `onMount` + `onCleanup` pairing — setup and teardown live in one
 *   block, and `onCleanup` is no longer the right tool for component
 *   bodies. (`onMount` no longer exists in 2.0.)
 * - **Post-settle "ready" hook:** run once after a component's first stable
 *   render — analytics ping, focus, scroll-into-view, etc. No cleanup needed.
 * - **Inside an event handler:** schedule work to run after the action /
 *   transition triggered by the event has completed.
 *
 * Reactive reads inside the callback are *not* tracked — to react to
 * subsequent settles, register a new `onSettled` each time.
 *
 * The callback runs during the settle flush itself, which gives it the same
 * write semantics as every other effect-phase scope (the effect half of
 * `createEffect`, event handlers):
 *
 * - **Writes** are queued into the same flush's continuation — dependent memos
 *   and effects update before the flush returns — but reads inside the
 *   callback keep returning the settled (pre-write) values. A callback never
 *   observes its own unsettled write. Functional setters still compose:
 *   `set(v => v + 1)` twice increments twice.
 * - **`flush()` cannot be called** from inside the callback — the flush is
 *   already running (dev throws; production is a no-op). To force a drain
 *   after this settle, defer it: `queueMicrotask(() => flush())`.
 *
 * `onCleanup` is **not** allowed inside the callback — return a cleanup
 * function instead. The returned cleanup runs on owner disposal.
 *
 * A cleanup return is only honored when `onSettled` is called from an **owned**
 * scope (e.g. a component body). When it fires out of band from an *unowned*
 * scope — an event handler, a tracked effect, or another `onSettled` — there is
 * no owner lifecycle to bind a cleanup to; returning one is a dev-mode error
 * (and is dropped in production). Use the post-settle/event-handler forms below
 * for one-shot work, and keep setup-with-teardown in an owned scope.
 *
 * @example
 * ```tsx
 * // Component-level setup + teardown — replaces onMount + onCleanup.
 * // Subscribe to an external source on mount, unsubscribe on dispose.
 * function useViewportWidth() {
 *   const [width, setWidth] = createSignal(window.innerWidth);
 *   onSettled(() => {
 *     const onResize = () => setWidth(window.innerWidth);
 *     window.addEventListener("resize", onResize);
 *     return () => window.removeEventListener("resize", onResize);
 *   });
 *   return width;
 * }
 * ```
 *
 * @example
 * ```tsx
 * // Post-settle "ready" hook — no cleanup needed.
 * function Dashboard() {
 *   const data = createMemo(async () => fetchData());
 *
 *   onSettled(() => {
 *     analytics.track("dashboard.ready");
 *   });
 *
 *   return <Loading fallback={<Spinner />}><pre>{data()}</pre></Loading>;
 * }
 * ```
 *
 * @example
 * ```tsx
 * // Event-handler — runs after the action settles.
 * function SaveButton() {
 *   const save = action(function* () {
 *     yield api.save();
 *   });
 *
 *   const handleClick = () => {
 *     save();
 *     onSettled(() => toast("Saved!"));
 *   };
 *
 *   return <button onClick={handleClick}>Save</button>;
 * }
 * ```
 *
 * @param callback Function to run; may return a cleanup function that fires
 *   on owner disposal
 */ function onSettled(e) {
    const t = getOwner();
    t && !(t.l & CONFIG_CHILDREN_FORBIDDEN) ? trackedEffect(() => untrack(e), undefined) : globalQueue.enqueue(EFFECT_USER, function fire() {
        // Settled means derived. A settle that reverts optimism (or replays
        // gated reads) only enqueues the affected subscribers; the pass after
        // the commit re-derives them. Fired in the commit pass, the callback
        // read the optimistic source already reverted beside a sync memo of it
        // still holding the optimistic value — reads do not pull (#3411). Fall
        // to the next pass while the heap has work; `run` swapped the queue,
        // so this lands there, and `enqueue` keeps the drain alive.
        if (dirtyQueue.Et >= dirtyQueue.Fe) return globalQueue.enqueue(EFFECT_USER, fire);
        // Unowned, out-of-band fire (no owner, or a children-forbidden one this
        // one-shot must not bind to): a returned cleanup has no lifecycle to
        // attach to. Reject it in dev; in production the return is simply
        // dropped — never bound to an unrelated owner or run eagerly.
                e();
    });
}

function mapArray(t, e, i) {
    const s = typeof i?.keyed === "function" ? i.keyed : undefined;
    const n = e.length > 1;
    const r = e;
    const o = {
        H: createOwner(),
        it: 0,
        st: t,
        ot: [],
        ft: r,
        ht: [],
        ln: [],
        Xe: s,
        ct: s || i?.keyed === false ? [] : undefined,
        lt: n && i?.keyed !== false ? [] : undefined,
        ut: i?.keyed === false,
        L: i?.fallback
    };
    const h = computed(updateKeyedMap.bind(o), undefined);
    h.l &= ~CONFIG_AUTO_DISPOSE;
    return accessor(h);
}

const pureOptions = {
    ownedWrite: true
};

function trySmallMove(t, e, i, s) {
    const n = t.ot;
    const r = t.it - 1;
    const o = [];
    const h = [];
    const f = [];
 // flat triples: oldStart, newStart, length
        let c = 256;
    let a = s;
    let u = s;
    while (a <= r && u <= i - 1) {
        const t = n[a];
        const s = e[u];
        if (t === s) {
            const t = a;
            do {
                u++;
            } while (++a <= r && u < i && n[a] === e[u]);
            f.push(t, u - a + t, a - t);
            continue;
        }
        // Bounded realignment lookahead, shorter distance wins.
                let l = -1;
        let w = Math.min(32 - o.length, r - a, c);
        for (let t = 1; t <= w; t++) {
            if (n[a + t] === s) {
                l = t;
                break;
            }
        }
        c -= l === -1 ? w : l;
        let d = -1;
        w = Math.min(32 - h.length, i - 1 - u, c);
        for (let i = 1; i <= w; i++) {
            if (e[u + i] === t) {
                d = i;
                break;
            }
        }
        c -= d === -1 ? w : d;
        if (l !== -1 && (d === -1 || l <= d)) {
            while (l-- > 0) o.push(a++);
            continue;
        }
        if (d !== -1) {
            while (d-- > 0) h.push(u++);
            continue;
        }
        if (c <= 0 || o.length === 32 || h.length === 32) return false;
        o.push(a++);
        h.push(u++);
    }
    for (;a <= r; a++) {
        if (o.length === 32) return false;
        o.push(a);
    }
    for (;u <= i - 1; u++) {
        if (h.length === 32) return false;
        h.push(u);
    }
    return commitSmallMove(t, e, i, s, o, h, f);
}

/** PHASE 2 of the small-move path, in its OWN function so that a pass which
 * only SCANS and bails (a full replace: the first structural pass of a page,
 * typically) compiles nothing but the scan — V8 parses and compiles lazily
 * per function, and cold `replace` measured +0.5 ms with both phases in one
 * body. Pairs displaced sources with destinations (an unmatched destination
 * is a replacement/insertion → general path), then commits: slice() the live
 * arrays, copy shifted runs, patch displaced pairs, dispose leftovers. */ function commitSmallMove(t, e, i, s, n, r, o) {
    const h = t.ot;
    let f;
    let c;
    let a;
    if (r.length !== 0) {
        a = new Array(n.length);
        for (c = 0; c < r.length; c++) {
            let t = -1;
            for (f = 0; f < n.length; f++) {
                if (!a[f] && h[n[f]] === e[r[c]]) {
                    t = f;
                    break;
                }
            }
            if (t === -1) return false;
            a[t] = true;
            r[c] = r[c] << 6 | t;
 // pack pairing (found < 32)
                }
    }
    // DUPLICATES: the general path pairs equal identities by OCCURRENCE ORDER
    // (the chained index map). Displaced↔displaced pairing above is ascending
    // on both sides, so it agrees; but an aligned run was matched by POSITION,
    // and if a displaced identity also occurs inside a run the two algorithms
    // can hand different occurrences different owners (row-local state moves;
    // a shrink could dispose the wrong one). Decline that case — general path.
    // Every displaced identity is a `srcPos` item; any other one in the window sits in a run.
        for (f = 0; f < n.length; f++) {
        const t = h[n[f]];
        // `indexOf` skips holes, which the scan above read as `undefined` rows.
                if (t === undefined) return false;
        for (c = s - 1; (c = h.indexOf(t, c + 1)) !== -1; ) if (!n.includes(c)) return false;
    }
    const u = t.ht;
    const l = t.ln;
    const w = u.slice(0, i);
    const d = l.slice(0, i);
    for (let t = 0; t < o.length; t += 3) {
        const e = o[t];
        const i = o[t + 1];
        if (e !== i) {
            for (let s = 0; s < o[t + 2]; s++) {
                w[i + s] = u[e + s];
                d[i + s] = l[e + s];
            }
        }
    }
    for (c = 0; c < r.length; c++) {
        const t = r[c] >> 6;
        const e = n[r[c] & 63];
        w[t] = u[e];
        d[t] = l[e];
    }
    t.ht = w;
    t.ln = d;
    t.it = i;
    t.ot = e;
    // Dispose unmatched sources LAST (general-path ordering).
        for (f = 0; f < n.length; f++) {
        if (a === undefined || !a[f]) l[n[f]].dispose();
    }
    return true;
}

/** Stage a PURE REMOVAL without the key map: when the new window is the old
 * window with items dropped, in order (one-item removals, every-nth, the
 * table filters), a two-pointer walk lands every survivor in the window
 * stage with one key call per item and returns the leavers; a shape that is
 * not an ordered subsequence returns null with the node stage cleared, and
 * the map path below starts from scratch (it rewrites every window slot of
 * `temp` / `rows` / `indexes`, so only `tempNodes`' `!== undefined` probe
 * needs the reset). The stage arrays are scratch — nothing live is touched. */ function stageRemoval(t, e, i, s, n, r, o, h, f) {
    const c = t.Xe;
    const a = t.ot;
    const u = t.ln;
    const l = [];
    let w = i;
    for (let d = i; d <= n; w++, d++) {
        const n = c ? c(e[d]) : e[d];
        while (w <= s && (c ? c(a[w]) : a[w]) !== n) l.push(u[w++]);
        if (w > s) {
            o.fill(undefined);
            return null;
        }
        r[d] = t.ht[w];
        o[d - i] = u[w];
        if (h) h[d - i] = t.ct[w];
        if (f) f[d - i] = t.lt[w];
    }
    for (;w <= s; w++) l.push(u[w]);
    return l;
}

/** Land a staged window into the live bookkeeping arrays in place: shift the
 * suffix by `dif` (a loop walked from the side that never overwrites an
 * unread slot), take the window from the stage, write survivors' row and
 * index signals. Its own function so the general path's body stays under
 * the JIT's optimization budget — the inlined commit measured ~10% slower on
 * full-window reorders (the small-move note has the same finding). */ function commitWindow(t, e, i, s, n, r, o, h, f) {
    const c = t.ln;
    const a = t.ct;
    const u = t.lt;
    const l = t.it;
    const w = i - l;
    let d, p;
    if (w > 0) {
        // Grow first: a store past the end from the top is a third slower than
        // filling a pre-sized tail (measured on 1k refs, 2026-10-15).
        c.length = i;
        if (a) a.length = i;
        if (u) u.length = i;
        for (d = l - 1, p = i - 1; d > n; d--, p--) {
            c[p] = c[d];
            if (a) a[p] = a[d];
            if (u) u[p] = u[d];
        }
    } else if (w < 0) {
        for (d = n + 1, p = r + 1; d < l; d++, p++) {
            c[p] = c[d];
            if (a) a[p] = a[d];
            if (u) u[p] = u[d];
        }
        c.length = i;
        if (a) a.length = i;
        if (u) u.length = i;
    }
    for (p = s; p <= r; p++) {
        c[p] = o[p - s];
        if (a) writeRow(a[p] = h[p - s], e[p]);
        if (u) setSignal(u[p] = f[p - s], p);
    }
    for (p = r + 1; p < i; p++) {
        if (a) writeRow(a[p], e[p]);
        if (u && w !== 0) setSignal(u[p], p);
    }
}

// Checks the row itself, not `_items`: an aborted pass can leave a row written or staged.
const writeRow = (t, e) => t.le === e && t.ue === NOT_PENDING || setSignal(t, e);

function updateKeyedMap() {
    // Untracked reads inside the internal owner resolve via _parentComputed:
    // routed through the node, a store-proxy lookup sees pending writes (not a
    // stale _value) and an async read in a row callback registers the node as
    // the flight's reader (pending tracking + post-settle retry) instead of
    // vanishing. Set per pass: the first pass runs inside `computed()`, before
    // the node exists to the caller.
    this.H.Ke = getOwner();
    let t = this.st() || [];
    t[$TRACK];
 // top level tracking (a store array's container node)
        const e = t.length;
    runWithOwner(this.H, updateKeyedRows.bind(this, t, e));
    return this.ht;
}

// Not a per-call closure: V8 drops a dead closure's optimized code at each major GC.
function updateKeyedRows(t, e) {
    // The next pass's `_items`, taken first: a store list answers each read of a slot through a trap.
    const i = t.slice(0);
    let s, n, 
    // The stage slot a mapper writes its row/index signal into: `j` on the
    // create-all path, `j - start` on the general path, whose stage arrays
    // are sized to the changed WINDOW, not the list.
    r, o, h, 
    // Mappers write freshly-created row/index signals into the STAGE
    // arrays (`rows`/`indexes`), never into `this._rows`/`this._indexes`.
    f = this.ct ? this.ut ? () => {
        o[r] = signal(i[n], pureOptions);
        return this.ft(accessor(o[r]), n);
    } : () => {
        o[r] = signal(i[n], pureOptions);
        h && (h[r] = signal(n, pureOptions));
        return this.ft(accessor(o[r]), h ? accessor(h[r]) : undefined);
    } : this.lt ? () => {
        const t = i[n];
        h[r] = signal(n, pureOptions);
        return this.ft(t, accessor(h[r]));
    } : () => {
        const t = i[n];
        return this.ft(t);
    };
    // fast path for empty arrays
        if (e === 0) {
        if (this.it !== 0) {
            this.H.dispose(false);
            this.ln = [];
            this.ot = [];
            this.ht = [];
            this.it = 0;
            this.ct && (this.ct = []);
            this.lt && (this.lt = []);
        }
        if (this.L && !this.ht.length) {
            // an aborted fallback attempt leaves an owner without a mapping;
            // dispose it before re-creating
            this.ln[0]?.dispose();
            this.ht[0] = runWithOwner(this.ln[0] = createOwner(), this.L);
        }
    }
    // fast path for new create
     else if (this.it === 0) {
        const t = new Array(e);
        const c = new Array(e);
        o = this.ct && new Array(e);
        h = this.lt && new Array(e);
        try {
            for (n = 0; n < e; n++) {
                r = n;
                t[n] = runWithOwner(c[n] = createOwner(), f);
            }
        } catch (t) {
            for (s = 0; s <= n; s++) c[s]?.dispose();
            throw t;
        }
        // commit
                if (this.ln[0]) this.ln[0].dispose();
 // previous fallback
                this.ht = t;
        this.ln = c;
        o && (this.ct = o);
        h && (this.lt = h);
        this.ot = i;
        this.it = e;
    } else {
        let t, c, a, u, l, w, d, p, m;
        // The pass's write to a per-slot signal (a row accessor in index mode,
        // an index accessor in keyed mode). The list's frame lives in these
        // writes as much as in the computed's result, so under a LANE pass they
        // are the lane's frame too (F1): a plain `setSignal` staged them into
        // the action's transaction and the row readers were served the
        // committed value until the action landed — `<For>` without `keyed`
        // showed the pre-action list for the whole action while the keyed modes
        // showed the optimistic one. The engine publishes the write as a
        // derived override on the slot (lanes stage, A17) and lands or
        // supersedes it when a plain pass later writes a slot still carrying
        // one (A18) — `landOnOverride`'s slot arm. Decided once per pass, not
        // per slot: a lane pass marks the map (`_laneSlots`: its slots may
        // carry overrides), a marked map routes every slot write through the
        // engine while any lane is live — a slot's override resolves with its
        // lane's transaction, or with the batch for an orphan lane
        // (resolveOptimisticNodes, then cleanupCompletedLanes, both before the
        // completion wakes any recompute), so a pass that finds no lane live
        // knows the slots are clean and drops the mark — and an unmarked map
        // takes `writeRow` directly. The engine is installed whenever a lane
        // is active.
        // CARVE 2: the lane-slot arm (`_landOnOverride`, F1) went with the engine.
        // skip common prefix
                for (t = 0, c = Math.min(this.it, e); t < c && (this.ot[t] === i[t] || this.ct && compare(this.Xe, this.ot[t], i[t])); t++) {
            if (this.ct) writeRow(this.ct[t], i[t]);
        }
        // skip common suffix — counted only; retained entries land in one pass
        // at commit instead of being staged and copied twice
                for (c = this.it - 1, a = e - 1; c >= t && a >= t && (this.ot[c] === i[a] || this.ct && compare(this.Xe, this.ot[c], i[a])); c--, 
        a--) ;
        // no structural change (every position matched in place at equal
        // length — the common post-reconcile shape): keep the same mapped
        // array identity so downstream consumers don't re-run at all
                if (t === e && this.it === e) {
            this.ot = i;
            return;
        }
        // SMALL-MOVE FAST PATH: extracted to its own function — inlining it
        // here bloats updateKeyedMap past the JIT's optimization budget and
        // deoptimizes the GENERAL path (measured 2x on reverse). Gated to
        // LARGE trimmed windows: when the trims already shrank the window
        // (plain removals, tail edits), the general path is window-
        // proportional and cheap — the fast path would only re-walk what the
        // trims proved.
                if (e <= this.it && c - t > 64 && this.ct === undefined && this.lt === undefined) {
            // PROBE before the scan: a small move keeps a mid-window item within
            // ±32 of its old position; a REPLACE (all fresh items — the shape
            // every page's first structural pass usually is) has it nowhere.
            // ~65 compares, no allocation, and the scan function is never
            // compiled for a replace (its cold first-call compile was the cost).
            const s = t + (a - t >> 1);
            const n = i[s];
            const r = Math.min(c, s + 32);
            let o = Math.max(t, s - 32);
            while (o <= r && this.ot[o] !== n) o++;
            if (o <= r && trySmallMove(this, i, e, t)) return;
        }
        const _ = e - this.it;
        // WINDOW-SIZED STAGING, IN-PLACE COMMIT (2026-10-15). The strong-abort
        // contract (#2903) only needs the pass to touch nothing live before
        // every mapper has succeeded; it never needed four fresh newLen-sized
        // arrays. Only the changed window [start, newEnd] is staged — the
        // prefix and suffix are, by construction, the rows that did not move
        // relative to each other — and at commit the bookkeeping arrays
        // (`_nodes`, `_rows`, `_indexes`) take the window in place with the
        // suffix shifted by a plain loop (`copyWithin` is a generic
        // per-element builtin in V8 — 30× slower than the loop on 1k refs,
        // measured 2026-10-15). `_mappings` alone is
        // rebuilt: its fresh identity is the change signal downstream relies
        // on. A one-row edit on a 500-row list used to allocate ~20 KB of
        // staging plus a position-sized chain array per commit (uibench's
        // one-item tree ops at 4–6× Octane, jfb-reorder `removefirst` at
        // 2.5×); now it stages one slot.
                const y = a - t + 1;
        const A = new Array(e);
        const g = new Array(y);
        o = this.ct ? new Array(y) : undefined;
        h = this.lt ? new Array(y) : undefined;
        // A shrinking pass is tried as a pure removal first (stageRemoval: no
        // key map, one key call per item); anything else takes the map path.
                const R = _ < 0 ? stageRemoval(this, i, t, c, a, A, g, o, h) : null;
        if (R !== null) {
            // (The list-churn census below wants removals AND creations in one
            // pass; a pure removal has none, so no item ledger is kept here.)
            if (R.length !== 0) p = R;
        } else {
            // 0) prepare a map of all indices in the changed window of newItems,
            // scanning backwards so we encounter them in natural order
            w = new Map;
            d = new Array(y);
            for (n = a; n >= t; n--) {
                u = i[n];
                l = this.Xe ? this.Xe(u) : u;
                s = w.get(l);
                d[n - t] = s === undefined ? -1 : s;
                w.set(l, n);
            }
            // 1) step through the old changed window and see if items can be found
            // in the new set; if so, stage them at their new positions; if not,
            // queue them for disposal at commit
                        for (s = t; s <= c; s++) {
                u = this.ot[s];
                l = this.Xe ? this.Xe(u) : u;
                n = w.get(l);
                if (n !== undefined && n !== -1) {
                    A[n] = this.ht[s];
                    g[n - t] = this.ln[s];
                    o && (o[n - t] = this.ct[s]);
                    h && (h[n - t] = this.lt[s]);
                    n = d[n - t];
                    w.set(l, n);
                } else {
                    (p ??= []).push(this.ln[s]);
                }
            }
            // 2) create new rows into the window stage; an abort disposes only these
                        try {
                for (n = t; n <= a; n++) {
                    if (g[n - t] !== undefined) continue;
                    (m ??= []).push(g[n - t] = createOwner());
                    if (false && attrHooks !== null) ;
                    r = n - t;
                    A[n] = runWithOwner(g[n - t], f);
                }
            } catch (t) {
                if (m) for (s = 0; s < m.length; s++) m[s].dispose();
                throw t;
            }
        }
        // 3) commit: the retained prefix and suffix land in the fresh mapped
        // array; the bookkeeping arrays take the staged window IN PLACE (own
        // function: kept out of this body on purpose, see commitWindow); then
        // the exited rows dispose
                for (s = 0; s < t; s++) A[s] = this.ht[s];
        for (n = a + 1; n < e; n++) A[n] = this.ht[n - _];
        commitWindow(this, i, e, t, c, a, g, o, h);
        this.ht = A;
        this.it = e;
        this.ot = i;
        if (p) for (s = 0; s < p.length; s++) p[s].dispose();
    }
}

function compare(t, e, i) {
    return t ? t(e) === t(i) : true;
}

// CARVE 4: `flatten` lived in boundaries.ts but is the general children
// resolver the renderers (`web`, `universal`, `solid`'s `children()`) walk
// through — not a boundary feature. Moved verbatim so the boundary carve
// measures boundaries alone.
/**
 * Resolves nested accessors and arrays in a children tree to their rendered
 * values. See the `children()` helper in solid-js for the memoized form.
 */
function flatten(r, t) {
    if (typeof r === "function" && !r.length) {
        if (t?.doNotUnwrap) return r;
        do {
            r = r();
        } while (typeof r === "function" && !r.length);
    }
    if (t?.skipNonRendered && (r == null || r === true || r === false || r === "")) return;
    if (Array.isArray(r)) {
        let e = [];
        if (flattenArray(r, e, t)) {
            return () => {
                let r = [];
                flattenArray(e, r, {
                    ...t,
                    doNotUnwrap: false
                });
                return r;
            };
        }
        return e;
    }
    return r;
}

function flattenArray(r, t = [], e) {
    let o = null;
    let f = false;
    for (let n = 0; n < r.length; n++) {
        try {
            let o = r[n];
            if (typeof o === "function" && !o.length) {
                if (e?.doNotUnwrap) {
                    t.push(o);
                    f = true;
                    continue;
                }
                do {
                    o = o();
                } while (typeof o === "function" && !o.length);
            }
            if (Array.isArray(o)) {
                // OR, don't overwrite: an accessor already pushed under doNotUnwrap
                // still needs the resolving wrapper even when a later sibling
                // fragment contains no functions (#3133).
                f = flattenArray(o, t, e) || f;
            } else if (e?.skipNonRendered && (o == null || o === true || o === false || o === "")) {
                // skip
            } else t.push(o);
        } catch (r) {
            if (!(r instanceof NotReadyError)) throw r;
            o = r;
        }
    }
    if (o) throw o;
    return f;
}

/** @internal What a source ENTRY is, decided once when the view is built
 * (`merge()` learns it while flattening; `omit()` from its argument) and
 * carried beside the entry — `MergeView.kinds[i]`, `OmitView.kind` — so no
 * read has to ask. Asking is the cost: any brand check on a Proxy is a trap
 * (`instanceof` is a `getPrototypeOf` trap, ~20 ns on a store — as much as
 * the read itself), and a merge over a store did two per read. */ const SOURCE_PLAIN = 0;

 // a plain object: own keys fixed, data is data
const SOURCE_OMIT = 1;

 // an `OmitView` record (only as a merge entry)
const SOURCE_PROXY = 2;

 // a store or foreign proxy: everything is a trap
const SOURCE_MEMO = 3;

 // a function source (merge's memo): swaps objects
const SOURCE_MERGE = 4;

 // a `MergeView` record (only as an omit's source)
const EMPTY = Object.freeze({});

// The object behind a LEAF entry (any kind but OMIT): a memo is read
// (tracked, as merge's own reads are) and a nullish result has no keys.
function leafOf(e, n) {
    return n === SOURCE_MEMO ? (e = e()) || EMPTY : e;
}

/** @internal The record behind an `omit()` proxy: `source` with `hidden`
 * keys removed. It is the proxy's TARGET, so the shared handler reads it as
 * plain fields — no per-instance closures — and it is what props consumers
 * walk directly (`merge`, `spread`, `ssrElement`): a view never materializes
 * a copy, and a consumer that knows the record never goes through its traps
 * (a `getOwnPropertyDescriptor` trap per key allocates a descriptor and a
 * getter, so enumerating a proxy costs more than the copy it was avoiding).
 * `hidden` is a key list or a predicate (`omit(props, k => k[0] === "$")`).
 *
 * An omit over a `merge()` holds the merge's RECORD (`MergeView`, kind
 * `SOURCE_MERGE`) — never its proxy, so no read hops through a trap — and is
 * one record however many leaves the merge has. A consumer walks it as ONE
 * filtered entry (`sourceKeys` / `sourceGet` recurse into the merge's
 * sources by function call), and a later `merge()` over it carries the
 * record as one entry instead of copying its leaves: on a component chain of
 * defaults + omit + spread (`merge(omit(merge(omit(props))))`) the layers
 * nest as records, each a few fields, where a flatten to leaf views built a
 * view and a combined key list per leaf per layer — the largest allocation
 * of a Kobalte-shaped render. A merge leaf may be merge's memo for a
 * function source; it is resolved on access. */ class OmitView {
    source;
    kind;
    hidden;
    /** see `MergeView.table` */
    table=0;
    /** see `tableOwnKeys` / `tableDescriptor` */
    keys=undefined;
    descs=undefined;
    constructor(e, 
    /** of `source` — PLAIN, PROXY (a store or a foreign proxy), MEMO, or
     * MERGE (a `MergeView` record); never OMIT, a view over a view folds
     * into one. */
    n, t) {
        this.source = e;
        this.kind = n;
        this.hidden = t;
    }
}

function isHidden(e, n) {
    const t = e.hidden;
    return typeof t === "function" ? t(n) : t.includes(n);
}

// The object a view filters (see `leafOf`).
function viewSource(e) {
    return leafOf(e.source, e.kind);
}

// The record behind a `$PROXY`-marked object that is one of OUR views, else
// undefined for a store or a foreign proxy. ONE read: the view traps answer
// `$RECORD` first thing and a store's `get` trap answers it `undefined` on
// its symbol fast path, so the question never reaches a store's generic
// read path (firewall gate, tracked key read), which is what an unknown
// symbol would take — and a foreign proxy forwards it to a target that has
// no such key. Asking `$TARGET` first and then each view kind was two to
// four trap hops per source at every `merge()`, `omit()` and `ssrElement`.
// Call only after `$PROXY in o` is known true.
function recordOf(e) {
    return e[$RECORD];
}

// A props SOURCE ENTRY is a plain object, a proxy (store, merge, omit — the
// last two are normally unwrapped first: `mergeView` / `omitView`), a memo,
// or an `OmitView` record, and travels with its kind. These three answer for
// an entry what `Object.keys` / `in` / `[]` answer for an object, so every
// consumer walks entries with one code path, an `OmitView` is filtered
// rather than materialized, and nothing is asked of a proxy but the read.
// Own keys of a leaf: a proxy answers through ONE `ownKeys` trap (a store's
// keeps the key set tracked; `Object.keys` on a proxy would add a descriptor
// trap per key); a plain object its enumerable string keys. What a memo
// holds is only known once read.
function leafKeys(e, n) {
    if (n === SOURCE_PLAIN) return Object.keys(e);
    if (n === SOURCE_PROXY || e[$PROXY] === e) {
        // A store's trap answers directly: the Proxy `ownKeys` invariant checks
        // cost twice the trap.
        const n = e[$THIN];
        return n?.p === e ? storeKeys(n) : Reflect.ownKeys(e);
    }
    return Object.keys(e);
}

/** @internal Own string keys of a source entry — every consumer skips
 * symbols itself. */ function sourceKeys(e, n) {
    if (n === SOURCE_OMIT) {
        if (e.kind === SOURCE_MERGE) return mergeKeysOf(e.source, false, e);
        const n = leafKeys(viewSource(e), e.kind);
        const t = [];
        for (let r = 0; r < n.length; r++) if (!isHidden(e, n[r])) t.push(n[r]);
        return t;
    }
    return leafKeys(leafOf(e, n), n);
}

/** @internal `key in entry`. */ function sourceHas(e, n, t) {
    if (n === SOURCE_OMIT) {
        if (isHidden(e, t)) return false;
        return e.kind === SOURCE_MERGE ? mergeHas(e.source, t) : t in viewSource(e);
    }
    return t in leafOf(e, n);
}

/** @internal `entry[key]` — the source's getter runs once, here. */ function sourceGet(e, n, t) {
    if (n === SOURCE_OMIT) {
        if (isHidden(e, t)) return undefined;
        return e.kind === SOURCE_MERGE ? mergeGet(e.source, t) : viewSource(e)[t];
    }
    return leafOf(e, n)[t];
}

// An entry whose own key set is fixed: a plain object, or a view over one —
// an omit of a plain object, or of a merge whose entries all are. Not a
// store (its key set is a tracked signal), not a merge memo source (it
// swaps whole objects), and not any proxy that declares itself with
// `$PROXY in s` — a frames slot proxy answers `has` for every key and lists
// none, so only the `in` walk is right for it.
function entryHasStaticKeys(e, n) {
    if (n === SOURCE_PLAIN) return true;
    if (n !== SOURCE_OMIT) return false;
    if (e.kind === SOURCE_PLAIN) return true;
    return e.kind === SOURCE_MERGE && mergeHasStaticKeys(e.source);
}

function mergeHasStaticKeys(e) {
    const n = e.sources, t = e.kinds;
    for (let e = 0; e < n.length; e++) if (!entryHasStaticKeys(n[e], t[e])) return false;
    return true;
}

/** @internal Whether the own key set of a props object cannot change
 * reactively: a plain object, or a merge/omit view over plain objects only.
 * A consumer may then decide from `Object.getOwnPropertyDescriptor` once —
 * "no `children` key" or "a data `children`" holds for the object's lifetime,
 * so no tracking scope is needed for it (#3388). For a store, or a view with
 * a store or memo leaf, keys can appear later and the reactive path is the
 * only correct one. */ function hasStaticKeys(e) {
    if (!($PROXY in e)) return true;
    const n = recordOf(e);
    if (n instanceof MergeView) return mergeHasStaticKeys(n);
    return n !== undefined && entryHasStaticKeys(n, SOURCE_OMIT);
}

// The target of a merge() proxy: the flattened sources, read by one shared
// handler — like OmitView, no per-instance closures. `sources` is what
// `mergeSources` answers.
/** @internal */ class MergeView {
    sources;
    kinds;
    /** key → the plain leaf that owns it (later sources win), built by an
     * enumeration or once the reads have paid for it (see `resolvedTable`)
     * when every leaf has static keys; `null` when one doesn't. Until then
     * the slot counts the per-key trap reads so far. One slot rather than a
     * counter field of its own: a view is built per source per component
     * layer, and each field initializer is a measurable share of a
     * constructor that small in the lower JIT tiers. */
    table=0;
    /** see `tableOwnKeys` / `tableDescriptor` */
    keys=undefined;
    descs=undefined;
    constructor(e, 
    /** `kinds[i]` is what `sources[i]` is (see `SourceKind`). */
    n) {
        this.sources = e;
        this.kinds = n;
    }
}

/** @internal The record behind a merge() or omit() proxy — a `MergeView`
 * (flattened `sources` with their `kinds`) or an `OmitView` — or undefined
 * for anything else (a plain object, a store, a foreign proxy). Two fast
 * traps on a proxy (`has`, then `$RECORD`), none on a plain object. */ function viewOf(e) {
    return e && $PROXY in e ? e[$RECORD] : undefined;
}

/** @internal The resolved key table of a merge/omit view — every own key of
 * the view mapped to the plain object that owns it, in merged order (a key
 * at the position of the last source that carries it, see `tableSet`) — or
 * undefined when it has none: a leaf is a store or a memo source, whose
 * keys can change, or the object is not a view at all.
 *
 * This is the flat object the eager copy used to build, made lazily and
 * without copying: one pass over the leaves' own keys, then every
 * `get`/`has`/descriptor is one lookup plus one read of the owning leaf, and
 * a consumer (`spread` rerunning its effect) walks the table instead of
 * re-deriving shadowing from the leaves each time. Own keys only, as the
 * copy's were: a plain source's key set is fixed once merged (keys added to
 * it later are not seen — the copy didn't see them either).
 *
 * It is built by an ENUMERATION — the `ownKeys` trap, or a consumer asking
 * for it here — or once per-key reads have paid for it (`READS_FOR_TABLE`),
 * not on the first read. A per-key read has a direct answer (a walk of the
 * sources, last to first, one `in` each) whose cost is the source count,
 * while the table's is every key of every leaf, so the walk wins until a
 * view has been read about as many times as it has keys. On the server it
 * never is: a component reads its props a few times, the element enumerates
 * them once through its own source walk, and the view is gone — building on
 * first read there cost a component chain a table per layer (profiled on
 * the Kobalte-shaped chain: a third of SSR time in the table code and its
 * garbage). On the
 * client a view read on every reactive rerun crosses the threshold in its
 * first few updates and is one lookup per read from then on, as before.
 * Once built — by a `spread`, `Object.keys`, `{...props}`, or the count —
 * every trap uses it. */ function resolvedTable(e) {
    if (!e || !($PROXY in e)) return undefined;
    const n = recordOf(e);
    if (n instanceof OmitView) return omitTable(n);
    return n === undefined ? undefined : mergeTable(n);
}

function mergeTable(e) {
    let n = e.table;
    if (typeof n !== "object") {
        // a read count: not decided yet
        const t = e.sources, r = e.kinds;
        for (let n = 0; n < t.length; n++) {
            if (!entryHasStaticKeys(t[n], r[n])) {
                e.table = null;
                return undefined;
            }
        }
        n = new Map;
        collectTable$1(n, e, undefined);
        e.table = n;
    }
    return n === null ? undefined : n;
}

// One pass over a merge record's leaves into `table`, through the nested
// omit-over-merge entries — the filters enclosing the current leaf are the
// `filters` stack — so a component chain builds ONE table at the view that
// asked, not one per layer. A key an entry hides that an EARLIER entry owned
// must stay: a filter applies to its own entry's contribution, not to the
// merge, which is exactly what the stack expresses. Every entry has static
// keys (the caller checked), so a leaf's own keys are the truth.
function collectTable$1(e, n, t) {
    const r = n.sources, i = n.kinds;
    for (let n = 0; n < r.length; n++) {
        const f = r[n];
        if (i[n] === SOURCE_OMIT) {
            if (f.kind === SOURCE_MERGE) {
                if (t === undefined) t = [ f ]; else t.push(f);
                collectTable$1(e, f.source, t);
                t.pop();
                continue;
            }
            const n = f.source;
            const r = Reflect.ownKeys(n);
            for (let i = 0; i < r.length; i++) {
                const u = r[i];
                if (!isHidden(f, u) && !hiddenByAny(t, u)) tableSet(e, u, n);
            }
        } else {
            const n = Reflect.ownKeys(f);
            for (let r = 0; r < n.length; r++) {
                const i = n[r];
                if (!hiddenByAny(t, i)) tableSet(e, i, f);
            }
        }
    }
}

function hiddenByAny(e, n) {
    if (e !== undefined) for (let t = e.length - 1; t >= 0; t--) if (isHidden(e[t], n)) return true;
    return false;
}

// Key order is the merged one — every key at the position of the LAST source
// that carries it — the order `ssrElement`'s array form serializes in and the
// eager copy enumerated in, so a spread through a view and a spread over the
// sources emit the same attribute order.
function tableSet(e, n, t) {
    if (e.has(n)) e.delete(n);
    e.set(n, t);
}

// An omit view's table: its source's (a merge's table, or a plain object's
// own keys) minus the hidden keys. Cached on the record.
function omitTable(e) {
    let n = e.table;
    if (typeof n !== "object") {
        const t = e.source;
        if (e.kind === SOURCE_MERGE) {
            // One pass over the merge's leaves with this filter on the stack —
            // the merge record builds no table of its own for it.
            if (!mergeHasStaticKeys(t)) {
                e.table = null;
                return undefined;
            }
            n = new Map;
            collectTable$1(n, t, [ e ]);
        } else if (e.kind === SOURCE_PLAIN) {
            n = new Map;
            const r = Reflect.ownKeys(t);
            for (let i = 0; i < r.length; i++) {
                const f = r[i];
                if (!isHidden(e, f)) n.set(f, t);
            }
        } else {
            // a store or a memo: keys can change, no table
            e.table = null;
            return undefined;
        }
        e.table = n;
    }
    return n === null ? undefined : n;
}

// The table a record HAS — built already by an enumeration or a trap's read
// count — or undefined. What a nested walk asks: a record reached through an
// outer view's entry counts no reads of its own (the outer view decides for
// the whole tree, and its table build then builds the inner ones), so the
// inner merges of a component chain build nothing on the server where the
// leaves are read a few times each.
function tableOf(e) {
    const n = e.table;
    return typeof n === "object" && n !== null ? n : undefined;
}

// "no entry has the key" — distinct from an entry that holds `undefined`.
const MISSING = Symbol();

// The read: the value of the last entry that has the key, or MISSING. ONE
// walk — a nested omit-over-merge entry answers presence and value together,
// so a chain of layers is walked once per read, not once per layer per
// level.
function mergeLookup(e, n) {
    const t = tableOf(e);
    if (t !== undefined) {
        const e = t.get(n);
        return e === undefined ? MISSING : e[n];
    }
    const r = e.sources, i = e.kinds;
    for (let e = r.length - 1; e >= 0; e--) {
        const t = i[e];
        // The common leaf first, read in place: a component's props view is a
        // few plain objects, read once per key on the server.
                if (t === SOURCE_PLAIN) {
            const t = r[e];
            if (n in t) return t[n];
            continue;
        }
        if (t === SOURCE_OMIT) {
            const t = r[e];
            if (isHidden(t, n)) continue;
            if (t.kind === SOURCE_MERGE) {
                const e = mergeLookup(t.source, n);
                if (e !== MISSING) return e;
                continue;
            }
            const i = viewSource(t);
            if (n in i) return i[n];
        } else {
            const i = leafOf(r[e], t);
            if (n in i) return i[n];
        }
    }
    return MISSING;
}

function mergeGet(e, n) {
    const t = mergeLookup(e, n);
    return t === MISSING ? undefined : t;
}

// `key in merge`, on the record.
function mergeHas(e, n) {
    const t = tableOf(e);
    if (t !== undefined) return t.has(n);
    const r = e.sources, i = e.kinds;
    for (let e = r.length - 1; e >= 0; e--) if (sourceHas(r[e], i[e], n)) return true;
    return false;
}

// Own keys of a merge record in merged order — every key at the position
// of the LAST entry that carries it, the order the table keeps and
// `ssrElement` serializes in. `enumerable` selects the user-facing set
// (`Object.keys`, #2769) over every own string key (a consumer's walk);
// `filter` is the omit this record is read through, applied as the keys
// are gathered so an omit over a merge builds ONE list per layer. A list
// with `indexOf` rather than a Set: a props object has a dozen keys, and a
// Set's hash store was 2 KB per row on the Kobalte-shaped chain.
function mergeKeysOf(e, n, t) {
    const r = [];
    collectKeys(e, t === undefined ? undefined : [ t ], n, r, null);
    return r;
}

// One pass over a merge record's leaves — through its nested omit-over-merge
// entries, `filters` the omits enclosing the current leaf (see
// `collectTable`) — appending each leaf's keys to `keys` in merged order
// (a key already listed moves to the end: later wins) and, when `owners` is
// given, the object that owns the key at the same index. A consumer that
// reads every key once (`ssrElement`) then reads `owners[i][keys[i]]`: no
// `in` walk per key, no table. A memo leaf is resolved once here.
function collectKeys(e, n, t, r, i) {
    const f = e.sources, u = e.kinds;
    for (let e = 0; e < f.length; e++) {
        let o = f[e], c = u[e];
        let s;
        if (c === SOURCE_OMIT) {
            if (o.kind === SOURCE_MERGE) {
                if (n === undefined) n = [ o ]; else n.push(o);
                collectKeys(o.source, n, t, r, i);
                n.pop();
                continue;
            }
            s = o;
            c = o.kind;
            o = o.source;
        }
        o = leafOf(o, c);
        const d = leafKeys(o, c);
        for (let e = 0; e < d.length; e++) {
            const t = d[e];
            if (s !== undefined && isHidden(s, t)) continue;
            if (hiddenByAny(n, t)) continue;
            addKey(r, i, t);
        }
    }
}

// Append `key` owned by `owner`, moving an earlier listing to the end: later
// wins, and the position is the last owner's (the merged order).
function addKey(e, n, t, r) {
    const i = e.indexOf(t);
    if (i !== -1) {
        e.splice(i, 1);
    }
    e.push(t);
}

function createContext(defaultValue, options) {
  const id = Symbol("");
  function provider(props) {
    const value = props.value;
    const c = createMemo$1(p => (p || setContext(provider, value), props.children), {
      lazy: true
    });
    return createMemo$1(p => (p || setContext(provider, value), flatten(c())), {
      lazy: true,
      sync: true
    });
  }
  provider.id = id;
  provider.defaultValue = defaultValue;
  return provider;
}
function useContext(context) {
  return getContext(context);
}
const createMemo = (...args) => {
  return (createMemo$1)(...args);
};
let createSignal = createSignal$1;
let createRoot = createRoot$1;
let createRenderEffect = createRenderEffect$1;

function createComponent(Comp, props, name, loc) {
  return untrack(() => Comp(props || {}));
}

const narrowedError = name => {
  throw `Stale read from <${name}>.`;
};
function For(props) {
  const options = "fallback" in props ? {
    keyed: props.keyed,
    fallback: () => props.fallback
  } : {
    keyed: props.keyed
  };
  return mapArray(() => props.each, props.children, options);
}
function Show(props) {
  const keyed = props.keyed;
  const conditionValue = createMemo$1(() => props.when, undefined);
  const condition = keyed ? conditionValue : createMemo$1(conditionValue, {
    equals: (a, b) => !a === !b,
    sync: true
  });
  let shown;
  return createMemo$1(() => {
    const c = condition(),
      run = shown = {};
    if (c) {
      const child = props.children;
      const fn = typeof child === "function" && child.length > 0;
      return fn ? keyed ? untrack(() => child(c)) : untrack(() => child(() => {
        verdict && shown === run || condition() || narrowedError("Show");
        return conditionValue();
      })) : child;
    }
    return props.fallback;
  }, {
    sync: true
  });
}
const DEV = undefined;

const heldRead = heldRead$1;

const DOMWithState = {
  INPUT: {
    value: 1,
    defaultValue: 2,
    checked: 1,
    defaultChecked: 2
  },
  SELECT: {
    value: 1
  },
  OPTION: {
    value: 1,
    selected: 1,
    defaultSelected: 2
  },
  TEXTAREA: {
    value: 1,
    defaultValue: 2
  },
  VIDEO: {
    muted: 1,
    defaultMuted: 2
  },
  AUDIO: {
    muted: 1,
    defaultMuted: 2
  }
};
const ChildProperties = /*#__PURE__*/new Set(["innerHTML", "textContent", "innerText", "children"]);
const $$SLOT = /*#__PURE__*/Symbol("slot");
const $$INDEX = /*#__PURE__*/Symbol("index");
const DelegatedEvents = /*#__PURE__*/new Set(["beforeinput", "click", "dblclick", "contextmenu", "focusin", "focusout", "input", "keydown", "keyup", "mousedown", "mousemove", "mouseout", "mouseover", "mouseup", "pointerdown", "pointermove", "pointerout", "pointerover", "pointerup", "touchend", "touchmove", "touchstart"]);
const SVGElements = /*#__PURE__*/new Set([
"altGlyph", "altGlyphDef", "altGlyphItem", "animate", "animateColor", "animateMotion", "animateTransform", "circle", "clipPath", "color-profile", "cursor", "defs", "desc", "ellipse", "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite", "feConvolveMatrix", "feDiffuseLighting", "feDisplacementMap", "feDistantLight", "feDropShadow", "feFlood", "feFuncA", "feFuncB", "feFuncG", "feFuncR", "feGaussianBlur", "feImage", "feMerge", "feMergeNode", "feMorphology", "feOffset", "fePointLight", "feSpecularLighting", "feSpotLight", "feTile", "feTurbulence", "filter", "font", "font-face", "font-face-format", "font-face-name", "font-face-src", "font-face-uri", "foreignObject", "g", "glyph", "glyphRef", "hkern", "image", "line", "linearGradient", "marker", "mask", "metadata", "missing-glyph", "mpath", "path", "pattern", "polygon", "polyline", "radialGradient", "rect",
"set", "stop",
"svg", "switch", "symbol", "text", "textPath",
"tref", "tspan", "use", "view", "vkern"]);
const MathMLElements = /*#__PURE__*/new Set(["annotation", "annotation-xml", "maction", "math", "menclose", "merror", "mfenced", "mfrac", "mi", "mmultiscripts", "mn", "mo", "mover", "mpadded", "mphantom", "mprescripts", "mroot", "mrow", "ms", "mspace", "msqrt", "mstyle", "msub", "msubsup", "msup", "mtable", "mtd", "mtext", "mtr", "munder", "munderover", "semantics"]);
const Namespaces = {
  svg: "http://www.w3.org/2000/svg",
  mathml: "http://www.w3.org/1998/Math/MathML",
  xlink: "http://www.w3.org/1999/xlink",
  xml: "http://www.w3.org/XML/1998/namespace"
};

const transparentOptions = {
  transparent: true,
  sync: true
};
const syncOptions = {
  sync: true
};
function effect(fn, effectFn, options) {
  const nodeOptions = options ? {
    sync: true,
    ...options,
    transparent: !options.scope
  } : transparentOptions;
  createRenderEffect(fn, effectFn, nodeOptions);
}
function memo(fn) {
  return getOwner() ? createMemo(() => fn(), syncOptions) : fn;
}

function reconcileArrays(parentNode, a, b, marker) {
  let bLength = b.length,
    aEnd = a.length,
    bEnd = bLength,
    aStart = 0,
    bStart = 0,
    stamped,
    after,
    index,
    anchor;
  while (aStart < aEnd && a[aStart] === b[bStart]) {
    aStart++;
    bStart++;
  }
  if (aStart === aEnd && bStart === bEnd) return;
  const mv = parentNode.moveBefore && parentNode.isConnected;
  const slot = marker || parentNode;
  const insert = (n, ref) => {
    mv && n.isConnected ? parentNode.moveBefore(n, ref) : parentNode.insertBefore(n, ref);
    if (marker || n[$$SLOT]) n[$$SLOT] = slot;
  };
  if (!aEnd) {
    for (const n of b) insert(n, marker);
    return;
  }
  const isLive = n => n && n.parentNode === parentNode && (!(n = n[$$SLOT]) || n === slot);
  const ref = k => {
    while (k < bLength && !isLive(b[k])) k++;
    return b[k] || (after && after.parentNode !== parentNode ? marker || null : after);
  };
  after = isLive(anchor = a[aEnd - 1]) ? anchor.nextSibling : marker || null;
  while (aStart < aEnd || bStart < bEnd) {
    if (a[aStart] === b[bStart]) {
      aStart++;
      bStart++;
      continue;
    }
    while (aEnd > aStart && bEnd > bStart && a[aEnd - 1] === b[bEnd - 1]) {
      aEnd--;
      bEnd--;
    }
    if (aEnd === aStart) {
      anchor = ref(bEnd);
      while (bStart < bEnd) insert(b[bStart++], anchor);
    } else if (!isLive(anchor = a[aStart])) aStart++;
    else if (b[bStart] === a[aEnd - 1] && (
    anchor === b[bEnd - 1] ||
    !stamped && anchor === b[bStart + 1] && a[aStart + 1] === b[bStart + 2])) {
      do {
        insert(a[--aEnd], anchor);
        bStart++;
      } while (aStart < aEnd - 1 && bStart < bEnd && anchor === b[bEnd - 1] && b[bStart] === a[aEnd - 1]);
    } else if (bStart < bEnd && anchor === b[bEnd - 1] && a[aStart + 1] !== b[bEnd - 2] && isLive(b[bStart]) && isLive(a[aEnd - 1])) {
      insert(anchor, ref(bEnd));
      aStart++;
      bEnd--;
    } else {
      if (!stamped) {
        stamped = 1;
        for (index = bStart; index < bEnd;) b[index][$$INDEX] = index++;
      }
      if ((index = anchor[$$INDEX]) >= 0 && b[index] === anchor) {
        if (bStart < index && index < bEnd) {
          let i = aStart,
            sequence = 1;
          while (++i < aEnd && i < bEnd && a[i] === b[index + sequence]) sequence++;
          if (sequence > index - bStart) {
            while (bStart < index) insert(b[bStart++], anchor);
          } else {
            const newNode = b[bStart++];
            aStart++;
            mv ? insert(newNode, anchor) : parentNode.replaceChild(newNode, anchor);
            if (marker || newNode[$$SLOT]) newNode[$$SLOT] = slot;
          }
        } else aStart++;
      } else {
        anchor.remove();
        aStart++;
      }
    }
  }
}

const SERVER_FUNCTION_METADATA$1 = Symbol.for("solid.ServerFunctionMetadata");
function getServerFunctionMetadata$1(fn) {
  if (typeof fn !== "function") return undefined;
  return fn[SERVER_FUNCTION_METADATA$1] || undefined;
}
function isServerFunction$1(fn) {
  return typeof fn === "function" && !!fn[SERVER_FUNCTION_METADATA$1];
}
const SERVER_FUNCTION_RPC$1 = Symbol.for("solid.ServerFunctionRPC");
function getServerFunctionRPC() {
  return globalThis[SERVER_FUNCTION_RPC$1];
}
const EVENT_KEY = "_$$";
const $$EVENT_OWNER = "_$SOLID_EVENT_OWNER";
const $$EVENT_TUPLE = Symbol();
const hasOwn = Object.prototype.hasOwnProperty;
const INNER_OWNED = {};
const delegatedEvents = new Set();
const delegatedContainers = new Map();
function voidFn() {}
const getRequestEvent = voidFn;
function takeHydrationValue(key) {
  const registry = globalThis._$HY && globalThis._$HY.r;
  if (!registry || !(key in registry)) return;
  const v = registry[key];
  delete registry[key];
  if (v !== null && typeof v === "object" && typeof v.then === "function") {
    if (v.s === 1) return {
      status: "resolved",
      value: v.v
    };
    if (v.s === 2) {
      v.then(undefined, voidFn);
      return {
        status: "rejected",
        error: v.v
      };
    }
    return {
      status: "pending",
      promise: v
    };
  }
  return {
    status: "resolved",
    value: v
  };
}
function hasServerLinkState() {
  const registry = globalThis._$HY && globalThis._$HY.r;
  return !!registry && registry.links === 1;
}
function render(code, element, init, options = {}) {
  let disposer;
  registerDelegatedRoot(element);
  try {
    createRoot(dispose => {
      disposer = dispose;
      if (options.onError) getOwner()[ROOT_ERROR_HOOK] = options.onError;
      const tree = code();
      if (element === document) effect(() => flatten(tree), () => {});else insert(element, () => tree, element.firstChild ? null : undefined, init, {
        ...options.insertOptions,
        schedule: true
      });
    }, {
      id: options.renderId
    });
    flush();
  } catch (err) {
    if (disposer) disposer();
    unregisterDelegatedRoot(element);
    throw err;
  } finally {
  }
  return () => {
    disposer();
    unregisterDelegatedRoot(element);
    element.textContent = "";
  };
}
function create(html, bypassGuard, flag) {
  const t = document.createElement("template");
  t.innerHTML = html;
  const node = t.content.firstChild;
  return flag === 2 ? node.firstChild : node;
}
function template(html, flag) {
  let node;
  const fn = bypassGuard => (node || (node = create(html, bypassGuard, flag)), node.cloneNode(true));
  return fn;
}
function delegateEvents(eventNames) {
  for (const name of eventNames) {
    if (!delegatedEvents.has(name)) {
      delegatedEvents.add(name);
      delegatedContainers.forEach((state, container) => attachDelegatedEvent(name, container, state));
    }
  }
}
function registerDelegatedRoot(root) {
  registerDelegatedContainer(root, root);
}
function unregisterDelegatedRoot(root) {
  unregisterDelegatedContainer(root, root);
}
function registerDelegatedContainer(container, owner = container) {
  if (!container || !owner) return;
  let state = delegatedContainers.get(container);
  if (!state) delegatedContainers.set(container, state = {
    owners: new Map(),
    handlers: new Map()
  });
  state.owners.set(owner, (state.owners.get(owner) || 0) + 1);
  delegatedEvents.forEach(name => attachDelegatedEvent(name, container, state));
}
function unregisterDelegatedContainer(container, owner = container) {
  const state = delegatedContainers.get(container);
  if (!state) return;
  const count = state.owners.get(owner);
  if (count > 1) state.owners.set(owner, count - 1);else state.owners.delete(owner);
  if (state.owners.size) return;
  state.handlers.forEach((handler, name) => {
    container.removeEventListener(name, resetDelegatedEvent, true);
    container.removeEventListener(name, handler);
  });
  delegatedContainers.delete(container);
}
function resetDelegatedEvent(e) {
  delete e[$$EVENT_OWNER];
}
function attachDelegatedEvent(name, container, state) {
  if (state.handlers.has(name)) return;
  const handler = e => eventHandler(e, container, state);
  state.handlers.set(name, handler);
  container.addEventListener(name, resetDelegatedEvent, true);
  container.addEventListener(name, handler);
}
function dispatchAsInteraction(e, fn) {
  return fn();
}
const parentOf = node => node._$host || node.parentNode || node.host;
function findOwner(node, state) {
  let distance = 0;
  while (node) {
    if (state.owners.has(node)) return {
      owner: node,
      distance
    };
    distance++;
    node = parentOf(node);
  }
}
let claimHandlers = null;
const claimAttributeSets = [];
const CLAIM_SEAM = Symbol.for("solid.element-claims");
function registerElementClaim(handler, options) {
  (claimHandlers || (claimHandlers = globalThis[CLAIM_SEAM] = [])).push(handler);
  claimAttributeSets.push(["href", "action"]);
  return () => {
    const index = claimHandlers.indexOf(handler);
    if (index > -1) {
      claimHandlers.splice(index, 1);
      claimAttributeSets.splice(index, 1);
    }
  };
}
function runClaimHandlers(handlers, node) {
  for (let i = 0; i < handlers.length; i++) handlers[i](node);
}
function reclaimAttribute(node, name) {
  if (claimHandlers !== null && node._$claimed && claimAttributeSets.some(set => set.includes(name.slice(name.indexOf(":") + 1)))) runClaimHandlers(claimHandlers, node);
}
function claimElement(node, owner) {
  if (claimHandlers !== null && !node._$claimed) {
    node._$claimed = true;
    if (owner === undefined) runClaimHandlers(claimHandlers, node);else runWithOwner(owner, () => runClaimHandlers(claimHandlers, node));
  }
  return node;
}
function setAttribute(node, name, value) {
  if (isHydrating()) return;
  const selectMultiple = name === "multiple" && node.localName === "select";
  if (value == null || value === false) node.removeAttribute(name);else {
    node.setAttribute(name, value === true ? "" : value);
    if (selectMultiple && !node._$multiple) {
      const options = node.options;
      for (let i = 0; i < options.length; i++) {
        if (options[i].defaultSelected) options[i].selected = true;
      }
    }
  }
  if (selectMultiple) node._$multiple = true;
  reclaimAttribute(node, name);
}
function setAttributeNS(node, namespace, name, value) {
  if (isHydrating()) return;
  if (value == null || value === false) node.removeAttributeNS(namespace, name.indexOf(":") > -1 ? name.split(":").pop() : name);else node.setAttributeNS(namespace, name, value === true ? "" : value);
  reclaimAttribute(node, name);
}
function className(node, value, prev) {
  if (typeof value === "number") value = "" + value;
  if (typeof prev === "number") prev = "" + prev;
  if (isHydrating()) {
    node._$classes = value && typeof value === "object" ? classListToObject(value) : undefined;
    return;
  }
  if (value == null || value === false) {
    if (prev || node._$classes) {
      node.removeAttribute("class");
      node._$classes = undefined;
    }
    return;
  }
  if (typeof value === "string") {
    if (node._$classes) node._$classes = undefined;
    value !== prev && node.setAttribute("class", value);
    return;
  }
  let applied;
  if (typeof prev === "string") {
    applied = {};
    node.removeAttribute("class");
  } else applied = node._$classes || classListToObject(prev || {});
  value = classListToObject(value);
  const classKeys = Object.keys(value);
  const prevKeys = Object.keys(applied);
  let i, len;
  for (i = 0, len = prevKeys.length; i < len; i++) {
    const key = prevKeys[i];
    if (!key || key === "undefined" || hasOwn.call(value, key)) continue;
    node.classList.remove(key);
  }
  for (i = 0, len = classKeys.length; i < len; i++) {
    const key = classKeys[i],
      classValue = !!value[key];
    if (!key || key === "undefined" || applied[key] === classValue || !classValue) continue;
    node.classList.add(key);
  }
  node._$classes = value;
}
function addEvent(node, name, handler, delegate) {
  if (delegate) {
    const key = EVENT_KEY + name;
    let data;
    if (Array.isArray(handler)) {
      data = handler[1];
      node[key] = handler[0];
    } else node[key] = handler;
    node[`${key}Data`] = data;
    return;
  }
  if (Array.isArray(handler)) {
    const handlerFn = handler[0];
    const listener = e => handlerFn.call(node, handler[1], e);
    listener[$$EVENT_TUPLE] = handler;
    node.addEventListener(name, listener);
    return listener;
  }
  node.addEventListener(name, handler, typeof handler !== "function" && handler);
  return handler;
}
function style(node, value, prev) {
  if (isHydrating()) return;
  if (!value) {
    if (prev || node._$styles) {
      setAttribute(node, "style");
      node._$styles = undefined;
    }
    return;
  }
  const nodeStyle = node.style;
  if (typeof value === "string") {
    node._$styles = undefined;
    return nodeStyle.cssText = value;
  }
  if (typeof prev === "string") {
    nodeStyle.cssText = "";
    prev = undefined;
  }
  let applied = node._$styles;
  if (!applied) {
    applied = node._$styles = prev ? {
      ...prev
    } : {};
  }
  let v, s;
  for (s in applied) {
    if (!hasOwn.call(value, s) || value[s] == null) {
      nodeStyle.removeProperty(s);
      delete applied[s];
    }
  }
  for (s in value) {
    if (!hasOwn.call(value, s)) continue;
    v = value[s];
    if (v != null && v !== applied[s]) {
      nodeStyle.setProperty(s, v);
      applied[s] = v;
    }
  }
}
function readShallow(value) {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(readShallow);
  if (value[$PROXY] !== value) return value;
  const keys = Reflect.ownKeys(value);
  const out = {};
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (typeof k === "string") out[k] = value[k];
  }
  return out;
}
function spread(node, props, skipChildren, skip, name, loc) {
  const prevProps = {};
  const owner = claimHandlers !== null && (node.localName === "a" || node.localName === "form") ? getOwner() : undefined;
  let held = 0;
  const apply = newProps => {
    const r = newProps.ref;
    if (r !== prevProps.ref && (typeof r === "function" || Array.isArray(r))) ref(() => r, node);
    spreadHeld = held;
    assign(node, newProps, true, prevProps, true);
    spreadHeld = 0;
    if (owner !== undefined) claimElement(node, owner);
  };
  const read = fn => () => {
    const p = fn();
    held = heldRead();
    return p;
  };
  if (Array.isArray(props)) {
    effect(read(() => collectSources({}, props, undefined, skip)), apply);
    if (!skipChildren && true) insert(node, () => {
      for (let i = props.length - 1; i >= 0; i--) {
        const s = resolveSource(props[i]);
        if (s && entryHas(s, "children")) return entryGet(s, "children");
      }
    });
    return prevProps;
  }
  const collect = () => {
    const source = resolveSource(props);
    const newProps = {};
    const table = resolvedTable(source);
    if (table !== undefined) return collectTable(newProps, table);
    if (source) {
      const view = viewOf(source);
      if (view instanceof OmitView) collectProps(newProps, view, SOURCE_OMIT);else if (view !== undefined) collectSources(newProps, view.sources, view.kinds, skip);else collectProps(newProps, source, $PROXY in source ? SOURCE_PROXY : SOURCE_PLAIN);
    }
    return newProps;
  };
  effect(read(collect), apply);
  if (!skipChildren && true) {
    if (typeof props !== "function" && props != null && hasStaticKeys(props)) {
      const desc = Object.getOwnPropertyDescriptor(props, "children");
      if (desc !== undefined) {
        if (desc.get === undefined) insert(node, desc.value);else insert(node, () => props.children);
      }
    } else insert(node, () => {
      const source = resolveSource(props);
      return source && entryHas(source, "children") ? entryGet(source, "children") : undefined;
    });
  }
  return prevProps;
}
function collectTable(out, table, skip) {
  for (const [prop, leaf] of table) {
    if (typeof prop !== "string" || prop === "children") continue;
    const v = leaf[prop];
    out[prop] = prop === "style" || prop === "class" ? readShallow(v) : v;
  }
  return out;
}
function resolveSource(s) {
  return typeof s === "function" ? s() : s;
}
function entryHas(s, key) {
  const view = viewOf(s);
  return view instanceof OmitView ? sourceHas(view, SOURCE_OMIT, key) : key in s;
}
function entryGet(s, key) {
  const view = viewOf(s);
  return view instanceof OmitView ? sourceGet(view, SOURCE_OMIT, key) : s[key];
}
function collectSources(out, sources, kinds, skip) {
  const resolved = [];
  const resolvedKinds = [];
  for (let i = 0; i < sources.length; i++) pushEntry(resolved, resolvedKinds, sources[i], kinds !== undefined ? kinds[i] : SOURCE_MEMO);
  for (let i = 0; i < resolved.length; i++) collectProps(out, resolved[i], resolvedKinds[i], skip, resolved, resolvedKinds, i + 1);
  return out;
}
function pushEntry(resolved, kinds, s, kind) {
  if (kind !== SOURCE_MEMO) {
    resolved.push(s);
    kinds.push(kind);
    return;
  }
  s = resolveSource(s);
  if (!s) return;
  const view = viewOf(s);
  if (view instanceof OmitView) {
    resolved.push(view);
    kinds.push(SOURCE_OMIT);
  } else if (view !== undefined) {
    const f = view.sources,
      k = view.kinds;
    for (let j = 0; j < f.length; j++) pushEntry(resolved, kinds, f[j], k[j]);
  } else {
    resolved.push(s);
    kinds.push($PROXY in s ? SOURCE_PROXY : SOURCE_PLAIN);
  }
}
function collectProps(out, s, kind, skip, later, laterKinds, from) {
  const keys = sourceKeys(s, kind);
  outer: for (let i = 0; i < keys.length; i++) {
    const prop = keys[i];
    if (typeof prop !== "string" || prop === "children") continue;
    if (later !== undefined) for (let j = from; j < later.length; j++) if (sourceHas(later[j], laterKinds[j], prop)) continue outer;
    const v = sourceGet(s, kind, prop);
    out[prop] = prop === "style" || prop === "class" ? readShallow(v) : v;
  }
}
function dynamicProperty(props, key) {
  const src = props[key];
  Object.defineProperty(props, key, {
    get() {
      return src();
    },
    enumerable: true
  });
  return props;
}
function applyRef(r, element) {
  Array.isArray(r) ? r.flat(Infinity).forEach(f => f && f(element)) : r(element);
}
function ref(fn, element) {
  const resolved = untrack(fn);
  if (resolved === undefined) return;
  runRefCallback(() => applyRef(resolved, element));
}
const SCOPE_OPTIONS = {
  scope: true
};
let selectInsert = null;
function insert(parent, accessor, marker, current, options) {
  const multi = marker !== undefined;
  if (multi && !current) current = [];
  if (typeof accessor !== "function") {
    accessor = normalize(accessor, current, multi, true);
    if (typeof accessor !== "function") {
      insertExpression(parent, accessor, current, marker);
      return;
    }
  }
  if (multi && current.length === 0) {
    const placeholder = document.createTextNode("");
    parent.insertBefore(placeholder, marker);
    current = [placeholder];
  }
  let ran = false;
  effect(() => {
    const value = normalize(accessor(), current, multi, true);
    const again = ran;
    ran = true;
    if (typeof value !== "function") return value;
    const innerOptions = again && !(options && options.schedule) ? {
      ...options,
      schedule: true
    } : options;
    effect(() => (normalize(value, current, multi)), inner => {
      current = insertExpression(parent, inner, current, marker);
    }, innerOptions);
    return INNER_OWNED;
  }, value => {
    if (value === INNER_OWNED) return;
    current = insertExpression(parent, value, current, marker);
  },
  accessor.$s ? options ? {
    ...options,
    scope: true
  } : SCOPE_OPTIONS : options);
}
function assign(node, props, skipChildren, prevProps = {}, skipRef = false) {
  const nodeName = node.nodeName;
  props || (props = {});
  for (const prop in prevProps) {
    if (!(prop in props)) {
      if (prop === "children" || prevProps[prop] === null) continue;
      prevProps[prop] = assignProp(node, prop, null, prevProps[prop], skipRef, nodeName);
    }
  }
  for (const prop in props) {
    if (prop === "children") {
      if (!skipChildren) insertExpression(node, normalize(props.children, undefined, false));
      continue;
    }
    prevProps[prop] = assignProp(node, prop, props[prop], prevProps[prop], skipRef, nodeName);
  }
}
function isHydrating(node) {
  return false;
}
function classListToObject(classList) {
  if (Array.isArray(classList)) {
    const result = {};
    flattenClassList(classList, result);
    classList = result;
  }
  if (classList && typeof classList === "object") {
    const result = {},
      keys = Object.keys(classList);
    for (let i = 0, len = keys.length; i < len; i++) {
      const key = keys[i];
      if (!classList[key]) continue;
      const classNames = key.trim().split(/\s+/);
      for (let j = 0, nameLen = classNames.length; j < nameLen; j++) classNames[j] && (result[classNames[j]] = true);
    }
    return result;
  }
  return classList;
}
function flattenClassList(list, result) {
  for (let i = 0, len = list.length; i < len; i++) {
    const item = list[i];
    if (Array.isArray(item)) flattenClassList(item, result);else if (typeof item === "object" && item != null) Object.assign(result, item);
    else if (typeof item !== "boolean" && (item || item === 0)) result[item] = true;
  }
}
let spreadHeld = 0;
function assignProp(node, prop, value, prev, skipRef, nodeName) {
  if (prop === "style") return style(node, value, prev), value;
  if (prop === "class") return className(node, value, prev), value;
  if (value === prev && (spreadHeld || DOMWithState[nodeName]?.[prop] !== 1)) return prev;
  if (prop === "ref") {
    if (!skipRef && value) ref(() => value, node);
    return value;
  }
  let c;
  const hasNamespace = prop.indexOf(":") > -1;
  if (!hasNamespace && prop.startsWith("on") && (c = prop.charCodeAt(2)) > 64 && c < 91) {
    const name = prop.slice(2).toLowerCase();
    const delegate = DelegatedEvents.has(name);
    if (!delegate && prev) {
      if (Array.isArray(value) && typeof prev === "function" && prev[$$EVENT_TUPLE] === value) return prev;
      node.removeEventListener(name, prev, typeof prev !== "function" && prev);
    }
    if (delegate || value) {
      const attached = addEvent(node, name, value, delegate);
      delegate && delegateEvents([name]);
      if (!delegate) return attached;
    }
  } else if (hasNamespace && prop.slice(0, 5) === "prop:" || ChildProperties.has(prop) || DOMWithState[nodeName]?.[prop]) {
    if (hasNamespace) prop = prop.slice(5);else if (isHydrating()) return value;
    if (prop === "value" && nodeName === "SELECT") writeSelectValue(node, value);else if ((prop === "value" || prop === "defaultValue") && (nodeName === "INPUT" || nodeName === "TEXTAREA")) {
      if (value == null && /^(checkbox|radio)$/.test(node.type)) node.removeAttribute("value");else node[prop] = value ?? "";
    } else node[prop] = value;
    reclaimAttribute(node, prop);
  } else {
    const ns = hasNamespace && Namespaces[prop.split(":")[0]];
    if (ns) setAttributeNS(node, ns, prop, value);else setAttribute(node, prop, value);
  }
  return value;
}
function eventHandler(e, container, state) {
  const prev = e[$$EVENT_OWNER];
  let resumeNode;
  if (prev) {
    if (prev === true || prev === container || !container.contains(prev)) return;
    resumeNode = prev;
  }
  const owner = state.owners.size === 1 && state.owners.has(container) ? container : findOwner(e.target, state)?.owner;
  if (!owner) return;
  if (owner === resumeNode) return;
  e[$$EVENT_OWNER] = owner;
  let node = resumeNode || e.target;
  const key = EVENT_KEY + e.type;
  const define = (name, value) => Object.defineProperty(e, name, {
    configurable: true,
    value
  });
  const handleNode = () => {
    const handler = node[key];
    if (handler && !node.disabled) {
      define("currentTarget", node);
      const data = node[`${key}Data`];
      data !== undefined ? handler.call(node, data, e) : typeof handler === "function" ? handler.call(node, e) : handler.handleEvent(e);
      if (e.cancelBubble) return;
    }
    node.host && typeof node.host !== "string" && !node.host._$host && node.contains(e.target) && define("target", node.host);
    return true;
  };
  const atOwner = () => node === owner || node.parentNode === owner;
  const walkUpTree = () => {
    while (node && handleNode() && !atOwner()) node = parentOf(node);
  };
  if (resumeNode) {
    if (resumeNode === e.target) node = parentOf(resumeNode);
    if (node && node !== owner) walkUpTree();
  } else if (e.composedPath) {
    const path = e.composedPath();
    if (path.length) {
      define("target", path[0]);
      for (let i = 0; i < path.length; i++) {
        node = path[i];
        if (!handleNode()) break;
        if (node._$host) {
          node = node._$host;
          walkUpTree();
          break;
        }
        if (atOwner()) break;
      }
    } else walkUpTree();
  }
  else walkUpTree();
  delete e.target;
  delete e.currentTarget;
}
function insertExpression(parent, value, current, marker) {
  if (value === current) return value;
  const t = typeof value;
  if (t === "string" || t === "number") {
    const tc = typeof current;
    if (tc === "string" || tc === "number") {
      parent.firstChild.data = value;
    } else {
      if (ownsAllChildren(parent, current)) parent.textContent = value;else {
        removeOwnedChildren(parent, current);
        parent.insertBefore(document.createTextNode(value), parent.firstChild);
      }
    }
  } else if (value === undefined) {
    cleanChildren(parent, current, marker);
  } else if (value.nodeType) {
    if (Array.isArray(current)) {
      cleanChildren(parent, current, marker ?? null, value);
    } else if (current != null && current.nodeType) {
      current.parentNode === parent ? parent.replaceChild(value, current) : parent.appendChild(value);
    } else if (current != null && parent.firstChild) {
      parent.replaceChild(value, parent.firstChild);
    } else {
      parent.appendChild(value);
    }
    if (marker || value[$$SLOT]) value[$$SLOT] = marker || parent;
  } else if (Array.isArray(value)) {
    const currentArray = Array.isArray(current);
    for (let i = 0, len = value.length; i < len; i++) {
      const item = value[i],
        t = typeof item;
      if (t === "string" || t === "number") {
        const prev = currentArray ? current[i] : undefined;
        if (prev && prev.nodeType === 3) {
          const last = prev._$d;
          if (last !== item && (last !== undefined || prev.data !== "" + item)) prev.data = prev._$d = item;
          value[i] = prev;
        } else value[i] = document.createTextNode(item);
      }
    }
    if (value.length === 0) {
      cleanChildren(parent, current, marker);
    } else if (currentArray) {
      reconcileArrays(parent, current, value, marker);
    } else {
      if (current != null) cleanChildren(parent, current);
      reconcileArrays(parent, [], value);
    }
  } else ;
  selectInsert && selectInsert(parent);
  return value;
}
function selectChange(e) {
  (e = e.currentTarget || e)._$v = null;
  e.removeEventListener("change", selectChange, true);
}
function writeSelectValue(node, value) {
  const had = node._$v && node._$v.map,
    has = value != null && value.map;
  if (has) had || node.addEventListener("change", selectChange, true);else had && node.removeEventListener("change", selectChange, true);
  const write = node._$n = (node._$n || 0) + 1;
  if (value == null) {
    node._$v = null;
    return queueMicrotask(() => node._$n === write && (node.value = value)) || (node.value = value);
  }
  node._$v = value;
  (selectInsert ||= applySelectValue)(node);
  queueMicrotask(() => selectInsert(node));
}
function applySelectValue(p) {
  p && p._$v == null && (p = p.parentNode);
  const v = p && p._$v;
  if (v == null) return;
  if (v.map) {
    const o = [...p.options];
    for (let i = 0; i < o.length; i++) o[i].selected = v.some(x => x == o[i].value);
    v.every(x => o.some(el => el.value == x)) && selectChange(p);
  } else p.value = v, p.selectedIndex > -1 && p.value == v && (p._$v = null);
}
function normalize(value, current, multi, doNotUnwrap) {
  value = flatten(value, {
    skipNonRendered: true,
    doNotUnwrap
  });
  if (doNotUnwrap && typeof value === "function") return value;
  if (multi && !Array.isArray(value)) value = [value != null ? value : ""];
  return value;
}
function ownsAllChildren(parent, current) {
  if (current == null) return true;
  if (Array.isArray(current)) {
    return current.length ? parent.firstChild === current[0] && parent.lastChild === current[current.length - 1] : parent.firstChild === null;
  }
  if (current === "") return parent.firstChild === null;
  if (current.nodeType) return parent.firstChild === current && parent.lastChild === current;
  const first = parent.firstChild;
  return first !== null && first.nodeType === 3 && parent.lastChild === first;
}
function removeOwnedChildren(parent, current) {
  if (Array.isArray(current)) {
    for (let i = 0; i < current.length; i++) {
      const el = current[i];
      if (el.parentNode === parent) el.remove();
    }
  } else if (current.nodeType) {
    if (current.parentNode === parent) current.remove();
  } else {
    const first = parent.firstChild;
    if (first && first.nodeType === 3) first.remove();
  }
}
function cleanChildren(parent, current, marker, replacement) {
  if (marker === undefined) {
    if (ownsAllChildren(parent, current)) return parent.textContent = "";
    return removeOwnedChildren(parent, current);
  }
  if (current.length) {
    let inserted = false;
    for (let i = current.length - 1; i >= 0; i--) {
      const el = current[i];
      if (replacement !== el) {
        const tag = el[$$SLOT];
        const owns = el.parentNode === parent && (!tag || tag === (marker || parent));
        if (replacement && !inserted && !i) owns ? parent.replaceChild(replacement, el) : parent.insertBefore(replacement, marker);else if (owns) el.remove();
      } else inserted = true;
    }
  } else if (replacement) parent.insertBefore(replacement, marker);
  if (replacement && (marker || replacement[$$SLOT])) replacement[$$SLOT] = marker || parent;
}

const ENVELOPE = Symbol.for("solid.ResponseEnvelope");
function isResponseEnvelope(value) {
  return !!(value && typeof value === "object" && value[ENVELOPE]);
}
const REVALIDATE_HEADER$1 = "X-Revalidate";

const isServer = false;

const REVALIDATE_HEADER = "X-Revalidate";

const SERVER_FUNCTION_METADATA = Symbol.for("solid.ServerFunctionMetadata");
function getServerFunctionMetadata(fn) {
  if (typeof fn !== "function") return undefined;
  return fn[SERVER_FUNCTION_METADATA] || undefined;
}
function isServerFunction(fn) {
  return typeof fn === "function" && !!fn[SERVER_FUNCTION_METADATA];
}
function withMeta(fn, meta) {
  const metadata = getServerFunctionMetadata(fn);
  if (!metadata) {
    throw new Error("withMeta expects a server function reference");
  }
  Object.assign(metadata, meta);
  return fn;
}
const SERVER_FUNCTION_INVOKE = Symbol.for("solid.ServerFunctionInvoke");
const SERVER_FUNCTION_RPC = Symbol.for("solid.ServerFunctionRPC");
function provideServerFunctionRPC(rpc) {
  globalThis[SERVER_FUNCTION_RPC] || (globalThis[SERVER_FUNCTION_RPC] = rpc);
}

const codecConfig = {
  codec: undefined
};
function getServerFunctionsCodec() {
  return codecConfig.codec;
}
const UNNAMED_FLIGHT_SOURCE = "true";
const flightConfig = {
  consumers: new Map()
};
function assertFlightSource(source) {
  if (source === UNNAMED_FLIGHT_SOURCE || source === "" || source.includes(",")) {
    throw new TypeError(`Invalid flight data source id "${source}": ids ride the ` + `${SINGLE_FLIGHT_HEADER} header as a comma-separated list, and "true" is ` + `reserved for the unnamed registration (the bare consumer/hook signatures).`);
  }
}
function subscribeFlightData(sourceOrConsumer, maybeConsumer) {
  const named = typeof sourceOrConsumer === "string";
  if (named) assertFlightSource(sourceOrConsumer);
  const source = named ? sourceOrConsumer : UNNAMED_FLIGHT_SOURCE;
  const consumer = named ? maybeConsumer : sourceOrConsumer;
  flightConfig.consumers.set(source, consumer);
  return () => {
    if (flightConfig.consumers.get(source) === consumer) flightConfig.consumers.delete(source);
  };
}
function getFlightDataConsumer(source) {
  return flightConfig.consumers.get(source === undefined ? UNNAMED_FLIGHT_SOURCE : source);
}
function getFlightDataSourceIds() {
  return [...flightConfig.consumers.keys()];
}
function hasFlightMetadata(response) {
  return response.headers.has(REDIRECT_HEADER) || response.headers.has(REVALIDATE_HEADER);
}
async function deliverFlightData$1(response, data) {
  if (data) await Promise.allSettled(Object.values(data).flatMap(s => s && typeof s == "object" ? Object.values(s) : []));
  const folded = response.headers.get(SINGLE_FLIGHT_HEADER)?.split(",");
  const metadata = !folded || hasFlightMetadata(response);
  for (const source of getFlightDataSourceIds()) {
    if (!metadata && !folded.includes(source)) continue;
    const consumer = getFlightDataConsumer(source);
    if (consumer) await consumer(data ? data[source] : undefined, {
      response
    });
  }
}
function serverFunctionAddress(endpoint, id) {
  const mount = endpoint.endsWith("/") ? endpoint.slice(0, -1) : endpoint;
  return `${mount}/${encodeURIComponent(id)}`;
}
function serverFunctionDataAddress(endpoint, id) {
  const mount = endpoint.endsWith("/") ? endpoint.slice(0, -1) : endpoint;
  return `${mount}/data/${encodeURIComponent(id)}`;
}
function serverFunctionLiveAddress(endpoint, id) {
  const mount = endpoint.endsWith("/") ? endpoint.slice(0, -1) : endpoint;
  return `${mount}/live/${encodeURIComponent(id)}`;
}
function parseServerFunctionAddress(pathname, endpoint) {
  const mount = endpoint.endsWith("/") ? endpoint.slice(0, -1) : endpoint;
  if (!pathname.startsWith(mount)) return null;
  const rest = pathname.slice(mount.length);
  if (!rest.startsWith("/")) return null;
  let segment = rest.slice(1);
  let data = false;
  let live = false;
  if (segment.startsWith("data/")) {
    segment = segment.slice(5);
    data = true;
  } else if (segment.startsWith("live/")) {
    segment = segment.slice(5);
    live = true;
  }
  if (!segment || segment.includes("/")) return null;
  try {
    return {
      id: decodeURIComponent(segment),
      data,
      live
    };
  } catch {
    return null;
  }
}
const MAX_GET_URL_LENGTH = 2000;
const ERROR_HEADER = "X-Server-Function-Error";
const BODY_FORMAT_HEADER = "X-Server-Function-Format";
const LAST_EVENT_ID_HEADER = "Last-Event-ID";
const LIVE_WIRE = Symbol("solid.LiveWire");
const UNKNOWN_HEADER = "X-Server-Function-Unknown";
const REDIRECT_HEADER = "X-Server-Function-Redirect";
function decodeRedirectHeaderValue(value) {
  if (typeof value !== "string") return undefined;
  const at = value.indexOf(" ");
  if (at < 0) return undefined;
  const status = Number(value.slice(0, at));
  const url = value.slice(at + 1);
  if (!Number.isInteger(status) || !url) return undefined;
  if (status !== 301 && status !== 302 && status !== 303 && status !== 307 && status !== 308) return undefined;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
  return {
    status,
    url
  };
}
const SINGLE_FLIGHT_HEADER = "X-Single-Flight";
const FILE_FORM_KEY = "__server_function_file__";
const BodyFormat = {
  Serialized: "0",
  String: "1",
  FormData: "2",
  URLSearchParams: "3",
  Blob: "4",
  File: "5",
  ArrayBuffer: "6",
  Uint8Array: "7",
  Json: "8",
  Void: "9"
};
const JSON_SAFE_DEPTH_LIMIT = 4096;
const EXIT = {};
function isJSONSafe(value) {
  const stack = [value];
  const ancestors = new Set();
  while (stack.length) {
    const v = stack.pop();
    if (v === EXIT) {
      ancestors.delete(stack.pop());
      continue;
    }
    if (v === null) continue;
    const t = typeof v;
    if (t === "string" || t === "boolean") continue;
    if (t === "number") {
      if (!Number.isFinite(v) || Object.is(v, -0)) return false;
      continue;
    }
    if (t !== "object") return false;
    if (ancestors.has(v) || ancestors.size >= JSON_SAFE_DEPTH_LIMIT) return false;
    ancestors.add(v);
    stack.push(v, EXIT);
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) stack.push(v[i]);
    } else {
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) return false;
      if (Symbol.asyncIterator in v || Symbol.iterator in v) return false;
      for (const k in v) {
        const descriptor = Object.getOwnPropertyDescriptor(v, k);
        if (descriptor === undefined || !("value" in descriptor)) return false;
        stack.push(descriptor.value);
      }
    }
  }
  return true;
}
function getHeadersAndBody(body) {
  switch (true) {
    case typeof body === "string":
      return {
        headers: {
          "Content-Type": "text/plain",
          [BODY_FORMAT_HEADER]: BodyFormat.String
        },
        body
      };
    case body instanceof FormData:
      return {
        headers: {
          [BODY_FORMAT_HEADER]: BodyFormat.FormData
        },
        body
      };
    case body instanceof URLSearchParams:
      return {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          [BODY_FORMAT_HEADER]: BodyFormat.URLSearchParams
        },
        body
      };
    case typeof File !== "undefined" && body instanceof File:
      {
        const formData = new FormData();
        formData.append(FILE_FORM_KEY, body, body.name);
        return {
          headers: {
            [BODY_FORMAT_HEADER]: BodyFormat.File
          },
          body: formData
        };
      }
    case body instanceof Blob:
      return {
        headers: {
          [BODY_FORMAT_HEADER]: BodyFormat.Blob
        },
        body
      };
    case body instanceof ArrayBuffer:
      return {
        headers: {
          [BODY_FORMAT_HEADER]: BodyFormat.ArrayBuffer
        },
        body
      };
    case body instanceof Uint8Array:
      return {
        headers: {
          [BODY_FORMAT_HEADER]: BodyFormat.Uint8Array
        },
        body: new Uint8Array(body)
      };
    default:
      return undefined;
  }
}
async function extractBody(source, codecOptions, wire) {
  const contentType = source.headers.get("content-type");
  const format = source.headers.get(BODY_FORMAT_HEADER);
  switch (true) {
    case format === BodyFormat.Serialized:
      return await deserializeStream(source, codecOptions, wire);
    case format === BodyFormat.Json:
      return JSON.parse(await source.text());
    case format === BodyFormat.String:
      return await source.text();
    case format === BodyFormat.File:
      {
        const formData = await source.formData();
        return formData.get(FILE_FORM_KEY);
      }
    case format === BodyFormat.FormData:
    case contentType && contentType.startsWith("multipart/form-data"):
      return await source.formData();
    case format === BodyFormat.URLSearchParams:
    case contentType && contentType.startsWith("application/x-www-form-urlencoded"):
      return new URLSearchParams(await source.text());
    case format === BodyFormat.Blob:
      return await source.blob();
    case format === BodyFormat.ArrayBuffer:
      return await source.arrayBuffer();
    case format === BodyFormat.Uint8Array:
      return new Uint8Array(await source.arrayBuffer());
  }
  return undefined;
}
const CHUNK_DECODER = /* @__PURE__ */new TextDecoder("utf-8", {
  fatal: true
});
const RETAINED_STORE_BYTES = 64 * 1024;
const DONE = {
  done: true,
  value: undefined
};
function malformedStream() {
  return new Error("Malformed server function stream.");
}
class ChunkReader {
  constructor(stream) {
    this.reader = stream.getReader();
    this.store = new Uint8Array(0);
    this.buffer = this.store;
    this.done = false;
    this.cancelled = false;
  }
  async readChunk() {
    const chunk = await this.reader.read();
    if (chunk.done) {
      this.done = true;
      return this.cancelled;
    }
    const incoming = chunk.value;
    const store = this.store;
    const start = this.buffer.byteOffset;
    const end = start + this.buffer.length;
    const needed = this.buffer.length + incoming.length;
    if (end + incoming.length <= store.length) {
      store.set(incoming, end);
      this.buffer = store.subarray(start, end + incoming.length);
    } else if (needed <= store.length) {
      store.copyWithin(0, start, end);
      store.set(incoming, this.buffer.length);
      this.buffer = store.subarray(0, needed);
    } else {
      const grown = new Uint8Array(Math.max(needed, store.length * 2));
      grown.set(this.buffer);
      grown.set(incoming, this.buffer.length);
      this.store = grown;
      this.buffer = grown.subarray(0, needed);
    }
    return this.cancelled;
  }
  async next() {
    if (this.cancelled) return DONE;
    while (this.buffer.length < 12) {
      if (this.done) {
        if (this.buffer.length === 0) return DONE;
        throw malformedStream();
      }
      if (await this.readChunk()) return DONE;
    }
    const header = String.fromCharCode(...this.buffer.subarray(0, 12));
    if (!/^;0x[\dA-Fa-f]{8};$/.test(header)) throw malformedStream();
    const bytes = parseInt(header.slice(3, 11), 16);
    while (bytes > this.buffer.length - 12) {
      if (this.done) {
        throw malformedStream();
      }
      if (await this.readChunk()) return DONE;
    }
    let partial;
    try {
      partial = CHUNK_DECODER.decode(this.buffer.subarray(12, 12 + bytes));
    } catch {
      throw malformedStream();
    }
    this.buffer = this.buffer.subarray(12 + bytes);
    if (this.store.length > RETAINED_STORE_BYTES && this.buffer.length <= RETAINED_STORE_BYTES) {
      this.store = this.buffer = this.buffer.slice();
    }
    return {
      done: false,
      value: partial
    };
  }
  async drain(interpret) {
    try {
      while (true) {
        const result = await this.next();
        if (result.done) {
          break;
        }
        interpret(result.value);
      }
    } catch (error) {
      this.cancel(error).catch(() => {});
      throw error;
    }
  }
  cancel(reason) {
    this.cancelled = true;
    return this.reader.cancel(reason);
  }
}
function isEventStream(source) {
  const contentType = source.headers.get("content-type");
  return !!contentType && contentType.startsWith("text/event-stream");
}
const ERROR_TRAILER_PREFIX = "!";
function errorFromTrailer(payload) {
  let shape;
  try {
    shape = JSON.parse(payload.slice(1));
  } catch {
    shape = null;
  }
  const error = new Error(shape && typeof shape.message === "string" ? shape.message : "Server function result could not be delivered.");
  if (shape && typeof shape.name === "string") error.name = shape.name;
  return error;
}
async function deserializeStream(source, codecOptions, wire) {
  if (!source.body) {
    throw new Error("missing body");
  }
  const reader = wire && isEventStream(source) ? wire.open(source.body) : new ChunkReader(source.body);
  try {
    const result = await reader.next();
    if (!result.done) {
      if (result.value.startsWith(ERROR_TRAILER_PREFIX)) {
        throw errorFromTrailer(result.value);
      }
      const {
        createJSONDeserializer
      } = await import('./decode-CGiRvfn8.js');
      const deserializeChunk = createJSONDeserializer(codecOptions);
      function interpretChunk(chunk) {
        if (chunk.startsWith(ERROR_TRAILER_PREFIX)) {
          throw errorFromTrailer(chunk);
        }
        return deserializeChunk(JSON.parse(chunk));
      }
      const connection = wire && wire.connection;
      let endConnection;
      if (connection) connection.ended = new Promise(resolve => endConnection = resolve);
      const end = error => {
        const sweep = () => deserializeChunk.abort(error);
        if (connection) {
          const close = () => deserializeChunk.close();
          endConnection({
            open: deserializeChunk.open(),
            error,
            sweep,
            close
          });
        } else sweep();
      };
      reader.drain(interpretChunk).then(() => end(new Error("Server function stream ended unexpectedly.")), error => end(error));
      return interpretChunk(result.value);
    }
  } catch (error) {
    reader.cancel(error).catch(() => {});
    throw error;
  }
}
async function decodeResponse(response, codecOptions) {
  if (!response.body) return undefined;
  return await extractBody(response.clone(), codecOptions === undefined ? codecConfig.codec : codecOptions);
}
async function decodeResponsePayload(response, codecOptions) {
  const decoded = await decodeResponse(response, codecOptions);
  if (decoded !== undefined && response.headers.has(SINGLE_FLIGHT_HEADER)) {
    return {
      value: decoded.value,
      flightData: decoded.data
    };
  }
  return {
    value: decoded
  };
}

const config = {
  endpoint: "/_server"};
function parseServerFunctionActionUrl(url) {
  const parsed = parseServerFunctionAddress(new URL(url, globalThis.location?.href || "http://localhost").pathname, config.endpoint);
  return parsed && parsed.id;
}
function serializeArguments(args) {
  {
    throw new Error("Server function arguments are sent as JSON by default and these " + "arguments are not JSON-serializable. Call enableRichArguments() " + '(from "@solidjs/web/server-functions/rich-args") once at startup ' + "to send Dates, Maps, Sets, typed arrays, files, etc. through the codec — " + "or pass a single Blob/FormData/File argument, which has a native " + "HTTP encoding.");
  }
}
let rpc;
function provideRPC() {
  if (rpc) return;
  provideServerFunctionRPC(rpc = {
    GET,
    decodeResponse
  });
}
function siblingAddressFor(base, kind) {
  const splitAt = base.search(/[?#]/);
  const path = splitAt < 0 ? base : base.slice(0, splitAt);
  const rest = splitAt < 0 ? "" : base.slice(splitAt);
  const slash = path.lastIndexOf("/");
  if (path.endsWith(`/${kind}/`, slash + 1)) return base;
  return `${path.slice(0, slash + 1)}${kind}/${path.slice(slash + 1)}${rest}`;
}
const dataAddressFor = base => siblingAddressFor(base, "data");
function serverFunctionFailure(response, value) {
  const unknown = response.headers.get(UNKNOWN_HEADER) !== null;
  const error = value ?? new Error(unknown ? "Server function is not part of the deployment that answered (version skew or removed function)" : `Server function call failed with status ${response.status}`);
  if (error instanceof Error && !("status" in error)) {
    error.status = response.status;
    const retryAfter = parseRetryAfter(response.headers.get("Retry-After"));
    if (retryAfter !== undefined) error.retryAfter = retryAfter;
  }
  if (unknown && error instanceof Error) error.unknownFunction = true;
  return error;
}
function parseRetryAfter(header) {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) return Math.max(0, Math.ceil((date - Date.now()) / 1000));
  return undefined;
}
function isReadCall(options) {
  return !!options.read || !!options.method && options.method.toUpperCase() === "GET";
}
async function createRequest(base, id, options, meta) {
  const headers = {
    ...options.headers
  };
  const wire = options[LIVE_WIRE];
  if (wire) {
    options = {
      ...options
    };
    delete options[LIVE_WIRE];
    if (wire.position !== undefined) headers[LAST_EVENT_ID_HEADER] = wire.position;
    if (wire.headers) Object.assign(headers, wire.headers);
  }
  let init = {
    method: "POST",
    ...options,
    headers
  };
  const send = fetch;
  return (meta.fetch || send)(base, init, send);
}
async function initializeResponse(base, id, options, args, meta) {
  if (args.length === 0) {
    return createRequest(base, id, options, meta);
  }
  if (args.length === 1) {
    const result = getHeadersAndBody(args[0]);
    if (result) {
      return createRequest(base, id, {
        ...options,
        body: result.body,
        headers: {
          ...options.headers,
          ...result.headers
        }
      }, meta);
    }
  }
  try {
    if (isJSONSafe(args)) {
      return createRequest(base, id, {
        ...options,
        body: JSON.stringify(args),
        headers: {
          ...options.headers,
          "Content-Type": "application/json",
          [BODY_FORMAT_HEADER]: BodyFormat.Json
        }
      }, meta);
    }
  } catch {
  }
  if (args.length > 1) {
    try {
      const last = args[args.length - 1];
      const trailing = typeof last !== "string" && getHeadersAndBody(last);
      const leading = args.slice(0, -1).map(arg => arg === undefined ? null : arg);
      if (trailing && isJSONSafe(leading)) {
        const target = base + (base.includes("?") ? "&" : "?") + "args=" + encodeURIComponent(JSON.stringify(leading));
        return createRequest(target, id, {
          ...options,
          body: trailing.body,
          headers: {
            ...options.headers,
            ...trailing.headers
          }
        }, meta);
      }
    } catch {
    }
  }
  return createRequest(base, id, {
    ...options,
    body: options.body ?? (await serializeArguments()),
    headers: {
      ...options.headers,
      [BODY_FORMAT_HEADER]: BodyFormat.Serialized
    }
  }, meta);
}
const fetchServerFunction = dispatchServerFunction;
async function dispatchServerFunction(base, id, options, args, meta, callArgs = args, observation) {
  const sources = getFlightDataSourceIds();
  const mutation = !isReadCall(options) && sources.length > 0;
  const acted = mutation && actionDepth;
  if (acted) options = {
    ...options,
    headers: {
      ...options.headers,
      [SINGLE_FLIGHT_HEADER]: sources + ""
    }
  };
  const controller = options.signal ? undefined : new AbortController();
  if (controller) options = {
    ...options,
    signal: controller.signal
  };
  const response = await initializeResponse(base, id, options, args, meta);
  if (response.status >= 400 && !response.headers.has(BODY_FORMAT_HEADER)) {
    throw serverFunctionFailure(response, undefined);
  }
  const failed = response.headers.has(ERROR_HEADER);
  if (mutation) {
    const folded = response.headers.has(SINGLE_FLIGHT_HEADER);
    const metadata = hasFlightMetadata(response);
    if (metadata || folded) {
      const decoded = response.body ? await extractBody(response, getServerFunctionsCodec()) : undefined;
      const enveloped = folded && decoded !== undefined;
      const value = enveloped ? decoded.value : decoded;
      await deliverFlightData$1(response, enveloped ? decoded.data : undefined);
      if (failed && !metadata) {
        throw serverFunctionFailure(response, value);
      }
      return value;
    }
  }
  if (response.headers.has(REDIRECT_HEADER) || response.headers.has(REVALIDATE_HEADER) || response.headers.has(SINGLE_FLIGHT_HEADER) || response.status >= 300 && response.status < 400 && response.status !== 304) {
    return response;
  }
  if (response.status < 300 && !response.headers.has(BODY_FORMAT_HEADER) && !response.headers.has("X-Content-Raw")) {
    throw serverFunctionFailure(response, new Error(`Server function response carries no recognized encoding (status ${response.status}` + `${response.headers.get("Content-Type") ? `, content-type ${response.headers.get("Content-Type")}` : ""}): answered by something other than the server function runtime`));
  }
  const result = response.body ? await extractBody(response, getServerFunctionsCodec(), options[LIVE_WIRE]) : undefined;
  if (failed) {
    throw serverFunctionFailure(response, result);
  }
  if (acted) await deliverFlightData$1(response);
  if (controller && result?.[Symbol.asyncIterator] && !result.getReader) {
    return {
      [Symbol.asyncIterator]() {
        const it = result[Symbol.asyncIterator]();
        return {
          next: () => it.next(),
          return: value => (controller.abort(), Promise.resolve({
            done: true,
            value
          }))
        };
      }
    };
  }
  return result;
}
function createServerReference(id, name, base) {
  provideRPC();
  const metadata = {} ;
  const run = (args, invokeOptions) => {
    const send = () => fetchServerFunction(base ? dataAddressFor(base) : serverFunctionDataAddress(config.endpoint, id), id, invokeOptions ? {
      ...invokeOptions
    } : {}, args, metadata);
    return send();
  };
  const fn = (...args) => run(args);
  fn[SERVER_FUNCTION_METADATA] = metadata;
  fn[SERVER_FUNCTION_INVOKE] = run;
  return new Proxy(fn, {
    get(target, prop) {
      if (prop === "id") return id;
      if (prop === "url") {
        return base || serverFunctionAddress(config.endpoint, id);
      }
      return target[prop];
    }
  });
}
function GET(fn) {
  if (!isServerFunction(fn)) {
    throw new Error("GET expects a server function reference");
  }
  provideRPC();
  const id = fn.id;
  const metadata = {
    ...getServerFunctionMetadata(fn)
  };
  const run = async (args, invokeOptions) => {
    return send(args, invokeOptions);
  };
  const send = async (args, invokeOptions) => {
    const opts = invokeOptions || {};
    const address = opts[LIVE_WIRE] ? serverFunctionLiveAddress(config.endpoint, id) : serverFunctionDataAddress(config.endpoint, id);
    if (!args.length) {
      return fetchServerFunction(address, id, {
        ...opts,
        method: "GET"
      }, [], metadata, args);
    }
    const encoded = isJSONSafe(args) ? JSON.stringify(args) : await serializeArguments();
    if (typeof encoded !== "string") {
      throw new Error("A GET server function cannot send files: use POST");
    }
    const url = `${address}?args=${encodeURIComponent(encoded)}`;
    const absolute = new URL(url, globalThis.location?.href || "http://localhost").href;
    if (absolute.length > MAX_GET_URL_LENGTH) {
      return fetchServerFunction(address, id, {
        ...opts,
        read: true,
        body: encoded
      }, args, metadata);
    }
    return fetchServerFunction(url, id, {
      ...opts,
      method: "GET"
    }, [], metadata, args);
  };
  const wrapped = (...args) => run(args);
  wrapped[SERVER_FUNCTION_METADATA] = metadata;
  wrapped[SERVER_FUNCTION_INVOKE] = run;
  wrapped.id = id;
  Object.defineProperty(wrapped, "url", {
    get: () => serverFunctionAddress(config.endpoint, id),
    configurable: true
  });
  return withMeta(wrapped, {
    method: "GET"
  });
}

const hasSchemeRegex = /^(?:[a-z0-9]+:)?\/\//i;
const trimPathRegex = /^\/+|(\/)\/+$/g;
const mockBase = "http://sr";
function normalizePath(path, omitSlash = false) {
  const s = path.replace(trimPathRegex, "$1");
  return s ? omitSlash || /^[?#]/.test(s) ? s : "/" + s : "";
}

/**
 * Pathname stripped of search/hash and trailing slash, percent-encoded the
 * way `URL` (and so `location.pathname`) reports it, lowercased — the form
 * link matching compares. Raw and encoded spellings (`/café`, `/caf%C3%A9`)
 * meet; escapes are never decoded, so `%2F` is not a path separator.
 */
const comparablePath = path => {
  const p = normalizePath(path.split(/[?#]/, 1)[0]);
  return (new URL(mockBase + p).pathname).toLowerCase().replace(/\/$/, "");
};

/**
 * Whether a URL path (query and hash ignored) is the router's base path or under it, on a segment
 * boundary: base `/app` covers `/app`, `/app/` and `/app/x`, not `/apple`.
 * Case-insensitive; no base (`""` or `/`) covers every path.
 */
function isUnderBase(pathname, base) {
  const b = base.toLowerCase().replace(/\/+$/, "");
  const p = pathname.split(/[?#]/, 1)[0].toLowerCase();
  return !b || !p || p === b || p.startsWith(b + "/");
}

/** A query string as an order-independent comparable string. */
const comparableQuery = search => {
  const params = new URLSearchParams(search);
  params.sort();
  return params.toString();
};

/**
 * The link-state rule shared by claimed anchors and `useLinkState`, bound to
 * a location so links matched against the same one share its parse. The
 * returned matcher takes a link's already-resolved target (path, optional
 * query and hash):
 *
 * - `current` — same pathname and same query (parameter order and hash aside)
 * - `active` — same pathname or one under it; the router's root (`base`, or
 *   `/` without one) only matches exactly, since it is a prefix of every
 *   page. `end` makes every link exact-only.
 */
function linkMatcher({
  pathname,
  search
}, base, end) {
  const loc = comparablePath(pathname);
  const root = comparablePath(base);
  return (target, path = target === undefined ? "" : comparablePath(target)) => {
    if (target === undefined) return {
      active: false,
      current: false
    };
    if (loc !== path) return {
      active: true && path !== "" && path !== root && loc.startsWith(path + "/"),
      current: false
    };
    const hashless = target.split("#", 1)[0];
    const q = hashless.indexOf("?");
    return {
      active: true,
      current: comparableQuery(search) === comparableQuery(q < 0 ? "" : hashless.slice(q))
    };
  };
}
function resolvePath(base, path, from) {
  if (hasSchemeRegex.test(path)) {
    return undefined;
  }
  const basePath = normalizePath(base);
  const fromPath = from && normalizePath(from);
  // A leading "/" is a full document path: the base is never added to it
  const result = path.startsWith("/") ? "" : !fromPath ? basePath : fromPath.toLowerCase().indexOf(basePath.toLowerCase()) !== 0 ? basePath + fromPath : fromPath;
  return (result || "/") + normalizePath(path, !result);
}
function invariant(value, message) {
  if (value == null) {
    throw new Error(message);
  }
  return value;
}
function joinPaths(from, to) {
  return normalizePath(from).replace(/\/*(\*.*)?$/g, "") + normalizePath(to);
}

/** Run a Standard Schema synchronously — the only mode search params support. */
function validateSearch(schema, raw) {
  const outcome = schema["~standard"].validate(raw);
  if (outcome instanceof Promise) throw new Error("Async Standard Schema validation is not supported for search params");
  return outcome;
}
function extractSearchParams(url) {
  const params = Object.create(null);
  url.searchParams.forEach((value, key) => {
    if (key in params) {
      if (Array.isArray(params[key])) params[key].push(value);else params[key] = [params[key], value];
    } else params[key] = value;
  });
  // Keep __proto__ as an own property on the plain object returned to callers.
  return {
    ...params
  };
}
function createMatcher(path, partial, matchFilters) {
  const [pattern, splat] = path.split("/*", 2);
  const segments = pattern.split("/").filter(Boolean);
  const len = segments.length;
  return location => {
    const locSegments = location.split("/");
    // tolerate a single leading and trailing slash, but reject empty interior
    // segments so `/foo//bar` doesn't silently match `/foo/bar` (#567)
    if (locSegments[0] === "") locSegments.shift();
    if (locSegments.length && locSegments[locSegments.length - 1] === "") locSegments.pop();
    if (locSegments.includes("")) return null;
    const lenDiff = locSegments.length - len;
    if (lenDiff < 0 || lenDiff > 0 && splat === undefined && !partial) {
      return null;
    }
    const match = {
      path: len ? "" : "/",
      params: {}
    };
    const filters = matchFilters;
    for (let i = 0; i < len; i++) {
      const segment = segments[i];
      const dynamic = segment[0] === ":";
      const locSegment = dynamic ? locSegments[i] : locSegments[i].toLowerCase();
      const key = dynamic ? segment.slice(1) : segment.toLowerCase();
      let value;
      if (dynamic && matchSegment(value = decodeParam(locSegment), filters?.[key])) {
        match.params[key] = value;
      } else if (dynamic || !matchSegment(locSegment, key)) {
        return null;
      }
      match.path += `/${locSegment}`;
    }
    if (splat) {
      const remainder = lenDiff ? locSegments.slice(-lenDiff).map(decodeParam).join("/") : "";
      if (matchSegment(remainder, filters?.[splat])) {
        match.params[splat] = remainder;
      } else {
        return null;
      }
    }
    return match;
  };
}

// Params are decoded per segment after matching, so an encoded `%2F` can't
// split a segment (#220) and `paths` round-trips. A malformed escape stays raw.
const decodeParam = segment => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

// a string filter is the segment itself; anything else not listed never matches
const matchSegment = (input, filter) => filter === undefined || (typeof filter === "function" ? filter(input) : Array.isArray(filter) ? filter.includes(input) : filter instanceof RegExp ? filter.test(input) : filter === input);
function scoreRoute(route) {
  const [pattern, splat] = route.pattern.split("/*", 2);
  const segments = pattern.split("/").filter(Boolean);
  return segments.reduce((score, segment) => score + (segment.startsWith(":") ? 2 : 3), segments.length - (splat === undefined ? 0 : 1));
}
function createMemoObject(fn) {
  const map = new Map();
  const owner = getOwner();
  return new Proxy({}, {
    get(_, property) {
      if (!map.has(property)) {
        runWithOwner(owner, () => map.set(property, createMemo(() => fn()[property])));
      }
      return map.get(property)();
    },
    getOwnPropertyDescriptor() {
      return {
        enumerable: true,
        configurable: true
      };
    },
    ownKeys() {
      return Reflect.ownKeys(fn());
    },
    has(_, property) {
      return property in fn();
    }
  });
}
function mergeSearchString(search, params) {
  const merged = new URLSearchParams(search);
  Object.entries(params).forEach(([key, value]) => {
    if (value == null || value === "" || value instanceof Array && !value.length) {
      merged.delete(key);
    } else {
      if (value instanceof Array) {
        // Delete all instances of the key before appending
        merged.delete(key);
        value.forEach(v => {
          merged.append(key, String(v));
        });
      } else {
        merged.set(key, String(value));
      }
    }
  });
  const s = merged.toString();
  return s ? `?${s}` : "";
}
function expandOptionals(pattern) {
  let match = /(\/?\:[^\/]+)\?/.exec(pattern);
  if (!match) return [pattern];
  let prefix = pattern.slice(0, match.index);
  let suffix = pattern.slice(match.index + match[0].length);
  const prefixes = [prefix, prefix += match[1]];

  // This section handles adjacent optional params. We don't actually want all permuations since
  // that will lead to equivalent routes which have the same number of params. For example
  // `/:a?/:b?/:c`? only has the unique expansion: `/`, `/:a`, `/:a/:b`, `/:a/:b/:c` and we can
  // discard `/:b`, `/:c`, `/:b/:c` by building them up in order and not recursing. This also helps
  // ensure predictability where earlier params have precidence.
  while (match = /^(\/\:[^\/]+)\?/.exec(suffix)) {
    prefixes.push(prefix += match[1]);
    suffix = suffix.slice(match[0].length);
  }
  return expandOptionals(suffix).reduce((results, expansion) => [...results, ...prefixes.map(p => p + expansion)], []);
}
function setFunctionName(obj, value) {
  Object.defineProperty(obj, "name", {
    value,
    writable: false,
    configurable: false
  });
  return obj;
}

/**
 * Claimed forms are handed to this slot instead of the claims importing the
 * action module: the action side installs it on first action creation (see
 * data/action.ts), where form `aria-busy` state lives, so an app that never
 * creates an action never pulls the data layer in through its claims.
 */
let formClaim;
function setFormClaimHandler(handler) {
  formClaim = handler;
}

/**
 * The compiler claims every `a[href]` and `form[action]` at creation, and the
 * runtime re-claims on `href`/`action` writes and after a server-component
 * morph changes the element. Forms go to the action layer's slot above, which
 * re-applies `aria-busy` while their action is in flight. This consumer gives each router-managed anchor the link-state
 * vocabulary without a wrapper component:
 *
 * - `aria-current="page"` — the location matches the link exactly, query
 *   included (parameter order aside)
 * - `data-active` — pathname exact or prefix match (the router's root, its
 *   base path, exact only)
 * - `data-pending` — the link is the target of an in-flight navigation;
 *   opt-in through `createRouter({ links: pendingLinks })`. Without the
 *   plugin, claims never read pending state and the sweep does not track it.
 *
 * The matching rule is `linkMatcher`, shared with `useLinkState`. The router
 * only touches an `aria-current` it wrote itself: one the author set (a
 * stepper's `"step"`, a static `"page"`) is left in place, current or not.
 *
 * Elements are claimed at creation, so late mounts (`<Show>`, `<For>`,
 * portals) are correct immediately. One render effect (owned by the router)
 * subscribes to the location and sweeps a registry of claimed anchors —
 * anchors themselves carry no reactive machinery, just a registry entry
 * removed by their creating owner's cleanup. State is applied once at claim
 * so it is correct before the next navigation; re-claims (an `href` write)
 * are the same one-shot untracked refresh, reading the element's current
 * `href` from the DOM.
 */
function setupLinkClaims(router, explicitLinks, links) {
  const basePath = router.base.path();
  const plugin = links && links(router, basePath);
  const serverState = hasServerLinkState();
  // per-element record; `owned` is whether the `aria-current` on the element
  // is the router's, so it never writes over or removes an authored one
  const claimed = new WeakMap();
  const registry = new Set();
  function isSvg(el) {
    return el.namespaceURI === "http://www.w3.org/2000/svg";
  }

  /** The anchor's resolved URL when the router manages it, else `undefined`. */
  function managedUrl(a) {
    if (explicitLinks && !a.hasAttribute("link")) return;
    const svg = isSvg(a);
    // claims fire at creation while the element is still in the template's
    // inert fragment, where the `href` property is not resolved — resolve the
    // raw attribute against the live document instead
    return managedLinkUrl({
      href: svg ? a.href.baseVal : a.getAttribute("href"),
      target: svg ? a.target.baseVal : a.target,
      rel: a.getAttribute("rel"),
      download: a.hasAttribute("download"),
      link: true
    }, false, document.baseURI, window.location.origin, basePath);
  }
  const match = locationMatcher(router, basePath);
  function linkState(a) {
    // read reactive sources unconditionally so the owning effect stays
    // subscribed even while the anchor is not router-managed
    router.location;
    const routing = plugin && plugin.track();
    const url = managedUrl(a);
    const target = url && url.pathname + url.search;
    // no per-anchor `end` opt-out like useLinkState has
    const {
      active,
      current
    } = match(target);
    const pending = !!routing && plugin.pending(target);
    return {
      active,
      pending,
      current
    };
  }
  function apply(a, rec, {
    active,
    pending,
    current
  }) {
    active ? a.setAttribute("data-active", "") : a.removeAttribute("data-active");
    if (plugin) pending ? a.setAttribute("data-pending", "") : a.removeAttribute("data-pending");
    // Ownership is read against the element, not just the record. A
    // server-component morph resets attributes to the frame's HTML, which
    // carries no router link state, then re-claims: an owned value that
    // went missing is re-applied, while a value the morph restored from the
    // server HTML (or the author wrote since) is authored and left alone.
    const value = a.getAttribute("aria-current");
    if (rec.owned && value !== null && value !== "page") rec.owned = false;else if (current) {
      if (value === null) {
        a.setAttribute("aria-current", "page");
        rec.owned = true;
      }
    } else if (rec.owned) {
      if (value !== null) a.removeAttribute("aria-current");
      rec.owned = false;
    }
  }
  const refresh = (a, rec) => untrack(() => apply(a, rec, linkState(a)));

  // The one subscription for every anchor: compute tracks the sources
  // linkState derives from (with the plugin, its pending read — the
  // in-flight target is readable in the effect phase because the isRouting
  // write flushes after the target is assigned), the effect phase sweeps the
  // registry untracked.
  //
  // `transparent` keeps the effect invisible to the hydration id scheme.
  // This setup is client-only, so an id-consuming node here has no server
  // counterpart and every subsequent hydration id would shift by one child
  // slot — lazy-route lookups miss and hydration leaves server nodes
  // unclaimed. (The option is honored by the runtime but missing from the
  // published EffectOptions type, hence the cast.)
  createRenderEffect(() => (router.location.pathname, router.location.search, plugin && plugin.track()), () => registry.forEach(a => refresh(a, claimed.get(a))), {
    transparent: true
  });
  onCleanup(registerElementClaim(node => {
    const name = node.nodeName.toUpperCase();
    if (name === "FORM") return formClaim && formClaim(node);
    if (name !== "A") return;
    const a = node;
    // re-claim (href changed): the claiming write runs inside another
    // effect, so refresh without leaking subscriptions into it
    const existing = claimed.get(a);
    if (existing) return refresh(a, existing);
    const rec = {
      owned: (serverState && a.isConnected) && a.getAttribute("aria-current") === "page" && a.hasAttribute("data-active")
    };
    claimed.set(a, rec);
    // claims fire during component setup, so an owner is present in
    // practice to bound the registry entry's lifetime; without one, state
    // is still applied once at creation
    if (getOwner()) {
      registry.add(a);
      onCleanup(() => registry.delete(a));
    }
    // A hydrating anchor already carries the server's state for the location
    // hydrating now, unless the server skipped it for an authored
    // `aria-current`. Skipping the refresh keeps URL resolution off the load
    // path; the sweep resolves it on the first routing change.
    refresh(a, rec);
  }));
}
/** A link's resolved URL when the router manages it, else `undefined`. */
function managedLinkUrl(a, explicitLinks, page, origin, basePath) {
  if (a.target || !a.href || a.download) return;
  if (a.rel && a.rel.split(/\s+/).includes("external")) return;
  // server pages resolve root-relative hrefs against `origin`, so plain ones skip `URL`
  let url = undefined;
  if (!url) {
    let parsed;
    try {
      parsed = new URL(a.href, page);
    } catch {
      return;
    }
    if (parsed.origin !== origin) return;
    url = parsed;
  }
  if (!isUnderBase(url.pathname, basePath)) return;
  return url;
}

/** Matches targets against the router's location, sharing its parse until it changes. */
function locationMatcher(router, basePath) {
  let matched;
  let match;
  return (target, comparable) => {
    const location = router.location;
    const key = location.pathname + location.search;
    if (key !== matched) {
      matched = key;
      match = linkMatcher(location, basePath);
    }
    return match(target, comparable);
  };
}

/**
 * App bundlers define this (`"true"` when server components are on, including
 * `'external'`, otherwise `"false"`). Not assigned here: the published build
 * keeps the `typeof` check so they can fold the fallback away.
 */

/**
 * The submit delegation consults this slot instead of importing the action
 * module: the action side installs its handler on first action creation
 * (see data/action.ts), so an app that never creates an action never pulls
 * the data layer into its bundle through the router's event wiring.
 */

let formHandler;
function setRouterFormHandler(handler) {
  formHandler = handler;
}

/**
 * Link preload strategies reach route preloading through this slot instead
 * of the event wiring importing it: a strategy installs it when it runs (see
 * preload.ts), so an app with no strategy and no `usePreloadRoute` never
 * ships route preloading.
 */
let linkPreloader;
function setupNativeEvents({
  preload,
  explicitLinks = false,
  actionBase = "/_server"
} = {}) {
  return router => {
    const basePath = router.base.path();
    const navigateFromRoute = router.navigatorFactory(router.base);
    function isSvg(el) {
      return el.namespaceURI === "http://www.w3.org/2000/svg";
    }
    function handleAnchor(evt) {
      if (evt.defaultPrevented || evt.button !== 0 || evt.metaKey || evt.altKey || evt.ctrlKey || evt.shiftKey) return;
      return findAnchor(evt);
    }

    // no button or modifier gate: focus and touch events carry neither
    function findAnchor(evt) {
      const a = evt.composedPath().find(el => el instanceof Node && el.nodeName.toUpperCase() === "A");
      const url = a && anchorUrl(a);
      return url && [a, url];
    }

    /** The anchor's URL when the router manages it, else `undefined`. */
    function anchorUrl(a) {
      if (explicitLinks && !a.hasAttribute("link")) return;
      const svg = isSvg(a);
      const href = svg ? a.href.baseVal : a.href;
      const target = svg ? a.target.baseVal : a.target;
      if (target || !href && !a.hasAttribute("state")) return;
      const rel = (a.getAttribute("rel") || "").split(/\s+/);
      if (a.hasAttribute("download") || rel.includes("external")) return;

      // a clone from a `<template>` keeps a raw `href` until it is adopted (#704)
      const url = new URL(href, document.baseURI);
      // Skip non-http(s) schemes (blob:, mailto:, tel:, data:, ...). blob: URLs
      // inherit the page origin, so the origin check below won't reject them. #382
      if (url.protocol !== "https:" && url.protocol !== "http:") return;
      if (url.origin !== window.location.origin || !isUnderBase(url.pathname, basePath)) return;
      return url;
    }
    function handleAnchorClick(evt) {
      const res = handleAnchor(evt);
      if (!res) return;
      const [a, url] = res;
      const to = router.parsePath(url.pathname + url.search + url.hash);
      const state = a.getAttribute("state");
      evt.preventDefault();
      // Only a click the router acts on joins the event's interaction: this
      // listener hears every click on the document.
      dispatchAsInteraction(evt, () => navigateFromRoute(to, {
        resolve: false,
        replace: a.hasAttribute("replace"),
        scroll: !a.hasAttribute("noscroll"),
        state: state ? JSON.parse(state) : undefined
      }));
    }
    function handleFormSubmit(evt) {
      if (formHandler) return formHandler(evt, router, actionBase);
      // No form handler means no action module in the client graph at all
      // (e.g. server components binding forms straight to server functions).
      // A POST to a url under actionBase is self-describing, so delegation
      // is still sufficient: intercept synchronously — the no-JS treatment
      // is reserved for clients with no JS — capture the FormData, and load
      // the handler lazily. Apps that never submit one never load it.
      if (evt.defaultPrevented) return;
      const form = evt.target;
      const ref = evt.submitter && evt.submitter.hasAttribute("formaction") ? evt.submitter.getAttribute("formaction") : form.getAttribute("action");
      if (!ref || ref.startsWith("https://action/")) return;
      const url = new URL(ref, document.baseURI);
      const path = router.parsePath(url.pathname + url.search);
      if (!path.startsWith(actionBase) || form.method.toUpperCase() !== "POST") return;
      // The import sits inside the check so bundlers drop the server-forms
      // chunk. An early return above a still-present import() does not.
      // Missing stays off: an undefined constant does not fold.
      if (typeof __SOLID_SERVER_COMPONENTS__ !== "undefined" && __SOLID_SERVER_COMPONENTS__) {
        evt.preventDefault();
        const data = new FormData(form, evt.submitter);
        Promise.resolve().then(function () { return serverForms; }).then(m => m.submitServerForm(router, path, form, data));
      }
    }
    const handleSubmit = evt => dispatchAsInteraction(evt, () => handleFormSubmit(evt));

    // ensure delegated event run first
    delegateEvents(["click", "submit"]);
    document.addEventListener("click", handleAnchorClick);
    document.addEventListener("submit", handleSubmit);
    onCleanup(() => {
      document.removeEventListener("click", handleAnchorClick);
      document.removeEventListener("submit", handleSubmit);
    });
    // the pre-strategy boolean option is ignored (a dev warning names it)
    if (preload && preload !== true) [].concat(preload).forEach(strategy => strategy({
      anchor: findAnchor,
      url: anchorUrl,
      preload: (url, data) => linkPreloader(router, url, data)
    }));
  };
}

// ---------------------------------------------------------------------------
// RoutePaths<R> — the proxy's type, derived from the route tree
// ---------------------------------------------------------------------------

/** Collects a maximal run of required params (and a trailing splat) into one call's argument tuple. */

/** The search param types a route end carries: input builds URLs, output is what parsing returns. */

/** Terminating calls available on every route end: zero-arg, or search object plus optional hash. */

/**
 * Sees through a lazy `children` thunk: the routes the import's promise
 * resolves to (its `default` or `routes` export, matching the runtime) type
 * exactly like inline children. Only tables genuinely built at runtime —
 * where the thunk's return type is a plain `RouteDefinition[]` — degrade to
 * untyped, definitionally.
 */

/**
 * Sibling routes that share a param prefix (`/posts/:id`, `/posts/:id/edit`)
 * each contribute a call at that node, and a call on an intersection of
 * function types resolves to its first overload only. So the call reads its
 * result back through `this` — the whole intersection — where the
 * continuations of every sibling with the same arity have merged.
 */

/**
 * The type of a router instance's `paths` proxy for a given route tree.
 * Requires the tree to be a literal tuple (`as const` or a `const` type
 * param); non-literal trees fall back to an untyped proxy.
 */

/** Extracts the params record a paths node binds, as runtime (string-valued) params. */

// ---------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------

const encodeParam = value => String(value).split("/").map(encodeURIComponent).join("/");

/**
 * The global Href brand (`@solidjs/web` reads the same registry symbol).
 * On a paths node it holds the logical path — the routable pathname before
 * `renderPath` decorates it for display (eg. hash mode's `#` prefix) — so
 * `navigate()` and `redirect()` can route the node while `toString()` keeps
 * yielding the display href for the DOM.
 */
const HREF = Symbol.for("solid.Href");

/**
 * Creates the runtime path proxy. It is instance-scoped: `renderPath` comes
 * from the router's history adapter (eg. hash routing prefixes `#`), and
 * `base` is baked into every produced path.
 */
function createPathsProxy(renderPath = p => p, base = "") {
  const toHref = (pathname, suffix = "") => renderPath(pathname || "/") + suffix;
  function node(pathname) {
    const build = (...args) => {
      let path = pathname;
      for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (typeof arg === "object" && arg !== null) {
          // a search object terminates; an optional hash string may follow
          const hash = typeof args[i + 1] === "string" ? `#${args[i + 1]}` : "";
          return toHref(path, mergeSearchString("", arg) + hash);
        }
        path += `/${encodeParam(arg)}`;
      }
      // zero-arg calls terminate; param-only calls stay chainable
      return args.length ? node(path) : toHref(path);
    };
    return new Proxy(build, {
      get(_, prop) {
        if (prop === "toString" || prop === Symbol.toPrimitive) return () => toHref(pathname);
        if (typeof prop === "symbol") return prop === HREF ? pathname || "/" : undefined;
        return node(`${pathname}/${prop}`);
      }
    });
  }
  return node(normalizePath(base));
}

// The light half of server component routes: the brand the router core reads
// off a route `component`, and the derivation of a route's call arguments.
// Deliberately free of `query`/`dynamicComponent` — routing.ts imports this module,
// and routing.ts is in every app's eager graph. The heavy half (the helper
// that builds the branded component) lives in serverRouteComponent.ts and only
// enters a bundle when an app calls `serverRouteComponent()`.

const SERVER_ROUTE = Symbol("solid-router.serverRoute");

/**
 * What `serverRouteComponent()` attaches to the route component it returns, and
 * what the router core drives it through: `call` is the query-wrapped server
 * function (preload and single-flight collection warm/collect through it),
 * `render` mounts the resolved server component for the current args with
 * the route's props (`children` is the outlet).
 */

/** The brand carried by a route component built with `serverRouteComponent()`, if any. */
function serverRouteOf(component) {
  return component?.[SERVER_ROUTE];
}

/**
 * Derive a server route's call arguments from a match: the match's params
 * (this route's pattern and its ancestors' — never a child's) and the route's
 * `search` schema output when one is declared. Reads `query` only when a
 * schema exists, so a search-agnostic route never tracks the query string.
 */
function serverRouteArgs(route, params, query) {
  const schema = route.key?.search;
  if (schema) {
    const raw = {
      ...query
    };
    const outcome = validateSearch(schema, raw);
    // Issues leave the raw values in place, matching useSearchParams: search
    // strings are user input, so defaults belong in the schema itself.
    return {
      params: {
        ...params
      },
      search: outcome.issues ? raw : outcome.value
    };
  }
  // No schema: leave the key out rather than carrying `search: undefined` —
  // the args are sent as plain JSON by default and the runtime's JSON-safety
  // check rejects explicit `undefined` (#615). Destructuring on the server
  // reads the same either way, and the args-memo equality treats an absent
  // key and undefined alike.
  return {
    params: {
      ...params
    }
  };
}
const shallowEqual = (a, b) => a === b || !!a && !!b && typeof a === "object" && typeof b === "object" && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => a[k] === b[k]);

/**
 * Structural equality for the args memo: a navigation produces fresh match
 * objects even when this level's params are unchanged, and an equal call
 * must not re-enter the source (and refetch).
 */
function serverRouteArgsEqual(a, b) {
  return shallowEqual(a.params, b.params) && shallowEqual(a.search, b.search);
}

const MAX_REDIRECTS = 100;

/**
 * Resolves a write against `headed`, the location the router is heading to
 * — the integration's current value as its functional updater serves it, an
 * unflushed write of this same tick included. `undefined` means nothing to
 * write: the composer declined, or the router is already heading there (same
 * `value` and `state`). The one place the no-op rule lives, for every
 * integration (see `LocationWrite`).
 */
function resolveLocationWrite(headed, next) {
  const value = typeof next.value === "function" ? next.value(headed) : next.value;
  if (value === undefined || value === headed.value && next.state === headed.state) return;
  return {
    ...next,
    value
  };
}

/**
 * A destination composed on the location the router is heading to, resolved
 * inside the integration's write (see `LocationWrite`). Internal: the
 * navigator `useSearchParams` builds on accepts it; `Navigator` does not.
 */

/** Consider this API opaque and internal. It is likely to change in the future. */
const RouterContextObj = createContext();
const RouteContextObj = createContext();
function useOptionalContext(context) {
  try {
    return useContext(context);
  } catch {
    return undefined;
  }
}
const useRouter = () => invariant(useContext(RouterContextObj), "<A> and 'use' router primitives can be only used inside a Route.");

/**
 * Retrieves reactive `location` object useful for getting things like `pathname`.
 * 
 * @example
 * ```js
 * const location = useLocation();
 * 
 * const pathname = createMemo(() => parsePath(location.pathname));
 * ```
 */
const useLocation = () => useRouter().location;

// Encodes a static path segment like `encodeURIComponent`, but leaves RFC 3986
// pchar characters (sub-delims / ":" / "@") literal, matching how browsers
// report them in `location.pathname`. Non-ASCII characters (eg. CJK paths) are
// still percent-encoded exactly as before, since browsers encode those too.
const encodeSegment = s => encodeURIComponent(s).replace(/%(2B|40|3A|24|26|2C|3B|3D)/g, m => decodeURIComponent(m));

// ---------------------------------------------------------------------------
// Lazy route subtrees
// ---------------------------------------------------------------------------
//
// A `children` thunk (`() => import("./feature/routes")`) is a *boundary*:
// until it resolves, the compiled tree carries a param-less catch-all
// placeholder branch under the boundary's pattern (splat-scored, so static
// siblings still win). Resolution is append-only and cached per thunk, then a
// module-level version signal bumps and every `branches()` consumer
// recompiles — matches, params, and route states all react. The placeholder's
// component reads a memo of the resolution promise, which keeps the enclosing
// navigation transition pending exactly like a `lazy()` route component; its
// `preload` *is* the resolver, so hover-intent preloading kicks the table
// load through the existing component-preload path.

const lazyBoundaries = new WeakMap();
// Module scope: boundary resolution is global, deterministic state (same
// thunk -> same routes), shared by every factory instance and the server's
// flight collector. The counter is the source of truth; the client mirrors
// it into a signal for subscription. Server render is pure (signal writes
// are inert as of solid 2.0.0-rc.3): there the plain counter serves reads,
// and re-runs come from the parked computation's promise retry, not from
// reactivity.
let lazyTreeCounter = 0;
const [lazyTreeVersion, setLazyTreeVersion] = createSignal(0);

/** Reactive read of the lazy-subtree version — recompile compiled branches when it changes. */
function trackLazySubtrees() {
  return lazyTreeVersion();
}
function getLazyBoundary(thunk) {
  let record = lazyBoundaries.get(thunk);
  if (!record) lazyBoundaries.set(thunk, record = {
    thunk
  });
  return record;
}

/**
 * Kicks (or joins) a boundary's resolution. Returns the resolved routes
 * synchronously once available, the in-flight promise otherwise.
 *
 * Failure contract (same as solid's lazy(), 2.0.0-rc.1: the platform
 * re-fetches a failed dynamic import): each client router's async boundary
 * reader retains the rejection as reactive error status, so the destination
 * error boundary receives it without refiring the import. The shared record
 * holds that rejection through the current turn for concurrent readers, then
 * clears so a later tracked retry — boundary reset() or a new navigation —
 * starts a fresh import. Server records are shared across requests and hold
 * nothing, so each request retries. Commit is always async — even for thunks
 * returning arrays — so the version bump never writes a signal from inside a
 * render computation.
 */
function resolveLazySubtree(record) {
  if (record.resolved) return record.resolved;
  if (record.error !== undefined) {
    if (!record.sweep) {
      record.sweep = true;
      queueMicrotask(() => record.error = record.sweep = undefined);
    }
    throw record.error;
  }
  return record.promise ||= Promise.resolve(record.thunk()).then(m => {
    const routes = Array.isArray(m) ? m : m.default || m.routes || [];
    record.resolved = routes;
    lazyTreeCounter++;
    setLazyTreeVersion(lazyTreeCounter);
    return record.resolved;
  }, e => {
    // ?? Error(): a held undefined would read as "no failure" and refire
    {
      record.error = e ?? new Error();
      record.sweep = true;
      // Existing per-router async readers retain the rejection in their
      // reactive error status. Hold the shared record through this turn so
      // concurrent readers receive the same failure, then permit remounts
      // and boundary resets to create a fresh import attempt.
      queueMicrotask(() => record.error = record.sweep = undefined);
    }
    record.promise = undefined;
    throw e;
  });
}

/**
 * The unresolved boundaries in a match chain. Rendering gates on these (the
 * route-states memo suspends until they land — see routers/components.tsx)
 * and the server's flight collector awaits them before its preload pass.
 */
function unresolvedLazyMatches(matches) {
  const pending = [];
  for (const match of matches) if (match.route.lazy && !match.route.lazy.resolved) pending.push(match.route.lazy);
  return pending;
}
function createLazyPlaceholder(pattern, record) {
  // The placeholder never renders and needs no component — `matches` parks
  // on unresolved boundaries before route contexts are created (kicking the
  // resolver as it does), preloadRoute kicks it directly, and the version
  // bump swaps in the real routes. `path + "/*"` with no splat name matches
  // the boundary itself and everything beneath it without recording a param
  // (createMatcher skips empty splat names).
  const placeholderPattern = pattern + "/*";
  return {
    key: record,
    originalPath: "*",
    pattern: placeholderPattern,
    matcher: createMatcher(placeholderPattern),
    lazy: record
  };
}
function createRoutes(routeDef, base = "") {
  const {
    component,
    preload,
    children,
    info
  } = routeDef;
  const isLeaf = !children || Array.isArray(children) && !children.length;
  const shared = {
    key: routeDef,
    component,
    preload,
    info
  };
  return asArray(routeDef.path).reduce((acc, originalPath) => {
    for (const expandedPath of expandOptionals(originalPath)) {
      const path = joinPaths(base, expandedPath);
      let pattern = isLeaf ? path : path.split("/*", 1)[0];
      pattern = pattern.split("/").map(s => /^[:*]/.test(s) ? s : encodeSegment(s)).join("/");
      acc.push({
        ...shared,
        originalPath,
        pattern,
        matcher: createMatcher(pattern, !isLeaf, routeDef.matchFilters)
      });
    }
    return acc;
  }, []);
}
function createBranch(routes, index = 0) {
  return {
    routes,
    score: scoreRoute(routes[routes.length - 1]) * 10000 - index,
    matcher(location) {
      const matches = [];
      for (let i = routes.length - 1; i >= 0; i--) {
        const route = routes[i];
        const match = route.matcher(location);
        if (!match) {
          return null;
        }
        matches.unshift({
          ...match,
          route
        });
      }
      return matches;
    }
  };
}
function asArray(value) {
  return Array.isArray(value) ? value : [value];
}
function createBranches(routeDef, base = "", stack = [], branches = []) {
  const routeDefs = asArray(routeDef);
  for (let i = 0, len = routeDefs.length; i < len; i++) {
    const def = routeDefs[i];
    if (def && typeof def === "object") {
      // absent and explicitly `undefined` paths are the same pathless route
      if (def.path === undefined) def.path = "";
      const routes = createRoutes(def, base);
      for (const route of routes) {
        stack.push(route);
        let children = def.children;
        if (typeof children === "function") {
          const record = getLazyBoundary(children);
          if (record.resolved) {
            children = record.resolved;
          } else {
            // unresolved boundary: a catch-all placeholder holds its ground
            stack.push(createLazyPlaceholder(route.pattern, record));
            branches.push(createBranch([...stack], branches.length));
            stack.pop();
            stack.pop();
            continue;
          }
        }
        const isEmptyArray = Array.isArray(children) && children.length === 0;
        if (children && !isEmptyArray) {
          createBranches(children, route.pattern, stack, branches);
        } else {
          const branch = createBranch([...stack], branches.length);
          branches.push(branch);
        }
        stack.pop();
      }
    }
  }

  // Stack will be empty on final return
  return stack.length ? branches : branches.sort((a, b) => b.score - a.score);
}
function getRouteMatches(branches, location) {
  for (let i = 0, len = branches.length; i < len; i++) {
    const match = branches[i].matcher(location);
    if (match) {
      return match;
    }
  }
  return [];
}
function mergeParams(matches) {
  const params = {};
  for (let i = 0; i < matches.length; i++) {
    Object.assign(params, matches[i].params);
  }
  return params;
}
function createLocation(path, state, queryWrapper) {
  const url = createMemo((prev = new URL(mockBase)) => {
    const path_ = path();
    try {
      // anchor rooted paths against the origin explicitly - a path with
      // doubled leading slashes would otherwise parse as protocol-relative
      return new URL(path_[0] === "/" ? mockBase + path_ : path_, mockBase);
    } catch (err) {
      return prev;
    }
  }, {
    equals: (a, b) => a.href === b.href,
    ...(DEV)
  });
  const pathname = createMemo(() => url().pathname);
  const search = createMemo(() => url().search);
  const hash = createMemo(() => url().hash);
  // Pathname and hash changes do not affect the query.
  const queryFn = createMemo(() => extractSearchParams(new URL(search(), mockBase)));
  return {
    get pathname() {
      return pathname();
    },
    get search() {
      return search();
    },
    get hash() {
      return hash();
    },
    get state() {
      return state();
    },
    get key() {
      return "";
    },
    query: queryWrapper ? queryWrapper(queryFn) : createMemoObject(queryFn)
  };
}
function getIntent() {
  return useOptionalContext(RouterContextObj)?.intent?.();
}
let inPreloadFn = false;
function getInPreloadFn() {
  return inPreloadFn;
}
function setInPreloadFn(value) {
  inPreloadFn = value;
}
function createRouterContext(integration, branches, getContext, options = {}) {
  let submissions;
  // Settled submissions belong to the page that made them: every client
  // location write (navigate, redirect hop, back/forward) clears them in the
  // write's own tick, so the clear commits with that navigation and the old
  // page keeps showing them while it is pending. An action that navigates
  // still shows its outcome: its record is added at its transition's
  // commit, after the clear its navigation carried.
  {
    const write = integration.signal[1];
    integration.signal[1] = next => (submissions && submissions[1]([]), write(next));
  }
  const {
    signal: [source, setSource],
    utils = {}
  } = integration;
  const parsePath = utils.parsePath || (p => p);
  const renderPath = utils.renderPath || (p => p);
  // An empty slot until `useBeforeLeave` installs the guard on first use.
  const beforeLeave = utils.beforeLeave || {};
  const basePath = resolvePath("", options.base || "");
  const initialSource = untrack(source);
  if (basePath === undefined) {
    throw new Error(`${basePath} is not a valid base path`);
  } else if (basePath && !initialSource.value) {
    setSource({
      value: basePath,
      replace: true,
      scroll: false,
      _navigation: 1
    });
  }

  // The flushed world — what `latest(source)` answers — as the location's own
  // memo sees it: it recomputes under the transition that carries a write,
  // never for a write of this same tick (A28).
  let flushed = initialSource;
  const location = createLocation(() => (flushed = source()).value, () => source().state, utils.queryWrapper);

  // NotReadyError's source must be a reactive async node, not the raw
  // Promise. Keep one reader per boundary for this router owner so rejection
  // is delivered through the graph's error channel and resolution wakes the
  // parked matches computation. `transparent`: the reader exists on the
  // client only (the server parks `matches` on the promise directly), so it
  // must not take a hydration id the server never allocated.
  const routerOwner = getOwner();
  const lazyReaders = new WeakMap();
  const readLazySubtree = record => {
    let read = lazyReaders.get(record);
    if (!read) {
      read = runWithOwner(routerOwner, () => createMemo(() => {
        const result = resolveLazySubtree(record);
        return result instanceof Promise ? result.then(() => undefined) : undefined;
      }, {
        transparent: true,
        ...(DEV && {
          name: "lazyRoutes"
        })
      }));
      lazyReaders.set(record, read);
    }
    return read();
  };
  const matchPath = pathname => getRouteMatches(branches(), options.transformUrl ? options.transformUrl(pathname) : pathname);
  const matches = createMemo(() => {
    const m = matchPath(location.pathname);
    // An unresolved lazy subtree parks readers on not-ready semantics — the
    // navigation transition (or the SSR stream) holds until the table lands.
    // NotReadyError (not a returned promise) because a match chain is full
    // of component functions the hydration serializer must never see. The
    // recompute comes from the version-signal dependency on the client and
    // from the carried promise's retry on the server; a boundary nested
    // inside a boundary just parks the recomputed chain again.
    const pending = unresolvedLazyMatches(m);
    if (pending.length) {
      {
        // On the client the source must be a reactive async node so transition
        // settlement and rejection delivery remain inside the signals graph.
        for (const boundary of pending) readLazySubtree(boundary);
      }
    }
    return m;
  }, DEV);
  const headedLocation = () => flushed;
  // A flushed navigation write whose settle has not run is still in flight.
  const unsettled = change => change._navigation !== undefined && !!integration.settled && !integration.settled(change);
  const transitionIntent = () => {
    const head = headedLocation();
    if (!unsettled(head)) return;
    const navigation = head._navigation;
    return navigation === -1 ? "native" : navigation && navigation > 0 ? "navigate" : undefined;
  };
  const buildParams = () => mergeParams(matches());
  const wrapParams = utils.paramsWrapper ? getParams => utils.paramsWrapper(getParams, branches) : getParams => createMemoObject(getParams);
  const params = wrapParams(buildParams);
  const baseRoute = {
    pattern: basePath,
    params,
    path: () => basePath,
    outlet: () => null,
    resolvePath(to) {
      return resolvePath(basePath, to);
    }
  };
  return {
    base: baseRoute,
    location,
    params,
    wrapParams,
    intent: transitionIntent,
    _source: source,
    _owner: routerOwner,
    _routeOwner: getContext,
    _match: matchPath,
    renderPath,
    parsePath,
    navigatorFactory,
    matches,
    beforeLeave,
    singleFlight: options.singleFlight === undefined ? true : options.singleFlight,
    get submissions() {
      return submissions ||= createSignal([], {
        ownedWrite: true
      });
    }
  };
  function navigateFromRoute(route, to, options) {
    // Untrack in case someone navigates in an effect - don't want to track `reference` or route paths
    untrack(() => {
      if (typeof to === "number") {
        if (!to) ; else if (utils.go) {
          utils.go(to);
        } else {
          DEV && console.warn("Router integration does not support relative routing");
        }
        return;
      }
      const {
        replace,
        resolve,
        scroll,
        state: nextState
      } = {
        replace: false,
        resolve: true,
        scroll: true,
        ...options
      };
      const resolveTarget = to => {
        // Display hrefs can still arrive as plain strings: terminating paths
        // calls type as `string`, and redirect Location headers round-trip
        // through here. Under hash mode those start with `#` — a spelling no
        // logical path uses — so map them back through the integration's
        // parser, exactly like the anchor click handler does. Elsewhere
        // parsePath is identity and `#...` keeps its URL meaning below.
        if (to[0] === "#") to = parsePath(to);
        // A string means what the same string means as an href. Leading "/"
        // stays base-prefixed; anything else resolves URL-style against the
        // current location — `new URL` collapses `..` and handles `?`/`#`-only
        // references natively (#502). A cross-origin result (scheme or
        // protocol-relative input) falls through as unroutable.
        if (!resolve) return resolvePath((!to || to[0] === "?") && location.pathname || "", to);
        if (to[0] === "/") return route.resolvePath(to);
        const url = new URL(to, mockBase + location.pathname + location.search + location.hash);
        return url.origin === mockBase ? url.pathname + url.search + url.hash : undefined;
      };
      const unroutable = to => new Error(`Path '${to}' is not a routable path`);

      // The flushed world: the pending navigation when one is held, else the
      // committed location. Hop depth, the history policy a hop inherits and
      // the destination the leave guard is told all read it. A write of this
      // same tick is not in it (A28) — see `compose` below.
      //
      // A redirect hop: the previous navigation's write has not settled — it
      // is still held, or a guard is redirecting in its landing flush — so its
      // destination was never shown.
      const headed = headedLocation();

      // A composed target (`setSearchParams`) is a function of where the
      // router is heading, an unflushed write of this tick included. Only
      // the integration's functional updater serves that value, so the
      // destination is resolved inside the write; `resolvedTo` here is the
      // flushed world's reading of it — what the leave guard is asked about,
      // and what the server (which never has an unflushed write) redirects to.
      let compose;
      let resolvedTo;
      // A paths node carries its logical path under the Href brand — read
      // that rather than coercing: toString() renders the *display* href
      // (eg. hash mode's `#` prefix), which is for the DOM, not for routing.
      // Foreign Href-branded values without the slot still coerce. The node
      // is callable, so the brand is checked ahead of the composer form.
      const href = typeof to !== "string" ? to[HREF] : undefined;
      if (href === undefined && typeof to === "function") {
        const build = to;
        compose = headed => {
          const raw = build(headed);
          const resolved = resolveTarget(raw);
          if (resolved === undefined) throw unroutable(raw);
          return resolved;
        };
        resolvedTo = compose(headed);
      } else {
        if (typeof to !== "string") to = href || to.toString();
        resolvedTo = resolveTarget(to);
        if (resolvedTo === undefined) throw unroutable(to);
      }
      const navigationDepth = !isServer && headed._navigation !== undefined && headed._navigation > 0 && unsettled(headed) ? headed._navigation : 0;
      if (navigationDepth >= MAX_REDIRECTS) {
        throw new Error("Too many redirects");
      }
      if (isServer) ; else if (!isUnderBase(resolvedTo, basePath)) {
        // a full path outside the base is another document, as for anchors and redirects
        window.location.href = resolvedTo;
      } else if (!beforeLeave.current || beforeLeave.current.confirm(resolvedTo, options)) {
        // Heading there already (same value and state) writes nothing — the
        // integration decides that against the updater's `headed`, so a
        // navigation issued behind another write of the same tick compares
        // with that write, not with the flushed world.
        runWithOwner(null, () => setSource({
          value: compose || resolvedTo,
          state: nextState,
          replace: navigationDepth ? headed.replace : replace,
          scroll: navigationDepth ? headed.scroll : scroll,
          _navigation: navigationDepth + 1
        }));
      }
    });
  }
  function navigatorFactory(route) {
    // Workaround for vite issue (https://github.com/vitejs/vite/issues/3803)
    route = route || useOptionalContext(RouteContextObj) || baseRoute;
    return (to, options) => navigateFromRoute(route, to, options);
  }
}
function createRouteContext(router, parent, outlet, match, matches = () => [match()]) {
  const {
    base,
    location,
    wrapParams
  } = router;
  const {
    pattern,
    component,
    preload
  } = match().route;
  const path = createMemo(() => match().path);
  // Params scoped to this route's lifetime. `matches` is expected to retain
  // its last valid value while this route is being torn down, so outgoing
  // components and preloads never observe another route's params.
  const params = wrapParams(() => mergeParams(matches()));
  component?.preload?.();
  const prevInPreloadFn = inPreloadFn;
  inPreloadFn = true;
  let data;
  try {
    data = preload ? preload({
      params,
      location,
      intent: router.intent?.() || "initial"
    }) : undefined;
  } finally {
    inPreloadFn = prevInPreloadFn;
  }
  const route = {
    parent,
    pattern,
    params,
    path,
    outlet: () => {
      if (!component) return outlet();
      const routeProps = {
        params,
        location,
        data,
        get children() {
          return outlet();
        }
      };
      // A `serverRouteComponent()` route: the router derives the call from
      // the match — THIS level's params (never a child's) and the declared
      // search output — and mounts through the brand. Structural equality
      // keeps a navigation that leaves this level's args unchanged from
      // re-entering the call. See serverRouteComponent.ts.
      const server = serverRouteOf(component);
      if (server) {
        const args = createMemo(() => serverRouteArgs(match().route, match().params, location.query), {
          equals: serverRouteArgsEqual
        });
        return server.render(args, routeProps);
      }
      return createComponent(component, routeProps);
    },
    resolvePath(to) {
      return resolvePath(base.path(), to, path());
    }
  };
  return route;
}
const LocationHeader = "Location";
const REDIRECT_STATUSES = /* #__PURE__ */new Set([301, 302, 303, 307, 308]);
const PRELOAD_TIMEOUT$2 = 5000;
const CACHE_TIMEOUT = 180000;
const responseBodyHeaders = /* #__PURE__ */new Set(["content-type", "content-length", "content-encoding", "transfer-encoding", "content-disposition", "content-language", "content-location", "content-range", "accept-ranges", "etag", "last-modified", "x-revalidate"]);
// When this client booted. Flight-registry entries (takeHydrationValue)
// hold values the server computed while rendering THIS page, so their age is
// anchored here — not at whenever a late query() call happens to consume one.
const bootTime = Date.now();
// Captured at module load: a hydrating client runs a serialized node's
// compute once as a dependency trace with the global `Promise` swapped for a
// never-settling mock, and a query() read inside that trace still consumes
// and caches its flight entry. Wrapped with the global there, a settled
// entry would cache a promise that never resolves, hanging every navigation
// that reuses it.
const NativePromise = Promise;
let cacheMap = new Map();

// cleanup forward/back cache
{
  setInterval(() => {
    const now = Date.now();
    for (let [k, v] of cacheMap.entries()) {
      if (!v[4].count && now - v[0] > CACHE_TIMEOUT) {
        cacheMap.delete(k);
      }
    }
  }, 300000);
}
function getCache() {
  return cacheMap;
}

// Other keyed stores participating in the data protocols (live query
// channels) register here — revalidate() stays the one invalidation verb,
// and single-flight payloads reach every keyed store, not just the cache.
const revalidateHooks = [];
const flightHooks = [];
/** Fans a single-flight payload out to registered keyed stores (the query
 * cache itself is seeded by the caller via query.set). */
function deliverFlightData(data) {
  for (const hook of flightHooks) hook(data);
}

/**
 * Revalidates the given cache entry/entries.
 */
function revalidate(key, force = true) {
  const now = Date.now();
  cacheKeyOp(key, entry => {
    force && (entry[0] = 0); //force cache miss
    // retrigger live signals. The version is the entry's fetch stamp, and
    // a signal write of an equal value is a no-op — an entry fetched within
    // this same millisecond (a mount whose redirect lands before the clock
    // ticks) would otherwise never be told to refetch, and the surviving
    // consumer paints stale. A sweep must notify unconditionally.
    entry[4][1](v => v === now ? now + 1 : now);
  });
  const keys = key === undefined ? undefined : Array.isArray(key) ? key : [key];
  for (const hook of revalidateHooks) hook(keys, force);
}
function cacheKeyOp(key, fn) {
  key && !Array.isArray(key) && (key = [key]);
  for (let k of cacheMap.keys()) {
    if (key === undefined || matchKey(k, key)) fn(cacheMap.get(k));
  }
}
function query(fn, name) {
  // query implies GET: the router primitive is the declaration site, so a
  // server function handed to query() is wrapped with core `GET(fn)` here,
  // at query-creation (module scope) — the server half records the method
  // declaration for dispatch, the client half swaps in the GET transport.
  // An explicit `GET(fn)` already carries the declaration on the metadata
  // channel (`getServerFunctionMetadata(fn)?.method === "GET"`) and passes
  // through; non-server functions are untouched. `GET` comes through the
  // late-bound RPC seam: a reference in the graph guarantees the transport
  // registered it (references are created at module scope, ahead of the
  // module handing one to query()), so the read only misses for hand-built
  // brands that never saw the runtime — which have no transport to declare
  // on either.
  if (isServerFunction$1(fn) && !getServerFunctionMetadata$1(fn)?.method) {
    const rpc = getServerFunctionRPC();
    if (rpc) fn = rpc.GET(fn);
  }
  const cachedFn = (...args) => {
    const cache = getCache();
    // The intent is a fact about the moment of this read — which navigation
    // (if any) is asking — not a dependency of the value: `intent()` probes
    // `isPending`/`latest` of the router's location, and tracked here every
    // consumer memo would re-run as each navigation starts and lands. Under a
    // redirect that leaves a route section, the leaving section's memo is a
    // zombie the transaction is removing; dirtied through the probe's lane
    // channel it runs anyway (solid #3444), sees the entry the redirect just
    // invalidated, and fires the phantom refetch the sweep exists to avoid.
    const intent = untrack(getIntent);
    const inPreloadFn = getInPreloadFn();
    const owner = getOwner();
    const router = owner ? useRouter() : undefined;
    const navigate = router && router.navigatorFactory();
    const now = Date.now();
    const key = name + hashKey(args);
    let cached = cache.get(key);
    let tracking;
    if (getObserver() && !isServer) {
      tracking = true;
      onCleanup(() => cached[4].count--);
    }

    // A read with no navigation in flight while hydrating is claiming server
    // DOM, so it takes the cached entry at any age — the rule adoption below
    // applies to flight entries. It can come from a boundary resuming long
    // after boot, once the entry was adopted and its first reader disposed;
    // refetching there would run inside Solid's hydration trace, where fetch
    // and Promise never settle, and cache that.
    if (cached && cached[0] && (cached[0] > 0 && (intent === "native" || cached[4].count || Date.now() - cached[0] < PRELOAD_TIMEOUT$2))) {
      // A read consumes a preloaded entry once: bump the stamp and update the
      // version signal before this read tracks it, so the handoff notifies
      // other consumers but not the reader itself — re-bumping on every read
      // made consuming memos re-run per flush pass, re-adopting the still-
      // pending preload promise as superseded flights.
      const handed = cached[3] === "preload" && intent !== "preload";
      if (handed) {
        cached[0] = now;
        cached[3] = intent;
        intent === "navigate" && cached[4][1](cached[0]); // update version
      }
      if (tracking) {
        cached[4].count++;
        cached[4][0](); // track
      }
      let res = cached[1];
      if (intent !== "preload") {
        res = settle(res);
        if (!handed) {
          intent === "navigate" && cached[4][1](cached[0]); // update version
        }
      }
      inPreloadFn && "then" in res && res.catch(() => {});
      return res;
    }
    let res;
    let adopted = false;
    // Flight entries stay consumable past hydration `done` on purpose — a
    // boundary inside a deferred claim scope (a lazy route module) can
    // legitimately make its first query() call after global hydration reads
    // as done, and must adopt the promise the server DOM was rendered from
    // (#2964). Adoption slots into the cache's own freshness model as a
    // fetch that happened at boot: outside a navigation (no intent — the
    // hydration/claim case) DOM consistency wins at any age; a back/forward
    // restore honors the payload within the cache's retention window, the
    // same bar the sweep applies to entries the router fetched itself; an
    // active navigation (or its preload) accepts the payload only while a
    // real preload of the same age would still satisfy it — anything older
    // refetches instead of serving a minutes-old value on a fresh navigation.
    if ((!intent || now - bootTime < (intent === "native" ? CACHE_TIMEOUT : PRELOAD_TIMEOUT$2))) {
      const entry = takeHydrationValue(key); // hydrating
      if (entry) {
        adopted = true;
        res = entry.status === "pending" ? entry.promise : entry.status === "resolved" ? NativePromise.resolve(entry.value) : NativePromise.reject(entry.error);
      }
      // A payload too old for this intent stays in the registry: it is
      // inert while the refetched entry below lives, but a later claim
      // read (no intent) may still need it for server-DOM consistency.
    }
    if (!adopted) res = fn(...args);

    // Adopted entries are stamped at boot — when their data was actually
    // fetched — not at consumption. Later hydration reads still reuse them
    // through the claim rule above, while a navigation that comes along later
    // sees the payload's true age and refetches past PRELOAD_TIMEOUT, exactly
    // as it would for a preload performed when the server fetched the data.
    const stamp = adopted ? bootTime : now;
    if (cached) {
      cached[0] = stamp;
      cached[1] = res;
      cached[3] = intent;
      intent === "navigate" && cached[4][1](cached[0]); // update version
    } else {
      cache.set(key, cached = [stamp, res,, intent, createSignal(stamp, {
        ownedWrite: true,
        ...(DEV)
      })]);
      cached[4].count = 0;
    }
    if (tracking) {
      cached[4].count++;
      cached[4][0](); // track
    }
    if (intent !== "preload") res = settle(res);
    inPreloadFn && "then" in res && res.catch(() => {});
    return res;

    // a settled read: the response handling applied to the value or the promise
    function settle(v) {
      if (!("then" in v)) return handleResponse(false, v)(v);
      const read = v.then(handleResponse(false, v), handleResponse(true, v));
      return read;
    }
    function handleResponse(error, source, cookies) {
      return async v => {
        let enveloped;
        let hasEnveloped = false;
        if (isResponseEnvelope(v)) {
          // respond(): the value rides in memory beside the metadata
          enveloped = v.value;
          hasEnveloped = true;
          v = v.response;
        }
        if (v instanceof Response) {
          const e = getRequestEvent();
          if (e) {
            const headers = e.response.headers;
            for (const [key, value] of v.headers) {
              // Keep metadata for the query's body off the document response.
              if (responseBodyHeaders.has(key)) continue;
              if (key === "set-cookie") {
                headers.append(key, value);
              } else if (headers.get(key) !== value) headers.set(key, value);
            }
            // Each cached result contributes its cookies once per document.
            if (v.headers.has("set-cookie")) ;
          }

          // A redirect navigates (after sweeping any keys it declares), and
          // the read stays pending on the client: the navigation unmounts
          // this consumer, and resolving `undefined` instead hands a missing
          // value to whatever renders before the transition commits (a
          // downstream `.map()` crashes). The server keeps resolving — its
          // render can't await a navigation and the 302 discards the body.
          if (applyServerResponse(v, router, navigate, false)) return new Promise(() => {});
          if (hasEnveloped) v = enveloped;else if (v.body) {
            // responses the transport hands over whole (revalidation) carry a
            // codec-encoded body; anything else (a raw user Response) stays
            // whole. The decoder rides the late-bound RPC seam: only a graph
            // with server functions has codec-encoded responses to decode,
            // and only such a graph has the codec registered — a plain-fetch
            // query's raw Response passes through identically either way.
            const rpc = getServerFunctionRPC();
            if (rpc) {
              const decoded = await rpc.decodeResponse(v);
              if (decoded !== undefined) v = decoded;
            }
          }
        }
        if (error) {
          // Hydration still needs the original rejection to claim the server fallback.
          // A negative stamp marks it rejected: never fresh, still truthy.
          if (cached[1] === source) cached[0] = -1;
          throw v;
        }
        // a superseded fetch or a query.set since must not overwrite the newer value
        if (cached[1] === source) cached[2] = v;
        return v;
      };
    }
  };
  cachedFn.keyFor = (...args) => name + hashKey(args);
  cachedFn.key = name;
  return cachedFn;
}
query.get = key => {
  const cached = getCache().get(key);
  return cached[2];
};
query.set = (key, value) => {
  const cache = getCache();
  const now = Date.now();
  let cached = cache.get(key);
  if (cached) {
    cached[0] = now;
    cached[1] = Promise.resolve(value);
    cached[2] = value;
    cached[3] = "preload";
  } else {
    cache.set(key, cached = [now, Promise.resolve(value), value, "preload", createSignal(now, {
      ownedWrite: true,
      ...(DEV)
    })]);
    cached[4].count = 0;
  }
};
query.delete = key => getCache().delete(key);
query.clear = () => getCache().clear();

/**
 * The reserved `X-Revalidate` key meaning every entry — `revalidate: "*"`
 * on `@solidjs/web`'s response helpers (`REVALIDATE_ALL` there). The
 * host-independent spelling of "all", for hosts whose default is narrower
 * than this router's.
 */
/**
 * Applies a server function response's routing metadata, shared by query
 * reads and the single-flight consumer. The redirect carrier (or a real
 * redirect status's `Location`) navigates — softly within the router base,
 * otherwise as a document load — and `X-Revalidate` keys are invalidated
 * before the navigation (so the destination's preloads miss and fetch
 * fresh) and swept after it, inside the same transition, so surviving
 * consumers refetch and hold the commit. Flight data, when delivered, seeds
 * the cache between the two. A read declares nothing by default; a mutation
 * (`mutation`) with no header revalidates everything. Returns whether the
 * response redirected.
 */
function applyServerResponse(v, router, navigate, mutation, e, flightData) {
  let url = v ? v.headers.get(LocationHeader) : null;
  let carried;
  let declared = null;
  // The transport masks redirects to 200 and carries their target in a
  // header. A local Location only redirects on an actual redirect status.
  if (v && !isServer) {
    carried = decodeRedirectHeaderValue(v.headers.get(REDIRECT_HEADER));
    url = carried?.url ?? (REDIRECT_STATUSES.has(v.status) ? url : null);
    declared = v.headers.get(REVALIDATE_HEADER$1);
  }
  if (url === null && !mutation) return false;
  const sweep = mutation || declared !== null;
  const keys = declared !== null ? readRevalidateKeys(declared) : undefined;
  sweep && cacheKeyOp(keys, entry => entry[0] = 0);
  if (url !== null) {
    {
      const target = new URL(url, window.location.href);
      if (navigate && target.origin === window.location.origin) {
        // A carried redirect or a local leading slash is a full logical path
        // (the base is never added). Other URLs need the integration's
        // parser (e.g. hash history), and must round-trip to the same
        // document URL. Either way it navigates softly only under the base.
        const local = !!carried || url[0] === "/" && url[1] !== "/";
        const resolved = target.pathname + target.search + target.hash;
        const path = local ? resolved : router.parsePath(resolved);
        if (isUnderBase(path, router.base.path()) && (local || new URL(router.renderPath(path), window.location.href).href === target.href)) {
          navigate(path, {
            replace: true,
            resolve: false
          });
        } else window.location.href = target.href;
      } else window.location.href = target.href;
    }
  }
  // seed the cache — and fan the payload out to other keyed stores (live
  // query channels adopt delivered values instead of reconnecting)
  if (flightData) {
    Object.keys(flightData).forEach(k => query.set(k, flightData[k]));
    deliverFlightData(flightData);
  }
  sweep && revalidate(keys, false);
  return url !== null;
}

// Invocation count of the flight-data consumer. An action compares it across
// its mutation call to learn whether the transport already applied this
// response's metadata (and so its default revalidation pass must not run
// again and wipe the freshly seeded cache).
let flightApplications = 0;

/**
 * Registers the router as the single-flight consumer of the server function
 * transport. Subscribing is the opt-in: while registered, the transport
 * sends the `X-Single-Flight` request header on mutations and delivers the
 * folded payload here — fresh route data is seeded into the `query` cache
 * and the envelope metadata (redirect, `X-Revalidate` keys) is applied
 * before the caller sees its plain return value, whether the call came from
 * an action or straight from an event handler. The Router subscribes at
 * mount on the client unless `singleFlight={false}`. Returns the
 * unsubscribe function.
 */
function setupFlightDataConsumer(router) {
  return subscribeFlightData((data, {
    response
  }) => {
    flightApplications++;
    applyServerResponse(response, router, router.navigatorFactory(), true, undefined, data);
  });
}
const REVALIDATE_ALL = "*";

/**
 * Reads an `X-Revalidate` header value into the keys the cache ops take.
 * Named keys are prefix-matched; an empty declaration (`revalidate: []`)
 * yields `[""]`, which `matchKey` matches to nothing; the reserved `*`
 * yields `undefined` — this router's own spelling of everything, the same
 * scope an action with no declaration gets, so an author who wrote "all"
 * explicitly lands on the same path as the default.
 */
function readRevalidateKeys(value) {
  const keys = value.split(",");
  return keys.includes(REVALIDATE_ALL) ? undefined : keys;
}
function matchKey(key, keys) {
  for (let k of keys) {
    if (k && key.startsWith(k)) return true;
  }
  return false;
}

// Modified from the amazing Tanstack Query library (MIT)
// https://github.com/TanStack/query/blob/main/packages/query-core/src/utils.ts#L168
function hashKey(args) {
  return JSON.stringify(args, (_, val) => isPlainObject(val) ? Object.keys(val).sort().reduce((result, key) => {
    result[key] = val[key];
    return result;
  }, Object.create(null)) : val);
}
function isPlainObject(obj) {
  let proto;
  return obj != null && typeof obj === "object" && (!(proto = Object.getPrototypeOf(obj)) || proto === Object.prototype);
}

function Root(props) {
  const location = props.routerState.location;
  const params = props.routerState.params;
  const data = createMemo(() => props.preload && untrack(() => {
    setInPreloadFn(true);
    try {
      return props.preload({
        params,
        location,
        intent: getIntent() || "initial"
      });
    } finally {
      setInPreloadFn(false);
    }
  }));
  const RootComp = props.root;
  if (RootComp) {
    return createComponent(RootComp, {
      params: params,
      location: location,
      get data() {
        return data();
      },
      get children() {
        return props.children;
      }
    });
  }
  return props.children;
}
function Routes(props) {
  const disposers = [];
  let root;
  let prevMatches;
  // dispose the detached per-route roots when this component unmounts, otherwise
  // they stay subscribed to `matches` and crash on a later navigation (#451)
  onCleanup(() => disposers.forEach(dispose => dispose()));
  // Route roots must outlive re-runs of the `routeStates` memo below, so they
  // are created under an owner of this component rather than the memo's
  // computation (which disposes its children every time it re-runs). A
  // dedicated one, created before the memo: the roots draw hydration ids from
  // its counter, so the ids don't depend on whether the memo first parked on
  // a lazy subtree (the server's render can park where the client's doesn't).
  // `createRoot` hands back the same kind of owner `createOwner` would, minus
  // the bound `dispose` the public `createOwner` pays for (solid#4444): this
  // owner is only ever disposed with the component.
  const owner = createRoot(() => getOwner());
  const routeStates = createMemo(prev => {
    // While a lazy subtree resolves, `matches()` is not ready and this
    // computation parks with it — no route contexts are created against
    // placeholder matches.
    const nextMatches = props.routerState.matches();
    const previousMatches = prevMatches;
    let equal = previousMatches && nextMatches.length === previousMatches.length;
    const next = [];
    for (let i = 0, len = nextMatches.length; i < len; i++) {
      const prevMatch = previousMatches && previousMatches[i];
      const nextMatch = nextMatches[i];
      if (prev && prevMatch && nextMatch.route.key === prevMatch.route.key) {
        next[i] = prev[i];
      } else {
        equal = false;
        disposers[i]?.();
        runWithOwner(owner, () => createRoot(dispose => {
          disposers[i] = dispose;
          const routeKey = nextMatch.route.key;
          // Retain the last matches in which this route participated so
          // that its components and preloads never observe another
          // route's params/path while this route is being torn down.
          const matchesAtLevel = createMemo(prev => {
            const routeMatches = props.routerState.matches();
            const m = routeMatches[i];
            return m && m.route.key === routeKey ? routeMatches : prev || nextMatches;
          });
          next[i] = createRouteContext(props.routerState, next[i - 1] || props.routerState.base, createOutlet(() => routeStates()?.[i + 1]), () => matchesAtLevel()[i], matchesAtLevel);
        }));
      }
    }
    disposers.splice(nextMatches.length).forEach(dispose => dispose());
    if (prev && equal) {
      prevMatches = nextMatches;
      return prev;
    }
    root = next[0];
    prevMatches = nextMatches;
    return next;
  });
  const outlet = createOutlet(() => routeStates() && root);
  return memo(outlet);
}
const createOutlet = child => {
  // Keyed on the context's identity (#588). `when` compiles to a lazy prop
  // getter, so child() is tracked inside Show's memo — the outlet function
  // reads nothing reactive and Show owns the subtree. Levels whose context is
  // reference-reused (parent layouts) keep their subtree across navigations;
  // a changed context must re-create the provider, not just re-render under
  // it: a context value is registered once at provider creation
  // (setContext(provider, props.value)), so non-keyed reuse would leave new
  // route content reading the previous level's context.
  return () => createComponent(Show, {
    get when() {
      return child();
    },
    keyed: true,
    children: c => createComponent(RouteContextObj, {
      value: c,
      get children() {
        return c.outlet();
      }
    })
  });
};

function bindEvent(target, type, handler) {
  target.addEventListener(type, handler);
  return () => target.removeEventListener(type, handler);
}

// Depth stamping supports blocking browser-initiated navigation (back/forward)
// for `useBeforeLeave`. It stays always-on — a couple of history.state writes —
// so blocking stays exact no matter when the first guard subscribes, while the
// guard machinery itself lives behind the lazy `beforeLeave` slot.

let depth;
function saveCurrentDepth() {
  const h = window.history;
  let d = h.state?._depth;
  if (d == null) {
    // an entry the router didn't push (e.g. a `#anchor` jump) sits one above
    // the last known one; `length` only counts once nothing is known (#694)
    d = depth == null ? h.length - 1 : depth + 1;
    h.replaceState({
      ...h.state,
      _depth: d
    }, "");
  }
  depth = h.state?._depth ?? d;
}
function keepDepth(state) {
  return {
    ...state,
    _depth: window.history.state && window.history.state._depth
  };
}

// A pushed entry sits one above the current one. Stamp it from `depth`, not
// `history.length`: once the browser's session history is full (50 entries in
// Chromium and Firefox) a push drops the oldest entry and `length` stays the
// same, so `length - 1` would give every new entry the depth of the one below.
function nextDepth(state) {
  return {
    ...state,
    _depth: (depth ?? window.history.length - 1) + 1
  };
}
function notifyIfNotBlocked(notify, block) {
  let ignore = false;
  return () => {
    const prevDepth = depth;
    saveCurrentDepth();
    const delta = prevDepth == null ? null : depth - prevDepth;
    if (ignore) {
      ignore = false;
      return;
    }
    if (delta && block(delta)) {
      ignore = true;
      window.history.go(-delta);
    } else {
      notify();
    }
  };
}
function scrollToHash(hash, fallbackTop) {
  const el = hash && document.getElementById(hash);
  if (el) {
    el.scrollIntoView();
  } else if (fallbackTop) {
    window.scrollTo(0, 0);
  }
}

/**
 * A history adapter: the source of truth for the current URL and how
 * navigations write back to it. Adapters are plain imported values so
 * unused ones never enter the bundle — `createRouter` defaults to browser
 * history on the client and the request URL on the server.
 */

function browserHistory() {
  const getSource = () => {
    const s = window.history.state;
    return {
      value: window.location.pathname + window.location.search + window.location.hash,
      state: s && s._depth && Object.keys(s).length === 1 ? undefined : s
    };
  };
  const beforeLeave = {};
  saveCurrentDepth();
  return {
    get: getSource,
    set({
      value,
      replace,
      scroll,
      state
    }) {
      if (replace) {
        window.history.replaceState(keepDepth(state), "", value);
      } else {
        window.history.pushState(nextDepth(state), "", value);
      }
      scrollToHash(decodeURIComponent(window.location.hash.slice(1)), scroll);
      saveCurrentDepth();
    },
    init: notify => bindEvent(window, "popstate", notifyIfNotBlocked(notify, delta => {
      const guard = beforeLeave.current;
      if (!guard) return false;
      if (delta) {
        return !guard.confirm(delta);
      } else {
        const s = getSource();
        return !guard.confirm(s.value, {
          state: s.state
        });
      }
    })),
    utils: {
      go: delta => window.history.go(delta),
      beforeLeave
    }
  };
}

const STORAGE_KEY = "solid-router:scroll";
const AUTO_KEY = "solid-router:scroll-auto";

/**
 * Explicit scroll restoration for back/forward navigation. The browser's
 * native same-document heuristic is unreliable for suspense-driven rendering:
 * if the destination route forces a layout while the document is still short,
 * the saved offset for the previous entry is clamped and lost (#577).
 *
 * Positions are captured continuously from the scroll event, keyed by the
 * `_depth` the router already stamps on every history entry — capturing at
 * scroll time (rather than at exit) stays correct through `useBeforeLeave`
 * blocked/reverted traversals. The map persists to sessionStorage on pagehide
 * so restoration survives reloads, which `scrollRestoration = "manual"`
 * otherwise disables.
 *
 * Restoration is a single scroll once the traversal settles — the same strategy
 * SvelteKit, TanStack Router and React Router use. Settling after the
 * transition commits is what makes the offset reachable; chasing a still-
 * growing document afterwards (a ResizeObserver re-asserting the offset as
 * content arrives) was tried and removed: no peer router does it, an
 * unbounded observer re-clamps the viewport to the bottom when the target is
 * never reachable (a list that is genuinely shorter now), and scroll-induced
 * layout changes can feed it back into itself. Content that commits after the
 * transition settles — an image without reserved space, a boundary below the
 * fold — keeps whatever offset the document can hold.
 *
 * A server-rendered document load is the exception: the browser restores it
 * natively once the document — streamed boundaries included — has loaded,
 * which a restore at the first client flush cannot match. So an entry is
 * handed back to the browser (`auto`) whenever its document may unload
 * (pagehide), and a hydrating router arriving on a handed-back entry leaves
 * the restore to the browser: it does not scroll, and it takes the entry back
 * (`manual`) only after load or at the first client navigation, whichever
 * comes first. A programmatic scroll during the load cancels the native
 * restore in Firefox and WebKit, and WebKit restores just after the load
 * event, so a `manual` write before then — inside a load listener included —
 * suppresses it; the write waits a task. Handed-back depths are tracked here
 * rather than read from `history.scrollRestoration`, which Firefox reports as
 * the mode before pagehide after a reload. An entry this router pushed and
 * never handed back stays `manual` and gets no native restore, so the router
 * restores it as on a client-rendered load.
 */
function createScrollRestoration(hydrating) {
  const h = window.history;
  // the current entry needs its depth stamp for captures to have a key, even
  // if something replaced history.state after the adapter stamped it
  saveCurrentDepth();
  const depth = () => window.history.state && window.history.state._depth;
  let positions = {};
  let handedBack = {};
  try {
    positions = JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || {};
    handedBack = JSON.parse(sessionStorage.getItem(AUTO_KEY)) || {};
  } catch {}
  const manual = () => {
    h.scrollRestoration = "manual";
    const d = depth();
    if (d != null) delete handedBack[d];
  };
  depth();
  let deferred = false;
  manual();
  const claim = () => {
    return;
  };
  let timer;
  let programmatic = false;
  let pending;
  const unbind = [bindEvent(window, "scroll", () => {
    const d = depth();
    if (d != null) positions[d] = window.scrollY;
    // the user took over — a pending restore would yank them
    if (!programmatic) pending = undefined;
  }), bindEvent(window, "pagehide", () => {
    h.scrollRestoration = "auto";
    const d = depth();
    if (d != null) handedBack[d] = 1;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(positions));
      sessionStorage.setItem(AUTO_KEY, JSON.stringify(handedBack));
    } catch {}
  }), bindEvent(window, "pageshow", e => {
    if (e.persisted) manual();
  }), bindEvent(window, "load", () => deferred), () => clearTimeout(timer)];
  const restore = () => {
    if (pending == null) return;
    const y = positions[pending];
    pending = undefined;
    if (y == null) return;
    // flagged so the resulting scroll event is not mistaken for the user
    // taking over (which cancels a pending restore)
    programmatic = true;
    window.scrollTo(0, y);
    programmatic = false;
  };
  return {
    /**
     * When the adapter notifies a traversal: mark the target and restore once
     * the transition carrying it settles. The adapter notifies right before
     * the location write, in the same tick, so the settle is that write's —
     * a same-URL traversal included, which no location key would see.
     */
    onPop() {
      pending = depth();
      runWithOwner(null, () => onSettled(restore));
    },
    /** The initial page settled: restore a reload/back_forward arrival. */
    settled: () => restore(),
    /** Before a client navigation writes history: the entry it creates copies the current mode. */
    beforeWrite: claim,
    /** After a push: forward entries died, and this depth may be reused. */
    onPush() {
      const d = depth();
      if (d != null) {
        for (const k in positions) +k >= d && delete positions[k];
        for (const k in handedBack) +k >= d && delete handedBack[k];
      }
    },
    create() {
      onCleanup(() => unbind.forEach(u => u()));
      const [nav] = performance.getEntriesByType?.("navigation");
      if (nav && nav.type !== "navigate") pending = depth();
    }
  };
}
/**
 * Threads restoration through a history adapter: pushes prune dead forward
 * entries, and adapter notifications (unblocked pops) mark the traversal
 * target. Notification runs after the adapter's depth bookkeeping, so the
 * marked depth is the entry being restored to.
 */
function withScrollRestoration(history, restoration) {
  return {
    ...history,
    set(next) {
      restoration.beforeWrite();
      history.set(next);
      next.replace || restoration.onPush();
    },
    init: history.init && (notify => history.init(value => {
      restoration.onPop();
      notify(value);
    }))
  };
}

/** Wraps a history adapter in the integration signal the router core consumes. Must run under a reactive owner. */
function createIntegration(history, match) {
  let committing = false;
  // Writes whose transition has landed (see `RouterIntegration.settled`).
  const settled = new WeakSet();
  const wrap = value => typeof value === "string" ? {
    value
  } : value;
  const [read, write] = createSignal(wrap(history.get()), {
    equals: (a, b) => a.value === b.value && a.state === b.state && a._navigation === b._navigation,
    ownedWrite: true,
    ...(DEV)
  });
  const signal = [read, next => {
    // What the write resolved to, or undefined when there was nothing to
    // write (see `resolveLocationWrite`).
    let written;
    const commit = () => {
      // The functional updater is the one channel that serves an unflushed
      // write of this same tick (A28): the destination composes on it and
      // the no-op rule compares against it, so `navigate()` behind another
      // write in one handler sees that write rather than the flushed world.
      write(headed => (written = resolveLocationWrite(headed, next)) || headed);
      if (written && written._navigation) {
        const next = written;
        // Register out of band so a destination error boundary replacing the
        // Router subtree cannot suppress the winning history commit. The
        // settle is tied to the transition carrying the write: it fires when
        // that lands, a rejection included, and a superseded write's settle
        // fires with the transition that absorbed it.
        runWithOwner(null, () => onSettled(() => {
          settled.add(next);
          if (next._navigation < 0 || read() !== next) return;
          committing = true;
          try {
            history.set(next);
          } finally {
            committing = false;
          }
        }));
      }
    };
    // Every client location write passes here — navigate(), a redirect hop,
    // the browser's own back/forward — so this is the one place the
    // navigation is declared. `read()` still holds the committed location
    // while a navigation is pending, which is the `from` a hop wants too.
    // A write the no-op rule drops is still declared: the engine settles a
    // navigation whose write "did not survive the equality gate" on the spot.
    // A write from NO location is not a navigation: it is the arrival being
    // normalized (`createRouterContext` moving an empty location — a hash
    // history with no hash, a memory history seeded with "" — onto the base
    // path), and the arrival is already declared by the initial frame open
    // around the context build (`describeInitial`), which this write then
    // stamps. The location is never empty again after that first write.
    untrack(read).value;
    commit();
  }];
  history.init && onCleanup(history.init((value = history.get()) => {
    if (committing) return;
    signal[1]({
      ...wrap(value),
      _navigation: -1
    });
  }));
  return {
    signal,
    settled: write => settled.has(write),
    utils: history.utils
  };
}
function createRouter(config) {
  // a trailing slash (Vite's BASE_URL) would double up when paths are appended
  const basePath = (config.base || "").replace(/\/+$/, "");
  // Routes are immutable per instance, so compilation is shared by every
  // mount, request, and `match()` call — recompiled only when a lazy subtree
  // resolves (append-only: resolution, not mutation). Reading the version
  // inside a computation subscribes it; plain calls just see current state.
  let compiled;
  let compiledVersion = -1;
  const branches = () => {
    const version = trackLazySubtrees();
    if (!compiled || compiledVersion !== version) {
      compiled = createBranches(config.routes, basePath);
      compiledVersion = version;
    }
    return compiled;
  };
  const renderPath = config.history && config.history.utils && config.history.utils.renderPath || undefined;
  const matchPath = pathname => getRouteMatches(branches(), config.transformUrl ? config.transformUrl(pathname) : pathname);
  // a `paths` node carries its logical pathname under the Href brand
  const pathnameOf = url => typeof url === "string" ? new URL(url, mockBase).pathname : url[HREF];
  function RouterComponent(props) {
    const root = untrack(() => props.children);
    let restoration;
    let history = config.history;
    if ((config.scrollRestoration ?? !history)) {
      restoration = createScrollRestoration();
      history = withScrollRestoration(history || browserHistory(), restoration);
    }
    const integration = createIntegration(history || browserHistory());
    let context;
    const buildContext = () => createRouterContext(integration, branches, () => context, {
      base: basePath,
      singleFlight: config.singleFlight,
      transformUrl: config.transformUrl
    });
    // The route the document arrived on, declared around the initial match
    // (see `describeInitial`); folded out of shipped bundles with `OBSERVE`.
    const routerState = buildContext();
    {
      setupNativeEvents({
        preload: config.preloadLinks,
        explicitLinks: config.explicitLinks,
        actionBase: config.actionBase
      })(routerState);
      setupLinkClaims(routerState, config.explicitLinks, config.links);
      if (routerState.singleFlight) onCleanup(setupFlightDataConsumer(routerState));
      restoration && restoration.create();
    }
    // Registered on both sides, outside the client-only branch: an owned
    // onSettled takes a hydration id on the server too, so the ids line up.
    // A no-op when the arrival is left to the browser's native restore.
    onSettled(() => restoration && restoration.settled());
    return createComponent(RouterContextObj, {
      value: routerState,
      get children() {
        return createComponent(Root, {
          routerState: routerState,
          root: root,
          get preload() {
            return config.preload;
          },
          get children() {
            return [memo(() => (context = getOwner()) && null), createComponent(Routes, {
              routerState: routerState,
              branches: branches
            })];
          }
        });
      }
    });
  }
  const instance = Object.assign(RouterComponent, {
    routes: config.routes,
    config,
    match(url) {
      return matchPath(pathnameOf(url)).map(({
        route,
        path,
        params
      }) => ({
        path: route.originalPath,
        pattern: route.pattern,
        match: path,
        params,
        info: route.info
      }));
    },
    keysFor(url) {
      const keys = [];
      for (const {
        route
      } of matchPath(pathnameOf(url))) {
        const key = serverRouteOf(route.component)?.call?.key;
        typeof key === "string" && key && !keys.includes(key) && keys.push(key);
      }
      return keys;
    }
  });
  // Built on first access (a getter via Object.assign would run during the
  // copy) so runtimes without Proxy — some older TVs — can still route as
  // long as they never touch typed paths.
  let paths;
  Object.defineProperty(instance, "paths", {
    get: () => paths || (paths = createPathsProxy(renderPath, basePath))
  });
  return instance;
}

/**
 * A router form action: the form layer over a mutation. Bind it to a
 * `<form action={...}>` (or a `formaction` button) for submissions,
 * `aria-busy`, no-JS posts, redirects and revalidation; `.with()` binds
 * leading arguments into the URL.
 */

const submitHooksSymbol = Symbol("routerActionSubmitHooks");
const settledHooksSymbol = Symbol("routerActionSettledHooks");
const invokeSymbol = Symbol("routerActionInvoke");

// Forms submitted through delegation are marked `aria-busy` from submit until
// the action's transition commits — the form half of the attribute vocabulary
// links get (`data-active`/`data-pending`). Style with
// `form[aria-busy] button { ... }`. A counter (not a boolean) keeps the
// attribute through overlapping submissions.
//
// Busy state is keyed by the form's resolved `action` URL rather than the
// element: a server-component morph strips the attribute, and a re-render can
// replace the element, and the claim of either (claimBusyForm) re-applies it
// from here. A form without an `action` (submitted through a button's
// `formaction`) is never claimed, so it is keyed by the element itself.

const busyForms = /* #__PURE__ */new Map();
// forms whose `aria-busy` the router wrote — an authored one is never
// overwritten or removed (the same ownership rule as claimed `aria-current`)
const ownedBusy = /* #__PURE__ */new WeakSet();
function busyKey(form) {
  const action = form.getAttribute("action");
  if (action) {
    try {
      return new URL(action, document.baseURI).href;
    } catch {}
  }
  return form;
}
function showBusy(form) {
  const busy = busyForms.has(busyKey(form));
  // Ownership is read against the element: an owned value a morph stripped
  // is re-applied, one the author has rewritten since is theirs.
  const value = form.getAttribute("aria-busy");
  const owned = ownedBusy.has(form);
  if (owned && value !== null && value !== "true") ownedBusy.delete(form);else if (busy) {
    if (value === null) {
      form.setAttribute("aria-busy", "true");
      ownedBusy.add(form);
    }
  } else if (owned) {
    if (value !== null) form.removeAttribute("aria-busy");
    ownedBusy.delete(form);
  }
}

/** Marks the form busy; the returned release is one-shot. */
function markFormBusy(form) {
  const key = busyKey(form);
  let entry = busyForms.get(key);
  if (!entry) busyForms.set(key, entry = {
    count: 0,
    forms: new Set()
  });
  entry.count++;
  entry.forms.add(form);
  showBusy(form);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (--entry.count > 0) return;
    busyForms.delete(key);
    entry.forms.forEach(showBusy);
  };
}

/** The claims' form slot: a (re-)claimed form whose action is busy shows it. */
function claimBusyForm(form) {
  const entry = busyForms.get(busyKey(form));
  if (entry) entry.forms.add(form);
  showBusy(form);
}
const actions = /* #__PURE__ */new Map();

/**
 * The document-delegation submit handler for router actions. Lives here —
 * not in events.ts — so the router's event wiring holds no static reference
 * to the action module; `installRouterIntegrations` slots it in when the
 * first action is created on the client.
 */
function handleFormAction(evt, router, actionBase) {
  if (evt.defaultPrevented) return;
  const form = evt.target;
  let actionRef = evt.submitter && evt.submitter.hasAttribute("formaction") ? evt.submitter.getAttribute("formaction") : form.getAttribute("action");
  if (!actionRef) return;
  const serverAction = !actionRef.startsWith("https://action/");
  if (serverAction) {
    // normalize server actions
    const url = new URL(actionRef, mockBase);
    actionRef = router.parsePath(url.pathname + url.search);
    if (!actionRef.startsWith(actionBase)) return;
  }
  if (form.method.toUpperCase() !== "POST") throw new Error("Only POST forms are supported for Actions");
  // A registry miss on a server-action url is a direct bind whose module
  // never loaded client-side (server components): the url is self-describing
  // (the id in the path, bound `?args` in the query), so a generic invocation
  // is synthesized from it — delegation alone is sufficient, the no-JS path
  // stays a no-JS fallback.
  // Client-only actions (`https://action/`) are their module's JS by
  // definition, so a miss there falls through to native submission.
  const handler = findAction(actionRef) || serverAction && createServerFormAction(actionRef);
  if (handler) {
    evt.preventDefault();
    const data = new FormData(form, evt.submitter);
    handler.call({
      r: router,
      f: form
    }, form.enctype === "multipart/form-data" ? data : new URLSearchParams(data));
  }
}

/**
 * Looks a rendered action url up in the registry. A server-rendered
 * `.with()` url is only registered if this client made the same binding
 * itself; otherwise its base action (the url without `?args`) is rebound to
 * the rendered arguments, so the submission runs through that action's
 * submit and settled hooks and is recorded under its base.
 */
function findAction(url) {
  const handler = actions.get(url);
  if (handler) return handler;
  const query = url.indexOf("?");
  if (query < 0) return undefined;
  const base = actions.get(url.slice(0, query));
  const args = new URLSearchParams(url.slice(query)).get("args");
  if (!base || args === null) return undefined;
  let bound;
  try {
    bound = JSON.parse(args);
  } catch {
    return undefined;
  }
  return Array.isArray(bound) ? base.with(...bound) : undefined;
}

/**
 * Synthesizes a router action for a server-rendered action url. The url
 * carries everything an invocation needs — the function id in the path
 * (`<endpoint>/<id>`) and any bound `.with()` arguments (plain JSON in
 * `?args`, which the server prepends for natural-encoding bodies exactly as
 * it does for no-JS posts) — so the FormData is posted through the
 * server-function transport, which addresses its own scripted calls at the
 * url's data sibling (`<endpoint>/data/<id>`, solidjs/solid#3094) with the
 * bound query intact: submissions, `aria-busy`, redirects, revalidation,
 * and single-flight all flow through the normal action machinery.
 * Registered under the rendered url, so repeat submits reuse it (and a
 * later real registration overrides it).
 */
function createServerFormAction(url) {
  const id = parseServerFunctionActionUrl(url);
  if (!id) return undefined;
  // typecheck resolves the server half of the dual module; this path only
  // runs in the browser, where the client transport's signature applies
  const stub = createServerReference(id, undefined, url);
  const caller = Object.assign(form => stub(form), {
    url
  });
  return actionImpl(caller);
}

/**
 * Entry point for delegation's lazy fallback (data/events.ts): when no form
 * handler was ever installed — no action module in the client graph at all —
 * the router intercepts posts to server-action urls synchronously and loads
 * this module to run them. The FormData was captured at submit time; only
 * the enctype conversion and the generic invocation happen here.
 */
function submitServerForm(router, url, form, data) {
  const handler = findAction(url) || createServerFormAction(url);
  // not an address (`<endpoint>/<id>`) — not the server function convention;
  // nothing can run it, resubmit natively (submit() bypasses the delegated
  // handler)
  if (!handler) return form.submit();
  handler.call({
    r: router,
    f: form
  }, form.enctype === "multipart/form-data" ? data : new URLSearchParams(data));
}

// Wires the action layer into the router's slots exactly once, triggered by
// the first action creation. Not an import side effect — with
// `sideEffects: false`, module evaluation only happens when action() is
// actually used, which is precisely when the wiring is wanted: no action in
// the graph means no form interception and no flash cookies to decode
// (single flight is the router's own, subscribed at mount). On the
// server, actions are created at module scope, so the flash decoder is
// always installed before useSubmission can read the submissions signal.
let integrationsInstalled = false;
function installRouterIntegrations() {
  if (integrationsInstalled) return;
  integrationsInstalled = true;
  {
    setRouterFormHandler(handleFormAction);
    setFormClaimHandler(claimBusyForm);
  }
}
function actionImpl(fn, options = {}) {
  async function invoke(variables, current) {
    const router = this.r;
    const form = this.f;
    const submitHooks = current[submitHooksSymbol];
    const settledHooks = current[settledHooksSymbol];
    // Single-flight opt-in is no longer per call: the router's flight-data
    // consumer (setupFlightDataConsumer in query.ts) makes the transport send
    // the request header itself, so the mutation is just called.
    const runMutation = () => fn(...variables);
    // The busy release, the submission record and the settled hooks wait for
    // the action's transition to COMMIT, not just its body: the body's final
    // slice can start reads (the default revalidation's refetch, a redirect's
    // route data) that hold the transition with the old UI still on screen
    // (#649). Which comes first varies — an unheld transition commits before
    // the action's promise resolves, a held one after — so the outcome is
    // captured inside the body and settle() runs once both are in.
    let outcome;
    let committed = false;
    let settled = false;
    const settle = () => {
      if (settled || !committed || !outcome) return;
      settled = true;
      const response = outcome.response;
      release && release();
      let submission;
      submission = {
        input: variables,
        url,
        result: response?.data,
        error: response?.error,
        clear() {
          router.submissions[1](entries => entries.filter(entry => entry !== submission));
        },
        retry() {
          submission.clear();
          return current[invokeSymbol].call({
            r: router,
            f: form
          }, variables, current);
        }
      };
      // Book-keeping is intentional: only outcomes worth showing or retrying
      // (a result or an error) enter the submissions list, so the typical void
      // mutation leaves nothing behind. Settled hooks still see every
      // completion — void, metadata-only, and redirects included — one
      // `onSettled` per invocation (#580).
      response && router.submissions[1](entries => [...entries, submission]);
      // runs inside the scheduler's effect pass: a throwing hook must not
      // abort the pass (or the hooks after it), so it is reported on its own
      for (const hook of outcome.hooks) {
        try {
          hook(submission);
        } catch (e) {
          queueMicrotask(() => {
            throw e;
          });
        }
      }
    };
    // The hooks that settle this submission are the ones registered when its
    // body finished. The commit can dispose their owners (the page a redirect
    // leaves) before it fires; they still see the submission they observed.
    const finish = response => {
      outcome || (outcome = {
        response,
        hooks: [...settledHooks.values()]
      });
      settle();
    };
    const run = action(async function* (context) {
      try {
        context.optimistic?.();
        let value;
        let error = false;
        try {
          value = await context.call();
        } catch (e) {
          value = e;
          error = true;
        }
        const read = await readResponse(value, error);
        yield;
        // Apply inside the transition so the default revalidation's refetch and
        // the release of the caller's optimistic writes commit as one frame (#619).
        const response = applyResponse(read, router, flightApplications !== flightApplicationsBefore);
        finish(response);
        return response;
      } catch (e) {
        // a failure outside the mutation (a submit hook, decoding the
        // response, applying it) still settles, with the error recorded
        finish({
          error: e
        });
        throw e;
      }
    });
    const release = form && markFormBusy(form);
    // The transport consumer is awaited before a single-flight mutation
    // resolves, so a counter delta over the call tells whether this action's
    // metadata was already applied. Overlapping mutations can cross-attribute
    // a run (skipping one default revalidation another pass just covered) —
    // a far smaller window than predicting from the function's identity,
    // which misses every response the server returned without flight data.
    const flightApplicationsBefore = flightApplications;
    let pending;
    try {
      pending = run({
        call: runMutation,
        optimistic: submitHooks.size ? () => {
          for (const hook of submitHooks.values()) hook(...variables);
        } : undefined
      });
    } catch (e) {
      // refused before a transition began: nothing will commit
      release && release();
      throw e;
    }
    // Registered unowned, synchronously after the invocation, this lands on
    // the action's own transition — or the outer one a nested call joined, or
    // the survivor of a merge — and fires at its commit, failures included.
    // (Registered from the promise continuation it would fire too early: the
    // transition has parked by then.)
    onSettled(() => {
      committed = true;
      settle();
    });

    // The returned promise still means "the body finished": an outer action
    // composing this one (`yield call()`) is the transition that has to
    // commit, so it cannot wait for the commit.
    try {
      await settleActionResult(pending);
    } catch (e) {
      finish({
        error: e
      });
    }
    const response = outcome.response;
    if (response) {
      if (response.error && !form) throw response.error;
      return response.data;
    }
    return undefined;
  }
  const o = typeof options === "string" ? {
    name: options
  } : options;
  const name = o.name || (String(hashString(fn.toString())) );
  const url = fn.url || name && `https://action/${name}` || "";
  const wrapped = toAction(invoke, url);
  if (name) setFunctionName(wrapped, name);
  return wrapped;
}
function toAction(invoke, url, boundArgs = [], base = url, submitHooks = new Map(), settledHooks = new Map()) {
  const fn = function (...args) {
    return invoke.call(this, [...boundArgs, ...args], fn);
  };
  fn.toString = () => {
    if (!url) throw new Error("Client Actions need explicit names if server rendered");
    return url;
  };
  fn.with = function (...args) {
    const bound = [...boundArgs, ...args];
    const uri = new URL(url, mockBase);
    // the server prepends `args` to the submitted arguments, so it must carry
    // the whole binding, not just this call's part of a chain
    uri.searchParams.set("args", hashKey(bound));
    return toAction(invoke, (uri.origin === "https://action" ? uri.origin : "") + uri.pathname + uri.search, bound, base, submitHooks, settledHooks);
  };
  fn.onSubmit = function (hook) {
    const id = Symbol("actionOnSubmitHook");
    submitHooks.set(id, hook);
    getOwner() && onCleanup(() => submitHooks.delete(id));
    return this;
  };
  fn.onSettled = function (hook) {
    const id = Symbol("actionOnSettledHook");
    settledHooks.set(id, hook);
    getOwner() && onCleanup(() => settledHooks.delete(id));
    return this;
  };
  fn.url = url;
  fn.base = base;
  fn[submitHooksSymbol] = submitHooks;
  fn[settledHooksSymbol] = settledHooks;
  fn[invokeSymbol] = invoke;
  installRouterIntegrations();
  {
    actions.set(url, fn);
    // Only remove the registration if it still belongs to this instance —
    // a re-created action (e.g. a new `.with()` binding after revalidation)
    // may have registered itself under the same URL since.
    getOwner() && onCleanup(() => actions.get(url) === fn && actions.delete(url));
  }
  return fn;
}
const hashString = s => s.split("").reduce((a, b) => (a << 5) - a + b.charCodeAt(0) | 0, 0);
async function settleActionResult(result) {
  const value = result;
  if (value && typeof value.then === "function") {
    return result.then(value => value);
  }
  if (value && typeof value.next === "function") {
    const iterator = value;
    let next = await iterator.next();
    while (!next.done) {
      next = await iterator.next();
    }
    return next.value;
  }
  return result;
}

/** What a run settles with: a result, an error, or nothing worth recording. */

async function readResponse(response, error) {
  let data;
  let flightData;
  let metadata;
  if (isResponseEnvelope(response)) {
    // client-only respond(): the value rides in memory beside the metadata
    data = response.value;
    metadata = response.response;
  } else if (response instanceof Response) {
    metadata = response;
    // responses the transport hands over whole (redirects, revalidation)
    // carry a codec-encoded body the router decodes itself. With the
    // flight-data consumer registered single-flight payloads never reach
    // this path, but a manually opted-in call (no consumer) still can —
    // the runtime splits its own envelope shape.
    if (response.body) {
      const payload = await decodeResponsePayload(response);
      data = payload.value;
      flightData = payload.flightData;
    }
  } else if (error) return {
    error: response
  };else data = response;
  return {
    data,
    flightData,
    metadata
  };
}
function applyResponse(read, router, metadataHandled) {
  if ("error" in read) return read;
  const {
    data,
    flightData,
    metadata
  } = read;
  // The transport consumer applies metadata before returning a server
  // function's unwrapped value. Do not treat that value as a second plain
  // action response and invalidate the freshly seeded query cache again.
  if (!metadataHandled || metadata || flightData) applyServerResponse(metadata, router, router.navigatorFactory(), true, undefined, flightData);
  return data != null ? {
    data
  } : undefined;
}

// The delegation fallback's lazy entry (see data/events.ts). Nothing imports
// this module statically — it exists so the dynamic import has a target that
// bundlers can keep as a split point: router-only apps never load the action
// machinery unless a server-action form actually submits.

var serverForms = /*#__PURE__*/Object.freeze({
  __proto__: null,
  submitServerForm: submitServerForm
});

const $ELEMENT = Symbol("hyper-element");
const $WRAPPED = Symbol("hyper-wrapped");
function resolveThunks(value) {
  if (typeof value === "function" && value[$ELEMENT]) return resolveThunks(value());
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    for (let i = 0; i < value.length; i++) out[i] = resolveThunks(value[i]);
    return out;
  }
  return value;
}
function wrapCallback(orig) {
  let w;
  if (orig.length === 1) {
    w = function (_a) {
      return resolveThunks(orig.apply(this, arguments));
    };
  } else if (orig.length === 2) {
    w = function (_a, _b) {
      return resolveThunks(orig.apply(this, arguments));
    };
  } else {
    w = function (...args) {
      return resolveThunks(orig.apply(this, args));
    };
    Object.defineProperty(w, "length", {
      value: orig.length
    });
  }
  w[$WRAPPED] = true;
  return w;
}
function ownProps(d, getters) {
  for (let i = 0; i < getters.length; i++) d[getters[i]].configurable = true;
  const props = Object.defineProperties({}, d);
  for (let i = 0; i < getters.length; i++) dynamicProperty(props, getters[i]);
  return props;
}
function componentProps(src, children) {
  const d = src ? Object.getOwnPropertyDescriptors(src) : {};
  let rewritten = !src;
  if (children.length) {
    if (children.length > 1) {
      d.children = {
        get() {
          return resolveThunks(children);
        },
        enumerable: true,
        configurable: true
      };
    } else {
      d.children = {
        value: children[0],
        writable: true,
        enumerable: true,
        configurable: true
      };
    }
    rewritten = true;
  }
  const getters = [];
  for (const k in d) {
    const v = d[k].value;
    if (typeof v !== "function") continue;
    if (!v.length) getters.push(k);else if (!v[$ELEMENT] && !v[$WRAPPED]) {
      d[k] = {
        ...d[k],
        value: wrapCallback(v)
      };
      rewritten = true;
    }
  }
  return rewritten || getters.length ? ownProps(d, getters) : src;
}
function h(...rawArgs) {
  if (rawArgs.length === 1 && Array.isArray(rawArgs[0])) return rawArgs[0];
  const thunk = () => untrack(() => materialize(rawArgs));
  thunk[$ELEMENT] = true;
  return thunk;
}
function materialize(args) {
  let e;
  let classes = [];
  let multiExpression = false;
  args = args.slice();
  function item(l) {
    if (l == null) return;
    const type = typeof l;
    if ("string" === type) {
      if (!e) parseClass(l);else e.appendChild(document.createTextNode(l));
    } else if ("number" === type || "boolean" === type || "bigint" === type || "symbol" === type || l instanceof Date || l instanceof RegExp) {
      e.appendChild(document.createTextNode(l.toString()));
    } else if (Array.isArray(l)) {
      for (let i = 0; i < l.length; i++) item(l[i]);
    } else if (l instanceof Node) {
      insert(e, l, multiExpression ? null : undefined);
    } else if ("object" === type) {
      let dynamic = false;
      let rewritten = false;
      const d = Object.getOwnPropertyDescriptors(l);
      const getters = [];
      for (const k in d) {
        if (k === "class" && classes.length !== 0) {
          const staticClasses = classes;
          const {
            get,
            set,
            ...desc
          } = d[k];
          const cls = get ? () => l[k] : desc.value;
          d[k] = {
            ...desc,
            value: typeof cls === "function" ? () => [...staticClasses, cls()] : [...staticClasses, l[k]]
          };
          classes = [];
          rewritten = true;
        }
        if (typeof d[k].value === "function" && k !== "ref" && !/^on[A-Z]/.test(k)) {
          getters.push(k);
          dynamic = true;
        } else if (d[k].get) dynamic = true;
      }
      const props = rewritten || getters.length ? ownProps(d, getters) : l;
      dynamic ? spread(e, props, !!args.length) : assign(e, props, !!args.length);
    } else if ("function" === type) {
      if (!e) {
        const first = args[0];
        const src = first == null || typeof first === "object" && !Array.isArray(first) && !(first instanceof Node) ? args.shift() || undefined : undefined;
        e = resolveThunks(createComponent(l, componentProps(src, args)));
        args = [];
      } else if (l[$ELEMENT]) item(l());else {
        const accessor = l;
        insert(e, () => resolveThunks(accessor()), multiExpression ? null : undefined);
      }
    }
  }
  if (typeof args[0] === "string") detectMultiExpression(args);
  while (args.length) item(args.shift());
  if (e instanceof Element && classes.length) e.classList.add(...classes);
  return e;
  function parseClass(string) {
    const m = string.split(/([\.#]?[^\s#.]+)/);
    if (/^\.|#/.test(m[1])) e = document.createElement("div");
    for (let i = 0; i < m.length; i++) {
      const v = m[i],
        s = v.substring(1, v.length);
      if (!v) continue;
      if (!e) e = SVGElements.has(v) ? document.createElementNS(Namespaces.svg, v) : MathMLElements.has(v) ? document.createElementNS(Namespaces.mathml, v) : document.createElement(v);else if (v[0] === ".") classes.push(s);else if (v[0] === "#") e.setAttribute("id", s);
    }
  }
  function detectMultiExpression(list, start = 1) {
    for (let i = start; i < list.length; i++) {
      if (typeof list[i] === "function") {
        multiExpression = true;
        return;
      } else if (Array.isArray(list[i])) {
        detectMultiExpression(list[i], 0);
      }
    }
  }
}
h.Fragment = props => props.children;

function jsx(type, props) {
  return h(type, props);
}

/*@template template.jsx*/
function _createMdxContent$3(props) {
  const _components = {
    div: "div",
    h1: "h1",
    img: "img",
    p: "p",
    ...props.components
  };
  return jsx(_components.div, {
    class: "markdown-content",
    children: ["\n", jsx(_components.h1, {
      children: "this is a med post"
    }), "\n", jsx(_components.p, {
      children: "sfsdfsdf"
    }), "\n", jsx(_components.p, {
      children: "sdfsdfsdfsdfsdf"
    }), "\n", jsx(_components.p, {
      children: jsx(_components.img, {
        src: "https://ichef.bbci.co.uk/news/660/cpsprodpb/87BA/production/_105364743_41440931_2196574140417666_5390287486666670080_n.jpg",
        alt: "",
        title: "Logo Title Text 1"
      })
    }), "\n", jsx(_components.p, {
      children: "7/30/2019"
    })]
  });
}
function MDXContent$3(props = {}) {
  const {
    wrapper: MDXLayout
  } = props.components || {};
  return MDXLayout ? jsx(MDXLayout, {
    ...props,
    children: jsx(_createMdxContent$3, {
      ...props
    })
  }) : _createMdxContent$3(props);
}

/*@template template.jsx*/
function _createMdxContent$2(props) {
  const _components = {
    div: "div",
    h3: "h3",
    h4: "h4",
    p: "p",
    ...props.components
  };
  return jsx(_components.div, {
    class: "markdown-content",
    children: ["\n", jsx(_components.h3, {
      children: "Welcome"
    }), "\n", jsx(_components.h4, {
      children: "This is my new website"
    }), "\n", jsx(_components.p, {
      children: "stay tuned for some actual content...."
    }), "\n", jsx(_components.p, {
      children: "7/31/2019"
    })]
  });
}
function MDXContent$2(props = {}) {
  const {
    wrapper: MDXLayout
  } = props.components || {};
  return MDXLayout ? jsx(MDXLayout, {
    ...props,
    children: jsx(_createMdxContent$2, {
      ...props
    })
  }) : _createMdxContent$2(props);
}

var _tmpl$$3 = /*#__PURE__*/template(`<p class="min desc">`),
  _tmpl$2$1 = /*#__PURE__*/template(`<p class="min date"><small>`),
  _tmpl$3 = /*#__PURE__*/template(`<h5 class="min heading">`),
  _tmpl$4 = /*#__PURE__*/template(`<a class="min link">`),
  _tmpl$5 = /*#__PURE__*/template(`<span class="min link">`),
  _tmpl$6 = /*#__PURE__*/template(`<li class="min post post-min">`),
  _tmpl$7 = /*#__PURE__*/template(`<li class="min post post-min"><a class=post-card>`),
  _tmpl$8 = /*#__PURE__*/template(`<li><h5 class="min heading"><button type=button class=post-toggle>`),
  _tmpl$9 = /*#__PURE__*/template(`<li class="post post-max">`),
  _tmpl$0 = /*#__PURE__*/template(`<li class="min post post-min-static">`),
  _tmpl$1 = /*#__PURE__*/template(`<ul>`);
function Details(props) {
  return [(() => {
    var _el$ = _tmpl$$3();
    insert(_el$, () => props.post.description);
    return _el$;
  })(), (() => {
    var _el$2 = _tmpl$2$1(),
      _el$3 = _el$2.firstChild;
    insert(_el$3, () => props.post.date);
    return _el$2;
  })()];
}
function Summary(props) {
  return [(() => {
    var _el$4 = _tmpl$3();
    insert(_el$4, (() => {
      var _c$ = memo(() => !!props.linked);
      return () => _c$() ? (() => {
        var _el$5 = _tmpl$4(),
          _o$ = getOwner();
        insert(_el$5, () => props.post.title);
        effect(() => props.post.route, _v$ => {
          setAttribute(_el$5, "href", _v$);
          claimElement(_el$5, _o$);
        });
        return _el$5;
      })() : (() => {
        var _el$6 = _tmpl$5();
        insert(_el$6, () => props.post.title);
        return _el$6;
      })();
    })());
    return _el$4;
  })(), createComponent(Details, {
    get post() {
      return props.post;
    }
  })];
}
function Post(props) {
  var _el$7 = _tmpl$6();
  insert(_el$7, createComponent(Summary, {
    get post() {
      return props.post;
    },
    linked: true
  }));
  return _el$7;
}
function Post_card(props) {
  var _el$8 = _tmpl$7(),
    _el$9 = _el$8.firstChild,
    _o$2 = getOwner();
  insert(_el$9, createComponent(Summary, {
    get post() {
      return props.post;
    }
  }));
  effect(() => props.post.route, _v$ => {
    setAttribute(_el$9, "href", _v$);
    claimElement(_el$9, _o$2);
  });
  return _el$8;
}
function Post_expand(props) {
  const [expanded, setExpanded] = createSignal(false);
  const Content = props.post.import;
  var _el$0 = _tmpl$8(),
    _el$1 = _el$0.firstChild,
    _el$10 = _el$1.firstChild;
  _el$10._$$click = () => setExpanded(!expanded());
  insert(_el$10, () => props.post.title);
  insert(_el$0, (() => {
    var _c$2 = memo(() => !!expanded());
    return () => _c$2() ? createComponent(Content, {}) : createComponent(Details, {
      get post() {
        return props.post;
      }
    });
  })(), null);
  effect(() => ({
    e: readShallow(expanded() ? 'post post-max' : 'min post post-min'),
    t: expanded()
  }), ({
    e,
    t
  }, _p$) => {
    className(_el$0, e, _p$?.e);
    t !== _p$?.t && setAttribute(_el$10, "aria-expanded", t);
  });
  return _el$0;
}
function Post_max(props) {
  const Content = props.post.import;
  return Content ? (() => {
    var _el$11 = _tmpl$9();
    insert(_el$11, createComponent(Content, {}));
    return _el$11;
  })() : createComponent(Post, {
    get post() {
      return props.post;
    }
  });
}
function Post_static(props) {
  var _el$12 = _tmpl$0();
  insert(_el$12, createComponent(Summary, {
    get post() {
      return props.post;
    }
  }));
  return _el$12;
}
const post_map = {
  title: Post,
  card: Post_card,
  expand: Post_expand,
  'static-max': Post_max,
  'static-min': Post_static
};
function List(props) {
  var _el$13 = _tmpl$1();
  insert(_el$13, createComponent(For, {
    get each() {
      return memo(() => !!props.category)() ? props.list.filter(post => post.keywords?.includes(props.category)) : props.list;
    },
    children: post => {
      const Component = post_map[post.linkmode] || Post;
      return createComponent(Component, {
        post: post
      });
    }
  }));
  return _el$13;
}
delegateEvents(["click"]);

const posts = [{
  "name": "Portaudio_Wrapper.mdx",
  "title": "Portaudio Wrapper",
  "linkmode": "card",
  "min": true,
  "route": "/projects/Portaudio_Wrapper",
  "timecode": 0
}, {
  "name": "soundlib.mdx",
  "title": "sound-lib",
  "linkmode": "card",
  "date": "2019-04-04",
  "description": "audio library",
  "index": 1,
  "min": true,
  "route": "/projects/soundlib",
  "timecode": 1554350400000
}];
function f(props) {
  return createComponent(List, {
    list: posts,
    get category() {
      return props.category;
    }
  });
}

/*
@pragma
linkmode: card
*/
function _createMdxContent$1(props) {
  const _components = {
    a: "a",
    br: "br",
    code: "code",
    div: "div",
    em: "em",
    h1: "h1",
    h3: "h3",
    hr: "hr",
    li: "li",
    p: "p",
    pre: "pre",
    strong: "strong",
    ul: "ul",
    ...props.components
  };
  return jsx(_components.div, {
    class: "markdown-content",
    children: ["\n", jsx(_components.h1, {
      children: "PortAudio Wrapper"
    }), "\n", jsx(_components.p, {
      children: "C++ wrapper for PortAudio"
    }), "\n", jsx(_components.p, {
      children: "Provides a simple interface to PortAudio's callback API for reading and writing to audio devices."
    }), "\n", jsx(_components.hr, {}), "\n", jsx(_components.pre, {
      children: jsx(_components.code, {
        children: "### Basic Example:\r\n\r\n    #include \"pa.h\"\r\n    #include \"math.h\"\r\n    #define TWO_PI 6.2831853\r\n\r\n    double phase = 0, step = TWO_PI*440/44100.0;\r\n\r\n    void paFunc(const float* in, float* out, long frames, void* data){    \r\n        // play a 440Hz sine tone\r\n        for(int i = 0; i < frames; i++ ){\r\n             *out++ = sin(phase)*0.5;\r\n             phase += step;\r\n         }\r\n    }\r\n\r\n    int main() {\r\n        // use default parameters, not passing any data\r\n        Pa a(paFunc, NULL);\r\n        // start stream\r\n        a.start(Pa::waitForKey);\r\n        return 0;\r\n    }\r\n    \r\n\r\n### Usage:\n"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Requirements:"
      })
    }), "\n", jsx(_components.p, {
      children: ["PortAudio can be obtained ", jsx(_components.a, {
        href: "http://www.portaudio.com/",
        children: "here"
      }), "."]
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Initializing:"
      })
    }), "\n", jsx(_components.p, {
      children: "Define a callback where audio processing will occur and pass it as the constructor's first argument. The callback can be a simplified type:"
    }), "\n", jsx(_components.pre, {
      children: jsx(_components.code, {
        children: "    void paCallback(const float* inputBuffer, float* ouputBuffer, long framesPerBuffer, void* userData){...}\n"
      })
    }), "\n", jsx(_components.p, {
      children: "or have the full signature specified by PortAudio"
    }), "\n", jsx(_components.pre, {
      children: jsx(_components.code, {
        children: "    int paCallback(const void* inputBuffer, void* outputBuffer, unsigned long framesPerBuffer, \r\n            const PaStreamCallbackTimeInfo* timeInfo, PaStreamCallbackFlags statusFlags, void* userData){...}\n"
      })
    }), "\n", jsx(_components.p, {
      children: "The wrapper's constructor can either take 2 arguments:  the callback and a pointer for passing user data (see passing data):"
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "Pa a(callback, &data);"
      })
    }), "\n", jsx(_components.p, {
      children: "or 6 arguments:  callback, input channels, output channels, sampling rate, frames per buffer (0 will autoselect), userData:"
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "Pa a(callback, 2, 2, 44100, 256, &data);"
      })
    }), "\n", jsx(_components.p, {
      children: "The 2-argument constructor is equivalent to:"
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "Pa a(callback, 0, 1, 44100, 0, &data);"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Starting / stopping the audio stream:"
      })
    }), "\n", jsx(_components.p, {
      children: ["Calling ", jsx(_components.code, {
        children: "start()"
      }), " will start the stream."]
    }), "\n", jsx(_components.p, {
      children: ["For convenience, there are four  enum values that can be passed  to ", jsx(_components.code, {
        children: "start()"
      }), " to control the lifetime of the stream:"]
    }), "\n", jsx(_components.ul, {
      children: ["\n", jsx(_components.li, {
        children: ["\n", jsx(_components.p, {
          children: [jsx(_components.code, {
            children: "Pa::dontTerminate"
          }), "  (", jsx(_components.em, {
            children: "default"
          }), ") Starts the stream only.  Will stop if ", jsx(_components.code, {
            children: "stop()"
          }), " is called, or the program exits."]
        }), "\n"]
      }), "\n", jsx(_components.li, {
        children: ["\n", jsx(_components.p, {
          children: [jsx(_components.code, {
            children: "Pa::wait"
          }), "  Keeps the stream alive in a while loop, can be stopped from another thread."]
        }), "\n"]
      }), "\n", jsx(_components.li, {
        children: ["\n", jsx(_components.p, {
          children: [jsx(_components.code, {
            children: "Pa::sleep"
          }), "  Keeps the stream alive for a specified number of milliseconds and then stops the stream. ", jsx(_components.code, {
            children: "setSleepTime(millis)"
          }), " can be called to set the time, or a time in milliseconds can be passed directly i.e ", jsx(_components.code, {
            children: "start(5000)"
          })]
        }), "\n"]
      }), "\n", jsx(_components.li, {
        children: ["\n", jsx(_components.p, {
          children: [jsx(_components.code, {
            children: "Pa::waitForKey"
          }), "  Keeps the stream alive until a key is entered and then stops the stream."]
        }), "\n"]
      }), "\n"]
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.code, {
        children: "stop()"
      }), "  stops the stream.  ", jsx(_components.code, {
        children: "stop(true)"
      }), "  also closes the stream, which frees some additional resources."]
    }), "\n", jsx(_components.p, {
      children: ["PortAudio will be terminated when the wrapper object is destroyed, but can be explicitly terminated by calling ", jsx(_components.code, {
        children: "terminate()"
      })]
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Passing data:"
      })
    }), "\n", jsx(_components.p, {
      children: "PortAudio allows for user data  to be passed to the audio callback. This can be omitted in favor of global variables. NULL can be passed for the user data parameter in this case."
    }), "\n", jsx(_components.p, {
      children: "To pass data to the callback, pass a data pointer to the constructor, and recast the data argument in your callback to your data type. For example:"
    }), "\n", jsx(_components.pre, {
      children: jsx(_components.code, {
        children: "    void paFunc(const float* in, float* out, long frames, void* data){    \r\n        Osc* o = (Osc*)data;\r\n        for(long i = 0; i < frames; i++ ){\r\n             *out++ = o->out();\r\n         }\r\n    }\r\n        \r\n    Osc osc(440);\r\n    Pa a(paFunc, &osc);\n"
      })
    }), "\n", jsx(_components.p, {
      children: ["PortAudio provides the option to register a callback that will be called when a stream has stopped playing which takes the user data as an argument. This can be used to delete dynamically allocated data, and can be set with ", jsx(_components.code, {
        children: "setFinishedCallBack()"
      }), ".", jsx(_components.br, {}), "\n", "An example  might look like:"]
    }), "\n", jsx(_components.pre, {
      children: jsx(_components.code, {
        children: "    void streamFinished(void* data){\r\n        Osc* o = (Osc*)data;\r\n        delete o;\r\n    }\r\n\r\n    int main() {\r\n        Osc* osc = new Osc(440);\r\n        Pa a(paFunc, osc);\r\n        a.setFinishedCallBack(streamFinished);\r\n        a.start(Pa::waitForKey);\r\n        return 0;\r\n    }\n"
      })
    }), "\n", jsx(_components.p, {
      children: "Alternatively, you can pass the data as a shared_ptr, which will delete resources automatically:"
    }), "\n", jsx(_components.pre, {
      children: jsx(_components.code, {
        children: "    Osc* osc = new Osc(440);\r\n    Pa a(paFunc, std::shared_ptr<Osc>(osc));\r\n\n"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Querying / setting audio devices:"
      })
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.code, {
        children: "listDevices()"
      }), " prints a list of available input and output devices, sorted by device ID."]
    }), "\n", jsx(_components.p, {
      children: ["To set an input or output device, enter a device ID with ", jsx(_components.code, {
        children: "setInputDevice(ID)"
      }), " or ", jsx(_components.code, {
        children: "setOutputDevice(ID)"
      }), " respectively."]
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.code, {
        children: "getDeviceInfo(ID)"
      }), " prints additional information about a device."]
    }), "\n", jsx(_components.hr, {}), "\n", jsx(_components.h3, {
      children: "Reference:"
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Constructors"
      })
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.code, {
        children: "Pa(callBack, userData)"
      }), "  "]
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "Pa(callBack, inChannels, outChannels, SampleRate, FramesPerBuffer, userData)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Functions"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void start()"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void start(RunMode mode)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void start(unsigned long sleepTime)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void stop()"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void stop(bool close)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void terminate()"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void setSleepTime(unsigned long time)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void setSampleFormat(PaSampleFormat format)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void setFinishedCallBack(void(*callback)(void* data))"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void listDevices()"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void getDeviceInfo(unsigned int index)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void setInputDevice(unsigned int index)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void setOutputDevice(unsigned int index)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Typedefs"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "void miniCallBack(const float*, float*, long, void*)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "int mainCallBack(const void*, void*, unsigned long, const PaStreamCallbackTimeInfo*, PaStreamCallbackFlags, void*)"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Enums"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "RunMode {dontTerminate, wait, sleep, waitForKey}"
      })
    })]
  });
}
function MDXContent$1(props = {}) {
  const {
    wrapper: MDXLayout
  } = props.components || {};
  return MDXLayout ? jsx(MDXLayout, {
    ...props,
    children: jsx(_createMdxContent$1, {
      ...props
    })
  }) : _createMdxContent$1(props);
}

/*
@pragma

title: sound-lib
linkmode: card
date: 2019-04-04
description: audio library
index: 1
*/
function _createMdxContent(props) {
  const _components = {
    code: "code",
    div: "div",
    h4: "h4",
    hr: "hr",
    p: "p",
    pre: "pre",
    strong: "strong",
    ...props.components
  };
  return jsx(_components.div, {
    class: "markdown-content",
    children: ["\n", jsx(_components.h4, {
      children: "SoundLib"
    }), "\n", jsx(_components.p, {
      children: "This project is the start of what is to be an audio programming environment. SoundLib is just a working title, currently it's a library of objects for dsp and control."
    }), "\n", jsx(_components.hr, {}), "\n", jsx(_components.p, {
      children: ["The main audio base-class ", jsx(_components.strong, {
        children: "Sig"
      }), " should provide everything needed to incorporate classes from other libraries like Stk or Maximilian:"]
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.strong, {
        children: "variables:"
      }), "\r\n", jsx(_components.code, {
        children: "float* inputs[num_inlets]"
      }), " (default is 64)\r\n", jsx(_components.code, {
        children: "float* input"
      }), " (same as inputs[0])\r\n", jsx(_components.code, {
        children: "float output"
      }), "\r\n", jsx(_components.code, {
        children: "float val"
      }), " provided to store 1 intial value"]
    }), "\n", jsx(_components.p, {
      children: jsx(_components.strong, {
        children: "Functions:"
      })
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.strong, {
        children: "-init:"
      }), "\r\n", jsx(_components.code, {
        children: "void init(uint _inlets = 1, bool _summing = auto_summing)"
      }), " sets number of active inlets, toggles summing\r\n-Each inlet is itself a summing-bus with a max of 64 parralel inputs.\r\n-This can be overriden in which case each inlet is mapped directly to the summing input,\r\n-otherwise each of the 64 inlets ", jsx(_components.code, {
        children: "inputs[...]"
      }), " is mapped to a summing output.\r\n", jsx(_components.code, {
        children: "void initVal(float* val, int inlet)"
      }), " points an inlet to any existing float\r\n", jsx(_components.code, {
        children: "void setVal(float f, int inlet = 1)"
      }), " assigns a value to val and points an inlet to it"]
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.strong, {
        children: "-constructors:"
      }), "\r\n", jsx(_components.code, {
        children: "Sig(double val = 0)"
      }), " (truncates to float)\r\n", jsx(_components.code, {
        children: "Sig(uint inlets, bool summing)"
      }), " construct with n inlets, summing"]
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.strong, {
        children: "-dsp:"
      }), "\r\n", jsx(_components.code, {
        children: "virtual void dsp()"
      }), " this is where a child class should implement it's dsp routine\r\n", jsx(_components.code, {
        children: "virtual float out()"
      }), " these can be implemented to add dsp called by the user instead of being iniked by the library\r\n", jsx(_components.code, {
        children: "virtual float out(double in)"
      })]
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.strong, {
        children: "-connecting:"
      }), "\r\n", jsx(_components.code, {
        children: "void connect(Sig* child, uint inlet = 0)"
      }), " adds a child object to the Sig graph, disconnecting it from the root node, and connect's a's output to b's input at a specified inlet.\r\n", jsx(_components.code, {
        children: "void disconnect(Sig* child, uint inlet = 0)"
      }), " disconnects, and will reconnect b to the root node if neccesary."]
    }), "\n", jsx(_components.p, {
      children: ["These call external ", jsx(_components.code, {
        children: "sig_connect"
      }), "/", jsx(_components.code, {
        children: "sig_disconect"
      }), " functions which also include\r\n", jsx(_components.code, {
        children: "sig_connect(float* a, Sig* b, uint inlet = 0)"
      }), " which will connect (or remove) any float* to an inlet"]
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.strong, {
        children: "-others:"
      }), "\r\n", jsx(_components.code, {
        children: "void Call()"
      }), " this is calls dsp() and sumInputs() if summing, and is called by the dsp scheduler\r\n", jsx(_components.code, {
        children: "virtual void bypass_summing(uint inlet = 0)"
      }), " this called by Connect/disconnect\r\n", jsx(_components.code, {
        children: "void sumInputs()"
      })]
    }), "\n", jsx(_components.p, {
      children: "Here is an example:"
    }), "\n", jsx(_components.pre, {
      children: jsx(_components.code, {
        children: "\t// 2-inlet sum (like +~ in PD)\r\n   \tclass Sum : public Sig{\r\n    public:\r\n        Sum(double f = 0){\r\n            init(2); // 2 inlets\r\n            setVal(f, 1); // set default val to right inlet\r\n        }\r\n        \r\n        void dsp(){ \r\n            output = *inputs[0];\r\n            output += *inputs[1];\r\n        }\r\n    };\n"
      })
    }), "\n", jsx(_components.hr, {}), "\n", jsx(_components.p, {
      children: ["the base class for control objects is ", jsx(_components.strong, {
        children: "Ctl"
      }), ". Control messages have a simple structure currently and all message sources are polling to generate messages, Events and a different message protocol of some kind will be incorporated."]
    }), "\n", jsx(_components.p, {
      children: "The Msg struct has an int for number of Vals, a type field, an index that can be set by the caller, and an array of n Vals. Val is a union that can take on float int or note struct types. Depending on how parameters are parsed and from protocols like midi, osc or fudi this will likely change."
    }), "\n", jsx(_components.p, {
      children: "Ctl provides a member Msg, and the following functions:"
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.code, {
        children: "virtual void run(Msg _m){}"
      }), " this is the control equivalent of dsp() in Sig."]
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "virtual void run(){}"
      })
    }), "\n", jsx(_components.p, {
      children: jsx(_components.code, {
        children: "virtual void onConnect(Ctl* child){}"
      })
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.code, {
        children: "void msg_alloc(size_t num)"
      }), " this must be called to allocate the contents of a message"]
    }), "\n", jsx(_components.p, {
      children: [jsx(_components.code, {
        children: "void copy_msg(Msg _m)"
      }), " copy the contents of an incoming message"]
    }), "\n", jsx(_components.hr, {}), "\n", jsx(_components.p, {
      children: "Sig objects are in soundlib_sig.h and expr.h, which is an audio expression parser like pd's expr~ with the variables f0-f63 corresponding to it's inlets. Ctl objects are in soundlib_ctl.h."
    })]
  });
}
function MDXContent(props = {}) {
  const {
    wrapper: MDXLayout
  } = props.components || {};
  return MDXLayout ? jsx(MDXLayout, {
    ...props,
    children: jsx(_createMdxContent, {
      ...props
    })
  }) : _createMdxContent(props);
}

var _tmpl$$2 = /*#__PURE__*/template(`<div class=menu>`),
  _tmpl$2 = /*#__PURE__*/template(`<a>`);
function Menu(props) {
  const location = useLocation();
  const space = props.l ? '\u00a0' : '';
  var _el$ = _tmpl$$2();
  insert(_el$, createComponent(For, {
    get each() {
      return props.links;
    },
    children: (link, i) => (() => {
      var _el$2 = _tmpl$2(),
        _o$ = getOwner();
      insert(_el$2, (() => {
        var _c$ = memo(() => i() === 0);
        return () => _c$() ? link.name : memo(() => location.pathname === link.path)() ? (props.l || '') + link.name + (props.r || '') : space + link.name + space;
      })());
      effect(() => ({
        e: link.path,
        t: (i() === 0 ? 'menu-title' : 'menu-sub') + (i() !== 0 && props.u && location.pathname === link.path ? ' menu-sel' : '') + (link.class ? ' ' + link.class : '')
      }), ({
        e,
        t
      }, _p$) => {
        e !== _p$?.e && setAttribute(_el$2, "href", e);
        className(_el$2, t, _p$?.t);
        claimElement(_el$2, _o$);
      });
      return _el$2;
    })()
  }));
  return _el$;
}

var _tmpl$$1 = /*#__PURE__*/template(`<div><!><!>`);
const links = [{
  name: 'Ollie Razdow',
  path: '/'
}, {
  name: 'projects',
  path: '/projects'
}, {
  name: 'about',
  path: '/about'
}, {
  name: '',
  path: 'http://www.github.com/orazdow',
  class: 'gh-logo'
}];
function Home(props) {
  const location = useLocation();
  var _el$ = _tmpl$$1(),
    _el$2 = _el$.firstChild,
    _el$3 = _el$2.nextSibling;
  insert(_el$, createComponent(Menu, {
    links: links,
    l: "[",
    r: "]"
  }), _el$2);
  insert(_el$, () => props.children, _el$3);
  effect(() => readShallow(location.pathname === '/' ? 'main-template home-page' : 'main-template'), (_v$, _$p) => {
    className(_el$, _v$, _$p);
  });
  return _el$;
}

const routes = [{
  path: '/about',
  component: () => createComponent(Home, {
    get children() {
      return createComponent(MDXContent$3, {});
    }
  })
}, {
  path: '/',
  component: () => createComponent(Home, {
    get children() {
      return createComponent(MDXContent$2, {});
    }
  })
}, {
  path: '/projects',
  component: () => createComponent(Home, {
    get children() {
      return createComponent(f, {});
    }
  })
}, {
  path: '/projects/Portaudio_Wrapper',
  component: MDXContent$1
}, {
  path: '/projects/soundlib',
  component: MDXContent
}];

var _tmpl$ = /*#__PURE__*/template(`<div class=main-view>`);
const Router = createRouter({
  routes
});
render(() => (() => {
  var _el$ = _tmpl$();
  insert(_el$, createComponent(Router, {}));
  return _el$;
})(), document.getElementById('root'));
