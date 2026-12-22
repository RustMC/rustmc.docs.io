#!/usr/bin/env bash
# Join the rendered pictures into the videos the site serves.
# Why two formats: AV1 is small, H.264 plays where AV1 does not.
#   film.sh film | film.sh progress blog download
set -euo pipefail
cd "$(dirname "$0")/.."
out=site/public/film
mkdir -p "$out"
av1=(-c:v libsvtav1 -preset 5 -g 96 -pix_fmt yuv420p)
h264=(-c:v h264_nvenc -preset p7 -rc vbr -b:v 0 -pix_fmt yuv420p -movflags +faststart)  # needs an NVIDIA card
for name in "$@"; do
  shots=.cache/film
  if [ "$name" = film ]; then
    # Shots melt into each other over half a second.
    ffmpeg -v error -y \
      -framerate 24 -i $shots/1-dawn/%04d.png -framerate 24 -i $shots/2-sign/%04d.png -framerate 24 -i $shots/3-world/%04d.png \
      -framerate 24 -i $shots/4-mine/%04d.png -framerate 24 -i $shots/5-night/%04d.png \
      -filter_complex "[0][1]xfade=duration=0.5:offset=5.5[a];[a][2]xfade=duration=0.5:offset=11[b];[b][3]xfade=duration=0.5:offset=18.5[c];[c][4]xfade=duration=0.5:offset=25,fade=in:0:12,fade=out:st=29.2:d=0.8,split=3[x][m][n];[m]scale=1920:-2:flags=lanczos[y];[n]scale=1920:-2:flags=lanczos[z]" \
      -map "[x]" "${av1[@]}" -crf 34 "$out/film-4k.webm" -map "[y]" "${av1[@]}" -crf 26 "$out/film.webm" -map "[z]" "${h264[@]}" -cq 23 "$out/film.mp4"
  else
    ffmpeg -v error -y -framerate 24 -i "$shots/$name/%04d.png" "${av1[@]}" -crf 27 "$out/$name.webm" "${h264[@]}" -cq 23 "$out/$name.mp4"
  fi
  ls -la "$out/$name".*
done
