import { Keypair, TransactionBuilder, Networks, BASE_FEE, Operation, Asset, Horizon } from '@stellar/stellar-sdk';

/**
 * Channel account pool for Soroban transaction submission.
 *
 * Monitors channel account balances, auto-tops-up from a treasury account
 * within configured limits, and emits alerts when balances fall below
 * thresholds.
 */

export interface ChannelAccountConfig {
  /** Minimum balance (in stroops) before an alert is emitted. */
  lowBalanceThreshold: number;
  /** Target balance (in stroops) to top up to when below threshold. */
  targetBalance: number;
  /** Maximum amount (in stroops) that can be topped up per account per window. */
  maxTopUpPerAccount: number;
  /** Maximum total top-up (in stroops) across all accounts per window. */
  maxTotalTopUp: number;
  /** Window duration in milliseconds for top-up limits. */
  topUpWindowMs: number;
  /** Treasury secret key for funding channel accounts. */
  treasurySecret?: string;
  /** Horizon server URL. */
  horizonUrl: string;
  /** Network passphrase. */
  networkPassphrase: string;
}

export interface ChannelAccount {
  publicKey: string;
  secretKey: string;
  balance: number;
  lastTopUpAt: number;
  topUpInWindow: number;
}

export interface BalanceAlert {
  publicKey: string;
  balance: number;
  threshold: number;
  timestamp: number;
  message: string;
}

export type AlertHandler = (alert: BalanceAlert) => void;

export interface TopUpResult {
  publicKey: string;
  amount: number;
  success: boolean;
  error?: string;
}

const DEFAULT_CONFIG: Partial<ChannelAccountConfig> = {
  lowBalanceThreshold: 1_000_000, // 0.1 XLM in stroops
  targetBalance: 5_000_000, // 0.5 XLM in stroops
  maxTopUpPerAccount: 10_000_000, // 1 XLM per account per window
  maxTotalTopUp: 50_000_000, // 5 XLM total per window
  topUpWindowMs: 60 * 60 * 1000, // 1 hour
};

export class ChannelAccountPool {
  private accounts: Map<string, ChannelAccount> = new Map();
  private config: ChannelAccountConfig;
  private alertHandlers: AlertHandler[] = [];
  private totalTopUpInWindow = 0;
  private windowStart = Date.now();
  private server: Horizon.Server;

  constructor(config: ChannelAccountConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config } as ChannelAccountConfig;
    this.server = new Horizon.Server(this.config.horizonUrl);
  }

  /** Register a channel account for monitoring. */
  addAccount(secretKey: string): ChannelAccount {
    const keypair = Keypair.fromSecret(secretKey);
    const account: ChannelAccount = {
      publicKey: keypair.publicKey(),
      secretKey,
      balance: 0,
      lastTopUpAt: 0,
      topUpInWindow: 0,
    };
    this.accounts.set(account.publicKey, account);
    return account;
  }

  /** Register an alert handler. */
  onAlert(handler: AlertHandler): void {
    this.alertHandlers.push(handler);
  }

  /** Get all monitored accounts. */
  getAccounts(): ChannelAccount[] {
    return Array.from(this.accounts.values());
  }

  /** Fetch the current balance of a channel account from Horizon. */
  async fetchBalance(publicKey: string): Promise<number> {
    try {
      const account = await this.server.loadAccount(publicKey);
      const nativeBalance = account.balances.find(
        (b) => b.asset_type === 'native'
      );
      return nativeBalance ? Math.floor(parseFloat(nativeBalance.balance) * 1e7) : 0;
    } catch {
      return 0;
    }
  }

  /**
   * Monitor all channel accounts: refresh balances, emit alerts for low
   * balances, and auto-top-up from treasury within configured limits.
   */
  async monitorAndTopUp(): Promise<TopUpResult[]> {
    this.resetWindowIfNeeded();
    const results: TopUpResult[] = [];

    for (const account of this.accounts.values()) {
      const balance = await this.fetchBalance(account.publicKey);
      account.balance = balance;

      if (balance < this.config.lowBalanceThreshold) {
        this.emitAlert({
          publicKey: account.publicKey,
          balance,
          threshold: this.config.lowBalanceThreshold,
          timestamp: Date.now(),
          message: `Channel account ${account.publicKey} balance (${balance} stroops) is below threshold (${this.config.lowBalanceThreshold} stroops)`,
        });

        if (this.config.treasurySecret) {
          const result = await this.topUpAccount(account);
          results.push(result);
        }
      }
    }

    return results;
  }

  /** Attempt to top up a single account from treasury within limits. */
  private async topUpAccount(account: ChannelAccount): Promise<TopUpResult> {
    const deficit = this.config.targetBalance - account.balance;
    if (deficit <= 0) {
      return { publicKey: account.publicKey, amount: 0, success: true };
    }

    // Enforce per-account limit
    const perAccountRemaining = Math.max(
      0,
      this.config.maxTopUpPerAccount - account.topUpInWindow
    );
    // Enforce total limit
    const totalRemaining = Math.max(
      0,
      this.config.maxTotalTopUp - this.totalTopUpInWindow
    );

    const amount = Math.min(deficit, perAccountRemaining, totalRemaining);
    if (amount <= 0) {
      return {
        publicKey: account.publicKey,
        amount: 0,
        success: false,
        error: 'Top-up limit reached',
      };
    }

    try {
      await this.sendPayment(account.publicKey, amount);
      account.topUpInWindow += amount;
      account.lastTopUpAt = Date.now();
      this.totalTopUpInWindow += amount;
      account.balance += amount;
      return { publicKey: account.publicKey, amount, success: true };
    } catch (err) {
      return {
        publicKey: account.publicKey,
        amount,
        success: false,
        error: err instanceof Error ? err.message : 'Unknown error',
      };
    }
  }

  /** Send a native XLM payment from treasury to a channel account. */
  private async sendPayment(destination: string, amountStroops: number): Promise<void> {
    if (!this.config.treasurySecret) {
      throw new Error('Treasury secret not configured');
    }
    const treasuryKeypair = Keypair.fromSecret(this.config.treasurySecret);
    const treasuryAccount = await this.server.loadAccount(treasuryKeypair.publicKey());

    const transaction = new TransactionBuilder(treasuryAccount, {
      fee: BASE_FEE,
      networkPassphrase: this.config.networkPassphrase,
    })
      .addOperation(
        Operation.payment({
          destination,
          asset: Asset.native(),
          amount: (amountStroops / 1e7).toFixed(7),
        })
      )
      .setTimeout(30)
      .build();

    transaction.sign(treasuryKeypair);
    await this.server.submitTransaction(transaction);
  }

  /** Emit an alert to all registered handlers. */
  private emitAlert(alert: BalanceAlert): void {
    for (const handler of this.alertHandlers) {
      try {
        handler(alert);
      } catch {
        // Alert handler errors should not break monitoring
      }
    }
  }

  /** Reset the top-up window if the configured duration has elapsed. */
  private resetWindowIfNeeded(): void {
    const now = Date.now();
    if (now - this.windowStart >= this.config.topUpWindowMs) {
      this.windowStart = now;
      this.totalTopUpInWindow = 0;
      for (const account of this.accounts.values()) {
        account.topUpInWindow = 0;
      }
    }
  }
}
