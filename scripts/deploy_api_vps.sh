#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_TARGET="${1:-${DEPLOY_SSH_TARGET:-root@brrm.vlah.me}}"
REMOTE_DIR="${DEPLOY_REMOTE_DIR:-/opt/chorde-api}"
API_HOST="${CHORDE_API_HOST:-chorde-api.vlah.me}"
CORS_ORIGIN="${CORS_ORIGIN:-https://shonegrad.github.io}"
EDGE_DOCKER_NETWORK="${EDGE_DOCKER_NETWORK:-o9k_default}"
SSH_OPTS="${DEPLOY_SSH_OPTS:--o StrictHostKeyChecking=accept-new}"

# shellcheck disable=SC2206
SSH_OPTS_ARR=($SSH_OPTS)

echo "Deploy target : $SSH_TARGET"
echo "Remote path   : $REMOTE_DIR"
echo "API host      : $API_HOST"
echo "CORS origin   : $CORS_ORIGIN"
echo "Edge network  : $EDGE_DOCKER_NETWORK"

echo "Building @chorde/shared and @chorde/api locally..."
(cd "$ROOT_DIR" && npm run build -w @chorde/shared && npm run build -w @chorde/api)

ssh "${SSH_OPTS_ARR[@]}" "$SSH_TARGET" "mkdir -p '$REMOTE_DIR/packages/shared' '$REMOTE_DIR/packages/api'"

rsync -az --delete \
  -e "ssh $SSH_OPTS" \
  "$ROOT_DIR/packages/shared/package.json" \
  "$ROOT_DIR/packages/shared/dist" \
  "$SSH_TARGET:$REMOTE_DIR/packages/shared/"

rsync -az --delete \
  -e "ssh $SSH_OPTS" \
  "$ROOT_DIR/packages/api/package.json" \
  "$ROOT_DIR/packages/api/dist" \
  "$SSH_TARGET:$REMOTE_DIR/packages/api/"

rsync -az --delete \
  -e "ssh $SSH_OPTS" \
  "$ROOT_DIR/deploy/" \
  "$SSH_TARGET:$REMOTE_DIR/deploy/"

ssh "${SSH_OPTS_ARR[@]}" "$SSH_TARGET" \
  "REMOTE_DIR='$REMOTE_DIR' CHORDE_API_HOST='$API_HOST' CORS_ORIGIN='$CORS_ORIGIN' EDGE_DOCKER_NETWORK='$EDGE_DOCKER_NETWORK' bash -s" <<'EOF'
set -euo pipefail

docker network inspect "$EDGE_DOCKER_NETWORK" >/dev/null 2>&1 || docker network create "$EDGE_DOCKER_NETWORK" >/dev/null

cd "$REMOTE_DIR/deploy/api"
CHORDE_API_HOST="$CHORDE_API_HOST" \
CORS_ORIGIN="$CORS_ORIGIN" \
EDGE_DOCKER_NETWORK="$EDGE_DOCKER_NETWORK" \
docker compose -p chorde-api up -d --build --force-recreate

echo "Waiting for chorde_api health check..."
for attempt in $(seq 1 15); do
  if docker exec chorde_api node -e "fetch('http://127.0.0.1:3001/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" 2>/dev/null; then
    echo "chorde_api is healthy!"
    docker exec chorde_api node -e "fetch('http://127.0.0.1:3001/health').then((r) => r.text()).then(console.log)"
    docker exec chorde_api node -e "fetch('http://127.0.0.1:3001/api/sources').then((r) => r.text()).then(console.log)"
    exit 0
  fi
  sleep 2
done

echo "chorde_api failed health check; recent logs:"
docker logs --tail 40 chorde_api
exit 1
EOF
