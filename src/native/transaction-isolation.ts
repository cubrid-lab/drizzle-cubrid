// Whether a client's transaction(callback, options) applies
// options.isolationLevel (#285). It imports nothing at runtime: the caller
// passes its own check for the driver's standard transaction methods.

export interface TransactionIsolationSource {
	readonly supportsTransactionIsolation?: boolean;
	transaction?: unknown;
}

/**
 * Whether `client.transaction(callback, options)` can be trusted with
 * options.isolationLevel. Call it only when an isolation level is required.
 *
 * 1. `supportsTransactionIsolation: true` accepts.
 * 2. Otherwise the driver's standard transaction methods
 *    (`isDriverTransaction`) accept, unless `supportsTransactionIsolation` is
 *    declared, as a false or another value.
 * 3. Everything else refuses. The number of parameters `transaction()`
 *    declares is not looked at: drizzle-cubrid 0.3.3 to 0.4.x accepted an
 *    undeclared two-parameter `transaction()` with a deprecation warning, and
 *    1.0 removed that inference. A false from cubrid-client's own getter,
 *    which reports that `transaction()` was replaced, refuses here too, since
 *    the replacement is not one of the driver's standard methods.
 */
export function supportsTransactionIsolation(
	client: TransactionIsolationSource,
	isDriverTransaction: (client: TransactionIsolationSource) => boolean,
): boolean {
	const declared = client.supportsTransactionIsolation;
	if (declared === true) return true;
	return declared === undefined && isDriverTransaction(client);
}
