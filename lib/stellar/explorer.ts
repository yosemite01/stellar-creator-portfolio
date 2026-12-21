/**
 * Stellar blockchain explorer URL helpers (Issues #2000, #2001).
 *
 * Maps supported Stellar networks to Stellar Expert transaction URLs while
 * allowing callers to override the base URL when pointing at a custom explorer.
 */

export type StellarNetwork = 'testnet' | 'mainnet' | 'public' | 'futurenet';

const EXPLORER_NETWORK_SEGMENT: Record<StellarNetwork, string> = {
  testnet: 'testnet',
  mainnet: 'public',
  public: 'public',
  futurenet: 'futurenet',
};

/**
 * Return the Stellar Expert transaction base URL (without trailing slash) for
 * the given Stellar network. Defaults to `testnet`.
 */
export function getExplorerTxBaseUrl(network: StellarNetwork = 'testnet'): string {
  const segment = EXPLORER_NETWORK_SEGMENT[network] ?? 'testnet';
  return `https://stellar.expert/explorer/${segment}/tx`;
}

/**
 * Return a human-readable network label suitable for UI and screen readers.
 */
export function getExplorerNetworkLabel(network: StellarNetwork = 'testnet'): string {
  if (network === 'public' || network === 'mainnet') return 'mainnet';
  return network;
}

/**
 * Build a full explorer URL for a transaction hash.
 * If `explorerBase` is provided, it takes precedence over `network`.
 */
export function getExplorerTxUrl(
  txHash: string,
  options?: { network?: StellarNetwork; explorerBase?: string },
): string {
  const rawBase = options?.explorerBase ?? getExplorerTxBaseUrl(options?.network);
  const base = rawBase.replace(/\/+$/, '');
  return `${base}/${encodeURIComponent(txHash)}`;
}
