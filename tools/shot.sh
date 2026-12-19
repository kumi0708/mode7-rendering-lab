#!/bin/sh
# 使い方: tools/shot.sh "<クエリ>" <出力png> [幅] [高さ]
# ローカルサーバー (python3 -m http.server 8777) を起動した状態で実行する
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
W=${3:-1280}; H=${4:-720}
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=$W,$H --virtual-time-budget=6000 \
  --screenshot="$2" "http://127.0.0.1:8777/?$1" >/dev/null 2>&1
