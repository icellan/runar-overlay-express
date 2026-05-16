#!/bin/bash
# Bootstrap a regtest environment for a Runar overlay app.
#
# Prerequisites:
#   - Regtest node running on localhost:18332 (RPC bitcoin:bitcoin)
#   - MongoDB running on localhost:27017 (or set MONGODB_URI)
#
# Usage:
#   OVERLAY_DIR=../overlay ./start.sh
#
# Optional env vars:
#   OVERLAY_DIR      Path to the overlay package (defaults to ./overlay)
#   OVERLAY_CMD      Command to start the overlay (defaults to "npx tsx watch src/index.ts")
#   RPC_URL          Regtest RPC URL (defaults to http://localhost:18332)
#   RPC_USER / RPC_PASS  RPC creds (default bitcoin / bitcoin)
#   MONGODB_URI      Mongo URI (defaults to mongodb://localhost:27017)
#   OVERLAY_PRIVATE_KEY  64-char hex; auto-generated if unset

set -e

OVERLAY_DIR=${OVERLAY_DIR:-./overlay}
OVERLAY_CMD=${OVERLAY_CMD:-"npx tsx watch src/index.ts"}
RPC_URL=${RPC_URL:-http://localhost:18332}
RPC_USER=${RPC_USER:-bitcoin}
RPC_PASS=${RPC_PASS:-bitcoin}
MONGODB_URI=${MONGODB_URI:-mongodb://localhost:27017}

rpc() {
  curl -s -u "$RPC_USER:$RPC_PASS" \
    --data-binary "{\"jsonrpc\":\"1.0\",\"id\":\"dev\",\"method\":\"$1\",\"params\":[$2]}" \
    -H 'Content-Type: application/json' "$RPC_URL" 2>/dev/null
}

echo "=== Runar Overlay Regtest Environment ==="
echo ""

echo -n "Regtest node... "
RESULT=$(rpc getblockcount "")
HEIGHT=$(echo "$RESULT" | grep -o '"result":[0-9]*' | grep -o '[0-9]*')
if [ -z "$HEIGHT" ]; then
  echo "NOT RUNNING"
  echo "  Start a BSV regtest node on $RPC_URL"
  exit 1
fi
echo "OK (height: $HEIGHT)"

if [ "$HEIGHT" -lt 101 ]; then
  NEEDED=$((101 - HEIGHT))
  echo "  Mining $NEEDED blocks for coinbase maturity..."
  rpc generate "$NEEDED" > /dev/null
fi

echo -n "MongoDB... "
if mongosh --quiet --eval "db.runCommand({ping:1})" "$MONGODB_URI" > /dev/null 2>&1; then
  echo "OK"
else
  echo "NOT RUNNING"
  echo "  Start with: docker compose -f \$(dirname \$0)/docker-compose.yml up -d"
  exit 1
fi

echo ""

if [ ! -d "$OVERLAY_DIR" ]; then
  echo "OVERLAY_DIR=$OVERLAY_DIR does not exist"
  exit 1
fi

echo "Starting overlay in regtest mode (cwd=$OVERLAY_DIR)..."
cd "$OVERLAY_DIR"
if [ ! -d "node_modules" ]; then
  npm install
fi

OVERLAY_PRIVATE_KEY=${OVERLAY_PRIVATE_KEY:-$(openssl rand -hex 32)}

REGTEST=true \
  MONGODB_URI="$MONGODB_URI" \
  OVERLAY_PRIVATE_KEY="$OVERLAY_PRIVATE_KEY" \
  RPC_URL="$RPC_URL" \
  RPC_USER="$RPC_USER" \
  RPC_PASS="$RPC_PASS" \
  $OVERLAY_CMD &

OVERLAY_PID=$!

echo ""
echo "Overlay PID: $OVERLAY_PID"
echo "Press Ctrl+C to stop."

trap "kill $OVERLAY_PID 2>/dev/null; exit 0" INT TERM
wait $OVERLAY_PID
