#!/bin/bash
# Places and cancels one order on a running site with the official MCP Inspector. Uses no AI.
#   scripts/check-mcp.sh https://twiggy-genie-neon-pi.vercel.app
set -euo pipefail
URL=${1:?Give the site address}
TOKEN=$(curl -sSf -X POST "$URL/api/eval/token" -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | jq -r .token)

mcp() { npx -y @modelcontextprotocol/inspector@2.20.0 --cli "$URL/mcp" --transport http --header "Authorization: Bearer $TOKEN" --method "$@"; }
call() { local tool=$1; shift; local args=(); for a in "$@"; do args+=(--tool-arg "$a"); done; mcp tools/call --tool-name "$tool" "${args[@]}"; }
expect() { if [[ "$2" == *"$3"* ]]; then echo "ok    $1"; else echo "FAIL  $1: wanted $3, got $2"; exit 1; fi; }

expect "lists 8 tools" "$(mcp tools/list | jq '.tools | length')" 8
expect "refuses a request with no token" "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL/mcp")" 401
DISH=$(call search_restaurants query=dosa max_price=300 | jq -r '.structuredContent.restaurants[0].dishes[0].dish_id')
expect "search finds a dish" "$DISH" D
expect "add_to_cart" "$(call add_to_cart "dish_id=$DISH" | jq -r '.structuredContent.items[0].dish_id')" "$DISH"
expect "refuses a made-up confirmation" "$(call place_order confirmation_id=cnf_made_up || true)" '"isError": true'
ID=$(call preview_order | jq -r .structuredContent.confirmation_id)
expect "preview gives an id" "$ID" cnf_
ORDER=$(call place_order "confirmation_id=$ID" | jq -r .structuredContent.order_id)
expect "place_order" "$ORDER" ord_
expect "refuses the same id twice" "$(call place_order "confirmation_id=$ID" || true)" '"isError": true'
expect "track_order" "$(call track_order "order_id=$ORDER" | jq -r .structuredContent.status)" PLACED
expect "cancel_order" "$(call cancel_order "order_id=$ORDER" | jq -r .structuredContent.status)" CANCELLED
