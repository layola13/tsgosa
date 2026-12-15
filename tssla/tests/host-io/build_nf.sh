#!/bin/bash
set -e
X=/media/vdb/sunny/sagrep-nfaults
cd "$X"
export HOME="$X/home"
export SA_STD_DIR=/media/vdb/sunny/fifo-land/sci-own/sa_std
export PATH=/tools/zig:$PATH
cp translate.mjs tssla-nf/translate.mjs
node tssla-nf/translate.mjs sagrep.ts sagrep-nf.sa
env -u SA_PLUGIN_DEV /media/vdb/sunny/fifo-land/sci-own/zig-out/bin/sa build sagrep-nf.sa -o sagrep-nf
ls -la sagrep-nf
echo BUILD_NF_DONE
