#![no_std]
//! Spike: on-chain payment receipt. One (payer, key) can be paid exactly once.
use soroban_sdk::{contract, contracterror, contractimpl, contracttype, token, Address, BytesN, Env};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    AlreadyPaid = 1,
    BadAmount = 2,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Receipt(Address, BytesN<32>),
}

#[contracttype]
#[derive(Clone)]
pub struct Receipt {
    pub token: Address,
    pub to: Address,
    pub amount: i128,
    pub ledger: u32,
}

const TTL_THRESHOLD: u32 = 17_280; // ~1 day of ledgers
const TTL_EXTEND: u32 = 535_680; // ~31 days of ledgers

#[contract]
pub struct ReceiptContract;

#[contractimpl]
impl ReceiptContract {
    /// Transfers `amount` of `token` from `payer` to `to` and records the receipt in the same call.
    /// A second call with the same (payer, key) fails with AlreadyPaid and moves no money.
    pub fn pay(
        env: Env,
        payer: Address,
        token: Address,
        to: Address,
        amount: i128,
        key: BytesN<32>,
    ) -> Result<(), Error> {
        payer.require_auth();
        if amount <= 0 {
            return Err(Error::BadAmount);
        }
        let k = DataKey::Receipt(payer.clone(), key);
        if env.storage().persistent().has(&k) {
            return Err(Error::AlreadyPaid);
        }
        token::TokenClient::new(&env, &token).transfer(&payer, &to, &amount);
        let r = Receipt { token, to, amount, ledger: env.ledger().sequence() };
        env.storage().persistent().set(&k, &r);
        env.storage().persistent().extend_ttl(&k, TTL_THRESHOLD, TTL_EXTEND);
        Ok(())
    }

    pub fn receipt(env: Env, payer: Address, key: BytesN<32>) -> Option<Receipt> {
        env.storage().persistent().get(&DataKey::Receipt(payer, key))
    }
}

#[cfg(test)]
mod test;
