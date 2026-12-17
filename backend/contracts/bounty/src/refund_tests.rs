//! Cancellation, expiry and refund paths (#1950), run against a real token and
//! a minimal escrow that holds funds, so refunds are checked by balance.

use super::*;
use soroban_sdk::testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke};
use soroban_sdk::{contract, contractimpl, token, IntoVal};

const BUDGET: i128 = 5_000;
const DEADLINE: u64 = 100;

/// Escrow stand-in: holds the deposit and refunds it once.
#[contract]
struct MockEscrow;

#[contractimpl]
impl MockEscrow {
    pub fn deposit(env: Env, bounty_id: u64, payer: Address, _payee: Address, amount: i128, token: Address, _rc: ReleaseCondition) -> u64 {
        token::Client::new(&env, &token).transfer(&payer, &env.current_contract_address(), &amount);
        env.storage().instance().set(&bounty_id, &(payer, token, amount, EscrowStatus::Active));
        bounty_id
    }
    pub fn bind_bounty(_env: Env, _bc: Address, _bounty_id: u64, _escrow_id: u64, _creator: Address) -> bool {
        true
    }
    pub fn refund_for_bounty(env: Env, _bc: Address, bounty_id: u64) -> bool {
        let (payer, token, amount, status): (Address, Address, i128, EscrowStatus) = env.storage().instance().get(&bounty_id).unwrap();
        assert_eq!(status, EscrowStatus::Active, "escrow already settled");
        token::Client::new(&env, &token).transfer(&env.current_contract_address(), &payer, &amount);
        env.storage().instance().set(&bounty_id, &(payer, token, amount, EscrowStatus::Refunded));
        true
    }
    pub fn get_escrow_status(env: Env, escrow_id: u64) -> EscrowStatus {
        let (_, _, _, status): (Address, Address, i128, EscrowStatus) = env.storage().instance().get(&escrow_id).unwrap();
        status
    }
}

struct Setup {
    env: Env,
    bounty: BountyContractClient<'static>,
    escrow: Address,
    token: token::Client<'static>,
    creator: Address,
    id: u64,
}

fn funded_bounty() -> Setup {
    let env = Env::default();
    env.mock_all_auths_allowing_non_root_auth();
    let admin = Address::generate(&env);
    let bounty = BountyContractClient::new(&env, &env.register(BountyContract, (admin.clone(),)));
    let escrow = env.register(MockEscrow, ());
    bounty.set_escrow_contract(&admin, &escrow);

    let token_id = env.register_stellar_asset_contract_v2(Address::generate(&env)).address();
    let creator = Address::generate(&env);
    token::StellarAssetClient::new(&env, &token_id).mint(&creator, &BUDGET);
    let id = bounty.create_and_fund_bounty(
        &creator,
        &String::from_str(&env, "t"),
        &String::from_str(&env, "d"),
        &BUDGET,
        &token_id,
        &DEADLINE,
    );
    let token = token::Client::new(&env, &token_id);
    assert_eq!(token.balance(&creator), 0);
    assert_eq!(token.balance(&escrow), BUDGET);
    Setup { env, bounty, escrow, token, creator, id }
}

fn assign(s: &Setup) {
    let freelancer = Address::generate(&s.env);
    let app = s.bounty.apply_for_bounty(&s.id, &freelancer, &String::from_str(&s.env, "p"), &BUDGET, &7u64);
    s.bounty.select_freelancer(&s.id, &app);
}

fn assert_locked(s: &Setup) {
    assert_eq!(s.token.balance(&s.creator), 0);
    assert_eq!(s.token.balance(&s.escrow), BUDGET);
}

#[test]
fn cancel_before_assignment_refunds_exact_budget() {
    let s = funded_bounty();
    assert!(s.bounty.cancel_bounty(&s.id));
    assert_eq!(s.token.balance(&s.creator), BUDGET);
    assert_eq!(s.token.balance(&s.escrow), 0);
    assert_eq!(s.bounty.get_bounty(&s.id).status, BountyStatus::Cancelled);
    assert!(s.bounty.check_joint_state(&s.id));
}

#[test]
fn cancel_after_assignment_is_rejected_and_funds_stay_locked() {
    let s = funded_bounty();
    assign(&s);
    assert_eq!(s.bounty.try_cancel_bounty(&s.id), Err(Ok(BountyError::InvalidStatus)));
    assert_eq!(s.bounty.get_bounty(&s.id).status, BountyStatus::InProgress);
    assert_locked(&s);
}

#[test]
fn cancel_by_non_creator_is_rejected() {
    let s = funded_bounty();
    let stranger = Address::generate(&s.env);
    let res = s
        .bounty
        .mock_auths(&[MockAuth {
            address: &stranger,
            invoke: &MockAuthInvoke {
                contract: &s.bounty.address,
                fn_name: "cancel_bounty",
                args: (s.id,).into_val(&s.env),
                sub_invokes: &[],
            },
        }])
        .try_cancel_bounty(&s.id);
    assert!(res.is_err());
    assert_eq!(s.bounty.get_bounty(&s.id).status, BountyStatus::Open);
    assert_locked(&s);
}

#[test]
fn cancel_twice_does_not_refund_twice() {
    let s = funded_bounty();
    s.bounty.cancel_bounty(&s.id);
    assert_eq!(s.bounty.try_cancel_bounty(&s.id), Err(Ok(BountyError::InvalidStatus)));
    assert_eq!(s.token.balance(&s.creator), BUDGET);
}

#[test]
fn expiry_after_deadline_refunds_exact_budget() {
    let s = funded_bounty();
    s.env.ledger().set_timestamp(DEADLINE + 1);
    assert!(s.bounty.check_and_expire_bounty(&s.id, &s.escrow));
    assert_eq!(s.token.balance(&s.creator), BUDGET);
    assert_eq!(s.token.balance(&s.escrow), 0);
    assert_eq!(s.bounty.get_bounty(&s.id).status, BountyStatus::Cancelled);
}

#[test]
fn expiry_at_or_before_deadline_is_rejected() {
    let s = funded_bounty();
    s.env.ledger().set_timestamp(DEADLINE);
    assert_eq!(
        s.bounty.try_check_and_expire_bounty(&s.id, &s.escrow),
        Err(Ok(BountyError::DeadlineNotPassed))
    );
    assert_locked(&s);
}

#[test]
fn expiry_of_assigned_or_cancelled_bounty_is_rejected() {
    let s = funded_bounty();
    assign(&s);
    s.env.ledger().set_timestamp(DEADLINE + 1);
    assert_eq!(
        s.bounty.try_check_and_expire_bounty(&s.id, &s.escrow),
        Err(Ok(BountyError::AlreadyProcessed))
    );
    assert_locked(&s);

    let s = funded_bounty();
    s.bounty.cancel_bounty(&s.id);
    s.env.ledger().set_timestamp(DEADLINE + 1);
    assert_eq!(
        s.bounty.try_check_and_expire_bounty(&s.id, &s.escrow),
        Err(Ok(BountyError::AlreadyProcessed))
    );
    assert_eq!(s.token.balance(&s.creator), BUDGET);
}

#[test]
fn cancel_unfunded_bounty_needs_no_escrow() {
    let env = Env::default();
    env.mock_all_auths();
    let bounty = BountyContractClient::new(&env, &env.register(BountyContract, (Address::generate(&env),)));
    let creator = Address::generate(&env);
    let id = bounty.create_bounty(&creator, &String::from_str(&env, "t"), &String::from_str(&env, "d"), &BUDGET, &DEADLINE);
    assert!(bounty.cancel_bounty(&id));
    assert_eq!(bounty.get_bounty(&id).status, BountyStatus::Cancelled);
}
