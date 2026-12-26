export const styles = `
:root {
  color-scheme:dark;
  --ink:#f6f6f4;
  --dim:#a1a1a6;
  --surface:#121213;
  --edge:#29292b;
  --light:#ffda52;
  --shade:#73747c;
  --unconfirmed:#ff907e;
  background:#000;
  color:var(--ink);
  font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;
  font-variant-numeric:tabular-nums;
  -webkit-font-smoothing:antialiased;
}
* { box-sizing:border-box }
[hidden] { display:none !important }
body,h1,h2,p { margin:0 }
body { padding:0 max(20px,env(safe-area-inset-left)) max(20px,env(safe-area-inset-bottom)) }
main { width:min(100%,1040px); margin:auto }
#home:focus { outline:none }
button,select,input { font:inherit; letter-spacing:inherit; color:inherit; border:none; padding:0; margin:0; background:none; border-radius:0; min-width:0 }
button,select,a { cursor:pointer; -webkit-tap-highlight-color:transparent; touch-action:manipulation }
button,a { min-height:44px; display:inline-flex; align-items:center; justify-content:center; gap:8px }
button:disabled { cursor:default }
a { color:inherit; text-decoration:none }
button:focus-visible,select:focus-visible,a:focus-visible,input:focus-visible { outline:2px solid var(--light); outline-offset:3px; border-radius:6px }
button:active { opacity:.7 }
.icon { display:block; width:20px; height:20px; flex:none; fill:none; stroke:currentColor; stroke-width:1.7; stroke-linecap:round; stroke-linejoin:round }
.sr-only { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip-path:inset(50%); white-space:nowrap }
.picker {
  position:relative; z-index:2; display:grid;
  grid-template-columns:1fr auto; align-items:center; gap:0 12px;
  padding:12px 0 0;
}
.brand { display:flex; align-items:center; gap:8px; font-size:23px; font-weight:690; letter-spacing:-1.05px }
.mark { width:25px; height:30px; color:var(--light) }
.picker button, .picker a { font-size:14px; font-weight:500 }
#address-toggle,.address-source { grid-row:1; grid-column:2; justify-self:end; color:var(--ink); gap:7px; margin:0; white-space:nowrap }
#address-toggle .icon { width:17px; color:var(--light) }
#address-toggle[aria-expanded=true] { color:var(--light) }
.pick-row,.address-fields {
  display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center;
  border:1px solid var(--edge); border-radius:14px; background:var(--surface);
}
.pick-row { grid-column:1/-1; margin-top:8px }
.field,.control,.queue-field { position:relative; min-width:0 }
.control { display:flex; align-items:center }
.control>.icon { position:absolute; left:14px; pointer-events:none; color:var(--dim); width:19px }
.picker input { width:100%; min-height:50px; padding:0 14px; text-overflow:ellipsis; appearance:none }
.picker input::placeholder { color:#a9a9ad; opacity:1 }
.picker input[type=search]:not(:placeholder-shown) { padding-right:38px }
input::-webkit-search-cancel-button { display:none }
.picker input:focus-visible,.picker select:focus-visible { outline:none }
.pick-row:focus-within,.address-fields:focus-within { border-color:var(--light) }
.clear { position:absolute; right:0; width:40px; color:var(--dim) }
.clear .icon { width:16px }
.queue-field { display:flex; align-items:center; gap:8px; padding-left:14px; padding-right:36px; height:50px }
.queue-field:before,.house-field:before { content:""; width:1px; height:22px; background:#373738; position:absolute; left:0; top:calc(50% - 11px) }
.queue-field label { font-size:13px; color:var(--dim) }
#queue-value { font-weight:600; font-size:16px }
.queue-field .icon { position:absolute; right:12px; width:16px; color:var(--dim) }
.queue-field select { position:absolute; inset:0; width:100%; height:100%; opacity:0; font-size:16px }
.queue-field option { background:#161617; color:var(--ink) }
.message { position:absolute; top:calc(100% + 6px); left:0; z-index:4; color:var(--dim); padding:12px 16px; border-radius:12px; background:#1c1c1e; font-size:14px }
.options { position:absolute; top:calc(100% + 8px); left:0; width:max(100%,320px); z-index:5; max-height:min(355px,42dvh); overflow:auto; overscroll-behavior:contain; background:#18181a; border:1px solid #333337; margin:0; padding:5px; list-style:none; border-radius:15px; box-shadow:0 18px 40px #0009 }
.options li { padding:11px 12px; cursor:pointer; border-radius:10px; overflow-wrap:anywhere }
.options li[aria-selected=true],.options li:hover { background:#29292c }
.options small { display:block; color:var(--dim); margin-top:3px; font-size:13px }
.options mark { color:var(--light); background:none; font-weight:600 }
.wide { grid-column:1/-1; min-width:0 }
.place-meta,.address-actions { display:flex; align-items:center; flex-wrap:wrap; column-gap:16px; font-size:14px; color:var(--dim) }
.place-meta button { color:#c4c4c8 }
#place-info { flex:1 0 min(100%,220px); padding:10px 0 4px }
#address-fields { padding:8px 0 0 }
.address-fields { grid-template-columns:minmax(0,1fr) 105px }
.house-field input:disabled { opacity:.42 }
.address-actions { justify-content:space-between; margin:4px 0 0 }
#address-result { flex:1 1 160px; padding:6px 0 }
#address-result a,#address-result strong,#use-address,#lookup-house,#backup-submit,#retry-address,.address-choice { color:var(--light) }
#lookup-house,.address-choice { min-height:44px; font-weight:600 }
.address-choice { display:inline-flex; padding:0 10px }
#use-address .icon { width:16px }
#schedule { padding:16px 0 28px }
.day-nav { display:flex; align-items:center; gap:20px; border-bottom:1px solid var(--edge) }
.day-nav button { position:relative; font-size:16px; font-weight:540; color:var(--dim); letter-spacing:-.2px; padding:0 1px 4px; min-height:46px }
.day-nav button[aria-pressed=true] { color:var(--ink) }
.day-nav button[aria-pressed=true]:after { content:""; position:absolute; inset:auto 0 -1px; height:2px; background:var(--light) }
#day { color:var(--dim); font-size:14px; margin-left:auto; white-space:nowrap; padding-bottom:4px }
#available { display:contents }
.dial-shell { position:relative; width:min(100%,386px); aspect-ratio:1; margin:16px auto 12px; user-select:none }
.dial-svg { display:block; width:100%; height:100%; overflow:visible }
.ring-track,.dial-segment { fill:none; stroke-width:29; stroke:var(--shade) }
.dial-segment.on { stroke:var(--light) }
.dial-segment.switching { stroke:#76b9ff }
.dial-segment.possible { stroke:#b095ff }
.dial-segment.unconfirmed { stroke:var(--unconfirmed) }
.status.unconfirmed .icon,.segment.unconfirmed .icon,.segment.unconfirmed .duration,
.queue-row span .unconfirmed { color:var(--unconfirmed) }
.status.possible .icon,.segment.possible .icon,.segment.possible .duration,#possible-note { color:#c2abff }
.segment.possible .power-time,.segment.unconfirmed .power-time { white-space:nowrap }
.status.switching .icon,.segment.switching .icon,.segment.switching .duration,#switching-note { color:#8ac5ff }
.segment.switching,.segment.possible,.segment.unconfirmed { gap:9px }
#switching-note,#possible-note { font-size:14px; padding:8px 0 12px }
.address-source .icon { width:16px; color:var(--light) }
.dial-divider { stroke:#000; stroke-width:2.2px }
.dial-divider.major { stroke-width:4.5px }
.dial-hour { fill:var(--dim); font-size:17px; font-weight:510; text-anchor:middle; dominant-baseline:central }
.dial-hour.major { fill:var(--ink) }
#dial-hand-line { stroke:white; stroke-width:3; stroke-linecap:round }
#dial-hand-dot { stroke:#000; stroke-width:4; fill:white }
.status { position:absolute; inset:17%; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; pointer-events:none }
.status .icon { color:var(--light); width:clamp(26px,8vw,37px); height:auto; aspect-ratio:1; stroke-width:1.5 }
.status.off .icon { color:#cbccd1 }
#dial-current { font-size:clamp(48px,15vw,72px); font-weight:500; letter-spacing:-.065em; line-height:1.1; margin:.07em 0 .13em; padding-right:.05em }
#status { color:var(--dim); font-size:clamp(14px,4vw,18px); margin-top:2px }
#change { display:flex; align-items:center; justify-content:space-between; min-height:50px; gap:10px; margin:10px 0 20px }
#change-kind { display:block; font-size:19px; font-weight:550; letter-spacing:-.4px }
#change-time { display:block; color:var(--dim); margin-top:2px; font-size:14px }
#change:has(#countdown[hidden]) #change-kind { color:var(--dim); font-size:16px; font-weight:450 }
#countdown { color:#c7c7ca; font-size:15px; white-space:nowrap }
#countdown strong { color:var(--light); font-size:clamp(24px,7vw,32px); letter-spacing:-.04em; font-weight:550 }
.agenda:has(#change[hidden]) .segment:first-child { border-top:0 }
.segment,.queue-row { display:flex; align-items:center; gap:16px; min-height:54px; border-top:1px solid var(--edge); font-size:17px; font-weight:500; letter-spacing:-.3px }
.segment .icon { color:var(--light); width:18px; stroke-width:1.9 }
.range-dash { margin:0 .36em; color:var(--dim); font-weight:400 }
.segment.off .icon { color:#a0a0a8 }
.segment .duration { margin-left:auto; font-size:14px; color:var(--dim); font-weight:410; letter-spacing:0; text-align:right }
.segment[aria-current] .duration { color:var(--ink) }
.segment[aria-current] .duration:before { content:""; display:inline-block; border-radius:50%; background:currentColor; width:6px; height:6px; margin:0 8px 2px 0 }
.segment.on[aria-current] .duration:before { background:var(--light) }
#empty { min-height:280px; display:grid; justify-items:center; align-content:center; gap:10px; color:var(--dim); text-align:center }
#empty .icon { width:34px; height:34px; color:var(--dim) }
#empty h2 { color:var(--ink); font-size:21px; font-weight:540; letter-spacing:-.5px }
#queue-overview h2 { margin:24px 0 16px; font-weight:560; letter-spacing:-.6px; font-size:21px }
#overview-info { color:var(--dim); margin:12px 0 }
.queue-row { text-align:left; width:100%; padding:12px 0; justify-content:start; font-size:15px }
.queue-row strong { flex:none; font-size:18px; min-width:40px; font-weight:600 }
.queue-row span { flex:1; display:flex; flex-wrap:wrap; column-gap:14px; row-gap:4px; color:#c2c2c7 }
.queue-row span span { flex:none }
.queue-row:after { content:""; border:solid var(--dim); border-width:1.5px 1.5px 0 0; width:7px; height:7px; transform:rotate(45deg); margin-right:4px }
.queue-row.suggested strong { color:var(--light) }
footer { border-top:1px solid var(--edge); color:var(--dim); font-size:13px; display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 0 }
footer .icon { width:15px; height:15px }
#reload .icon { width:17px; height:17px }
#reload { min-width:44px }
footer a { gap:4px }
@media(hover:hover) {
  button:not(:disabled):hover,a:hover,.place-meta button:hover,#address-toggle:hover { color:var(--light) }
  .queue-row:hover span { color:var(--ink) }
}
@media(prefers-reduced-motion:no-preference) {
  button,a { transition:color .15s ease }
  #reload:disabled .icon { animation:refresh 1s linear infinite }
  @keyframes refresh { to { transform:rotate(360deg) } }
}
@media(max-width:440px) {
  .queue-field label { position:absolute; clip-path:inset(50%) }
  .queue-field { min-width:82px; justify-content:center }
  .pick-row { --end-width:82px }
  .address-fields { --end-width:105px }
  .pick-row,.address-fields { position:relative; grid-template-columns:minmax(0,1fr) var(--end-width) }
  .clear { right:var(--end-width) }
  .field:not(.house-field),.control { position:static }
  .message,.options { width:100% }
}
@media(max-width:370px) {
  body { padding-inline:14px }
  .picker button { font-size:13px }
  .brand { font-size:21px }
  .day-nav { gap:15px }
  .day-nav button { font-size:15px }
  #day,footer { font-size:12px }
  #change-kind { font-size:17px }
  #change-time,#countdown { font-size:13px }
  #countdown strong { font-size:22px }
  #updated { font-size:0 }
  #updated:after { content:attr(data-time); font-size:12px }
}
@media(min-width:550px) and (max-width:819px) {
  main { max-width:550px }
  .picker { padding-top:24px }
}
@media(min-width:820px) {
  body { padding-inline:clamp(32px,5vw,84px) }
  .picker { grid-template-columns:minmax(max-content,1fr) minmax(320px,408px) auto; padding:30px 0; gap:0 24px; border-bottom:1px solid var(--edge) }
  #address-toggle,.address-source { grid-column:3 }
  .pick-row { grid-column:2; grid-row:1; margin-top:0 }
  .brand { font-size:27px }
  .mark { width:29px; height:35px }
  .wide { grid-column:2/-1 }
  #schedule { display:grid; grid-template-columns:1.08fr 1fr; column-gap:clamp(40px,7vw,100px); grid-template-rows:1fr auto auto 1fr; align-items:start; padding:clamp(42px,7vh,88px) 0; min-height:min(640px,70vh) }
  .day-nav { grid-area:2/2; gap:28px }
  .agenda { grid-area:3/2 }
  .day-nav button { font-size:18px; padding-bottom:10px }
  #day { font-size:15px; padding-bottom:10px }
  .dial-shell { width:100%; grid-row:1/5; grid-column:1; margin:0; align-self:center }
  #dial-current { font-size:clamp(64px,7vw,84px) }
  #change { min-height:56px; margin:30px 0 }
  #change-kind { font-size:22px }
  #change-time { font-size:15px }
  #countdown { font-size:17px }
  #countdown strong { font-size:clamp(28px,2.5vw,36px) }
  .segment { min-height:63px; font-size:19px }
  .segment .duration { font-size:15px }
  .segment .icon { width:21px }
  footer { padding:16px 0; font-size:14px }
  #schedule:has(#queue-overview:not([hidden])) { display:block; max-width:680px; margin:auto; min-height:56vh }
  #empty { grid-area:3/2; min-height:310px }
  #schedule:has(#empty:not([hidden])):before { content:""; grid-area:1/1/5; aspect-ratio:1; align-self:center; margin:8%; border-radius:50%; border:22px dotted var(--edge) }
}
.location-header { position:relative; display:flex; align-items:center; justify-content:center; padding-top:max(24px,env(safe-area-inset-top)) }
.location-header .brand { min-height:44px; font-size:22px; gap:6px }
.location-header .mark { width:21px; height:26px }
#cancel-location { position:absolute; left:0; color:var(--dim); font-size:15px; gap:6px }
#cancel-location .icon { transform:rotate(180deg); width:18px }
.location-content { width:min(100%,448px); margin:clamp(36px,calc(33svh - 120px),272px) auto 0; text-align:center }
.locator { display:block; width:clamp(96px,15svh,128px); margin:0 auto 28px; color:var(--light) }
#location-title { font-size:clamp(32px,7vw,44px); line-height:1.15; letter-spacing:-.048em; font-weight:600 }
.location-content .field { position:relative; text-align:left; margin-top:24px }
.location-content .control { position:relative; border:1px solid #38383c; background:var(--surface); border-radius:16px }
.location-content .control>.icon { left:18px; width:21px }
.location-content .control:focus-within { border-color:var(--light) }
.location-content .control:focus-within>.icon { color:var(--light) }
#settlement-search { width:100%; height:58px; padding:0 12px 0 50px; text-overflow:ellipsis; appearance:none; outline:none; font-size:17px }
#settlement-search::placeholder { color:var(--dim); opacity:1 }
#settlement-search:not(:placeholder-shown) { padding-right:46px }
#settlement-clear { width:46px; right:0 }
.location-content .options { position:relative; top:auto; width:100%; max-height:clamp(168px,50svh - 128px,328px); scrollbar-color:#49494e transparent; scrollbar-width:thin }
#region { text-align:center }
#region-select { color:#babac0; font-size:15px; margin:4px 0; padding-inline:10px; border-radius:10px }
#region-select .icon { color:var(--light); width:16px }
#region-select[aria-expanded=true],#region-select:hover { color:var(--ink) }
#region-select[aria-expanded=true] .icon { transform:rotate(180deg) }
#region-list button { display:flex; justify-content:space-between; flex-wrap:wrap; width:100%; min-height:49px; padding:10px 13px; border-radius:10px; text-align:left; gap:4px 8px }
#region-list button:hover { background:#29292c }
#region-list button:focus-visible { outline-offset:-2px }
#region-list button[aria-pressed=true] { position:relative; background:#302c1e; color:var(--light); font-weight:550; padding-right:41px }
#region-list button[aria-pressed=true]::after { content:''; position:absolute; right:16px; width:13px; height:7px; border:solid var(--light); border-width:0 0 2px 2px; transform:translateY(-2px) rotate(-45deg) }
.location-content .upcoming,.location-content .upcoming mark { color:var(--dim) }
.location-content .soon { display:flex; align-items:center; gap:5px; color:var(--dim); font-size:12px; font-weight:400 }
.soon::before { content:''; width:11px; height:11px; border:1.4px solid; border-radius:50%; background:linear-gradient(currentColor,currentColor) center 2px/1px 4px no-repeat,linear-gradient(currentColor,currentColor) 5px 5px/3px 1px no-repeat }
#settlement-select .soon { margin-top:5px }
#settlement-select .upcoming { cursor:default }
#settlement-select .upcoming:hover:not([aria-selected=true]) { background:none }
@media(max-width:439px) {
  #region-list .soon { width:100% }
}
#settlement-hint { position:static; background:none; padding:14px 0; text-align:center }
#change-place { min-width:0; justify-content:start; min-height:50px; padding:0 14px; gap:9px }
#change-place .icon { width:18px; color:var(--dim) }
#place-name { overflow-wrap:anywhere; text-align:left; font-size:16px; font-weight:500; line-height:1.2; padding-block:7px }
#edit-place { flex:none; color:var(--dim); font-size:13px; font-weight:450; margin-left:auto }
#change-place:hover #edit-place { color:var(--light) }
@media(max-width:370px) {
  .location-header { justify-content:end }
  .location-header:has(#cancel-location[hidden]) { justify-content:center }
  #change-place { padding-inline:9px; gap:6px }
  #change-place .icon { display:none }
  #place-name { font-size:15px; letter-spacing:-.25px }
  #edit-place { font-size:12px }
  #settlement-search { font-size:16px; padding-left:44px }
  .location-content .control>.icon { left:14px }
}
@media(max-height:640px) {
  .location-header { padding-top:8px }
  .location-content { margin-top:24px }
  .locator { width:76px; margin-bottom:16px }
  .location-content .field { margin-top:16px }
}
@media(max-height:460px) {
  .location-content { margin-top:12px }
  .locator { display:none }
  #location-title { font-size:26px }
  .location-content .field { margin-top:12px }
}
@media(max-height:980px) {
  #location-screen.searching .location-content { margin-top:clamp(12px,8svh - 42px,28px) }
}
@media(pointer:coarse) and (max-height:980px), (max-height:660px) {
  #location-screen.searching .locator { display:none }
  #location-screen.searching #location-title { font-size:28px }
  #location-screen.searching .field { margin-top:16px }
  #settlement-select { max-height:min(328px,36svh) }
}
@media(pointer:coarse) and (min-height:700px) and (max-height:980px) {
  #location-screen.searching:has(#region-select[aria-expanded=true]) .locator { display:block; width:86px; margin-bottom:10px }
}
`;

export const countryStyles = `
#directory-load,#no-coverage { display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; gap:14px }
#directory-load { min-height:85svh; color:var(--dim) }
#directory-load .brand { color:var(--ink) }
#directory-retry { color:var(--light) }
#networks { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:12px; margin-top:10px }
#network-title { color:var(--dim); font-size:14px }
#network-options { display:flex; flex-wrap:wrap; gap:4px; padding:4px; border-radius:14px; background:var(--surface); max-width:100% }
#network-options button { flex:1 0 auto; max-width:100%; min-height:38px; padding:0 18px; border-radius:10px; font-weight:600 }
#network-options button[aria-pressed=true] { color:#000; background:var(--light) }
#network-options button:focus-visible { outline:2px solid var(--light); outline-offset:1px }
.without-schedule #networks { flex-direction:column; padding:clamp(32px,15svh,120px) 0; grid-column:1/-1; gap:20px }
.without-schedule #network-title { color:var(--ink); font-size:24px; font-weight:550; letter-spacing:-.025em }
.without-schedule #network-options button { min-width:118px; min-height:46px; font-size:16px }
.without-schedule:has(#external-schedule:not([hidden])) #networks { padding:14px 0 0; gap:8px }
.without-schedule:has(#external-schedule:not([hidden])) #network-title { font-size:14px; color:var(--dim) }
#other-networks { margin:8px auto 20px; font-size:14px; color:var(--dim) }
#other-networks summary { cursor:pointer; padding:12px; width:fit-content; margin:auto }
#other-networks summary:hover,#other-networks[open] summary { color:var(--ink) }
#other-links { border-radius:16px; background:var(--surface); padding:0 16px }
#other-links a { display:flex; flex-direction:column; align-items:start; text-align:left; padding:12px 0; gap:3px; color:var(--ink); font-weight:500 }
#other-links a+a { border-top:1px solid var(--edge) }
#other-links small { color:var(--dim); font-size:13px; font-weight:400 }
#external-more:not(:empty) { border-top:1px solid var(--edge); margin-top:18px; padding-top:16px; display:flex; flex-direction:column; font-size:14px }
#external-more small { color:var(--dim); margin-bottom:6px; font-size:13px }
#external-more a:hover,#other-links a:hover { color:var(--light) }
.queue-row span .possible_off { color:#c2abff }
.queue-row span .switching { color:#8ac5ff }
#source-name { overflow-wrap:anywhere }
.without-schedule .pick-row { grid-template-columns:minmax(0,1fr) }
.location-content .operator-only { font-size:12px; color:var(--dim); font-weight:400 }
#external-schedule { min-height:60svh; display:flex; flex-direction:column; justify-content:center; align-items:center; text-align:center; margin:auto; width:min(100%,410px); padding:32px 0 }
#external-schedule>.icon { width:38px; height:38px; color:var(--light); margin-bottom:18px }
#external-title { font-size:clamp(21px,4vw,28px); font-weight:560; line-height:1.23; letter-spacing:-.7px }
#external-schedule p { margin:12px 0 24px; color:var(--dim); font-size:15px }
#external-bot { background:var(--light); color:#101010; font-weight:600; font-size:15px; border-radius:13px; min-height:48px; padding:0 22px }
#external-site { margin-top:6px; color:var(--dim); font-size:13px }
#no-coverage { min-height:62svh; padding:24px 0; max-width:420px; margin:auto }
#no-coverage .icon { width:40px; height:40px; color:var(--dim); margin-bottom:8px; stroke-width:1.4 }
#no-coverage h2 { font-size:clamp(22px,4vw,28px); line-height:1.24; letter-spacing:-.025em; font-weight:550; text-wrap:balance }
#coverage-place { color:var(--dim); font-size:15px; text-wrap:balance; overflow-wrap:anywhere }
`;
