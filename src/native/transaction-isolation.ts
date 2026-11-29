import { CubridClient, CubridPool } from 'cubrid-client';

const driverTransactionMethods = [CubridClient.prototype.transaction, CubridPool.prototype.transaction];
const driverTransactionSources = driverTransactionMethods.map((method) => Function.prototype.toString.call(method));

export function supportsTransactionIsolation(client: {
	readonly supportsTransactionIsolation?: boolean;
	transaction?: unknown;
}): boolean {
	if (client.supportsTransactionIsolation !== undefined) return client.supportsTransactionIsolation === true;
	const transaction = client.transaction;
	if (driverTransactionMethods.some((method) => method === transaction)) return true;
	// The released driver's ESM and CJS entry points have separate prototypes.
	// Recognize their unmodified inherited methods across installations without
	// trusting the arity of a wrapper or loading another entry point.
	return (
		typeof transaction === 'function' &&
		!Object.hasOwn(client, 'transaction') &&
		driverTransactionSources.includes(Function.prototype.toString.call(transaction))
	);
}
