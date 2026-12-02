<p align="center"><img src="brand/logo-512.png" width="112" height="112" alt="Mentari"></p>

<h1 align="center">Mentari</h1>

<p align="center"><a href="https://github.com/aimanmalib/mentari/actions/workflows/ci.yml"><img src="https://github.com/aimanmalib/mentari/actions/workflows/ci.yml/badge.svg" alt="CI"></a> <a href="https://github.com/aimanmalib/mentari/blob/main/LICENSE"><img src="https://img.shields.io/github/license/aimanmalib/mentari" alt="Lesen: Apache-2.0"></a> <img src="https://img.shields.io/badge/QoreChain-Diana%20testnet-22357e" alt="Testnet QoreChain Diana"> <a href="https://build.qorechain.io/p/mentari"><img src="https://build.qorechain.io/badge/mentari.svg" alt="Built on QoreChain"></a></p>

<p align="center"><b>Sijil solar yang hanya boleh dibersarakan sekali: bakar dan resit awam berlaku bersama, atau tidak langsung.</b> · <i>Solar certificates you can retire only once: burn and public receipt land together, or not at all.</i><br>
<a href="https://mentari.sasateguh.com"><b>demo langsung</b></a> · <a href="https://youtu.be/ziTuy14lV1g"><b>▶︎ video demo, 159 s</b></a> · <a href="#laluan-juri-semak-dalam-3-langkah">laluan juri, 3 minit</a> · <a href="#bukti-cross-vm-untuk-semakan-manual">bukti Cross-VM</a> · <a href="#bukti-di-testnet">bukti di testnet</a> · <a href="#lima-kriteria-penjurian">kriteria penjurian</a> · <a href="#jalankan">jalankan</a> · <a href="#had">had</a> · <a href="AI_USAGE.md">penggunaan AI</a> · <a href="docs/deck.pdf">slaid (PDF)</a> · <a href="README.md">English</a><br>
Dibina di Malaysia oleh <a href="https://aimanmalib.com">Aiman Malib</a> · <a href="https://sasateguh.com">Sasa Teguh</a></p>

<p align="center"><a href="https://youtu.be/ziTuy14lV1g"><img src="docs/images/video-poster.jpg" width="640" alt="Satu bingkai dari video demo: satu transaksi di penjelajah testnet, dan kedua-dua lejar naik satu"></a><br><a href="https://youtu.be/ziTuy14lV1g"><b>Tonton video demo</b></a> di YouTube (bersuara, sari kata Inggeris, kurang tiga minit) · <a href="https://mentari.sasateguh.com/video/mentari.mp4">MP4 saiz penuh di laman demo</a> · <a href="docs/video/mentari-demo.mp4">MP4 lebih kecil dalam repo ini</a></p>

<p align="center"><img src="docs/images/screenshot-desktop.png" width="640" alt="Halaman utama Mentari di desktop: tajuk, butang Persarakan 500 Wh, dan panel yang dibaca terus dari testnet dengan lejar EVM di kiri, lejar Native di kanan, dan lencana di tengah yang menyatakan kedua-dua lejar sepakat"> <img src="docs/images/screenshot-mobile.png" width="180" alt="Halaman yang sama di iPhone: tajuk, butang, dan satu baris di bawahnya dengan bilangan persaraan yang dipersetujui kedua-dua lejar"></p>

Sijil tenaga hanya bernilai jika ia boleh dibersarakan sekali. Kebanyakan daftar menyimpan pembakaran dalam satu sistem
dan rekod awam dalam sistem lain, dan kedua-duanya boleh tersasar.

Mentari meletakkan kedua-duanya dalam satu transaksi di QoreChain. Membersarakan sijil membakarnya dalam kontrak EVM dan
menulis resit awam ke dalam kontrak Native melalui jambatan Cross-VM, dalam transaksi yang sama. Jika mana-mana pihak
gagal, kedua-duanya tidak berlaku. Setiap sijil bermula sebagai bacaan meter solar yang ditandatangani dengan ML-DSA-87,
yang kontrak semak dengan precompile `pqcVerify`. Sijil hanya boleh berpindah ke akaun yang sudah mendaftar kunci
pasca-kuantum.

Dibina untuk **Build Before Q-Day: The QoreChain Developer Fest**, trek Cross-VM. Saya membinanya semasa fest: komit
pertama ialah [`6012d2b`](https://github.com/aimanmalib/mentari/commit/6012d2b) pada 21 November 2026.

> **Keadaan hari ini** (dibaca dari testnet oleh `pnpm verify` pada 15:56 UTC 2 Disember 2026, blok EVM 11,154,992, [`verify-2026-12-02.json`](evidence/verify-2026-12-02.json)):
> - 1,417,797 Wh dicetak daripada bacaan meter, setiap tandatangan ML-DSA-87 disemak di rantai ([keputusan 0031](docs/decisions/0031-daily-meter-attest-gas.md), dalam bahasa Inggeris).
> - 45 persaraan dan 22,500 Wh dibersarakan, setiap satu sepadan dengan resit Native-nya.
> - `pnpm verify` lulus 167 daripada 167 semakan, termasuk v2 dan sembilan EVM window (123 daripada 123 pada 28 November: [`verify.json`](evidence/verify.json)).
> - Kes A hingga K direkod di testnet bersama transaksinya ([`testnet.json`](evidence/testnet.json)).
> - 13 tekanan direkod di laman awam, 7 daripadanya "Retire now" berturut-turut, setiap satu menaikkan kedua-dua lejar satu ([`live.json`](evidence/live.json)).

<a id="semak-dalam-3-langkah"></a>

## Laluan juri: semak dalam 3 langkah

Nilai dalam 3 minit, tanpa dompet dan tanpa kunci.

1. **Tekan.** Buka <https://mentari.sasateguh.com/try> dan tekan "Persarakan sekarang" ("Retire now" dalam bahasa Inggeris). Satu transaksi Native bertandatangan
   hibrid menjalankan kontrak EVM, dan kiraan resit di kedua-dua lejar naik satu. Kemudian tekan butang kegagalan:
   kedua-dua lejar tidak berubah. Butang ini menghantar transaksi testnet sebenar, 5 sejam bagi setiap pelawat
   ([`config/limits.json`](config/limits.json)). Kemudian tekan "Bayar dan bersarakan": satu transaksi Native membayar
   pengeluar 0.01 QOR dan bersarakan, dan baki pengeluar serta kedua-dua lejar bergerak bersama; kembarnya meminta 1 Wh
   terlalu banyak, kontrak menolaknya (`InsufficientBalance`) dan bayaran dibatalkan
   ([keputusan 0051](docs/decisions/0051-pay-and-retire-live.md)). Di bahagian bawah halaman, tekan "Cuba curi" dan "Palsukan bacaan"
   ([cuba curi sendiri](#cuba-curi-sendiri)).
2. **Semak.** Buka pautan transaksi yang halaman tunjukkan; ia membuka penjelajah pada Testnet (`?network=testnet`).
   Tekanan kegagalan menunjukkan "failed (code 14)", dan setiap tekanan Native menunjukkan "quantum-safe · verified
   on-chain · ML-DSA-87". Di [Verify](https://mentari.sasateguh.com/verify), pelayar anda menyemak semula tandatangan
   ML-DSA-87 meter yang dibaca dari rantai.
3. **Jalankan semula.** Dalam klon baharu (Node 22, pnpm), jalankan `pnpm install --frozen-lockfile && pnpm demo`. Ia
   tidak perlukan kunci: ia membaca titik hujung EVM dan REST awam, memadankan setiap persaraan dengan resit Native-nya
   (pengirim, nota, jumlah), menyemak dicetak - dibersara = bekalan dan setiap kes yang direkod, dan keluar 0 hanya bila
   tiada semakan gagal. Kemudian CLI QoreChain sendiri (`qore pq status`, `@qorechain/qore-cli`) membaca cara rantai
   menandatangani setiap tekanan Native yang direkod: hibrid secp256k1 + ML-DSA-87, disahkan.

### Bukti Cross-VM untuk semakan manual

Semua di bawah berada di `qorechain-diana` (id rantai EVM 9800).

| Apa | Nilai |
| --- | --- |
| Kontrak EVM | `Mentari` `0xF5cb2c6048a7CE8c5A7ACcc66eB8efc33942a448` (nama Native `qor17h9jcczg5l8gckn6enrxaw80cvu59fzg2335fw`) |
| Kontrak Native yang diluluskan | `qday-receipts` `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8`, id kod 865, tersenarai dalam `bridge_allowed_targets` dan dipin dalam `/qorechain/crossvm/v1/params` |
| Panggilan EVM ke Native yang berjaya | `0x08e96e38d8880b92eb676f621c7be5bab83725468470ff7a396d6e92c6401a03`, blok 10609362: 500 Wh dibakar dan resit 8 ditulis oleh alamat `qor1` kontrak itu sendiri |
| Sisi EVM berbalik selepas tulisan Native | `0xdf7bc37dcbfed49096d4fa903120a20e8e7f9f2e3dc1a6ed1acafd605031926c`, blok 10609364: `RevertedAfterNativeWrite(9)`, resit 8 → 8 |
| Sisi Native menolak, EVM berbalik | `0x976f99cccc32b7aaf2a396a53e899f44e3e920c2f19e4ece8534ae35b11c9418`, blok 10609366: resit 8 → 8 |
| Sasaran tiada dalam senarai benar | `0x68f3f651f12f5b59cf868f9d724b1c7d2a8573596c4f4ce411b52baae9135114`, blok 10609368: resit 8 → 8 |
| Akaun Native ke dalam kontrak EVM | `MsgCrossVMCall` `8E15D319B2971FC5102C027BA8E3C8A8AAF1FDD72AD8E2172CEE2303B453B40A` (kes H), dan setiap "Retire now" dari `qor1skd69eq006yju57wykhx0dul82900u4nr4d3f4` |
| Baki bank Native berubah dalam transaksi yang sama | `C1503B00FEB65516D85DBC8832F32A3FD99625F807D4CEBB9A2B1BF0FB4B2527` (kes J), blok 10666328: yuran 0.1 QOR dari pembeli kepada pendaftar (6.0 → 6.1 QOR) dan persaraan, resit 32 → 33. `3E2F2D8D3E0386F2162D0AE1EC49FBABDEFEDEE29202D480D70FC5557BF7E3AD` (kes J2), blok 10666332: persaraan berbalik (kod 14) dan pindahan yuran yang berjalan dahulu dibatalkan, pendaftar 6.1 → 6.1 QOR, resit 33 → 33 ([keputusan 0041](docs/decisions/0041-bank-transfer-and-retire-in-one-transaction.md)) |

Semak semula semuanya tanpa kunci: `pnpm demo`.

## Bukti di testnet

Setiap pautan membuka penjelajah pada Testnet (`?network=testnet`); tanpa parameter itu penjelajah bermula pada Mainnet dan berkata "Transaction not found".

| Kes | Apa yang dicuba | Apa berlaku | Transaksi |
| --- | --- | --- | --- |
| A | Bersarakan 500 Wh melalui lorong EVM | Dibakar, resit 7 → 8 | [`5654336F…`](https://explore.qore.network/tx/5654336FDCC86E817D25DE3391FE76FFDAAC8CE92785C785E0AA276369E8A618?network=testnet) |
| B | Tulis resit Native, kemudian berbalik di sisi EVM | Berbalik, resit 8 → 8 | [`9837A24B…`](https://explore.qore.network/tx/9837A24B4D575651DB50875540C94CC58A3F1D7C6734B05F0A82846D3F260CF8?network=testnet) |
| C | Kontrak Native menolak mesej | Berbalik, resit 8 → 8 | [`A6D4F275…`](https://explore.qore.network/tx/A6D4F2754F99ADE9A2BD35CA2F2668620D5799A7B7342876556E8C34F6B66CA3?network=testnet) |
| D | Panggil kontrak Native yang tiada dalam senarai dibenarkan | Berbalik, resit 8 → 8 | [`55F936A6…`](https://explore.qore.network/tx/55F936A67ACE5226F2EF1BF24CA212C7C994D2D565BC92C6D047CB6CA6B0E635?network=testnet) |
| E | Bacaan ditandatangani dengan kunci akaun lain | `BadSignature`, resit 25 → 25 | [`5B7A5856…`](https://explore.qore.network/tx/5B7A5856013C83DDAD15258DC6C87FFBA9B185A2EA8AB6D927A2B18ACB41900D?network=testnet) |
| E2 | Bacaan kedua untuk hari yang sama | `AlreadyAttested`, resit 8 → 8 | [`C4589E9A…`](https://explore.qore.network/tx/C4589E9AB637B431AD13FB2CF3E4E90F6C3F1520F4845A4709C11EE6EDFC47D3?network=testnet) |
| F | Bacaan melebihi kapasiti sistem | `WhOutOfRange(40001, 40000)`, resit 25 → 25 | [`CD9DDAE7…`](https://explore.qore.network/tx/CD9DDAE7155E6692C84E9038A8CB2D6DD196FEA3C394F79049814EFEBBFA9C34?network=testnet) |
| G | Pindah ke akaun tanpa kunci ML-DSA-87 | `NotQuantumReady`, resit 8 → 8 | [`E405CBAB…`](https://explore.qore.network/tx/E405CBAB79FAC6335F5982E1396B65249AEC93BCF56484A0540D91B83C9A8F34?network=testnet) |
| H, langkah 1 | `attest` dari lorong Native, tanpa EVM window | Bacaan dicetak: 344,115 → 393,197 Wh | [`FC13A895…`](https://explore.qore.network/tx/FC13A89597E46C3128D351B25C351461D2EC8B30A2D053017DFC6D7175AB2A3E?network=testnet) |
| H, langkah 2 | `retire` dari lorong Native, tanpa EVM window | Dibakar, resit 13 → 14 | [`8E15D319…`](https://explore.qore.network/tx/8E15D319B2971FC5102C027BA8E3C8A8AAF1FDD72AD8E2172CEE2303B453B40A?network=testnet) |
| I, langkah 1 | `retire` ditandatangani dengan kunci secp256k1 sahaja, tanpa EVM window | Ditolak sebelum sampai ke blok: nonce 6 → 6, persaraan 21 → 21 | tiada: rantai tidak menerimanya |
| I, langkah 2 | `retire` yang sama dari lorong Native | Dibakar, resit 30 → 31 | [`97A5C807…`](https://explore.qore.network/tx/97A5C80786442EC1C3866D0A890FE0E21915DB22B227F675A92F9873AE4CEA38?network=testnet) |
| J | Satu transaksi Native: `MsgSend` yuran 0.1 QOR kepada pendaftar, kemudian `retire` | Yuran dibayar, pendaftar 6.0 → 6.1 QOR; dibakar, resit 32 → 33 | [`C1503B00…`](https://explore.qore.network/tx/C1503B00FEB65516D85DBC8832F32A3FD99625F807D4CEBB9A2B1BF0FB4B2527?network=testnet) |
| J2 | Dua mesej yang sama, `retire` meminta 1 Wh lebih daripada pegangan pembeli | Gagal (kod 14): yuran turut kembali, pendaftar 6.1 → 6.1 QOR, resit 33 → 33 | [`3E2F2D8D…`](https://explore.qore.network/tx/3E2F2D8D3E0386F2162D0AE1EC49FBABDEFEDEE29202D480D70FC5557BF7E3AD?network=testnet) |
| Retire now, laman | Satu tekanan di laman awam | Resit 27 → 28, persaraan 18 → 19 | [`922C6AF2…`](https://explore.qore.network/tx/922C6AF21D20019EB82E332396DA3EC9E696B3BFFF0B6011BA2BFE0415D3F946?network=testnet) |
| Write-then-revert, laman | Kes B sebagai transaksi Native | Gagal (kod 14), resit 28 → 28 | [`4F9B5F8D…`](https://explore.qore.network/tx/4F9B5F8D45472307558019A22A72DCF2BEB79B3599E572E8BAE6EA8D11396703?network=testnet) |
| Native refuses, laman | Kes C sebagai transaksi Native | Gagal (kod 14), resit 28 → 28 | [`7D69CA4F…`](https://explore.qore.network/tx/7D69CA4FCB6A3D21639E8A703E050D76E39E29348D7A7D151CCDD73F164FF89A?network=testnet) |
| Not allowlisted, laman | Kes D sebagai transaksi Native | Gagal (kod 14), resit 28 → 28 | [`C003B67F…`](https://explore.qore.network/tx/C003B67FFB655EB48A19965F0B7FD6E3A8C49A3C63FB2B2C85FCC0308DC4E07B?network=testnet) |

Kes A hingga G melalui lorong EVM. Untuk kes itu, penjelajah menunjukkan transaksi yang membawa panggilan EVM, dan
sebab berbalik ada dalam resit EVM, yang `pnpm verify` baca. Butang di laman ialah transaksi Native, jadi penjelajah
menunjukkan yang gagal sebagai gagal. Ralat nod asal untuk kes I ada dalam [`testnet.json`](evidence/testnet.json).
Dalam kes J dan J2 pindahan yuran berjalan dahulu, jadi J2 menunjukkan pindahan yang sudah berjalan dibatalkan apabila
panggilan kontrak selepasnya berbalik ([keputusan 0041](docs/decisions/0041-bank-transfer-and-retire-in-one-transaction.md)).

## Lima kriteria penjurian

| Kriteria (kata rasmi) | Berat | Di mana menyemaknya |
| --- | --- | --- |
| Works as described | 25 % | [Try it](https://mentari.sasateguh.com/try) di laman hidup; [`pnpm demo`](#laluan-juri-semak-dalam-3-langkah) dan [`verify-2026-12-02.json`](evidence/verify-2026-12-02.json) (167 daripada 167); tekanan dalam [`live.json`](evidence/live.json); [jadual bukti](#bukti-di-testnet) |
| QoreChain tech usage, verified in the repo and on chain | 25 % | [Kit dan ciri rangkaian](README.md#kits-and-network-features) (dalam bahasa Inggeris): jambatan, `pqcVerify`, `pqcKeyStatus`, `MsgCrossVMCall`, `@qorechain/sdk`, QoreX; pindahan bank dan panggilan kontrak dalam satu transaksi (kes J); alamat qor1 dalam [jadual trek](#keperluan-trek-cross-vm-dan-di-mana-ia-dipenuhi) |
| Post-quantum correctness and security | 20 % | [Mentari v2](#mentari-v2-tandatangan-ml-dsa-87-pemegang-ialah-kuasanya): persaraan memerlukan tandatangan ML-DSA-87 pemegang, bukan `msg.sender`, hidup di [Try it](https://mentari.sasateguh.com/try#pq-retire); [Cuba curi sendiri](#cuba-curi-sendiri): tekan secara langsung, rantaian menolak kunci klasik dan kontrak menolak tandatangan ML-DSA-87 yang sah daripada kunci yang salah; [Apa ditandatangani, dan di mana](#pasca-kuantum-apa-ditandatangani-dan-di-mana); kes I dan [K](#kes-k-lima-tindakan-dengan-kunci-klasik-sahaja); [Verify](https://mentari.sasateguh.com/verify) menyemak semula ML-DSA-87 dalam pelayar anda; [`docs/threat-model.md`](docs/threat-model.md); [`docs/AUDIT.md`](docs/AUDIT.md): dua larian audit QCAI atas sumber yang sama (skor 82 dan 78), setiap dapatan dijawab dengan kod dan ujiannya, dan setiap semakan `pqcVerify`/`pqcKeyStatus` |
| Originality | 15 % | [Apa yang baharu](#apa-yang-baharu-berbanding-contoh-bengkel), berbanding contoh bengkel; [Apa yang saya temui](#apa-yang-saya-temui-akaun-native-boleh-menjalankan-kontrak-evm); [`docs/findings.md`](docs/findings.md); [`docs/rec-fields.md`](docs/rec-fields.md) |
| Clarity, UX and documentation | 15 % | Fail ini dan [README.md](README.md); laman dalam bahasa Inggeris dan Melayu; [`docs/architecture.md`](docs/architecture.md); 53 [rekod keputusan](docs/decisions/), setiap satu dengan cara mengundurnya; [`AI_USAGE.md`](AI_USAGE.md) |

## Apa yang saya temui: akaun Native boleh menjalankan kontrak EVM

Rujukan Cross-VM QoreChain menyenaraikan arah "Native account to EVM contract" sebagai "Not yet tested against the live
network: this direction was not run for this page."
([dokumen](https://docs.qorechain.io/developer-guide/cross-vm-reference#native-to-evm)). Saya menjalankannya. Satu
transaksi Native, ditandatangani dengan secp256k1 dan ML-DSA-87, memanggil `Mentari.retire` tanpa EVM window terbuka.
Kontrak membakar sijil dan jambatan menulis resit di lejar Native, dalam transaksi yang sama: kes H,
[`8E15D319…`](https://explore.qore.network/tx/8E15D319B2971FC5102C027BA8E3C8A8AAF1FDD72AD8E2172CEE2303B453B40A?network=testnet).
Setiap "Retire now" di laman kini melalui jalan ini, contohnya
[`922C6AF2…`](https://explore.qore.network/tx/922C6AF21D20019EB82E332396DA3EC9E696B3BFFF0B6011BA2BFE0415D3F946?network=testnet).
Butiran dan apa yang tidak saya uji: [`docs/findings.md`](docs/findings.md) (dalam bahasa Inggeris).

## Apa yang baharu, berbanding contoh bengkel

Mentari bermula daripada contoh bengkel 3 fest
([`workshop-3/02-cross-vm`](https://github.com/qorechain/build-before-qday/tree/main/workshop-3/02-cross-vm)): kontrak EVM
yang menulis resit ke dalam buku kongsi `qday-receipts` dalam transaksi yang sama, dengan empat hasil yang sama (berjaya,
sisi EVM berbalik, sisi Native menolak, sasaran tidak diluluskan). Kes A hingga D ialah empat itu. Buku resit itu milik
bengkel, dan entri lain juga menulis kepadanya. Apa yang Mentari tambah:

- **Sijil hanya datang daripada bacaan meter bertandatangan.** Setiap bacaan ditandatangani ML-DSA-87 dan disemak
  precompile `pqcVerify` sebelum apa-apa dicetak. [Palsukan bacaan](https://mentari.sasateguh.com/try#forge) menunjukkan
  kontrak menolak tandatangan sah daripada kunci yang salah.
- **Sijil hanya berpindah ke akaun yang ada kunci ML-DSA-87 berdaftar dan terbukti** (`pqcKeyStatus`).
- **Setiap tindakan di laman berjalan dari Native ke EVM**, sebagai satu `MsgCrossVMCall` bertandatangan hibrid tanpa
  tetingkap EVM. Bengkel menghantar dari sisi EVM melalui tetingkap. Dokumen menyenaraikan arah ini sebagai belum diuji
  ([apa yang saya temui](#apa-yang-saya-temui-akaun-native-boleh-menjalankan-kontrak-evm)); Haven Ledger, entri Cross-VM
  lain, kini memakai laluan ini dan memberi kredit kepada kes ini ([`docs/findings.md`](docs/findings.md)).
- **Bayaran bank dan persaraan dalam satu transaksi Native**, kedua-duanya atau tiada (kes J dan J2).
- **Serangan yang boleh ditekan**: [cuba curi](#cuba-curi-sendiri) dengan kunci klasik sahaja, dan palsukan bacaan meter.
- **Medan peribadi kekal dimeterai.** Pemilik dan alamat tapak disulitkan dengan ML-KEM-1024 kepada kunci pendaftar di
  rantaian, hanya cincangan di rantaian ([butiran tapak dimeterai](#butiran-tapak-dimeterai-kepada-pendaftar)).
- **Medan dipadankan dengan daftar sebenar**: [`docs/rec-fields.md`](docs/rec-fields.md) memetakan setiap medan sijil
  kepada piawai I-REC(E) yang digunakan mGATS Malaysia, bersama sumber, termasuk apa yang Mentari tinggalkan.

### Digunakan oleh projek lain

[Imbang](https://imbang.sasateguh.com), projek saya yang lain dalam fest ini, membersarakan sijil Mentari dengan memanggil
kontrak Mentari yang sudah dideploy: akaun ejennya `0x819Ebb9F7c1b21E2ac3A27E3AB63E5C89dD9714e` memegang persaraan 34, 35
dan 36 (500 Wh setiap satu, resit Native 119 hingga 121), dari
`0x1ebbeb0c9fa94e3bffa31a9d4473f014ee3f6150efd54eb0e222b39192adfdca` (blok 11143831),
`0x176fff58c0095974ff1556a7923f2a2d1419b7b74e405028de380a88d6a70fb0` (blok 11143894) dan
`0xe4c91851e5fe6801ae1d518d1439b6a068259d799a41a40d12ec2c75e60182ef` (blok 11144620). Sesiapa boleh membacanya dengan
`retirement(34)` hingga `retirement(36)`. Akaun ejen yang sama juga memegang persaraan 43, 44 dan 45 (500 Wh setiap satu,
resit 129, 131 dan 132, 14:54 hingga 15:06 UTC 2 Disember). Semakan Imbang sendiri enggan menutup bayaran sehingga persaraan Mentari yang
dinamakannya milik ejennya dan sepadan dengan watt-jam yang dibayar. Pengarangnya sama, jadi ia menunjukkan kontrak boleh
dipakai dari luar repo ini, bukan bahawa orang asing telah menggunakannya.

## Mentari v2: tandatangan ML-DSA-87 pemegang ialah kuasanya

Mentari v2 berjalan di sebelah v1; v1, alamatnya dan kes A hingga K tidak berubah
([keputusan 0047](docs/decisions/0047-native-vintage-registry.md)). Dalam v2, persaraan atau pemindahan dibenarkan oleh
tandatangan ML-DSA-87 pemegang ke atas tuntutan teks biasa dalam format mesej QoreSign (`qorechain-msg-v1|qorechain-diana|`
diikuti teks itu), iaitu bait yang QoreX paparkan dan tandatangani. Kontrak membina bait yang sama dan menyemaknya dengan
`pqcVerify` terhadap kunci yang pemegang daftarkan di rantaian, dengan nonce dan tarikh luput. `msg.sender` bukan kuasanya,
jadi kunci klasik sahaja tidak menggerakkan apa-apa, sama ada EVM window terbuka atau tidak. Setiap tuntutan menamakan
vintajnya (satu sistem, satu hari UTC), dan tiada vintaj boleh dipersarakan melebihi apa yang meternya tandatangani. Siapa
boleh memegang sijil ditentukan oleh `QoreChainHybridHolderGuard` daripada asset-kit, yang pemiliknya telah melepaskan
pemilikan supaya tiada sesiapa boleh mengecualikan akaun.

| Deployment | Bahagian Native | Keadaan |
| --- | --- | --- |
| [`MentariV2Receipts`](contracts/src/MentariV2Receipts.sol) `0xa38b5261c463f581d1d721fe2fd4e73f406fe2dc` | buku `qday-receipts` yang dikongsi (sudah dalam senarai benar jambatan); kontrak EVM menolak persaraan berlebihan | hidup, direkod di bawah |
| [`MentariV2`](contracts/src/MentariV2.sol) `0x1a26e74203f7a06abb4d67bc1ac68e9ce0c4efd3` | kontrak CosmWasm milik Mentari sendiri, [`mentari-registry`](native/contracts/mentari-registry/src/lib.rs), yang sendiri menolak persaraan berlebihan | hidup sejak 21:15 UTC, direkod di bawah: disimpan oleh cadangan pasukan QoreChain [#71](https://api-testnet.qore.host/cosmos/gov/v1/proposals/71) (penghantaran semula [#70](https://api-testnet.qore.host/cosmos/gov/v1/proposals/70) yang tidak mendapat undi), dalam senarai benar jambatan melalui [#72](https://api-testnet.qore.host/cosmos/gov/v1/proposals/72) (dipin pada kod 871), tiada admin |

Direkod di testnet, setiap satu dihantar sebagai satu transaksi Native bertandatangan hibrid tanpa EVM window
([`evidence/v2-receipts.json`](evidence/v2-receipts.json) dan [`evidence/v2.json`](evidence/v2.json), dibaca semula oleh `pnpm verify`):

| Dihantar | Jawapan rantaian | Transaksi |
| --- | --- | --- |
| Kunci ML-DSA-87 pengeluar menandatangani pemindahan 25,851 Wh kepada pembeli | diterima | [`9ACA4089…`](https://explore.qore.network/tx/9ACA4089D06AD67E9097ABE2F71DC3260A1B34499648E423CC7AC1D6F60DC282?network=testnet) |
| Kunci pembeli menandatangani persaraan 500 Wh daripada vintaj 1/20786 | diterima, resit #130 dalam qday-receipts | [`15C4C613…`](https://explore.qore.network/tx/15C4C613134CA0E1F73B1FB5276A9198CF44720445421D592C2AD8A28C1C6F0B?network=testnet) |
| Pembeli meminta 24,851 Wh, satu lebih daripada baki vintaj | ditolak oleh kontrak EVM: `VintageExhausted`; tiada apa bergerak | [`BFE60C14…`](https://explore.qore.network/tx/BFE60C1474769D251EAB4FC8CE3E1FF6398C7315F0333E995F14FEB19304EE38?network=testnet) |
| Tuntutan sijil pembeli ditandatangani dengan kunci pengeluar | ditolak oleh kontrak EVM: `BadSignature`; tiada apa bergerak | [`8C005180…`](https://explore.qore.network/tx/8C0051806EF14019B37E352146AEE55743BAC3C1AC814D5F8318FC67F410FCEE?network=testnet) |
| `MentariV2`: kunci pembeli menandatangani persaraan 500 Wh daripada vintaj 1/20786 | diterima, direkod oleh daftar Native | [`E9ABBF77…`](https://explore.qore.network/tx/E9ABBF77EA239BD3BBC16F2BF54DB0251E5457F14E40C86962DFBA3625E163C2?network=testnet) |
| `MentariV2`: pembeli meminta 24,351 Wh, satu lebih daripada baki vintaj | ditolak oleh daftar Native: “vintage 1/20786 has 24350 Wh left to retire, 24351 Wh asked”; seluruh transaksi dibatalkan | [`826F49A8…`](https://explore.qore.network/tx/826F49A8D002F6977CD2B2EB122E036EDACBABFC5882FA979258B8BAB216600C?network=testnet) |
| Deployer menulis persaraan terus ke `mentari-registry` | ditolak oleh daftar: “only the controller (the MentariV2 contract) can write to the registry” | [`31E20187…`](https://explore.qore.network/tx/31E20187D8E7CBB6133B60ADA4563566EA042C03718FA7EB3FCBBD0FDF6A54A3?network=testnet) |

Tekan sendiri: [Try it → "Retire with your post-quantum signature"](https://mentari.sasateguh.com/try#pq-retire), atau [Try it → "Ask for one watt-hour too many"](https://mentari.sasateguh.com/try#v2) untuk daftar. Halaman
itu menunjukkan teks tepat yang ditandatangani oleh kunci akaun demo. Huraian penuh (dalam bahasa Inggeris):
[`docs/v2-native-registry.md`](docs/v2-native-registry.md).

## Cara ia berfungsi

- **Mencetak.** Pendaftar menambah sistem solar (meter, pengeluar, kapasiti) dengan tandatangan ML-DSA-87. Selepas itu,
  bacaan harian yang ditandatangani kunci ML-DSA-87 meter mencetak watt-jam kepada pengeluar. Bacaan kedua untuk hari
  yang sama, bacaan untuk hari ini atau masa depan, dan watt-jam melebihi had kapasiti sehari semuanya ditolak.
- **Memindah.** `transfer` hanya menghantar ke akaun yang kunci ML-DSA-87nya berdaftar di rantai dengan bukti pemilikan.
  Tiada `approve` atau `transferFrom`.
- **Membersarakan.** `retire` membakar dahulu, membina nota resit daripada medan bertaip, memanggil jambatan `0x…0901`,
  membaca id resit daripada jawapan dan menyimpannya. Peristiwa EVM menamakan resit Native, dan nota Native menamakan
  persaraan EVM, jadi sesiapa boleh memadankannya satu dengan satu.
- **Menunjukkan atomik.** `AtomicityProbe` ialah kontrak demo berasingan yang berlabel jelas. Ia menulis resit lalu
  berbalik, meminta kontrak Native menolak, dan memanggil kontrak Native yang tidak diluluskan tadbir urus. Setiap kes
  mesti meninggalkan kedua-dua lejar tanpa perubahan.
- **Membaca.** API REST QoreChain tiada pengepala CORS, jadi pelayan Node kecil menghidang laman dan memproksi senarai
  laluan baca-sahaja yang tetap. Ia juga menghantar transaksi demo daripada akaun demo yang berhad kadar.

Butiran lanjut (dalam bahasa Inggeris): [`docs/architecture.md`](docs/architecture.md), [`docs/threat-model.md`](docs/threat-model.md)
dan rekod keputusan dalam [`docs/decisions/`](docs/decisions/).

## Keperluan trek Cross-VM, dan di mana ia dipenuhi

| Keperluan (teks rasmi) | Di mana ia dipenuhi | Status |
| --- | --- | --- |
| "Build an application where an EVM contract atomically calls an approved Native contract." | [`Mentari.retire`](contracts/src/Mentari.sol) memanggil jambatan dengan mesej `record` untuk `qday-receipts`, yang ada dalam senarai dibenarkan testnet (cadangan tadbir urus 40, id kod 865) | Kes A di testnet, blok 10609362: resit 7 → 8 ([`evidence/testnet.json`](evidence/testnet.json)) |
| "A working EVM-to-Native call to an approved Native contract" | Kes A: satu persaraan yang menambah satu resit dengan pengirim alamat `qor1…` kontrak | Direkod: tx EVM `0x08e96e38…`, resit 8 |
| "with atomic execution shown on testnet" | Kes B, C, D melalui [`AtomicityProbe`](contracts/src/AtomicityProbe.sol): kiraan resit sama sebelum dan selepas setiap kes | Direkod di testnet, blok 10609364, 10609366, 10609368: resit 8 → 8 setiap kali |
| Repo awam, lesen, README | Repo ini, [Apache-2.0](LICENSE), fail ini | Siap |
| Alamat testnet | Buku resit `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8`; Mentari `qor17h9jcczg5l8gckn6enrxaw80cvu59fzg2335fw`; AtomicityProbe `qor1wsud7p2lpktwdwsmntywwv62r0jkzv8ymglm0l` ([`config/app.json`](config/app.json)) | Siap |
| "An AI_USAGE.md file documenting the workflow, the generated work and the human contribution" | [`AI_USAGE.md`](AI_USAGE.md) | Siap |

## Jalankan

Perlu Node.js 22, pnpm 12.9.1 dan git. Skrip ujian memasang Foundry yang dipin jika `forge` tiada.

```sh
git clone --recurse-submodules https://github.com/aimanmalib/mentari.git
cd mentari
pnpm install --frozen-lockfile
pnpm exec playwright install chromium webkit
bash scripts/gerbang-ujian.sh   # sama seperti CI
pnpm build && pnpm start        # laman di http://localhost:8080, membaca testnet
```

## Ujian

Dikira pada 2 Disember 2026 daripada larian CI awam [46933771867](https://github.com/aimanmalib/mentari/actions/runs/46933771867) pada komit `9623984`: 160 ujian Foundry, 14 ujian Rust untuk `mentari-registry`, 829 ujian vitest dan 30 ujian Playwright, dengan liputan baris `contracts/src` 99 %. Log CI mencetak satu jumlah vitest dan kiraan skrip; kiraan pelayan dan laman datang daripada larian tempatan komit yang sama dan menjumlahkan angka itu. CI menjalankan langkah yang sama pada setiap tolakan; `bash scripts/gerbang-ujian.sh` menjalankannya secara tempatan. Kiraan terdahulu (115, 694 dan 16 pada 1 Disember; 728 dan 22 untuk keluaran 1.2.0) ada dalam [CHANGELOG.md](CHANGELOG.md).

| Suite | Hasil |
| --- | --- |
| Foundry, `contracts/test/` | 160 lulus: ujian unit, ujian fuzz (512 larian setiap satu) dan suite invarian untuk v1 dan v2, ujian regresi untuk kedua-dua larian audit QCAI (`contracts/test/audit/`); liputan baris `contracts/src` 99 % |
| Rust, `native/` | 14 lulus |
| vitest, `server/test/` | 263 lulus |
| vitest, `web/test/` | 327 lulus |
| vitest, `scripts/test/` | 239 lulus |
| Playwright, `web/e2e/` | 30 lulus: 15 kes dalam Chromium dan WebKit sebagai iPhone 13 |

Empat invarian: dicetak tolak dibersara sama dengan bekalan; bilangan persaraan sama dengan bilangan resit yang jambatan
terima daripada kontrak; id resit setiap persaraan unik dan menaik; tiada baki pada alamat tanpa kunci pasca-kuantum.

## Pasca-kuantum: apa ditandatangani, dan di mana

| Tindakan | Tandatangan pasca-kuantum | Disemak oleh |
| --- | --- | --- |
| Daftar sistem, cetak bacaan harian | Tandatangan ML-DSA-87 pendaftar atau meter | `Mentari` sendiri, dengan `pqcVerify` |
| Retire now, butang gagal, `grant`, panggilan meter harian | Hibrid (secp256k1 + ML-DSA-87), dihantar dari lorong Native tanpa tetingkap EVM | Rantai |
| Mana-mana transaksi EVM bertandatangan secp256k1 sahaja | Tiada | Rantai menolaknya kecuali akaun ada tetingkap EVM berskop yang terbuka |
| Meterai pemilik dan alamat tapak | ML-KEM-1024 kepada kunci berdaftar pendaftar (QoreSeal); memo sauh ditandatangani hibrid | Sesiapa, dengan `pnpm verify` atau di [Verify](https://mentari.sasateguh.com/verify#sealed); hanya pendaftar boleh membukanya |
| Hantar bank, tetingkap, atau kunci pasca-kuantum baharu bagi akaun yang sudah ada kunci | Hibrid, dengan kunci ML-DSA-87 berdaftar akaun itu | Rantai menolak tandatangan secp256k1 sahaja (kes K) |

`retire` dan `transfer` bertindak untuk `msg.sender`; kedua-duanya tidak mengambil tandatangan pasca-kuantum sendiri.
Jadi komen kontrak "not from `msg.sender`" benar untuk pencetakan dan pendaftaran, bukan untuk dua fungsi itu. Rantai
menutup jurang itu: dalam kes I, `retire` bertandatangan kunci klasik pembeli sahaja ditolak ("has no open EVM
authorisation window"), nonce 6 sebelum dan selepas. `retire` yang sama dari lorong Native kemudian diterima
([`97A5C807…CEA38`](https://explore.qore.network/tx/97A5C80786442EC1C3866D0A890FE0E21915DB22B227F675A92F9873AE4CEA38?network=testnet)).
Penjelajah, pada Testnet, melabelnya begini:

<p align="center"><img src="docs/images/explorer-quantum-safe.png" width="640" alt="Penjelajah QoreChain: MsgCrossVMCall ke kontrak EVM, keselamatan tandatangan quantum-safe dan verified on-chain, ML-DSA-87"></p>

Transaksi lorong EVM yang awal (kes A hingga D, deploy) dilabel "not quantum-safe". Butiran dan kes yang belum diuji
(kunci klasik dalam tetingkap yang terbuka, dalam bahasa Inggeris):
[`docs/threat-model.md`](docs/threat-model.md#who-may-call-retire-and-transfer-t12).

Jurang itu kekal tertutup selagi tiada akaun memegang window terbuka. Tiada satu pun: selepas persediaan tiada akaun Mentari
menyimpan window, jadi kunci klasik yang ditemui tiada window untuk dipakai. [Verify](https://mentari.sasateguh.com/verify#windows)
membaca window kesemua sembilan akaun daripada rantaian secara langsung (`/qorechain/pqc/v1/evm_window/{address}`), dan
`pnpm verify` menyemak sembilan yang sama ([keputusan 0050](docs/decisions/0050-no-evm-window-is-open.md)).

Di halaman projek, dua ciri Solidity PQC tertulis Declared. FAQ acara menyatakan kedua-duanya tidak dapat disahkan
secara automatik, jadi juri menyemaknya dalam repo: `pqcVerify` (`0x…0a01`) dalam
[`Pqc.requireSignature`](contracts/src/lib/Pqc.sol#L61-L68), dipanggil oleh [`registerSystem`](contracts/src/Mentari.sol#L104-L116)
dan [`attest`](contracts/src/Mentari.sol#L124-L133); `pqcKeyStatus` (`0x…0a02`) dalam [`Pqc._status`](contracts/src/lib/Pqc.sol#L70-L75),
dipanggil oleh [`_requireQuantumReady`](contracts/src/Mentari.sol#L243-L245). Jadual penuh:
[The two Solidity PQC features](README.md#the-two-solidity-pqc-features-for-a-check-by-hand) (dalam bahasa Inggeris).

## Kes K: lima tindakan dengan kunci klasik sahaja

Kes I mencuba satu tindakan. Kes K melakonkan Q-Day bagi satu akaun: seseorang sudah mendapatkan kunci secp256k1nya,
bukan kunci ML-DSA-87nya, lalu mencuba apa yang boleh ditandatangani dengan kunci itu. Pemegangnya,
`qor196zjpnyv5t8d4rf2t0ngg7ydqckp380fa9vrs3`, ialah akaun yang tidak dipakai mana-mana kerja berulang, dengan kunci
ML-DSA-87 berdaftar, 1.2 QOR dan 1,000 Wh sijil. Pada 28 November 2026 `pnpm classic-k` menandatangani setiap cubaan di
bawah dengan kunci secp256k1nya sahaja
([keputusan 0043](docs/decisions/0043-case-k-classical-key-drill.md), dalam bahasa Inggeris).

| Tindakan | Apa yang diminta | Jawapan rantai | Kod |
| --- | --- | --- | --- |
| `bank-send` | `MsgSend` 1,000 uqor keluar dari akaun | "has a registered PQC key and must include the hybrid signature extension" | `pqc` 20 |
| `evm-retire` | `Mentari.retire(500, "Case K")` sebagai transaksi EVM | "has no open EVM authorisation window; open one with MsgOpenEVMWindow, signed on the Cosmos lane with the account's post-quantum key" | ditolak nod |
| `evm-transfer` | `Mentari.transfer` 100 Wh | sama | ditolak nod |
| `evm-window-open` | `MsgOpenEVMWindow` tanpa sasaran, supaya dua panggilan di atas lepas | "must include the hybrid signature extension" | `pqc` 20 |
| `pq-key-replace` | Kunci ML-DSA-87 baharu menggantikan kunci berdaftar, dengan bukti pemilikan yang sah bagi kunci baharu itu | "PQC key maintenance from a keyed account needs the hybrid signature" | `pqc` 234 |

Kelima-limanya berhenti sebelum sebarang blok, jadi tiada yuran dibayar. Sebelum dan selepas sama: urutan 1, nonce EVM
1, 1,200,000 uqor, kunci yang sama, 1,000 Wh, 28 persaraan, 74 resit (pada 28 November). `pnpm verify` menyemaknya semula tanpa kunci:
tiada satu pun daripada lima hash itu dalam blok, dan hari ini pemegang masih memegang kunci yang didaftarkannya,
urutan dan nonce yang sama, tiada tetingkap, dan uqor atau sijil tidak berkurang. Kata-kata penuh rantai ada dalam
[`testnet.json`](evidence/testnet.json).

Ertinya: sebaik akaun ada kunci ML-DSA-87, kunci secp256k1nya sahaja tidak memindahkan apa-apa, tidak membuka
tetingkap dan tidak boleh memasang kunci pasca-kuantum penyerang sendiri. Ia tidak mengubah apa yang jadual di atas
katakan tentang `retire` dan `transfer`: akaun dengan tetingkap terbuka masih boleh menghantarnya dengan kunci klasik
sehingga tetingkap tamat, dalam skopnya. Pada akaun yang belum ada kunci, kunci klasik boleh mendaftarkan satu; setiap
akaun Mentari sudah ada kunci.

## Cuba curi sendiri

Dua butang di [Cuba](https://mentari.sasateguh.com/try#steal) membolehkan anda menjadi penyerang terhadap testnet hidup.

**Curi dengan kunci klasik.** Pelayan memegang satu kunci akaun kes K: kunci secp256k1nya, iaitu apa yang boleh
diperoleh penyerang kuantum daripada kunci awam. Kunci ML-DSA-87nya tiada di pelayan (fail kunci hanya boleh memegang
satu medan). Setiap tekanan menjalankan semula lima percubaan kes K dengan kunci itu sahaja dan memaparkan kata-kata
rantaian sendiri bagi setiap satu, serta akaun sebelum dan selepas. Diukur pada 2 Disember 2026 melalui laman awam:
kelima-lima ditolak sebelum masuk blok, akaun tidak berubah, kira-kira 7 saat. Percubaan yang diterima akan dipaparkan
sebagai diterima ([keputusan 0044](docs/decisions/0044-steal-it-with-the-classical-key.md), `POST /api/demo/steal`).

**Palsukan bacaan meter.** Pelayar anda membuat kunci ML-DSA-87 baharu, menandatangani `attestMessage` kontrak itu
sendiri untuk sistem dan hari bacaan terbaharu yang diterima, dengan nilai tertinggi yang dibenarkan, dan bertanya
kepada prakompil `pqcVerify` rantaian: sah, untuk kunci pemalsu. Kemudian ia menjalankan `Mentari.attest` dengan
tandatangan itu sebagai `eth_call`, tanpa dompet dan tanpa transaksi. Kontrak menolak: `BadSignature(<meter sistem
itu>)`. Setiap hari lepas sudah diattest, jadi panggilan itu dijalankan satu blok sebelum bacaan sebenar, semasa hari
itu masih terbuka dan hanya semakan tandatangan yang tinggal ([keputusan 0045](docs/decisions/0045-forge-a-meter-reading.md)).

Butang curi dikira dalam had 5 tekanan sejam yang sama dengan butang lain. Pemalsuan berjalan dalam pelayar anda dan
membaca RPC awam, jadi tiada had pelayan.

## Butiran tapak, dimeterai kepada pendaftar

Daftar sijil sebenar mengetahui lokasi dan pemilik setiap tapak penjana: di bawah I-REC Standard, penerbit mendaftar
peranti pengeluaran dan pemiliknya, dan sijil menyatakan di mana elektrik dijana ([sumber](https://www.trackingstandard.org/product-code/electricity/)).
Nama pemilik dan alamat bumbung rumah ialah data peribadi, jadi Mentari menyimpannya di luar rantaian dan tidak dalam teks biasa
([keputusan 0046](docs/decisions/0046-sealed-site-details.md)):

1. Pendaftar menerbitkan kunci ML-KEM-1024 dalam daftar kunci KEM QoreChain dengan satu `MsgRegisterKEMKey`
   bertandatangan hibrid ([`D9D48440…`](https://explore.qore.network/tx/D9D48440058A7D243E780E1EB739F2A6EA534A611C0227925657AA173A35DBB4?network=testnet)).
2. `pnpm seal` membaca semula kunci itu dari rantaian dan memeterai pemilik dan alamat setiap sistem kepadanya dengan
   `@qorechain/qoreseal`. Sampulnya ada dalam [`evidence/seal/`](evidence/seal/); butirannya sendiri tidak pernah masuk
   git. Setiap sampul terikat pada rantaian ini, kontrak ini dan tapaknya, jadi ia tidak boleh dijadikan sampul tapak lain.
3. Satu transaksi Native bertandatangan hibrid daripada pendaftar menyauhnya: memonya ialah SHA-256 senarai sampul
   ([`578D3B2B…`](https://explore.qore.network/tx/578D3B2BB944A5587856B9124AE6221B994366D98B147B7E9B7E42E870E471D9?network=testnet), blok 11146885).

Di [Verify](https://mentari.sasateguh.com/verify#sealed) pelayar anda membaca kunci pendaftar dan sauh dari rantaian,
mencincang setiap sampul dan menyemak ia dialamatkan kepada kunci itu. "Buka sampul contoh" menyahsulit contoh yang
dimeterai kepada pendaftar dan kepada kunci yang sengaja diterbitkan dalam [`config/seal.json`](config/seal.json).
Sampul sebenar hanya terbuka dengan benih QoreSeal pendaftar (`pnpm seal-seed`), dan hanya dalam pelayar. `pnpm verify`
menjalankan semakan yang sama. Kapasiti, bacaan dan kunci meter kekal awam, jadi sesiapa masih boleh menyemak sijil.
Butiran tapak itu rekaan, kerana meternya disimulasi.

## Model ancaman, ringkas

- **Kunci klasik yang bocor.** Cetakan perlu tandatangan ML-DSA-87 meter, disemak dalam rantai. Kunci klasik sahaja
  tidak mencetak apa-apa, dan rantai menolak transaksi EVMnya selagi akaun tiada tetingkap terbuka (kes I). Dengan
  kunci itu sahaja, akaun yang ada kunci ML-DSA-87 tidak boleh menghantar uqor, membuka tetingkap atau menggantikan
  kunci itu (kes K).
- **Penerima tanpa kunci pasca-kuantum.** Akaun tanpa kunci berdaftar boleh dituntut oleh sesiapa yang memecahkan kunci
  klasiknya dahulu. Jadi `transfer` menolak akaun begitu.
- **Suntikan JSON melalui memo.** Memo dihadkan kepada 40 aksara daripada `[A-Za-z0-9 .:/#-]` dan nota dibina daripada
  medan bertaip, jadi memo tidak boleh mengubah mesej yang dihantar kepada kontrak Native.
- **Jambatan yang gagal atau senyap.** Balasan kosong atau tidak boleh dibaca, atau id resit yang tidak baharu,
  membalikkan persaraan.
- **Penyalahgunaan butang demo.** Satu permintaan pada satu masa, 5 setiap IP sejam, 150 sehari, lantai baki 120 QOR, dan suis henti, semuanya
  dalam [`config/limits.json`](config/limits.json).

Versi penuh dengan sumber (dalam bahasa Inggeris): [`docs/threat-model.md`](docs/threat-model.md).

## Had

- **Meter disimulasi.** Bacaan datang daripada model jam matahari berbenih. Tandatangan, kontrak dan rantai adalah
  sebenar; panel solarnya tidak.
- **Testnet sahaja.** Ini demo di testnet Diana, bukan skim sijil yang diiktiraf, dan sijilnya tiada nilai.
- **Pihak Native merekod, bukan menguatkuasa, dalam v1 dan dalam `MentariV2Receipts`.** `qday-receipts` ialah buku resit
  kongsi dari bengkel. Sesiapa boleh menulis kepadanya; resit Mentari ialah yang pengirimnya kontrak Mentari. Kontrak Native
  milik Mentari sendiri, yang menguatkuasa peraturan vintaj, hidup sejak 21:15 UTC 2 Disember, beberapa jam sebelum tutup, jadi ia
  baru berjalan sebentar
  ([v2](#mentari-v2-tandatangan-ml-dsa-87-pemegang-ialah-kuasanya)).
- **`retire` dan `transfer` v1 bertindak untuk `msg.sender`.** Rantaian menghalang kunci klasik sahaja daripada
  menggunakannya (tiada EVM window, kes I dan K). Dalam v2, tandatangan ML-DSA-87 pemegang diperlukan.
- **Laluan dompet berjalan sekali dengan sambungan QoreX sebenar, melalui skrip, bukan tangan manusia.** "Bersarakan
  dari dompet anda sendiri" menyerahkan satu `MsgCrossVMCall` ke `Mentari.retire` kepada QoreX; QoreX menandatanganinya
  dengan tandatangan hibrid ML-DSA-87 dan menghantarnya di lorong Native. Pada 2 Disember 2026 sambungan QoreX 0.4.6 dari
  Chrome Web Store, dalam Playwright Chromium dengan dompet ujian baharu, bersambung di laman awam, mendaftar kunci
  ML-DSA-87 sendiri, dan menandatangani retire itu:
  [`39F0487E…A533`](https://explore.qore.network/tx/39F0487E0B4258173A94014E49A4DF5A0F8FEAAB0E44C670733C4997A26EA533?network=testnet),
  blok 11,147,525, code 0, `PQCHybridSignature`; persaraan 37 → 38 dan resit 122 → 123
  ([Verify n=38](https://mentari.sasateguh.com/verify?n=38), [`evidence/qorex-real.json`](evidence/qorex-real.json)).
  Suis testnet QoreX tersembunyi: ketik label versinya 7 kali, kemudian "Switch to testnet (diana)". Larian awal memakai
  dompet tiruan (`pnpm wallet-run`, [`evidence/wallet-native.json`](evidence/wallet-native.json)). QoreX menyimpan akaun
  Native dan akaun EVM yang berasingan, dan laluan ini menggunakan akaun Native
  ([ADR 0042](docs/decisions/0042-wallet-retires-through-the-native-lane.md)). "Retire now" tidak memerlukan dompet.
- **Tiada audit profesional.** Kontrak ada ujian, fuzz dan invarian, dan audit QCAI dijawab satu demi satu dalam
  [`docs/AUDIT.md`](docs/AUDIT.md); tiada firma manusia mengauditnya.

## Pendedahan AI

Saya membina Mentari dengan ejen pengekodan AI (Claude Code). Hampir semua kod, ujian, dokumen dan imej dalam repo ini
dijana oleh mereka, dalam saluran kerja yang saya bina dan di bawah peraturan yang saya tetapkan, dan disemak oleh gerbang automatik serta ejen penyemak berasingan
sebelum setiap komit diterima. [`AI_USAGE.md`](AI_USAGE.md) menerangkan aliran kerja, hasil yang dijana dan sumbangan saya.

## Kredit

- Contoh bengkel QoreChain dalam [qorechain/build-before-qday](https://github.com/qorechain/build-before-qday)
  (Apache-2.0): `workshop-2/01-qday-vault` untuk corak `pqcVerify` dan `pqcKeyStatus`, dan `workshop-3/02-cross-vm` untuk
  panggilan jambatan dan buku resit. Lihat [NOTICE](NOTICE).
- `@qorechain/sdk`, [Foundry](https://github.com/foundry-rs/foundry) dan forge-std, [Vite](https://vite.dev),
  [React](https://react.dev), [wagmi](https://wagmi.sh), [RainbowKit](https://rainbowkit.com),
  [vitest](https://vitest.dev), [Playwright](https://playwright.dev), TypeScript dan tsx.
- Fon: [Bricolage Grotesque](https://github.com/ateliertriay/bricolage), [Instrument Sans](https://github.com/Instrument/instrument-sans)
  dan [IBM Plex Mono](https://github.com/IBM/plex), semuanya di bawah SIL Open Font License 1.1, dari pakej Fontsource
  di laman dan dari `deck/fonts/` (bersama fail lesen) dalam slaid.
- Muzik dalam video demo oleh Sascha Ende, [ende.app](https://ende.app) (CC BY 4.0). Narasinya ialah klon AI suara saya
  sendiri ([keputusan 0032](docs/decisions/0032-demo-video.md)).

## Lesen

[Apache-2.0](LICENSE). Kredit untuk corak yang diadaptasi dan pakej pihak ketiga ada dalam [NOTICE](NOTICE).

## Bekerja dengan Sasa Teguh

Saya membina projek ini. Saya menjalankan [Sasa Teguh](https://sasateguh.com), studio di Malaysia yang membina laman web yang ditemui di Google dan dalam jawapan AI, dan memasang sistem seperti ini untuk perniagaan.

[Tempah panggilan](https://sasateguh.com/book) · hello@sasateguh.com · [Lagi daripada Sasa Teguh](https://github.com/sasateguh)
