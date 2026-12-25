import {BountyError, Bounty, BountyApplication, PendingUpgrade, BountyStatus} from './types';
import {Result, Spec, AssembledTransaction, Client as ContractClient, ClientOptions as ContractClientOptions, MethodOptions, ExternalExecutableRef} from '@stellar/stellar-sdk/contract';
import {Address} from '@stellar/stellar-sdk';

export interface Client {
  /**
   * The current contract admin.
   */
  get_admin(options?: MethodOptions): Promise<AssembledTransaction<Result<string, BountyError>>>;
  get_bounty(args: { bounty_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<Bounty, BountyError>>>;
  /**
   * Link an escrow the creator deposited directly (with `bounty_id`) to the
   * bounty. #1714: only while the bounty is Open and unlinked; the escrow
   * contract verifies the escrow is Active, belongs to this bounty and was
   * paid by the creator, and binds it so it can only be released/refunded
   * through this contract.
   */
  link_escrow(args: { bounty_id: bigint; escrow_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  /**
   * Accept a nomination (step 2 of 2). Must be signed by the nominee.
   * Emits `(admin, accepted)`.
   */
  accept_admin(args: { new_admin: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  cancel_bounty(args: { bounty_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  create_bounty(args: { creator: string | Address; title: string; description: string; budget: bigint; deadline: bigint }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Nominate a new admin (step 1 of 2). Admin-only. Emits `(admin, proposed)`.
   */
  propose_admin(args: { admin: string | Address; new_admin: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Withdraw the pending upgrade. Admin-only. Emits `(upgrade, cancelled)`.
   */
  cancel_upgrade(args: { admin: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  /**
   * Approve completion and release payment. Emits `("bounty", "completed")` —
   * this is the "approved" transition in backend/docs/contracts/deploy-and-upgrade.md.
   *
   * `approvers` names the multi-sig signers authorising this call. It is
   * ignored for bounties below the multi-sig threshold — pass an empty
   * `Vec` for those. Above the threshold it must contain at least
   * `required` distinct addresses, all drawn from the configured signer
   * set, and each must have authorised the invocation.
   *
   * Any `required`-sized subset satisfies the policy; the signers no longer
   * have to be the first `required` entries in the stored order (#1113).
   */
  complete_bounty(args: { bounty_id: bigint; approvers: Array<string | Address> }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  /**
   * Apply the pending upgrade once its timelock has elapsed. Admin-only.
   * Emits `(contract, upgraded)`.
   */
  execute_upgrade(args: { admin: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  get_application(args: { application_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<BountyApplication, BountyError>>>;
  /**
   * Propose a WASM upgrade. Admin-only. Returns the ledger timestamp after
   * which `execute_upgrade` may be called (now + 48h). Emits
   * `(upgrade, proposed)`.
   */
  propose_upgrade(args: { admin: string | Address; new_wasm_hash: Uint8Array }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  apply_for_bounty(args: { bounty_id: bigint; freelancer: string | Address; proposal: string; proposed_budget: bigint; timeline: bigint }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  get_applications(args: { bounty_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Array<BountyApplication>>>;
  /**
   * #1714: invariant check — true when the bounty and its linked escrow
   * are in a valid joint state (see `joint_state_valid`).
   */
  check_joint_state(args: { bounty_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  /**
   * The nominated-but-not-yet-accepted admin, if any.
   */
  get_pending_admin(options?: MethodOptions): Promise<AssembledTransaction<string | null>>;
  /**
   * One-off migration for contracts deployed before #1708 that still hold
   * their admin under the legacy `admin` key. Moves it into the canonical
   * `bounty_admin` key and deletes the legacy entry so there is exactly one
   * source of truth. Must be signed by the legacy admin. No-op (returns
   * `false`) when there is nothing to migrate. Emits `(bounty, admin_mig)`.
   */
  migrate_admin_key(options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  /**
   * Assign the bounty to an applicant. Emits `("bounty", "selected")` —
   * this is the "assigned" transition in backend/docs/contracts/deploy-and-upgrade.md.
   */
  select_freelancer(args: { bounty_id: bigint; application_id: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  /**
   * Called by the selected freelancer to signal work is done.
   * Transitions the bounty from InProgress → PendingCompletion. (#160)
   * The creator must then call complete_bounty to approve.
   */
  submit_completion(args: { bounty_id: bigint; freelancer: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  get_bounties_count(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * The upgrade currently waiting out its timelock, if any.
   */
  get_pending_upgrade(options?: MethodOptions): Promise<AssembledTransaction<PendingUpgrade | null>>;
  set_escrow_contract(args: { admin: string | Address; escrow: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  /**
   * True when `account` completed a funded bounty: the bounty is
   * `Completed`, was funded through escrow (`escrow_id != 0`, budget > 0)
   * and `account` is its creator or selected freelancer. Read by the
   * referral contract before paying a reward (issue #1716).
   */
  is_qualifying_bounty(args: { bounty_id: bigint; account: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<boolean>>;
  /**
   * Configure the M-of-N signer set for high-value bounty payments.
   *
   * Only the stored contract admin (governance multisig) may call this.
   * `signers` is the full ordered list of authorised addresses; `required`
   * is the minimum number of them that must call `require_auth()` before
   * `complete_bounty` proceeds for budgets above the threshold.
   */
  set_multisig_signers(args: { admin: string | Address; signers: Array<string | Address>; required: number }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  /**
   * Withdraw a pending admin nomination. Admin-only. Emits `(admin, cancelled)`.
   */
  cancel_admin_transfer(args: { admin: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<void>>;
  create_and_fund_bounty(args: { creator: string | Address; title: string; description: string; budget: bigint; token: string | Address; deadline: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<bigint, BountyError>>>;
  /**
   * Optimized view: return all bounties matching a given status.
   * Avoids loading all bounties when only a subset is needed.
   */
  get_bounties_by_status(args: { status: BountyStatus }, options?: MethodOptions): Promise<AssembledTransaction<Array<Bounty>>>;
  /**
   * Optimized view: return a paginated slice of all bounties.
   * `offset` is zero-based; returns at most `limit` items.
   */
  get_bounties_paginated(args: { offset: bigint; limit: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Array<Bounty>>>;
  /**
   * Return the configured multi-sig threshold (or the compile-time default).
   */
  get_multisig_threshold(options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
  /**
   * Update the budget threshold above which multi-sig is enforced.
   * Only the contract admin may call this.
   */
  set_multisig_threshold(args: { admin: string | Address; threshold: bigint }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  check_and_expire_bounty(args: { bounty_id: bigint; escrow_contract: string | Address }, options?: MethodOptions): Promise<AssembledTransaction<Result<boolean, BountyError>>>;
  /**
   * Estimate the total fee for creating a bounty with the given budget.
   * Returns: platform_fee + base_resource_fee
   *
   * Note: actual fee may vary by up to 10% from this estimate due to network conditions.
   * The estimate is guaranteed not to exceed actual fee by more than 10%.
   */
  estimate_create_bounty_fee(args: { budget: bigint }, options?: MethodOptions): Promise<AssembledTransaction<bigint>>;
}

export class Client extends ContractClient {
  constructor(public readonly options: ContractClientOptions) {
    super(
      new Spec(["AAAAAQAAAA1Cb3VudHkgU3RydWN0AAAAAAAAAAAAAAZCb3VudHkAAAAAAAsAAAAAAAAABmJ1ZGdldAAAAAAACwAAAAAAAAAMY29tcGxldGVkX2F0AAAD6AAAAAYAAAAAAAAACmNyZWF0ZWRfYXQAAAAAAAYAAAAAAAAAB2NyZWF0b3IAAAAAEwAAAAAAAAAIZGVhZGxpbmUAAAAGAAAAAAAAAAtkZXNjcmlwdGlvbgAAAAAQAAAAAAAAAAllc2Nyb3dfaWQAAAAAAAAGAAAAAAAAAAJpZAAAAAAABgAAAAAAAAATc2VsZWN0ZWRfZnJlZWxhbmNlcgAAAAPoAAAAEwAAAAAAAAAGc3RhdHVzAAAAAAfQAAAADEJvdW50eVN0YXR1cwAAAAAAAAAFdGl0bGUAAAAAAAAQ", "AAAABAAAAPlCb3VudHkgRXJyb3IgQ29kZXMKCkNvZGVzIGFyZSBwYXJ0IG9mIHRoZSBjb250cmFjdCdzIHB1YmxpYyBpbnRlcmZhY2U6IGNsaWVudHMgYW5kIHRoZQppbmRleGVyIG1hcCB0aGVtIHRvIG1lc3NhZ2VzLCBzbyBuZXZlciByZW51bWJlciBhbiBleGlzdGluZyB2YXJpYW50IOKAlApvbmx5IGFwcGVuZCBuZXcgb25lcy4gU2VlIGJhY2tlbmQvZG9jcy9jb250cmFjdHMvZGVwbG95LWFuZC11cGdyYWRlLm1kIGZvciB0aGUgZnVsbCB0YWJsZS4AAAAAAAAAAAAAC0JvdW50eUVycm9yAAAAABMAAAAAAAAAEURlYWRsaW5lTm90UGFzc2VkAAAAAAAAAQAAAAAAAAAQQWxyZWFkeVByb2Nlc3NlZAAAAAIAAAAAAAAAE0luc3VmZmljaWVudEJhbGFuY2UAAAAAAwAAAE5Cb3VudHkgYnVkZ2V0IGV4Y2VlZHMgdGhlIG11bHRpLXNpZyB0aHJlc2hvbGQgYW5kIG5vIHNpZ25lciBzZXQgaXMgY29uZmlndXJlZC4AAAAAABVNdWx0aXNpZ05vdENvbmZpZ3VyZWQAAAAAAAAEAAAASkZld2VyIHNpZ25lcnMgYXV0aG9yaXNlZCB0aGFuIHRoZSByZXF1aXJlZCBtaW5pbXVtIChNLW9mLU4gbm90IHNhdGlzZmllZCkuAAAAAAATSW5zdWZmaWNpZW50U2lnbmVycwAAAAAFAAAATENvbnN0cnVjdG9yIGZvdW5kIGFuIGFkbWluIGFscmVhZHkgc3RvcmVkIChjYW5ub3QgaGFwcGVuIG9uIGEgZnJlc2ggZGVwbG95KS4AAAASQWxyZWFkeUluaXRpYWxpemVkAAAAAAAGAAAATUFuIGFkbWluLWdhdGVkIG1ldGhvZCBmb3VuZCBubyBzdG9yZWQgYWRtaW4gKGxlZ2FjeSBkZXBsb3kgbm90IHlldCBtaWdyYXRlZCkuAAAAAAAAC0FkbWluTm90U2V0AAAAAAcAAAAoQ2FsbGVyIGlzIG5vdCB0aGUgc3RvcmVkIGNvbnRyYWN0IGFkbWluLgAAAAxVbmF1dGhvcml6ZWQAAAAIAAAAPWBjcmVhdGVfYW5kX2Z1bmRfYm91bnR5YCBjYWxsZWQgYmVmb3JlIGBzZXRfZXNjcm93X2NvbnRyYWN0YC4AAAAAAAAURXNjcm93Q29udHJhY3ROb3RTZXQAAAAJAAAAAAAAAA5Cb3VudHlOb3RGb3VuZAAAAAAACgAAAAAAAAATQXBwbGljYXRpb25Ob3RGb3VuZAAAAAALAAAALlRoZSBhcHBsaWNhdGlvbiBiZWxvbmdzIHRvIGEgZGlmZmVyZW50IGJvdW50eS4AAAAAABNBcHBsaWNhdGlvbk1pc21hdGNoAAAAAAwAAAA5VGhlIGJvdW50eSBpcyBub3QgaW4gdGhlIHN0YXR1cyB0aGlzIHRyYW5zaXRpb24gcmVxdWlyZXMuAAAAAAAADUludmFsaWRTdGF0dXMAAAAAAAANAAAAM09ubHkgdGhlIHNlbGVjdGVkIGZyZWVsYW5jZXIgbWF5IHN1Ym1pdCBjb21wbGV0aW9uLgAAAAAVTm90U2VsZWN0ZWRGcmVlbGFuY2VyAAAAAAAADgAAAD9gcmVxdWlyZWRgIGlzIDAgb3IgZXhjZWVkcyB0aGUgc2lnbmVyIGNvdW50LCBvciB0aHJlc2hvbGQgPD0gMC4AAAAAFUludmFsaWRNdWx0aXNpZ0NvbmZpZwAAAAAAAA8AAAA6QW4gYXBwcm92ZXIgaXMgbm90IGluIHRoZSBjb25maWd1cmVkIG11bHRpLXNpZyBzaWduZXIgc2V0LgAAAAAAEUFwcHJvdmVyTm90U2lnbmVyAAAAAAAAEAAAAClUaGUgc2FtZSBhcHByb3ZlciBhcHBlYXJzIG1vcmUgdGhhbiBvbmNlLgAAAAAAABFEdXBsaWNhdGVBcHByb3ZlcgAAAAAAABEAAAAvIzE3MTQ6IHRoZSBib3VudHkgYWxyZWFkeSBoYXMgYW4gZXNjcm93IGxpbmtlZC4AAAAAE0VzY3Jvd0FscmVhZHlMaW5rZWQAAAAAEgAAAHYjMTcxNDogYGNoZWNrX2FuZF9leHBpcmVfYm91bnR5YCB3YXMgZ2l2ZW4gYW4gZXNjcm93IGNvbnRyYWN0IG90aGVyCnRoYW4gdGhlIG9uZSByZWdpc3RlcmVkIHZpYSBgc2V0X2VzY3Jvd19jb250cmFjdGAuAAAAAAAWRXNjcm93Q29udHJhY3RNaXNtYXRjaAAAAAAAEw==", "AAAAAwAAABJCb3VudHkgU3RhdHVzIEVudW0AAAAAAAAAAAAMQm91bnR5U3RhdHVzAAAABgAAAAAAAAAET3BlbgAAAAAAAAAAAAAACkluUHJvZ3Jlc3MAAAAAAAEAAAAAAAAACUNvbXBsZXRlZAAAAAAAAAIAAAAAAAAACERpc3B1dGVkAAAAAwAAAAAAAAAJQ2FuY2VsbGVkAAAAAAAABAAAAAAAAAARUGVuZGluZ0NvbXBsZXRpb24AAAAAAAAF", "AAAAAAAAABtUaGUgY3VycmVudCBjb250cmFjdCBhZG1pbi4AAAAACWdldF9hZG1pbgAAAAAAAAAAAAABAAAD6QAAABMAAAfQAAAAC0JvdW50eUVycm9yAA==", "AAAAAQAAABlCb3VudHkgQXBwbGljYXRpb24gU3RydWN0AAAAAAAAAAAAABFCb3VudHlBcHBsaWNhdGlvbgAAAAAAAAgAAAAAAAAACWJvdW50eV9pZAAAAAAAAAYAAAAAAAAACmNyZWF0ZWRfYXQAAAAAAAYAAAAAAAAACmZyZWVsYW5jZXIAAAAAABMAAAAAAAAAAmlkAAAAAAAGAAAAAAAAAAhwcm9wb3NhbAAAABAAAAAAAAAAD3Byb3Bvc2VkX2J1ZGdldAAAAAALAAAAAAAAAAZzdGF0dXMAAAAAABAAAAAAAAAACHRpbWVsaW5lAAAABg==", "AAAAAAAAAAAAAAAKZ2V0X2JvdW50eQAAAAAAAQAAAAAAAAAJYm91bnR5X2lkAAAAAAAABgAAAAEAAAPpAAAH0AAAAAZCb3VudHkAAAAAB9AAAAALQm91bnR5RXJyb3IA", "AAAAAAAAATFMaW5rIGFuIGVzY3JvdyB0aGUgY3JlYXRvciBkZXBvc2l0ZWQgZGlyZWN0bHkgKHdpdGggYGJvdW50eV9pZGApIHRvIHRoZQpib3VudHkuICMxNzE0OiBvbmx5IHdoaWxlIHRoZSBib3VudHkgaXMgT3BlbiBhbmQgdW5saW5rZWQ7IHRoZSBlc2Nyb3cKY29udHJhY3QgdmVyaWZpZXMgdGhlIGVzY3JvdyBpcyBBY3RpdmUsIGJlbG9uZ3MgdG8gdGhpcyBib3VudHkgYW5kIHdhcwpwYWlkIGJ5IHRoZSBjcmVhdG9yLCBhbmQgYmluZHMgaXQgc28gaXQgY2FuIG9ubHkgYmUgcmVsZWFzZWQvcmVmdW5kZWQKdGhyb3VnaCB0aGlzIGNvbnRyYWN0LgAAAAAAAAtsaW5rX2VzY3JvdwAAAAACAAAAAAAAAAlib3VudHlfaWQAAAAAAAAGAAAAAAAAAAllc2Nyb3dfaWQAAAAAAAAGAAAAAQAAA+kAAAABAAAH0AAAAAtCb3VudHlFcnJvcgA=", "AAAAAAAAAFxBY2NlcHQgYSBub21pbmF0aW9uIChzdGVwIDIgb2YgMikuIE11c3QgYmUgc2lnbmVkIGJ5IHRoZSBub21pbmVlLgpFbWl0cyBgKGFkbWluLCBhY2NlcHRlZClgLgAAAAxhY2NlcHRfYWRtaW4AAAABAAAAAAAAAAluZXdfYWRtaW4AAAAAAAATAAAAAA==", "AAAAAAAAARtDb25zdHJ1Y3RvciAocHJvdG9jb2wgMjIrKS4gU2V0cyB0aGUgc2luZ2xlIGFkbWluIGtleSAoYGJvdW50eV9hZG1pbmApCmF0b21pY2FsbHkgaW5zaWRlIHRoZSBkZXBsb3kgdHJhbnNhY3Rpb24sIHNvIHRoZXJlIGlzIG5vIHdpbmRvdyBpbgp3aGljaCBhIHRoaXJkIHBhcnR5IGNhbiBjbGFpbSB0aGUgY29udHJhY3QgKGlzc3VlICMxNzA4KS4gTGF0ZXIgY2hhbmdlcwpnbyB0aHJvdWdoIGBwcm9wb3NlX2FkbWluYCAvIGBhY2NlcHRfYWRtaW5gLiBFbWl0cyBgKGJvdW50eSwgYWRtaW5fc2V0KWAuAAAAAA1fX2NvbnN0cnVjdG9yAAAAAAAAAQAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAA==", "AAAAAAAAAAAAAAANY2FuY2VsX2JvdW50eQAAAAAAAAEAAAAAAAAACWJvdW50eV9pZAAAAAAAAAYAAAABAAAD6QAAAAEAAAfQAAAAC0JvdW50eUVycm9yAA==", "AAAAAAAAAAAAAAANY3JlYXRlX2JvdW50eQAAAAAAAAUAAAAAAAAAB2NyZWF0b3IAAAAAEwAAAAAAAAAFdGl0bGUAAAAAAAAQAAAAAAAAAAtkZXNjcmlwdGlvbgAAAAAQAAAAAAAAAAZidWRnZXQAAAAAAAsAAAAAAAAACGRlYWRsaW5lAAAABgAAAAEAAAAG", "AAAAAAAAAEpOb21pbmF0ZSBhIG5ldyBhZG1pbiAoc3RlcCAxIG9mIDIpLiBBZG1pbi1vbmx5LiBFbWl0cyBgKGFkbWluLCBwcm9wb3NlZClgLgAAAAAADXByb3Bvc2VfYWRtaW4AAAAAAAACAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAACW5ld19hZG1pbgAAAAAAABMAAAAA", "AAAAAAAAAEdXaXRoZHJhdyB0aGUgcGVuZGluZyB1cGdyYWRlLiBBZG1pbi1vbmx5LiBFbWl0cyBgKHVwZ3JhZGUsIGNhbmNlbGxlZClgLgAAAAAOY2FuY2VsX3VwZ3JhZGUAAAAAAAEAAAAAAAAABWFkbWluAAAAAAAAEwAAAAA=", "AAAAAAAAAmxBcHByb3ZlIGNvbXBsZXRpb24gYW5kIHJlbGVhc2UgcGF5bWVudC4gRW1pdHMgYCgiYm91bnR5IiwgImNvbXBsZXRlZCIpYCDigJQKdGhpcyBpcyB0aGUgImFwcHJvdmVkIiB0cmFuc2l0aW9uIGluIGJhY2tlbmQvZG9jcy9jb250cmFjdHMvZGVwbG95LWFuZC11cGdyYWRlLm1kLgoKYGFwcHJvdmVyc2AgbmFtZXMgdGhlIG11bHRpLXNpZyBzaWduZXJzIGF1dGhvcmlzaW5nIHRoaXMgY2FsbC4gSXQgaXMKaWdub3JlZCBmb3IgYm91bnRpZXMgYmVsb3cgdGhlIG11bHRpLXNpZyB0aHJlc2hvbGQg4oCUIHBhc3MgYW4gZW1wdHkKYFZlY2AgZm9yIHRob3NlLiBBYm92ZSB0aGUgdGhyZXNob2xkIGl0IG11c3QgY29udGFpbiBhdCBsZWFzdApgcmVxdWlyZWRgIGRpc3RpbmN0IGFkZHJlc3NlcywgYWxsIGRyYXduIGZyb20gdGhlIGNvbmZpZ3VyZWQgc2lnbmVyCnNldCwgYW5kIGVhY2ggbXVzdCBoYXZlIGF1dGhvcmlzZWQgdGhlIGludm9jYXRpb24uCgpBbnkgYHJlcXVpcmVkYC1zaXplZCBzdWJzZXQgc2F0aXNmaWVzIHRoZSBwb2xpY3k7IHRoZSBzaWduZXJzIG5vIGxvbmdlcgpoYXZlIHRvIGJlIHRoZSBmaXJzdCBgcmVxdWlyZWRgIGVudHJpZXMgaW4gdGhlIHN0b3JlZCBvcmRlciAoIzExMTMpLgAAAA9jb21wbGV0ZV9ib3VudHkAAAAAAgAAAAAAAAAJYm91bnR5X2lkAAAAAAAABgAAAAAAAAAJYXBwcm92ZXJzAAAAAAAD6gAAABMAAAABAAAD6QAAAAEAAAfQAAAAC0JvdW50eUVycm9yAA==", "AAAAAAAAAGJBcHBseSB0aGUgcGVuZGluZyB1cGdyYWRlIG9uY2UgaXRzIHRpbWVsb2NrIGhhcyBlbGFwc2VkLiBBZG1pbi1vbmx5LgpFbWl0cyBgKGNvbnRyYWN0LCB1cGdyYWRlZClgLgAAAAAAD2V4ZWN1dGVfdXBncmFkZQAAAAABAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAA", "AAAAAAAAAAAAAAAPZ2V0X2FwcGxpY2F0aW9uAAAAAAEAAAAAAAAADmFwcGxpY2F0aW9uX2lkAAAAAAAGAAAAAQAAA+kAAAfQAAAAEUJvdW50eUFwcGxpY2F0aW9uAAAAAAAH0AAAAAtCb3VudHlFcnJvcgA=", "AAAAAAAAAJZQcm9wb3NlIGEgV0FTTSB1cGdyYWRlLiBBZG1pbi1vbmx5LiBSZXR1cm5zIHRoZSBsZWRnZXIgdGltZXN0YW1wIGFmdGVyCndoaWNoIGBleGVjdXRlX3VwZ3JhZGVgIG1heSBiZSBjYWxsZWQgKG5vdyArIDQ4aCkuIEVtaXRzCmAodXBncmFkZSwgcHJvcG9zZWQpYC4AAAAAAA9wcm9wb3NlX3VwZ3JhZGUAAAAAAgAAAAAAAAAFYWRtaW4AAAAAAAATAAAAAAAAAA1uZXdfd2FzbV9oYXNoAAAAAAAD7gAAACAAAAABAAAABg==", "AAAAAAAAAAAAAAAQYXBwbHlfZm9yX2JvdW50eQAAAAUAAAAAAAAACWJvdW50eV9pZAAAAAAAAAYAAAAAAAAACmZyZWVsYW5jZXIAAAAAABMAAAAAAAAACHByb3Bvc2FsAAAAEAAAAAAAAAAPcHJvcG9zZWRfYnVkZ2V0AAAAAAsAAAAAAAAACHRpbWVsaW5lAAAABgAAAAEAAAAG", "AAAAAAAAAAAAAAAQZ2V0X2FwcGxpY2F0aW9ucwAAAAEAAAAAAAAACWJvdW50eV9pZAAAAAAAAAYAAAABAAAD6gAAB9AAAAARQm91bnR5QXBwbGljYXRpb24AAAA=", "AAAAAAAAAHsjMTcxNDogaW52YXJpYW50IGNoZWNrIOKAlCB0cnVlIHdoZW4gdGhlIGJvdW50eSBhbmQgaXRzIGxpbmtlZCBlc2Nyb3cKYXJlIGluIGEgdmFsaWQgam9pbnQgc3RhdGUgKHNlZSBgam9pbnRfc3RhdGVfdmFsaWRgKS4AAAAAEWNoZWNrX2pvaW50X3N0YXRlAAAAAAAAAQAAAAAAAAAJYm91bnR5X2lkAAAAAAAABgAAAAEAAAPpAAAAAQAAB9AAAAALQm91bnR5RXJyb3IA", "AAAAAAAAADFUaGUgbm9taW5hdGVkLWJ1dC1ub3QteWV0LWFjY2VwdGVkIGFkbWluLCBpZiBhbnkuAAAAAAAAEWdldF9wZW5kaW5nX2FkbWluAAAAAAAAAAAAAAEAAAPoAAAAEw==", "AAAAAAAAAV9PbmUtb2ZmIG1pZ3JhdGlvbiBmb3IgY29udHJhY3RzIGRlcGxveWVkIGJlZm9yZSAjMTcwOCB0aGF0IHN0aWxsIGhvbGQKdGhlaXIgYWRtaW4gdW5kZXIgdGhlIGxlZ2FjeSBgYWRtaW5gIGtleS4gTW92ZXMgaXQgaW50byB0aGUgY2Fub25pY2FsCmBib3VudHlfYWRtaW5gIGtleSBhbmQgZGVsZXRlcyB0aGUgbGVnYWN5IGVudHJ5IHNvIHRoZXJlIGlzIGV4YWN0bHkgb25lCnNvdXJjZSBvZiB0cnV0aC4gTXVzdCBiZSBzaWduZWQgYnkgdGhlIGxlZ2FjeSBhZG1pbi4gTm8tb3AgKHJldHVybnMKYGZhbHNlYCkgd2hlbiB0aGVyZSBpcyBub3RoaW5nIHRvIG1pZ3JhdGUuIEVtaXRzIGAoYm91bnR5LCBhZG1pbl9taWcpYC4AAAAAEW1pZ3JhdGVfYWRtaW5fa2V5AAAAAAAAAAAAAAEAAAPpAAAAAQAAB9AAAAALQm91bnR5RXJyb3IA", "AAAAAAAAAJhBc3NpZ24gdGhlIGJvdW50eSB0byBhbiBhcHBsaWNhbnQuIEVtaXRzIGAoImJvdW50eSIsICJzZWxlY3RlZCIpYCDigJQKdGhpcyBpcyB0aGUgImFzc2lnbmVkIiB0cmFuc2l0aW9uIGluIGJhY2tlbmQvZG9jcy9jb250cmFjdHMvZGVwbG95LWFuZC11cGdyYWRlLm1kLgAAABFzZWxlY3RfZnJlZWxhbmNlcgAAAAAAAAIAAAAAAAAACWJvdW50eV9pZAAAAAAAAAYAAAAAAAAADmFwcGxpY2F0aW9uX2lkAAAAAAAGAAAAAQAAA+kAAAABAAAH0AAAAAtCb3VudHlFcnJvcgA=", "AAAAAAAAALVDYWxsZWQgYnkgdGhlIHNlbGVjdGVkIGZyZWVsYW5jZXIgdG8gc2lnbmFsIHdvcmsgaXMgZG9uZS4KVHJhbnNpdGlvbnMgdGhlIGJvdW50eSBmcm9tIEluUHJvZ3Jlc3Mg4oaSIFBlbmRpbmdDb21wbGV0aW9uLiAoIzE2MCkKVGhlIGNyZWF0b3IgbXVzdCB0aGVuIGNhbGwgY29tcGxldGVfYm91bnR5IHRvIGFwcHJvdmUuAAAAAAAAEXN1Ym1pdF9jb21wbGV0aW9uAAAAAAAAAgAAAAAAAAAJYm91bnR5X2lkAAAAAAAABgAAAAAAAAAKZnJlZWxhbmNlcgAAAAAAEwAAAAEAAAPpAAAAAQAAB9AAAAALQm91bnR5RXJyb3IA", "AAAAAAAAAAAAAAASZ2V0X2JvdW50aWVzX2NvdW50AAAAAAAAAAAAAQAAAAY=", "AAAAAAAAADdUaGUgdXBncmFkZSBjdXJyZW50bHkgd2FpdGluZyBvdXQgaXRzIHRpbWVsb2NrLCBpZiBhbnkuAAAAABNnZXRfcGVuZGluZ191cGdyYWRlAAAAAAAAAAABAAAD6AAAB9AAAAAOUGVuZGluZ1VwZ3JhZGUAAA==", "AAAAAAAAAAAAAAATc2V0X2VzY3Jvd19jb250cmFjdAAAAAACAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAABmVzY3JvdwAAAAAAEwAAAAEAAAPpAAAAAQAAB9AAAAALQm91bnR5RXJyb3IA", "AAAAAAAAAPtUcnVlIHdoZW4gYGFjY291bnRgIGNvbXBsZXRlZCBhIGZ1bmRlZCBib3VudHk6IHRoZSBib3VudHkgaXMKYENvbXBsZXRlZGAsIHdhcyBmdW5kZWQgdGhyb3VnaCBlc2Nyb3cgKGBlc2Nyb3dfaWQgIT0gMGAsIGJ1ZGdldCA+IDApCmFuZCBgYWNjb3VudGAgaXMgaXRzIGNyZWF0b3Igb3Igc2VsZWN0ZWQgZnJlZWxhbmNlci4gUmVhZCBieSB0aGUKcmVmZXJyYWwgY29udHJhY3QgYmVmb3JlIHBheWluZyBhIHJld2FyZCAoaXNzdWUgIzE3MTYpLgAAAAAUaXNfcXVhbGlmeWluZ19ib3VudHkAAAACAAAAAAAAAAlib3VudHlfaWQAAAAAAAAGAAAAAAAAAAdhY2NvdW50AAAAABMAAAABAAAAAQ==", "AAAAAAAAAUxDb25maWd1cmUgdGhlIE0tb2YtTiBzaWduZXIgc2V0IGZvciBoaWdoLXZhbHVlIGJvdW50eSBwYXltZW50cy4KCk9ubHkgdGhlIHN0b3JlZCBjb250cmFjdCBhZG1pbiAoZ292ZXJuYW5jZSBtdWx0aXNpZykgbWF5IGNhbGwgdGhpcy4KYHNpZ25lcnNgIGlzIHRoZSBmdWxsIG9yZGVyZWQgbGlzdCBvZiBhdXRob3Jpc2VkIGFkZHJlc3NlczsgYHJlcXVpcmVkYAppcyB0aGUgbWluaW11bSBudW1iZXIgb2YgdGhlbSB0aGF0IG11c3QgY2FsbCBgcmVxdWlyZV9hdXRoKClgIGJlZm9yZQpgY29tcGxldGVfYm91bnR5YCBwcm9jZWVkcyBmb3IgYnVkZ2V0cyBhYm92ZSB0aGUgdGhyZXNob2xkLgAAABRzZXRfbXVsdGlzaWdfc2lnbmVycwAAAAMAAAAAAAAABWFkbWluAAAAAAAAEwAAAAAAAAAHc2lnbmVycwAAAAPqAAAAEwAAAAAAAAAIcmVxdWlyZWQAAAAEAAAAAQAAA+kAAAABAAAH0AAAAAtCb3VudHlFcnJvcgA=", "AAAAAAAAAExXaXRoZHJhdyBhIHBlbmRpbmcgYWRtaW4gbm9taW5hdGlvbi4gQWRtaW4tb25seS4gRW1pdHMgYChhZG1pbiwgY2FuY2VsbGVkKWAuAAAAFWNhbmNlbF9hZG1pbl90cmFuc2ZlcgAAAAAAAAEAAAAAAAAABWFkbWluAAAAAAAAEwAAAAA=", "AAAAAAAAAAAAAAAWY3JlYXRlX2FuZF9mdW5kX2JvdW50eQAAAAAABgAAAAAAAAAHY3JlYXRvcgAAAAATAAAAAAAAAAV0aXRsZQAAAAAAABAAAAAAAAAAC2Rlc2NyaXB0aW9uAAAAABAAAAAAAAAABmJ1ZGdldAAAAAAACwAAAAAAAAAFdG9rZW4AAAAAAAATAAAAAAAAAAhkZWFkbGluZQAAAAYAAAABAAAD6QAAAAYAAAfQAAAAC0JvdW50eUVycm9yAA==", "AAAAAAAAAHZPcHRpbWl6ZWQgdmlldzogcmV0dXJuIGFsbCBib3VudGllcyBtYXRjaGluZyBhIGdpdmVuIHN0YXR1cy4KQXZvaWRzIGxvYWRpbmcgYWxsIGJvdW50aWVzIHdoZW4gb25seSBhIHN1YnNldCBpcyBuZWVkZWQuAAAAAAAWZ2V0X2JvdW50aWVzX2J5X3N0YXR1cwAAAAAAAQAAAAAAAAAGc3RhdHVzAAAAAAfQAAAADEJvdW50eVN0YXR1cwAAAAEAAAPqAAAH0AAAAAZCb3VudHkAAA==", "AAAAAAAAAHBPcHRpbWl6ZWQgdmlldzogcmV0dXJuIGEgcGFnaW5hdGVkIHNsaWNlIG9mIGFsbCBib3VudGllcy4KYG9mZnNldGAgaXMgemVyby1iYXNlZDsgcmV0dXJucyBhdCBtb3N0IGBsaW1pdGAgaXRlbXMuAAAAFmdldF9ib3VudGllc19wYWdpbmF0ZWQAAAAAAAIAAAAAAAAABm9mZnNldAAAAAAABgAAAAAAAAAFbGltaXQAAAAAAAAGAAAAAQAAA+oAAAfQAAAABkJvdW50eQAA", "AAAAAAAAAEhSZXR1cm4gdGhlIGNvbmZpZ3VyZWQgbXVsdGktc2lnIHRocmVzaG9sZCAob3IgdGhlIGNvbXBpbGUtdGltZSBkZWZhdWx0KS4AAAAWZ2V0X211bHRpc2lnX3RocmVzaG9sZAAAAAAAAAAAAAEAAAAL", "AAAAAAAAAGVVcGRhdGUgdGhlIGJ1ZGdldCB0aHJlc2hvbGQgYWJvdmUgd2hpY2ggbXVsdGktc2lnIGlzIGVuZm9yY2VkLgpPbmx5IHRoZSBjb250cmFjdCBhZG1pbiBtYXkgY2FsbCB0aGlzLgAAAAAAABZzZXRfbXVsdGlzaWdfdGhyZXNob2xkAAAAAAACAAAAAAAAAAVhZG1pbgAAAAAAABMAAAAAAAAACXRocmVzaG9sZAAAAAAAAAsAAAABAAAD6QAAAAEAAAfQAAAAC0JvdW50eUVycm9yAA==", "AAAAAAAAAAAAAAAXY2hlY2tfYW5kX2V4cGlyZV9ib3VudHkAAAAAAgAAAAAAAAAJYm91bnR5X2lkAAAAAAAABgAAAAAAAAAPZXNjcm93X2NvbnRyYWN0AAAAABMAAAABAAAD6QAAAAEAAAfQAAAAC0JvdW50eUVycm9yAA==", "AAAAAAAAAQlFc3RpbWF0ZSB0aGUgdG90YWwgZmVlIGZvciBjcmVhdGluZyBhIGJvdW50eSB3aXRoIHRoZSBnaXZlbiBidWRnZXQuClJldHVybnM6IHBsYXRmb3JtX2ZlZSArIGJhc2VfcmVzb3VyY2VfZmVlCgpOb3RlOiBhY3R1YWwgZmVlIG1heSB2YXJ5IGJ5IHVwIHRvIDEwJSBmcm9tIHRoaXMgZXN0aW1hdGUgZHVlIHRvIG5ldHdvcmsgY29uZGl0aW9ucy4KVGhlIGVzdGltYXRlIGlzIGd1YXJhbnRlZWQgbm90IHRvIGV4Y2VlZCBhY3R1YWwgZmVlIGJ5IG1vcmUgdGhhbiAxMCUuAAAAAAAAGmVzdGltYXRlX2NyZWF0ZV9ib3VudHlfZmVlAAAAAAABAAAAAAAAAAZidWRnZXQAAAAAAAsAAAABAAAACw==", "AAAABAAAAK1FcnJvcnMgcmFpc2VkIGJ5IHRoZSBzaGFyZWQgdXBncmFkZS9hZG1pbiBoZWxwZXJzLgoKQ29kZXMgc3RhcnQgYXQgOTAwIHNvIHRoZXkgZG9uJ3Qgb3ZlcmxhcCBhbnkgY29udHJhY3QncyBvd24gZXJyb3IgZW51bTsKdGhleSBzdXJmYWNlIG9uLWNoYWluIGFzIGBFcnJvcihDb250cmFjdCwgIzl4eClgLgAAAAAAAAAAAAAMVXBncmFkZUVycm9yAAAABgAAAB9DYWxsZXIgaXMgbm90IHRoZSBzdG9yZWQgYWRtaW4uAAAAAAxVbmF1dGhvcml6ZWQAAAOEAAAAQWBleGVjdXRlX3VwZ3JhZGVgIC8gYGNhbmNlbF91cGdyYWRlYCBjYWxsZWQgd2l0aCBub3RoaW5nIHBlbmRpbmcuAAAAAAAAEE5vUGVuZGluZ1VwZ3JhZGUAAAOFAAAAMGBleGVjdXRlX3VwZ3JhZGVgIGNhbGxlZCBiZWZvcmUgYGV4ZWN1dGFibGVfYXRgLgAAABJUaW1lbG9ja05vdEVsYXBzZWQAAAAAA4YAAABFYGFjY2VwdF9hZG1pbmAgLyBgY2FuY2VsX2FkbWluX3RyYW5zZmVyYCBjYWxsZWQgd2l0aCBub3RoaW5nIHBlbmRpbmcuAAAAAAAADk5vUGVuZGluZ0FkbWluAAAAAAOHAAAAO2BhY2NlcHRfYWRtaW5gIHNpZ25lZCBieSBhbiBhZGRyZXNzIG90aGVyIHRoYW4gdGhlIG5vbWluZWUuAAAAAA9Ob3RQZW5kaW5nQWRtaW4AAAADiAAAACxgcHJvcG9zZV9hZG1pbmAgbm9taW5hdGVkIHRoZSBjdXJyZW50IGFkbWluLgAAAAlTYW1lQWRtaW4AAAAAAAOJ", "AAAAAQAAADFBIHByb3Bvc2VkIGNvZGUgdXBncmFkZSB3YWl0aW5nIG91dCBpdHMgdGltZWxvY2suAAAAAAAAAAAAAA5QZW5kaW5nVXBncmFkZQAAAAAAAwAAAAAAAAANZXhlY3V0YWJsZV9hdAAAAAAAAAYAAAAAAAAAC3Byb3Bvc2VkX2F0AAAAAAYAAAAAAAAACXdhc21faGFzaAAAAAAAA+4AAAAg"]),
      options
    );
  }

   static deploy<T = Client>(args: { admin: string | Address }, options: MethodOptions & Omit<ContractClientOptions, 'contractId'> & { salt?: Uint8Array; address?: string; } & ({ wasmHash: Uint8Array | string; format?: "hex" | "base64"; externalRef?: never; } | { externalRef: ExternalExecutableRef; wasmHash?: never; format?: never; })): Promise<AssembledTransaction<T>> {
    return ContractClient.deploy(args, options);
  }
  public readonly fromJson = {
    get_admin : this.txFromJson<Result<string, BountyError>>,  get_bounty : this.txFromJson<Result<Bounty, BountyError>>,  link_escrow : this.txFromJson<Result<boolean, BountyError>>,  accept_admin : this.txFromJson<void>,  cancel_bounty : this.txFromJson<Result<boolean, BountyError>>,  create_bounty : this.txFromJson<bigint>,  propose_admin : this.txFromJson<void>,  cancel_upgrade : this.txFromJson<void>,  complete_bounty : this.txFromJson<Result<boolean, BountyError>>,  execute_upgrade : this.txFromJson<void>,  get_application : this.txFromJson<Result<BountyApplication, BountyError>>,  propose_upgrade : this.txFromJson<bigint>,  apply_for_bounty : this.txFromJson<bigint>,  get_applications : this.txFromJson<Array<BountyApplication>>,  check_joint_state : this.txFromJson<Result<boolean, BountyError>>,  get_pending_admin : this.txFromJson<string | null>,  migrate_admin_key : this.txFromJson<Result<boolean, BountyError>>,  select_freelancer : this.txFromJson<Result<boolean, BountyError>>,  submit_completion : this.txFromJson<Result<boolean, BountyError>>,  get_bounties_count : this.txFromJson<bigint>,  get_pending_upgrade : this.txFromJson<PendingUpgrade | null>,  set_escrow_contract : this.txFromJson<Result<boolean, BountyError>>,  is_qualifying_bounty : this.txFromJson<boolean>,  set_multisig_signers : this.txFromJson<Result<boolean, BountyError>>,  cancel_admin_transfer : this.txFromJson<void>,  create_and_fund_bounty : this.txFromJson<Result<bigint, BountyError>>,  get_bounties_by_status : this.txFromJson<Array<Bounty>>,  get_bounties_paginated : this.txFromJson<Array<Bounty>>,  get_multisig_threshold : this.txFromJson<bigint>,  set_multisig_threshold : this.txFromJson<Result<boolean, BountyError>>,  check_and_expire_bounty : this.txFromJson<Result<boolean, BountyError>>,  estimate_create_bounty_fee : this.txFromJson<bigint>
  };

  /** @deprecated Use fromJson instead. */
  public readonly fromJSON = this.fromJson;

}