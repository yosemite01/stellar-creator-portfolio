import { describe, it, expect, afterEach } from 'vitest';
import { StellarWalletsKit, networkFromPassphrase } from '@/components/wallet/wallet-context';

describe('wallet context (#1918)', () => {
  afterEach(() => {
    delete (window as any).passkeyKit;
  });

  it('maps passphrases to networks', () => {
    expect(networkFromPassphrase('Public Global Stellar Network ; September 2015')).toBe('mainnet');
    expect(networkFromPassphrase('Test SDF Network ; September 2015')).toBe('testnet');
    expect(networkFromPassphrase('something else')).toBe('unknown');
  });

  it('passkey wallets report the real network instead of unknown', async () => {
    (window as any).passkeyKit = {
      networkPassphrase: 'Public Global Stellar Network ; September 2015',
      connect: async () => ({ address: 'CABC' }),
    };
    const adapter = await new StellarWalletsKit('passkey').getAdapter();
    expect(await adapter.getNetwork()).toBe('mainnet');
  });

  it('walletconnect is no longer an offered option', async () => {
    await expect(new StellarWalletsKit('walletconnect' as any).getAdapter()).rejects.toThrow(/Unsupported wallet/);
  });
});
