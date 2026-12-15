#!/bin/bash
set -e
X=/media/vdb/sunny/sagrep-nfaults
cd "$X"
export HOME="$X/home"
export SA_STD_DIR=/media/vdb/sunny/fifo-land/sci-own/sa_std
export PATH=/tools/zig:$PATH
mkdir -p tssla-base && cp translate-base.mjs tssla-base/translate.mjs && cp tssla/map-tsrs-type.mjs tssla/repr.mjs tssla/tssla_bridge.node tssla-base/
node tssla-base/translate.mjs sagrep.ts sagrep-base.sa
env -u SA_PLUGIN_DEV /media/vdb/sunny/fifo-land/sci-own/zig-out/bin/sa build sagrep-base.sa -o sagrep-base
mkdir -p tssla-nf && cp translate.mjs tssla-nf/translate.mjs && cp tssla/map-tsrs-type.mjs tssla/repr.mjs tssla/tssla_bridge.node tssla-nf/
node tssla-nf/translate.mjs sagrep.ts sagrep-nf.sa
env -u SA_PLUGIN_DEV /media/vdb/sunny/fifo-land/sci-own/zig-out/bin/sa build sagrep-nf.sa -o sagrep-nf
ls -la sagrep-base sagrep-nf
ldd sagrep-nf
echo BUILD_DONE
