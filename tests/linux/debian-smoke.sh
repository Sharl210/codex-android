#!/bin/bash
# Run inside a disposable Codex Linux environment.
set -euo pipefail
test "$(cut -d. -f1 /etc/debian_version)" = 13
test -s /etc/ssl/certs/ca-certificates.crt
getconf GNU_LIBC_VERSION
dpkg --print-architecture
work=$(mktemp -d /work/ce-check-XXXXXXXX)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
printf '文件\n' | grep 文件
if [[ ${1:-} == --packages ]]; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get -o APT::Update::Error-Mode=any update
    apt-get install --no-install-recommends -y ca-certificates python3 python3-venv git sqlite3 nodejs npm build-essential cmake rustc golang-go
    git init -q .
    git status --porcelain
    python3 -m venv venv
    venv/bin/python -c "import sqlite3; assert sqlite3.connect(':memory:').execute('select 1').fetchone()[0] == 1"
    test "$(sqlite3 :memory: 'select 1')" = 1
    npm --version
    node -e 'require("http").createServer((req,res)=>res.end("ok")).listen(0,"127.0.0.1",function(){const s=this;require("http").get({host:"127.0.0.1",port:s.address().port},r=>{r.resume();r.on("end",()=>s.close())})})'
    printf 'cmake_minimum_required(VERSION 3.16)\nproject(smoke C CXX)\nadd_executable(hello main.cpp)\n' > CMakeLists.txt
    printf 'int main(){return 0;}\n' > main.cpp
    cmake -S . -B build
    cmake --build build
    ./build/hello
    printf 'fn main(){}\n' > smoke.rs
    rustc smoke.rs
    ./smoke
    printf 'package main\nfunc main(){}\n' > main.go
    go run main.go
fi
echo PASS
