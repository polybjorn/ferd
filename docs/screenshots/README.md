# Screenshots

How to run Ferd with demo data and take a screenshot of it. The repo keeps no screenshots; the example here is `route.png`, a route detail page with its elevation profile.

Use PNG, 1600x1080, with no window frame or shadow margin. The screenshot is one image split by a diagonal: light mode in the top-left half, dark mode in the bottom-right half, same view in both, with 16 px rounded corners cut in as transparent pixels (GitHub strips CSS from a README, so the rounding has to live in the file). See [Light/dark composite](#lightdark-composite) and [Rounded corners](#rounded-corners).

## Demo data

Capture from a throwaway instance loaded with the demo dataset, never from a real account. `scripts/demo-data.py` writes an import zip with invented places, four synthetic routes with elevation (one planned, three completed), and visit and completion dates across 2023-2025 so History has several years. Nothing in it is real geography beyond the base map it sits on. The screenshot uses this default set. `--large` adds what a preview needs to exercise the map, and is not for screenshots: a dense region of about 150 places for clustering, invented places in real cities in seven countries for Visited countries, three areas (Lake Basin holds places and a route) and four more routes, one of them 72 km long.

From the repo root:

```sh
D=/tmp/ferd-demo; mkdir -p "$D"
cat > "$D/config.json" <<EOF
{
  "bind": "127.0.0.1:8092",
  "db_path": "$D/app.db",
  "data_dir": "$D",
  "static_dir": "$PWD",
  "manifest_cmd": "$PWD/scripts/gpx-manifest.sh",
  "initial_user": "demo",
  "initial_password": "demo-password-1",
  "secure_cookies": false
}
EOF
[ -f site-config.json ] || cp site-config.example.json site-config.json
python3 scripts/demo-data.py -o "$D/demo.zip"
python3 tools/api.py --config "$D/config.json" &

curl -s -c "$D/jar" -H 'Content-Type: application/json' \
  -d '{"username":"demo","password":"demo-password-1"}' http://127.0.0.1:8092/api/login
curl -s -b "$D/jar" -H 'Content-Type: application/zip' \
  --data-binary @"$D/demo.zip" 'http://127.0.0.1:8092/api/me/import?mode=replace'
```

The import answers with `"places": 8, "gpx": 4` and `"manifest": {"ran": true, ...}`. Open http://127.0.0.1:8092, sign in as `demo`, and set the browser window so the page is 1600x1080.

Capture Ridge Climb's detail page (`#/routes/route/Demo%20Highlands%2FRidge%20Climb`), which shows its elevation profile.

The demo user stays local and unpublished. When done, stop the server and `rm -rf /tmp/ferd-demo`.

## Light/dark composite

Take the same view twice, once with Settings > Appearance > Mode on Light and once on Dark, without moving the map in between. Save them as `light.png` and `dark.png`, both 1600x1080. Then, with ImageMagick 7:

```sh
magick -size 1600x1080 xc:black -fill white -draw "polygon 1600,0 1600,1080 0,1080" mask.png
magick light.png dark.png mask.png -composite route.png
```

The mask's white triangle (bottom-right) takes the dark capture, the black one keeps the light capture. On ImageMagick 6, use `convert` in place of `magick`.

Then round the corners of the result, as below.

### Rounded corners

Cut a 16 px corner radius into the composite as its alpha channel:

```sh
magick -size 1600x1080 xc:black -fill white -draw "roundrectangle 0,0 1599,1079 16,16" round.png
magick route.png -alpha off round.png -compose CopyOpacity -composite route.png
```

Only the corner pixels change. To keep the file small without touching any other pixel, recompress it losslessly with `oxipng -o 4 --strip safe route.png`. A fresh capture can go through `pngquant 256` first instead.
