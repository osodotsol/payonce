# The receipt contract, built again: 29 and 30 Dec 2026

The deployed contract has the wasm hash `90f71f4c76a7a80a3f3a1544300674d44253fe0863220808b3fb257c99e92dd3` (recorded on 24 Dec in
[receipt-contract-token.md](receipt-contract-token.md)). Built again from
this source with the same compiler, on Windows and on Linux, it has the same hash.

```powershell
stellar contract build --locked
```

With Stellar CLI 30.1.0:

| System | Rust | Wasm hash | Same as deployed |
| --- | --- | --- | --- |
| Windows 11 | 1.99.1 | `90f71f4c76a7a80a3f3a1544300674d44253fe0863220808b3fb257c99e92dd3` (2540 bytes) | Yes |
| Linux (Ubuntu on WSL 2), a new Rust installation | 1.99.1 | `90f71f4c76a7a80a3f3a1544300674d44253fe0863220808b3fb257c99e92dd3` (2540 bytes) | Yes |
| Linux, GitHub Actions, [run 52480928324](https://github.com/osodotsol/payonce/actions/runs/52480928324) | 1.101.0 | `f31e2aad89677b6b8ca78d2861b489a66b2326fe6a3079527e251c00c98547b6` (2578 bytes) | No |
| Linux, GitHub Actions, [run 53105524364](https://github.com/osodotsol/payonce/actions/runs/53105524364), 1 Jan 2027 | 1.99.1 | `90f71f4c76a7a80a3f3a1544300674d44253fe0863220808b3fb257c99e92dd3` | Yes |

So the compiler's version makes the difference. `rust-toolchain.toml` pins 1.99.1, and CI now fails if the hash is another one.
