(function(l, r) { if (!l || l.getElementById('livereloadscript')) return; r = l.createElement('script'); r.async = 1; r.src = '//' + (self.location.host || 'localhost').split(':')[0] + ':35729/livereload.js?snipver=1'; r.id = 'livereloadscript'; l.getElementsByTagName('head')[0].appendChild(r) })(self.document);
//#region src/core/constructors.ts
const PROMISE_CONSTRUCTOR = () => {
	const resolver = {
		p: 0,
		s: 0,
		f: 0
	};
	resolver.p = new Promise((resolve, reject) => {
		resolver.s = resolve;
		resolver.f = reject;
	});
	return resolver;
};
const ITERATOR_CONSTRUCTOR = (symbol) => (sequence) => () => {
	let index = 0;
	const instance = {
		[symbol]() {
			return instance;
		},
		next() {
			if (index > sequence.d) return {
				done: true,
				value: void 0
			};
			const currentIndex = index++;
			const data = sequence.v[currentIndex];
			if (currentIndex === sequence.t) throw data;
			return {
				done: currentIndex === sequence.d,
				value: data
			};
		}
	};
	return instance;
};
const ASYNC_ITERATOR_CONSTRUCTOR = (symbol, createPromise) => (stream) => () => {
	let count = 0;
	let doneAt = -1;
	let isThrow = false;
	const buffer = [];
	const pending = [];
	const internal = { finalize(i = 0, len = pending.length) {
		for (; i < len; i++) pending[i].s({
			done: true,
			value: void 0
		});
	} };
	stream.on({
		next(value) {
			const temp = pending.shift();
			if (temp) temp.s({
				done: false,
				value
			});
			buffer.push(value);
		},
		throw(value) {
			const temp = pending.shift();
			if (temp) temp.f(value);
			internal.finalize();
			doneAt = buffer.length;
			isThrow = true;
			buffer.push(value);
		},
		return(value) {
			const temp = pending.shift();
			if (temp) temp.s({
				done: true,
				value
			});
			internal.finalize();
			doneAt = buffer.length;
			buffer.push(value);
		}
	});
	const instance = {
		[symbol]() {
			return instance;
		},
		next() {
			if (doneAt === -1) {
				const index = count++;
				if (index >= buffer.length) {
					const temp = createPromise();
					pending.push(temp);
					return temp.p;
				}
				return {
					done: false,
					value: buffer[index]
				};
			}
			if (count > doneAt) return {
				done: true,
				value: void 0
			};
			const index = count++;
			const value = buffer[index];
			if (index !== doneAt) return {
				done: false,
				value
			};
			if (isThrow) return Promise.reject(value);
			return {
				done: true,
				value
			};
		}
	};
	return instance;
};
const ARRAY_BUFFER_CONSTRUCTOR = (b64) => {
	const decoded = atob(b64);
	const length = decoded.length;
	const arr = new Uint8Array(length);
	for (let i = 0; i < length; i++) arr[i] = decoded.charCodeAt(i);
	return arr.buffer;
};
//#endregion
//#region src/core/compat.ts
/**
* Flags for runtime features the deserializing target is assumed to support.
* Every flag is enabled by default; pass a bitwise-OR of the ones to switch off
* as `disabledFeatures` so the output avoids syntax or globals the target lacks
* (for example disable {@link Feature.Temporal} for a runtime without the
* Temporal API). A value that requires a disabled feature throws instead of
* being serialized.
*
* Stays a runtime `enum` so the published declaration is unchanged for
* consumers. Its values must match the internal bits (checked by
* test/feature.test.ts).
*/
let Feature = /* @__PURE__ */ function(Feature) {
	/** `AggregateError`. */
	Feature[Feature["AggregateError"] = 1] = "AggregateError";
	/**
	* @deprecated Has no effect. Output follows the syntax of the build seroval
	* runs in: arrow functions, or `function` expressions in an ES5 build.
	*/
	Feature[Feature["ArrowFunction"] = 2] = "ArrowFunction";
	/** Preserving `Error.prototype.stack`. */
	Feature[Feature["ErrorPrototypeStack"] = 4] = "ErrorPrototypeStack";
	/** `Object.assign`, used to rebuild objects with special keys. */
	Feature[Feature["ObjectAssign"] = 8] = "ObjectAssign";
	/** `BigInt64Array` / `BigUint64Array`. */
	Feature[Feature["BigIntTypedArray"] = 16] = "BigIntTypedArray";
	/** `RegExp`. */
	Feature[Feature["RegExp"] = 32] = "RegExp";
	/** The `Temporal` API. */
	Feature[Feature["Temporal"] = 64] = "Temporal";
	return Feature;
}({});
const JSON_COMPATIBLE = /^(?:[^"\\\x00-\x1f]|\\["\\nrbtf])*$/;
const ESCAPE_SEQUENCE = /(\\\\|\\"|\\n|\\r|\\b|\\t|\\f|\\u2028|\\u2029|\\x3C)/g;
function deserializeString(str) {
	if (typeof str !== "string") return str.replace(ESCAPE_SEQUENCE, deserializeString);
	let index = str.indexOf("\\");
	if (index === -1) return str;
	if (JSON_COMPATIBLE.test(str)) return JSON.parse("\"" + str + "\"");
	let result = "";
	let lastPos = 0;
	const last = str.length - 1;
	while (index !== -1 && index < last) {
		let replacement;
		let length = 2;
		switch (str.charCodeAt(index + 1)) {
			case 92:
				replacement = "\\";
				break;
			case 34:
				replacement = "\"";
				break;
			case 110:
				replacement = "\n";
				break;
			case 114:
				replacement = "\r";
				break;
			case 98:
				replacement = "\b";
				break;
			case 116:
				replacement = "	";
				break;
			case 102:
				replacement = "\f";
				break;
			case 120:
				if (str.startsWith("3C", index + 2)) {
					replacement = "<";
					length = 4;
				}
				break;
			case 117: if (str.startsWith("2028", index + 2)) {
				replacement = "\u2028";
				length = 6;
			} else if (str.startsWith("2029", index + 2)) {
				replacement = "\u2029";
				length = 6;
			}
		}
		if (replacement) {
			result += str.slice(lastPos, index) + replacement;
			lastPos = index + length;
			index = str.indexOf("\\", lastPos);
		} else index = str.indexOf("\\", index + 1);
	}
	return result + str.slice(lastPos);
}
/** The production message: the code, the step and the docs link, no values. */
function getProdMessage(code, step) {
	return "Seroval " + code + (step ? " (" + step + ")" : "") + ": https://seroval.pages.dev/docs/errors/" + code;
}
//#endregion
//#region src/core/errors.ts
const STEPS = {
	parsing: "parse",
	serialization: "serialize",
	deserialization: "deserialize"
};
const STEP_CODES = {
	parse: "SRV014",
	serialize: "SRV015",
	deserialize: "SRV016"
};
function getMessage(init) {
	return getProdMessage(init.code, init.step);
}
function resolveStepInit(type, cause) {
	const step = STEPS[type];
	if (!step) return {
		code: STEP_CODES.parse,
		details: { cause },
		message: void 0
	};
	if (cause instanceof SerovalError) return {
		code: cause.code,
		step,
		details: { cause },
		message: void 0,
		path: Array.isArray(cause.path) ? cause.path.slice() : void 0,
		nodeType: cause.nodeType,
		nodeId: cause.nodeId,
		tag: cause.tag,
		limit: cause.limit,
		detail: cause.detail
	};
	return {
		code: STEP_CODES[step],
		step,
		details: { cause }
	};
}
function createInit(code, details, fields) {
	return {
		code,
		details,
		...fields
	};
}
function isNode(value) {
	return typeof value === "object" && value !== null && typeof value.t === "number";
}
var SerovalError = class SerovalError extends Error {
	/**
	* `type` is the step that failed (`parsing`, `serialization` or
	* `deserialization`) and `cause` is the error it wraps. A wrapper takes the
	* code of a wrapped seroval error. Subclasses pass `init` instead.
	*/
	constructor(type, cause, init) {
		const resolved = init ?? resolveStepInit(type, cause);
		super(getMessage(resolved), { cause });
		this.name = "SerovalError";
		this.cause = cause;
		this.code = resolved.code;
		if (resolved.step) this.step = resolved.step;
		if (resolved.path) this.path = resolved.path;
		if (resolved.nodeType !== void 0) this.nodeType = resolved.nodeType;
		if (resolved.nodeId !== void 0) this.nodeId = resolved.nodeId;
		if (resolved.tag !== void 0) this.tag = resolved.tag;
		if (resolved.limit !== void 0) this.limit = resolved.limit;
		if (resolved.detail !== void 0) this.detail = resolved.detail;
		if (!init && cause instanceof SerovalError && cause.step === void 0 && Object.isExtensible(cause)) cause.step = resolved.step;
	}
};
var SerovalDeserializationError = class extends SerovalError {
	constructor(cause) {
		super("deserialization", cause);
		this.name = "SerovalDeserializationError";
	}
};
var SerovalUnsupportedNodeError = class extends SerovalError {
	constructor(node, detail) {
		const fields = {
			nodeType: node.t,
			detail
		};
		if (typeof node.i === "number") fields.nodeId = node.i;
		super("", void 0, createInit("SRV002", {
			nodeType: node.t,
			nodeId: fields.nodeId,
			detail
		}, fields));
		this.name = "SerovalUnsupportedNodeError";
	}
};
var SerovalMissingPluginError = class extends SerovalError {
	constructor(tag) {
		super("", void 0, createInit("SRV003", { tag }, { tag }));
		this.name = "SerovalMissingPluginError";
	}
};
var SerovalPluginValidationError = class extends SerovalError {
	constructor(tag, field) {
		super("", void 0, createInit("SRV013", {
			tag,
			field
		}, { tag }));
		this.field = field;
		this.name = "SerovalPluginValidationError";
	}
};
var SerovalMissingInstanceError = class extends SerovalError {
	constructor(tag) {
		super("", void 0, createInit("SRV004", { tag }, { tag }));
		this.name = "SerovalMissingInstanceError";
	}
};
var SerovalMissingReferenceForIdError = class extends SerovalError {
	constructor(id) {
		super("", void 0, createInit("SRV006", { id }));
		this.name = "SerovalMissingReferenceForIdError";
	}
};
var SerovalMalformedNodeError = class extends SerovalError {
	/**
	* `node` is what the throw site has at hand. It can be a part of a node, such
	* as a key, so `nodeType` and `nodeId` are set only when it is a node.
	*/
	constructor(node, detail) {
		const fields = { detail };
		if (isNode(node)) {
			fields.nodeType = node.t;
			if (typeof node.i === "number") fields.nodeId = node.i;
		}
		super("", void 0, createInit("SRV008", {
			nodeType: fields.nodeType,
			nodeId: fields.nodeId,
			detail
		}, fields));
		this.name = "SerovalMalformedNodeError";
	}
};
var SerovalConflictedNodeIdError = class extends SerovalError {
	constructor(node) {
		const nodeId = node.i;
		super("", void 0, createInit("SRV009", { nodeId }, { nodeId }));
		this.name = "SerovalConflictedNodeIdError";
	}
};
var SerovalDepthLimitError = class extends SerovalError {
	constructor(limit) {
		super("", void 0, createInit("SRV010", { limit }, { limit }));
		this.name = "SerovalDepthLimitError";
	}
};
var SerovalStreamConsumedError = class extends SerovalError {
	constructor() {
		super("", void 0, createInit("SRV017", {}));
		this.name = "SerovalStreamConsumedError";
	}
};
var SerovalBase64LimitError = class extends SerovalError {
	constructor(limit) {
		super("", void 0, createInit("SRV020", { limit }, { limit }));
		this.name = "SerovalBase64LimitError";
	}
};
//#endregion
//#region src/core/symbols.ts
const SYM_ASYNC_ITERATOR = Symbol.asyncIterator;
const SYM_HAS_INSTANCE = Symbol.hasInstance;
const SYM_IS_CONCAT_SPREADABLE = Symbol.isConcatSpreadable;
const SYM_ITERATOR = Symbol.iterator;
const SYM_MATCH = Symbol.match;
const SYM_MATCH_ALL = Symbol.matchAll;
const SYM_REPLACE = Symbol.replace;
const SYM_SEARCH = Symbol.search;
const SYM_SPECIES = Symbol.species;
const SYM_SPLIT = Symbol.split;
const SYM_TO_PRIMITIVE = Symbol.toPrimitive;
const SYM_TO_STRING_TAG = Symbol.toStringTag;
const SYM_UNSCOPABLES = Symbol.unscopables;
//#endregion
//#region src/core/constants.ts
const TEMPORAL_TYPE_NAME = {
	[0]: "Instant",
	[1]: "Duration",
	[2]: "PlainDate",
	[3]: "PlainDateTime",
	[4]: "PlainMonthDay",
	[5]: "PlainTime",
	[6]: "PlainYearMonth",
	[7]: "ZonedDateTime"
};
const SYMBOL_REF = {
	[0]: SYM_ASYNC_ITERATOR,
	[1]: SYM_HAS_INSTANCE,
	[2]: SYM_IS_CONCAT_SPREADABLE,
	[3]: SYM_ITERATOR,
	[4]: SYM_MATCH,
	[5]: SYM_MATCH_ALL,
	[6]: SYM_REPLACE,
	[7]: SYM_SEARCH,
	[8]: SYM_SPECIES,
	[9]: SYM_SPLIT,
	[10]: SYM_TO_PRIMITIVE,
	[11]: SYM_TO_STRING_TAG,
	[12]: SYM_UNSCOPABLES
};
const CONSTANT_VAL = {
	[2]: true,
	[3]: false,
	[1]: void 0,
	[0]: null,
	[4]: -0,
	[5]: Infinity,
	[6]: -Infinity,
	[7]: NaN
};
const ERROR_CONSTRUCTOR = {
	[0]: Error,
	[1]: EvalError,
	[2]: RangeError,
	[3]: ReferenceError,
	[4]: SyntaxError,
	[5]: TypeError,
	[6]: URIError
};
const TYPED_ARRAY_CONSTRUCTOR = {
	[8]: Float32Array,
	[9]: Float64Array,
	[2]: Int16Array,
	[3]: Int32Array,
	[1]: Int8Array,
	[5]: Uint16Array,
	[6]: Uint32Array,
	[4]: Uint8Array,
	[7]: Uint8ClampedArray
};
const BIG_INT_TYPED_ARRAY_CONSTRUCTOR = {
	[1]: BigInt64Array,
	[2]: BigUint64Array
};
const INV_REFERENCE = /* @__PURE__ */ new Map();
/** Returns whether a reference `id` has been registered with {@link createReference}. */
function hasReference(id) {
	return INV_REFERENCE.has(id);
}
/**
* Returns the value registered under a reference id.
*
* @throws {SerovalMissingReferenceForIdError} If no value was registered for the id.
*/
function getReference(id) {
	if (hasReference(id)) return INV_REFERENCE.get(id);
	throw new SerovalMissingReferenceForIdError(id);
}
//#endregion
//#region src/core/sequence.ts
/**
* An internal class rather than a tagged POJO: identity is checked with
* `instanceof`, which untrusted input cannot forge. The class is exported
* because bundlers cannot drop an unexported top-level class.
* The eval-based `deserialize` path still rebuilds a `{__SEROVAL_SEQUENCE__…}`
* POJO from embedded source - it has no access to this class - so a value read
* back through `deserialize` is not an instance and, by design, is not treated
* as a genuine Sequence on re-serialization.
*/
var Sequence = class {
	constructor(values, throwAt, doneAt) {
		this.v = values;
		this.t = throwAt;
		this.d = doneAt;
	}
};
function isSequence(value) {
	return value instanceof Sequence;
}
function createSequence(values, throwAt, doneAt) {
	return new Sequence(values, throwAt, doneAt);
}
const createIterator = /* @__PURE__ */ ITERATOR_CONSTRUCTOR(SYM_ITERATOR);
function sequenceToIterator(sequence) {
	return createIterator(sequence);
}
//#endregion
//#region src/core/live-stream.ts
const BRAND = /* @__PURE__ */ Symbol("LiveStream");
function isLiveStream(value) {
	return value != null && value[BRAND] === true;
}
//#endregion
//#region src/core/stream.ts
/**
* An internal class rather than a tagged POJO: identity is checked with
* `instanceof`, which untrusted input cannot forge. The class is exported
* because bundlers cannot drop an unexported top-level class.
*
* The behavior is intentionally duplicated from `STREAM_CONSTRUCTOR`. That
* constructor's source is embedded verbatim into the eval-based `deserialize`
* output, which has no access to this class, so the two cannot be shared. A
* stream read back through `deserialize` is therefore a plain POJO and, by
* design, is not treated as a genuine Stream on re-serialization. Keep the two
* implementations in sync.
*/
var Stream = class {
	constructor(live) {
		this.buffer = [];
		this.listeners = [];
		this.alive = true;
		this.success = false;
		this.count = 0;
		this.live = live;
	}
	flush(value, mode) {
		this.live > 1 || this.buffer.push(value);
		for (let x = 0; x < this.count; x++) this.listeners[x]?.[mode](value);
	}
	replay(listener) {
		for (let x = 0, z = this.buffer.length; x < z; x++) {
			const current = this.buffer[x];
			if (!this.alive && x === z - 1) listener[this.success ? "return" : "throw"](current);
			else listener.next(current);
		}
	}
	on(listener) {
		if (this.live > 1) throw new SerovalStreamConsumedError();
		let subscribed = this.alive;
		let temp = 0;
		if (subscribed) {
			for (; temp < this.count; temp++) if (!this.listeners[temp]) break;
			if (temp === this.count) this.count++;
			this.listeners[temp] = listener;
		}
		this.replay(listener);
		if (this.live) {
			this.live = 2;
			this.buffer.length = 0;
		}
		return () => {
			if (this.alive && subscribed) {
				subscribed = false;
				this.listeners[temp] = void 0;
				while (this.count > 0 && !this.listeners[this.count - 1]) this.count--;
				this.listeners.length = this.count;
			}
		};
	}
	/**
	* Returns the events of a stream that has ended, without subscribing, so a
	* live receiver is not consumed. The last value is the `return` or `throw`
	* value. Returns `undefined` while the stream is open, or when a live
	* receiver was already consumed and has no events left.
	* @internal
	*/
	endedEvents() {
		if (this.alive || this.live > 1) return void 0;
		return {
			values: this.buffer.slice(),
			success: this.success
		};
	}
	next(value) {
		if (this.alive) this.flush(value, "next");
	}
	throw(value) {
		if (this.alive) {
			this.flush(value, "throw");
			this.alive = false;
			this.success = false;
			this.listeners.length = 0;
		}
	}
	return(value) {
		if (this.alive) {
			this.flush(value, "return");
			this.alive = false;
			this.success = true;
			this.listeners.length = 0;
		}
	}
};
function isStream(value) {
	return value instanceof Stream || isLiveStream(value);
}
/** Creates an empty {@link Stream} that can be driven manually. */
function createStream() {
	return new Stream();
}
const createAsyncIterable = /* @__PURE__ */ ASYNC_ITERATOR_CONSTRUCTOR(SYM_ASYNC_ITERATOR, PROMISE_CONSTRUCTOR);
/**
* Adapts a {@link Stream} into an async-iterable factory, so a stream can be
* consumed with `for await`. Each call to the returned factory produces an
* independent iterator over the stream's values.
*/
function streamToAsyncIterable(stream) {
	return createAsyncIterable(stream);
}
function createPlugin(plugin) {
	return plugin;
}
function dedupePlugins(deduped, plugins) {
	for (let i = 0, len = plugins.length; i < len; i++) {
		const current = plugins[i];
		if (!deduped.has(current)) {
			deduped.add(current);
			if (current.extends) dedupePlugins(deduped, current.extends);
		}
	}
}
const RESOLVED_PLUGINS$1 = /* @__PURE__ */ new WeakMap();
function matchResolved(resolved, plugins, added) {
	for (let i = 0, len = plugins.length; i < len; i++) {
		const current = plugins[i];
		if (current === resolved[added]) {
			added++;
			if (current.extends) {
				added = matchResolved(resolved, current.extends, added);
				if (added === -1) return -1;
			}
		} else {
			const index = resolved.indexOf(current);
			if (index === -1 || index >= added) return -1;
		}
	}
	return added;
}
function resolvePlugins(plugins) {
	if (plugins) {
		const cached = RESOLVED_PLUGINS$1.get(plugins);
		if (cached && matchResolved(cached, plugins, 0) === cached.length) return cached;
		const deduped = /* @__PURE__ */ new Set();
		dedupePlugins(deduped, plugins);
		const resolved = [...deduped];
		RESOLVED_PLUGINS$1.set(plugins, resolved);
		return resolved;
	}
}

//#endregion
//#region src/core/binary-neutral.ts
const MIN_NATIVE_BASE64_LENGTH = 512;
function decodeArrayBuffer(source) {
	if (source.length < MIN_NATIVE_BASE64_LENGTH || typeof Buffer === "undefined") return ARRAY_BUFFER_CONSTRUCTOR(source);
	const decoded = atob(source);
	const buffer = new ArrayBuffer(decoded.length);
	Buffer.from(buffer).write(decoded, "latin1");
	return buffer;
}
function constructError(create) {
	const limit = Error.stackTraceLimit;
	if (typeof limit !== "number") return create();
	Reflect.set(Error, "stackTraceLimit", 0);
	try {
		return create();
	} finally {
		Reflect.set(Error, "stackTraceLimit", limit);
	}
}

//#region src/core/utils/valid-properties.ts
function isValidKey(key) {
	switch (key) {
		case "constructor":
		case "__proto__":
		case "prototype":
		case "__defineGetter__":
		case "__defineSetter__":
		case "__lookupGetter__":
		case "__lookupSetter__": return false;
		default: return true;
	}
}
function isValidSymbol(symbol) {
	switch (symbol) {
		case SYM_ASYNC_ITERATOR:
		case SYM_IS_CONCAT_SPREADABLE:
		case SYM_TO_STRING_TAG:
		case SYM_ITERATOR: return true;
		default: return false;
	}
}
//#endregion
//#region src/core/context/deserializer.ts
const DEFAULT_MAX_BASE64_LENGTH = 1e6;
const MAX_BIGINT_LENGTH = 1e4;
const MAX_REGEXP_SOURCE_LENGTH = 2e4;
function applyObjectFlag(obj, flag) {
	switch (flag) {
		case 3: return Object.freeze(obj);
		case 1: return Object.preventExtensions(obj);
		case 2: return Object.seal(obj);
		default: return obj;
	}
}
const MAX_REGEXP_PROPERTY_ESCAPES = 32;
const REGEXP_PROPERTY_ESCAPE = /\\[pP]\{/g;
const REGEXP_EMOJI_ESCAPE = /\\p\{RGI_Emoji/g;
function createBaseDeserializerContext(options) {
	const maxBase64Length = options.maxBase64Length ?? DEFAULT_MAX_BASE64_LENGTH;
	if (!Number.isSafeInteger(maxBase64Length) || maxBase64Length < 0) {
		const error = new RangeError(getProdMessage("SRV019"));
		throw Object.assign(error, { code: "SRV019" });
	}
	const refs = options.refs ?? /* @__PURE__ */ new Map();
	if (!("types" in refs)) Object.assign(refs, { types: /* @__PURE__ */ new Map() });
	return {
		plugins: options.plugins,
		refs,
		features: options.features ?? 127 ^ (options.disabledFeatures ?? 0),
		depthLimit: options.depthLimit || 64,
		maxBase64Length,
		regexpPropertyEscapes: MAX_REGEXP_PROPERTY_ESCAPES,
		settlements: []
	};
}
function createCrossDeserializerContext(options) {
	return {
		base: createBaseDeserializerContext(options),
		marked: void 0
	};
}
function guardIndexedValue(ctx, id) {
	const node = {
		t: 4,
		i: id
	};
	if (id < 0 || !Number.isInteger(id)) throw new SerovalMalformedNodeError(node, "id must be a non-negative integer");
	if (ctx.refs.has(id)) throw new SerovalConflictedNodeIdError(node);
}
function isThennable(value) {
	return !!value && (typeof value === "object" || typeof value === "function") && "then" in value && typeof value.then === "function";
}
const ignoreRejection = () => {};
function assignIndexedValue(ctx, id, value) {
	guardIndexedValue(ctx.base, id);
	if (value instanceof Promise) value.catch(ignoreRejection);
	const marked = ctx.marked;
	if (!marked || marked.has(id)) ctx.base.refs.set(id, value);
	return value;
}
function deserializeKnownValue(node, record, key) {
	if (Object.hasOwn(record, key)) return record[key];
	throw new SerovalMalformedNodeError(node, "value is not a known one");
}
function deserializeReference(ctx, node) {
	return assignIndexedValue(ctx, node.i, getReference(deserializeString(node.s)));
}
function validateNodeList(node, list) {
	if (!Array.isArray(list)) throw new SerovalMalformedNodeError(node, "expected a list");
}
function deserializeArray(ctx, depth, node) {
	const items = node.a;
	validateNodeList(node, items);
	const len = items.length;
	const result = assignIndexedValue(ctx, node.i, new Array(len));
	for (let i = 0, item; i < len; i++) {
		item = items[i];
		if (item) result[i] = deserialize$1(ctx, depth, item);
	}
	applyObjectFlag(result, node.o);
	return result;
}
function assignStringProperty(object, key, value) {
	if (isValidKey(key)) object[key] = value;
	else Object.defineProperty(object, key, {
		value,
		configurable: true,
		enumerable: true,
		writable: true
	});
}
const SYM_NONE = Symbol();
function validatePropertyValue(key, value) {
	if (value.t === 28 && key !== SYM_ITERATOR || value.t === 30 && key !== SYM_ASYNC_ITERATOR) throw new SerovalMalformedNodeError(value);
}
function assignProperty(ctx, depth, object, key, value) {
	if (typeof key === "string") {
		validatePropertyValue(SYM_NONE, value);
		assignStringProperty(object, deserializeString(key), deserialize$1(ctx, depth, value));
	} else {
		const actual = deserialize$1(ctx, depth, key);
		switch (typeof actual) {
			case "string":
				validatePropertyValue(SYM_NONE, value);
				assignStringProperty(object, actual, deserialize$1(ctx, depth, value));
				break;
			case "symbol":
				if (isValidSymbol(actual)) {
					validatePropertyValue(actual, value);
					object[actual] = deserialize$1(ctx, depth, value);
				}
				break;
			default: throw new SerovalMalformedNodeError(key, "property key must be a string or a symbol");
		}
	}
}
function assignNodeType(ctx, id, type) {
	ctx.base.refs.types.set(id, type);
}
function validateNodeType(ctx, node, id, type) {
	if (ctx.base.refs.types.get(id) !== type) throw new SerovalMalformedNodeError(node, "the node it refers to has a different type");
}
function deserializeProperties(ctx, depth, node, result) {
	const keys = node.k;
	validateNodeList(node, keys);
	validateNodeList(node, node.v);
	const len = keys.length;
	if (len > 0) for (let i = 0, vals = node.v; i < len; i++) assignProperty(ctx, depth, result, keys[i], vals[i]);
	return result;
}
function deserializeObject(ctx, depth, node) {
	const result = assignIndexedValue(ctx, node.i, node.t === 10 ? {} : Object.create(null));
	deserializeProperties(ctx, depth, node.p, result);
	applyObjectFlag(result, node.o);
	return result;
}
function deserializeDate(ctx, node) {
	return assignIndexedValue(ctx, node.i, new Date(node.s));
}
function deserializeTemporal(ctx, node) {
	if (!(ctx.base.features & 64)) throw new SerovalUnsupportedNodeError(node, "Temporal is not enabled");
	const construct = Temporal[deserializeKnownValue(node, TEMPORAL_TYPE_NAME, node.c)];
	return assignIndexedValue(ctx, node.i, construct.from(node.s));
}
function deserializeRegExp(ctx, node) {
	if (ctx.base.features & 32) {
		const source = deserializeString(node.c);
		if (source.length > MAX_REGEXP_SOURCE_LENGTH) throw new SerovalMalformedNodeError(node, "regexp source is too long");
		if (/[uv]/.test(String(node.m))) {
			const escapes = source.match(REGEXP_PROPERTY_ESCAPE);
			if (escapes) {
				const emoji = source.match(REGEXP_EMOJI_ESCAPE);
				ctx.base.regexpPropertyEscapes -= escapes.length + (emoji ? emoji.length * 15 : 0);
				if (ctx.base.regexpPropertyEscapes < 0) throw new SerovalMalformedNodeError(node, "too many regexp property escapes");
			}
		}
		return assignIndexedValue(ctx, node.i, new RegExp(source, node.m));
	}
	throw new SerovalUnsupportedNodeError(node, "RegExp is not enabled");
}
function deserializeSet(ctx, depth, node) {
	const result = assignIndexedValue(ctx, node.i, /* @__PURE__ */ new Set());
	validateNodeList(node, node.a);
	for (let i = 0, items = node.a, len = items.length; i < len; i++) result.add(deserialize$1(ctx, depth, items[i]));
	return result;
}
function deserializeMap(ctx, depth, node) {
	const result = assignIndexedValue(ctx, node.i, /* @__PURE__ */ new Map());
	validateNodeList(node, node.e.k);
	validateNodeList(node, node.e.v);
	for (let i = 0, keys = node.e.k, vals = node.e.v, len = keys.length; i < len; i++) result.set(deserialize$1(ctx, depth, keys[i]), deserialize$1(ctx, depth, vals[i]));
	return result;
}
function deserializeArrayBuffer(ctx, node) {
	if (typeof node.s !== "string") throw new SerovalMalformedNodeError(node, "source must be a string");
	if (node.s.length > ctx.base.maxBase64Length) throw new SerovalBase64LimitError(ctx.base.maxBase64Length);
	const source = deserializeString(node.s);
	const buffer = decodeArrayBuffer(source);
	return assignIndexedValue(ctx, node.i, buffer);
}
function deserializeView(ctx, depth, node, construct) {
	const source = deserialize$1(ctx, depth, node.f);
	if (!(source instanceof ArrayBuffer)) throw new SerovalMalformedNodeError(node, "buffer must be an ArrayBuffer");
	const offset = node.b ?? 0;
	if (offset < 0 || offset > source.byteLength) throw new SerovalMalformedNodeError(node, "byte offset is out of range");
	return assignIndexedValue(ctx, node.i, construct ? new construct(source, offset, node.l) : new DataView(source, offset, node.l));
}
function deserializeDictionary(ctx, depth, node, result) {
	if (node.p) {
		const fields = deserializeProperties(ctx, depth, node.p, {});
		Object.defineProperties(result, Object.getOwnPropertyDescriptors(fields));
	}
	return result;
}
function deserializeAggregateError(ctx, depth, node) {
	const message = deserializeString(node.m);
	return deserializeDictionary(ctx, depth, node, assignIndexedValue(ctx, node.i, constructError(() => new AggregateError([], message))));
}
function deserializeError(ctx, depth, node) {
	const construct = deserializeKnownValue(node, ERROR_CONSTRUCTOR, node.s);
	const message = deserializeString(node.m);
	return deserializeDictionary(ctx, depth, node, assignIndexedValue(ctx, node.i, constructError(() => new construct(message))));
}
function deserializePromise(ctx, depth, node) {
	const deferred = PROMISE_CONSTRUCTOR();
	const result = assignIndexedValue(ctx, node.i, deferred.p);
	ctx.base.settlements.push({
		resolver: deferred,
		success: !!node.s,
		value: deserialize$1(ctx, depth, node.f),
		node: node.f,
		id: void 0
	});
	return result;
}
function deserializeBoxed(ctx, depth, node) {
	const value = deserialize$1(ctx, depth, node.f);
	switch (typeof value) {
		case "boolean":
		case "number":
		case "string":
		case "bigint": return assignIndexedValue(ctx, node.i, Object(value));
		default: throw new SerovalMalformedNodeError(node.f, "a boxed value must wrap a boolean, number, string or bigint");
	}
}
function getPluginFieldChecks(node, validate) {
	const info = node.s;
	if (info == null || typeof info !== "object") throw new SerovalMalformedNodeError(node, "plugin payload must be an object");
	const checks = [];
	for (const field of Object.keys(validate)) {
		const check = validate[field];
		if (check) checks.push([
			Reflect.get(info, field),
			field,
			check
		]);
	}
	return checks;
}
function deserializePlugin(ctx, depth, node) {
	const currentPlugins = ctx.base.plugins;
	if (currentPlugins) {
		const tag = deserializeString(node.c);
		for (let i = 0, len = currentPlugins.length; i < len; i++) {
			const plugin = currentPlugins[i];
			if (plugin.tag === tag) {
				const checks = plugin.validate ? getPluginFieldChecks(node, plugin.validate) : void 0;
				return assignIndexedValue(ctx, node.i, plugin.deserialize(node.s, { deserialize: (current) => {
					const value = deserialize$1(ctx, depth, current);
					if (checks) {
						for (const [fieldNode, field, check] of checks) if (fieldNode === current && !check(value)) throw new SerovalPluginValidationError(tag, field);
					}
					return value;
				} }, { id: node.i }));
			}
		}
	}
	throw new SerovalMissingPluginError(node.c);
}
function deserializePromiseConstructor(ctx, node) {
	const value = assignIndexedValue(ctx, node.i, assignIndexedValue(ctx, node.s, PROMISE_CONSTRUCTOR()).p);
	assignNodeType(ctx, node.s, 22);
	ctx.base.pending?.add(node.s);
	return value;
}
function deserializePromiseFulfill(ctx, depth, node) {
	const deferred = ctx.base.refs.get(node.i);
	if (deferred) {
		validateNodeType(ctx, node, node.i, 22);
		ctx.base.settlements.push({
			resolver: deferred,
			success: node.t === 23,
			value: deserialize$1(ctx, depth, node.a[1]),
			node: node.a[1],
			id: node.i
		});
		return;
	}
	throw new SerovalMissingInstanceError("Promise");
}
function deserializeIteratorFactoryInstance(ctx, depth, node) {
	deserialize$1(ctx, depth, node.a[0]);
	const source = deserialize$1(ctx, depth, node.a[1]);
	if (!isSequence(source)) throw new SerovalMalformedNodeError(node.a[1], "source must be a sequence");
	return sequenceToIterator(source);
}
function deserializeAsyncIteratorFactoryInstance(ctx, depth, node) {
	deserialize$1(ctx, depth, node.a[0]);
	const source = deserialize$1(ctx, depth, node.a[1]);
	if (!isStream(source)) throw new SerovalMalformedNodeError(node.a[1], "source must be a stream");
	return streamToAsyncIterable(source);
}
function deserializeStreamConstructor(ctx, depth, node) {
	const result = assignIndexedValue(ctx, node.i, new Stream(node.l === 1 ? 1 : void 0));
	assignNodeType(ctx, node.i, 31);
	ctx.base.pending?.add(node.i);
	const items = node.a;
	validateNodeList(node, items);
	const len = items.length;
	if (len) for (let i = 0; i < len; i++) deserialize$1(ctx, depth, items[i]);
	return result;
}
function deserializeStreamCall(ctx, depth, node, method) {
	const deferred = ctx.base.refs.get(node.i);
	if (deferred) {
		validateNodeType(ctx, node, node.i, 31);
		deferred[method](deserialize$1(ctx, depth, node.f));
		if (method !== "next") ctx.base.pending?.delete(node.i);
		return;
	}
	throw new SerovalMissingInstanceError("Stream");
}
function deserializeIteratorFactory(ctx, depth, node) {
	deserialize$1(ctx, depth, node.f);
}
function deserializeAsyncIteratorFactory(ctx, depth, node) {
	deserialize$1(ctx, depth, node.a[1]);
}
function isSequenceIndex(value, size) {
	return Number.isInteger(value) && value >= -1 && value < size;
}
function deserializeSequence(ctx, depth, node) {
	validateNodeList(node, node.a);
	const size = node.a.length;
	if (!(isSequenceIndex(node.s, size) && isSequenceIndex(node.l, size))) throw new SerovalMalformedNodeError(node, "start and end must be integers within the list");
	const result = assignIndexedValue(ctx, node.i, createSequence([], node.s, node.l));
	assignNodeType(ctx, node.i, 35);
	for (let i = 0; i < size; i++) result.v[i] = deserialize$1(ctx, depth, node.a[i]);
	return result;
}
function deserialize$1(ctx, depth, node) {
	if (depth > ctx.base.depthLimit) throw new SerovalDepthLimitError(ctx.base.depthLimit);
	depth += 1;
	switch (node.t) {
		case 2: return deserializeKnownValue(node, CONSTANT_VAL, node.s);
		case 0: return Number(node.s);
		case 1: return deserializeString(String(node.s));
		case 3:
			if (String(node.s).length > MAX_BIGINT_LENGTH) throw new SerovalMalformedNodeError(node, "value is too long");
			return BigInt(node.s);
		case 4: return ctx.base.refs.get(node.i);
		case 18: return deserializeReference(ctx, node);
		case 9: return deserializeArray(ctx, depth, node);
		case 10:
		case 11: return deserializeObject(ctx, depth, node);
		case 5: return deserializeDate(ctx, node);
		case 6: return deserializeRegExp(ctx, node);
		case 7: return deserializeSet(ctx, depth, node);
		case 8: return deserializeMap(ctx, depth, node);
		case 19: return deserializeArrayBuffer(ctx, node);
		case 16: return deserializeView(ctx, depth, node, deserializeKnownValue(node, BIG_INT_TYPED_ARRAY_CONSTRUCTOR, node.s));
		case 15: return deserializeView(ctx, depth, node, deserializeKnownValue(node, TYPED_ARRAY_CONSTRUCTOR, node.s));
		case 20: return deserializeView(ctx, depth, node);
		case 14: return deserializeAggregateError(ctx, depth, node);
		case 13: return deserializeError(ctx, depth, node);
		case 12: return deserializePromise(ctx, depth, node);
		case 17: return assignIndexedValue(ctx, node.i, deserializeKnownValue(node, SYMBOL_REF, node.s));
		case 21: return deserializeBoxed(ctx, depth, node);
		case 25: return deserializePlugin(ctx, depth, node);
		case 22: return deserializePromiseConstructor(ctx, node);
		case 23:
		case 24: return deserializePromiseFulfill(ctx, depth, node);
		case 28: return deserializeIteratorFactoryInstance(ctx, depth, node);
		case 30: return deserializeAsyncIteratorFactoryInstance(ctx, depth, node);
		case 31: return deserializeStreamConstructor(ctx, depth, node);
		case 32: return deserializeStreamCall(ctx, depth, node, "next");
		case 33: return deserializeStreamCall(ctx, depth, node, "throw");
		case 34: return deserializeStreamCall(ctx, depth, node, "return");
		case 27: return deserializeIteratorFactory(ctx, depth, node);
		case 29: return deserializeAsyncIteratorFactory(ctx, depth, node);
		case 35: return deserializeSequence(ctx, depth, node);
		case 36: return deserializeTemporal(ctx, node);
		default: throw new SerovalUnsupportedNodeError(node, "unknown node type");
	}
}
function settlePromises(ctx) {
	const settlements = ctx.base.settlements;
	for (const settlement of settlements) if (isThennable(settlement.value)) throw new SerovalMalformedNodeError(settlement.node, "a promise cannot resolve to a thenable");
	for (const settlement of settlements) {
		if (settlement.success) settlement.resolver.s(settlement.value);
		else settlement.resolver.f(settlement.value);
		if (settlement.id !== void 0) ctx.base.pending?.delete(settlement.id);
	}
}
function deserializeTop(ctx, node) {
	ctx.base.regexpPropertyEscapes = MAX_REGEXP_PROPERTY_ESCAPES;
	ctx.base.settlements = [];
	try {
		const result = deserialize$1(ctx, 0, node);
		settlePromises(ctx);
		return result;
	} catch (error) {
		throw new SerovalDeserializationError(error);
	} finally {
		ctx.base.settlements = [];
	}
}
//#endregion
//#region src/core/cross/read.ts
function createFromCrossJSONContext(options) {
	return createCrossDeserializerContext({
		maxBase64Length: options.maxBase64Length,
		plugins: resolvePlugins(options.plugins),
		refs: options.refs,
		features: options.features,
		disabledFeatures: options.disabledFeatures,
		depthLimit: options.depthLimit
	});
}
/**
* Rebuilds a value from a {@link SerovalNode} tree produced by the
* cross-reference parsers ({@link toCrossJSON}, {@link toCrossJSONAsync},
* {@link toCrossJSONStream}). The `refs` map must be shared across every chunk
* of the same value so cross-references resolve to the same instances; it never
* evaluates code.
*/
function fromCrossJSON(source, options) {
	return deserializeTop(createFromCrossJSONContext(options), source);
}

//#region src/core/validator.ts
const string = (value) => typeof value === "string";
const number = (value) => typeof value === "number";
const boolean = (value) => typeof value === "boolean";
/** Matches an instance of the given constructor. */
function instanceOf(ctor) {
	return (value) => value instanceof ctor;
}
/** Matches the given validator or `undefined`. */
function optional(validator) {
	return (value) => value === void 0 || validator(value);
}
/**
* Matches an object whose declared keys each pass their validator. Extra keys
* are not checked.
*/
function object(shape) {
	const keys = Object.keys(shape);
	return (value) => {
		if (value == null || typeof value !== "object") return false;
		for (let i = 0, len = keys.length; i < len; i++) {
			const key = keys[i];
			if (!shape[key](Reflect.get(value, key))) return false;
		}
		return true;
	};
}

//#region web/abort-signal.ts
const ABORT_REASON = "__serovalAbortReason";
const PROMISE_TO_ABORT_SIGNAL = (promise) => {
	const controller = new AbortController();
	const sink = { done(value) {
		controller.abort(value !== null && typeof value === "object" && Object.prototype.hasOwnProperty.call(value, "__serovalAbortReason") ? Reflect.get(value, "__serovalAbortReason") : value);
	} };
	promise.then(sink.done, sink.done);
	return controller;
};
async function whenAborted(signal) {
	if (!signal.aborted) await new Promise((resolve) => {
		signal.addEventListener("abort", () => {
			resolve();
		}, { once: true });
	});
}
function abortFulfillment(reason) {
	if (reason === null || typeof reason !== "object" && typeof reason !== "function") return reason;
	if (typeof reason.then === "function" || Object.hasOwn(reason, ABORT_REASON)) return { [ABORT_REASON]: reason };
	return reason;
}
function watchAbortSignal(signal, ctx) {
	return new Promise((resolve) => {
		const listener = () => {
			resolve(abortFulfillment(signal.reason));
		};
		signal.addEventListener("abort", listener, { once: true });
		ctx.addCleanup(() => {
			signal.removeEventListener("abort", listener);
		});
	});
}
const ABORT_CONTROLLER = {};
const AbortSignalPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/AbortSignal",
	extends: [/* @__PURE__ */ createPlugin({
		tag: "seroval-plugins/web/AbortControllerFactoryPlugin",
		test(value) {
			return value === ABORT_CONTROLLER;
		},
		parse: {
			sync() {
				return ABORT_CONTROLLER;
			},
			async async() {
				return await Promise.resolve(ABORT_CONTROLLER);
			},
			stream() {
				return ABORT_CONTROLLER;
			}
		},
		serialize() {
			return PROMISE_TO_ABORT_SIGNAL.toString();
		},
		deserialize(node) {
			throw new SerovalMalformedNodeError(node, "AbortControllerFactoryPlugin cannot be deserialized directly");
		},
		binary: {
			serialize() {
				return ABORT_CONTROLLER;
			},
			deserialize() {
				throw new SerovalMalformedNodeError(void 0, "AbortControllerFactoryPlugin cannot be deserialized directly");
			}
		}
	})],
	skipPlainObjects: true,
	test(value) {
		if (typeof AbortSignal === "undefined") return false;
		return value instanceof AbortSignal;
	},
	parse: {
		sync(value, ctx) {
			if (value.aborted) return { reason: ctx.parse(value.reason) };
			return {};
		},
		async async(value, ctx) {
			if (value.aborted) return { reason: await ctx.parse(value.reason) };
			await whenAborted(value);
			return { reason: await ctx.parse(value.reason) };
		},
		stream(value, ctx) {
			if (value.aborted) return { reason: ctx.parse(value.reason) };
			const promise = whenAborted(value).then(() => abortFulfillment(value.reason));
			return {
				factory: ctx.parse(ABORT_CONTROLLER),
				controller: ctx.parse(promise)
			};
		}
	},
	serialize(node, ctx) {
		if (node.reason) return "AbortSignal.abort(" + ctx.serialize(node.reason) + ")";
		if (node.controller && node.factory) return "(" + ctx.serialize(node.factory) + ")(" + ctx.serialize(node.controller) + ").signal";
		return "(new AbortController).signal";
	},
	validate: { controller: /* @__PURE__ */ instanceOf(Promise) },
	deserialize(node, ctx) {
		if (node.reason) return AbortSignal.abort(ctx.deserialize(node.reason));
		if (node.controller) return PROMISE_TO_ABORT_SIGNAL(ctx.deserialize(node.controller)).signal;
		return new AbortController().signal;
	},
	binary: {
		serialize(value, ctx) {
			if (value.aborted) return { reason: value.reason };
			return { controller: watchAbortSignal(value, ctx) };
		},
		validate: { controller: /* @__PURE__ */ optional(/* @__PURE__ */ instanceOf(Promise)) },
		deserialize(data) {
			if ("reason" in data) return AbortSignal.abort(data.reason);
			return PROMISE_TO_ABORT_SIGNAL(data.controller).signal;
		}
	}
});
//#endregion
//#region web/validate.ts
const CLAIMED = /* @__PURE__ */ new WeakSet();
function claim(value, tag, field) {
	if (typeof value === "object" && value !== null) {
		if (CLAIMED.has(value)) throw new SerovalPluginValidationError(tag, field);
		CLAIMED.add(value);
	}
	return value;
}
function entries(value) {
	return (list) => {
		if (!Array.isArray(list)) return false;
		for (const entry of list) if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string" || !value(entry[1])) return false;
		return true;
	};
}
function copyEntries(list, tag, field) {
	claim(list, tag, field);
	const result = [];
	for (const entry of list) result.push([entry[0], entry[1]]);
	return result;
}
function isOptionalHeaders(value) {
	return value === void 0 || value instanceof Headers;
}
function isBody(value) {
	return value == null || value instanceof ArrayBuffer || typeof ReadableStream !== "undefined" && value instanceof ReadableStream;
}
//#endregion
//#region web/custom-event.ts
function createCustomEventOptions(current) {
	return {
		detail: current.detail,
		bubbles: current.bubbles,
		cancelable: current.cancelable,
		composed: current.composed
	};
}
const isCustomEventOptions = /* @__PURE__ */ object({
	bubbles: /* @__PURE__ */ optional(boolean),
	cancelable: /* @__PURE__ */ optional(boolean),
	composed: /* @__PURE__ */ optional(boolean)
});
function copyCustomEventOptions(options) {
	return {
		detail: options.detail,
		bubbles: options.bubbles,
		cancelable: options.cancelable,
		composed: options.composed
	};
}
const CustomEventPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/CustomEvent",
	skipPlainObjects: true,
	test(value) {
		if (typeof CustomEvent === "undefined") return false;
		return value instanceof CustomEvent;
	},
	parse: {
		sync(value, ctx) {
			return {
				type: ctx.parse(value.type),
				options: ctx.parse(createCustomEventOptions(value))
			};
		},
		async async(value, ctx) {
			return {
				type: await ctx.parse(value.type),
				options: await ctx.parse(createCustomEventOptions(value))
			};
		},
		stream(value, ctx) {
			return {
				type: ctx.parse(value.type),
				options: ctx.parse(createCustomEventOptions(value))
			};
		}
	},
	serialize(node, ctx) {
		return "new CustomEvent(" + ctx.serialize(node.type) + "," + ctx.serialize(node.options) + ")";
	},
	validate: {
		type: string,
		options: isCustomEventOptions
	},
	deserialize(node, ctx) {
		return new CustomEvent(ctx.deserialize(node.type), copyCustomEventOptions(ctx.deserialize(node.options)));
	},
	binary: {
		serialize(value) {
			return {
				type: value.type,
				options: createCustomEventOptions(value)
			};
		},
		validate: {
			type: string,
			options: isCustomEventOptions
		},
		deserialize(data) {
			return new CustomEvent(data.type, copyCustomEventOptions(data.options));
		}
	}
});
//#endregion
//#region web/dom-exception.ts
const DOMExceptionPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/DOMException",
	skipPlainObjects: true,
	test(value) {
		if (typeof DOMException === "undefined") return false;
		return value instanceof DOMException;
	},
	parse: {
		sync(value, ctx) {
			return {
				name: ctx.parse(value.name),
				message: ctx.parse(value.message)
			};
		},
		async async(value, ctx) {
			return {
				name: await ctx.parse(value.name),
				message: await ctx.parse(value.message)
			};
		},
		stream(value, ctx) {
			return {
				name: ctx.parse(value.name),
				message: ctx.parse(value.message)
			};
		}
	},
	serialize(node, ctx) {
		return "new DOMException(" + ctx.serialize(node.message) + "," + ctx.serialize(node.name) + ")";
	},
	validate: {
		name: string,
		message: string
	},
	deserialize(node, ctx) {
		return new DOMException(ctx.deserialize(node.message), ctx.deserialize(node.name));
	},
	binary: {
		serialize(value) {
			return {
				name: value.name,
				message: value.message
			};
		},
		validate: {
			name: string,
			message: string
		},
		deserialize(data) {
			return new DOMException(data.message, data.name);
		}
	}
});
//#endregion
//#region web/event.ts
function createEventOptions(current) {
	return {
		bubbles: current.bubbles,
		cancelable: current.cancelable,
		composed: current.composed
	};
}
const isEventOptions = /* @__PURE__ */ object({
	bubbles: /* @__PURE__ */ optional(boolean),
	cancelable: /* @__PURE__ */ optional(boolean),
	composed: /* @__PURE__ */ optional(boolean)
});
function copyEventOptions(options) {
	return {
		bubbles: options.bubbles,
		cancelable: options.cancelable,
		composed: options.composed
	};
}
const EventPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/Event",
	skipPlainObjects: true,
	test(value) {
		if (typeof Event === "undefined") return false;
		return value instanceof Event;
	},
	parse: {
		sync(value, ctx) {
			return {
				type: ctx.parse(value.type),
				options: ctx.parse(createEventOptions(value))
			};
		},
		async async(value, ctx) {
			return {
				type: await ctx.parse(value.type),
				options: await ctx.parse(createEventOptions(value))
			};
		},
		stream(value, ctx) {
			return {
				type: ctx.parse(value.type),
				options: ctx.parse(createEventOptions(value))
			};
		}
	},
	serialize(node, ctx) {
		return "new Event(" + ctx.serialize(node.type) + "," + ctx.serialize(node.options) + ")";
	},
	validate: {
		type: string,
		options: isEventOptions
	},
	deserialize(node, ctx) {
		return new Event(ctx.deserialize(node.type), copyEventOptions(ctx.deserialize(node.options)));
	},
	binary: {
		serialize(value) {
			return {
				type: value.type,
				options: createEventOptions(value)
			};
		},
		validate: {
			type: string,
			options: isEventOptions
		},
		deserialize(data) {
			return new Event(data.type, copyEventOptions(data.options));
		}
	}
});
//#endregion
//#region web/file.ts
const isFileOptions = /* @__PURE__ */ object({
	type: /* @__PURE__ */ optional(string),
	lastModified: /* @__PURE__ */ optional(number)
});
function copyFileOptions(options) {
	return {
		type: options.type,
		lastModified: options.lastModified
	};
}
const FilePlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/File",
	skipPlainObjects: true,
	test(value) {
		if (typeof File === "undefined") return false;
		return value instanceof File;
	},
	parse: { async async(value, ctx) {
		return {
			name: await ctx.parse(value.name),
			options: await ctx.parse({
				type: value.type,
				lastModified: value.lastModified
			}),
			buffer: await ctx.parse(await value.arrayBuffer())
		};
	} },
	serialize(node, ctx) {
		return "new File([" + ctx.serialize(node.buffer) + "]," + ctx.serialize(node.name) + "," + ctx.serialize(node.options) + ")";
	},
	validate: {
		name: string,
		options: isFileOptions,
		buffer: /* @__PURE__ */ instanceOf(ArrayBuffer)
	},
	deserialize(node, ctx) {
		return new File([claim(ctx.deserialize(node.buffer), "seroval-plugins/web/File", "buffer")], ctx.deserialize(node.name), copyFileOptions(ctx.deserialize(node.options)));
	},
	binary: {
		serialize(value) {
			const buffer = value.arrayBuffer();
			buffer.catch(() => void 0);
			return {
				name: value.name,
				options: {
					type: value.type,
					lastModified: value.lastModified
				},
				buffer
			};
		},
		validate: {
			name: string,
			options: isFileOptions,
			buffer: /* @__PURE__ */ instanceOf(Promise)
		},
		async deserialize(data) {
			const buffer = await claim(claim(data).buffer);
			if (!(buffer instanceof ArrayBuffer)) throw new SerovalPluginValidationError("seroval-plugins/web/File", "buffer");
			return new File([claim(buffer)], data.name, copyFileOptions(data.options));
		}
	}
});
//#endregion
//#region web/form-data.ts
function isFormDataEntryValue(value) {
	return typeof value === "string" || value instanceof Blob;
}
const isFormDataInit = /* @__PURE__ */ entries(isFormDataEntryValue);
function convertFormData(instance) {
	const items = [];
	instance.forEach((value, key) => {
		items.push([key, value]);
	});
	return items;
}
const FORM_DATA_FACTORY = {};
const FORM_DATA_FACTORY_CONSTRUCTOR = (e, f = new FormData(), i = 0, s = e.length, t) => {
	for (; i < s; i++) {
		t = e[i];
		f.append(t[0], t[1]);
	}
	return f;
};
const FormDataPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/FormData",
	extends: [FilePlugin, /* @__PURE__ */ createPlugin({
		tag: "seroval-plugins/web/FormDataFactory",
		test(value) {
			return value === FORM_DATA_FACTORY;
		},
		parse: {
			sync() {
				return FORM_DATA_FACTORY;
			},
			async async() {
				return await Promise.resolve(FORM_DATA_FACTORY);
			},
			stream() {
				return FORM_DATA_FACTORY;
			}
		},
		serialize() {
			return FORM_DATA_FACTORY_CONSTRUCTOR.toString();
		},
		deserialize() {
			return FORM_DATA_FACTORY;
		},
		binary: {
			serialize() {
				return FORM_DATA_FACTORY;
			},
			deserialize() {
				return FORM_DATA_FACTORY;
			}
		}
	})],
	skipPlainObjects: true,
	test(value) {
		if (typeof FormData === "undefined") return false;
		return value instanceof FormData;
	},
	parse: {
		sync(value, ctx) {
			return {
				factory: ctx.parse(FORM_DATA_FACTORY),
				entries: ctx.parse(convertFormData(value))
			};
		},
		async async(value, ctx) {
			return {
				factory: await ctx.parse(FORM_DATA_FACTORY),
				entries: await ctx.parse(convertFormData(value))
			};
		},
		stream(value, ctx) {
			return {
				factory: ctx.parse(FORM_DATA_FACTORY),
				entries: ctx.parse(convertFormData(value))
			};
		}
	},
	serialize(node, ctx) {
		return "(" + ctx.serialize(node.factory) + ")(" + ctx.serialize(node.entries) + ")";
	},
	validate: { entries: isFormDataInit },
	deserialize(node, ctx) {
		return FORM_DATA_FACTORY_CONSTRUCTOR(copyEntries(ctx.deserialize(node.entries), "seroval-plugins/web/FormData", "entries"));
	},
	binary: {
		serialize(value) {
			return { entries: convertFormData(value) };
		},
		validate: { entries: isFormDataInit },
		deserialize(data) {
			return FORM_DATA_FACTORY_CONSTRUCTOR(copyEntries(data.entries));
		}
	}
});
//#endregion
//#region web/headers.ts
const isHeadersInit = /* @__PURE__ */ entries(string);
function convertHeaders(instance) {
	const items = [];
	instance.forEach((value, key) => {
		items.push([key, value]);
	});
	return items;
}
const HeadersPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/Headers",
	skipPlainObjects: true,
	test(value) {
		if (typeof Headers === "undefined") return false;
		return value instanceof Headers;
	},
	parse: {
		sync(value, ctx) {
			return { value: ctx.parse(convertHeaders(value)) };
		},
		async async(value, ctx) {
			return { value: await ctx.parse(convertHeaders(value)) };
		},
		stream(value, ctx) {
			return { value: ctx.parse(convertHeaders(value)) };
		}
	},
	serialize(node, ctx) {
		return "new Headers(" + ctx.serialize(node.value) + ")";
	},
	validate: { value: isHeadersInit },
	deserialize(node, ctx) {
		return new Headers(copyEntries(ctx.deserialize(node.value), "seroval-plugins/web/Headers", "value"));
	},
	binary: {
		serialize(value) {
			return { value: convertHeaders(value) };
		},
		validate: { value: isHeadersInit },
		deserialize(data) {
			return new Headers(copyEntries(data.value));
		}
	}
});
//#endregion
//#region web/readable-stream.ts
const READABLE_STREAM_FACTORY = {};
const READABLE_STREAM_FACTORY_CONSTRUCTOR = (stream) => new ReadableStream({ start(controller) {
	stream.on({
		next(value) {
			try {
				controller.enqueue(value);
			} catch (_error) {}
		},
		throw(value) {
			controller.error(value);
		},
		return() {
			try {
				controller.close();
			} catch (_error) {}
		}
	});
} });
const ReadableStreamFactoryPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/ReadableStreamFactory",
	test(value) {
		return value === READABLE_STREAM_FACTORY;
	},
	parse: {
		sync() {
			return READABLE_STREAM_FACTORY;
		},
		async async() {
			return await Promise.resolve(READABLE_STREAM_FACTORY);
		},
		stream() {
			return READABLE_STREAM_FACTORY;
		}
	},
	serialize() {
		return READABLE_STREAM_FACTORY_CONSTRUCTOR.toString();
	},
	deserialize() {
		return READABLE_STREAM_FACTORY;
	},
	binary: {
		serialize() {
			return READABLE_STREAM_FACTORY;
		},
		deserialize() {
			return READABLE_STREAM_FACTORY;
		}
	}
});
function toAsyncIterable(value) {
	return { [Symbol.asyncIterator]() {
		const reader = value.getReader();
		let active = true;
		let reading = false;
		const release = () => {
			try {
				reader.releaseLock();
			} catch {}
		};
		return {
			async next() {
				if (!active) return {
					done: true,
					value: void 0
				};
				reading = true;
				let result;
				try {
					result = await reader.read();
				} catch (error) {
					reading = false;
					release();
					if (!active) return {
						done: true,
						value: void 0
					};
					active = false;
					throw error;
				}
				reading = false;
				if (!active || result.done) {
					active = false;
					release();
					return {
						done: true,
						value: void 0
					};
				}
				return result;
			},
			return(reason) {
				if (active) {
					active = false;
					try {
						reader.cancel(reason).catch(() => {});
					} catch {}
					if (!reading) release();
				}
				return Promise.resolve({
					done: true,
					value: void 0
				});
			}
		};
	} };
}
const ReadableStreamPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval/plugins/web/ReadableStream",
	extends: [ReadableStreamFactoryPlugin],
	skipPlainObjects: true,
	test(value) {
		if (typeof ReadableStream === "undefined") return false;
		return value instanceof ReadableStream;
	},
	parse: {
		async async(value, ctx) {
			return {
				factory: await ctx.parse(READABLE_STREAM_FACTORY),
				stream: await ctx.parseStreamSource(toAsyncIterable(value))
			};
		},
		stream(value, ctx) {
			return {
				factory: ctx.parse(READABLE_STREAM_FACTORY),
				stream: ctx.parseStreamSource(toAsyncIterable(value))
			};
		}
	},
	serialize(node, ctx) {
		return "(" + ctx.serialize(node.factory) + ")(" + ctx.serialize(node.stream) + ")";
	},
	validate: { stream: isStream },
	deserialize(node, ctx) {
		const stream = ctx.deserialize(node.stream);
		return READABLE_STREAM_FACTORY_CONSTRUCTOR(claim(stream, "seroval/plugins/web/ReadableStream", "stream"));
	},
	binary: {
		serialize(value, ctx) {
			return { stream: ctx.streamSource(toAsyncIterable(value)) };
		},
		validate: { stream: isStream },
		deserialize(data) {
			return READABLE_STREAM_FACTORY_CONSTRUCTOR(claim(claim(data).stream));
		}
	}
});
//#endregion
//#region web/request.ts
function createRequestOptions(current, body) {
	return {
		body,
		cache: current.cache,
		credentials: current.credentials,
		headers: current.headers,
		integrity: current.integrity,
		keepalive: current.keepalive,
		method: current.method,
		mode: current.mode,
		redirect: current.redirect,
		referrer: current.referrer,
		referrerPolicy: current.referrerPolicy
	};
}
const isRequestOptions = /* @__PURE__ */ object({
	body: isBody,
	cache: /* @__PURE__ */ optional(string),
	credentials: /* @__PURE__ */ optional(string),
	headers: isOptionalHeaders,
	integrity: /* @__PURE__ */ optional(string),
	keepalive: /* @__PURE__ */ optional(boolean),
	method: /* @__PURE__ */ optional(string),
	mode: /* @__PURE__ */ optional(string),
	redirect: /* @__PURE__ */ optional(string),
	referrer: /* @__PURE__ */ optional(string),
	referrerPolicy: /* @__PURE__ */ optional(string),
	duplex: /* @__PURE__ */ optional(string)
});
function createStreamRequestOptions(current, body) {
	const options = createRequestOptions(current, body);
	if (body) options.duplex = "half";
	return options;
}
function hasRequestBody(current) {
	if (current.bodyUsed) return false;
	if (current.body !== void 0) return current.body !== null;
	return current.method !== "GET" && current.method !== "HEAD";
}
function createRequestBodyStream(current) {
	const clone = current.clone();
	if (clone.body) return clone.body;
	return new ReadableStream({ start(controller) {
		clone.arrayBuffer().then((buffer) => {
			if (buffer.byteLength > 0) controller.enqueue(new Uint8Array(buffer));
			controller.close();
		}, (error) => {
			controller.error(error);
		});
	} });
}
function copyRequestOptions(options) {
	return {
		body: claim(options.body, "seroval-plugins/web/Request", "body"),
		cache: options.cache,
		credentials: options.credentials,
		headers: claim(options.headers, "seroval-plugins/web/Request", "headers"),
		integrity: options.integrity,
		keepalive: options.keepalive,
		method: options.method,
		mode: options.mode,
		redirect: options.redirect,
		referrer: options.referrer,
		referrerPolicy: options.referrerPolicy,
		duplex: options.duplex
	};
}
const RequestPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/Request",
	extends: [ReadableStreamPlugin, HeadersPlugin],
	skipPlainObjects: true,
	test(value) {
		if (typeof Request === "undefined") return false;
		return value instanceof Request;
	},
	parse: {
		async async(value, ctx) {
			return {
				url: await ctx.parse(value.url),
				options: await ctx.parse(createRequestOptions(value, hasRequestBody(value) ? await value.clone().arrayBuffer() : null))
			};
		},
		stream(value, ctx) {
			return {
				url: ctx.parse(value.url),
				options: ctx.parse(createStreamRequestOptions(value, hasRequestBody(value) ? createRequestBodyStream(value) : null))
			};
		}
	},
	serialize(node, ctx) {
		return "new Request(" + ctx.serialize(node.url) + "," + ctx.serialize(node.options) + ")";
	},
	validate: {
		url: string,
		options: isRequestOptions
	},
	deserialize(node, ctx) {
		return new Request(ctx.deserialize(node.url), copyRequestOptions(ctx.deserialize(node.options)));
	},
	binary: {
		serialize(value) {
			const body = value.body && !value.bodyUsed ? value.clone().body : null;
			const options = createRequestOptions(value, body);
			if (body) options.duplex = "half";
			return {
				url: value.url,
				options
			};
		},
		validate: {
			url: string,
			options: isRequestOptions
		},
		deserialize(data) {
			claim(data);
			return new Request(data.url, copyRequestOptions(data.options));
		}
	}
});
//#endregion
//#region web/response.ts
function createResponseOptions(current) {
	return {
		headers: current.headers,
		status: current.status,
		statusText: current.statusText
	};
}
const isResponseOptions = /* @__PURE__ */ object({
	headers: isOptionalHeaders,
	status: /* @__PURE__ */ optional(number),
	statusText: /* @__PURE__ */ optional(string)
});
function copyResponseOptions(options) {
	return {
		headers: claim(options.headers, "seroval-plugins/web/Response", "headers"),
		status: options.status,
		statusText: options.statusText
	};
}
const ResponsePlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/Response",
	extends: [ReadableStreamPlugin, HeadersPlugin],
	skipPlainObjects: true,
	test(value) {
		if (typeof Response === "undefined") return false;
		return value instanceof Response;
	},
	parse: {
		async async(value, ctx) {
			return {
				body: await ctx.parse(value.body && !value.bodyUsed ? await value.clone().arrayBuffer() : null),
				options: await ctx.parse(createResponseOptions(value))
			};
		},
		stream(value, ctx) {
			return {
				body: ctx.parse(value.body && !value.bodyUsed ? value.clone().body : null),
				options: ctx.parse(createResponseOptions(value))
			};
		}
	},
	serialize(node, ctx) {
		return "new Response(" + ctx.serialize(node.body) + "," + ctx.serialize(node.options) + ")";
	},
	validate: {
		body: isBody,
		options: isResponseOptions
	},
	deserialize(node, ctx) {
		return new Response(claim(ctx.deserialize(node.body), "seroval-plugins/web/Response", "body"), copyResponseOptions(ctx.deserialize(node.options)));
	},
	binary: {
		serialize(value) {
			return {
				body: value.body && !value.bodyUsed ? value.clone().body : null,
				options: createResponseOptions(value)
			};
		},
		validate: {
			body: isBody,
			options: isResponseOptions
		},
		deserialize(data) {
			return new Response(claim(claim(data).body), copyResponseOptions(data.options));
		}
	}
});
//#endregion
//#region web/url.ts
const URLPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/URL",
	skipPlainObjects: true,
	test(value) {
		if (typeof URL === "undefined") return false;
		return value instanceof URL;
	},
	parse: {
		sync(value, ctx) {
			return { value: ctx.parse(value.href) };
		},
		async async(value, ctx) {
			return { value: await ctx.parse(value.href) };
		},
		stream(value, ctx) {
			return { value: ctx.parse(value.href) };
		}
	},
	serialize(node, ctx) {
		return "new URL(" + ctx.serialize(node.value) + ")";
	},
	validate: { value: string },
	deserialize(node, ctx) {
		return new URL(ctx.deserialize(node.value));
	},
	binary: {
		serialize(value) {
			return { value: value.href };
		},
		validate: { value: string },
		deserialize(data) {
			return new URL(data.value);
		}
	}
});
//#endregion
//#region web/url-search-params.ts
const URLSearchParamsPlugin = /* @__PURE__ */ createPlugin({
	tag: "seroval-plugins/web/URLSearchParams",
	skipPlainObjects: true,
	test(value) {
		if (typeof URLSearchParams === "undefined") return false;
		return value instanceof URLSearchParams;
	},
	parse: {
		sync(value, ctx) {
			return { value: ctx.parse(value.toString()) };
		},
		async async(value, ctx) {
			return { value: await ctx.parse(value.toString()) };
		},
		stream(value, ctx) {
			return { value: ctx.parse(value.toString()) };
		}
	},
	serialize(node, ctx) {
		return "new URLSearchParams(" + ctx.serialize(node.value) + ")";
	},
	validate: { value: string },
	deserialize(node, ctx) {
		return new URLSearchParams(ctx.deserialize(node.value));
	},
	binary: {
		serialize(value) {
			return { value: value.toString() };
		},
		validate: { value: string },
		deserialize(data) {
			return new URLSearchParams(data.value);
		}
	}
});

const STATE = Symbol.for("solid.container-trace-state");
const state = globalThis[STATE] || (globalThis[STATE] = {
  materialized: new WeakMap(),
  materializedValues: new WeakSet()
});
function setContainerTraceStreamMint(fn) {
  state.streamOf = fn;
}
const TRACE = Symbol.for("solid.container-trace");
function materialize(marker, claiming) {
  let value = state.materialized.get(marker.$tr);
  if (value === undefined) {
    value = state.materializeTrace(marker, claiming);
    state.materialized.set(marker.$tr, value);
    if (value !== null && typeof value === "object") state.materializedValues.add(value);
  }
  return value;
}
function parseTrace(value, ctx) {
  const trace = value[TRACE];
  const sub = trace.subscribe();
  return {
    a: trace.array ? 1 : 0,
    i: ctx.parse(state.streamOf ? state.streamOf(sub) : sub)
  };
}
const ContainerTracePlugin = {
  tag: "solid/container-trace",
  test(value) {
    return value != null && typeof value === "object" && TRACE in value;
  },
  parse: {
    sync() {
      throw new Error("A reactive container can only be serialized by a streaming serializer.");
    },
    async async(value, ctx) {
      const trace = value[TRACE];
      const sub = trace.subscribe();
      return {
        a: trace.array ? 1 : 0,
        i: await ctx.parse(state.streamOf ? state.streamOf(sub) : sub)
      };
    },
    stream: parseTrace
  },
  serialize(node, ctx) {
    return "{$tr:" + ctx.serialize(node.i) + ",$ta:" + node.a + "}";
  },
  deserialize(node, ctx) {
    const iterable = ctx.deserialize(node.i);
    const marker = {
      $tr: iterable,
      $ta: node.a
    };
    return state.materializeTrace ? materialize(marker) : marker;
  }
};

setContainerTraceStreamMint(iterable => {
  const stream = createStream();
  (async () => {
    try {
      for await (const value of iterable) stream.next(value);
      stream.return(undefined);
    } catch (error) {
      stream.throw(error);
    }
  })();
  return stream;
});
const DEFAULT_WEB_PLUGINS = /* @__PURE__ */Object.freeze([AbortSignalPlugin,
CustomEventPlugin, DOMExceptionPlugin, EventPlugin,
FormDataPlugin, HeadersPlugin, ReadableStreamPlugin, RequestPlugin, ResponsePlugin, URLSearchParamsPlugin, URLPlugin,
ContainerTracePlugin]);
function resolveSerializerPlugins(customPlugins) {
  return customPlugins ? [...customPlugins, ...DEFAULT_WEB_PLUGINS] : [...DEFAULT_WEB_PLUGINS];
}
const jsonCodecDisabledFeatures = () => Feature.RegExp;
const JSON_CODEC_DEPTH_LIMIT = 64;
const RESOLVED_PLUGINS = Symbol.for("solid.codec.resolvedPlugins");
function resolveCodecOptions(options = {}) {
  const {
    plugins,
    disabledFeatures,
    depthLimit,
    serializeErrorStacks
  } = options;
  return {
    plugins: options[RESOLVED_PLUGINS] || resolveSerializerPlugins(plugins),
    disabledFeatures: disabledFeatures === undefined ? jsonCodecDisabledFeatures() : disabledFeatures,
    depthLimit: depthLimit === undefined ? JSON_CODEC_DEPTH_LIMIT : depthLimit,
    serializeErrorStacks
  };
}
function createJSONDeserializer(options) {
  const refs = new Map();
  const resolved = resolveCodecOptions(options);
  let owned = 0;
  const pendingResolvers = new Set();
  const streams = new Set();
  const STREAM = 1;
  const RESOLVER = 2;
  function classify(value) {
    if (value === null || typeof value !== "object") return 0;
    try {
      if (isStream(value) && typeof value.on === "function") return STREAM;
      if (typeof value.s === "function" && typeof value.f === "function" && value.p instanceof Promise) return RESOLVER;
    } catch {}
    return 0;
  }
  function ownDecodedPromises() {
    if (refs.size === owned) return;
    let index = 0;
    for (const value of refs.values()) {
      if (index++ < owned) continue;
      if (value instanceof Promise) value.then(undefined, () => {});else {
        const kind = classify(value);
        if (kind === STREAM) streams.add(value);else if (kind === RESOLVER) {
          pendingResolvers.add(value);
          const settled = () => pendingResolvers.delete(value);
          value.p.then(settled, settled);
        }
      }
    }
    owned = refs.size;
  }
  function isOpenStream(stream) {
    let alive = true;
    const close = () => {
      alive = false;
    };
    let off;
    try {
      off = stream.on({
        next() {},
        throw: close,
        return: close
      });
    } catch {
      return stream.alive !== false;
    }
    if (typeof off === "function") off();
    return alive;
  }
  function deserializeJSONChunk(node) {
    try {
      return fromCrossJSON(node, {
        refs,
        ...resolved
      });
    } finally {
      ownDecodedPromises();
    }
  }
  deserializeJSONChunk.abort = function abort(error) {
    for (const value of refs.values()) {
      const kind = classify(value);
      if (kind === STREAM) {
        value.throw(error);
      } else if (kind === RESOLVER) {
        value.p.then(undefined, () => {});
        value.f(error);
      }
    }
  };
  deserializeJSONChunk.close = function close() {
    for (const value of refs.values()) {
      if (classify(value) === STREAM) value.return(undefined);
    }
  };
  deserializeJSONChunk.open = function open() {
    let count = pendingResolvers.size;
    for (const stream of streams) {
      if (isOpenStream(stream)) count++;else streams.delete(stream);
    }
    return count;
  };
  return deserializeJSONChunk;
}
function createJSONDataTable(options) {
  const deserialize = createJSONDeserializer(options);
  const table = new Map();
  const waits = new Map();
  const settle = (w, s, value) => {
    const p = w.p;
    p.s = s;
    p.v = value;
    s === 1 ? w.r(value) : w.j(value);
    for (const c of p.c) c();
  };
  return {
    apply(record) {
      const value = deserialize(record.node);
      if (record.initial) {
        table.set(record.key, value);
        const w = waits.get(record.key);
        if (w) {
          waits.delete(record.key);
          settle(w, 1, value);
        }
      }
    },
    get(key) {
      return table.get(key);
    },
    resolve(ref) {
      const key = ref.$ref;
      if (table.has(key)) return table.get(key);
      let w = waits.get(key);
      if (!w) {
        waits.set(key, w = {});
        const p = w.p = new Promise((r, j) => (w.r = r, w.j = j));
        p.s = 0;
        p.c = [];
        p.then(undefined, () => {});
      }
      return w.p;
    },
    close(error) {
      for (const [key, w] of waits) settle(w, 2, error || new Error(`Stream ended without delivering {$ref: "${key}"}`));
      waits.clear();
    }
  };
}

export { DEFAULT_WEB_PLUGINS, createJSONDataTable, createJSONDeserializer, resolveCodecOptions, resolveSerializerPlugins };
