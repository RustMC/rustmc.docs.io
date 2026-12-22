#!/usr/bin/env bash
# Tests the Rust mesher and builds it for the browser.
set -euo pipefail
cd "$(dirname "$0")/../mesher"
cargo test --release --quiet
cargo build --release --target wasm32-unknown-unknown --lib --quiet
cp "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/release/world_mesher.wasm" ../site/public/world/mesher.wasm
