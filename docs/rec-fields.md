# Mentari's certificate fields next to a real REC registry

Mentari is a testnet demo with simulated meters. This page lines its fields up with the fields of the I-REC(E)
standard, the registry Malaysia's green attribute system uses, so a reader can see what maps, what is missing and what
differs. Every row on the right comes from a source I read on 2 December 2026, quoted below.

## Sources

1. **I-REC(E) Standard Single Trade Agreement**, RECS Energy Certificate Association and DLA Piper,
   <https://www.trackingstandard.org/wp-content/uploads/I-RECE-Standard-STA-1.pdf>. The Annex ("I-REC(E) and Transfer
   Details", page 19) has the columns: Production Period · Country of Production · Production device details (if any) ·
   Issuer · Country of Delivery · Technology · Delivery Date · Quantity (MWh) · I-REC(E) Price · Contract Price ·
   Additional details. Clause 5.1: "one (1) I-REC(E) equals one (1) MWh". Clause 6.3: a redemption needs "the identity of
   the beneficiary/ies of the redeemed I-REC(E)s and the Redemption purpose (if any)", and the registry operator issues a
   Redemption Statement.
2. **I-REC(E) product code page**, <https://www.trackingstandard.org/product-code/electricity/>: an I-REC(E) "conveys
   information about the production of a unit of renewable electricity … such as where the electricity was produced,
   the capacity of the Production Facility, and the energy source". "Issuers are responsible for the registration of
   'Registrants' (production device owners or entities acting on production device owners' behalf) and their respective
   production devices in a country or region."
3. **Malaysia Green Attribute Trading System (mGATS)** FAQ, <https://www.mgats.com.my/faq>: "mREC is a branding for all
   RECs that is redeemed by TNBX for customers in Malaysia" and "Presently, the internationally recognised registry used
   is by I-REC Standard." Its list of registered plants, <https://www.mgats.com.my/re-plants>, has the columns Facility
   Name · Capacity (MW) · State · Technology · COD.

## The mapping

| Real registry field (source) | Mentari | Where it is | Difference |
| --- | --- | --- | --- |
| Issuer (1); Issuers register production devices (2) | The registrar account, the only one that can register a system | `Mentari.registerSystem`, signed with the registrar's ML-DSA-87 key | One registrar in the demo |
| Production device details (1); capacity of the Production Facility (2); Facility Name, Capacity (2, 3) | System id and label (A, B, C), `capacityW`, the meter's key, the producer's address | `system(id)` on chain; `config/meter.json` | Capacity in W, not MW |
| Device owner, as a Registrant (2) | Sealed: the owner's name and the site address | QoreSeal envelope per system, [decision 0046](decisions/0046-sealed-site-details.md) | Encrypted to the registrar, hash on chain; invented for the demo |
| Country of Production (1); State (3); where the electricity was produced (2) | Inside the sealed site address | Same envelope | Not public in Mentari. A real deployment could publish the state and keep the street address sealed |
| Technology (1, 3); the energy source (2) | Solar, for every system | Implied by the project; no field | No technology field: Mentari only issues for solar |
| COD (3) | `firstDay`, the first day a meter may report | `system(id)` | First reporting day, not the commissioning date |
| Production Period (1) | One UTC day per reading | `attest(id, day, wh, sig)` | Daily, from a signed meter reading |
| Quantity (MWh) (1); 1 I-REC(E) = 1 MWh (1) | Wh, 1 certificate unit = 1 Wh | `balanceOf`, `retire(wh, memo)` | 1,000,000 Mentari units = 1 I-REC(E) |
| Redemption Statement (1) | A retirement and its Native receipt, written in the same transaction | `retirement(n)`, `qday-receipts` | Public on chain, not sent by fax or email |
| Beneficiary (1) | The account that retires (`holder`) | `Retired` event, receipt sender | An address, not a legal name |
| Redemption purpose (1) | The memo of `retire` | Receipt note | Free text |
| Country of Delivery, Delivery Date, prices (1) | None | — | Mentari records no sale; case J paid a fee in QOR in the same transaction as the retire, but there is no price field |

What this shows: Mentari covers the issuing and redemption fields a registry needs, keeps the personal ones sealed,
and leaves out the trading fields. It is not an I-REC registry and makes no claim to be accepted by one.
