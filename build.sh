#!/bin/sh
# src の部品をつないで、index.html（公開用）と dist/artifact.html（Claude のページ用）を作る
cd "$(dirname "$0")" || exit 1
mkdir -p dist
{ cat src/0_head.html src/1_vehicles.js src/2_art.js src/3_engine.js src/4_main.js; printf '</script></body></html>\n'; } > dist/artifact.html
# 公開用にだけ、ホーム画面のアイコンとオフラインのしくみを足す
awk '/<meta name="apple-mobile-web-app-capable"/{print; while((getline l < "src/pwa_head.html")>0) print l; next} /^<\/script><\/body><\/html>$/{print "</script>"; while((getline l < "src/pwa_foot.html")>0) print l; print "</body></html>"; next} {print}' dist/artifact.html > index.html
wc -c index.html dist/artifact.html
