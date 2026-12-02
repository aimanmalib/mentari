//! mentari-registry: the Native-lane vintage registry of Mentari solar certificates.
//!
//! One Mentari certificate (MTR) is one watt-hour of solar energy. It is minted on the EVM lane when a
//! meter's ML-DSA-87 signed daily reading is accepted. A *vintage* is one system's output on one UTC day.
//!
//! This contract is the registry of record for vintages. It is written to by exactly one account, its
//! `controller`: the MentariV2 contract on the EVM lane, which reaches it through the CrossVM bridge
//! (0x…0901) inside the same EVM transaction. When this contract refuses, the bridge call fails and the
//! whole EVM transaction reverts with it: the burn, the mint, everything.
//!
//! The controller is set once, either at instantiation or by one `bind` from the account that
//! instantiated it, and never changes after that. Binding later lets the registry exist (and be put on
//! the bridge allowlist by governance) before the EVM contract is deployed.
//!
//! Rules it enforces on its own, whatever the caller:
//! - the controller is bound once and never changes;
//! - only the controller writes, and nobody sends it funds;
//! - a vintage (system, day) is minted once;
//! - a retirement id is used once, and ids run 1, 2, 3, … with no gap;
//! - a vintage never has more watt-hours retired than were minted for it;
//! - amounts are above zero and the holder is a lowercase 0x EVM address.
//!
//! There is no admin and no migrate entry point, so nobody can change these rules after instantiation.

use cosmwasm_schema::{cw_serde, QueryResponses};
use cosmwasm_std::{
    entry_point, to_json_binary, Addr, Binary, Deps, DepsMut, Env, MessageInfo, Order, Response,
    StdError, StdResult,
};
use cw_storage_plus::{Bound, Item, Map};
use thiserror::Error;

/// Most entries a list query returns.
pub const MAX_LIMIT: u32 = 30;
/// Length of the controller's canonical address: an EVM contract's 20 bytes.
pub const EVM_ADDRESS_BYTES: usize = 20;

#[cw_serde]
pub struct InstantiateMsg {
    /// The only account allowed to write: the MentariV2 EVM contract's own qor1 account
    /// (its 20-byte address in bech32). `None` leaves it for one later `bind` by the instantiator.
    pub controller: Option<String>,
}

#[cw_serde]
pub enum ExecuteMsg {
    /// Sets the controller. Only the account that instantiated the registry, only once.
    Bind { controller: String },
    /// Called by MentariV2.attest after the meter's signature passed: opens vintage (system, day).
    RecordMint { system: u32, day: u32, wh: u64 },
    /// Called by MentariV2.retire after the holder's certificates were burned on the EVM lane.
    Retire {
        retirement_id: u64,
        system: u32,
        day: u32,
        wh: u64,
        holder: String,
    },
}

#[cw_serde]
#[derive(QueryResponses)]
pub enum QueryMsg {
    #[returns(ConfigResponse)]
    Config {},
    #[returns(Totals)]
    Totals {},
    #[returns(VintageResponse)]
    Vintage { system: u32, day: u32 },
    /// One system's vintages, oldest day first, at most `MAX_LIMIT`.
    #[returns(VintagesResponse)]
    Vintages {
        system: u32,
        start_after: Option<u32>,
        limit: Option<u32>,
    },
    #[returns(Retirement)]
    Retirement { id: u64 },
    /// Newest retirements first, at most `MAX_LIMIT`.
    #[returns(RetirementsResponse)]
    Latest { limit: Option<u32> },
}

#[cw_serde]
pub struct Vintage {
    pub minted: u64,
    pub retired: u64,
    pub minted_height: u64,
}

#[cw_serde]
pub struct Retirement {
    pub id: u64,
    pub system: u32,
    pub day: u32,
    pub wh: u64,
    /// EVM address (0x, lowercase) whose certificates were burned.
    pub holder: String,
    pub height: u64,
    pub time: u64,
}

#[cw_serde]
#[derive(Default)]
pub struct Totals {
    pub minted: u64,
    pub retired: u64,
    pub vintages: u64,
    pub retirements: u64,
}

#[cw_serde]
pub struct ConfigResponse {
    /// The account that instantiated the registry. Its only power is one `bind` while unbound.
    pub creator: Addr,
    pub controller: Option<Addr>,
    pub bound_height: Option<u64>,
}

#[cw_serde]
pub struct VintageResponse {
    pub system: u32,
    pub day: u32,
    pub minted: u64,
    pub retired: u64,
    pub remaining: u64,
    pub minted_height: u64,
}

#[cw_serde]
pub struct VintagesResponse {
    pub vintages: Vec<VintageResponse>,
}

#[cw_serde]
pub struct RetirementsResponse {
    pub retirements: Vec<Retirement>,
}

/// The reply data to `RecordMint`, read by nobody but kept small and fixed.
#[cw_serde]
pub struct MintReply {
    pub system: u32,
    pub day: u32,
    pub minted: u64,
}

/// The reply data to `Retire`. MentariV2 reads `id` and requires it to equal its own retirement number.
#[cw_serde]
pub struct RetireReply {
    pub id: u64,
    pub system: u32,
    pub day: u32,
    pub wh: u64,
    pub remaining: u64,
}

#[derive(Error, Debug, PartialEq)]
pub enum ContractError {
    #[error("{0}")]
    Std(#[from] StdError),
    #[error("only the controller (the MentariV2 contract) can write to the registry")]
    Unauthorized,
    #[error("only the account that instantiated the registry can bind its controller")]
    NotCreator,
    #[error("the controller is already bound and never changes")]
    AlreadyBound,
    #[error("no controller is bound yet")]
    NotBound,
    #[error("the registry accepts no funds")]
    FundsSent,
    #[error("the controller must be an EVM contract's 20-byte account")]
    BadController,
    #[error("amount must be above zero")]
    ZeroAmount,
    #[error("vintage {system}/{day} was already minted")]
    AlreadyMinted { system: u32, day: u32 },
    #[error("vintage {system}/{day} was never minted")]
    UnknownVintage { system: u32, day: u32 },
    #[error("retirement {0} was already recorded")]
    DuplicateRetirement(u64),
    #[error("retirement {got} is out of order: the next id is {next}")]
    OutOfOrder { got: u64, next: u64 },
    #[error("vintage {system}/{day} has {remaining} Wh left to retire, {wh} Wh asked")]
    VintageExhausted {
        system: u32,
        day: u32,
        remaining: u64,
        wh: u64,
    },
    #[error("holder must be a lowercase 0x EVM address")]
    BadHolder,
    #[error("total overflow")]
    Overflow,
}

const CREATOR: Item<Addr> = Item::new("creator");
const CONTROLLER: Item<Addr> = Item::new("controller");
const BOUND_HEIGHT: Item<u64> = Item::new("bound_height");
const TOTALS: Item<Totals> = Item::new("totals");
const VINTAGES: Map<(u32, u32), Vintage> = Map::new("vintages");
const RETIREMENTS: Map<u64, Retirement> = Map::new("retirements");

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn instantiate(
    mut deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: InstantiateMsg,
) -> Result<Response, ContractError> {
    if !info.funds.is_empty() {
        return Err(ContractError::FundsSent);
    }
    CREATOR.save(deps.storage, &info.sender)?;
    TOTALS.save(deps.storage, &Totals::default())?;
    let res = Response::new()
        .add_attribute("action", "instantiate")
        .add_attribute("creator", info.sender.as_str());
    match msg.controller {
        Some(c) => Ok(res.add_attribute("controller", bind(deps.branch(), &env, &c)?)),
        None => Ok(res),
    }
}

/// Validates and stores the controller: a 20-byte account, set at most once.
fn bind(deps: DepsMut, env: &Env, controller: &str) -> Result<Addr, ContractError> {
    if CONTROLLER.exists(deps.storage) {
        return Err(ContractError::AlreadyBound);
    }
    let controller = deps.api.addr_validate(controller)?;
    if deps.api.addr_canonicalize(controller.as_str())?.len() != EVM_ADDRESS_BYTES {
        return Err(ContractError::BadController);
    }
    CONTROLLER.save(deps.storage, &controller)?;
    BOUND_HEIGHT.save(deps.storage, &env.block.height)?;
    Ok(controller)
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn execute(
    deps: DepsMut,
    env: Env,
    info: MessageInfo,
    msg: ExecuteMsg,
) -> Result<Response, ContractError> {
    if !info.funds.is_empty() {
        return Err(ContractError::FundsSent);
    }
    if let ExecuteMsg::Bind { controller } = msg {
        if info.sender != CREATOR.load(deps.storage)? {
            return Err(ContractError::NotCreator);
        }
        let bound = bind(deps, &env, &controller)?;
        return Ok(Response::new()
            .add_attribute("action", "bind")
            .add_attribute("controller", bound));
    }
    let controller = CONTROLLER
        .may_load(deps.storage)?
        .ok_or(ContractError::NotBound)?;
    if info.sender != controller {
        return Err(ContractError::Unauthorized);
    }
    match msg {
        ExecuteMsg::Bind { .. } => Err(ContractError::AlreadyBound),
        ExecuteMsg::RecordMint { system, day, wh } => record_mint(deps, env, system, day, wh),
        ExecuteMsg::Retire {
            retirement_id,
            system,
            day,
            wh,
            holder,
        } => retire(deps, env, retirement_id, system, day, wh, holder),
    }
}

fn record_mint(
    deps: DepsMut,
    env: Env,
    system: u32,
    day: u32,
    wh: u64,
) -> Result<Response, ContractError> {
    if wh == 0 {
        return Err(ContractError::ZeroAmount);
    }
    if VINTAGES.has(deps.storage, (system, day)) {
        return Err(ContractError::AlreadyMinted { system, day });
    }
    let mut totals = TOTALS.load(deps.storage)?;
    totals.minted = totals
        .minted
        .checked_add(wh)
        .ok_or(ContractError::Overflow)?;
    totals.vintages += 1;
    VINTAGES.save(
        deps.storage,
        (system, day),
        &Vintage {
            minted: wh,
            retired: 0,
            minted_height: env.block.height,
        },
    )?;
    TOTALS.save(deps.storage, &totals)?;
    Ok(Response::new()
        .add_attribute("action", "record_mint")
        .add_attribute("vintage", format!("{system}/{day}"))
        .add_attribute("wh", wh.to_string())
        .set_data(to_json_binary(&MintReply {
            system,
            day,
            minted: wh,
        })?))
}

fn retire(
    deps: DepsMut,
    env: Env,
    id: u64,
    system: u32,
    day: u32,
    wh: u64,
    holder: String,
) -> Result<Response, ContractError> {
    if wh == 0 {
        return Err(ContractError::ZeroAmount);
    }
    if !is_evm_address(&holder) {
        return Err(ContractError::BadHolder);
    }
    if RETIREMENTS.has(deps.storage, id) {
        return Err(ContractError::DuplicateRetirement(id));
    }
    let mut totals = TOTALS.load(deps.storage)?;
    let next = totals.retirements + 1;
    if id != next {
        return Err(ContractError::OutOfOrder { got: id, next });
    }
    let mut vintage = VINTAGES
        .may_load(deps.storage, (system, day))?
        .ok_or(ContractError::UnknownVintage { system, day })?;
    let remaining = vintage.minted - vintage.retired;
    if wh > remaining {
        return Err(ContractError::VintageExhausted {
            system,
            day,
            remaining,
            wh,
        });
    }
    vintage.retired += wh;
    totals.retired = totals
        .retired
        .checked_add(wh)
        .ok_or(ContractError::Overflow)?;
    totals.retirements = next;
    VINTAGES.save(deps.storage, (system, day), &vintage)?;
    TOTALS.save(deps.storage, &totals)?;
    let record = Retirement {
        id,
        system,
        day,
        wh,
        holder,
        height: env.block.height,
        time: env.block.time.seconds(),
    };
    RETIREMENTS.save(deps.storage, id, &record)?;
    let left = remaining - wh;
    Ok(Response::new()
        .add_attribute("action", "retire")
        .add_attribute("id", id.to_string())
        .add_attribute("vintage", format!("{system}/{day}"))
        .add_attribute("wh", wh.to_string())
        .add_attribute("holder", record.holder)
        .add_attribute("remaining", left.to_string())
        .set_data(to_json_binary(&RetireReply {
            id,
            system,
            day,
            wh,
            remaining: left,
        })?))
}

/// "0x" followed by exactly 40 lowercase hex digits: the form MentariV2 writes.
pub fn is_evm_address(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 42
        && b[0] == b'0'
        && b[1] == b'x'
        && b[2..]
            .iter()
            .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(c))
}

#[cfg_attr(not(feature = "library"), entry_point)]
pub fn query(deps: Deps, _env: Env, msg: QueryMsg) -> StdResult<Binary> {
    match msg {
        QueryMsg::Config {} => to_json_binary(&ConfigResponse {
            creator: CREATOR.load(deps.storage)?,
            controller: CONTROLLER.may_load(deps.storage)?,
            bound_height: BOUND_HEIGHT.may_load(deps.storage)?,
        }),
        QueryMsg::Totals {} => to_json_binary(&TOTALS.load(deps.storage)?),
        QueryMsg::Vintage { system, day } => {
            let v = VINTAGES
                .may_load(deps.storage, (system, day))?
                .ok_or_else(|| StdError::not_found(format!("vintage {system}/{day}")))?;
            to_json_binary(&vintage_response(system, day, v))
        }
        QueryMsg::Vintages {
            system,
            start_after,
            limit,
        } => {
            let limit = limit.unwrap_or(MAX_LIMIT).min(MAX_LIMIT) as usize;
            let vintages = VINTAGES
                .prefix(system)
                .range(
                    deps.storage,
                    start_after.map(Bound::exclusive),
                    None,
                    Order::Ascending,
                )
                .take(limit)
                .map(|item| item.map(|(day, v)| vintage_response(system, day, v)))
                .collect::<StdResult<Vec<_>>>()?;
            to_json_binary(&VintagesResponse { vintages })
        }
        QueryMsg::Retirement { id } => to_json_binary(
            &RETIREMENTS
                .may_load(deps.storage, id)?
                .ok_or_else(|| StdError::not_found(format!("retirement {id}")))?,
        ),
        QueryMsg::Latest { limit } => {
            let limit = limit.unwrap_or(MAX_LIMIT).min(MAX_LIMIT) as usize;
            let retirements = RETIREMENTS
                .range(deps.storage, None, None, Order::Descending)
                .take(limit)
                .map(|item| item.map(|(_, r)| r))
                .collect::<StdResult<Vec<_>>>()?;
            to_json_binary(&RetirementsResponse { retirements })
        }
    }
}

fn vintage_response(system: u32, day: u32, v: Vintage) -> VintageResponse {
    VintageResponse {
        system,
        day,
        minted: v.minted,
        retired: v.retired,
        remaining: v.minted - v.retired,
        minted_height: v.minted_height,
    }
}

#[cfg(test)]
mod tests;
