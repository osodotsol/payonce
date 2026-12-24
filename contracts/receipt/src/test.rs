#![cfg(test)]

use super::*;
use soroban_sdk::testutils::Address as _;
use soroban_sdk::token::{StellarAssetClient, TokenClient};
use soroban_sdk::{Address, BytesN, Env};

struct Setup<'a> {
    env: Env,
    client: ReceiptContractClient<'a>,
    token: TokenClient<'a>,
    payer: Address,
    payee: Address,
}

fn key(env: &Env, seed: u8) -> BytesN<32> {
    let mut bytes = [0u8; 32];
    bytes[0] = seed;
    BytesN::from_array(env, &bytes)
}

fn setup<'a>() -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(ReceiptContract, ());
    let client = ReceiptContractClient::new(&env, &contract_id);

    let token_admin = Address::generate(&env);
    let token_addr = env.register_stellar_asset_contract_v2(token_admin).address();
    let token = TokenClient::new(&env, &token_addr);

    let payer = Address::generate(&env);
    let payee = Address::generate(&env);
    StellarAssetClient::new(&env, &token_addr).mint(&payer, &100_000_000);

    Setup { env, client, token, payer, payee }
}

const AMOUNT: i128 = 10_000_000;

#[test]
fn pays_once_per_key() {
    let s = setup();
    let k = key(&s.env, 1);
    s.client.pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k);
    assert_eq!(s.token.balance(&s.payee), AMOUNT);
    assert_eq!(s.token.balance(&s.payer), 90_000_000);
}

#[test]
fn second_pay_returns_already_paid_and_moves_no_money() {
    let s = setup();
    let k = key(&s.env, 2);
    s.client.pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k);
    let res = s.client.try_pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k);
    assert_eq!(res, Err(Ok(Error::AlreadyPaid)));
    assert_eq!(s.token.balance(&s.payee), AMOUNT);
    assert_eq!(s.token.balance(&s.payer), 90_000_000);
}

#[test]
fn bad_amount_zero_and_negative() {
    let s = setup();
    let k = key(&s.env, 3);
    assert_eq!(
        s.client.try_pay(&s.payer, &s.token.address, &s.payee, &0, &k),
        Err(Ok(Error::BadAmount))
    );
    assert_eq!(
        s.client.try_pay(&s.payer, &s.token.address, &s.payee, &-1, &k),
        Err(Ok(Error::BadAmount))
    );
    assert_eq!(s.token.balance(&s.payee), 0);
    assert_eq!(s.token.balance(&s.payer), 100_000_000);
    assert!(s.client.receipt(&s.payer, &k).is_none());
}

#[test]
fn pay_without_payers_auth_fails() {
    let s = setup();
    // Drop the mocked auth: the payer has not authorised this invocation.
    s.env.mock_auths(&[]);
    let k = key(&s.env, 4);
    let res = s.client.try_pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k);
    assert!(res.is_err(), "pay must fail without the payer's auth");
    assert_eq!(s.token.balance(&s.payee), 0);
    assert!(s.client.receipt(&s.payer, &k).is_none());
}

#[test]
fn pay_requires_the_payer_in_the_auth_list() {
    let s = setup();
    let k = key(&s.env, 5);
    s.client.pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k);
    let auths = s.env.auths();
    assert!(auths.iter().any(|(addr, _)| addr == &s.payer));
}

#[test]
fn same_key_under_different_payer_is_independent() {
    let s = setup();
    let payer2 = Address::generate(&s.env);
    StellarAssetClient::new(&s.env, &s.token.address).mint(&payer2, &AMOUNT);
    let k = key(&s.env, 6);

    s.client.pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k);
    s.client.pay(&payer2, &s.token.address, &s.payee, &AMOUNT, &k);

    assert_eq!(s.token.balance(&s.payee), 2 * AMOUNT);
    let r1 = s.client.receipt(&s.payer, &k).unwrap();
    let r2 = s.client.receipt(&payer2, &k).unwrap();
    assert_eq!(r1.amount, AMOUNT);
    assert_eq!(r2.amount, AMOUNT);
}

#[test]
fn different_keys_under_same_payer_are_both_paid() {
    let s = setup();
    let k1 = key(&s.env, 7);
    let k2 = key(&s.env, 8);
    s.client.pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k1);
    s.client.pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k2);
    assert_eq!(s.token.balance(&s.payee), 2 * AMOUNT);
    assert_eq!(s.token.balance(&s.payer), 80_000_000);
}

#[test]
fn receipt_returns_token_to_amount_and_ledger() {
    let s = setup();
    let k = key(&s.env, 9);
    assert!(s.client.receipt(&s.payer, &k).is_none());
    s.client.pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k);
    let r = s.client.receipt(&s.payer, &k).unwrap();
    assert_eq!(r.token, s.token.address);
    assert_eq!(r.to, s.payee);
    assert_eq!(r.amount, AMOUNT);
    assert_eq!(r.ledger, s.env.ledger().sequence());
}

#[test]
fn receipt_tells_tokens_apart_and_a_key_is_paid_in_one_token_only() {
    let s = setup();
    let other_addr = s.env.register_stellar_asset_contract_v2(Address::generate(&s.env)).address();
    let other = TokenClient::new(&s.env, &other_addr);
    StellarAssetClient::new(&s.env, &other_addr).mint(&s.payer, &AMOUNT);
    let k1 = key(&s.env, 10);
    let k2 = key(&s.env, 11);

    s.client.pay(&s.payer, &s.token.address, &s.payee, &AMOUNT, &k1);
    // Same payer, recipient, amount and key, but another token: still refused.
    assert_eq!(
        s.client.try_pay(&s.payer, &other_addr, &s.payee, &AMOUNT, &k1),
        Err(Ok(Error::AlreadyPaid))
    );
    assert_eq!(other.balance(&s.payee), 0);
    assert_eq!(s.client.receipt(&s.payer, &k1).unwrap().token, s.token.address);

    s.client.pay(&s.payer, &other_addr, &s.payee, &AMOUNT, &k2);
    assert_eq!(s.client.receipt(&s.payer, &k2).unwrap().token, other_addr);
}
