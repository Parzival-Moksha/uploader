// The look of Receipts & Books in the four menu styles. The slips are paper in every one of them (in Terminal a screen's own
// kind of paper); what is around them is the style's. Blue is in and orange is out everywhere: checked for colour-blind eyes
// and for contrast on each style's ground (Parchment has darker steps of the same two).

const SERIF = "var(--font-cinzel), 'Palatino Linotype', Palatino, Georgia, serif"
const MONO = "var(--font-jetbrains-mono), ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace"

export const BOOKS_CSS = `
.bk { --in: #338ced; --out: #e76624; --ink: #f3efe6; --dim: rgba(243,239,230,0.74); --line: rgba(255,255,255,0.13); --card: rgba(255,255,255,0.045); --card-2: rgba(255,255,255,0.09); --edge: rgba(236,201,120,0.3); --hot: #f0cd7c; --on-hot: #201503;
  --paper: #fbf6ea; --paper-2: #efe6d2; --pink: #2b241b; --pdim: #6d6152; --face: ${SERIF}; --num: 'Segoe UI', system-ui, sans-serif; --slot: #07080b; --r: 6px;
  position: relative; display: flex; flex-direction: column; gap: 10px; height: 100%; min-height: 0; color: var(--ink); font-size: 14px; line-height: 1.35; text-align: left; text-shadow: none; font-variant-numeric: lining-nums; }
.bk[data-kit-style="forged"], .bk[data-kit-style="parchment"] { font-size: 16px; font-weight: 600; }
.bk[data-kit-style="glass"] { --ink: #f2f8ff; --dim: rgba(226,240,255,0.78); --line: rgba(190,225,255,0.18); --card: rgba(150,200,255,0.07); --card-2: rgba(150,205,255,0.16); --edge: rgba(150,215,255,0.34); --hot: #8fdcff; --on-hot: #04202e; --paper: #f6fbff; --paper-2: #dfecf8; --pink: #14202e; --pdim: #4d6075; --face: inherit; --slot: #050b14; --r: 12px; }
.bk-window[data-kit-style="parchment"] .kit-panel-title { font-size: 19px !important; font-weight: 800 !important; color: #1d0d02 !important; text-shadow: 0 0 4px #f8e8c2, 0 0 9px #f8e8c2, 0 0 16px #f8e8c2 !important; }
[data-books-screen] .bk-window:has(.bk[data-kit-style="parchment"]) { padding: 22px 34px !important; text-shadow: 0 0 5px #f6e3b8, 0 0 12px #f6e3b8; }
.bk[data-kit-style="parchment"] { --in: #1b5fb8; --out: #b8400a; --ink: #2c1505; --dim: #472809; --line: rgba(84,46,16,0.28); --card: rgba(255,246,222,0.42); --card-2: rgba(120,66,20,0.14); --edge: rgba(110,62,20,0.45); --hot: #7a2e0c; --on-hot: #fff3d6; --paper: #fffdf6; --paper-2: #f3e7cb; --slot: #3a2210; --r: 3px; }
.bk[data-kit-style="terminal"] { --ink: #c6fbd3; --dim: #86dba0; --line: rgba(34,197,94,0.28); --card: rgba(34,197,94,0.06); --card-2: rgba(34,197,94,0.16); --edge: rgba(34,197,94,0.5); --hot: #4ade80; --on-hot: #03130a; --paper: #0a1a10; --paper-2: #0f2717; --pink: #b8f8c8; --pdim: #7fd79a; --face: ${MONO}; --num: ${MONO}; --slot: #020503; --r: 0px; }
.bk *, .bk *::before, .bk *::after { box-sizing: border-box; }
.bk button { font: inherit; color: inherit; }
.bk .kit-btn { font-size: 12px; padding: 8px 14px; white-space: nowrap; }
.bk .kit-field select, .bk .kit-field input { font-size: 14px; }
.bk h2, .bk h3, .bk p { margin: 0; }
.bk :is(button, [tabindex="0"]):focus-visible { outline: 2px solid var(--hot); outline-offset: 2px; }
.bk-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; flex: none; }
.bk-window > .kit-panel-body { display: flex; flex-direction: column; overflow: hidden; } .bk-window .bk { flex: 1; height: auto; }
.bk-head .kit-tabs { min-width: 260px; }
.bk-head .kit-tab { padding: 9px 18px; font-size: 13px; }
.bk-where { margin-left: auto; display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--dim); } .bk-where select { max-width: 190px; } .bk[data-size="phone"] .bk-where { margin: 0; width: 100%; } .bk[data-size="phone"] .bk-where > span { white-space: nowrap; } .bk[data-size="phone"] .bk-where > :not(span) { flex: 1; min-width: 0; }
.bk-sample { font-size: 13px; color: var(--dim); }
.bk-trouble { font-size: 13px; color: var(--out); font-weight: 700; }
.bk-link { background: none; border: 0; padding: 2px; cursor: pointer; color: var(--hot); font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.bk-key { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; flex: none; }
.bk-key[data-kind="in"] { background: var(--in); } .bk-key[data-kind="out"] { background: var(--out); }

/* ── the page of receipts ── */
.bk-receipts { display: flex; gap: 16px; min-height: 0; flex: 1; }
.bk-side { width: 268px; flex: none; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; padding: 2px 8px 12px 2px; border-right: 1px solid var(--line); }
.bk-main { flex: 1; min-width: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; scrollbar-width: thin; padding: 2px 8px 30px 4px; }
.bk-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.bk-search { flex: 1 1 220px; }
.bk-dir svg { width: 13px; height: 13px; margin-right: 6px; vertical-align: -2px; fill: none; stroke: currentColor; stroke-width: 2; transition: transform 260ms cubic-bezier(0.2,1.3,0.4,1); }
.bk-dir svg[data-up="1"] { transform: rotate(180deg); }
.bk-under { padding: 12px 2px 4px; }
.bk-sum { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 20px; padding: 12px 2px 12px; font-size: 14px; color: var(--dim); }
.bk-sum b { color: var(--ink); font-size: 19px; font-variant-numeric: lining-nums tabular-nums; }

.bk-fold { border-bottom: 1px solid var(--line); }
.bk-fold-head, .bk-group-head { display: flex; align-items: center; gap: 8px; width: 100%; padding: 11px 4px; background: none; border: 0; cursor: pointer; text-align: left; font-weight: 700; }
.bk-fold-head:hover span { color: var(--hot); }
.bk-fold-head svg, .bk-group-head svg { width: 12px; height: 12px; flex: none; fill: none; stroke: var(--hot); stroke-width: 2.2; transition: transform 260ms cubic-bezier(0.2,1.3,0.4,1); }
[data-open="1"] > .bk-fold-head svg, .bk-group-head[aria-expanded="true"] svg { transform: rotate(90deg); }
.bk-fold-head em { margin-left: auto; font-style: normal; font-size: 12px; font-weight: 700; padding: 2px 8px; border-radius: 99px; background: var(--hot); color: var(--on-hot); white-space: nowrap; }
.bk-choices { display: flex; flex-wrap: wrap; gap: 6px; padding: 2px 2px 10px; }
.bk-choice { padding: 6px 11px; border-radius: var(--r); border: 1px solid var(--line); background: var(--card); cursor: pointer; font-size: 13px; transition: background 140ms, border-color 140ms, transform 140ms; }
.bk-choice:hover { background: var(--card-2); border-color: var(--edge); transform: translateY(-1px); }
.bk-choice[aria-pressed="true"] { background: var(--hot); border-color: var(--hot); color: var(--on-hot); font-weight: 700; }
.bk-two { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 0 2px 12px; }
.bk-two .kit-field input { padding: 7px 6px; font-size: 12.5px; }
.bk .kit-label, .bk .kit-hint { opacity: 1; color: var(--dim); font-size: 12px; }
.bk-cats { display: grid; gap: 2px; padding: 2px 0 10px; }
.bk-cat { position: relative; display: grid; grid-template-columns: 26px 1fr auto; align-items: center; gap: 2px 8px; padding: 6px 8px 7px 6px; border: 1px solid transparent; border-radius: var(--r); background: none; cursor: pointer; text-align: left; transition: background 140ms, border-color 140ms; }
.bk-cat[data-plain] { grid-template-columns: 1fr auto; padding-left: 10px; }
.bk-cat:hover { background: var(--card-2); }
.bk-cat[aria-pressed="true"] { border-color: var(--hot); background: var(--card-2); font-weight: 700; }
.bk-icon { display: inline-block; width: 1em; height: 1em; object-fit: contain; vertical-align: -0.16em; flex: none; }
.bk-cat-icon { font-size: 25px; line-height: 0; grid-row: span 2; transition: transform 240ms cubic-bezier(0.2,1.8,0.4,1); }
.bk-cat:hover .bk-cat-icon { transform: scale(1.3) rotate(-8deg); }
.bk-cat-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bk-cat-count { color: var(--dim); font-variant-numeric: lining-nums tabular-nums; font-size: 13px; }
.bk-cat-bar { grid-column: 2 / -1; height: 3px; border-radius: 2px; background: var(--line); overflow: hidden; }
.bk-cat-bar span { display: block; height: 100%; background: var(--hot); border-radius: 2px; transition: width 360ms cubic-bezier(0.2,0.9,0.25,1); }
.bk-range { padding: 4px 8px 12px; }
.bk-hist { display: flex; align-items: flex-end; gap: 2px; height: 44px; }
.bk-hist span { flex: 1; background: var(--line); border-radius: 2px 2px 0 0; transition: height 360ms cubic-bezier(0.2,0.9,0.25,1), background 200ms; }
.bk-hist span[data-on="1"] { background: var(--hot); }
.bk-slide { position: relative; height: 26px; }
.bk-slide::before, .bk-slide::after { content: ''; position: absolute; top: 11px; height: 4px; border-radius: 2px; }
.bk-slide::before { left: 0; right: 0; background: var(--line); } .bk-slide::after { left: var(--from); right: calc(100% - var(--to)); background: var(--hot); }
.bk-slide input { position: absolute; inset: 0; width: 100%; margin: 0; appearance: none; background: none; pointer-events: none; z-index: 1; }
.bk-slide input::-webkit-slider-thumb { appearance: none; pointer-events: auto; width: 20px; height: 20px; border-radius: 50%; background: var(--hot); border: 3px solid var(--on-hot); box-shadow: 0 0 0 1px var(--hot), 0 2px 6px rgba(0,0,0,0.5); cursor: grab; transition: transform 140ms; }
.bk-slide input::-webkit-slider-thumb:hover { transform: scale(1.18); }
.bk-slide input::-moz-range-thumb { pointer-events: auto; width: 15px; height: 15px; border-radius: 50%; background: var(--hot); border: 3px solid var(--on-hot); cursor: grab; }
.bk-ends { display: flex; justify-content: space-between; font-size: 12.5px; color: var(--dim); }
.bk .bk-clear { width: 100%; margin-top: 12px; }

/* ── slips ── */
.bk-group-head { position: sticky; top: -2px; z-index: 3; border-bottom: 1px solid var(--edge); background: var(--slot); padding: 9px 12px; margin-bottom: 12px; border-radius: var(--r) var(--r) 0 0; color: #f6efdf; }
.bk[data-kit-style="terminal"] .bk-group-head { color: var(--ink); }
.bk-group-head > i { flex: 1; } .bk-group-head span { font-variant-numeric: lining-nums tabular-nums; font-size: 13px; opacity: 0.9; }
.bk-group-head svg { stroke: #f0cd7c; }
.bk-list { position: relative; } .bk-group + .bk-group { margin-top: 10px; }
.bk-list[data-layout="slips"] .bk-items { display: grid; grid-template-columns: repeat(auto-fill, minmax(172px, 1fr)); gap: 20px 16px; padding: 6px 4px 16px; align-items: start; perspective: 900px; }
.bk-slip { display: block; width: 100%; padding: 0; border: 0; background: none; cursor: pointer; text-align: left; filter: drop-shadow(0 5px 7px rgba(0,0,0,0.38)); transition: transform 260ms cubic-bezier(0.2,1.5,0.4,1), filter 200ms; transform-origin: 50% 0; }
.bk-slip:nth-child(3n+1) { transform: rotate(-0.7deg); } .bk-slip:nth-child(3n) { transform: rotate(0.8deg); }
.bk-slip:hover, .bk-slip:focus-visible { transform: translateY(-9px) rotate(0deg) scale(1.045); filter: drop-shadow(0 16px 18px rgba(0,0,0,0.5)); z-index: 2; position: relative; }
.bk-slip:active { transform: translateY(-3px) scale(0.99); }
.bk[data-moves="0"] :is(.bk-slip, .bk-slip *, .bk-tr *) { transition: none; }
[data-waiting="1"] { visibility: hidden; }
.bk-paper { --z: 6px; display: flex; flex-direction: column; gap: 3px; padding: 0 13px 20px; color: var(--pink); background: linear-gradient(180deg, var(--paper), var(--paper) 55%, var(--paper-2)); font-family: ${MONO}; font-size: 12.5px; text-shadow: none; position: relative; overflow: hidden;
  -webkit-mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% 0 / calc(2 * var(--z)) 100%; mask: conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% 0 / calc(2 * var(--z)) 100%; }
.bk[data-kit-style="terminal"] .bk-paper { background: repeating-linear-gradient(0deg, rgba(34,197,94,0.05) 0 1px, transparent 1px 3px), linear-gradient(180deg, var(--paper-2), var(--paper)); box-shadow: inset 0 0 0 1px rgba(34,197,94,0.5); }
.bk-pic { display: block; height: 92px; margin: 0 -13px 9px; overflow: hidden; background: linear-gradient(140deg, var(--a), var(--b)); position: relative; }
.bk-pic > img { width: 100%; height: 100%; object-fit: cover; object-position: 50% 18%; display: block; transition: transform 500ms cubic-bezier(0.2,0.9,0.25,1); }
.bk-slip:hover .bk-pic > img { transform: scale(1.12); }
.bk-pic::after { content: ''; position: absolute; inset: 0; background: linear-gradient(105deg, transparent 38%, rgba(255,255,255,0.5) 50%, transparent 62%); transform: translateX(-110%); }
.bk-slip:hover .bk-pic::after { transform: translateX(110%); transition: transform 620ms ease-out; }
.bk-art { position: absolute; inset: 0; display: grid; place-items: center; font-size: 84px; filter: drop-shadow(0 5px 5px rgba(0,0,0,0.35)); transition: transform 320ms cubic-bezier(0.2,1.8,0.4,1); }
.bk-slip:hover .bk-art { transform: scale(1.22) rotate(-7deg); }
.bk-shop { font-family: var(--face); font-weight: 800; font-size: 15px; line-height: 1.2; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; min-height: 36px; }
.bk-when { display: flex; justify-content: space-between; gap: 8px; color: var(--pdim); font-size: 12px; white-space: nowrap; } .bk-when span:last-child { overflow: hidden; text-overflow: ellipsis; }
.bk-cut { height: 0; border-top: 1.5px dashed var(--pdim); opacity: 0.55; margin: 6px 0 4px; }
.bk-line { display: flex; align-items: baseline; gap: 6px; color: var(--pdim); font-size: 12px; } .bk-line i { flex: 1; border-bottom: 1.5px dotted var(--pdim); opacity: 0.5; }
.bk-total { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.05em; margin-top: 2px; } .bk-total b { font-size: 18px; letter-spacing: -0.02em; font-weight: 800; white-space: nowrap; }
.bk-paper[data-kind="in"] .bk-total b { color: #1b5fb8; } .bk[data-kit-style="terminal"] .bk-paper[data-kind="in"] .bk-total b { color: #6fb4ff; }
.bk-bars { display: block; height: 18px; margin: 7px 0 0; opacity: 0.78; }
.bk-note { white-space: normal; } .bk-by { color: var(--pdim); font-size: 12.5px; padding-top: 6px; }

/* ── as a list ── */
.bk-tr { display: grid; grid-template-columns: 44px 72px minmax(0,1fr) 118px 88px 112px; align-items: center; gap: 12px; width: 100%; padding: 6px 12px 6px 6px; background: none; border: 0; border-bottom: 1px solid var(--line); cursor: pointer; text-align: left; transition: background 140ms, transform 200ms cubic-bezier(0.2,0.9,0.25,1); border-radius: var(--r); }
.bk-tr:hover, .bk-tr:focus-visible { background: var(--card-2); transform: translateX(6px); }
.bk-td-pic { width: 40px; height: 40px; display: grid; place-items: center; overflow: hidden; border-radius: 6px; background: linear-gradient(140deg, var(--a), var(--b)); font-size: 34px; } .bk-td-pic img:not(.bk-icon) { width: 100%; height: 100%; object-fit: cover; }
.bk-td-date, .bk-td-cat, .bk-td-vat { color: var(--dim); font-size: 13px; white-space: nowrap; }
.bk-td-shop { font-weight: 700; font-size: 15px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .bk-td-shop small { font-weight: 400; color: var(--dim); font-size: 13px; margin-left: 10px; }
.bk-td-vat, .bk-td-sum { text-align: right; font-variant-numeric: lining-nums tabular-nums; } .bk-td-sum { font-weight: 800; font-size: 15px; }
.bk-more { display: block; margin: 18px auto; }
.bk-none, .bk-start { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 14px; text-align: center; padding: 50px 20px; } .bk-none > .bk-icon { font-size: 76px; } .bk-none b { font-size: 17px; }
.bk-start { flex: 1; } .bk-start h2 { font-family: var(--face); font-size: 27px; } .bk-start p { max-width: 46ch; color: var(--dim); font-size: 15px; }
.bk-start-slip { width: 210px; transform: rotate(-4deg); filter: drop-shadow(0 14px 16px rgba(0,0,0,0.45)); } .bk-start-slip .bk-paper { padding-top: 18px; }

/* ── the printer ── */
.bk-printer { position: relative; z-index: 4; margin-bottom: 12px; }
.bk-printer[data-torn="1"] .bk-slot { opacity: 0; transition: opacity 300ms; }
.bk-slot { position: relative; z-index: 2; display: flex; align-items: center; gap: 9px; height: 34px; padding: 0 14px; border-radius: 9px; background: linear-gradient(180deg, #3b3e46, #1a1c21 55%, #0d0e11); box-shadow: inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -7px 7px -3px #000, 0 6px 14px rgba(0,0,0,0.5); color: #fff6dd; font-size: 13px; font-weight: 700; }
.bk-slot i { width: 9px; height: 9px; border-radius: 50%; background: #5dff9b; box-shadow: 0 0 10px #5dff9b; animation: bk-blink 240ms steps(2) 5; }
@keyframes bk-blink { 50% { opacity: 0.2; } }
.bk-feed { overflow: hidden; margin-top: -4px; padding: 0 20px 14px; } .bk-printer[data-torn="1"] .bk-feed { overflow: visible; }
.bk-fresh { width: 196px; filter: drop-shadow(0 8px 9px rgba(0,0,0,0.4)); }

/* ── a receipt in the hand ── */
.bk-over { position: absolute; inset: -6px; z-index: 20; display: grid; place-items: center; padding: 14px; background: rgba(4,5,8,0.72); animation: bk-in 180ms ease-out; }
@keyframes bk-in { from { opacity: 0; } }
.bk-open { width: min(940px, 100%); max-height: 100%; display: flex; flex-direction: column; gap: 10px; outline: none; color: #f6efdf; }
.bk[data-kit-style="terminal"] .bk-open { color: var(--ink); }
.bk-open-head { display: flex; align-items: center; justify-content: space-between; font-family: var(--face); font-size: 17px; font-weight: 700; }
.bk-open-in { display: grid; grid-template-columns: minmax(0,1.25fr) minmax(250px,0.75fr); gap: 20px; min-height: 0; align-items: center; }
.bk-photo { position: relative; height: min(60vh, 560px); overflow: hidden; border-radius: var(--r); background: linear-gradient(140deg, var(--a), var(--b)); box-shadow: 0 18px 40px rgba(0,0,0,0.55); }
.bk-photo-back { position: absolute; inset: -30px; background-size: cover; background-position: center; filter: blur(18px) brightness(0.42); }
.bk-photo button { position: relative; display: block; width: 100%; height: 100%; padding: 0; border: 0; background: none; cursor: zoom-in; overflow: hidden; } .bk-photo[data-near] button { cursor: zoom-out; }
.bk-photo img { width: 100%; height: 100%; object-fit: contain; display: block; transition: transform 220ms ease-out; }
.bk-photo-none { position: relative; display: flex; height: 100%; align-items: flex-end; justify-content: center; padding: 18px; font-weight: 700; color: #fff; text-shadow: 0 1px 4px rgba(0,0,0,0.7); } .bk-photo-none .bk-art { font-size: min(250px, 30vh); }
.bk-open .bk-paper { padding: 24px 22px 34px; gap: 8px; font-size: 14px; max-height: min(60vh, 560px); overflow-y: auto; } .bk-open .bk-shop { font-size: 23px; min-height: 0; } .bk-open :is(.bk-when, .bk-line) { font-size: 14px; } .bk-open .bk-total b { font-size: 29px; } .bk-open .bk-bars { height: 40px; margin-top: 12px; flex: none; }
.bk-open-foot { display: flex; gap: 8px; } .bk-open-foot > span { flex: 1; }
.bk-undo { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); z-index: 21; display: flex; align-items: center; gap: 14px; padding: 9px 10px 9px 16px; border-radius: 10px; background: #14161b; color: #f6efdf; box-shadow: 0 10px 30px rgba(0,0,0,0.6); font-size: 14px; max-width: calc(100% - 20px); }

/* ── the books ── */
.bk-books { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: thin; padding: 2px 8px 24px 2px; display: flex; flex-direction: column; gap: 14px; }
.bk-period { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; } .bk-period h2 { font-family: var(--face); font-size: 21px; min-width: 210px; text-align: center; } .bk-gap { flex: 1; }
.bk-hero { display: grid; grid-template-columns: 1.5fr 1fr 1fr 1fr; gap: 12px; }
.bk-net, .bk-tile, .bk-card { background: var(--card); border: 1px solid var(--line); border-radius: var(--r); padding: 14px 16px; }
.bk-net { border-color: var(--edge); display: flex; flex-direction: column; justify-content: center; } .bk-net > :is(span, small) { color: var(--dim); font-size: 14px; } .bk-net > small { font-size: 12.5px; }
.bk :is(.bk-sum b, .bk-cat-count, .bk-rank-sum, .bk-td-sum, .bk-td-vat, .bk-tip b, .bk-table td, .bk-group-head span, .bk-ends) { font-family: var(--num); }
.bk-net b { font-family: var(--num); font-size: clamp(34px, 4.6vw, 52px); line-height: 1.1; font-weight: 800; letter-spacing: -0.03em; }
.bk-tile { display: flex; flex-direction: column; gap: 3px; transition: transform 220ms cubic-bezier(0.2,1.5,0.4,1), border-color 160ms; } .bk-tile:hover { transform: translateY(-3px); border-color: var(--edge); } .bk-tile > span { color: var(--dim); font-size: 13.5px; } .bk-tile b { font-family: var(--num); font-size: 25px; letter-spacing: -0.02em; } .bk-tile small { color: var(--dim); font-size: 12.5px; }
.bk-card header { display: flex; align-items: center; gap: 14px; margin-bottom: 10px; flex-wrap: wrap; min-height: 32px; } .bk-card h3 { font-size: 15px; font-weight: 700; margin-right: auto; } .bk-card .kit-tab { padding: 5px 13px; }
.bk-legend { display: flex; gap: 6px; } .bk-legend button { padding: 5px 11px; border: 1px solid var(--line); border-radius: 99px; background: none; cursor: pointer; transition: background 140ms, opacity 140ms; } .bk-legend button:hover { background: var(--card-2); } .bk-legend button[aria-pressed="false"] { opacity: 0.5; text-decoration: line-through; }
.bk-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; align-items: start; }
.bk-chart { position: relative; touch-action: pan-y; } .bk-chart svg { display: block; overflow: visible; } .bk-chart text { fill: var(--dim); font-family: var(--num); font-size: 12px; font-variant-numeric: lining-nums tabular-nums; } .bk-chart text[data-now] { fill: var(--ink); font-weight: 800; }
.bk-grid { stroke: var(--line); } .bk-base { stroke: var(--dim); } .bk-cross { stroke: var(--dim); } .bk-lit { fill: var(--card-2); }
.bk-col[data-kind="in"] { fill: var(--in); } .bk-col[data-kind="out"] { fill: var(--out); } .bk-chart g[data-dim] { opacity: 0.45; } .bk-chart g { transition: opacity 120ms; }
.bk[data-moves="1"] .bk-col { animation: bk-grow 480ms cubic-bezier(0.2,1.1,0.3,1) backwards; } @keyframes bk-grow { from { transform: scaleY(0); } }
.bk-hit { fill: transparent; } .bk-hit[data-live] { cursor: pointer; }
.bk-run { fill: none; stroke: var(--in); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; } .bk-area { fill: var(--in); opacity: 0.12; } .bk-dot { fill: var(--in); stroke: var(--slot); stroke-width: 2; } .bk-chart .bk-end { fill: var(--ink); font-weight: 800; font-size: 13.5px; }
.bk[data-moves="1"] .bk-run { stroke-dasharray: 1; animation: bk-draw 900ms ease-out; } @keyframes bk-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
.bk-tip { position: absolute; top: 6px; z-index: 5; pointer-events: none; display: grid; gap: 2px; padding: 9px 13px; border-radius: 8px; background: #12141a; color: #e9e2d2; box-shadow: 0 8px 24px rgba(0,0,0,0.5); font-size: 13px; white-space: nowrap; } .bk-tip b { color: #fff; font-size: 15px; margin-right: 3px; } .bk-tip small { color: #c9c2b2; font-size: 12.5px; }
.bk-ranks { display: grid; gap: 2px; } .bk-rank { display: grid; grid-template-columns: 1fr auto; gap: 3px 10px; padding: 7px 8px; background: none; border: 0; border-radius: var(--r); cursor: pointer; text-align: left; transition: background 140ms; } .bk-rank:hover { background: var(--card-2); }
.bk-rank-name { font-weight: 700; } .bk-rank-name .bk-icon { font-size: 24px; margin: -4px 9px -4px 0; vertical-align: -0.28em; } .bk-rank-sum { font-weight: 800; font-variant-numeric: lining-nums tabular-nums; } .bk-rank-track { height: 8px; align-self: center; } .bk-rank-track span { display: block; height: 100%; background: var(--out); border-radius: 0 4px 4px 0; transition: width 420ms cubic-bezier(0.2,0.9,0.25,1); } .bk-ranks[data-kind="in"] .bk-rank-track span { background: var(--in); } .bk-rank-more { color: var(--dim); font-size: 12.5px; text-align: right; }
.bk-empty { color: var(--dim); padding: 20px 4px; } .bk-mid { position: absolute; inset: 40% 0 auto; text-align: center; }
.bk-table { width: 100%; border-collapse: collapse; font-variant-numeric: lining-nums tabular-nums; font-size: 14px; } .bk-table th, .bk-table td { padding: 8px 10px; text-align: right; border-bottom: 1px solid var(--line); } .bk-table th:first-child { text-align: left; } .bk-table thead th { color: var(--dim); font-size: 13px; } .bk-table tbody tr:hover { background: var(--card-2); }

/* ── narrower ── */
.bk[data-size="mid"] .bk-hero { grid-template-columns: 1fr 1fr; } .bk[data-size="mid"] .bk-tr { grid-template-columns: 44px 64px minmax(0,1fr) 110px 108px; } .bk[data-size="mid"] .bk-td-vat { display: none; }
.bk[data-size="mid"] .bk-under .bk-filters, .bk[data-size="phone"] .bk-under .bk-filters { max-width: 560px; }
.bk[data-size="phone"] .bk-head .kit-tabs { min-width: 0; flex: 1; }
.bk[data-size="phone"] .bk-tools { display: grid; grid-template-columns: minmax(0,1fr) auto; } .bk[data-size="phone"] .bk-tools .kit-btn { min-height: 44px; padding: 8px 14px; }
.bk-more-tools { display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 8px; padding-bottom: 10px; border-bottom: 1px solid var(--line); } .bk-more-tools .kit-btn { min-height: 44px; padding: 8px 4px; overflow: hidden; }
.bk[data-size="phone"] .bk-list[data-layout="slips"] .bk-items { grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 14px 10px; padding-inline: 2px; } .bk[data-size="phone"] .bk-slip .bk-paper { padding-inline: 10px; } .bk[data-size="phone"] .bk-slip .bk-pic { margin-inline: -10px; }
.bk[data-size="phone"] .bk-tr { grid-template-columns: 44px minmax(0,1fr) auto; gap: 2px 10px; } .bk[data-size="phone"] .bk-td-pic { grid-row: span 2; } .bk[data-size="phone"] :is(.bk-td-vat, .bk-td-cat) { display: none; } .bk[data-size="phone"] .bk-td-date { order: 5; } .bk[data-size="phone"] .bk-td-shop small { display: none; }
.bk[data-size="phone"] .bk-group-head { flex-wrap: wrap; }
.bk[data-size="phone"] .bk-open-in { grid-template-columns: 1fr; overflow-y: auto; gap: 14px; } .bk[data-size="phone"] .bk-photo { height: 38vh; } .bk[data-size="phone"] .bk-open .bk-paper { max-height: none; } .bk[data-size="phone"] .bk-open .kit-btn { min-height: 44px; }
.bk[data-size="phone"] .bk-hero { grid-template-columns: 1fr 1fr; } .bk[data-size="phone"] .bk-net { grid-column: 1 / -1; } .bk[data-size="phone"] .bk-tile:last-child { grid-column: 1 / -1; } .bk[data-size="phone"] .bk-tile b { font-size: 21px; } .bk[data-size="phone"] .bk-pair { grid-template-columns: minmax(0,1fr); }
.bk[data-size="phone"] .bk-period { display: grid; grid-template-columns: 52px minmax(0,1fr) minmax(0,1fr) 52px; gap: 10px 8px; } .bk[data-size="phone"] .bk-period h2 { min-width: 0; grid-column: 2 / 4; align-self: center; font-size: 19px; white-space: nowrap; } .bk[data-size="phone"] .bk-period .kit-tabs { grid-column: 1 / 5; } .bk[data-size="phone"] .bk-period > .kit-btn:last-child { grid-column: 1 / 5; } .bk[data-size="phone"] .bk-period .kit-btn { min-height: 44px; } .bk[data-size="phone"] .bk-period .kit-tab { min-height: 44px; padding: 6px; font-size: 12.5px; } .bk[data-size="phone"] .bk-gap { display: none; }
.bk[data-size="phone"] .bk-card { padding: 12px 10px; } .bk[data-size="phone"] .bk-legend button { min-height: 40px; }
.bk[data-size="phone"] .bk-table :is(th, td):nth-child(2), .bk[data-size="phone"] .bk-table :is(th, td):nth-child(5) { display: none; } .bk[data-size="phone"] .bk-table :is(th, td) { padding: 8px 4px; font-size: 12.5px; }
.bk[data-size="phone"] :is(.bk-choice, .bk-cat, .bk-fold-head) { min-height: 42px; }
@media (prefers-reduced-motion: reduce) { .bk *, .bk *::before, .bk *::after { animation: none !important; transition: none !important; } }
`
