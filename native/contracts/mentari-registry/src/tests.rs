//! Unit, wire-format and invariant tests for mentari-registry.
//!
//! The wire tests pin the exact JSON that MentariV2 sends and reads, so the two lanes cannot drift apart.

use super::*;
use cosmwasm_std::testing::{message_info, mock_env, MockApi, MockQuerier, MockStorage};
use cosmwasm_std::{coins, from_json, Api, CanonicalAddr, OwnedDeps};
use std::collections::HashMap;
use std::marker::PhantomData;

type Deps_ = OwnedDeps<MockStorage, MockApi, MockQuerier>;

const HOLDER: &str = "0x859ba2e40f7e892e53ce25ae67b79f3a8af7f2b3";

fn chain() -> Deps_ {
    OwnedDeps {
        storage: MockStorage::default(),
        api: MockApi::default().with_prefix("qor"),
        querier: MockQuerier::default(),
        custom_query_type: PhantomData,
    }
}

/// The qor1 account of a 20-byte EVM address, as the bridge presents MentariV2.
fn evm_account(deps: &Deps_, byte: u8) -> Addr {
    let human = deps
        .api
        .addr_humanize(&CanonicalAddr::from(vec![byte; 20]))
        .unwrap();
    Addr::unchecked(human.to_string())
}

fn setup() -> (Deps_, Addr) {
    let mut deps = chain();
    let controller = evm_account(&deps, 0xf5);
    let creator = deps.api.addr_make("creator");
    instantiate(
        deps.as_mut(),
        mock_env(),
        message_info(&creator, &[]),
        InstantiateMsg {
            controller: Some(controller.to_string()),
        },
    )
    .unwrap();
    (deps, controller)
}

fn run(deps: &mut Deps_, sender: &Addr, msg: ExecuteMsg) -> Result<Response, ContractError> {
    execute(deps.as_mut(), mock_env(), message_info(sender, &[]), msg)
}

fn mint(
    deps: &mut Deps_,
    c: &Addr,
    system: u32,
    day: u32,
    wh: u64,
) -> Result<Response, ContractError> {
    run(deps, c, ExecuteMsg::RecordMint { system, day, wh })
}

fn retire_msg(id: u64, system: u32, day: u32, wh: u64) -> ExecuteMsg {
    ExecuteMsg::Retire {
        retirement_id: id,
        system,
        day,
        wh,
        holder: HOLDER.to_string(),
    }
}

fn q<T: cosmwasm_schema::serde::de::DeserializeOwned>(deps: &Deps_, msg: QueryMsg) -> T {
    from_json(query(deps.as_ref(), mock_env(), msg).unwrap()).unwrap()
}

#[test]
fn instantiate_keeps_the_controller_and_zero_totals() {
    let (deps, controller) = setup();
    let cfg: ConfigResponse = q(&deps, QueryMsg::Config {});
    assert_eq!(cfg.controller, Some(controller));
    assert_eq!(cfg.bound_height, Some(mock_env().block.height));
    let t: Totals = q(&deps, QueryMsg::Totals {});
    assert_eq!(t, Totals::default());
}

#[test]
fn instantiate_refuses_a_32_byte_controller_and_funds() {
    let mut deps = chain();
    let creator = deps.api.addr_make("creator");
    let wasm_contract = deps.api.addr_make("some-contract"); // 32 bytes, not an EVM account
    let err = instantiate(
        deps.as_mut(),
        mock_env(),
        message_info(&creator, &[]),
        InstantiateMsg {
            controller: Some(wasm_contract.to_string()),
        },
    )
    .unwrap_err();
    assert_eq!(err, ContractError::BadController);

    let controller = evm_account(&deps, 0xf5);
    let err = instantiate(
        deps.as_mut(),
        mock_env(),
        message_info(&creator, &coins(1, "uqor")),
        InstantiateMsg {
            controller: Some(controller.to_string()),
        },
    )
    .unwrap_err();
    assert_eq!(err, ContractError::FundsSent);
}

#[test]
fn only_the_controller_writes() {
    let (mut deps, c) = setup();
    let stranger = evm_account(&deps, 0x11);
    assert_eq!(
        mint(&mut deps, &stranger, 1, 20424, 5000).unwrap_err(),
        ContractError::Unauthorized
    );
    mint(&mut deps, &c, 1, 20424, 5000).unwrap();
    assert_eq!(
        run(&mut deps, &stranger, retire_msg(1, 1, 20424, 1)).unwrap_err(),
        ContractError::Unauthorized
    );
}

#[test]
fn the_controller_cannot_send_funds() {
    let (mut deps, c) = setup();
    let err = execute(
        deps.as_mut(),
        mock_env(),
        message_info(&c, &coins(5, "uqor")),
        ExecuteMsg::RecordMint {
            system: 1,
            day: 1,
            wh: 1,
        },
    )
    .unwrap_err();
    assert_eq!(err, ContractError::FundsSent);
}

#[test]
fn a_vintage_is_minted_once() {
    let (mut deps, c) = setup();
    mint(&mut deps, &c, 1, 20424, 5000).unwrap();
    assert_eq!(
        mint(&mut deps, &c, 1, 20424, 1).unwrap_err(),
        ContractError::AlreadyMinted {
            system: 1,
            day: 20424
        }
    );
    // Another day or another system is a different vintage.
    mint(&mut deps, &c, 1, 20425, 10).unwrap();
    mint(&mut deps, &c, 2, 20424, 20).unwrap();
    assert_eq!(
        mint(&mut deps, &c, 3, 20424, 0).unwrap_err(),
        ContractError::ZeroAmount
    );
    let t: Totals = q(&deps, QueryMsg::Totals {});
    assert_eq!((t.minted, t.vintages), (5030, 3));
}

#[test]
fn retire_replies_with_the_id_and_what_is_left() {
    let (mut deps, c) = setup();
    mint(&mut deps, &c, 1, 20424, 5000).unwrap();
    let res = run(&mut deps, &c, retire_msg(1, 1, 20424, 1200)).unwrap();
    let reply: RetireReply = from_json(res.data.unwrap()).unwrap();
    assert_eq!(
        reply,
        RetireReply {
            id: 1,
            system: 1,
            day: 20424,
            wh: 1200,
            remaining: 3800
        }
    );
    let v: VintageResponse = q(
        &deps,
        QueryMsg::Vintage {
            system: 1,
            day: 20424,
        },
    );
    assert_eq!((v.minted, v.retired, v.remaining), (5000, 1200, 3800));
    let r: Retirement = q(&deps, QueryMsg::Retirement { id: 1 });
    assert_eq!(
        (r.wh, r.holder.as_str(), r.system, r.day),
        (1200, HOLDER, 1, 20424)
    );
}

#[test]
fn a_vintage_never_retires_more_than_was_minted() {
    let (mut deps, c) = setup();
    mint(&mut deps, &c, 1, 20424, 500).unwrap();
    run(&mut deps, &c, retire_msg(1, 1, 20424, 300)).unwrap();
    assert_eq!(
        run(&mut deps, &c, retire_msg(2, 1, 20424, 201)).unwrap_err(),
        ContractError::VintageExhausted {
            system: 1,
            day: 20424,
            remaining: 200,
            wh: 201
        }
    );
    // The refusal changed nothing: id 2 is still free and exactly 200 Wh can go.
    run(&mut deps, &c, retire_msg(2, 1, 20424, 200)).unwrap();
    assert_eq!(
        run(&mut deps, &c, retire_msg(3, 1, 20424, 1)).unwrap_err(),
        ContractError::VintageExhausted {
            system: 1,
            day: 20424,
            remaining: 0,
            wh: 1
        }
    );
}

#[test]
fn retirement_ids_are_used_once_and_in_order() {
    let (mut deps, c) = setup();
    mint(&mut deps, &c, 1, 20424, 5000).unwrap();
    run(&mut deps, &c, retire_msg(1, 1, 20424, 10)).unwrap();
    assert_eq!(
        run(&mut deps, &c, retire_msg(1, 1, 20424, 10)).unwrap_err(),
        ContractError::DuplicateRetirement(1)
    );
    assert_eq!(
        run(&mut deps, &c, retire_msg(3, 1, 20424, 10)).unwrap_err(),
        ContractError::OutOfOrder { got: 3, next: 2 }
    );
    assert_eq!(
        run(&mut deps, &c, retire_msg(0, 1, 20424, 10)).unwrap_err(),
        ContractError::OutOfOrder { got: 0, next: 2 }
    );
    run(&mut deps, &c, retire_msg(2, 1, 20424, 10)).unwrap();
}

#[test]
fn retire_checks_amount_holder_and_vintage() {
    let (mut deps, c) = setup();
    mint(&mut deps, &c, 1, 20424, 5000).unwrap();
    assert_eq!(
        run(&mut deps, &c, retire_msg(1, 1, 20424, 0)).unwrap_err(),
        ContractError::ZeroAmount
    );
    assert_eq!(
        run(&mut deps, &c, retire_msg(1, 1, 20423, 1)).unwrap_err(),
        ContractError::UnknownVintage {
            system: 1,
            day: 20423
        }
    );
    for bad in [
        "",
        "0x",
        "859ba2e40f7e892e53ce25ae67b79f3a8af7f2b3",
        "0x859BA2E40F7E892E53CE25AE67B79F3A8AF7F2B3",
        "0x859ba2e40f7e892e53ce25ae67b79f3a8af7f2b",
        "0x859ba2e40f7e892e53ce25ae67b79f3a8af7f2b3a",
        "qor1xyz",
        "0x859ba2e40f7e892e53ce25ae67b79f3a8af7f2g3",
    ] {
        let msg = ExecuteMsg::Retire {
            retirement_id: 1,
            system: 1,
            day: 20424,
            wh: 1,
            holder: bad.to_string(),
        };
        assert_eq!(
            run(&mut deps, &c, msg).unwrap_err(),
            ContractError::BadHolder,
            "{bad}"
        );
    }
}

#[test]
fn wire_format_matches_what_mentari_v2_sends_and_reads() {
    let mint_json = r#"{"record_mint":{"system":1,"day":20424,"wh":5000}}"#;
    assert_eq!(
        from_json::<ExecuteMsg>(mint_json).unwrap(),
        ExecuteMsg::RecordMint {
            system: 1,
            day: 20424,
            wh: 5000
        }
    );
    let retire_json = format!(
        r#"{{"retire":{{"retirement_id":7,"system":1,"day":20424,"wh":500,"holder":"{HOLDER}"}}}}"#
    );
    assert_eq!(
        from_json::<ExecuteMsg>(retire_json.as_bytes()).unwrap(),
        retire_msg(7, 1, 20424, 500)
    );
    // A misspelt or missing field is refused, so a payload drift between the lanes fails loudly.
    assert!(from_json::<ExecuteMsg>(r#"{"record_mint":{"system":1,"day":2}}"#).is_err());
    assert!(from_json::<ExecuteMsg>(
        r#"{"retire":{"id":1,"system":1,"day":2,"wh":3,"holder":"0x"}}"#
    )
    .is_err());

    let (mut deps, c) = setup();
    let res = mint(&mut deps, &c, 1, 20424, 5000).unwrap();
    assert_eq!(
        res.data.unwrap().as_slice(),
        br#"{"system":1,"day":20424,"minted":5000}"#
    );
    let res = run(&mut deps, &c, retire_msg(1, 1, 20424, 500)).unwrap();
    assert_eq!(
        res.data.unwrap().as_slice(),
        br#"{"id":1,"system":1,"day":20424,"wh":500,"remaining":4500}"#
    );
}

#[test]
fn list_queries_page_and_cap() {
    let (mut deps, c) = setup();
    for day in 0..40u32 {
        mint(&mut deps, &c, 1, 20000 + day, 100).unwrap();
    }
    mint(&mut deps, &c, 2, 20000, 100).unwrap();
    let page: VintagesResponse = q(
        &deps,
        QueryMsg::Vintages {
            system: 1,
            start_after: None,
            limit: Some(100),
        },
    );
    assert_eq!(page.vintages.len(), MAX_LIMIT as usize);
    assert_eq!(page.vintages[0].day, 20000);
    let next: VintagesResponse = q(
        &deps,
        QueryMsg::Vintages {
            system: 1,
            start_after: Some(20029),
            limit: None,
        },
    );
    assert_eq!(next.vintages.len(), 10);
    assert!(next.vintages.iter().all(|v| v.system == 1));
    for id in 1..=3u64 {
        run(&mut deps, &c, retire_msg(id, 1, 20000, 10)).unwrap();
    }
    let latest: RetirementsResponse = q(&deps, QueryMsg::Latest { limit: Some(2) });
    assert_eq!(
        latest.retirements.iter().map(|r| r.id).collect::<Vec<_>>(),
        vec![3, 2]
    );
    assert!(query(deps.as_ref(), mock_env(), QueryMsg::Retirement { id: 9 }).is_err());
    assert!(query(
        deps.as_ref(),
        mock_env(),
        QueryMsg::Vintage { system: 9, day: 1 }
    )
    .is_err());
}

/// Thousands of random operations, honest and hostile. After each one: no vintage has more retired than
/// minted, the totals equal the sums, and retirement ids are exactly 1..=n.
#[test]
fn invariants_hold_under_random_operations() {
    let (mut deps, c) = setup();
    let stranger = evm_account(&deps, 0x22);
    let mut seed: u64 = 0x9e37_79b9_7f4a_7c15;
    let mut rnd = |m: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % m
    };
    let mut model: HashMap<(u32, u32), (u64, u64)> = HashMap::new();
    let mut ids = 0u64;
    for _ in 0..4000 {
        let system = rnd(3) as u32 + 1;
        let day = 20400 + rnd(12) as u32;
        let sender = if rnd(10) == 0 { &stranger } else { &c };
        if rnd(3) == 0 {
            let wh = rnd(2000);
            let ok = mint(&mut deps, sender, system, day, wh).is_ok();
            let expect = sender == c && wh > 0 && !model.contains_key(&(system, day));
            assert_eq!(ok, expect);
            if ok {
                model.insert((system, day), (wh, 0));
            }
        } else {
            let wh = rnd(900);
            let id = match rnd(6) {
                0 => rnd(ids + 3),
                _ => ids + 1,
            };
            let ok = run(&mut deps, sender, retire_msg(id, system, day, wh)).is_ok();
            let left = model.get(&(system, day)).map(|(m, r)| m - r);
            let expect = sender == c && wh > 0 && id == ids + 1 && left.is_some_and(|l| wh <= l);
            assert_eq!(ok, expect);
            if ok {
                ids += 1;
                model.get_mut(&(system, day)).unwrap().1 += wh;
            }
        }
        let t: Totals = q(&deps, QueryMsg::Totals {});
        assert_eq!(t.retirements, ids);
        assert!(t.retired <= t.minted);
    }
    let t: Totals = q(&deps, QueryMsg::Totals {});
    assert_eq!(t.minted, model.values().map(|v| v.0).sum::<u64>());
    assert_eq!(t.retired, model.values().map(|v| v.1).sum::<u64>());
    for ((system, day), (m, r)) in &model {
        let v: VintageResponse = q(
            &deps,
            QueryMsg::Vintage {
                system: *system,
                day: *day,
            },
        );
        assert_eq!((v.minted, v.retired), (*m, *r));
        assert!(v.retired <= v.minted);
    }
    for id in 1..=ids {
        let _: Retirement = q(&deps, QueryMsg::Retirement { id });
    }
    assert!(
        ids > 50,
        "the random walk should retire often enough to mean something ({ids})"
    );
}

/// Instantiated unbound: nothing can be written until the creator binds, once, to a 20-byte account.
#[test]
fn bind_once_by_the_creator() {
    let mut deps = chain();
    let creator = deps.api.addr_make("creator");
    let stranger = deps.api.addr_make("stranger");
    let controller = evm_account(&deps, 0xf5);
    instantiate(
        deps.as_mut(),
        mock_env(),
        message_info(&creator, &[]),
        InstantiateMsg { controller: None },
    )
    .unwrap();
    let cfg: ConfigResponse = q(&deps, QueryMsg::Config {});
    assert_eq!(
        (cfg.creator.clone(), cfg.controller, cfg.bound_height),
        (creator.clone(), None, None)
    );

    // Unbound: every write is refused, including from the creator.
    assert_eq!(
        mint(&mut deps, &controller, 1, 2, 3).unwrap_err(),
        ContractError::NotBound
    );
    assert_eq!(
        mint(&mut deps, &creator, 1, 2, 3).unwrap_err(),
        ContractError::NotBound
    );

    let bind_to = |c: &Addr| ExecuteMsg::Bind {
        controller: c.to_string(),
    };
    assert_eq!(
        run(&mut deps, &stranger, bind_to(&controller)).unwrap_err(),
        ContractError::NotCreator
    );
    let wide = deps.api.addr_make("wasm-contract");
    assert_eq!(
        run(&mut deps, &creator, bind_to(&wide)).unwrap_err(),
        ContractError::BadController
    );
    assert!(run(
        &mut deps,
        &creator,
        ExecuteMsg::Bind {
            controller: "qor1nope".into()
        }
    )
    .is_err());
    run(&mut deps, &creator, bind_to(&controller)).unwrap();
    let cfg: ConfigResponse = q(&deps, QueryMsg::Config {});
    assert_eq!(cfg.controller, Some(controller.clone()));

    // Bound: never again, not even by the creator or the controller itself.
    let other = evm_account(&deps, 0x33);
    assert_eq!(
        run(&mut deps, &creator, bind_to(&other)).unwrap_err(),
        ContractError::AlreadyBound
    );
    assert_eq!(
        run(&mut deps, &controller, bind_to(&other)).unwrap_err(),
        ContractError::NotCreator
    );
    assert_eq!(
        mint(&mut deps, &creator, 1, 2, 3).unwrap_err(),
        ContractError::Unauthorized
    );
    mint(&mut deps, &controller, 1, 2, 3).unwrap();
}

#[test]
fn instantiate_with_a_controller_cannot_be_rebound() {
    let (mut deps, controller) = setup();
    let creator = deps.api.addr_make("creator");
    let other = evm_account(&deps, 0x44);
    let msg = ExecuteMsg::Bind {
        controller: other.to_string(),
    };
    assert_eq!(
        run(&mut deps, &creator, msg).unwrap_err(),
        ContractError::AlreadyBound
    );
    let cfg: ConfigResponse = q(&deps, QueryMsg::Config {});
    assert_eq!(cfg.controller, Some(controller));
}
