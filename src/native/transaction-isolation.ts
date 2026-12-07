// Whether a client's transaction(callback, options) applies
// options.isolationLevel (#285). The legacy entry (drizzle-cubrid/legacy)
// uses this module too, so it imports nothing at runtime: the caller passes
// its own check for the driver's standard transaction methods.

/** The `code` of the warning for an inferred capability, for `process.on('warning')` filters and `--disable-warning`. */
export const TRANSACTION_ISOLATION_DEPRECATION_CODE = 'DRIZZLE_CUBRID_TRANSACTION_ISOLATION';

export const TRANSACTION_ISOLATION_DEPRECATION_MESSAGE =
	'drizzle-cubrid inferred that transaction() applies options.isolationLevel because it declares two ' +
	'parameters. This inference is deprecated. If transaction() applies the isolation level, declare ' +
	"Object.defineProperty(client, 'supportsTransactionIsolation', { value: true }) on the client or pool " +
	'passed to drizzle(); see ' +
	'https://github.com/cubrid-lab/drizzle-cubrid/blob/main/docs/NATIVE_API.md#transactions';

export interface TransactionIsolationSource {
	readonly supportsTransactionIsolation?: boolean;
	transaction?: unknown;
}

type NodeEmitWarning = (message: string, options: { type: string; code: string }) => void;

// A global flag: the ESM and CJS builds and the legacy entry are separate
// module instances, and a process that loads several still warns once.
const WARNED = Symbol.for('drizzle-cubrid.transaction-isolation-inferred-warned');

const DRIVER_CLASSES = new Set(['CubridClient', 'CubridPool']);

/** The object in the prototype chain of `object` that defines `key`. */
function definer(object: object, key: string): object | undefined {
	for (let current: object | null = object; current !== null; current = Object.getPrototypeOf(current)) {
		if (Object.hasOwn(current, key)) return current;
	}
	return undefined;
}

function isDriverPrototype(object: object | undefined): boolean {
	if (object === undefined || !Object.hasOwn(object, 'constructor')) return false;
	const owner = (object as { constructor?: unknown }).constructor;
	return typeof owner === 'function' && DRIVER_CLASSES.has(owner.name);
}

/**
 * The getter of a read-only `supportsTransactionIsolation` that `client`
 * inherits from a prototype, as cubrid-client's `CubridClient` and
 * `CubridPool` define it (cubrid-client #338).
 */
export function inheritedCapabilityGetter(client: object): ((this: unknown) => unknown) | undefined {
	const source = definer(client, 'supportsTransactionIsolation');
	if (source === undefined || source === client) return undefined;
	const descriptor = Object.getOwnPropertyDescriptor(source, 'supportsTransactionIsolation');
	return typeof descriptor?.get === 'function' && descriptor.set === undefined ? descriptor.get : undefined;
}

/**
 * True for a capability getter that behaves like cubrid-client's: it reads
 * `this.transaction` and reports false for a transaction() it does not know.
 * Judged without the class name, which minifiers rename, and without loading
 * cubrid-client. A getter that returns false without looking at
 * transaction() is a declaration, whatever its class is called. The getter is
 * called once on a probe object; one that throws is not cubrid-client's.
 */
export function judgesTransactionMethod(getter: (this: unknown) => unknown): boolean {
	let read = false;
	const probe = Object.create(null, {
		transaction: {
			get() {
				read = true;
				return async () => undefined;
			},
		},
	});
	try {
		return getter.call(probe) === false && read;
	} catch {
		return false;
	}
}

/**
 * True for a transaction() that cubrid-client defines on `CubridClient` or
 * `CubridPool` and that the client inherits unchanged, judged by class name
 * without loading cubrid-client (the legacy entry). It only spares the
 * deprecation warning: whatever it says, such a method declares the two
 * parameters that drizzle-cubrid 0.3.2 required and is accepted. With
 * minified class names, cubrid-client 1.4 to 1.6 get the warning.
 */
export function inheritsDriverTransaction(client: TransactionIsolationSource): boolean {
	const transaction = client.transaction;
	return (
		typeof transaction === 'function' &&
		transaction.length >= 2 &&
		!Object.hasOwn(client, 'transaction') &&
		isDriverPrototype(definer(client, 'transaction'))
	);
}

function warnInferred(): void {
	const flags = globalThis as { [WARNED]?: boolean };
	if (flags[WARNED]) return;
	flags[WARNED] = true;
	// The repository has no @types/node (see src/native/node-builtins.d.ts).
	const { process } = globalThis as { process?: { emitWarning?: NodeEmitWarning } };
	if (typeof process?.emitWarning !== 'function') return;
	process.emitWarning(TRANSACTION_ISOLATION_DEPRECATION_MESSAGE, {
		type: 'DeprecationWarning',
		code: TRANSACTION_ISOLATION_DEPRECATION_CODE,
	});
}

/**
 * Whether `client.transaction(callback, options)` can be trusted with
 * options.isolationLevel. Call it only when an isolation level is required.
 *
 * 1. A declared `supportsTransactionIsolation` decides: true accepts and
 *    false refuses. A false from cubrid-client's own getter
 *    (`isDriverCapabilityGetter`) is not a declaration: it reports that
 *    transaction() was replaced, for example by instrumentation, so the
 *    driver cannot vouch for the replacement. drizzle-cubrid 0.3.2 judged
 *    such a client by its arity, so it goes on to step 3.
 * 2. The driver's standard transaction methods (`isDriverTransaction`) accept.
 * 3. Otherwise a transaction() that declares two or more parameters is
 *    accepted, as in drizzle-cubrid 0.3.2, with a one-time DeprecationWarning
 *    asking for the declaration. Fewer parameters refuse.
 */
export function supportsTransactionIsolation(
	client: TransactionIsolationSource,
	isDriverTransaction: (client: TransactionIsolationSource) => boolean,
	isDriverCapabilityGetter: (getter: (this: unknown) => unknown) => boolean = judgesTransactionMethod,
): boolean {
	const declared = client.supportsTransactionIsolation;
	if (declared === true) return true;
	if (declared !== undefined) {
		const getter = inheritedCapabilityGetter(client);
		if (getter === undefined || !isDriverCapabilityGetter(getter)) return false;
	}
	if (declared === undefined && isDriverTransaction(client)) return true;
	const transaction = client.transaction;
	if (typeof transaction !== 'function' || transaction.length < 2) return false;
	warnInferred();
	return true;
}
