// ==UserScript==
// @name         [银河奶牛]批量市场右填
// @namespace    http://tampermonkey.net/
// @version      1.2.0
// @updateURL    https://raw.githubusercontent.com/z8bc/mwi-plugins/main/market-sell.meta.js
// @downloadURL  https://raw.githubusercontent.com/z8bc/mwi-plugins/main/market-sell.user.js
// @description  仓库页批量上架：勾选持有物品，右填买单价或左填卖单价，队列逐个跳市场填官方出售表单，税率4%到手预估。只填表单不自动提交，确认出售由你自己点。iPhone 17 Pro 适配。
// @author       Muse
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://test.milkywayidlecn.com/*
// @icon         https://www.milkywayidle.com/favicon.svg
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function () {
"use strict";
var LZString=function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i}();"function"==typeof define&&define.amd?define(function(){return LZString}):"undefined"!=typeof module&&null!=module?module.exports=LZString:"undefined"!=typeof angular&&null!=angular&&angular.module("LZString",[]).factory("LZString",function(){return LZString});

var TAX = 0.04;
var inv = {};        // key itemHrid|enh -> {hrid,enh,count}
var itemNames = {};  // hrid -> name
var prices = {};     // hrid -> {enh:{a,b}}
var priceAt = 0;
var queue = [];      // [{key,hrid,enh,name,qty,price}]
var qi = -1;         // 当前队列下标
var panel = null, statusEl = null, listEl = null, queueEl = null;
var checked = {};
var priceMode = "bid";    // key -> qty(字符串,空=全部)
var seen = {};

function fmt(n) {
  if (!isFinite(n)) return "—";
  var a = Math.abs(n);
  if (a >= 1e9) return (n / 1e9).toFixed(2) + "B";
  if (a >= 1e6) return (n / 1e6).toFixed(2) + "M";
  if (a >= 1e3) return (n / 1e3).toFixed(2) + "K";
  return String(Math.round(n));
}
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
function nameOf(hrid) { return itemNames[hrid] || hrid.split("/").pop().replace(/_/g, " "); }
function bidOf(hrid, enh) {
  var p = prices[hrid]; if (!p) return -1;
  var e = p[String(enh)] || p["0"]; if (!e) return -1;
  var v = priceMode === "ask" ? e.a : e.b;
  return typeof v === "number" ? v : -1;
}
var stage={ui:false,data:false,price:false};
function stageText(){return "界面"+(stage.ui?"✓":"…")+" 数据"+(stage.data?"✓":"…")+" 价格"+(stage.price?"✓":"…");}
function setStatus(t) { if (statusEl) statusEl.textContent = t+" · "+stageText(); }

/* ---------- 数据捕获:只听入站消息 ---------- */
function handleMsg(d) {
  try {
    if (!d || typeof d !== "object") return;
    var type = d.type;
    if (type === "init_character_data" && d.characterItems) {
      inv = {};
      d.characterItems.forEach(putItem);
      stage.data=true; renderList(); setStatus("v1.2.0");
    } else if (type === "items_updated" && d.endCharacterItems) {
      d.endCharacterItems.forEach(putItem); stage.data=true; renderList();
    }
  } catch (e) { /* 单模块隔离 */ }
}
function putItem(it) {
  if (!it || !it.itemHrid) return;
  if (it.itemLocationHrid && it.itemLocationHrid !== "/item_locations/inventory") return;
  if (it.itemHrid === "/items/coin") return;
  var enh = it.enhancementLevel || 0;
  var key = it.itemHrid + "|" + enh;
  if (!it.count) { delete inv[key]; return; }
  inv[key] = { hrid: it.itemHrid, enh: enh, count: it.count };
}
function hookWS(win) {
  try {
    if (!win || !win.WebSocket || win.__msellHooked) return;
    win.__msellHooked = true;
    var Orig = win.WebSocket;
    function Wrapped(url, protocols) {
      var ws = protocols ? new Orig(url, protocols) : new Orig(url);
      ws.addEventListener("message", function (ev) {
        try {
          if (typeof ev.data !== "string") return;
          var d = JSON.parse(ev.data);
          var sig = (d.type || "") + ":" + ev.data.length + ":" + ev.data.slice(0, 80);
          if (seen[sig]) return; seen[sig] = 1;
          if (Object.keys(seen).length > 400) seen = {};
          handleMsg(d);
        } catch (e) {}
      });
      return ws;
    }
    Wrapped.prototype = Orig.prototype;
    Wrapped.CONNECTING = Orig.CONNECTING; Wrapped.OPEN = Orig.OPEN;
    Wrapped.CLOSING = Orig.CLOSING; Wrapped.CLOSED = Orig.CLOSED;
    win.WebSocket = Wrapped;
  } catch (e) {}
}
hookWS(window);
try { // 页面上下文注入(隔离环境兜底双通道,seen 去重)
  var sc = document.createElement("script");
  sc.textContent = "(function(){if(window.__msellHooked)return;window.__msellHooked=1;var O=window.WebSocket;function W(u,pr){var ws=pr?new O(u,pr):new O(u);ws.addEventListener('message',function(ev){try{if(typeof ev.data==='string'&&(ev.data.indexOf('init_character_data')>=0||ev.data.indexOf('items_updated')>=0))window.postMessage({__msell:JSON.parse(ev.data)},'*');}catch(e){}});return ws;}W.prototype=O.prototype;W.CONNECTING=O.CONNECTING;W.OPEN=O.OPEN;W.CLOSING=O.CLOSING;W.CLOSED=O.CLOSED;window.WebSocket=W;})();";
  (document.documentElement || document).appendChild(sc);
  sc.remove();
} catch (e) {}
// 页面上下文消息转发:监听 postMessage 兜底
window.addEventListener("message", function (ev) {
  try { if (ev.data && ev.data.__msell) handleMsg(ev.data.__msell); } catch (e) {}
});

function loadNames() {
  try {
    var raw = localStorage.getItem("initClientData");
    if (!raw) return;
    var d = JSON.parse(LZString.decompressFromUTF16(raw));
    var map = d && d.itemDetailMap;
    if (map) Object.keys(map).forEach(function (k) { if (map[k] && map[k].name) itemNames[k] = map[k].name; });
  } catch (e) {}
}
function loadPrices() {
  if (Date.now() - priceAt < 10 * 60 * 1000 && Object.keys(prices).length) return;
  priceAt = Date.now();
  fetch("https://www.milkywayidle.com/game_data/marketplace.json", { cache: "no-store" })
    .then(function (r) { return r.json(); })
    .then(function (d) { if (d && d.marketData) { prices = d.marketData; stage.price=true; renderList(); setStatus("v1.2.0"); } })
    .catch(function () { setStatus("价格拉取失败,稍后重试"); });
}

/* ---------- 面板 ---------- */
var CSS = "#msell{margin:.25rem 0;padding:6px 8px;border:1px solid rgba(255,255,255,.14);border-radius:8px;background:rgba(10,14,28,.55);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);color:#e8ecf6;font-size:.8125rem;max-width:100%;box-sizing:border-box}" +
"#msell *{box-sizing:border-box}" +
"#msell .hd{display:flex;align-items:center;gap:6px;cursor:pointer}" +
"#msell .hd b{font-size:.875rem}" +
"#msell .pill{background:rgba(88,180,120,.22);color:#8fe3ae;border-radius:999px;padding:0 7px;font-size:.6875rem;line-height:18px}" +
"#msell .st{color:#9fb0cc;font-size:.75rem;margin-left:auto;text-align:right}" +
"#msell .bd{margin-top:6px}" +
"#msell .row{display:flex;align-items:center;gap:6px;padding:4px 2px;border-top:1px solid rgba(255,255,255,.07)}" +
"#msell .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
"#msell .enh{color:#ffb04d;font-weight:600}" +
"#msell .num{color:#9fb0cc;font-size:.75rem;white-space:nowrap}" +
"#msell .net{color:#8fe3ae;font-weight:600;white-space:nowrap}" +
"#msell input[type=number]{width:64px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);border-radius:6px;color:#fff;padding:3px 5px;font-size:.8125rem}" +
"#msell input[type=checkbox]{width:18px;height:18px;accent-color:#58b478;flex:none}" +
"#msell button{background:rgba(88,180,120,.2);border:1px solid rgba(88,180,120,.55);color:#c9f5d8;border-radius:7px;padding:5px 10px;font-size:.8125rem}" +
"#msell button.ghost{background:rgba(255,255,255,.07);border-color:rgba(255,255,255,.2);color:#dbe4f5}" +
"#msell .bar{display:flex;gap:6px;flex-wrap:wrap;margin-top:7px;align-items:center}" +
"#msell .hint{color:#8496b5;font-size:.75rem;margin-top:5px;line-height:1.45}" +
"#msell .qcur{background:rgba(88,180,120,.14);border-radius:6px}";

function sellable() {
  return Object.keys(inv).map(function (k) {
    var it = inv[k], bid = bidOf(it.hrid, it.enh);
    return { key: k, hrid: it.hrid, enh: it.enh, count: it.count, bid: bid, name: nameOf(it.hrid) };
  }).filter(function (x) { return x.bid > 0; })
    .sort(function (a, b) { return b.bid * b.count - a.bid * a.count; });
}
function renderList() {
  if (!panel || !listEl) return;
  var items = sellable();
  if (!items.length) {
    listEl.innerHTML = '<div class="hint">暂无可售持有物品(等背包数据/价格加载,或没有买单)。</div>';
    return;
  }
  listEl.innerHTML = items.map(function (x) {
    var q = checked[x.key];
    var qty = q === undefined ? x.count : Math.max(0, Math.min(x.count, parseInt(q, 10) || 0));
    var net = x.bid * qty * (1 - TAX);
    return '<div class="row"><input type="checkbox" data-k="' + esc(x.key) + '"' + (q !== undefined ? " checked" : "") + '>' +
      '<span class="nm">' + esc(x.name) + (x.enh ? ' <span class="enh">+' + x.enh + "</span>" : "") + "</span>" +
      '<span class="num">×' + fmt(x.count) + " · " + (priceMode === "ask" ? "卖单 " : "买单 ") + fmt(x.bid) + "</span>" +
      '<input type="number" min="0" max="' + x.count + '" data-q="' + esc(x.key) + '" value="' + qty + '">' +
      '<span class="net">到手 ' + fmt(net) + "</span></div>";
  }).join("");
  listEl.querySelectorAll("input[type=checkbox]").forEach(function (cb) {
    cb.addEventListener("change", function () {
      var k = cb.getAttribute("data-k");
      var qEl = listEl.querySelector('input[data-q="' + CSS.escape(k) + '"]');
      if (cb.checked) checked[k] = qEl ? qEl.value : "";
      else delete checked[k];
      renderQueueBar();
    });
  });
  listEl.querySelectorAll("input[type=number]").forEach(function (inp) {
    inp.addEventListener("change", function () {
      var k = inp.getAttribute("data-q");
      if (checked[k] !== undefined) checked[k] = inp.value;
      renderList();
    });
  });
  renderQueueBar();
}
function buildQueue() {
  queue = sellable().filter(function (x) { return checked[x.key] !== undefined; })
    .map(function (x) {
      var qty = Math.max(0, Math.min(x.count, parseInt(checked[x.key], 10) || x.count));
      return { key: x.key, hrid: x.hrid, enh: x.enh, name: x.name, qty: qty, price: x.bid };
    }).filter(function (x) { return x.qty > 0; });
  qi = -1;
}
function renderQueueBar() {
  if (!queueEl) return;
  var n = Object.keys(checked).length;
  var total = sellable().filter(function (x) { return checked[x.key] !== undefined; })
    .reduce(function (s, x) { return s + x.bid * Math.min(x.count, parseInt(checked[x.key], 10) || x.count) * (1 - TAX); }, 0);
  queueEl.textContent = n ? ("已选 " + n + " 种 · 预估到手 " + fmt(total) + "(税4%)") : "勾选要卖的物品";
}
var fab=null;
function ensureFab(){
  if(!document.body) return;
  if(fab&&document.contains(fab)) return;
  fab=document.createElement("button"); fab.id="msell-fab"; fab.textContent="批量上架";
  fab.style.cssText="position:fixed;right:10px;bottom:calc(118px + env(safe-area-inset-bottom));z-index:9998;background:rgba(20,60,38,.92);border:1px solid rgba(88,180,120,.75);color:#c9f5d8;border-radius:999px;padding:8px 14px;font-size:13px;font-weight:600;box-shadow:0 4px 16px rgba(0,0,0,.45)";
  fab.addEventListener("click",function(){ ensurePanel(true); if(panel){panel.scrollIntoView({block:"center"}); var hd=panel.querySelector(".hd"); var bd=panel.querySelector(".bd"); if(bd&&bd.style.display==="none"&&hd) hd.click();} });
  document.body.appendChild(fab);
}
function ensurePanel(force) {
  ensureFab();
  var anchor = document.querySelector('[class*="Inventory_items"]') ||
    document.querySelector('[class*="Inventory_itemFilterContainer"]') ||
    document.querySelector('[class*="Inventory_inventory"]') ||
    document.querySelector('[class*="InventoryPanel"]') ||
    document.querySelector('[class*="Inventory"]');
  if (!anchor && !force) { ensureQueueBar(); return; }
  if (panel && document.contains(panel)) { stage.ui=true; return; }
  if (!document.getElementById("msell-css")) {
    var st = document.createElement("style"); st.id = "msell-css"; st.textContent = CSS;
    document.head.appendChild(st);
  }
  panel = document.createElement("div"); panel.id = "msell";
  panel.innerHTML =
    '<div class="hd"><b>批量上架</b><span class="pill">只填不提交</span><span class="st" id="msell-st">点开</span></div>' +
    '<div class="bd" style="display:none">' +
    '<div id="msell-list"></div>' +
    '<div class="bar"><span class="num" id="msell-q">勾选要卖的物品</span></div>' +
    '<div class="bar"><button id="msell-mode-bid">右填买单价</button>' +
    '<button id="msell-mode-ask" class="ghost">左填卖单价</button></div>' +
    '<div class="bar"><button id="msell-all" class="ghost">全选</button>' +
    '<button id="msell-none" class="ghost">清空</button>' +
    '<button id="msell-go">开始批量上架</button>' +
    '<button id="msell-next" class="ghost" style="display:none">填下一个</button></div>' +
    '<div class="hint">流程:在仓库勾选→开始批量上架→自动跳市场逐个填出售表单→你核对自己点官方确认→点底部「填下一个」。插件不自动提交、不发指令。</div>' +
    "</div>";
  if(anchor){ anchor.insertAdjacentElement(String(anchor.className).indexOf("Inventory_items") >= 0 ? "beforebegin" : "afterend", panel); }
  else { panel.style.cssText="position:fixed;left:8px;right:8px;bottom:calc(160px + env(safe-area-inset-bottom));z-index:9999;max-height:55vh;overflow:auto"; document.body.appendChild(panel); }
  stage.ui=true;
  statusEl = panel.querySelector("#msell-st");
  listEl = panel.querySelector("#msell-list");
  queueEl = panel.querySelector("#msell-q");
  var bd = panel.querySelector(".bd"), open = false;
  panel.querySelector(".hd").addEventListener("click", function () {
    open = !open; bd.style.display = open ? "" : "none";
    if (open) { loadNames(); loadPrices(); renderList(); setStatus("v1.2.0"); }
    else setStatus("点开");
  });
  panel.querySelector("#msell-mode-bid").addEventListener("click", function () { priceMode = "bid"; syncMode(); renderList(); });
  panel.querySelector("#msell-mode-ask").addEventListener("click", function () { priceMode = "ask"; syncMode(); renderList(); });
  function syncMode() {
    panel.querySelector("#msell-mode-bid").className = priceMode === "bid" ? "" : "ghost";
    panel.querySelector("#msell-mode-ask").className = priceMode === "ask" ? "" : "ghost";
  }
  panel.querySelector("#msell-all").addEventListener("click", function () {
    sellable().forEach(function (x) { checked[x.key] = String(x.count); }); renderList();
  });
  panel.querySelector("#msell-none").addEventListener("click", function () { checked = {}; renderList(); });
  panel.querySelector("#msell-go").addEventListener("click", function () {
    buildQueue();
    if (!queue.length) { setStatus("先勾选物品"); return; }
    panel.querySelector("#msell-next").style.display = "";
    gotoMarket(function () { ensureQueueBar(); fillNext(); });
  });
  panel.querySelector("#msell-next").addEventListener("click", fillNext);
  loadNames(); loadPrices();
}

/* ---------- 右填官方表单 ---------- */
function setReactValue(input, value) {
  try {
    var proto = Object.getPrototypeOf(input);
    var desc = Object.getOwnPropertyDescriptor(proto, "value") ||
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value");
    if (desc && desc.set) desc.set.call(input, String(value)); else input.value = String(value);
  } catch (e) { input.value = String(value); }
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}
function findSellModal() {
  var headers = document.querySelectorAll('[class*="MarketplacePanel_header"]');
  for (var i = 0; i < headers.length; i++) {
    var t = headers[i].textContent || "";
    if (/出售|Sell/i.test(t)) {
      var box = headers[i].closest('[class*="MarketplacePanel_modalContent"]') || headers[i].parentElement;
      if (box && box.querySelector('[class*="MarketplacePanel_inputContainer"]')) return box;
    }
  }
  var c = document.querySelector('[class*="MarketplacePanel_modalContent"] [class*="MarketplacePanel_inputContainer"]');
  return c ? c.closest('[class*="MarketplacePanel_modalContent"]') : null;
}
function fillModal(item) {
  var box = findSellModal();
  if (!box) return false;
  // 右填:点官方 bestPrice 标签(买单价),与 MWITools 同机制
  var best = box.querySelector('span[class*="MarketplacePanel_bestPrice"]');
  if (best) best.click();
  var priceInputs = box.querySelectorAll('[class*="MarketplacePanel_priceInputs"] input');
  if (priceInputs.length) setReactValue(priceInputs[0], item.price);
  var qtyInputs = box.querySelectorAll('[class*="MarketplacePanel_quantityInputs"] input');
  if (qtyInputs.length) setReactValue(qtyInputs[0], item.qty);
  else {
    var all = box.querySelectorAll('[class*="MarketplacePanel_inputContainer"] input');
    if (all.length > 1) setReactValue(all[all.length - 1], item.qty);
  }
  box.scrollIntoView({ block: "center", behavior: "smooth" });
  return true;
}
function openItemSell(item, done) {
  // 1) 已开着出售表单直接填
  if (fillModal(item)) return done(true);
  // 2) 在市场列表里找该物品行并点开
  var rows = document.querySelectorAll('[class*="MarketplacePanel_item"],[class*="MarketplacePanel_marketItems"] > *');
  var row = null;
  rows.forEach(function (r) { if (!row && (r.textContent || "").indexOf(item.name) >= 0) row = r; });
  if (row) row.click();
  var tries = 0;
  var timer = setInterval(function () {
    tries++;
    // 点「新建出售/立即出售」类按钮
    if (findSellModal()) { if (fillModal(item)) { clearInterval(timer); done(true); } return; }
    var btn = document.querySelector('[class*="MarketplacePanel_newSellListingButton"]');
    if (btn) btn.click(); // 只开表单,绝不点弹窗内确认出售
    if (fillModal(item)) { clearInterval(timer); done(true); }
    else if (tries > 12) { clearInterval(timer); done(false); }
  }, 450);
}
function gotoMarket(done) {
  if (document.querySelector('[class*="MarketplacePanel_itemFilterContainer"]')) return done();
  var target = null;
  document.querySelectorAll('button,[role="button"],a').forEach(function (el) {
    if (target) return;
    var label = (el.getAttribute("aria-label") || el.getAttribute("title") || "");
    if (/marketplace|市场/i.test(label)) target = el;
  });
  if (!target) document.querySelectorAll('svg[aria-label]').forEach(function (svg) {
    if (!target && /market/i.test(svg.getAttribute("aria-label") || "")) target = svg.closest("button,div") || svg;
  });
  if (target) target.click(); else setStatus("请点左侧市场图标,队列已保存");
  var tries = 0;
  var t = setInterval(function () {
    tries++;
    if (document.querySelector('[class*="MarketplacePanel_itemFilterContainer"]') || tries > 20) { clearInterval(t); done(); }
  }, 400);
}
var qbar = null;
function ensureQueueBar() {
  var onMarket = !!document.querySelector('[class*="MarketplacePanel_itemFilterContainer"]');
  if (!onMarket || !queue.length) { if (qbar) { qbar.remove(); qbar = null; } return; }
  if (qbar && document.contains(qbar)) return;
  if (!document.getElementById("msell-css")) {
    var st = document.createElement("style"); st.id = "msell-css"; st.textContent = CSS;
    document.head.appendChild(st);
  }
  qbar = document.createElement("div"); qbar.id = "msell-qbar";
  qbar.style.cssText = "position:fixed;left:8px;right:8px;bottom:calc(64px + env(safe-area-inset-bottom));z-index:9999;display:flex;gap:6px;align-items:center;padding:7px 9px;border-radius:10px;background:rgba(10,14,28,.88);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.18);color:#e8ecf6;font-size:.8125rem";
  qbar.innerHTML = '<span id="msell-qbar-t" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">批量上架队列</span>' +
    '<button id="msell-qbar-next" style="background:rgba(88,180,120,.25);border:1px solid rgba(88,180,120,.6);color:#c9f5d8;border-radius:7px;padding:6px 12px">填下一个</button>' +
    '<button id="msell-qbar-end" style="background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.25);color:#dbe4f5;border-radius:7px;padding:6px 10px">结束</button>';
  document.body.appendChild(qbar);
  qbar.querySelector("#msell-qbar-next").addEventListener("click", fillNext);
  qbar.querySelector("#msell-qbar-end").addEventListener("click", function () { queue = []; qi = -1; ensureQueueBar(); });
}
function fillNext() {
  qi++;
  if (qi >= queue.length) {
    setStatus("队列完成");
    if (queueEl) queueEl.textContent = "全部填完,核对官方表单后逐个确认";
    qi = queue.length - 1;
    return;
  }
  var item = queue[qi];
  ensureQueueBar(); var qt = qbar && qbar.querySelector("#msell-qbar-t"); if (qt) qt.textContent = "批量上架 " + (qi + 1) + "/" + queue.length + " " + item.name + " ×" + item.qty + " @" + fmt(item.price); setStatus("填 " + (qi + 1) + "/" + queue.length + " " + item.name);
  openItemSell(item, function (ok) {
    if (ok) setStatus("已填 " + item.name + " ×" + item.qty + " @" + fmt(item.price) + ",请核对确认");
    else setStatus("没找到 " + item.name + " 表单,请手动打开该物品出售页再点填下一个");
  });
}

/* ---------- 挂载 ---------- */
var scheduled = false;
function schedule() {
  if (scheduled) return; scheduled = true;
  setTimeout(function () { scheduled = false; try { ensurePanel(); } catch (e) {} }, 600);
}
function start() {
  loadNames();
  schedule();
  try {
    new MutationObserver(function (recs) {
      var relevant = recs.some(function (r) {
        var t = r.target;
        return !(t && t.closest && t.closest("#msell"));
      });
      if (relevant) schedule();
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(schedule, 2500); ensureFab(); loadPrices();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
})();
