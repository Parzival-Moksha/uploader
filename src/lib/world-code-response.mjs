// Shared by both Next routes and the demo server. The downloadable Oasis ships src/lib, not scripts/demo.
export const PUBLIC_CODES_ONLY_HEADER = 'x-oasis-public-codes-only'
export const WORLD_CODE_HEADER = 'x-oasis-world-code'
export const NO_WORLD_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }

// The same page for a wrong code, a stopped code and a temporary wait, even when requests arrive together.
export const NO_WORLD_PAGE = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>The Oasis</title>
<style>
body { margin:0; color:#f1e6c8; background:#171525; font:1rem/1.5 system-ui,sans-serif }
main { min-height:100vh; display:grid; place-content:center; padding:24px; text-align:center; box-sizing:border-box }
h1 { font-size:1.55rem; margin:0 }
p { margin:1em auto; max-width:32em }
</style></head>
<body><main><h1>This link does not open a world.</h1>
<p>Ask the person who sent it for a new one, or try again in a minute.</p></main></body></html>`
