#!/bin/bash
# Speaks three sentences with espeak-ng and shows what the running site hears. Uses three voice clips of the free limit.
#   scripts/check-voice.sh https://twiggy-genie-neon-pi.vercel.app
set -euo pipefail
URL=${1:?Give the site address}
TOKEN=$(curl -sSf -X POST "$URL/api/eval/token" -H "Content-Type: application/json" -d '{"diet":"veg","city":"Pune"}' | jq -r .token)
hear() {
  espeak-ng -v "$1" -s 135 -w /tmp/clip.wav "$2"
  echo "said:  $2"
  echo "heard: $(curl -sS -X POST "$URL/api/speech" -H "Authorization: Bearer $TOKEN" -H "Content-Type: audio/wav" --data-binary @/tmp/clip.wav)"
}
hear en-gb "Order something spicy under three hundred rupees, no peanuts"
hear hi "कुछ तीखा चाहिए, मूंगफली नहीं"
# Half a second of silence must not become words.
head -c 16000 /dev/zero | ffmpeg -loglevel error -y -f s16le -ar 16000 -ac 1 -i - /tmp/silence.wav
echo "silence: $(curl -sS -X POST "$URL/api/speech" -H "Authorization: Bearer $TOKEN" -H "Content-Type: audio/wav" --data-binary @/tmp/silence.wav)"
