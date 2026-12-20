// ==UserScript==
// @name         [银河奶牛]GM
// @name:en      Milky Way Idle GM
// @namespace    http://tampermonkey.net/
// @version      2.35.0-gm
// @updateURL    https://raw.githubusercontent.com/z8bc/mwi-plugins/main/gm.user.js
// @downloadURL  https://raw.githubusercontent.com/z8bc/mwi-plugins/main/gm.user.js
// @description  GM：分赃/出警/升级（食用工具）+利润/资产/生活等模块，全中文界面，官方 UI 风紧凑界面，分赃/出警/升级为官方同款 tab 钉在交战旁，每模块可单独开关，Safari/Addons 兼容
// @author       Truth_Light（原作者）/ Muse（拆分与悬浮窗适配）
// @license      CC-BY-NC-SA-4.0
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://test.milkywayidlecn.com/*
// @icon         https://www.milkywayidle.com/favicon.svg
// @connect      raw.githubusercontent.com
// @connect      www.milkywayidlecn.com
// @grant        GM.xmlHttpRequest
// @grant        GM_registerMenuCommand
// @grant        GM_openInTab
// @grant        GM_setValue
// @grant        GM_getValue
// @run-at       document-start
// ==/UserScript==

/*
 * 插件合集版：模块开关框架 + 自研轻量模块为 Muse 新增；
 * 分赃/出警/升级基于 [银河奶牛]食用工具 v0.514（作者 Truth_Light，Greasy Fork 499963），
 * 授权 CC BY-NC-SA 4.0。本文件为非商业个人使用拆分版，同样以 CC BY-NC-SA 4.0 分享。
 * 保留「分赃 / 出警」两个功能及其必需依赖，并新增「升级」：战斗技能等级/经验/小时/
 * 距下一级还差多少/预计升级时间（等级与总经验取自 init_character_data，
 * 经验速率沿用分赃的本场战斗经验÷战斗时长，经验表用游戏自带 levelExperienceTable）。必需依赖（市场价、特殊物品估价、战斗地图/怪物掉落表、
 * 食物消耗统计、中文名对照）；开箱记录、离线统计、公会、强化、地牢、设置页等其余功能已移除。
 * 分赃/出警的统计与弹窗代码为原版原文，未改计算逻辑；改动仅限：
 * 1) 入口为小号悬浮条：position:fixed 浮在最上层保证能显示，但位置钉在战斗页「交战」标签右侧、不可拖动，定时校正；找不到「交战」时暂缩在右下角，找到后自动钉过去；
 * 2) Safari/Addons 兼容层：内嵌 lz-string、GM 接口垫片；
 * 3) 消息处理只保留战斗相关分支（new_battle / init_character_data / 战斗 action）。
 */



/* ===== 提前监听 v2（修复 Safari 一直不变绿）=====
 * v1 只在脚本自身环境里改 MessageEvent.prototype。若 Addons 把脚本跑在
 * 隔离环境，游戏页面里的 WebSocket 消息根本不经过这个原型，状态永远
 * 不变绿。这里改成双通道：
 * 1) 把监听代码注入游戏页面本身执行，抓到战斗消息后用 postMessage
 *    传回脚本环境；
 * 2) 脚本环境里也保留原监听作兜底（注入被 CSP 拦时用）。
 * 两条通道抓到同一条消息时按内容哈希去重（3 秒内只处理一次）。
 * 主逻辑没就绪前先缓存，主逻辑启动后重放。计算逻辑未改动。 */
(function () {
    try {
        if (window.__edibleEarlyHookInstalled) return;
        window.__edibleEarlyHookInstalled = true;
        window.__edibleEarlyQueue = window.__edibleEarlyQueue || [];
        window.__edibleMsgCounts = window.__edibleMsgCounts || { init: 0, battle: 0 };
        var seen = {};
        function feed(message) {
            try {
                if (typeof message !== "string") return;
                if (message.indexOf('"new_battle"') <= -1 &&
                    message.indexOf('"battle_updated"') <= -1 &&
                    message.indexOf('"init_character_data"') <= -1 &&
                    message.indexOf('"character_items_updated"') <= -1 &&
                    message.indexOf('"items_updated"') <= -1 &&
                    message.indexOf('"character_skills_updated"') <= -1 &&
                    message.indexOf('"skills_updated"') <= -1 &&
                    message.indexOf('"action_completed"') <= -1) return;
                var h = 5381;
                for (var i = 0; i < message.length; i++) h = ((h << 5) + h + message.charCodeAt(i)) | 0;
                var now = Date.now();
                if (seen[h] && now - seen[h] < 3000) return;
                seen[h] = now;
                if (typeof window.__edibleHandleMessage === "function") {
                    window.__edibleHandleMessage(message);
                } else {
                    window.__edibleEarlyQueue.push(message);
                    if (window.__edibleEarlyQueue.length > 20) window.__edibleEarlyQueue.shift();
                }
            } catch (e) {}
        }
        window.__edibleFeedMessage = feed;

        // 通道1：接收注入到游戏页面里的监听传回的消息
        window.addEventListener("message", function (e) {
            try {
                if (e.origin && e.origin !== window.location.origin) return;
                var d = e.data;
                if (d && d.__edibleBridge === 1 && typeof d.message === "string") feed(d.message);
            } catch (err) {}
        });

        function ediblePageHook() {
            try {
                if (window.__ediblePageHookInstalled) return;
                window.__ediblePageHookInstalled = true;
                var desc = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
                if (!desc || typeof desc.get !== "function") return;
                var oriGet = desc.get;
                desc.get = function () {
                    var socket = this.currentTarget;
                    if (!(socket instanceof WebSocket)) return oriGet.call(this);
                    var url = socket.url || "";
                    if (url.indexOf("milkywayidle") <= -1) return oriGet.call(this);
                    var message = oriGet.call(this);
                    try { Object.defineProperty(this, "data", { value: message }); } catch (e) {}
                    try {
                        if (typeof message === "string" &&
                            (message.indexOf('"new_battle"') > -1 ||
                             message.indexOf('"battle_updated"') > -1 ||
                             message.indexOf('"init_character_data"') > -1 ||
                             message.indexOf('"items_updated"') > -1 ||
                             message.indexOf('"character_skills_updated"') > -1 ||
                             message.indexOf('"skills_updated"') > -1 ||
                             message.indexOf('"action_completed"') > -1)) {
                            window.postMessage({ __edibleBridge: 1, message: message }, window.location.origin);
                        }
                    } catch (e) {}
                    return message;
                };
                Object.defineProperty(MessageEvent.prototype, "data", desc);
            } catch (e) {}
        }

        var injectTries = 0;
        function injectPageHook() {
            try {
                if (window.__ediblePageHookInstalled) return; // 脚本与页面同环境时已装好
                var root = document.head || document.documentElement;
                if (!root) throw new Error("no root yet");
                var sc = document.createElement("script");
                sc.textContent = "(" + ediblePageHook.toString() + ")();";
                root.appendChild(sc);
                sc.remove();
            } catch (e) {
                if (++injectTries < 20) setTimeout(injectPageHook, 250);
            }
        }
        injectPageHook();

        // 通道2：脚本环境内直接监听（兜底；与通道1重复时 feed 会去重）
        var desc2 = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
        if (desc2 && typeof desc2.get === "function") {
            var oriGet2 = desc2.get;
            desc2.get = function () {
                var socket = this.currentTarget;
                if (!(socket instanceof WebSocket)) return oriGet2.call(this);
                var url = socket.url || "";
                if (url.indexOf("milkywayidle") <= -1) return oriGet2.call(this);
                var message = oriGet2.call(this);
                try { Object.defineProperty(this, "data", { value: message }); } catch (e) {}
                feed(message);
                return message;
            };
            Object.defineProperty(MessageEvent.prototype, "data", desc2);
        }
    } catch (e) {}
})();

/* ===== Safari/Addons 兼容层（原版逻辑在下方，未改动） ===== */
(function () {
    var g = typeof globalThis !== 'undefined' ? globalThis : window;
    var PREFIX = 'EdibleTools_GM_';
    if (typeof g.GM_getValue !== 'function') {
        g.GM_getValue = function (key, def) {
            try {
                var raw = localStorage.getItem(PREFIX + key);
                if (raw === null) return def;
                try { return JSON.parse(raw); } catch (e) { return raw; }
            } catch (e) { return def; }
        };
    }
    if (typeof g.GM_setValue !== 'function') {
        g.GM_setValue = function (key, value) {
            try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch (e) {}
        };
    }
    if (typeof g.GM_openInTab !== 'function') {
        g.GM_openInTab = function (url) { window.open(url, '_blank'); };
    }
    g.__edibleMenuCommands = g.__edibleMenuCommands || [];
    if (typeof g.GM_registerMenuCommand !== 'function') {
        g.GM_registerMenuCommand = function (name, fn) {
            g.__edibleMenuCommands.push({ name: name, fn: fn });
        };
    }
    if (typeof g.GM === 'undefined' || !g.GM) g.GM = {};
    if (typeof g.GM.xmlHttpRequest !== 'function') {
        g.GM.xmlHttpRequest = function (opts) {
            var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            var timer = null;
            if (ctrl && opts.timeout) {
                timer = setTimeout(function () {
                    ctrl.abort();
                    if (opts.ontimeout) opts.ontimeout();
                }, opts.timeout);
            }
            fetch(opts.url, { method: opts.method || 'GET', signal: ctrl ? ctrl.signal : undefined })
                .then(function (resp) {
                    return resp.text().then(function (text) {
                        if (timer) clearTimeout(timer);
                        if (opts.onload) opts.onload({ status: resp.status, responseText: text, response: text });
                    });
                })
                .catch(function (err) {
                    if (timer) clearTimeout(timer);
                    if (err && err.name === 'AbortError') return; // ontimeout 已回调
                    if (opts.onerror) opts.onerror(err);
                });
        };
    }
})();


/* lz-string 1.5.0（MIT，原版 @require 同一文件，内嵌以兼容 Safari/Addons） */
var LZString=function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i}();"function"==typeof define&&define.amd?define(function(){return LZString}):"undefined"!=typeof module&&null!=module?module.exports=LZString:"undefined"!=typeof angular&&null!=angular&&angular.module("LZString",[]).factory("LZString",function(){return LZString});


/* 等游戏把 initClientData 写进 localStorage 再启动原版，避免抢跑静默退出（最多等45秒） */
(async function () {
    var waited = 0;
    while (waited < 45000) {
        var ready = false;
        try { ready = !!localStorage.getItem('initClientData') && !!document.body; } catch (e) {}
        if (ready) break;
        await new Promise(function (r) { setTimeout(r, 500); });
        waited += 500;
    }


/* ===== 以下为原版 v0.514 代码（仅保留分赃/出警及其依赖） ===== */

(async function() {
    'use strict';
    const currentHostname = window.location.hostname;
    let isCN = true; // GM 全中文：固定中文，不跟随游戏语言设置
    let lastWs = null;
    const itemSelector = '.ItemDictionary_drop__24I5f';
    const iconSelector = '.Icon_icon__2LtL_ use';
    const chestNameSelector = "#root > div > div > div.ItemDictionary_modalWrapper__1Ywn2 > div > div.Modal_modal__1Jiep > div.Modal_modalContent__3FKyF > div > div.ItemDictionary_itemAndDescription__28_he > div.Item_itemContainer__x7kH1 > div > div > div > div > svg > use"

    const DEFAULT_EDIBLE_TOOLS_SET = {
        enableCloakPrice: true,
        enableRareItemExpectPrice: true,
        enableHideOldVersionChestData: true,
        enableHideChestExpectation: false,
        enableMarketTaxCalculation: false,
        enablePointCombatLevel: true,
        enableCowbellPrice: true,
        marketApiSource: 'official',
        forceLanguage: 'none',
        foodWarningThreshold: 12,
        enableShowToast: true
    };

    const rawSet = JSON.parse(localStorage.getItem('Edible_Tools_Set')) || {};
    let Edible_Tools_Set = Object.assign({}, DEFAULT_EDIBLE_TOOLS_SET, rawSet);
    isCN = true; // 忽略食用工具的语言设置，GM 永远中文
    let formattedChestDropData = {};
    let battlePlayerFood = {};
    let battlePlayerLoot = {};
    let battlePlayerData = {};
    let battlePlayerFoodConsumable = {};
    let battleDuration;
    let battleRunCount;
    let battleDifficultyTier;
    let needTestFood = true;
    let DungeonData = {};
    let now_battle_map;
    let enhancementLevel;
    let currentEnhancingIndex = 1;
    let enhancementData = {
        [currentEnhancingIndex]: { "强化数据": {}, "其他数据": {} }
    };
    let currentPlayerID = null;
    let currentPlayerName = null;
    let item_icon_url

    let processCombatConsumablesRunCount = 0;
    // 「升级」功能状态：每位玩家的技能总经验基准 + 本场已获经验基线
    let skillStateByPlayer = {};
    try {
        const savedSkills = JSON.parse(localStorage.getItem('Edible_Tools_skillBase') || '{}');
        if (savedSkills && typeof savedSkills === 'object') skillStateByPlayer = savedSkills;
    } catch (e) {}
    let floatingTabsContainer = null;
    let floatingStatusEl = null;

    let marketData = JSON.parse(localStorage.getItem('Edible_Tools_marketAPI_json'));

    const init_Client_Data = JSON.parse(LZString.decompressFromUTF16(localStorage.getItem('initClientData')));

    if (!init_Client_Data) return;
    if (init_Client_Data.type !== 'init_client_data') return;
    const xp_table = init_Client_Data.levelExperienceTable;
    const item_hrid_to_name = {};
    for (const key in init_Client_Data.itemDetailMap) {
        const item = init_Client_Data.itemDetailMap[key];
        if (item && typeof item === 'object' && item.name) {
            item_hrid_to_name[key] = item.name;
        }
    }
    //console.log(item_hrid_to_name)
    const item_name_to_hrid = Object.fromEntries(
        Object.entries(item_hrid_to_name).map(([key, value]) => [value, key])
    );

    function formatmwiToolsMarketData(mwiToolsMarketData, item_hrid_to_name) {
        const result = { market: {} };

        if (!mwiToolsMarketData || !mwiToolsMarketData.marketData) {
            console.error('无效的 MWITools 市场数据');
            return result;
        }

        for (const itemPath in mwiToolsMarketData.marketData) {
            const priceEntry = mwiToolsMarketData.marketData[itemPath]?.["0"];

            if (!priceEntry || typeof priceEntry.a !== 'number' || typeof priceEntry.b !== 'number') {
                continue;
            }

            let itemName = item_hrid_to_name[itemPath];
            if (!itemName) { continue; }

            result.market[itemName] = {
                ask: priceEntry.a,
                bid: priceEntry.b
            };
        }

        return result;
    }

    /**
     * 计算食物单次消耗间隔（秒）
     * @param {string} itemName - 食物名称
     * @param {number} drinkConcentration - 饮料浓度加成
     * @param {object|null} statsData - 统计数据 { Food: {hrid: count}, Time: seconds }
     * @param {string|null} itemHrid - 食物hrid，用于查统计数据
     * @returns {number} 单次消耗间隔（秒）
     */
    function getFoodUnitTime(itemName, drinkConcentration, statsData, itemHrid) {
        if (itemName.includes('Coffee')) {
            return 300 / (1 + drinkConcentration);
        }
        if (statsData?.Time != null && itemHrid && statsData.Food?.[itemHrid] != null) {
            return statsData.Time / statsData.Food[itemHrid];
        }
        if (itemName.includes('Donut') || itemName.includes('Cake') || itemName.includes('cake')) return 75;
        if (itemName.includes('Gummy') || itemName.includes('Yogurt')) return 67;
        return 60;
    }

    const toastQueues = Array.from({ length: 3 }, () => []);
    const maxVisibleToasts = 8;
    let isToastVisible = Array(3).fill(false);

    function showToast(message, duration = 5000) {
        if (!Edible_Tools_Set.enableShowToast) return;
        const queueIndex = findBestQueue();
        if (queueIndex === -1) return;

        toastQueues[queueIndex].push({ message, duration });
        displayNextToast(queueIndex);
    }

    function findBestQueue() {
        let minLength = Infinity;
        let bestQueue = -1;

        for (let i = 0; i < toastQueues.length; i++) {
            if (toastQueues[i].length < minLength) {
                minLength = toastQueues[i].length;
                bestQueue = i;
            }
        }

        const totalToasts = toastQueues.reduce((sum, queue) => sum + queue.length, 0);
        return totalToasts < maxVisibleToasts ? bestQueue : -1;
    }

    function displayNextToast(queueIndex) {
        if (isToastVisible[queueIndex] || toastQueues[queueIndex].length === 0) return;

        const { message, duration } = toastQueues[queueIndex].shift();
        isToastVisible[queueIndex] = true;

        const toast = createToastElement(message, queueIndex);

        setTimeout(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateX(-50%) translateY(0)';
        }, 10);

        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(-50%) translateY(-1.25rem)';

            setTimeout(() => {
                if (document.body.contains(toast)) {
                    document.body.removeChild(toast);
                }
                isToastVisible[queueIndex] = false;
                displayNextToast(queueIndex);
            }, 500);
        }, duration);
    }

    function createToastElement(message, queueIndex) {
        const toast = document.createElement('div');
        toast.className = 'food-warning-toast';

        // 基础样式
        toast.style.cssText = `
        position: fixed;
        left: 50%;
        transform: translateX(-50%) translateY(1.25rem);
        background: linear-gradient(135deg, #ff6b6b, #ee5a52);
        color: white;
        padding: 0.75rem 1.25rem;
        border-radius: 0.5rem;
        z-index: 10000;
        text-align: center;
        opacity: 0;
        transition: all 0.5s cubic-bezier(0.25, 0.46, 0.45, 0.94);
        box-shadow: 0 0.25rem 0.9375rem rgba(255, 107, 107, 0.3);
        font-family: system-ui, -apple-system, sans-serif;
        font-size: 0.75rem;
        font-weight: 500;
        line-height: 1.4;
        max-width: 18.75rem;
        word-wrap: break-word;
        white-space: normal;
        border: 0.0625rem solid rgba(255, 255, 255, 0.2);
    `;

        const baseBottom = 1.25;
        const verticalSpacing = 5;
        toast.style.bottom = `${baseBottom + queueIndex * verticalSpacing}rem`;

        toast.innerHTML = `
        <div style="display: flex; align-items: center; justify-content: center; gap: 0.5rem;">
            <span style="font-size: 0.75rem;">⚠️</span>
            <span>${message}</span>
        </div>
    `;

        document.body.appendChild(toast);
        return toast;
    }

    const e2c = {
        "Coin": "金币",
        "Task Token": "任务代币",
        "Labyrinth Token": "迷宫代币",
        "Chimerical Token": "奇幻代币",
        "Sinister Token": "阴森代币",
        "Enchanted Token": "秘法代币",
        "Pirate Token": "海盗代币",
        "Guild Token": "公会代币",
        "Green Guild Credit": "绿色公会信用点",
        "Brown Guild Credit": "棕色公会信用点",
        "White Guild Credit": "白色公会信用点",
        "Blue Guild Credit": "蓝色公会信用点",
        "Purple Guild Credit": "紫色公会信用点",
        "Red Guild Credit": "红色公会信用点",
        "Silver Guild Credit": "银色公会信用点",
        "Gold Guild Credit": "金色公会信用点",
        "Cowbell": "牛铃",
        "Bag Of 10 Cowbells": "牛铃袋 (10个)",
        "Purple's Gift": "小紫牛的礼物",
        "Small Meteorite Cache": "小陨石舱",
        "Medium Meteorite Cache": "中陨石舱",
        "Large Meteorite Cache": "大陨石舱",
        "Small Artisan's Crate": "小工匠匣",
        "Medium Artisan's Crate": "中工匠匣",
        "Large Artisan's Crate": "大工匠匣",
        "Small Treasure Chest": "小宝箱",
        "Medium Treasure Chest": "中宝箱",
        "Large Treasure Chest": "大宝箱",
        "Chimerical Chest": "奇幻宝箱",
        "Chimerical Refinement Chest": "奇幻精炼宝箱",
        "Sinister Chest": "阴森宝箱",
        "Sinister Refinement Chest": "阴森精炼宝箱",
        "Enchanted Chest": "秘法宝箱",
        "Enchanted Refinement Chest": "秘法精炼宝箱",
        "Pirate Chest": "海盗宝箱",
        "Pirate Refinement Chest": "海盗精炼宝箱",
        "Purdora's Box (Skilling)": "紫多拉之盒（生活）",
        "Purdora's Box (Combat)": "紫多拉之盒（战斗）",
        "Labyrinth Refinement Chest": "迷宫精炼宝箱",
        "Scroll Of Gathering": "采集卷轴",
        "Scroll Of Gourmet": "美食卷轴",
        "Scroll Of Processing": "加工卷轴",
        "Scroll Of Efficiency": "效率卷轴",
        "Scroll Of Action Speed": "行动速度卷轴",
        "Scroll Of Combat Drop": "战斗掉落卷轴",
        "Scroll Of Attack Speed": "攻击速度卷轴",
        "Scroll Of Cast Speed": "施法速度卷轴",
        "Scroll Of Damage": "伤害卷轴",
        "Scroll Of Critical Rate": "暴击率卷轴",
        "Scroll Of Wisdom": "经验卷轴",
        "Scroll Of Rare Find": "稀有发现卷轴",
        "Blue Key Fragment": "蓝色钥匙碎片",
        "Green Key Fragment": "绿色钥匙碎片",
        "Purple Key Fragment": "紫色钥匙碎片",
        "White Key Fragment": "白色钥匙碎片",
        "Orange Key Fragment": "橙色钥匙碎片",
        "Brown Key Fragment": "棕色钥匙碎片",
        "Stone Key Fragment": "石头钥匙碎片",
        "Dark Key Fragment": "黑暗钥匙碎片",
        "Burning Key Fragment": "燃烧钥匙碎片",
        "Chimerical Entry Key": "奇幻钥匙",
        "Chimerical Chest Key": "奇幻宝箱钥匙",
        "Sinister Entry Key": "阴森钥匙",
        "Sinister Chest Key": "阴森宝箱钥匙",
        "Enchanted Entry Key": "秘法钥匙",
        "Enchanted Chest Key": "秘法宝箱钥匙",
        "Pirate Entry Key": "海盗钥匙",
        "Pirate Chest Key": "海盗宝箱钥匙",
        "Donut": "甜甜圈",
        "Blueberry Donut": "蓝莓甜甜圈",
        "Blackberry Donut": "黑莓甜甜圈",
        "Strawberry Donut": "草莓甜甜圈",
        "Mooberry Donut": "哞莓甜甜圈",
        "Marsberry Donut": "火星莓甜甜圈",
        "Spaceberry Donut": "太空莓甜甜圈",
        "Cupcake": "纸杯蛋糕",
        "Blueberry Cake": "蓝莓蛋糕",
        "Blackberry Cake": "黑莓蛋糕",
        "Strawberry Cake": "草莓蛋糕",
        "Mooberry Cake": "哞莓蛋糕",
        "Marsberry Cake": "火星莓蛋糕",
        "Spaceberry Cake": "太空莓蛋糕",
        "Gummy": "软糖",
        "Apple Gummy": "苹果软糖",
        "Orange Gummy": "橙子软糖",
        "Plum Gummy": "李子软糖",
        "Peach Gummy": "桃子软糖",
        "Dragon Fruit Gummy": "火龙果软糖",
        "Star Fruit Gummy": "杨桃软糖",
        "Yogurt": "酸奶",
        "Apple Yogurt": "苹果酸奶",
        "Orange Yogurt": "橙子酸奶",
        "Plum Yogurt": "李子酸奶",
        "Peach Yogurt": "桃子酸奶",
        "Dragon Fruit Yogurt": "火龙果酸奶",
        "Star Fruit Yogurt": "杨桃酸奶",
        "Milking Tea": "挤奶茶",
        "Foraging Tea": "采摘茶",
        "Woodcutting Tea": "伐木茶",
        "Cooking Tea": "烹饪茶",
        "Brewing Tea": "冲泡茶",
        "Alchemy Tea": "炼金茶",
        "Enhancing Tea": "强化茶",
        "Cheesesmithing Tea": "奶酪锻造茶",
        "Crafting Tea": "制作茶",
        "Tailoring Tea": "缝纫茶",
        "Super Milking Tea": "超级挤奶茶",
        "Super Foraging Tea": "超级采摘茶",
        "Super Woodcutting Tea": "超级伐木茶",
        "Super Cooking Tea": "超级烹饪茶",
        "Super Brewing Tea": "超级冲泡茶",
        "Super Alchemy Tea": "超级炼金茶",
        "Super Enhancing Tea": "超级强化茶",
        "Super Cheesesmithing Tea": "超级奶酪锻造茶",
        "Super Crafting Tea": "超级制作茶",
        "Super Tailoring Tea": "超级缝纫茶",
        "Ultra Milking Tea": "究极挤奶茶",
        "Ultra Foraging Tea": "究极采摘茶",
        "Ultra Woodcutting Tea": "究极伐木茶",
        "Ultra Cooking Tea": "究极烹饪茶",
        "Ultra Brewing Tea": "究极冲泡茶",
        "Ultra Alchemy Tea": "究极炼金茶",
        "Ultra Enhancing Tea": "究极强化茶",
        "Ultra Cheesesmithing Tea": "究极奶酪锻造茶",
        "Ultra Crafting Tea": "究极制作茶",
        "Ultra Tailoring Tea": "究极缝纫茶",
        "Gathering Tea": "采集茶",
        "Gourmet Tea": "美食茶",
        "Wisdom Tea": "经验茶",
        "Processing Tea": "加工茶",
        "Efficiency Tea": "效率茶",
        "Artisan Tea": "工匠茶",
        "Catalytic Tea": "催化茶",
        "Blessed Tea": "福气茶",
        "Stamina Coffee": "耐力咖啡",
        "Intelligence Coffee": "智力咖啡",
        "Defense Coffee": "防御咖啡",
        "Attack Coffee": "攻击咖啡",
        "Melee Coffee": "近战咖啡",
        "Ranged Coffee": "远程咖啡",
        "Magic Coffee": "魔法咖啡",
        "Super Stamina Coffee": "超级耐力咖啡",
        "Super Intelligence Coffee": "超级智力咖啡",
        "Super Defense Coffee": "超级防御咖啡",
        "Super Attack Coffee": "超级攻击咖啡",
        "Super Melee Coffee": "超级近战咖啡",
        "Super Ranged Coffee": "超级远程咖啡",
        "Super Magic Coffee": "超级魔法咖啡",
        "Ultra Stamina Coffee": "究极耐力咖啡",
        "Ultra Intelligence Coffee": "究极智力咖啡",
        "Ultra Defense Coffee": "究极防御咖啡",
        "Ultra Attack Coffee": "究极攻击咖啡",
        "Ultra Melee Coffee": "究极近战咖啡",
        "Ultra Ranged Coffee": "究极远程咖啡",
        "Ultra Magic Coffee": "究极魔法咖啡",
        "Wisdom Coffee": "经验咖啡",
        "Lucky Coffee": "幸运咖啡",
        "Swiftness Coffee": "迅捷咖啡",
        "Channeling Coffee": "吟唱咖啡",
        "Critical Coffee": "暴击咖啡",
        "Poke": "破胆之刺",
        "Impale": "透骨之刺",
        "Puncture": "破甲之刺",
        "Penetrating Strike": "贯心之刺",
        "Scratch": "爪影斩",
        "Cleave": "分裂斩",
        "Maim": "血刃斩",
        "Crippling Slash": "致残斩",
        "Smack": "重碾",
        "Sweep": "重扫",
        "Stunning Blow": "重锤",
        "Fracturing Impact": "碎裂冲击",
        "Shield Bash": "盾击",
        "Quick Shot": "快速射击",
        "Aqua Arrow": "流水箭",
        "Flame Arrow": "烈焰箭",
        "Rain Of Arrows": "箭雨",
        "Silencing Shot": "沉默之箭",
        "Steady Shot": "稳定射击",
        "Pestilent Shot": "疫病射击",
        "Penetrating Shot": "贯穿射击",
        "Water Strike": "流水冲击",
        "Ice Spear": "冰枪术",
        "Frost Surge": "冰霜爆裂",
        "Mana Spring": "法力喷泉",
        "Entangle": "缠绕",
        "Toxic Pollen": "剧毒粉尘",
        "Nature's Veil": "自然菌幕",
        "Life Drain": "生命吸取",
        "Fireball": "火球",
        "Flame Blast": "熔岩爆裂",
        "Firestorm": "火焰风暴",
        "Smoke Burst": "烟爆灭影",
        "Minor Heal": "初级自愈术",
        "Heal": "自愈术",
        "Quick Aid": "快速治疗术",
        "Rejuvenate": "群体治疗术",
        "Taunt": "嘲讽",
        "Provoke": "挑衅",
        "Toughness": "坚韧",
        "Elusiveness": "闪避",
        "Precision": "精确",
        "Berserk": "狂暴",
        "Elemental Affinity": "元素增幅",
        "Frenzy": "狂速",
        "Spike Shell": "尖刺防护",
        "Retribution": "惩戒",
        "Vampirism": "吸血",
        "Revive": "复活",
        "Insanity": "疯狂",
        "Invincible": "无敌",
        "Speed Aura": "速度光环",
        "Guardian Aura": "守护光环",
        "Fierce Aura": "物理光环",
        "Critical Aura": "暴击光环",
        "Mystic Aura": "元素光环",
        "Gobo Stabber": "哥布林长剑",
        "Gobo Slasher": "哥布林关刀",
        "Gobo Smasher": "哥布林狼牙棒",
        "Spiked Bulwark": "尖刺重盾",
        "Werewolf Slasher": "狼人关刀",
        "Griffin Bulwark": "狮鹫重盾",
        "Griffin Bulwark ★": "狮鹫重盾 ★",
        "Gobo Shooter": "哥布林弹弓",
        "Vampiric Bow": "吸血弓",
        "Cursed Bow": "咒怨之弓",
        "Cursed Bow ★": "咒怨之弓 ★",
        "Gobo Boomstick": "哥布林火棍",
        "Cheese Bulwark": "奶酪重盾",
        "Verdant Bulwark": "翠绿重盾",
        "Azure Bulwark": "蔚蓝重盾",
        "Burble Bulwark": "深紫重盾",
        "Crimson Bulwark": "绛红重盾",
        "Rainbow Bulwark": "彩虹重盾",
        "Holy Bulwark": "神圣重盾",
        "Wooden Bow": "木弓",
        "Birch Bow": "桦木弓",
        "Cedar Bow": "雪松弓",
        "Purpleheart Bow": "紫心弓",
        "Ginkgo Bow": "银杏弓",
        "Redwood Bow": "红杉弓",
        "Arcane Bow": "神秘弓",
        "Stalactite Spear": "石钟长枪",
        "Granite Bludgeon": "花岗岩大棒",
        "Furious Spear": "狂怒长枪",
        "Furious Spear ★": "狂怒长枪 ★",
        "Regal Sword": "君王之剑",
        "Regal Sword ★": "君王之剑 ★",
        "Chaotic Flail": "混沌连枷",
        "Chaotic Flail ★": "混沌连枷 ★",
        "Soul Hunter Crossbow": "灵魂猎手弩",
        "Sundering Crossbow": "裂空之弩",
        "Sundering Crossbow ★": "裂空之弩 ★",
        "Frost Staff": "冰霜法杖",
        "Infernal Battlestaff": "炼狱法杖",
        "Jackalope Staff": "鹿角兔之杖",
        "Rippling Trident": "涟漪三叉戟",
        "Rippling Trident ★": "涟漪三叉戟 ★",
        "Blooming Trident": "绽放三叉戟",
        "Blooming Trident ★": "绽放三叉戟 ★",
        "Blazing Trident": "炽焰三叉戟",
        "Blazing Trident ★": "炽焰三叉戟 ★",
        "Cheese Sword": "奶酪剑",
        "Verdant Sword": "翠绿剑",
        "Azure Sword": "蔚蓝剑",
        "Burble Sword": "深紫剑",
        "Crimson Sword": "绛红剑",
        "Rainbow Sword": "彩虹剑",
        "Holy Sword": "神圣剑",
        "Cheese Spear": "奶酪长枪",
        "Verdant Spear": "翠绿长枪",
        "Azure Spear": "蔚蓝长枪",
        "Burble Spear": "深紫长枪",
        "Crimson Spear": "绛红长枪",
        "Rainbow Spear": "彩虹长枪",
        "Holy Spear": "神圣长枪",
        "Cheese Mace": "奶酪钉头锤",
        "Verdant Mace": "翠绿钉头锤",
        "Azure Mace": "蔚蓝钉头锤",
        "Burble Mace": "深紫钉头锤",
        "Crimson Mace": "绛红钉头锤",
        "Rainbow Mace": "彩虹钉头锤",
        "Holy Mace": "神圣钉头锤",
        "Wooden Crossbow": "木弩",
        "Birch Crossbow": "桦木弩",
        "Cedar Crossbow": "雪松弩",
        "Purpleheart Crossbow": "紫心弩",
        "Ginkgo Crossbow": "银杏弩",
        "Redwood Crossbow": "红杉弩",
        "Arcane Crossbow": "神秘弩",
        "Wooden Water Staff": "木制水法杖",
        "Birch Water Staff": "桦木水法杖",
        "Cedar Water Staff": "雪松水法杖",
        "Purpleheart Water Staff": "紫心水法杖",
        "Ginkgo Water Staff": "银杏水法杖",
        "Redwood Water Staff": "红杉水法杖",
        "Arcane Water Staff": "神秘水法杖",
        "Wooden Nature Staff": "木制自然法杖",
        "Birch Nature Staff": "桦木自然法杖",
        "Cedar Nature Staff": "雪松自然法杖",
        "Purpleheart Nature Staff": "紫心自然法杖",
        "Ginkgo Nature Staff": "银杏自然法杖",
        "Redwood Nature Staff": "红杉自然法杖",
        "Arcane Nature Staff": "神秘自然法杖",
        "Wooden Fire Staff": "木制火法杖",
        "Birch Fire Staff": "桦木火法杖",
        "Cedar Fire Staff": "雪松火法杖",
        "Purpleheart Fire Staff": "紫心火法杖",
        "Ginkgo Fire Staff": "银杏火法杖",
        "Redwood Fire Staff": "红杉火法杖",
        "Arcane Fire Staff": "神秘火法杖",
        "Eye Watch": "掌上监工",
        "Snake Fang Dirk": "蛇牙短剑",
        "Vision Shield": "视觉盾",
        "Gobo Defender": "哥布林防御者",
        "Vampire Fang Dirk": "吸血鬼短剑",
        "Knight's Aegis": "骑士盾",
        "Knight's Aegis ★": "骑士盾 ★",
        "Treant Shield": "树人盾",
        "Manticore Shield": "蝎狮盾",
        "Tome Of Healing": "治疗之书",
        "Tome Of The Elements": "元素之书",
        "Watchful Relic": "警戒遗物",
        "Bishop's Codex": "主教法典",
        "Bishop's Codex ★": "主教法典 ★",
        "Cheese Buckler": "奶酪圆盾",
        "Verdant Buckler": "翠绿圆盾",
        "Azure Buckler": "蔚蓝圆盾",
        "Burble Buckler": "深紫圆盾",
        "Crimson Buckler": "绛红圆盾",
        "Rainbow Buckler": "彩虹圆盾",
        "Holy Buckler": "神圣圆盾",
        "Wooden Shield": "木盾",
        "Birch Shield": "桦木盾",
        "Cedar Shield": "雪松盾",
        "Purpleheart Shield": "紫心盾",
        "Ginkgo Shield": "银杏盾",
        "Redwood Shield": "红杉盾",
        "Arcane Shield": "神秘盾",
        "Gatherer Cape": "采集者披风",
        "Gatherer Cape ★": "采集者披风 ★",
        "Artificer Cape": "工匠披风",
        "Artificer Cape ★": "工匠披风 ★",
        "Culinary Cape": "厨师披风",
        "Culinary Cape ★": "厨师披风 ★",
        "Chance Cape": "机缘披风",
        "Chance Cape ★": "机缘披风 ★",
        "Sinister Cape": "阴森披风",
        "Sinister Cape ★": "阴森披风 ★",
        "Chimerical Quiver": "奇幻箭袋",
        "Chimerical Quiver ★": "奇幻箭袋 ★",
        "Enchanted Cloak": "秘法披风",
        "Enchanted Cloak ★": "秘法披风 ★",
        "Red Culinary Hat": "红色厨师帽",
        "Snail Shell Helmet": "蜗牛壳头盔",
        "Vision Helmet": "视觉头盔",
        "Fluffy Red Hat": "蓬松红帽子",
        "Corsair Helmet": "掠夺者头盔",
        "Corsair Helmet ★": "掠夺者头盔 ★",
        "Acrobatic Hood": "杂技师兜帽",
        "Acrobatic Hood ★": "杂技师兜帽 ★",
        "Magician's Hat": "魔术师帽",
        "Magician's Hat ★": "魔术师帽 ★",
        "Cheese Helmet": "奶酪头盔",
        "Verdant Helmet": "翠绿头盔",
        "Azure Helmet": "蔚蓝头盔",
        "Burble Helmet": "深紫头盔",
        "Crimson Helmet": "绛红头盔",
        "Rainbow Helmet": "彩虹头盔",
        "Holy Helmet": "神圣头盔",
        "Rough Hood": "粗糙兜帽",
        "Reptile Hood": "爬行动物兜帽",
        "Gobo Hood": "哥布林兜帽",
        "Beast Hood": "野兽兜帽",
        "Umbral Hood": "暗影兜帽",
        "Cotton Hat": "棉帽",
        "Linen Hat": "亚麻帽",
        "Bamboo Hat": "竹帽",
        "Silk Hat": "丝帽",
        "Radiant Hat": "光辉帽",
        "Dairyhand's Top": "挤奶工上衣",
        "Forager's Top": "采摘者上衣",
        "Lumberjack's Top": "伐木工上衣",
        "Cheesemaker's Top": "奶酪师上衣",
        "Crafter's Top": "工匠上衣",
        "Tailor's Top": "裁缝上衣",
        "Chef's Top": "厨师上衣",
        "Brewer's Top": "饮品师上衣",
        "Alchemist's Top": "炼金师上衣",
        "Enhancer's Top": "强化师上衣",
        "Gator Vest": "鳄鱼马甲",
        "Turtle Shell Body": "龟壳胸甲",
        "Colossus Plate Body": "巨像胸甲",
        "Demonic Plate Body": "恶魔胸甲",
        "Anchorbound Plate Body": "锚定胸甲",
        "Anchorbound Plate Body ★": "锚定胸甲 ★",
        "Maelstrom Plate Body": "怒涛胸甲",
        "Maelstrom Plate Body ★": "怒涛胸甲 ★",
        "Marine Tunic": "海洋皮衣",
        "Revenant Tunic": "亡灵皮衣",
        "Griffin Tunic": "狮鹫皮衣",
        "Kraken Tunic": "克拉肯皮衣",
        "Kraken Tunic ★": "克拉肯皮衣 ★",
        "Icy Robe Top": "冰霜袍服",
        "Flaming Robe Top": "烈焰袍服",
        "Luna Robe Top": "月神袍服",
        "Royal Water Robe Top": "皇家水系袍服",
        "Royal Water Robe Top ★": "皇家水系袍服 ★",
        "Royal Nature Robe Top": "皇家自然系袍服",
        "Royal Nature Robe Top ★": "皇家自然系袍服 ★",
        "Royal Fire Robe Top": "皇家火系袍服",
        "Royal Fire Robe Top ★": "皇家火系袍服 ★",
        "Cheese Plate Body": "奶酪胸甲",
        "Verdant Plate Body": "翠绿胸甲",
        "Azure Plate Body": "蔚蓝胸甲",
        "Burble Plate Body": "深紫胸甲",
        "Crimson Plate Body": "绛红胸甲",
        "Rainbow Plate Body": "彩虹胸甲",
        "Holy Plate Body": "神圣胸甲",
        "Rough Tunic": "粗糙皮衣",
        "Reptile Tunic": "爬行动物皮衣",
        "Gobo Tunic": "哥布林皮衣",
        "Beast Tunic": "野兽皮衣",
        "Umbral Tunic": "暗影皮衣",
        "Cotton Robe Top": "棉袍服",
        "Linen Robe Top": "亚麻袍服",
        "Bamboo Robe Top": "竹袍服",
        "Silk Robe Top": "丝绸袍服",
        "Radiant Robe Top": "光辉袍服",
        "Dairyhand's Bottoms": "挤奶工下装",
        "Forager's Bottoms": "采摘者下装",
        "Lumberjack's Bottoms": "伐木工下装",
        "Cheesemaker's Bottoms": "奶酪师下装",
        "Crafter's Bottoms": "工匠下装",
        "Tailor's Bottoms": "裁缝下装",
        "Chef's Bottoms": "厨师下装",
        "Brewer's Bottoms": "饮品师下装",
        "Alchemist's Bottoms": "炼金师下装",
        "Enhancer's Bottoms": "强化师下装",
        "Turtle Shell Legs": "龟壳腿甲",
        "Colossus Plate Legs": "巨像腿甲",
        "Demonic Plate Legs": "恶魔腿甲",
        "Anchorbound Plate Legs": "锚定腿甲",
        "Anchorbound Plate Legs ★": "锚定腿甲 ★",
        "Maelstrom Plate Legs": "怒涛腿甲",
        "Maelstrom Plate Legs ★": "怒涛腿甲 ★",
        "Marine Chaps": "航海皮裤",
        "Revenant Chaps": "亡灵皮裤",
        "Griffin Chaps": "狮鹫皮裤",
        "Kraken Chaps": "克拉肯皮裤",
        "Kraken Chaps ★": "克拉肯皮裤 ★",
        "Icy Robe Bottoms": "冰霜袍裙",
        "Flaming Robe Bottoms": "烈焰袍裙",
        "Luna Robe Bottoms": "月神袍裙",
        "Royal Water Robe Bottoms": "皇家水系袍裙",
        "Royal Water Robe Bottoms ★": "皇家水系袍裙 ★",
        "Royal Nature Robe Bottoms": "皇家自然系袍裙",
        "Royal Nature Robe Bottoms ★": "皇家自然系袍裙 ★",
        "Royal Fire Robe Bottoms": "皇家火系袍裙",
        "Royal Fire Robe Bottoms ★": "皇家火系袍裙 ★",
        "Cheese Plate Legs": "奶酪腿甲",
        "Verdant Plate Legs": "翠绿腿甲",
        "Azure Plate Legs": "蔚蓝腿甲",
        "Burble Plate Legs": "深紫腿甲",
        "Crimson Plate Legs": "绛红腿甲",
        "Rainbow Plate Legs": "彩虹腿甲",
        "Holy Plate Legs": "神圣腿甲",
        "Rough Chaps": "粗糙皮裤",
        "Reptile Chaps": "爬行动物皮裤",
        "Gobo Chaps": "哥布林皮裤",
        "Beast Chaps": "野兽皮裤",
        "Umbral Chaps": "暗影皮裤",
        "Cotton Robe Bottoms": "棉袍裙",
        "Linen Robe Bottoms": "亚麻袍裙",
        "Bamboo Robe Bottoms": "竹袍裙",
        "Silk Robe Bottoms": "丝绸袍裙",
        "Radiant Robe Bottoms": "光辉袍裙",
        "Enchanted Gloves": "附魔手套",
        "Pincer Gloves": "蟹钳手套",
        "Panda Gloves": "熊猫手套",
        "Magnetic Gloves": "磁力手套",
        "Dodocamel Gauntlets": "渡渡驼护手",
        "Dodocamel Gauntlets ★": "渡渡驼护手 ★",
        "Sighted Bracers": "瞄准护腕",
        "Marksman Bracers": "神射护腕",
        "Marksman Bracers ★": "神射护腕 ★",
        "Chrono Gloves": "时空手套",
        "Cheese Gauntlets": "奶酪护手",
        "Verdant Gauntlets": "翠绿护手",
        "Azure Gauntlets": "蔚蓝护手",
        "Burble Gauntlets": "深紫护手",
        "Crimson Gauntlets": "绛红护手",
        "Rainbow Gauntlets": "彩虹护手",
        "Holy Gauntlets": "神圣护手",
        "Rough Bracers": "粗糙护腕",
        "Reptile Bracers": "爬行动物护腕",
        "Gobo Bracers": "哥布林护腕",
        "Beast Bracers": "野兽护腕",
        "Umbral Bracers": "暗影护腕",
        "Cotton Gloves": "棉手套",
        "Linen Gloves": "亚麻手套",
        "Bamboo Gloves": "竹手套",
        "Silk Gloves": "丝手套",
        "Radiant Gloves": "光辉手套",
        "Collector's Boots": "收藏家靴",
        "Shoebill Shoes": "鲸头鹳鞋",
        "Black Bear Shoes": "黑熊鞋",
        "Grizzly Bear Shoes": "棕熊鞋",
        "Polar Bear Shoes": "北极熊鞋",
        "Pathbreaker Boots": "开路者靴",
        "Pathbreaker Boots ★": "开路者靴 ★",
        "Centaur Boots": "半人马靴",
        "Pathfinder Boots": "探路者靴",
        "Pathfinder Boots ★": "探路者靴 ★",
        "Sorcerer Boots": "巫师靴",
        "Pathseeker Boots": "寻路者靴",
        "Pathseeker Boots ★": "寻路者靴 ★",
        "Cheese Boots": "奶酪靴",
        "Verdant Boots": "翠绿靴",
        "Azure Boots": "蔚蓝靴",
        "Burble Boots": "深紫靴",
        "Crimson Boots": "绛红靴",
        "Rainbow Boots": "彩虹靴",
        "Holy Boots": "神圣靴",
        "Rough Boots": "粗糙靴",
        "Reptile Boots": "爬行动物靴",
        "Gobo Boots": "哥布林靴",
        "Beast Boots": "野兽靴",
        "Umbral Boots": "暗影靴",
        "Cotton Boots": "棉靴",
        "Linen Boots": "亚麻靴",
        "Bamboo Boots": "竹靴",
        "Silk Boots": "丝靴",
        "Radiant Boots": "光辉靴",
        "Small Pouch": "小袋子",
        "Medium Pouch": "中袋子",
        "Large Pouch": "大袋子",
        "Giant Pouch": "巨大袋子",
        "Gluttonous Pouch": "贪食之袋",
        "Guzzling Pouch": "暴饮之囊",
        "Necklace Of Efficiency": "效率项链",
        "Fighter Necklace": "战士项链",
        "Ranger Necklace": "射手项链",
        "Wizard Necklace": "巫师项链",
        "Necklace Of Wisdom": "经验项链",
        "Necklace Of Speed": "速度项链",
        "Philosopher's Necklace": "贤者项链",
        "Earrings Of Gathering": "采集耳环",
        "Earrings Of Essence Find": "精华发现耳环",
        "Earrings Of Armor": "护甲耳环",
        "Earrings Of Regeneration": "恢复耳环",
        "Earrings Of Resistance": "抗性耳环",
        "Earrings Of Rare Find": "稀有发现耳环",
        "Earrings Of Critical Strike": "暴击耳环",
        "Philosopher's Earrings": "贤者耳环",
        "Ring Of Gathering": "采集戒指",
        "Ring Of Essence Find": "精华发现戒指",
        "Ring Of Armor": "护甲戒指",
        "Ring Of Regeneration": "恢复戒指",
        "Ring Of Resistance": "抗性戒指",
        "Ring Of Rare Find": "稀有发现戒指",
        "Ring Of Critical Strike": "暴击戒指",
        "Philosopher's Ring": "贤者戒指",
        "Trainee Milking Charm": "实习挤奶护符",
        "Basic Milking Charm": "基础挤奶护符",
        "Advanced Milking Charm": "高级挤奶护符",
        "Expert Milking Charm": "专家挤奶护符",
        "Master Milking Charm": "大师挤奶护符",
        "Grandmaster Milking Charm": "宗师挤奶护符",
        "Trainee Foraging Charm": "实习采摘护符",
        "Basic Foraging Charm": "基础采摘护符",
        "Advanced Foraging Charm": "高级采摘护符",
        "Expert Foraging Charm": "专家采摘护符",
        "Master Foraging Charm": "大师采摘护符",
        "Grandmaster Foraging Charm": "宗师采摘护符",
        "Trainee Woodcutting Charm": "实习伐木护符",
        "Basic Woodcutting Charm": "基础伐木护符",
        "Advanced Woodcutting Charm": "高级伐木护符",
        "Expert Woodcutting Charm": "专家伐木护符",
        "Master Woodcutting Charm": "大师伐木护符",
        "Grandmaster Woodcutting Charm": "宗师伐木护符",
        "Trainee Cheesesmithing Charm": "实习奶酪锻造护符",
        "Basic Cheesesmithing Charm": "基础奶酪锻造护符",
        "Advanced Cheesesmithing Charm": "高级奶酪锻造护符",
        "Expert Cheesesmithing Charm": "专家奶酪锻造护符",
        "Master Cheesesmithing Charm": "大师奶酪锻造护符",
        "Grandmaster Cheesesmithing Charm": "宗师奶酪锻造护符",
        "Trainee Crafting Charm": "实习制作护符",
        "Basic Crafting Charm": "基础制作护符",
        "Advanced Crafting Charm": "高级制作护符",
        "Expert Crafting Charm": "专家制作护符",
        "Master Crafting Charm": "大师制作护符",
        "Grandmaster Crafting Charm": "宗师制作护符",
        "Trainee Tailoring Charm": "实习缝纫护符",
        "Basic Tailoring Charm": "基础缝纫护符",
        "Advanced Tailoring Charm": "高级缝纫护符",
        "Expert Tailoring Charm": "专家缝纫护符",
        "Master Tailoring Charm": "大师缝纫护符",
        "Grandmaster Tailoring Charm": "宗师缝纫护符",
        "Trainee Cooking Charm": "实习烹饪护符",
        "Basic Cooking Charm": "基础烹饪护符",
        "Advanced Cooking Charm": "高级烹饪护符",
        "Expert Cooking Charm": "专家烹饪护符",
        "Master Cooking Charm": "大师烹饪护符",
        "Grandmaster Cooking Charm": "宗师烹饪护符",
        "Trainee Brewing Charm": "实习冲泡护符",
        "Basic Brewing Charm": "基础冲泡护符",
        "Advanced Brewing Charm": "高级冲泡护符",
        "Expert Brewing Charm": "专家冲泡护符",
        "Master Brewing Charm": "大师冲泡护符",
        "Grandmaster Brewing Charm": "宗师冲泡护符",
        "Trainee Alchemy Charm": "实习炼金护符",
        "Basic Alchemy Charm": "基础炼金护符",
        "Advanced Alchemy Charm": "高级炼金护符",
        "Expert Alchemy Charm": "专家炼金护符",
        "Master Alchemy Charm": "大师炼金护符",
        "Grandmaster Alchemy Charm": "宗师炼金护符",
        "Trainee Enhancing Charm": "实习强化护符",
        "Basic Enhancing Charm": "基础强化护符",
        "Advanced Enhancing Charm": "高级强化护符",
        "Expert Enhancing Charm": "专家强化护符",
        "Master Enhancing Charm": "大师强化护符",
        "Grandmaster Enhancing Charm": "宗师强化护符",
        "Trainee Stamina Charm": "实习耐力护符",
        "Basic Stamina Charm": "基础耐力护符",
        "Advanced Stamina Charm": "高级耐力护符",
        "Expert Stamina Charm": "专家耐力护符",
        "Master Stamina Charm": "大师耐力护符",
        "Grandmaster Stamina Charm": "宗师耐力护符",
        "Trainee Intelligence Charm": "实习智力护符",
        "Basic Intelligence Charm": "基础智力护符",
        "Advanced Intelligence Charm": "高级智力护符",
        "Expert Intelligence Charm": "专家智力护符",
        "Master Intelligence Charm": "大师智力护符",
        "Grandmaster Intelligence Charm": "宗师智力护符",
        "Trainee Attack Charm": "实习攻击护符",
        "Basic Attack Charm": "基础攻击护符",
        "Advanced Attack Charm": "高级攻击护符",
        "Expert Attack Charm": "专家攻击护符",
        "Master Attack Charm": "大师攻击护符",
        "Grandmaster Attack Charm": "宗师攻击护符",
        "Trainee Defense Charm": "实习防御护符",
        "Basic Defense Charm": "基础防御护符",
        "Advanced Defense Charm": "高级防御护符",
        "Expert Defense Charm": "专家防御护符",
        "Master Defense Charm": "大师防御护符",
        "Grandmaster Defense Charm": "宗师防御护符",
        "Trainee Melee Charm": "实习近战护符",
        "Basic Melee Charm": "基础近战护符",
        "Advanced Melee Charm": "高级近战护符",
        "Expert Melee Charm": "专家近战护符",
        "Master Melee Charm": "大师近战护符",
        "Grandmaster Melee Charm": "宗师近战护符",
        "Trainee Ranged Charm": "实习远程护符",
        "Basic Ranged Charm": "基础远程护符",
        "Advanced Ranged Charm": "高级远程护符",
        "Expert Ranged Charm": "专家远程护符",
        "Master Ranged Charm": "大师远程护符",
        "Grandmaster Ranged Charm": "宗师远程护符",
        "Trainee Magic Charm": "实习魔法护符",
        "Basic Magic Charm": "基础魔法护符",
        "Advanced Magic Charm": "高级魔法护符",
        "Expert Magic Charm": "专家魔法护符",
        "Master Magic Charm": "大师魔法护符",
        "Grandmaster Magic Charm": "宗师魔法护符",
        "Basic Task Badge": "基础任务徽章",
        "Advanced Task Badge": "高级任务徽章",
        "Expert Task Badge": "专家任务徽章",
        "Celestial Brush": "星空刷子",
        "Cheese Brush": "奶酪刷子",
        "Verdant Brush": "翠绿刷子",
        "Azure Brush": "蔚蓝刷子",
        "Burble Brush": "深紫刷子",
        "Crimson Brush": "绛红刷子",
        "Rainbow Brush": "彩虹刷子",
        "Holy Brush": "神圣刷子",
        "Celestial Shears": "星空剪刀",
        "Cheese Shears": "奶酪剪刀",
        "Verdant Shears": "翠绿剪刀",
        "Azure Shears": "蔚蓝剪刀",
        "Burble Shears": "深紫剪刀",
        "Crimson Shears": "绛红剪刀",
        "Rainbow Shears": "彩虹剪刀",
        "Holy Shears": "神圣剪刀",
        "Celestial Hatchet": "星空斧头",
        "Cheese Hatchet": "奶酪斧头",
        "Verdant Hatchet": "翠绿斧头",
        "Azure Hatchet": "蔚蓝斧头",
        "Burble Hatchet": "深紫斧头",
        "Crimson Hatchet": "绛红斧头",
        "Rainbow Hatchet": "彩虹斧头",
        "Holy Hatchet": "神圣斧头",
        "Celestial Hammer": "星空锤子",
        "Cheese Hammer": "奶酪锤子",
        "Verdant Hammer": "翠绿锤子",
        "Azure Hammer": "蔚蓝锤子",
        "Burble Hammer": "深紫锤子",
        "Crimson Hammer": "绛红锤子",
        "Rainbow Hammer": "彩虹锤子",
        "Holy Hammer": "神圣锤子",
        "Celestial Chisel": "星空凿子",
        "Cheese Chisel": "奶酪凿子",
        "Verdant Chisel": "翠绿凿子",
        "Azure Chisel": "蔚蓝凿子",
        "Burble Chisel": "深紫凿子",
        "Crimson Chisel": "绛红凿子",
        "Rainbow Chisel": "彩虹凿子",
        "Holy Chisel": "神圣凿子",
        "Celestial Needle": "星空针",
        "Cheese Needle": "奶酪针",
        "Verdant Needle": "翠绿针",
        "Azure Needle": "蔚蓝针",
        "Burble Needle": "深紫针",
        "Crimson Needle": "绛红针",
        "Rainbow Needle": "彩虹针",
        "Holy Needle": "神圣针",
        "Celestial Spatula": "星空锅铲",
        "Cheese Spatula": "奶酪锅铲",
        "Verdant Spatula": "翠绿锅铲",
        "Azure Spatula": "蔚蓝锅铲",
        "Burble Spatula": "深紫锅铲",
        "Crimson Spatula": "绛红锅铲",
        "Rainbow Spatula": "彩虹锅铲",
        "Holy Spatula": "神圣锅铲",
        "Celestial Pot": "星空壶",
        "Cheese Pot": "奶酪壶",
        "Verdant Pot": "翠绿壶",
        "Azure Pot": "蔚蓝壶",
        "Burble Pot": "深紫壶",
        "Crimson Pot": "绛红壶",
        "Rainbow Pot": "彩虹壶",
        "Holy Pot": "神圣壶",
        "Celestial Alembic": "星空蒸馏器",
        "Cheese Alembic": "奶酪蒸馏器",
        "Verdant Alembic": "翠绿蒸馏器",
        "Azure Alembic": "蔚蓝蒸馏器",
        "Burble Alembic": "深紫蒸馏器",
        "Crimson Alembic": "绛红蒸馏器",
        "Rainbow Alembic": "彩虹蒸馏器",
        "Holy Alembic": "神圣蒸馏器",
        "Celestial Enhancer": "星空强化器",
        "Cheese Enhancer": "奶酪强化器",
        "Verdant Enhancer": "翠绿强化器",
        "Azure Enhancer": "蔚蓝强化器",
        "Burble Enhancer": "深紫强化器",
        "Crimson Enhancer": "绛红强化器",
        "Rainbow Enhancer": "彩虹强化器",
        "Holy Enhancer": "神圣强化器",
        "Milk": "牛奶",
        "Verdant Milk": "翠绿牛奶",
        "Azure Milk": "蔚蓝牛奶",
        "Burble Milk": "深紫牛奶",
        "Crimson Milk": "绛红牛奶",
        "Rainbow Milk": "彩虹牛奶",
        "Holy Milk": "神圣牛奶",
        "Cheese": "奶酪",
        "Verdant Cheese": "翠绿奶酪",
        "Azure Cheese": "蔚蓝奶酪",
        "Burble Cheese": "深紫奶酪",
        "Crimson Cheese": "绛红奶酪",
        "Rainbow Cheese": "彩虹奶酪",
        "Holy Cheese": "神圣奶酪",
        "Log": "原木",
        "Birch Log": "白桦原木",
        "Cedar Log": "雪松原木",
        "Purpleheart Log": "紫心原木",
        "Ginkgo Log": "银杏原木",
        "Redwood Log": "红杉原木",
        "Arcane Log": "神秘原木",
        "Lumber": "木板",
        "Birch Lumber": "白桦木板",
        "Cedar Lumber": "雪松木板",
        "Purpleheart Lumber": "紫心木板",
        "Ginkgo Lumber": "银杏木板",
        "Redwood Lumber": "红杉木板",
        "Arcane Lumber": "神秘木板",
        "Rough Hide": "粗糙兽皮",
        "Reptile Hide": "爬行动物皮",
        "Gobo Hide": "哥布林皮",
        "Beast Hide": "野兽皮",
        "Umbral Hide": "暗影皮",
        "Rough Leather": "粗糙皮革",
        "Reptile Leather": "爬行动物皮革",
        "Gobo Leather": "哥布林皮革",
        "Beast Leather": "野兽皮革",
        "Umbral Leather": "暗影皮革",
        "Cotton": "棉花",
        "Flax": "亚麻",
        "Bamboo Branch": "竹子",
        "Cocoon": "蚕茧",
        "Radiant Fiber": "光辉纤维",
        "Cotton Fabric": "棉花布料",
        "Linen Fabric": "亚麻布料",
        "Bamboo Fabric": "竹子布料",
        "Silk Fabric": "丝绸",
        "Radiant Fabric": "光辉布料",
        "Egg": "鸡蛋",
        "Wheat": "小麦",
        "Sugar": "糖",
        "Blueberry": "蓝莓",
        "Blackberry": "黑莓",
        "Strawberry": "草莓",
        "Mooberry": "哞莓",
        "Marsberry": "火星莓",
        "Spaceberry": "太空莓",
        "Apple": "苹果",
        "Orange": "橙子",
        "Plum": "李子",
        "Peach": "桃子",
        "Dragon Fruit": "火龙果",
        "Star Fruit": "杨桃",
        "Arabica Coffee Bean": "低级咖啡豆",
        "Robusta Coffee Bean": "中级咖啡豆",
        "Liberica Coffee Bean": "高级咖啡豆",
        "Excelsa Coffee Bean": "特级咖啡豆",
        "Fieriosa Coffee Bean": "火山咖啡豆",
        "Spacia Coffee Bean": "太空咖啡豆",
        "Green Tea Leaf": "绿茶叶",
        "Black Tea Leaf": "黑茶叶",
        "Burble Tea Leaf": "紫茶叶",
        "Moolong Tea Leaf": "哞龙茶叶",
        "Red Tea Leaf": "红茶叶",
        "Emp Tea Leaf": "虚空茶叶",
        "Catalyst Of Coinification": "点金催化剂",
        "Catalyst Of Decomposition": "分解催化剂",
        "Catalyst Of Transmutation": "转化催化剂",
        "Prime Catalyst": "至高催化剂",
        "Snake Fang": "蛇牙",
        "Shoebill Feather": "鲸头鹳羽毛",
        "Snail Shell": "蜗牛壳",
        "Crab Pincer": "蟹钳",
        "Turtle Shell": "乌龟壳",
        "Marine Scale": "海洋鳞片",
        "Treant Bark": "树皮",
        "Centaur Hoof": "半人马蹄",
        "Luna Wing": "月神翼",
        "Gobo Rag": "哥布林抹布",
        "Goggles": "护目镜",
        "Magnifying Glass": "放大镜",
        "Eye Of The Watcher": "观察者之眼",
        "Icy Cloth": "冰霜织物",
        "Flaming Cloth": "烈焰织物",
        "Sorcerer's Sole": "魔法师鞋底",
        "Chrono Sphere": "时空球",
        "Frost Sphere": "冰霜球",
        "Panda Fluff": "熊猫绒",
        "Black Bear Fluff": "黑熊绒",
        "Grizzly Bear Fluff": "棕熊绒",
        "Polar Bear Fluff": "北极熊绒",
        "Red Panda Fluff": "小熊猫绒",
        "Magnet": "磁铁",
        "Stalactite Shard": "钟乳石碎片",
        "Living Granite": "花岗岩",
        "Colossus Core": "巨像核心",
        "Vampire Fang": "吸血鬼之牙",
        "Werewolf Claw": "狼人之爪",
        "Revenant Anima": "亡者之魂",
        "Soul Fragment": "灵魂碎片",
        "Infernal Ember": "地狱余烬",
        "Demonic Core": "恶魔核心",
        "Griffin Leather": "狮鹫之皮",
        "Manticore Sting": "蝎狮之刺",
        "Jackalope Antler": "鹿角兔之角",
        "Dodocamel Plume": "渡渡驼之翎",
        "Griffin Talon": "狮鹫之爪",
        "Chimerical Refinement Shard": "奇幻精炼碎片",
        "Acrobat's Ribbon": "杂技师彩带",
        "Magician's Cloth": "魔术师织物",
        "Chaotic Chain": "混沌锁链",
        "Cursed Ball": "诅咒之球",
        "Sinister Refinement Shard": "阴森精炼碎片",
        "Royal Cloth": "皇家织物",
        "Knight's Ingot": "骑士之锭",
        "Bishop's Scroll": "主教卷轴",
        "Regal Jewel": "君王宝石",
        "Sundering Jewel": "裂空宝石",
        "Enchanted Refinement Shard": "秘法精炼碎片",
        "Marksman Brooch": "神射胸针",
        "Corsair Crest": "掠夺者徽章",
        "Damaged Anchor": "破损船锚",
        "Maelstrom Plating": "怒涛甲片",
        "Kraken Leather": "克拉肯皮革",
        "Kraken Fang": "克拉肯之牙",
        "Pirate Refinement Shard": "海盗精炼碎片",
        "Pathbreaker Lodestone": "开路者磁石",
        "Pathfinder Lodestone": "探路者磁石",
        "Pathseeker Lodestone": "寻路者磁石",
        "Labyrinth Refinement Shard": "迷宫精炼碎片",
        "Butter Of Proficiency": "精通之油",
        "Thread Of Expertise": "专精之线",
        "Branch Of Insight": "洞察之枝",
        "Gluttonous Energy": "贪食能量",
        "Guzzling Energy": "暴饮能量",
        "Milking Essence": "挤奶精华",
        "Foraging Essence": "采摘精华",
        "Woodcutting Essence": "伐木精华",
        "Cheesesmithing Essence": "奶酪锻造精华",
        "Crafting Essence": "制作精华",
        "Tailoring Essence": "缝纫精华",
        "Cooking Essence": "烹饪精华",
        "Brewing Essence": "冲泡精华",
        "Alchemy Essence": "炼金精华",
        "Enhancing Essence": "强化精华",
        "Swamp Essence": "沼泽精华",
        "Aqua Essence": "海洋精华",
        "Jungle Essence": "丛林精华",
        "Gobo Essence": "哥布林精华",
        "Eyessence": "眼精华",
        "Sorcerer Essence": "法师精华",
        "Bear Essence": "熊熊精华",
        "Golem Essence": "魔像精华",
        "Twilight Essence": "暮光精华",
        "Abyssal Essence": "地狱精华",
        "Chimerical Essence": "奇幻精华",
        "Sinister Essence": "阴森精华",
        "Enchanted Essence": "秘法精华",
        "Pirate Essence": "海盗精华",
        "Labyrinth Essence": "迷宫精华",
        "Task Crystal": "任务水晶",
        "Star Fragment": "星光碎片",
        "Pearl": "珍珠",
        "Amber": "琥珀",
        "Garnet": "石榴石",
        "Jade": "翡翠",
        "Amethyst": "紫水晶",
        "Moonstone": "月亮石",
        "Sunstone": "太阳石",
        "Philosopher's Stone": "贤者之石",
        "Crushed Pearl": "珍珠碎片",
        "Crushed Amber": "琥珀碎片",
        "Crushed Garnet": "石榴石碎片",
        "Crushed Jade": "翡翠碎片",
        "Crushed Amethyst": "紫水晶碎片",
        "Crushed Moonstone": "月亮石碎片",
        "Crushed Sunstone": "太阳石碎片",
        "Crushed Philosopher's Stone": "贤者之石碎片",
        "Shard Of Protection": "保护碎片",
        "Mirror Of Protection": "保护之镜",
        "Philosopher's Mirror": "贤者之镜",
        "Basic Torch": "基础火把",
        "Advanced Torch": "进阶火把",
        "Expert Torch": "专家火把",
        "Basic Shroud": "基础斗篷",
        "Advanced Shroud": "进阶斗篷",
        "Expert Shroud": "专家斗篷",
        "Basic Beacon": "基础探照灯",
        "Advanced Beacon": "进阶探照灯",
        "Expert Beacon": "专家探照灯",
        "Basic Food Crate": "基础食物箱",
        "Advanced Food Crate": "进阶食物箱",
        "Expert Food Crate": "专家食物箱",
        "Basic Tea Crate": "基础茶叶箱",
        "Advanced Tea Crate": "进阶茶叶箱",
        "Expert Tea Crate": "专家茶叶箱",
        "Basic Coffee Crate": "基础咖啡箱",
        "Advanced Coffee Crate": "进阶咖啡箱",
        "Expert Coffee Crate": "专家咖啡箱"
    }
    const specialItemPrices = {
        'Coin': {
            ask: 1,
            bid: 1
        },
        'Cowbell': {
            ask: Edible_Tools_Set.enableCowbellPrice ? (marketData?.market?.['Bag Of 10 Cowbells']?.ask ?? 210000) / 10 : -1,
            bid: Edible_Tools_Set.enableCowbellPrice ? (marketData?.market?.['Bag Of 10 Cowbells']?.bid ?? 205000) / 10 : -1
        },
        'Chimerical Token': {
            ask: marketData?.market?.['Chimerical Essence']?.ask ?? 600,
            bid: marketData?.market?.['Chimerical Essence']?.bid ?? 600
        },
        'Sinister Token': {
            ask: marketData?.market?.['Sinister Essence']?.ask ?? 900,
            bid: marketData?.market?.['Sinister Essence']?.bid ?? 900
        },
        'Enchanted Token': {
            ask: marketData?.market?.['Enchanted Essence']?.ask ?? 2000,
            bid: marketData?.market?.['Enchanted Essence']?.bid ?? 2000
        },
        'Pirate Token': {
            ask: marketData?.market?.['Pirate Essence']?.ask ?? 4000,
            bid: marketData?.market?.['Pirate Essence']?.bid ?? 4000
        },
        'Chimerical Quiver': {
            ask: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.ask ?? 12500000) : -1,
            bid: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.bid ?? 12000000) : -1
        },
        'Sinister Cape': {
            ask: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.ask ?? 12500000) : -1,
            bid: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.bid ?? 12000000) : -1
        },
        'Enchanted Cloak': {
            ask: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.ask ?? 12500000) : -1,
            bid: Edible_Tools_Set.enableCloakPrice ? (marketData?.market?.['Mirror Of Protection']?.bid ?? 12000000) : -1
        }
    };

    const chestCosts = {
        "Chimerical Chest": {
            keyAsk: marketData?.market?.['Chimerical Chest Key']?.ask ?? 3000e3,
            keyBid: marketData?.market?.['Chimerical Chest Key']?.bid ?? 3000e3,
            entryAsk: marketData?.market?.['Chimerical Entry Key']?.ask ?? 280e3,
            entryBid: marketData?.market?.['Chimerical Entry Key']?.bid ?? 280e3
        },
        "Sinister Chest": {
            keyAsk: marketData?.market?.['Sinister Chest Key']?.ask ?? 5600e3,
            keyBid: marketData?.market?.['Sinister Chest Key']?.bid ?? 5400e3,
            entryAsk: marketData?.market?.['Sinister Entry Key']?.ask ?? 300e3,
            entryBid: marketData?.market?.['Sinister Entry Key']?.bid ?? 280e3
        },
        "Enchanted Chest": {
            keyAsk: marketData?.market?.['Enchanted Chest Key']?.ask ?? 7600e3,
            keyBid: marketData?.market?.['Enchanted Chest Key']?.bid ?? 7200e3,
            entryAsk: marketData?.market?.['Enchanted Entry Key']?.ask ?? 360e3,
            entryBid: marketData?.market?.['Enchanted Entry Key']?.bid ?? 360e3
        },
        "Pirate Chest": {
            keyAsk: marketData?.market?.['Pirate Chest Key']?.ask ?? 9400e3,
            keyBid: marketData?.market?.['Pirate Chest Key']?.bid ?? 92000e3,
            entryAsk: marketData?.market?.['Pirate Entry Key']?.ask ?? 460e3,
            entryBid: marketData?.market?.['Pirate Entry Key']?.bid ?? 440e3
        },
        "Chimerical Refinement Chest": {
            keyAsk: marketData?.market?.['Chimerical Chest Key']?.ask ?? 3000e3,
            keyBid: marketData?.market?.['Chimerical Chest Key']?.bid ?? 3000e3,
            entryAsk: marketData?.market?.['Chimerical Entry Key']?.ask ?? 280e3,
            entryBid: marketData?.market?.['Chimerical Entry Key']?.bid ?? 280e3
        },
        "Sinister Refinement Chest": {
            keyAsk: marketData?.market?.['Sinister Chest Key']?.ask ?? 5600e3,
            keyBid: marketData?.market?.['Sinister Chest Key']?.bid ?? 5400e3,
            entryAsk: marketData?.market?.['Sinister Entry Key']?.ask ?? 300e3,
            entryBid: marketData?.market?.['Sinister Entry Key']?.bid ?? 280e3
        },
        "Enchanted Refinement Chest": {
            keyAsk: marketData?.market?.['Enchanted Chest Key']?.ask ?? 7600e3,
            keyBid: marketData?.market?.['Enchanted Chest Key']?.bid ?? 7200e3,
            entryAsk: marketData?.market?.['Enchanted Entry Key']?.ask ?? 360e3,
            entryBid: marketData?.market?.['Enchanted Entry Key']?.bid ?? 360e3
        },
        "Pirate Refinement Chest": {
            keyAsk: marketData?.market?.['Pirate Chest Key']?.ask ?? 9400e3,
            keyBid: marketData?.market?.['Pirate Chest Key']?.bid ?? 92000e3,
            entryAsk: marketData?.market?.['Pirate Entry Key']?.ask ?? 460e3,
            entryBid: marketData?.market?.['Pirate Entry Key']?.bid ?? 440e3
        },
    };

    const auraAbilities = new Set([
        'revive',
        'insanity',
        'invincible',
        'fierce_aura',
        'mystic_aura',
        'speed_aura',
        'critical_aura',
        'guardian_aura',
    ]);

    async function fetchMarketData() {
        let MARKET_API_URL = "";
        let needFormat = false;

        if (Edible_Tools_Set.marketApiSource === 'official') {
            if (currentHostname == "www.milkywayidlecn.com" || currentHostname == "test.milkywayidlecn.com") {
                MARKET_API_URL = "https://www.milkywayidlecn.com/game_data/marketplace.json";
            } else {
                MARKET_API_URL = "https://www.milkywayidle.com/game_data/marketplace.json";
            }
            needFormat = true;
        } else if (Edible_Tools_Set.marketApiSource === 'github1') {
            MARKET_API_URL = "https://raw.githubusercontent.com/holychikenz/MWIApi/main/medianmarket.json";
        } else if (Edible_Tools_Set.marketApiSource === 'github2') {
            MARKET_API_URL = "https://raw.githubusercontent.com/holychikenz/MWIApi/refs/heads/main/milkyapi.json";
        }
        return new Promise((resolve, reject) => {
            GM.xmlHttpRequest({
                method: 'GET',
                url: MARKET_API_URL,
                responseType: 'json',
                timeout: 5000,
                onload: function(response) {
                    if (response.status === 200) {
                        let data = JSON.parse(response.responseText);
                        if (needFormat) {
                            data = formatmwiToolsMarketData(data, item_hrid_to_name);
                            console.log(data)
                        }
                        data.market.Coin = {ask: 1,bid: 1}
                        localStorage.setItem('Edible_Tools_marketAPI_json', JSON.stringify(data));
                        resolve(data);
                    } else {
                        console.error('获取数据失败。状态码:', response.status);
                        reject(new Error('数据获取失败'));
                    }
                },
                ontimeout: function() {
                    console.error('请求超时：超过5秒未能获取到数据');
                    reject(new Error('请求超时'));
                },
                onerror: function(error) {
                    console.error('获取数据时发生错误:', error);
                    reject(error);
                }
            });
        });
    }

    /* ===== 插件合集框架（Muse 新增）=====
       单钩子分发：handleMessage 解析一次后调 collectionDispatch，
       各模块按开关决定是否处理；市场价复用原版 marketData 一份。
       模块：分赃/出警/升级（食用工具原版）+ 利润预测/资产净值（自研）。
       界面简洁：右下角小按钮 + 开关面板。 */
    var GM_VERSION = '2.35.0';
    var COLL_MODULES = [
        { id: 'loot',    name: '分赃',     desc: '掉落/期望日入（食用工具）' },
        { id: 'food',    name: '出警',     desc: '食物剩余/消耗（食用工具）' },
        { id: 'levelup', name: '升级',     desc: '战斗技能升级时间' },
        { id: 'profit',  name: '利润预测', desc: '日入/消耗/净利润（税4%）' },
        { id: 'worth',   name: '资产净值', desc: '库存按市场价估值' },
        { id: 'trend',   name: '日利·资产走势', desc: '每日新赚/亏·净值日变化·顶栏显示' },
        { id: 'chest',   name: '开箱记录', desc: '开箱次数与产出估值' },
        { id: 'lifeprofit', name: '生活利润', desc: '各生活行动时均利润(估算)' },
        { id: 'skillring', name: '技能进度圈', desc: '折叠侧栏进度圈+等级+精准百分比' },
        { id: 'offline', name: '离线统计', desc: '离线期间库存增减估值' },
        { id: 'chestexp', name: '开箱期望', desc: '箱子期望值对比市价(重,默认关)', def: false },
        { id: 'labyrinth', name: '迷宫怪物', desc: '怪物属性/掉落期望查询(默认关)', def: false },
        { id: 'model', name: '官方模型', desc: '官方套图放大+光晕舞台呈现人物/怪物(默认开)' },
        { id: 'hit', name: 'HIT连线', desc: 'MWI-Hit-Tracker 原版引擎(开关后刷新生效)' },
        { id: 'beauty', name: '战斗美化', desc: '连线弹道/受击变色震动/血条延迟/死亡倒下', def: false },
        { id: 'stage', name: '战斗动画', desc: '牛牛动起来原版舞台+生活小窗(默认关,开关后刷新)', def: false },
        { id: 'dps', name: '战斗统计', desc: 'DPS/承伤/治疗/击杀实时统计' },
        { id: 'gearscore', name: '装备评分', desc: '已穿装备战斗属性总评' },
        { id: 'marketavg', name: '市场均价', desc: '物品买/卖/均价速查' },
        { id: 'actiontime', name: '动作时间', desc: '当前/队列耗时·完成时间·到级次数·快速次数' },
        { id: 'invtools', name: '仓库工具', desc: '仓库总结·按价值/数量/名称排序' },
        { id: 'consumtips', name: '消耗品性价比', desc: '回血回魔速度·回复性价比·日耗上限' },
        { id: 'iconbadge', name: '图标徽标', desc: '装备等级·钥匙/地图/任务序号' },
        { id: 'markettools', name: '市场工具', desc: '装备筛选·订单最小压价计算' },
        { id: 'skillbook', name: '技能书计算', desc: '技能到目标级还需多少本' },
        { id: 'enhancesim', name: '强化模拟', desc: '强化期望次数与成本估算' },
        { id: 'equipcheck', name: '装备检查', desc: '战斗/生产装备穿错警告' },
        { id: 'dpsgraph', name: '伤害图表', desc: 'DPS 走势图（透明玻璃）' },
        { id: 'links', name: '工具链接', desc: '第三方工具/模拟器链接' },
        { id: 'idlenotify', name: '空闲通知', desc: '动作队列空了弹窗提醒(默认关)', def: false },
        { id: 'tasks', name: '任务助手', desc: '任务列表/材料可完成量/可领取(MWITools)' },
        { id: 'battlebuffs', name: '战斗Buff', desc: '战斗增益/光环状态(MWITools)' },
        { id: 'guildcredit', name: '公会信用', desc: '公会信用兑换性价比(MWITools)' },
        { id: 'leaderboard', name: '排行榜', desc: '排行榜名次/经验速率(MWITools)' },
        { id: 'planning', name: '规划采购', desc: '购物车/采购计划/规划计算(MWITools)' },
        { id: 'production', name: '生产摘要', desc: '当前生产产出/缺料/最大次数(MWITools)' },
        { id: 'shortcuts', name: '快捷操作', desc: '战利品右键全开/市场双击说明' },
        { id: 'displayopts', name: '显示选项', desc: '大数M/橙色强调/字号等偏好' },
    ];
    var COLL_GROUPS = [
        { name: '战斗', ids: ['model','hit','loot','food','levelup','profit','dps','gearscore','labyrinth','beauty','stage'] },
        { name: '市场', ids: ['marketavg','markettools','chestexp','chest'] },
        { name: '资产', ids: ['worth','trend','offline','invtools'] },
        { name: '生活', ids: ['lifeprofit','skillring','actiontime','consumtips','skillbook','enhancesim'] },
        { name: '工具', ids: ['iconbadge','equipcheck','dpsgraph','links','idlenotify','tasks','battlebuffs','guildcredit','leaderboard','planning','production','shortcuts','displayopts'] },
    ];
    var COLL_ICONS = { loot:'💰', food:'🍗', levelup:'⬆️', profit:'📈', worth:'🏦', trend:'📊', chest:'📦', lifeprofit:'🌾',
        skillring:'⭕', offline:'🌙', chestexp:'🧮', labyrinth:'👾', hit:'🎯', model:'👑', beauty:'✨', stage:'🎭', dps:'⚔️', gearscore:'🛡️', marketavg:'🏷️', actiontime:'⏱️', invtools:'🗄️', consumtips:'🧪', iconbadge:'🔖', markettools:'🛒', skillbook:'📚', enhancesim:'🔨', equipcheck:'👕', dpsgraph:'📉', links:'🔗', idlenotify:'🔔', tasks:'📋', battlebuffs:'✨', guildcredit:'🏛️', leaderboard:'🏆', planning:'🛒', production:'🏭', shortcuts:'🖱️', displayopts:'🎨' };
    var COLL_VIEWS = { profit:1, worth:1, trend:1, chest:1,
        lifeprofit:1, skillring:1, offline:1, chestexp:1, labyrinth:1, beauty:1, stage:1, hit:1, model:1, dps:1, gearscore:1, marketavg:1, actiontime:1, invtools:1, consumtips:1, iconbadge:1, markettools:1, skillbook:1, enhancesim:1, equipcheck:1, dpsgraph:1, links:1, idlenotify:1, tasks:1, battlebuffs:1, guildcredit:1, leaderboard:1, planning:1, production:1, shortcuts:1, displayopts:1 };
    var collOn = {};
    try { collOn = JSON.parse(localStorage.getItem('mwi_collection_modules') || '{}'); } catch (e) {}
    COLL_MODULES.forEach(function (m) { if (collOn[m.id] === undefined) collOn[m.id] = m.def !== false; });
    ['guild','butler','diag','foodstock','enhance','market','drops'].forEach(function(k){delete collOn[k];});
    try{localStorage.removeItem('mwi_collection_enhance');localStorage.removeItem('gm_diag_off_v214');}catch(e){}
    window.__mwiCollOn = function (id) { return !!collOn[id]; };
    function collSave() {
        try { localStorage.setItem('mwi_collection_modules', JSON.stringify(collOn)); } catch (e) {}
    }

    // ---- 自研模块共享状态 ----
    var collInv = null;            // hrid|enh -> count
    var collInvNames = {};         // key -> 显示名
    var collProfit = { start: Date.now(), income: 0, cost: 0, rows: {} };
    // ---- 第二批模块状态（自研）----
    var collTrend = [];            // {t, v} 净值快照
    var collChest = { total: 0, value: 0, log: [] };
    try { collTrend = JSON.parse(localStorage.getItem('mwi_collection_trend') || '[]'); } catch (e) {}
    try { var _cc = JSON.parse(localStorage.getItem('mwi_collection_chest') || 'null'); if (_cc) collChest = _cc; } catch (e) {}
    function collSaveBatch2() {
        try {
            localStorage.setItem('mwi_collection_trend', JSON.stringify(collTrend.slice(-200)));
            localStorage.setItem('mwi_collection_chest', JSON.stringify(collChest));
        } catch (e) {}
    }

    /* ===== 日利（MWITools 每日盈亏）：净值日变化，跨天结算 ===== */
    var gmDaily = { days: {} };
    try { gmDaily = JSON.parse(localStorage.getItem('gm_daily_worth_v1') || '{"days":{}}'); } catch (e) {}
    if (!gmDaily.days) gmDaily.days = {};
    var gmDailyLastSave = 0;
    function gmDayKey(t) {
        var d = new Date(t || Date.now());
        return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    }
    var gmMktValues = null, gmMktValuesT = 0;
    function gmOfficialValues() {
        if (gmMktValues && Date.now() - gmMktValuesT < 10 * 60 * 1000) return gmMktValues;
        try {
            var raw = localStorage.getItem('marketItemValues');
            if (raw && typeof LZString !== 'undefined') {
                var obj = JSON.parse(LZString.decompressFromUTF16(raw));
                if (obj && obj.marketItemValues) { gmMktValues = obj.marketItemValues; gmMktValuesT = Date.now(); return gmMktValues; }
            }
        } catch (e) {}
        return gmMktValues;
    }
    /* 净值估值：官方 marketItemValues（按强化等级）优先，缺失回退买单价；无价物品计数不编造 */
    function gmNetWorth2(inv) {
        var vals = gmOfficialValues(), total = 0, unpriced = 0, usedOfficial = 0;
        Object.keys(inv).forEach(function (k) {
            var parts = k.split('|'), hrid = parts[0], enh = +parts[1] || 0, cnt = inv[k];
            if (!cnt) return;
            if (hrid === '/items/coin') { total += cnt; return; }
            var v = 0;
            if (vals && Array.isArray(vals[hrid]) && vals[hrid][enh] > 0) { v = vals[hrid][enh]; usedOfficial++; }
            else v = collPrice(hrid, 'bid');
            if (v > 0) total += v * cnt; else unpriced++;
        });
        return { v: total, unpriced: unpriced, basis: usedOfficial ? '官方估值' : '买单价' };
    }
    function gmDailySave(force) {
        if (!force && Date.now() - gmDailyLastSave < 5000) return;
        gmDailyLastSave = Date.now();
        try {
            var keys = Object.keys(gmDaily.days).sort();
            while (keys.length > 60) { delete gmDaily.days[keys.shift()]; }
            localStorage.setItem('gm_daily_worth_v1', JSON.stringify(gmDaily));
        } catch (e) {}
        try { if (typeof GM_setValue === 'function') GM_setValue('gm_daily_worth_v1', JSON.stringify(gmDaily)); } catch (e) {}
    }
    try {
        document.addEventListener('visibilitychange', function () { if (document.hidden) gmDailySave(true); });
        window.addEventListener('pagehide', function () { gmDailySave(true); });
    } catch (e) {}
    function gmDailyRecord(inv) {
        try {
            var nw = gmNetWorth2(inv);
            if (!(nw.v > 0)) return null;
            var today = gmDayKey(), now = Date.now();
            var rec = gmDaily.days[today];
            if (!rec) {
                var keys = Object.keys(gmDaily.days).sort();
                var prev = keys.length ? gmDaily.days[keys[keys.length - 1]] : null;
                if (prev && prev.end === undefined) prev.end = prev.last;
                var usePrev = prev && prev.basis === nw.basis && prev.end > 0;
                rec = { start: usePrev ? prev.end : nw.v, startT: now, startFromPrev: !!usePrev,
                        last: nw.v, lastT: now, basis: nw.basis, unpriced: nw.unpriced };
                gmDaily.days[today] = rec;
                gmDailySave(true);
            } else {
                if (rec.basis !== nw.basis) { rec.start = nw.v; rec.startT = now; rec.startFromPrev = false; rec.basis = nw.basis; }
                rec.last = nw.v; rec.lastT = now; rec.unpriced = nw.unpriced;
                gmDailySave(false);
            }
            gmDailyPill();
            return rec;
        } catch (e) { return null; }
    }
    function gmDailyToday() {
        var rec = gmDaily.days[gmDayKey()];
        if (!rec) return null;
        return { rec: rec, delta: rec.last - rec.start,
                 pct: rec.start > 0 ? (rec.last - rec.start) / rec.start * 100 : 0 };
    }
    function gmDailyPill() {
        try {
            var pill = document.getElementById('gm-daily-pill');
            if (!collOn.trend) { if (pill) pill.remove(); return; }
            var d = gmDailyToday();
            if (!d) return;
            if (!pill) {
                pill = document.createElement('span');
                pill.id = 'gm-daily-pill';
                pill.style.cssText = 'display:inline-flex;align-items:center;gap:4px;margin-left:8px;padding:1px 9px;line-height:1.7;border-radius:999px;'
                    + 'font-size:11.5px;font-weight:700;color:#fff;background:rgba(28,30,38,.55);'
                    + 'border:.5px solid rgba(255,255,255,.25);backdrop-filter:blur(14px) saturate(1.5);'
                    + '-webkit-backdrop-filter:blur(14px) saturate(1.5);vertical-align:middle;white-space:nowrap';
            }
            var up = d.delta >= 0;
            pill.innerHTML = '今日 <span style="color:' + (up ? '#ff5c5c' : '#2ee68c') + '">'
                + (up ? '+' : '') + collFmt(d.delta) + '</span>';
            pill.title = '今日新' + (up ? '赚' : '亏') + ' ' + collFmt(Math.abs(d.delta))
                + '（净值 ' + collFmt(d.rec.start) + ' → ' + collFmt(d.rec.last) + '，' + d.rec.basis + '）';
            var anchor = document.querySelector('[class*="Header_totalLevel"]')
                || document.querySelector('[class*="Header_name"]');
            if (anchor && anchor.parentNode) {
                if (pill.parentNode !== anchor.parentNode || pill.previousSibling !== anchor)
                    anchor.parentNode.insertBefore(pill, anchor.nextSibling);
                pill.style.position = ''; pill.style.left = ''; pill.style.top = ''; pill.style.zIndex = '';
            } else if (document.body) {
                if (pill.parentNode !== document.body) document.body.appendChild(pill);
                pill.style.position = 'fixed'; pill.style.left = '50%'; pill.style.top = 'calc(env(safe-area-inset-top,0px) + 6px)';
                pill.style.transform = 'translateX(-50%)'; pill.style.zIndex = '99998'; pill.style.marginLeft = '0';
            }
        } catch (e) {}
    }
    function collNetWorth(inv) {
        var total = 0;
        Object.keys(inv).forEach(function (k) {
            total += collPrice(k.split('|')[0], 'bid') * inv[k];
        });
        return total;
    }
    try {
        var savedProfit = JSON.parse(localStorage.getItem('mwi_collection_profit') || 'null');
        if (savedProfit && Date.now() - savedProfit.start < 24 * 3600 * 1000) collProfit = savedProfit;
    } catch (e) {}
    function collSaveProfit() {
        try { localStorage.setItem('mwi_collection_profit', JSON.stringify(collProfit)); } catch (e) {}
    }
    function collPrice(hrid, side) {
        if (hrid === '/items/coin') return 1;
        var name = (typeof item_hrid_to_name !== 'undefined' && item_hrid_to_name[hrid]) || null;
        var entry = name && marketData && marketData.market ? marketData.market[name] : null;
        if (!entry) return 0;
        var v = entry[side];
        if (!v || v < 0) v = entry[side === 'ask' ? 'bid' : 'ask'];
        return v && v > 0 ? v : 0;
    }

    /* ===== 全中文名称兜底（v2.20.0）=====
       游戏语言为英文时官方数据表里全是英文名：物品走 e2c，
       技能/怪物/生活技能走下面映射表，未知名字按词拼译，
       再不行给中文占位，绝不把英文名显示给用户。 */
    var GM_ABILITY_CN = { poke:'戳击', scratch:'抓挠', smack:'拍击', quick_shot:'快速射击',
        minor_heal:'小治疗', fireball:'火球术', water_strike:'水流冲击', entangle:'缠绕',
        impale:'穿刺', flame_arrow:'火焰箭', heal:'治疗术', ice_spear:'冰矛', cleave:'顺劈斩',
        aqua_arrow:'水箭', flame_blast:'火焰爆裂', sweep:'横扫', fracturing_impact:'碎裂冲击',
        shield_bash:'盾击', life_drain:'生命汲取', crippling_slash:'致残斩', taunt:'嘲讽',
        toughness:'坚韧', precision:'精准', pestilent_shot:'瘟疫射击', mana_spring:'法力泉涌',
        elusiveness:'灵巧闪避', vampirism:'吸血', spike_shell:'尖刺外壳', maim:'重创',
        silencing_shot:'沉默射击', steady_shot:'稳固射击', smoke_burst:'烟雾爆发',
        stunning_blow:'眩晕打击', quick_aid:'急救', rejuvenate:'回春术', firestorm:'火焰风暴',
        puncture:'穿透射击', penetrating_shot:'贯穿射击', penetrating_strike:'贯穿打击',
        berserk:'狂暴', rain_of_arrows:'箭雨', elemental_affinity:'元素亲和',
        toxic_pollen:'剧毒花粉', provoke:'挑衅', frenzy:'狂乱', frost_surge:'冰霜涌动',
        natures_veil:'自然帷幕', revive:'复活', invincible:'无敌', insanity:'疯狂',
        critical_aura:'暴击光环', speed_aura:'速度光环', fierce_aura:'猛烈光环',
        mystic_aura:'神秘光环', blizzard:'暴风雪', maelstrom:'大漩涡', chain_lightning:'连锁闪电',
        warcry:'战吼', fury:'怒火', aimed_shot:'瞄准射击', multi_shot:'多重射击' };
    var GM_MONSTER_CN = { fly:'苍蝇', jerry:'杰瑞', skunk:'臭鼬', porcupine:'豪猪', slime:'史莱姆',
        frog:'青蛙', snake:'蛇', swamp_bug:'沼泽虫', crocodile:'鳄鱼', shoebill:'鲸头鹳',
        snail:'蜗牛', crab:'螃蟹', seahorse:'海马', dolphin:'海豚', turtle:'海龟', betta:'斗鱼',
        mushroom:'蘑菇', fairy:'丛林精灵', jungle_sprite:'丛林精灵', centaur:'半人马',
        centaur_archer:'半人马弓手', treant:'树人', moon_butterfly:'月神之蝶', luna_empress:'月神女皇',
        goblin_spear:'刺刺', goblin_dagger:'砍砍', goblin_mace:'锤锤', goblin_archer:'射射',
        goblin_mage:'法法', goblin_chief:'哥布林酋长', stabby_goblin:'刺刺', slashy_goblin:'砍砍',
        smashy_goblin:'锤锤', shooty_goblin:'射射', casty_goblin:'法法',
        eye_single:'独眼怪', eye_double:'双眼怪', eye_multi:'复眼怪', cyclops:'独眼巨人', beholder:'眼魔',
        wizard_novice:'新手巫师', wizard_frost:'冰霜巫师', wizard_fire:'火焰巫师',
        wizard_arcane:'秘法巫师', wizard_archmage:'大巫师', chronofrost_sorcerer:'时霜术士',
        gummy_bear:'软糖熊', panda:'熊猫', black_bear:'黑熊', brown_bear:'棕熊',
        polar_bear:'北极熊', red_panda:'小熊猫', golem_magnet:'磁力魔像',
        golem_stalactite:'钟乳石魔像', golem_granite:'花岗岩魔像', golem_crystal:'水晶魔像',
        zombie:'僵尸', vampire:'吸血鬼', werewolf:'狼人', reaper:'死神', abyss_imp:'深渊小鬼',
        imp:'小鬼', soul_hunter:'灵魂猎手', hell_warlock:'地狱术士', infernal_warlock:'地狱术士',
        demonic_overlord:'恶魔君主', demon_lord:'恶魔领主', butterfly_cat:'蝴蝶猫',
        jackalope:'鹿角兔', camel_dodo:'骆驼渡渡鸟', manticore:'蝎尾狮', griffin:'狮鹫',
        pirate_parrot:'海盗鹦鹉', hammerhead:'双髻鲨', pirate_archer:'海盗弓箭手',
        skeleton_captain:'骷髅船长', cat_captain:'猫船长', octopus:'章鱼', kraken:'海妖',
        squire:'侍从', knight:'骑士', bishop:'主教', rook:'城堡车', queen:'王后', king:'国王',
        circus_rabbit:'马戏兔', circus_bear:'马戏熊', acrobat:'杂技演员', juggler:'抛球小丑',
        magician:'魔术师', clown:'小丑', cow:'奶牛', purple:'小紫牛' };
    var GM_SKILL_CN = { milking:'挤奶', foraging:'采摘', woodcutting:'伐木', cheesesmithing:'奶酪锻造',
        crafting:'制作', tailoring:'缝纫', cooking:'烹饪', brewing:'酿造', alchemy:'炼金',
        enhancing:'强化', stamina:'耐力', intelligence:'智力', attack:'攻击', melee:'近战',
        defense:'防御', magic:'魔法', ranged:'远程', combat:'战斗', total:'总等级' };
    var GM_WORD_CN = { azure:'蔚蓝', verdant:'翠绿', crimson:'绛红', celestial:'天界', holy:'神圣',
        arcane:'秘法', sinister:'阴森', chimerical:'奇幻', enchanted:'附魔', pirate:'海盗',
        labyrinth:'迷宫', task:'任务', basic:'基础', advanced:'高级', expert:'专家',
        super:'超级', ultra:'究极', small:'小', medium:'中', large:'大', wooden:'木', iron:'铁',
        steel:'钢', golden:'金', silver:'银', crystal:'水晶', granite:'花岗岩', magnet:'磁力',
        stalactite:'钟乳石', goblin:'哥布林', wizard:'巫师', bear:'熊', cat:'猫', rabbit:'兔',
        skeleton:'骷髅', captain:'船长', archer:'弓箭手', mage:'法师', chief:'酋长', king:'国王',
        queen:'王后', knight:'骑士', demon:'恶魔', soul:'灵魂', hunter:'猎手', hell:'地狱',
        abyss:'深渊', moon:'月', butterfly:'蝴蝶', circus:'马戏', swamp:'沼泽', eye:'眼',
        frost:'冰霜', fire:'火焰', flame:'火焰', ice:'冰', water:'水', nature:'自然',
        toxic:'剧毒', life:'生命', mana:'法力', speed:'速度', critical:'暴击', fierce:'猛烈',
        mystic:'神秘', aura:'光环', arrow:'箭', arrows:'箭', shot:'射击', strike:'打击',
        slash:'斩击', blast:'爆裂', heal:'治疗', drain:'汲取', veil:'帷幕', pollen:'花粉',
        spring:'泉涌', shell:'外壳', spike:'尖刺', smoke:'烟雾', burst:'爆发', rain:'雨',
        storm:'风暴', surge:'涌动', of:'', the:'', and:'', s:'' };
    function gmCnWords(en) {
        var words = String(en).replace(/['’]/g, ' ').split(/[\s_]+/).filter(Boolean);
        if (!words.length) return null;
        var out = '';
        for (var i = 0; i < words.length; i++) {
            var w = GM_WORD_CN[words[i].toLowerCase()];
            if (w === undefined) return null;
            out += w;
        }
        return out || null;
    }
    function gmCnName(en, fallback) {
        // 英文名 -> 中文；已是中文原样返回；查不到给中文占位（fallback），绝不返回英文
        if (!en) return fallback || '未知';
        var name = String(en).trim();
        if (/[一-鿿]/.test(name)) return name;
        var slug = name.toLowerCase().replace(/^\/[a-z]+\//, '').replace(/[\s-]+/g, '_').replace(/['’]/g, '');
        if (GM_ABILITY_CN[slug]) return GM_ABILITY_CN[slug];
        if (GM_MONSTER_CN[slug]) return GM_MONSTER_CN[slug];
        if (GM_SKILL_CN[slug]) return GM_SKILL_CN[slug];
        try {
            if (typeof e2c !== 'undefined') {
                if (e2c[name]) return e2c[name];
                var title = name.replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
                if (e2c[title]) return e2c[title];
                var star = name.replace(/\s*★\s*$/, '');
                if (e2c[star]) return e2c[star] + ' ★';
            }
        } catch (e) {}
        return gmCnWords(name) || fallback || '未知';
    }
    function gmCnKnown(en) {
        // 只翻译认得的名字（怪物/技能/物品），玩家昵称等未知英文原样保留
        if (!en || /[一-鿿]/.test(String(en))) return en;
        var cn = gmCnName(en, null);
        return cn && cn !== '未知' ? cn : en;
    }
    function collName(hrid) {
        var en = (typeof item_hrid_to_name !== 'undefined' && item_hrid_to_name[hrid])
            || String(hrid || '').replace('/items/', '').replace(/_/g, ' ');
        return gmCnName(en, '未知物品');
    }
    function collFmt(n) {
        if (!isFinite(n)) return '-';
        var a = Math.abs(n);
        if (a >= 1e12) return (n / 1e12).toFixed(2).replace(/\.0$/, '') + 'T';
        if (a >= 1e9) return (n / 1e9).toFixed(2).replace(/\.0$/, '') + 'B';
        if (a >= 1e6) return (n / 1e6).toFixed(2).replace(/\.0$/, '') + 'M';
        if (a >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
        return Math.round(n).toLocaleString();
    }


    // ---- 第三批模块（自研，模仿热门插件功能，接官方客户端数据+市场价）----
    var collOffline = null;        // {gapMin, income, cost, rows}
    var collLifeCache = null;      // {t, rows} 生活利润缓存
    function collPick(obj, names) {
        for (var i = 0; i < names.length; i++) {
            if (obj && obj[names[i]] !== undefined && obj[names[i]] !== null) return obj[names[i]];
        }
        return undefined;
    }
    function collItemList(v) {
        // 统一成 [{hrid,count,rate}]，兼容多种字段名
        var out = [];
        if (!v) return out;
        if (Array.isArray(v)) {
            v.forEach(function (x) {
                if (!x || typeof x !== 'object') return;
                var hrid = collPick(x, ['itemHrid', 'hrid', 'item_hrid']);
                if (!hrid) return;
                var cnt = collPick(x, ['count', 'amount', 'quantity']);
                if (cnt === undefined && x.minCount !== undefined) cnt = (x.minCount + (x.maxCount || x.minCount)) / 2;
                out.push({ hrid: hrid, count: cnt || 1, rate: collPick(x, ['dropRate', 'rate', 'chance']) });
            });
        } else if (typeof v === 'object') {
            Object.keys(v).forEach(function (k) {
                if (k.indexOf('/items/') === 0) out.push({ hrid: k, count: typeof v[k] === 'number' ? v[k] : 1 });
            });
        }
        return out;
    }
    function collActionSeconds(a) {
        var t = collPick(a, ['baseTimeCost', 'timeCost', 'duration', 'baseDuration']);
        if (!t || typeof t !== 'number') return 0;
        if (t > 1e7) return t / 1e9;          // 纳秒
        if (t > 3600) return t / 1000;        // 毫秒
        return t;                              // 秒
    }
    function collLifeProfitRows() {
        if (collLifeCache && Date.now() - collLifeCache.t < 5 * 60 * 1000) return collLifeCache.rows;
        var rows = [];
        try {
            var map = (typeof init_Client_Data !== 'undefined' && init_Client_Data.actionDetailMap) || {};
            Object.keys(map).forEach(function (hrid) {
                if (hrid.indexOf('/actions/combat/') === 0) return;
                var a = map[hrid];
                if (!a || typeof a !== 'object') return;
                var sec = collActionSeconds(a);
                if (!sec) return;
                var inputs = collItemList(collPick(a, ['inputItems', 'materials', 'ingredients', 'costItems', 'inputs', 'requiredItems', 'consumedItems']));
                var outputs = collItemList(collPick(a, ['outputItems', 'products', 'resultItems', 'outputs', 'producedItems', 'outputItem']));
                var drops = collItemList(collPick(a, ['dropTable', 'drops']));
                if (!outputs.length && !drops.length) return;
                var cost = 0, income = 0, priced = true;
                inputs.forEach(function (x) {
                    var pr = collPrice(x.hrid, 'ask');
                    if (!pr && x.hrid !== '/items/coin') priced = false;
                    cost += pr * x.count;
                });
                outputs.forEach(function (x) {
                    var pr = collPrice(x.hrid, 'bid');
                    if (!pr && x.hrid !== '/items/coin') priced = false;
                    income += (x.hrid === '/items/coin' ? x.count : pr * 0.96 * x.count);
                });
                drops.forEach(function (x) {
                    var pr = collPrice(x.hrid, 'bid');
                    var expect = x.count * (x.rate === undefined ? 1 : x.rate);
                    income += (x.hrid === '/items/coin' ? expect : pr * 0.96 * expect);
                });
                var net = income - cost;
                rows.push({
                    name: gmCnName(a.name || hrid.replace('/actions/', '').replace(/_/g, ' '), '未知行动'),
                    skill: gmCnName(String(collPick(a, ['skillHrid', 'category', 'type']) || '').replace('/skills/', ''), ''),
                    perHour: net * 3600 / sec, net: net, sec: sec, priced: priced
                });
            });
        } catch (e) {}
        rows.sort(function (x, y) { return y.perHour - x.perHour; });
        collLifeCache = { t: Date.now(), rows: rows };
        return rows;
    }
    function collFindArrays(obj, re, depth, out) {
        if (!obj || typeof obj !== 'object' || depth > 3 || out.length > 6) return out;
        Object.keys(obj).forEach(function (k) {
            var v = obj[k];
            if (re.test(k) && v && typeof v === 'object') out.push({ key: k, value: v });
            else if (v && typeof v === 'object' && !Array.isArray(v)) collFindArrays(v, re, depth + 1, out);
        });
        return out;
    }
    function collOfflineDiff(nowInv) {
        // 与上次保存的库存快照对差（离线统计）
        try {
            var snap = JSON.parse(localStorage.getItem('mwi_collection_snapshot') || 'null');
            var gapMin = snap ? (Date.now() - snap.t) / 60000 : 0;
            if (snap && gapMin > 10 && snap.inv) {
                var income = 0, cost = 0, rows = [];
                var keys = {};
                Object.keys(nowInv).forEach(function (k) { keys[k] = 1; });
                Object.keys(snap.inv).forEach(function (k) { keys[k] = 1; });
                Object.keys(keys).forEach(function (k) {
                    var d = (nowInv[k] || 0) - (snap.inv[k] || 0);
                    if (!d) return;
                    var hrid = k.split('|')[0];
                    var v = d > 0
                        ? (hrid === '/items/coin' ? d : collPrice(hrid, 'bid') * 0.96 * d)
                        : -collPrice(hrid, 'ask') * (-d);
                    if (d > 0) income += v; else cost += -v;
                    rows.push({ name: collName(hrid), count: d, value: v });
                });
                rows.sort(function (a, b) { return Math.abs(b.value) - Math.abs(a.value); });
                collOffline = { gapMin: gapMin, income: income, cost: cost, rows: rows.slice(0, 15) };
            }
        } catch (e) {}
    }
    var collSnapLast = 0;
    function collSaveSnapshot(inv) {
        if (Date.now() - collSnapLast < 60000) return;
        collSnapLast = Date.now();
        try { localStorage.setItem('mwi_collection_snapshot', JSON.stringify({ t: Date.now(), inv: inv })); } catch (e) {}
    }


    // ---- 第四批模块（重功能，默认关，异常隔离）----
    // === BATCH4 START ===
    var collChestExpCache = null, collMonsterCache = null;
    function collDropEV(list) {
        // list: [{hrid,count,rate}] -> 期望值（扣4%税，金币免税）
        var ev = 0, priced = true;
        (list || []).forEach(function (x) {
            var expect = x.count * (x.rate === undefined || x.rate === null ? 1 : x.rate);
            if (x.hrid === '/items/coin') { ev += expect; return; }
            var pr = collPrice(x.hrid, 'bid');
            if (!pr) priced = false;
            ev += pr * 0.96 * expect;
        });
        return { ev: ev, priced: priced };
    }
    function collChestDropList(detail) {
        if (!detail || typeof detail !== 'object') return [];
        var fields = ['dropTable', 'drops', 'lootTable', 'openableDetail', 'chestDetail',
                      'contents', 'rewards', 'outputItems', 'possibleDrops'];
        for (var i = 0; i < fields.length; i++) {
            var v = detail[fields[i]];
            if (!v) continue;
            var list = collItemList(Array.isArray(v) ? v
                : collPick(v, ['dropTable', 'drops', 'items', 'contents', 'rewards']));
            if (list.length) return list;
        }
        return [];
    }
    function collChestExpRows() {
        if (collChestExpCache && Date.now() - collChestExpCache.t < 5 * 60 * 1000) return collChestExpCache.rows;
        var rows = [];
        try {
            var map = (typeof init_Client_Data !== 'undefined' && init_Client_Data.itemDetailMap) || {};
            Object.keys(map).forEach(function (hrid) {
                var d = map[hrid];
                if (!d || typeof d !== 'object') return;
                var isChest = /(chest|crate)/.test(hrid) && !/key/.test(hrid);
                if (!isChest) return;
                var drops = collChestDropList(d);
                var r = drops.length ? collDropEV(drops) : { ev: 0, priced: false };
                var ask = collPrice(hrid, 'ask'), bid = collPrice(hrid, 'bid');
                rows.push({ hrid: hrid, name: collName(hrid), ev: r.ev, priced: r.priced,
                            hasDrops: drops.length > 0, ask: ask, bid: bid,
                            diff: drops.length && ask ? r.ev - ask : null });
            });
        } catch (e) {}
        rows.sort(function (a, b) { return (b.diff === null ? -1e18 : b.diff) - (a.diff === null ? -1e18 : a.diff); });
        collChestExpCache = { t: Date.now(), rows: rows };
        return rows;
    }
    function collMonsterRows() {
        if (collMonsterCache && Date.now() - collMonsterCache.t < 5 * 60 * 1000) return collMonsterCache.rows;
        var rows = [];
        try {
            var cd = (typeof init_Client_Data !== 'undefined') ? init_Client_Data : {};
            var map = cd.combatMonsterDetailMap || cd.monsterDetailMap || {};
            Object.keys(map).forEach(function (hrid) {
                var m = map[hrid];
                if (!m || typeof m !== 'object') return;
                var drops = collItemList(collPick(m, ['dropTable', 'drops', 'lootTable', 'possibleDrops']));
                var r = drops.length ? collDropEV(drops) : { ev: 0, priced: false };
                rows.push({
                    name: gmCnName(m.name || hrid, '未知怪物'),
                    level: collPick(m, ['level', 'combatLevel', 'monsterLevel']),
                    hp: collPick(m, ['maxHitpoints', 'hitpoints', 'hp', 'health']),
                    ev: r.ev, priced: r.priced, hasDrops: drops.length > 0,
                    dropNames: drops.slice(0, 6).map(function (x) {
                        return collName(x.hrid) + (x.rate !== undefined && x.rate !== null
                            ? ' ' + (x.rate * 100).toFixed(x.rate < 0.01 ? 2 : 1) + '%' : '');
                    }).join('、')
                });
            });
        } catch (e) {}
        rows.sort(function (a, b) { return b.ev - a.ev; });
        collMonsterCache = { t: Date.now(), rows: rows };
        return rows;
    }
    // === BATCH4 END ===


    /* ===== 战斗美化：纯 CSS/Canvas，无图片 =====
       机制参考现成插件（学机制、自研实现，未抄代码）：
       - MWI-Hit-Tracker / MWI-Hit-Tracker-Canvas（MIT，Artintel / BKN46）：
         攻击/治疗连线动画、我方彩色线敌方红线、线宽随伤害值。
       - MWI战斗美化：受击变色/震动/弹出文字/血条延迟变化/死亡倒下。
       定位靠血条差（真挨打的单位），开启即预览，关闭全移除。 */
    var gmBeauty = { obs: null, canvas: null, ctx: null, parts: [], raf: 0, layer: null, lastFloat: 0, lastHpCheck: 0, lastHitAt: 0, lastHitAmt: 0, lines: [], hpMap: (typeof WeakMap !== 'undefined' ? new WeakMap() : null), seen: (typeof WeakSet !== 'undefined' ? new WeakSet() : null) };
    function gmBeautyStyle() {
        if (document.getElementById('gm-beauty-style')) return;
        var st = document.createElement('style');
        st.id = 'gm-beauty-style';
        st.textContent = [
            '@keyframes gmFloatUp{0%{opacity:0;transform:translate(-50%,4px) scale(.85)}20%{opacity:1;transform:translate(-50%,-6px) scale(1.06)}35%{transform:translate(-50%,-11px) scale(1)}100%{opacity:0;transform:translate(-50%,-40px) scale(.98)}}',
            '@keyframes gmCritPop{0%{opacity:0;transform:translate(-50%,5px) scale(.6) rotate(-3deg)}25%{opacity:1;transform:translate(-50%,-9px) scale(1.25) rotate(1.5deg)}45%{transform:translate(-50%,-15px) scale(1.05) rotate(0)}100%{opacity:0;transform:translate(-50%,-48px) scale(1)}}',
            '@keyframes gmBannerIn{0%{opacity:0;transform:translate(-50%,-8px)}18%{opacity:1;transform:translate(-50%,0)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-6px)}}',
            '@keyframes gmShine{0%{background-position:0% 50%}100%{background-position:200% 50%}}',
            '.gm-float{position:fixed!important;z-index:100001;pointer-events:none;font-family:-apple-system,system-ui,sans-serif!important;',
            'font-weight:800!important;letter-spacing:.3px;white-space:nowrap;margin:0!important;padding:0!important;',
            'animation:gmFloatUp 1.1s ease-out forwards;',
            'text-shadow:0 1px 2px rgba(0,0,0,.85),1px 0 0 rgba(0,0,0,.55),-1px 0 0 rgba(0,0,0,.55),0 -1px 0 rgba(0,0,0,.55),0 0 8px currentColor}',
            '.gm-float-crit{animation:gmCritPop 1.3s ease-out forwards}',
            '.gm-banner{position:fixed!important;left:50%!important;top:calc(env(safe-area-inset-top,0px) + 132px)!important;transform:translateX(-50%);z-index:100002;pointer-events:none;',
            'display:flex!important;align-items:center!important;justify-content:center!important;gap:6px;',
            'height:22px!important;max-height:22px!important;width:auto!important;max-width:56vw!important;',
            'padding:0 10px!important;margin:0!important;box-sizing:border-box!important;border-radius:999px!important;',
            'font-family:-apple-system,system-ui,sans-serif!important;font-size:11px!important;line-height:22px!important;',
            'background:rgba(28,28,32,.55)!important;backdrop-filter:blur(18px) saturate(1.6);-webkit-backdrop-filter:blur(18px) saturate(1.6);',
            'border:.5px solid rgba(255,255,255,.28)!important;box-shadow:0 6px 18px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.22)!important;',
            'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;animation:gmBannerIn 1.6s ease-out forwards}',
            '.gm-banner .gm-banner-name{font-size:11px!important;font-weight:600!important;letter-spacing:.2px;line-height:22px!important;color:#fff!important;',
            '',
            '}',
            '[class*="Battle"] img,[class*="battle"] img{filter:saturate(1.35) contrast(1.08) drop-shadow(0 0 5px rgba(140,170,255,.5))}',
            '@keyframes gmShake{0%,100%{transform:translate(0,0)}30%{transform:translate(-2.5px,0)}65%{transform:translate(2px,0)}}',
            '.gm-shake{animation:gmShake .18s ease-in-out!important}',
            '@keyframes gmShakeSm{0%,100%{transform:translate(0,0)}40%{transform:translate(-1px,0)}75%{transform:translate(0.5px,0)}}',
            '.gm-shake-sm{animation:gmShakeSm .16s ease-in-out!important}',
            '.gm-hit-flash{filter:brightness(1.7) sepia(.7) hue-rotate(-45deg) saturate(3)!important;transition:filter .18s}',
            '.gm-heal-glow{filter:brightness(1.35) drop-shadow(0 0 9px rgba(80,255,150,.95))!important;transition:filter .25s}',
            '.gm-cast-glow{filter:brightness(1.3) drop-shadow(0 0 11px rgba(255,214,10,.95))!important;transition:filter .2s}',
            '.gm-dead{transform:rotate(-2deg) translateY(2px)!important;opacity:.55!important;filter:grayscale(.85)!important;transition:transform .4s ease-out,opacity .4s,filter .4s}',
            '.gm-hp-ghost{position:absolute!important;left:0;top:0;height:4px;background:rgba(255,255,255,.92);z-index:5;pointer-events:none;box-shadow:0 0 6px rgba(255,255,255,.8)}',
            '#gm-beauty-canvas{position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483000;pointer-events:none}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }
    function gmBeautyLayer() {
        if (!gmBeauty.layer || !document.body.contains(gmBeauty.layer)) {
            gmBeauty.layer = document.createElement('div');
            gmBeauty.layer.id = 'gm-beauty-layer';
            document.body.appendChild(gmBeauty.layer);
        }
        return gmBeauty.layer;
    }
    function gmEnsureCanvas() {
        if (!gmBeauty.canvas) {
            gmBeauty.canvas = document.createElement('canvas');
            gmBeauty.canvas.id = 'gm-beauty-canvas';
            document.body.appendChild(gmBeauty.canvas);
            gmBeauty.ctx = gmBeauty.canvas.getContext('2d');
        }
        var c = gmBeauty.canvas;
        if (document.body && c.parentNode !== document.body) document.body.appendChild(c);
        if (c.width !== window.innerWidth || c.height !== window.innerHeight) { c.width = window.innerWidth; c.height = window.innerHeight; }
        return c;
    }
    function gmFxLoop() {
        if (gmBeauty.raf) return;
        var tick = function () {
            var ctx = gmBeauty.ctx, c = gmBeauty.canvas;
            if (!ctx || !c) { gmBeauty.raf = 0; return; }
            ctx.clearRect(0, 0, c.width, c.height);
            var now = Date.now();
            // 连线弹道（Hit-Tracker 式）：光点沿线飞，拖尾渐隐，线宽随伤害
            gmBeauty.lines = gmBeauty.lines.filter(function (L) { return now - L.t0 < L.dur + 300; });
            gmBeauty.lines.forEach(function (L) {
                var p = Math.min((now - L.t0) / L.dur, 1);
                var hx = L.x1 + (L.x2 - L.x1) * p, hy = L.y1 + (L.y2 - L.y1) * p;
                var tail = Math.max(p - (L.proj === 'centaur' ? 0.32 : 0.85), 0); // 箭矢短拖尾
                var tx = L.x1 + (L.x2 - L.x1) * tail, ty = L.y1 + (L.y2 - L.y1) * tail;
                ctx.globalAlpha = p >= 1 ? Math.max(1 - (now - L.t0 - L.dur) / 300, 0) : 1;
                ctx.lineCap = 'round';
                ctx.shadowColor = L.color; ctx.shadowBlur = 6;
                // 外层粗辉光线
                ctx.strokeStyle = L.color; ctx.lineWidth = L.w;
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
                // 内层白芯
                ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = Math.max(0.8, L.w * 0.4);
                ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
                // 弹道头：按模型类型（箭矢/火球/粉尘/孢子/默认光点），与细弧线合一
                if (p < 1 && L.proj === 'centaur') { // 箭矢：细长光痕沿飞行方向
                    var ang = Math.atan2(L.y2 - L.y1, L.x2 - L.x1);
                    ctx.strokeStyle = '#fff6dd'; ctx.lineWidth = 1.6; ctx.shadowColor = '#f2d38a'; ctx.shadowBlur = 5;
                    ctx.beginPath();
                    ctx.moveTo(hx - Math.cos(ang) * 13, hy - Math.sin(ang) * 13);
                    ctx.lineTo(hx + Math.cos(ang) * 3, hy + Math.sin(ang) * 3); ctx.stroke();
                    ctx.fillStyle = '#f2d38a'; ctx.beginPath(); ctx.arc(hx, hy, 1.6, 0, Math.PI * 2); ctx.fill();
                } else if (p < 1 && L.proj === 'mage') { // 火球：橙色光球+火星拖尾
                    ctx.fillStyle = '#ffb347'; ctx.shadowColor = '#ff7a1a'; ctx.shadowBlur = 10;
                    ctx.beginPath(); ctx.arc(hx, hy, 3.6, 0, Math.PI * 2); ctx.fill();
                    ctx.fillStyle = '#fff3d6'; ctx.shadowBlur = 6;
                    ctx.beginPath(); ctx.arc(hx, hy, 1.7, 0, Math.PI * 2); ctx.fill();
                    if (gmBeauty.parts.length < 110 && Math.random() < 0.75)
                        gmBeauty.parts.push({ x: hx, y: hy, vx: (Math.random() - 0.5) * 0.7,
                            vy: (Math.random() - 0.5) * 0.7 + 0.25, life: 0.55,
                            r: 0.6 + Math.random() * 0.9, color: Math.random() < 0.5 ? '#ff9a3d' : '#ffd27a' });
                } else if (p < 1 && (L.proj === 'fairy' || L.proj === 'mushroom')) { // 粉尘/孢子光点
                    var pc = L.proj === 'fairy' ? '#b8f4dc' : '#d8f7c0';
                    ctx.fillStyle = pc; ctx.shadowColor = pc; ctx.shadowBlur = 7;
                    ctx.beginPath(); ctx.arc(hx, hy, L.proj === 'fairy' ? 2.2 : 2.7, 0, Math.PI * 2); ctx.fill();
                    if (gmBeauty.parts.length < 110 && Math.random() < 0.55)
                        gmBeauty.parts.push({ x: hx, y: hy, vx: (Math.random() - 0.5) * 0.5,
                            vy: -0.25 - Math.random() * 0.4, life: 0.6,
                            r: 0.5 + Math.random() * 0.8, color: pc });
                } else { // 默认光点头
                    ctx.fillStyle = '#ffffff'; ctx.shadowColor = L.color; ctx.shadowBlur = 7;
                    ctx.beginPath(); ctx.arc(hx, hy, L.w * 0.7 + 1.1, 0, Math.PI * 2); ctx.fill();
                }
                // 命中端爆闪环
                if (p >= 1) {
                    var rp = Math.min((now - L.t0 - L.dur) / 300, 1);
                    ctx.globalAlpha = (1 - rp) * 0.95;
                    ctx.strokeStyle = L.color; ctx.lineWidth = 1.4;
                    ctx.beginPath(); ctx.arc(L.x2, L.y2, 4 + rp * 15, 0, Math.PI * 2); ctx.stroke();
                }
            });
            gmBeauty.parts = gmBeauty.parts.filter(function (pt) { return pt.life > 0; });
            gmBeauty.parts.forEach(function (pt) {
                pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.06; pt.life -= 0.022;
                ctx.globalAlpha = Math.max(pt.life, 0);
                ctx.fillStyle = pt.color;
                ctx.shadowColor = pt.color; ctx.shadowBlur = 3;
                ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
            });
            ctx.globalAlpha = 1; ctx.shadowBlur = 0;
            gmBeauty.raf = (gmBeauty.parts.length || gmBeauty.lines.length) ? requestAnimationFrame(tick) : 0;
            if (!gmBeauty.raf) ctx.clearRect(0, 0, c.width, c.height);
        };
        gmBeauty.raf = requestAnimationFrame(tick);
    }
    function gmLine(src, tgt, color, amt, kind) {
        // 攻击者 -> 目标连线弹道；线宽随伤害（Hit-Tracker 机制）
        try {
            if (!src || !tgt) return null;
            gmEnsureCanvas();
            // 去重：同一对单位同色 350ms 内只画一条（多触发源防双线）
            var nowMs = Date.now();
            for (var di = gmBeauty.lines.length - 1; di >= 0; di--) {
                var dl = gmBeauty.lines[di];
                if (nowMs - dl.t0 < 350 && dl.color === color &&
                    Math.abs(dl.x2 - tgt.x) < 4 && Math.abs(dl.y2 - tgt.y) < 4 &&
                    Math.abs(dl.x1 - src.x) < 4) return dl;
            }
            var w = 1.5 + Math.min(1.5, Math.log10(Math.max(amt || 1, 1)) * 0.5); // 细优雅弧线1.5-3px
            // 自我治疗：从头顶上方落回自身，也能看到绿线
            var sx = src.x, sy = (src.el === tgt.el) ? src.y - 64 : src.y, proj = null;
            if (kind !== 'heal' && src.el && tgt.el && src.el !== tgt.el) {
                // 弹道从武器点出发（弓/火球手/拳/翅膀），与细弧线合一；模型做专属攻击动作
                var wp = gmWeaponPoint(src.el, tgt.x >= src.x ? 1 : -1);
                if (wp) { sx = wp.x; sy = wp.y; proj = wp.key; }
                gmModelAttack(src.el, tgt.el);
            }
            var L = { x1: sx, y1: sy, x2: tgt.x, y2: tgt.y, t0: Date.now(), dur: 430, color: color, w: w, proj: proj };
            gmBeauty.lines.push(L);
            if (gmBeauty.lines.length > 5) gmBeauty.lines.splice(0, gmBeauty.lines.length - 5);
            gmFxLoop();
            return L;
        } catch (e) { return null; }
    }
    function gmBurst(x, y, color, n) {
        try {
            gmEnsureCanvas();
            if (gmBeauty.parts.length > 36) gmBeauty.parts.splice(0, gmBeauty.parts.length - 36);
            for (var i = 0; i < Math.min(n || 5, 6); i++) {
                var a = Math.random() * Math.PI * 2, v = 0.5 + Math.random() * 1.7;
                gmBeauty.parts.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1.4,
                    life: 1, r: 0.7 + Math.random() * 1.1, color: color });
            }
            gmFxLoop();
        } catch (e) {}
    }
    /* 官方图片：游戏立绘是 SVG 精灵图，<svg><use href="精灵URL#id"/></svg>，
       不是 <img>。精灵 URL 模式（2026-12-19 官网实测 200）：
         怪物 https://www.milkywayidle.com/static/media/combat_monsters_sprite.<hash>.svg#<怪物id>
         角色 https://www.milkywayidle.com/static/media/avatars_sprite.<hash>.svg#<头像id>
       怪物 id = hrid 末段，如 /monsters/centaur_archer -> #centaur_archer；
       头像 id 如 blue_person_1。hash 随版本变，所以优先从页面现有 <use>
       的 href 反推精灵基址，拼任意官方立绘；页面上没有时才用已知基址兜底。 */
    var GM_SPRITE_FALLBACK = {
        monster: 'https://www.milkywayidle.com/static/media/combat_monsters_sprite.ddb69185.svg',
        avatar: 'https://www.milkywayidle.com/static/media/avatars_sprite.2845b9ce.svg',
        ability: 'https://www.milkywayidle.com/static/media/abilities_sprite.fdd1b4de.svg'
    };
    var gmSpriteBaseCache = {};
    function gmOfficialSpriteBase(kind) {
        try {
            if (gmSpriteBaseCache[kind]) return gmSpriteBaseCache[kind];
            var file = kind === 'avatar' ? 'avatars_sprite' : (kind === 'ability' ? 'abilities_sprite' : 'combat_monsters_sprite');
            var uses = document.querySelectorAll('use');
            for (var i = 0; i < uses.length; i++) {
                var href = uses[i].getAttribute('href') || uses[i].getAttribute('xlink:href') || '';
                if (href.indexOf(file) >= 0) {
                    var base = href.split('#')[0];
                    if (base) { gmSpriteBaseCache[kind] = base; return base; }
                }
            }
        } catch (e) {}
        return GM_SPRITE_FALLBACK[kind] || GM_SPRITE_FALLBACK.monster;
    }
    function gmOfficialIcon(kind, id, size) {
        // 官方立绘 HTML：kind=monster/avatar/ability，id=hrid 末段
        var clean = String(id || '').split('/').pop().replace(/[^a-z0-9_]/gi, '');
        var px = size || 44;
        return '<svg width="' + px + '" height="' + px + '" viewBox="0 0 100 100" ' +
            'style="display:inline-block;vertical-align:middle" aria-hidden="true">' +
            '<use href="' + gmOfficialSpriteBase(kind) + '#' + clean + '"></use></svg>';
    }
    function gmOfficialStrip() {
        // 详情页官方立绘条：证明立绘走官方精灵图（半人马弓手/丛林精灵/北极熊/角色）
        return '<div style="display:flex;gap:10px;align-items:flex-end;margin:8px 0 2px">' +
            gmOfficialIcon('avatar', 'blue_person_1', 46) +
            gmOfficialIcon('monster', 'centaur_archer', 52) +
            gmOfficialIcon('monster', 'jungle_sprite', 44) +
            gmOfficialIcon('monster', 'polar_bear', 50) +
            '<span class="gm-sub">立绘：游戏官方精灵图</span></div>';
    }
    /* 战斗单位定位（第十六批：官网真实 DOM 优先，启发式兜底）：
       官网游客实测结构（2026-12-19，哈希后缀会变，前缀匹配）：
         卡片 div[class*="CombatUnit_combatUnit"]（死亡加 CombatUnit_dead）
         名字 div[class*="CombatUnit_name"]；血条 HitpointsBar_hitpointsBar
         内 ProgressBar_text 文本「当前/上限」；蓝条 ManapointsBar_manapointsBar
         模型区 CombatUnit_model（怪物 svg[aria-label="/monsters/x"]>use 精灵#x；
         我方 Avatar 两个 svg aria-label avatar/outfit）
         状态区 CombatUnit_status（自动攻击/施法进度条）；
         外层 BattlePanel_battleArea > playersArea(左)/monstersArea(右)。
       血量减少 = 真挨打，差值就是伤害数字。 */
    function gmFindUnitsReal() {
        var units = [];
        try {
            var cards = document.querySelectorAll('[class*="CombatUnit_combatUnit"]');
            for (var i = 0; i < cards.length; i++) {
                var card = cards[i];
                if (card.closest && card.closest('#gm-beauty-layer,.gm-panel,#edible-float-window')) continue;
                var rect = card.getBoundingClientRect ? card.getBoundingClientRect() : null;
                if (!rect || rect.width < 30 || rect.height < 40) continue;
                // 血量：HitpointsBar 内的 ProgressBar_text「当前/上限」无空格
                var hp = null, maxHp = null;
                var hpBar = card.querySelector('[class*="HitpointsBar_hitpointsBar"]');
                var hpText = '';
                if (hpBar) {
                    var pt = hpBar.querySelector('[class*="ProgressBar_text"]');
                    hpText = (pt ? pt.textContent : hpBar.textContent) || '';
                }
                var m = hpText.match(/([\d,]+)\s*\/\s*([\d,]+)/);
                if (!m) continue;
                hp = parseInt(m[1].replace(/,/g, ''), 10);
                maxHp = parseInt(m[2].replace(/,/g, ''), 10);
                // 阵营：祖先 playersArea/monstersArea，取不到按左右半屏
                var side = null;
                if (card.closest) {
                    if (card.closest('[class*="BattlePanel_playersArea"]')) side = 'ally';
                    else if (card.closest('[class*="BattlePanel_monstersArea"]')) side = 'enemy';
                }
                if (!side) side = (rect.left + rect.width / 2) < window.innerWidth * 0.5 ? 'ally' : 'enemy';
                // 模型区图标：取最大的 svg/img，iconId 从 use href 或 aria-label 取
                var icon = null, iconId = '', bestArea = 0;
                var model = card.querySelector('[class*="CombatUnit_model"]') || card;
                var icons = model.querySelectorAll('svg, img');
                for (var j = 0; j < icons.length; j++) {
                    var ir0 = icons[j].getBoundingClientRect ? icons[j].getBoundingClientRect() : null;
                    if (!ir0) continue;
                    var area = ir0.width * ir0.height;
                    if (area > bestArea) { bestArea = area; icon = icons[j]; }
                }
                if (icon) {
                    try {
                        var use = icon.querySelector ? icon.querySelector('use') : null;
                        var href = use ? (use.getAttribute('href') || use.getAttribute('xlink:href') || '') : '';
                        if (href.indexOf('#') >= 0) iconId = href.split('#').pop();
                        if (!iconId) {
                            var al = icon.getAttribute && icon.getAttribute('aria-label');
                            if (al) iconId = String(al).split('/').pop();
                        }
                    } catch (e2) {}
                }
                // 名字：CombatUnit_name 纯文本，取不到用 iconId 汉化兜底
                var unitName = '';
                var nameEl = card.querySelector('[class*="CombatUnit_name"]');
                if (nameEl) unitName = (nameEl.textContent || '').trim();
                if (!unitName && iconId && iconId !== 'avatar' && iconId !== 'outfit') {
                    var enName = iconId.replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
                    unitName = gmCnName(iconId, side === 'ally' ? '我方' : '敌方');
                }
                if (!unitName) unitName = side === 'ally' ? '我方' : '敌方';
                // 状态区：自动攻击/施法进度条文本，施法中判定供技能播报推断施法者
                var statusText = '';
                var stEl = card.querySelector('[class*="CombatUnit_status"]');
                if (stEl) statusText = (stEl.textContent || '').trim();
                var isCasting = !!statusText && !/自动攻击|Auto Attack/i.test(statusText) && hp > 0;
                var ir = icon && icon.getBoundingClientRect ? icon.getBoundingClientRect() : null;
                units.push({
                    el: card, rect: rect, icon: icon, iconId: iconId, name: unitName,
                    side: side, hp: hp, maxHp: maxHp,
                    dead: /CombatUnit_dead/.test(card.className || '') || hp <= 0,
                    statusText: statusText, isCasting: isCasting, real: true,
                    x: ir && ir.width ? ir.left + ir.width / 2 : rect.left + rect.width / 2,
                    y: ir && ir.height ? ir.top + ir.height / 2 : rect.top + rect.height / 2
                });
            }
        } catch (e) {}
        return units;
    }
    function gmFindUnits() {
        var real = gmFindUnitsReal();
        if (real.length) return real;
        return gmFindUnitsHeuristic();
    }
    /* 启发式兜底（官网改版/选择器失效时）：卡片 = 含立绘(img 或 svg 精灵)
       + 血量 x/y 文本的祖先元素；左半屏我方、右半屏敌方。 */
    function gmFindUnitsHeuristic() {
        var units = [], seenPos = {};
        try {
            var icons = document.querySelectorAll('img, svg');
            for (var i = 0; i < icons.length; i++) {
                var icon = icons[i];
                if (icon.closest && icon.closest('#gm-beauty-layer,.gm-panel,#gm-beauty-canvas')) continue;
                var ir = icon.getBoundingClientRect ? icon.getBoundingClientRect() : null;
                if (!ir || ir.width < 28 || ir.height < 28) continue; // 跳过小图标
                var el = icon, card = null;
                for (var up = 0; up < 7 && el; up++) {
                    el = el.parentElement;
                    if (!el || !el.getBoundingClientRect) break;
                    var r = el.getBoundingClientRect();
                    if (r.width >= 70 && r.width <= 260 && r.height >= 120 && r.height <= 380 &&
                        /[\d,]+\s*\/\s*[\d,]+/.test(el.textContent || '')) { card = el; break; }
                }
                if (!card) continue;
                var rect = card.getBoundingClientRect();
                var posKey = Math.round(rect.left) + ':' + Math.round(rect.top);
                if (seenPos[posKey]) continue;
                seenPos[posKey] = 1;
                var m = (card.textContent || '').match(/([\d,]+)\s*\/\s*([\d,]+)/);
                if (!m) continue;
                var iconId = '';
                try {
                    var use = icon.querySelector ? icon.querySelector('use') : null;
                    var href = use ? (use.getAttribute('href') || use.getAttribute('xlink:href') || '') : '';
                    if (href.indexOf('#') >= 0) iconId = href.split('#').pop();
                } catch (e2) {}
                // 单位名字：卡片里第一个像名字的叶子文本（排除血量/行动条），
                // 取不到用立绘 id 汉化兜底，技能播报要说清是谁释放的
                var unitName = '';
                try {
                    var leaves = card.querySelectorAll('div,span');
                    for (var li = 0; li < leaves.length && !unitName; li++) {
                        if (leaves[li].children && leaves[li].children.length) continue;
                        var lt = (leaves[li].textContent || '').trim();
                        if (lt.length >= 1 && lt.length <= 24 && !/[\d/]/.test(lt) &&
                            !/自动攻击|逃跑|进度|等级|Lv\./.test(lt)) unitName = lt;
                    }
                } catch (e3) {}
                if (!unitName && iconId) {
                    var enName = iconId.replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
                    unitName = gmCnName(iconId, '敌方');
                }
                units.push({
                    el: card, rect: rect, icon: icon, iconId: iconId, name: unitName,
                    side: (rect.left + rect.width / 2) < window.innerWidth * 0.5 ? 'ally' : 'enemy',
                    hp: parseInt(m[1].replace(/,/g, ''), 10),
                    maxHp: parseInt(m[2].replace(/,/g, ''), 10),
                    x: ir.left + ir.width / 2,
                    y: ir.top + ir.height / 2
                });
            }
        } catch (e) {}
        return units;
    }
    function gmShakeUnit(unit, big) {
        try {
            if (!unit || !unit.el || !unit.el.classList) return;
            var cls = big ? 'gm-shake' : 'gm-shake-sm';
            unit.el.classList.remove('gm-shake'); unit.el.classList.remove('gm-shake-sm');
            void unit.el.offsetWidth;
            unit.el.classList.add(cls);
            setTimeout(function () { try { unit.el.classList.remove(cls); } catch (e) {} }, big ? 280 : 200);
        } catch (e) {}
    }
    function gmFlashUnit(unit, cls, ms) {
        try {
            if (!unit || !unit.el || !unit.el.classList) return;
            unit.el.classList.add(cls);
            setTimeout(function () { try { unit.el.classList.remove(cls); } catch (e) {} }, ms || 200);
        } catch (e) {}
    }
    function gmHpGhost(unit, prevHp) {
        // 血条延迟：白色延迟条从旧血量追赶到新血量（战斗美化机制）
        try {
            if (!unit || !unit.el || !unit.maxHp) return;
            var old = unit.el.querySelector('.gm-hp-ghost');
            if (old) old.remove();
            if (getComputedStyle(unit.el).position === 'static') unit.el.style.position = 'relative';
            var g = document.createElement('div');
            g.className = 'gm-hp-ghost';
            g.style.width = Math.min(prevHp / unit.maxHp * 100, 100) + '%';
            g.style.transition = 'width .65s ease-out .12s';
            unit.el.appendChild(g);
            requestAnimationFrame(function () {
                g.style.width = Math.max(unit.hp / unit.maxHp * 100, 0) + '%';
            });
            setTimeout(function () { try { g.remove(); } catch (e) {} }, 950);
        } catch (e) {}
    }
    function gmDeathFx(unit) {
        try {
            if (!unit || !unit.el) return;
            unit.el.classList.add('gm-dead');
            gmBurst(unit.x, unit.y, '#9aa7c7', 16);
            gmFloat('倒下', 'miss', unit.x, unit.y - 22);
        } catch (e) {}
    }
    function gmSrcFor(unit, kind) {
        var units = gmFindUnits();
        if (kind === 'heal') return units.filter(function (u) { return u.side === unit.side && u.el !== unit.el; })[0] || unit;
        return units.filter(function (u) { return u.side !== unit.side; })[0] || null;
    }
    function gmHitFx(unit, kind, amt, prevHp) {
        try {
            if (!unit) return;
            var big = kind === 'crit';
            var src = gmSrcFor(unit, kind);
            // 连线颜色：我方打敌方金/彩、敌方打我方红、治疗绿（Hit-Tracker 配色机制）
            var lineColor = kind === 'heal' ? '#8fe8c0' : (unit.side === 'ally' ? '#ff8fa3' : (big ? '#f2d38a' : '#9fd8ff'));
            if (src) gmLine(src, unit, lineColor, amt, kind); // HIT 连线：攻击者->目标
            var fx = function () {
                if (collOn.stage) return; // 动画模块负责飘字/闪红，HIT只画线防双飘
                gmFloat((kind === 'heal' ? '+' : '-') + amt.toLocaleString() + (big ? '!' : ''),
                    kind, unit.x + (Math.random() * 24 - 12), unit.y - 14);
                if (kind === 'heal') gmFlashUnit(unit, 'gm-heal-glow', 320);
                else { gmFlashUnit(unit, 'gm-hit-flash', big ? 260 : 180); gmShakeUnit(unit, big); }
                if (prevHp != null && kind !== 'heal') gmHpGhost(unit, prevHp);
            };
            if (src) setTimeout(fx, 430); else fx(); // 连线飞到才爆粒子+数字（HIT）
            gmBeauty.lastHitAt = Date.now(); gmBeauty.lastHitAmt = amt;
        } catch (e) {}
    }
    function gmCheckHp() {
        try {
            if ((!collOn.beauty && !collOn.hit) || (collOn.stage && !collOn.hit) || !gmBeauty.hpMap) return;
            var now = Date.now();
            if (now - gmBeauty.lastHpCheck < 120) return;
            gmBeauty.lastHpCheck = now;
            gmFindUnits().forEach(function (u) {
                var prev = gmBeauty.hpMap.get(u.el);
                gmBeauty.hpMap.set(u.el, u.hp);
                if (prev == null || prev === u.hp) return;
                if (u.hp > 0 && u.el.classList) u.el.classList.remove('gm-dead');
                if (u.hp < prev) {
                    gmFlushSkill(u.side === 'ally' ? 'enemy' : 'ally'); // 伤害落地才播报技能
                    var amt = prev - u.hp;
                    var crit = u.maxHp > 0 && amt >= u.maxHp * 0.15;
                    gmHitFx(u, crit ? 'crit' : 'dmg', amt, prev);
                    if (u.hp <= 0 && prev > 0) setTimeout(function () { gmDeathFx(u); }, 220);
                } else if (prev > 0 && u.hp > prev) {
                    gmFlushSkill(u.side); // 治疗落地才播报
                    gmHitFx(u, 'heal', u.hp - prev);
                }
            });
        } catch (e) {}
    }
    function gmFloat(text, kind, x, y) {
        try {
            if (!collOn.beauty && !collOn.stage && !collOn.hit) return;
            var now = Date.now();
            if (now - gmBeauty.lastFloat < 90) return; // 节流防刷屏
            gmBeauty.lastFloat = now;
            var colors = { dmg: '#ffd9d9', crit: '#f2d38a', heal: '#7dffb0', mana: '#9fd8ff', miss: '#c7cede' };
            var el = document.createElement('div');
            el.className = 'gm-float' + (kind === 'crit' ? ' gm-float-crit' : '');
            el.textContent = text;
            el.style.color = colors[kind] || colors.dmg;
            el.style.fontSize = kind === 'crit' ? '19px' : (kind === 'miss' ? '12px' : '14px');
            el.style.left = (x || window.innerWidth * (0.38 + Math.random() * 0.24)) + 'px';
            el.style.top = (y || window.innerHeight * (0.34 + Math.random() * 0.14)) + 'px';
            gmBeautyLayer().appendChild(el);
            gmBurst(parseFloat(el.style.left), parseFloat(el.style.top), colors[kind],
                kind === 'crit' ? 22 : (kind === 'miss' ? 4 : 11));
            setTimeout(function () { try { el.remove(); } catch (e) {} }, 1400);
        } catch (e) {}
    }
    function gmAbilityName(raw) {
        // hrid/英文名 -> 中文：先查官方 abilityDetailMap，再查食用工具汉化表 e2c
        try {
            var title = String(raw || '').replace(/^\/abilities\//, '').replace(/_/g, ' ')
                .replace(/\b\w/g, function (c) { return c.toUpperCase(); }).trim();
            var map = (typeof init_Client_Data !== 'undefined' && init_Client_Data.abilityDetailMap) || {};
            var d = map['/abilities/' + String(raw).replace(/^\/abilities\//, '')];
            if (d && d.name && /[\u4e00-\u9fff]/.test(d.name)) return d.name;
            if (d && d.name) return gmCnName(d.name, '技能');
            return gmCnName(title, '技能');
        } catch (e) { return '技能'; }
    }
    function gmBanner(name, sub) {
        // 纯提示播报（已开启之类），无施法者
        gmSkillBanner(null, name, true);
    }
    /* 技能时机：abilityHrid 消息在施法开始（扣蓝/施法条出现）就到，
       立刻播报+画线会比技能落地早。先排队，伤害真正落地
       （HP变化/官方splat/dmgCounter增长）时才出播报，线由命中通道画。 */
    var gmPendingSkills = [];
    var gmLastHit = { at: 0, side: '' }; // 最近一次命中的攻击方阵营
    function gmMarkHit(attackerSide) { gmLastHit = { at: Date.now(), side: attackerSide || '' }; }
    function gmQueueSkill(caster, abilityRaw) {
        try {
            if (!abilityRaw) return;
            var now = Date.now();
            gmPendingSkills = gmPendingSkills.filter(function (q) { return now - q.at < 8000; });
            var units = gmFindUnits(), name = '', side = '';
            if (caster && typeof caster === 'object') { name = caster.name || ''; side = caster.side || ''; }
            else if (typeof caster === 'string' && caster) {
                name = caster;
                var hit = units.filter(function (u) { return u.name === caster; })[0];
                if (hit) side = hit.side;
            }
            if (!side) { // 施法条辅助：正在施法的单位
                var casting = units.filter(function (u) { return u.isCasting; });
                if (casting.length) { side = casting[0].side; if (!name) name = casting[0].name || ''; }
            }
            // 美化/动画双通道扫同一条消息：同技能同阵营 1.2s 内只排一次
            for (var i = 0; i < gmPendingSkills.length; i++) {
                var q = gmPendingSkills[i];
                if (q.ability === abilityRaw && q.side === side && now - q.at < 1200) return;
            }
            // 消息若在命中之后才到（刚落地 350ms 内）：直接播报，不等下一击
            if (side && gmLastHit.side === side && now - gmLastHit.at < 350) {
                gmSkillBanner(name || caster, abilityRaw, false, true);
                return;
            }
            gmPendingSkills.push({ name: name, side: side, ability: abilityRaw, at: now });
            if (gmPendingSkills.length > 6) gmPendingSkills.splice(0, gmPendingSkills.length - 6);
        } catch (e) {}
    }
    function gmFlushSkill(attackerSide) {
        // 命中落地：弹出该阵营最早排队的技能播报（不自带弹道，线已由命中通道画）
        try {
            gmMarkHit(attackerSide);
            var now = Date.now();
            gmPendingSkills = gmPendingSkills.filter(function (q) { return now - q.at < 8000; });
            for (var i = 0; i < gmPendingSkills.length; i++) {
                var q = gmPendingSkills[i];
                if (!q.side || q.side === attackerSide) {
                    gmPendingSkills.splice(i, 1);
                    gmSkillBanner(q.name || null, q.ability, false, true);
                    return;
                }
            }
        } catch (e) {}
    }
    function gmSkillBanner(caster, abilityRaw, plain, noLine) {
        // 技能播报格式「✦ 施法者 · 技能名」；caster 为单位对象或名字字符串，
        // 推断不到施法者时用我方/敌方兜底，绝不只报技能名。
        try {
            if ((!collOn.beauty && !collOn.stage && !collOn.hit) || !abilityRaw) return;
            var ability = plain ? String(abilityRaw) : gmAbilityName(abilityRaw);
            var units2 = gmFindUnits();
            var casterUnit = null, casterName = '';
            if (caster && typeof caster === 'object') { casterUnit = caster; casterName = caster.name || ''; }
            else if (typeof caster === 'string' && caster) {
                casterName = caster;
                casterUnit = units2.filter(function (u) { return u.name === caster; })[0] || null;
            }
            if (!plain && !casterUnit) {
                // 先看状态区施法条：正在施法的单位就是施法者（带真名）
                casterUnit = units2.filter(function (u) { return u.isCasting; })[0] || null;
                if (casterUnit && !casterName) casterName = casterUnit.name || '';
            }
            if (!plain && !casterUnit) {
                // 兜底：默认我方第一个活着的单位施法（名字也带上）
                casterUnit = units2.filter(function (u) { return u.side === 'ally' && u.hp > 0; })[0] || null;
                if (casterUnit && !casterName) casterName = casterUnit.name || '我方';
                if (!casterName) casterName = '我方';
            }
            var label = plain ? ability : (gmCnKnown(casterName) + ' · ' + ability);
            var layer = gmBeautyLayer();
            var old = layer.querySelector('.gm-banner');
            if (old) old.remove(); // 只留一条，不叠加挡画面
            var el = document.createElement('div');
            el.className = 'gm-banner';
            el.style.height = '32px';
            el.innerHTML = '<span class="gm-banner-name">✦ ' + label.replace(/</g, '&lt;') + '</span>';
            layer.appendChild(el);
            if (!plain && casterUnit) {
                var foeSide = casterUnit.side === 'ally' ? 'enemy' : 'ally';
                var tgtU = units2.filter(function (u) { return u.side === foeSide && u.hp > 0; })[0];
                gmFlashUnit(casterUnit, 'gm-cast-glow', 420);
                gmBurst(casterUnit.x, casterUnit.y, '#f2d38a', 8); // 蓄力光晕
                if (tgtU && !noLine) { // 命中时刻播报不自带弹道，线由命中通道同步画
                    gmLine(casterUnit, tgtU, casterUnit.side === 'ally' ? '#f2d38a' : '#ff8fa3', 3000); // 技能弹道
                    setTimeout(function () { gmBurst(tgtU.x, tgtU.y, '#f2d38a', 16); gmFlashUnit(tgtU, 'gm-hit-flash', 220); }, 540);
                }
            } else if (!plain) {
                gmBurst(window.innerWidth / 2, 92, '#f2d38a', 8);
            }
            setTimeout(function () { try { el.remove(); } catch (e) {} }, 1700);
        } catch (e) {}
    }
    function gmCasterFromMsg(obj) {
        // 从战斗消息推断施法者：名字字段 / 与单位名匹配的字符串 / 阵营字段
        try {
            var units = gmFindUnits();
            var names = [];
            (function walk(o, d) {
                if (!o || typeof o !== 'object' || d > 4) return;
                ['characterName', 'casterName', 'sourceName', 'attackerName', 'name'].forEach(function (k) {
                    if (typeof o[k] === 'string' && o[k]) names.push(o[k]);
                });
                for (var k in o) { var v = o[k]; if (v && typeof v === 'object') walk(v, d + 1); }
            })(obj, 0);
            for (var i = 0; i < names.length; i++) {
                var hit = units.filter(function (u) { return u.name && u.name === names[i]; })[0];
                if (hit) return hit;
            }
            if (names.length) return names[0];
            // 状态区施法条辅助：谁的 CombatUnit_status 不是「自动攻击」谁在施法
            var casting = units.filter(function (u) { return u.isCasting; });
            if (casting.length === 1) return casting[0];
            var enemySide = obj.isEnemy || obj.fromEnemy || obj.casterIsEnemy;
            if (enemySide) return units.filter(function (u) { return u.side === 'enemy' && u.hp > 0; })[0] || '敌方';
            if (casting.length > 1) return casting.filter(function (u) { return u.side === 'ally'; })[0] || casting[0];
        } catch (e) {}
        return null; // gmSkillBanner 兜底我方带名字
    }
    function gmBeautyPreview() {
        gmBanner('战斗美化已开启');
        setTimeout(function () { var u = gmFindUnits().filter(function (x) { return x.side === 'ally'; })[0]; gmSkillBanner(u || '我方', '/abilities/fireball'); }, 1400);
        var units = gmFindUnits();
        var foe = units.filter(function (u) { return u.side === 'enemy'; })[0];
        var me = units.filter(function (u) { return u.side === 'ally'; })[0];
        setTimeout(function () { if (foe) gmHitFx(foe, 'dmg', 12480); else gmFloat('-12,480', 'dmg'); }, 250);
        setTimeout(function () { if (foe) gmHitFx(foe, 'crit', 38920); else gmFloat('暴击 -38,920', 'crit'); }, 650);
        setTimeout(function () { if (me) gmHitFx(me, 'heal', 6240); else gmFloat('+6,240', 'heal'); }, 1050);
    }
    function gmOfficialSplat(node) {
        // 官方飘字 div[class*="CombatUnit_splat"]（miss/critical/damage/heal 修饰类）：
        // 数字官方已飘，我们只补 HIT 连线/粒子/MISS 飘字，不双飘数字。
        try {
            var cls = String(node.className || '');
            if (!/CombatUnit_splat(?!s)/.test(cls)) return false;
            var card = node.closest ? node.closest('[class*="CombatUnit_combatUnit"]') : null;
            if (!card) return true;
            var unit = gmFindUnits().filter(function (u) { return u.el === card; })[0];
            if (!unit) return true;
            var kind = /critical/i.test(cls) ? 'crit' : (/heal/i.test(cls) ? 'heal' :
                (/miss/i.test(cls) ? 'miss' : 'dmg'));
            gmFlushSkill(kind === 'heal' ? unit.side : (unit.side === 'ally' ? 'enemy' : 'ally')); // splat=命中落地
            if (kind === 'miss') { gmFloat('未命中', 'miss', unit.x, unit.rect ? unit.rect.top - 12 : unit.y - 30); return true; }
            var src = gmSrcFor(unit, kind === 'heal' ? 'heal' : 'dmg');
            var color = kind === 'heal' ? '#8fe8c0' : (unit.side === 'ally' ? '#ff8fa3' :
                (kind === 'crit' ? '#f2d38a' : '#9fd8ff'));
            if (src) gmLine(src, unit, color, kind === 'crit' ? 3000 : 800, kind);
            setTimeout(function () {
                gmBurst(unit.x, unit.y, color, kind === 'crit' ? 22 : 11);
                if (kind !== 'heal') gmFlashUnit(unit, 'gm-hit-flash', kind === 'crit' ? 260 : 180);
            }, src ? 430 : 0);
            return true;
        } catch (e) { return false; }
    }
    function gmBeautyScanNode(node) {
        try {
            if (!node || node.nodeType !== 1) return;
            if (node.id === 'gm-beauty-layer' || (node.closest && node.closest('#gm-beauty-layer,.gm-panel'))) return;
            if (gmOfficialSplat(node)) return; // 官方飘字走专属处理
            var text = (node.textContent || '').trim();
            if (!text || text.length > 60) return;
            if (gmBeauty.seen) { if (gmBeauty.seen.has(node)) return; gmBeauty.seen.add(node); }
            var rect = null;
            try { rect = node.getBoundingClientRect(); } catch (e) {}
            var x = rect && rect.width ? rect.left + rect.width / 2 : undefined;
            var y = rect && rect.height ? rect.top : undefined;
            var num = text.match(/-?[\d,]{2,}/);
            var castM = text.match(/^(.{1,24}?)\s*(?:施放|释放|使用了|cast)\s*(.{1,24})$/i);
            if (castM) { gmQueueSkill(castM[1].trim(), castM[2].trim()); return; } // 施法开始只排队，命中才播报
            if (/闪避|miss|未命中/i.test(text)) { gmFloat('未命中', 'miss', x, y); return; }
            var stM = text.match(/中毒|眩晕|冰冻|燃烧|流血|沉默|虚弱|破甲|减速|定身|恐惧/);
            if (stM && text.length <= 30) { gmFloat(stM[0], 'miss', x, y); return; } // 控制/Debuff 状态飘字
            if (collOn.stage && !collOn.hit) return; // 动画开启时飘字让位（HIT常开时不挡）
            if (/暴击|crit/i.test(text) && num) gmFloat('暴击 ' + num[0] + '!', 'crit', x, y);
            else if (/治疗|回复|heal|\+[\d,]{2,}/i.test(text) && num) gmFloat('+' + num[0].replace(/^[+-]/, ''), 'heal', x, y);
            else if (/^-\d[\d,]*$/.test(text)) gmFloat(text, 'dmg', x, y);
        } catch (e) {}
    }
    function gmBeautyScanMsg(obj, depth) {
        // 战斗消息防御式扫描：找 abilityHrid / damage / heal 字段
        try {
            if (!obj || typeof obj !== 'object' || depth > 5) return;
            if (typeof obj.abilityHrid === 'string' && obj.abilityHrid.indexOf('/abilities/') === 0) {
                gmQueueSkill(gmCasterFromMsg(obj), obj.abilityHrid); // 施法开始只排队，命中落地才播报
            }
            ['damage', 'damageDealt', 'hitDamage'].forEach(function (k) {
                if (typeof obj[k] === 'number' && obj[k] > 0) {
                    var amt = Math.round(obj[k]);
                    if (Date.now() - gmBeauty.lastHitAt < 400 && amt === gmBeauty.lastHitAmt) return;
                    var foe = gmFindUnits().filter(function (u) { return u.side === 'enemy'; })[0];
                    if (foe) gmHitFx(foe, obj.isCrit || obj.critical ? 'crit' : 'dmg', amt);
                    else gmFloat('-' + amt.toLocaleString(), obj.isCrit || obj.critical ? 'crit' : 'dmg');
                }
            });
            ['heal', 'healing', 'healAmount'].forEach(function (k) {
                if (typeof obj[k] === 'number' && obj[k] > 0)
                    gmFloat('+' + Math.round(obj[k]).toLocaleString(), 'heal');
            });
            for (var k2 in obj) {
                var v = obj[k2];
                if (v && typeof v === 'object') gmBeautyScanMsg(v, depth + 1);
            }
        } catch (e) {}
    }
    // 诊断钩子：控制台/测试页可查单位定位与连线状态
    try { window.__gmDebug = { units: gmFindUnits, lines: function () { return gmBeauty.lines; },
        parts: function () { return gmBeauty.parts; }, skillBanner: gmSkillBanner, hitFx: gmHitFx,
        tracker: function () { return gmTracker; }, trackerMsg: gmTrackerMsg,
        queueSkill: gmQueueSkill, pendingSkills: function () { return gmPendingSkills.length; },
        modelAttack: gmModelAttack, weaponPoint: gmWeaponPoint }; } catch (e) {}

    /* ===== HIT 连线独立常开（默认开，不依赖美化/动画开关）=====
       血条任何变化 / 官方 splat / 战斗消息伤害，任一触发即画线；
       gmLine 内 350ms 去重防双线，宁可多画不可漏画。 */
    var gmHit = { obs: null, timer: 0, toastShown: false };
    function gmHitToast() {
        try {
            if (gmHit.toastShown || !collOn.hit) return;
            if (!gmFindUnits().length) return; // 还没进战斗，先不弹
            gmHit.toastShown = true;
            gmBeautyStyle();
            var el = document.createElement('div');
            el.id = 'gm-hit-toast';
            el.textContent = 'GM v' + GM_VERSION + ' 连线已开';
            el.style.cssText = 'position:fixed;right:10px;bottom:96px;z-index:100003;pointer-events:none;' +
                'background:rgba(16,22,48,.88);color:#8df0a8;border:1px solid rgba(125,196,255,.7);' +
                'border-radius:999px;padding:6px 12px;font-size:12.5px;font-weight:800;' +
                'font-family:-apple-system,system-ui,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.5),0 0 12px rgba(125,196,255,.45)';
            document.body.appendChild(el);
            setTimeout(function () { try { el.remove(); } catch (e) {} }, 2600);
        } catch (e) {}
    }

    /* ===== HIT 连线引擎：移植自 MWI-Hit-Tracker v1.2.5（作者 Artintel，
       Greasy Fork 535181，MIT 许可证，保留署名）=====
       原版机制：hook MessageEvent.data 读 battle_updated，按单位下标
       追踪 cHP/cMP/dmgCounter，dmgCounter 增长=受击（含 miss），
       MP 减少=施法者；连线画在 fixed 全屏 SVG 抛物线 path 上，
       命中后 SVG circle 粒子爆发+冲击波+目标震动。
       GM 适配：颜色用蓝/金/红/绿，线宽加粗（手机可见），SVG 层
       z-index 拉满并每次画线时移到 body 末尾防被游戏盖住；
       容器选择器改前缀匹配防哈希后缀变化，定位失败时用
       gmFindUnits 按阵营下标兜底。 */
    var gmTracker = { mHP: [], mMP: [], mDmg: [], pHP: [], pMP: [], pDmg: [],
        lines: 0, msgs: 0, updates: 0 };
    function gmTrackerSvg() {
        var svg = document.getElementById('gm-hit-svg');
        if (!svg) {
            svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.id = 'gm-hit-svg';
            svg.setAttribute('style', 'position:fixed;top:0;left:0;width:100%;height:100%;' +
                'pointer-events:none;overflow:visible;z-index:2147483001');
        }
        svg.setAttribute('viewBox', '0 0 ' + window.innerWidth + ' ' + window.innerHeight);
        svg.setAttribute('preserveAspectRatio', 'none');
        if (document.body && svg.parentNode !== document.body) document.body.appendChild(svg);
        else if (document.body && document.body.lastChild !== svg) document.body.appendChild(svg);
        return svg;
    }
    function gmTrackerCenter(el) {
        var r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    var gmTrackerSeq = 0;
    function gmTrackerEffect(startEl, endEl, hpDiff, color) {
        // 视觉精致化：渐变连线（白芯→主题色）+ 双层辉光 + 光点拖尾飞向目标，
        // 命中爆闪环 + 重力粒子散开；配色搭游戏深蓝星空。
        try {
            if (!startEl || !endEl) return;
            if ((gmTracker.active || 0) >= 6) return;
            gmTracker.active = (gmTracker.active || 0) + 1;
            setTimeout(function () { gmTracker.active--; }, 950);
            var svg = gmTrackerSvg();
            var start = gmTrackerCenter(startEl), end = gmTrackerCenter(endEl);
            var projKey = null;
            if (hpDiff >= 0 && startEl !== endEl) { // 攻击（非治疗）：武器点出发+模型攻击动作
                var wp2 = gmWeaponPoint(startEl, end.x >= start.x ? 1 : -1);
                if (wp2) { start = { x: wp2.x, y: wp2.y }; projKey = wp2.key; }
                gmModelAttack(startEl, endEl);
            }
            var curveHeight = -Math.abs(start.x - end.x) / 2.5;
            var cx = (start.x + end.x) / 2, cy = Math.min(start.y, end.y) + curveHeight;
            var coeff = hpDiff > 0 ? hpDiff : -2 * hpDiff;
            var w = coeff >= 700 ? 3 : coeff >= 300 ? 2.4 : coeff >= 100 ? 2 : 1.6;
            var size = coeff >= 700 ? 3 : coeff >= 300 ? 2.2 : 1.5;
            var NS = 'http://www.w3.org/2000/svg';
            var gid = 'gm-grad-' + (++gmTrackerSeq);
            var defs = document.createElementNS(NS, 'defs');
            var grad = document.createElementNS(NS, 'linearGradient');
            grad.id = gid;
            grad.setAttribute('gradientUnits', 'userSpaceOnUse');
            grad.setAttribute('x1', start.x); grad.setAttribute('y1', start.y);
            grad.setAttribute('x2', end.x); grad.setAttribute('y2', end.y);
            [['0%', '#ffffff', '.95'], ['35%', color, '1'], ['100%', color, '.85']].forEach(function (st) {
                var stop = document.createElementNS(NS, 'stop');
                stop.setAttribute('offset', st[0]);
                stop.setAttribute('stop-color', st[1]);
                stop.setAttribute('stop-opacity', st[2]);
                grad.appendChild(stop);
            });
            defs.appendChild(grad);
            svg.appendChild(defs);
            var d = 'M ' + start.x + ' ' + start.y + ' Q ' + cx + ' ' + cy +
                ', ' + end.x + ' ' + end.y;
            // 外层辉光线
            var glow = document.createElementNS(NS, 'path');
            glow.setAttribute('d', d);
            glow.setAttribute('style', 'stroke:' + color + ';stroke-width:' + (w * 1.9) +
                'px;fill:none;stroke-linecap:round;opacity:.16;filter:blur(1.5px)');
            svg.appendChild(glow);
            // 渐变主线
            var path = document.createElementNS(NS, 'path');
            path.setAttribute('d', d);
            path.setAttribute('style', 'stroke:url(#' + gid + ');stroke-width:' + w +
                'px;fill:none;stroke-linecap:round;opacity:.92;filter:drop-shadow(0 0 2.5px ' + color + ')');
            svg.appendChild(path);
            gmTracker.lines++;
            var len = 0;
            try { len = path.getTotalLength(); } catch (e) {}
            [glow, path].forEach(function (el) {
                if (!len) return;
                el.style.strokeDasharray = len;
                el.style.strokeDashoffset = len;
                requestAnimationFrame(function () {
                    el.style.transition = 'stroke-dashoffset .16s ease-out';
                    el.style.strokeDashoffset = '0';
                });
            });
            // 光点 + 拖尾：沿抛物线飞向目标
            var head = document.createElementNS(NS, 'circle');
            head.setAttribute('r', projKey === 'mage' ? 3.4 : (projKey === 'centaur' ? 1.6 : 2.1));
            head.setAttribute('style', 'fill:' + (projKey === 'mage' ? '#ffb347' :
                (projKey === 'centaur' ? '#f2d38a' : '#ffffff')) +
                ';filter:drop-shadow(0 0 3px ' + color + ')');
            svg.appendChild(head);
            var trails = [];
            for (var ti = 0; ti < 3; ti++) {
                var tc = document.createElementNS(NS, 'circle');
                tc.setAttribute('r', 1.5 * (1 - ti / 5));
                tc.setAttribute('style', 'fill:' + color + ';opacity:' + (0.4 - ti * 0.11));
                svg.appendChild(tc);
                trails.push(tc);
            }
            var t0 = Date.now(), flyMs = 210;
            (function fly() {
                var p = Math.min((Date.now() - t0) / flyMs, 1);
                try {
                    var pt = len ? path.getPointAtLength(len * p) : end;
                    head.setAttribute('cx', pt.x); head.setAttribute('cy', pt.y);
                    trails.forEach(function (tc, i) {
                        var tp = Math.max(p - (i + 1) * 0.045, 0);
                        var q = len ? path.getPointAtLength(len * tp) : start;
                        tc.setAttribute('cx', q.x); tc.setAttribute('cy', q.y);
                    });
                } catch (e) {}
                if (p < 1) requestAnimationFrame(fly);
                else { head.remove(); trails.forEach(function (tc) { tc.remove(); }); }
            })();
            // 命中：爆闪环 + 重力粒子 + 震动
            setTimeout(function () {
                try {
                    var ring = document.createElementNS(NS, 'circle');
                    ring.setAttribute('cx', end.x); ring.setAttribute('cy', end.y);
                    ring.setAttribute('r', 3);
                    ring.setAttribute('style', 'fill:none;stroke:' + color + ';stroke-width:1.3;opacity:.85');
                    svg.appendChild(ring);
                    if (ring.animate) ring.animate(
                        [{ r: 3, opacity: .85 }, { r: 17, opacity: 0 }],
                        { duration: 420, easing: 'ease-out' }).onfinish = function () { ring.remove(); };
                    else setTimeout(function () { ring.remove(); }, 420);
                    // 精致星尘：少量小粒子散开
                    var parts = [], n = Math.min(3 + size, 6);
                    for (var i = 0; i < n; i++) {
                        var el = document.createElementNS(NS, 'circle');
                        var r = 0.7 + Math.random() * 1.1;
                        el.setAttribute('r', r);
                        el.setAttribute('style', 'fill:' + (Math.random() < 0.3 ? '#ffffff' : color) +
                            ';opacity:.9');
                        svg.appendChild(el);
                        var ang = Math.random() * Math.PI * 2;
                        var spd = 0.35 + Math.random() * 0.9;
                        parts.push({ el: el, x: end.x, y: end.y,
                            vx: Math.cos(ang) * spd * 2.2, vy: Math.sin(ang) * spd * 2.2 - 1.6,
                            life: 1 });
                    }
                    (function step() {
                        var alive = false;
                        parts.forEach(function (pt) {
                            if (pt.life <= 0) return;
                            alive = true;
                            pt.vy += 0.16; // 重力
                            pt.vx *= 0.985;
                            pt.x += pt.vx; pt.y += pt.vy; pt.life -= 0.02;
                            pt.el.setAttribute('cx', pt.x);
                            pt.el.setAttribute('cy', pt.y);
                            pt.el.setAttribute('opacity', Math.max(pt.life, 0));
                            if (pt.life <= 0) pt.el.remove();
                        });
                        if (alive) requestAnimationFrame(step);
                    })();
                    var icon = endEl.querySelector('[class*="CombatUnit_monsterIcon"],[class*="FullAvatar_fullAvatar"],svg,img') || endEl;
                    if (icon.animate) {
                        var sh = Math.min(2.5, 1 + size * 0.5);
                        icon.animate([
                            { transform: 'translate(0,0)' },
                            { transform: 'translate(-' + sh + 'px,' + sh / 2 + 'px)' },
                            { transform: 'translate(' + sh + 'px,-' + sh / 2 + 'px)' },
                            { transform: 'translate(0,0)' }
                        ], { duration: 150, iterations: 1 });
                    }
                    /* 不再叠 Canvas 粒子，避免杂乱 */
                } catch (e) {}
            }, 190);
            setTimeout(function () {
                [glow, path].forEach(function (el) {
                    try {
                        el.style.transition = 'opacity .35s linear';
                        el.style.opacity = '0';
                    } catch (e) {}
                });
                setTimeout(function () {
                    try { glow.remove(); path.remove(); defs.remove(); } catch (e) {}
                }, 380);
            }, 520);
           
        } catch (e) {}
    }
    function gmTrackerUnitEl(side, idx) {
        try {
            var area = document.querySelector(side === 'ally' ?
                '[class*="BattlePanel_playersArea"]' : '[class*="BattlePanel_monstersArea"]');
            if (area && area.children[0] && area.children[0].children[idx])
                return area.children[0].children[idx];
        } catch (e) {}
        var units = gmFindUnits().filter(function (u) { return u.side === side; });
        return units[idx] ? units[idx].el : null;
    }
    function gmTrackerLine(from, to, hpDiff, reversed) {
        // 原版 createLine 的下标语义，颜色换 GM 配色
        try {
            if (!collOn.hit) return;
            var fromEl, toEl, color;
            if (hpDiff < 0) { // 治疗
                color = '#8fe8c0';
                fromEl = gmTrackerUnitEl(reversed ? 'enemy' : 'ally', from);
                toEl = gmTrackerUnitEl(reversed ? 'enemy' : 'ally', to);
            } else if (reversed) { // 敌方打我方
                color = '#ff8fa3';
                fromEl = gmTrackerUnitEl('enemy', to);
                toEl = gmTrackerUnitEl('ally', from);
            } else { // 我方打敌方
                color = hpDiff >= 700 ? '#f2d38a' : '#9fd8ff';
                fromEl = gmTrackerUnitEl('ally', from);
                toEl = gmTrackerUnitEl('enemy', to);
            }
            if (fromEl && toEl) gmTrackerEffect(fromEl, toEl, hpDiff, color);
        } catch (e) {}
    }
    function gmTrackerMsg(obj) {
        // 原版 handleMessage 的战斗追踪逻辑（MIT，Artintel）
        try {
            if (!obj || typeof obj !== 'object') return;
            if (obj.type === 'new_battle' && obj.monsters && obj.players) {
                gmTracker.mHP = obj.monsters.map(function (m) { return m.currentHitpoints; });
                gmTracker.mMP = obj.monsters.map(function (m) { return m.currentManapoints; });
                gmTracker.mDmg = obj.monsters.map(function (m) { return m.damageSplatCounter; });
                gmTracker.pHP = obj.players.map(function (m) { return m.currentHitpoints; });
                gmTracker.pMP = obj.players.map(function (m) { return m.currentManapoints; });
                gmTracker.pDmg = obj.players.map(function (m) { return m.damageSplatCounter; });
                gmTracker.msgs++;
               
            } else if (obj.type === 'battle_updated' && gmTracker.mHP.length) {
                gmTracker.updates++;
                var mMap = obj.mMap || {}, pMap = obj.pMap || {};
                var mIdx = Object.keys(mMap), pIdx = Object.keys(pMap);
                var castMonster = -1, castPlayer = -1;
                mIdx.forEach(function (i) {
                    if (mMap[i].cMP < gmTracker.mMP[i]) castMonster = i;
                    gmTracker.mMP[i] = mMap[i].cMP;
                });
                pIdx.forEach(function (i) {
                    if (pMap[i].cMP < gmTracker.pMP[i]) castPlayer = i;
                    gmTracker.pMP[i] = pMap[i].cMP;
                });
                var hurtMonster = false, hurtPlayer = false;
                var mSteal = { from: null, hpDiff: null }, pSteal = { from: null, hpDiff: null };
                gmTracker.mHP.forEach(function (mHP, mIndex) {
                    var monster = mMap[mIndex];
                    if (!monster) return;
                    var hpDiff = mHP - monster.cHP;
                    if (hpDiff > 0) hurtMonster = true;
                    var dmgSplat = gmTracker.mDmg[mIndex] < monster.dmgCounter;
                    gmTracker.mHP[mIndex] = monster.cHP;
                    gmTracker.mDmg[mIndex] = monster.dmgCounter;
                    if (dmgSplat && hpDiff >= 0) gmFlushSkill('ally'); // dmgCounter增长=命中落地
                    if (hpDiff < 0) gmFlushSkill('enemy'); // 敌方治疗落地
                    if (dmgSplat && hpDiff >= 0 && pIdx.length > 0) {
                        if (pIdx.length > 1 && castPlayer > -1) gmTrackerLine(castPlayer, mIndex, hpDiff);
                        else gmTrackerLine(pIdx[0], mIndex, hpDiff); // 普攻不耗蓝时兜底第一人，宁可画不可漏
                    }
                    if (hpDiff < 0) {
                        if (castMonster > -1) gmTrackerLine(mIndex, castMonster, hpDiff, true);
                        else { mSteal.from = mIndex; mSteal.hpDiff = hpDiff; }
                    }
                });
                gmTracker.pHP.forEach(function (pHP, pIndex) {
                    var player = pMap[pIndex];
                    if (!player) return;
                    var hpDiff = pHP - player.cHP;
                    if (hpDiff > 0) hurtPlayer = true;
                    var dmgSplat = gmTracker.pDmg[pIndex] < player.dmgCounter;
                    gmTracker.pHP[pIndex] = player.cHP;
                    gmTracker.pDmg[pIndex] = player.dmgCounter;
                    if (dmgSplat && hpDiff >= 0) gmFlushSkill('enemy'); // dmgCounter增长=命中落地
                    if (hpDiff < 0) gmFlushSkill('ally'); // 我方治疗落地
                    if (dmgSplat && hpDiff >= 0 && mIdx.length > 0) {
                        if (mIdx.length > 1 && castMonster > -1) gmTrackerLine(pIndex, castMonster, hpDiff, true);
                        else gmTrackerLine(pIndex, mIdx[0], hpDiff, true); // 多怪普攻兜底第一只怪
                    }
                    if (hpDiff < 0) {
                        if (castPlayer > -1) gmTrackerLine(castPlayer, pIndex, hpDiff);
                        else { pSteal.from = pIndex; pSteal.hpDiff = hpDiff; }
                    }
                });
                if (hurtMonster && pSteal.from !== null) gmTrackerLine(pSteal.from, pSteal.from, pSteal.hpDiff);
                if (hurtPlayer && mSteal.from !== null) gmTrackerLine(mSteal.from, mSteal.from, mSteal.hpDiff, true);
            }
        } catch (e) {}
    }

    /* ===== 官方模型呈现：官方 SVG 套图放大 + 光晕舞台（无自制图片） ===== */
    var gmModel = { obs: null, timer: 0 };
    // 全怪物模型匹配表：[key, 中文名正则, 图标id正则]，顺序=优先级（具体在前，通用在后）
    var GM_MODEL_MATCH = [
        ['moon_butterfly', /月神之蝶|月神蝶|月蝶/, /moon.*(butterfly|moth)|luna.*butterfly|butterfly.*boss/],
        ['demon_lord', /恶魔领主|魔王|恶魔君主/, /demon_lord|demonlord|archdemon|demon_king/],
        ['centaur', /半人马/, /centaur/],
        ['treant', /树人/, /treant/],
        ['mushroom', /蘑菇/, /mushroom/],
        ['fly', /苍蝇/, /\bfly\b|\/fly$/],
        ['jerry', /杰瑞|老鼠/, /jerry|mouse|rat/],
        ['skunk', /臭鼬/, /skunk/],
        ['porcupine', /豪猪/, /porcupine/],
        ['slime', /史莱姆/, /slime/],
        ['frog', /青蛙/, /frog/],
        ['snake', /蛇/, /snake|serpent/],
        ['swamp_bug', /沼泽虫|沼泽怪/, /swamp.*(bug|insect)|沼泽/],
        ['crocodile', /鳄鱼|鳄/, /crocodile|alligator|gator/],
        ['shoebill', /鲸头鹳/, /shoebill/],
        ['snail', /蜗牛/, /snail/],
        ['crab', /螃蟹|蟹/, /crab/],
        ['seahorse', /水马|海马/, /seahorse/],
        ['dolphin', /海豚/, /dolphin/],
        ['turtle', /海龟|乌龟|龟/, /turtle/],
        ['betta', /斗鱼/, /betta|fighting_fish/],
        ['goblin_chief', /哥布林酋长|酋长/, /goblin.*(chief|king|boss)|chief/],
        ['goblin_spear', /刺刺/, /goblin.*spear|spear.*goblin|stabby/],
        ['goblin_dagger', /砍砍/, /goblin.*(dagger|knife|blade)|slashy/],
        ['goblin_mace', /锤锤/, /goblin.*(mace|hammer|club)|smashy/],
        ['goblin_archer', /射射/, /goblin.*(archer|bow)|shooty/],
        ['goblin_mage', /法法/, /goblin.*(mage|shaman|wizard)|casty/],
        ['eye_single', /独眼/, /cyclops|single_eye|one_eye|eye_single/],
        ['eye_double', /叠眼|双眼/, /double_eye|two_eye|eye_double/],
        ['eye_multi', /复眼/, /multi_eye|compound_eye|eye_multi/],
        ['beholder', /眼魔/, /beholder|eye.*boss|boss.*eye/],
        ['wizard_archmage', /大巫师|大法师|至高巫师/, /archmage|grand.*wizard|wizard.*boss/],
        ['wizard_novice', /新手巫师|见习巫师/, /novice.*wizard|wizard.*novice|apprentice/],
        ['wizard_frost', /冰霜巫师|冰巫师|霜巫师/, /frost.*wizard|ice.*wizard/],
        ['wizard_fire', /火焰巫师|火巫师|炎巫师/, /fire.*wizard|flame.*wizard/],
        ['wizard_arcane', /紫巫师|奥术巫师|秘法巫师/, /arcane.*wizard|purple.*wizard/],
        ['gummy_bear', /软糖熊|果冻熊/, /gummy.*bear|jelly.*bear/],
        ['red_panda', /小熊猫/, /red_panda/],
        ['panda', /熊猫/, /panda/],
        ['polar_bear', /北极熊/, /polar.*bear/],
        ['black_bear', /黑熊/, /black.*bear/],
        ['brown_bear', /棕熊|灰熊/, /brown.*bear|grizzly/],
        ['golem_magnet', /磁力魔像|磁魔像/, /magnet.*golem|golem.*magnet/],
        ['golem_stalactite', /钟乳石魔像|钟乳魔像/, /stalactite.*golem|golem.*stalactite/],
        ['golem_granite', /花岗岩魔像|花岗魔像/, /granite.*golem|golem.*granite/],
        ['golem_crystal', /水晶魔像|晶石魔像/, /crystal.*golem|golem.*crystal/],
        ['zombie', /僵尸/, /zombie/],
        ['vampire', /吸血鬼/, /vampire/],
        ['werewolf', /狼人/, /werewolf|wolfman/],
        ['reaper', /死神/, /reaper|grim/],
        ['abyss_imp', /深渊小鬼|小鬼/, /abyss.*imp|imp/],
        ['soul_hunter', /灵魂猎手|猎魂/, /soul.*hunter|hunter.*soul/],
        ['hell_warlock', /地狱术士|术士/, /hell.*warlock|warlock|infernal/],
        ['butterfly_cat', /蝴蝶猫|蝶猫/, /butterfly.*cat|cat.*butterfly|fluttercat/],
        ['jackalope', /鹿角兔|角兔/, /jackalope|antler.*rabbit|horned.*rabbit/],
        ['camel_dodo', /骆驼渡渡鸟|渡渡鸟|骆驼/, /camel.*dodo|dodo|camel/],
        ['manticore', /蝎尾狮|曼提柯尔/, /manticore/],
        ['griffin', /狮鹫|格里芬/, /griffin|gryphon/],
        ['pirate_parrot', /海盗鹦鹉|鹦鹉/, /parrot/],
        ['hammerhead', /双髻鲨|锤头鲨|鲨/, /hammerhead|shark/],
        ['skeleton_captain', /骷髅船长/, /skeleton.*captain|captain.*skeleton/],
        ['cat_captain', /猫船长/, /cat.*captain|captain.*cat/],
        ['pirate_archer', /海盗弓箭手|海盗射手/, /pirate.*archer|archer.*pirate/],
        ['octopus', /章鱼/, /octopus|kraken/],
        ['squire', /侍从|旗手|扈从/, /squire|banner|standard_bearer/],
        ['knight', /骑士/, /knight/],
        ['bishop', /主教/, /bishop/],
        ['rook', /城堡车|城堡|战车/, /rook|castle/],
        ['queen', /王后|皇后/, /queen/],
        ['king', /国王|王者/, /\bking\b|chess_king/],
        ['circus_rabbit', /马戏兔|兔子小丑/, /circus.*rabbit|rabbit.*circus|bunny.*clown/],
        ['circus_bear', /马戏熊|熊团长/, /circus.*bear|bear.*circus|ringmaster.*bear/],
        ['acrobat', /杂技女孩|杂技演员|杂技/, /acrobat|aerialist/],
        ['juggler', /抛球小丑|抛球|杂耍/, /juggler|juggling/],
        ['magician', /魔术师/, /magician|illusionist/],
        ['clown', /小丑/, /clown|jester/],
        ['fairy', /丛林精灵|精灵/, /sprite|fairy/]
    ];
    function gmModelKey(name, isPlayer, iconId) {
        var n = String(name || ''), id = String(iconId || '').toLowerCase();
        if (isPlayer) return 'mage';
        for (var i = 0; i < GM_MODEL_MATCH.length; i++) {
            var m = GM_MODEL_MATCH[i];
            if ((n && m[1].test(n)) || (id && m[2].test(id))) return m[0];
        }
        return null;
    }
    var GM_BOSS_KEYS = { moon_butterfly:1, demon_lord:1, shoebill:1, betta:1, goblin_chief:1,
        beholder:1, wizard_archmage:1, red_panda:1, golem_crystal:1, reaper:1,
        griffin:1, octopus:1, king:1, clown:1 };
    function gmModelStyle() {
        if (document.getElementById('gm-model-style')) return;
        var st = document.createElement('style');
        st.id = 'gm-model-style';
        st.textContent = [
            '.gm-model-stage{position:relative!important;overflow:visible!important}',
            '.gm-model-stage>.gm-model-glow{position:absolute;inset:2% 4% 0;border-radius:10px;pointer-events:none;',
            'background:radial-gradient(ellipse 72% 62% at 50% 42%,rgba(90,180,255,.52),rgba(124,92,255,.30) 55%,rgba(40,50,120,0) 78%)}',
            '.gm-model-stage.gm-model-boss>.gm-model-glow{background:radial-gradient(ellipse 74% 64% at 50% 42%,rgba(255,210,90,.58),rgba(255,150,50,.30) 55%,rgba(120,80,20,0) 78%);',
            'box-shadow:inset 0 0 0 1.5px rgba(255,215,110,.85),0 0 24px rgba(255,190,70,.55)}',
            '.gm-model-stage>.gm-model-base{position:absolute;left:50%;bottom:3%;width:66%;height:11%;transform:translateX(-50%);',
            'border-radius:50%;pointer-events:none;background:radial-gradient(ellipse at center,rgba(120,220,255,.8),rgba(124,92,255,.38) 60%,rgba(90,130,255,0) 75%)}',
            '.gm-model-stage.gm-model-boss>.gm-model-base{background:radial-gradient(ellipse at center,rgba(255,215,120,.55),rgba(230,170,60,.18) 60%,rgba(230,170,60,0) 75%)}',
            '.gm-model-stage svg,.gm-model-stage img{position:relative;z-index:1;',
            'filter:drop-shadow(0 5px 7px rgba(0,0,0,.5));transition:transform .25s ease}',
            '.gm-model-stage.gm-model-battle svg,.gm-model-stage.gm-model-battle img{transform:scale(1.08)}',
            '.gm-model-stage.gm-model-zone svg,.gm-model-stage.gm-model-zone img{transform:scale(1.05)}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }
    function gmModelSwap(container, key, full) {
        // 官方套图呈现：不替换、不隐藏官方图标，只加光晕舞台并放大矢量图
        try {
            if (!container) return;
            gmModelStyle();
            var boss = !!(key && GM_BOSS_KEYS[key]);
            var want = 'gm-model-stage ' + (full ? 'gm-model-zone' : 'gm-model-battle') + (boss ? ' gm-model-boss' : '');
            if (container.getAttribute('data-gm-stage') === want && container.querySelector(':scope > .gm-model-glow')) {
                if (key) container.setAttribute('data-gm-model', key);
                return;
            }
            container.setAttribute('data-gm-stage', want);
            if (key) container.setAttribute('data-gm-model', key);
            container.classList.add('gm-model-stage', full ? 'gm-model-zone' : 'gm-model-battle');
            container.classList.toggle('gm-model-boss', boss);
            if (!container.querySelector(':scope > .gm-model-glow')) {
                var glow = document.createElement('div'); glow.className = 'gm-model-glow';
                var base = document.createElement('div'); base.className = 'gm-model-base';
                container.insertBefore(base, container.firstChild);
                container.insertBefore(glow, container.firstChild);
            }
            // 清掉旧版自制模型残留（升级用户页面未刷新时）
            container.querySelectorAll('img.gm-model-img').forEach(function (im) { im.remove(); });
            container.querySelectorAll('svg,img').forEach(function (el) {
                if (el.style.opacity === '0') el.style.opacity = '';
            });
        } catch (e) {}
    }

    // 各区域怪物顺序（列表卡/弹窗图标顺序与此一致；null=区域本身图标不替换）
    var GM_ZONE_ORDER = {
        '臭臭星球': ['fly', 'jerry', 'skunk', 'porcupine', 'slime', null],
        '沼泽星球': ['frog', 'snake', 'swamp_bug', 'crocodile', 'shoebill'],
        '海洋星球': ['snail', 'crab', 'seahorse', 'dolphin', 'turtle', 'betta'],
        '丛林星球': ['mushroom', 'fairy', 'centaur', 'treant', 'moon_butterfly'],
        '哥布林星球': ['goblin_spear', 'goblin_dagger', 'goblin_mace', 'goblin_archer', 'goblin_mage', 'goblin_chief'],
        '眼球星球': ['eye_single', 'eye_double', 'eye_multi', 'beholder'],
        '巫师之塔': ['wizard_novice', 'wizard_frost', 'wizard_fire', 'wizard_arcane', 'wizard_archmage'],
        '熊熊星球': ['gummy_bear', 'panda', 'black_bear', 'brown_bear', 'polar_bear', 'red_panda'],
        '魔像洞穴': ['golem_magnet', 'golem_stalactite', 'golem_granite', 'golem_crystal'],
        '暮光之地': ['zombie', 'vampire', 'werewolf', 'reaper'],
        '地狱深渊': ['abyss_imp', 'soul_hunter', 'hell_warlock', 'demon_lord'],
        '奇幻洞穴': ['butterfly_cat', 'jackalope', 'camel_dodo', 'manticore', 'griffin'],
        '海盗基地': ['pirate_parrot', 'hammerhead', 'pirate_archer', 'skeleton_captain', 'cat_captain', 'octopus'],
        '秘法要塞': ['squire', 'knight', 'bishop', 'rook', 'queen', 'king'],
        '阴森马戏团': ['circus_rabbit', 'circus_bear', 'acrobat', 'juggler', 'magician', 'clown']
    };
    function gmIconId(el) {
        try {
            var parts = [el.getAttribute && el.getAttribute('aria-label') || ''];
            var use = el.querySelector ? el.querySelector('use') : null;
            if (use) {
                // 只取 # 后片段：精灵文件名 combat_monsters_sprite 含 sprite，会误命中丛林精灵别名
                var href = use.getAttribute('href') || use.getAttribute('xlink:href') || '';
                parts.push(href.indexOf('#') >= 0 ? href.split('#')[1] : '');
            }
            if (el.tagName && el.tagName.toLowerCase() === 'img') {
                var src = el.getAttribute('src') || '';
                parts.push(src.split('/').pop().replace(/sprite/gi, ''));
            }
            return parts.join(' ');
        } catch (e) { return ''; }
    }
    function gmBigIcons(root) {
        var out = [];
        (root || document).querySelectorAll('svg, img').forEach(function (el) {
            if (el.closest('[class*="CombatUnit_combatUnit"]')) return;
            if (el.closest('.gm-panel, #mwi-collection-btn, #gm-beauty-layer, #gm-hit-svg, .gm-skill-ring')) return;
            var r = el.getBoundingClientRect();
            if (r.width >= 36 && r.height >= 36) out.push(el);
        });
        return out;
    }
    function gmZoneSwapIcon(el, key) {
        if (!el) return;
        var box = el.parentElement;
        if (!box || box === document.body) return;
        var br = box.getBoundingClientRect();
        if (br.width > 280 || br.height > 340) return; // 整页/大容器不挂舞台，防巨型光晕
        // 父框太矮（inline 包裹）时用图标自身尺寸撑住，避免模型被压扁
        var r = el.getBoundingClientRect();
        if (box.getBoundingClientRect().height < 28 && r.height >= 28) {
            box.style.display = 'block';
            box.style.height = Math.round(r.height) + 'px';
        }
        gmModelSwap(box, key, true);
    }
    function gmModelZoneApply() {
        // 通道b：图标 id（aria-label / use href 精灵片段 / img src）
        // 通道a：卡片全文文本匹配怪物名（祖先只含一个大图标才算一张卡，防整网格误配）
        gmBigIcons(document).forEach(function (el) {
            var key = gmModelKey('', false, gmIconId(el));
            if (!key) {
                var anc = el.parentElement;
                for (var d = 0; d < 5 && anc && anc !== document.body; d++, anc = anc.parentElement) {
                    var t = (anc.textContent || '').replace(/\s+/g, '');
                    if (!t || t.length > 30) continue;
                    if (gmBigIcons(anc).length !== 1) continue;
                    key = gmModelKey(t, false, '');
                    if (key) break;
                }
            }
            gmZoneSwapIcon(el, key);
        });
        // 通道c：区域详情弹窗（portal，无名字只有图标）按标题区域名+图标顺序推断
        var best = null, bestLen = 1e9;
        document.querySelectorAll('div').forEach(function (div) {
            var t = div.textContent || '';
            if (t.length > 600 || t.indexOf('BOSS') < 0) return;
            if (t.indexOf('旅行时间') < 0 && t.indexOf('入口钥匙') < 0) return;
            var zone = null;
            for (var zn in GM_ZONE_ORDER) { if (t.indexOf(zn) >= 0) { zone = zn; break; } }
            if (!zone) return;
            if (gmBigIcons(div).length < 3) return;
            if (t.length < bestLen) { bestLen = t.length; best = { div: div, zone: zone }; }
        });
        if (best) {
            var order = GM_ZONE_ORDER[best.zone];
            gmBigIcons(best.div).forEach(function (el, i) {
                gmZoneSwapIcon(el, i < order.length ? order[i] : null);
            });
        }
    }
    function gmModelApply() {
        try {
            if (!collOn.model) return;
            // 战斗单位卡片
            document.querySelectorAll('[class*="CombatUnit_combatUnit"]').forEach(function (card) {
                var nameEl = card.querySelector('[class*="CombatUnit_name"]');
                var name = nameEl ? nameEl.textContent.trim() : '';
                var isPlayer = !!card.closest('[class*="BattlePanel_playersArea"]') ||
                    !!card.querySelector('[class*="CombatUnit_player"]');
                var icon = card.querySelector('svg[aria-label]');
                var iconId = icon ? (icon.getAttribute('aria-label') || '') : '';
                var key = gmModelKey(name, isPlayer, iconId);
                var box = card.querySelector('[class*="CombatUnit_model"]') ||
                    card.querySelector('[class*="CombatUnit_unitIconContainer"]');
                if (box) gmModelSwap(box, key);
            });
            gmModelZoneApply();
            // 诊断计数：区域/弹窗替换处数（战斗卡不计）
            var zc = 0;
            document.querySelectorAll('.gm-model-stage').forEach(function (im) {
                if (!im.closest('[class*="CombatUnit_combatUnit"]')) zc++;
            });
            gmModel.zoneCount = zc;
        } catch (e) {}
    }
    function gmModelClear() {
        try {
            document.querySelectorAll('.gm-model-stage').forEach(function (box) {
                box.classList.remove('gm-model-stage', 'gm-model-battle', 'gm-model-zone', 'gm-model-boss');
                box.removeAttribute('data-gm-stage');
                box.querySelectorAll(':scope > .gm-model-glow, :scope > .gm-model-base').forEach(function (n) { n.remove(); });
            });
            document.querySelectorAll('img.gm-model-img').forEach(function (img) { img.remove(); });
        } catch (e) {}
    }
    function collApplyModel() {
        try {
            if (!collOn.model) {
                if (gmModel.obs) { gmModel.obs.disconnect(); gmModel.obs = null; }
                if (gmModel.timer) { clearInterval(gmModel.timer); gmModel.timer = 0; }
                gmModelClear();
                return;
            }
            gmModelApply();
            if (!gmModel.obs && typeof MutationObserver !== 'undefined' && document.body) {
                var pending = false;
                gmModel.obs = new MutationObserver(function () {
                    if (pending) return; pending = true;
                    setTimeout(function () { pending = false; gmModelApply(); }, 120);
                });
                gmModel.obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'xlink:href', 'aria-label'] });
            }
            if (!gmModel.timer) gmModel.timer = setInterval(gmModelApply, 900);
        } catch (e) {}
    }

    /* ===== 模型攻击动作：静态设计图整模型动作+武器点弹道 =====
       命中时刻触发（gmLine / tracker 双通道，320ms 去重），只作用于设计图
       元素 transform，350-500ms 克制不晃眼，结束恢复。方向用 --gm-dir
       （1=向右攻，-1=向左攻）镜像；弹道起点=武器点，与 HIT 细弧线合一。 */
    var gmAtkLast = (typeof WeakMap !== 'undefined' ? new WeakMap() : null);
    var GM_WEAPON_PT = { // 武器点在设计图元素内的相对位置（图为 contain 居中，含两侧留白；实测校准）
        mage:    { x: 0.40, y: 0.28 }, // 手部火球（画面左侧）
        centaur: { x: 0.64, y: 0.38 }, // 弓（画面右侧）
        treant:  { x: 0.60, y: 0.58 }, // 前拳
        fairy:   { x: 0.55, y: 0.34 }, // 翅膀粉尘
        mushroom:{ x: 0.58, y: 0.52 }  // 孢子
    };
    function gmModelAtkStyle() {
        if (document.getElementById('gm-atk-style')) return;
        var st = document.createElement('style');
        st.id = 'gm-atk-style';
        st.textContent = [
            '.gm-model-stage svg,.gm-model-stage img{transform-origin:50% 92%}',
            // 半人马：后仰拉弓 -> 前倾放箭
            '@keyframes gmAtkCentaur{0%{transform:translate(0,0) rotate(0)}38%{transform:translate(calc(var(--gm-dir,1)*-5px),-1px) rotate(calc(var(--gm-dir,1)*-4deg))}56%{transform:translate(calc(var(--gm-dir,1)*4px),0) rotate(calc(var(--gm-dir,1)*2.5deg))}100%{transform:translate(0,0) rotate(0)}}',
            // 法师：抬手前推放火球
            '@keyframes gmAtkMage{0%{transform:translate(0,0) scale(1)}35%{transform:translate(calc(var(--gm-dir,1)*1px),-4px) scale(1.04) rotate(calc(var(--gm-dir,1)*2deg))}56%{transform:translate(calc(var(--gm-dir,1)*5px),-2px) scale(1.05) rotate(calc(var(--gm-dir,1)*3deg))}100%{transform:translate(0,0) scale(1)}}',
            // 树人：下沉蓄力 -> 上身前压重击
            '@keyframes gmAtkTreant{0%{transform:translate(0,0) scaleY(1)}40%{transform:translate(calc(var(--gm-dir,1)*-2px),3px) scaleY(.97) rotate(calc(var(--gm-dir,1)*-1.5deg))}58%{transform:translate(calc(var(--gm-dir,1)*6px),2px) scaleY(.98) rotate(calc(var(--gm-dir,1)*4deg))}100%{transform:translate(0,0) scaleY(1)}}',
            // 精灵：翅膀扑动（横向微振）+ 上浮
            '@keyframes gmAtkFairy{0%{transform:translate(0,0) scaleX(1)}18%{transform:translate(calc(var(--gm-dir,1)*2px),-4px) scaleX(.93)}36%{transform:translate(calc(var(--gm-dir,1)*3px),-6px) scaleX(1.04)}54%{transform:translate(calc(var(--gm-dir,1)*4px),-5px) scaleX(.94)}72%{transform:translate(calc(var(--gm-dir,1)*2px),-3px) scaleX(1.02)}100%{transform:translate(0,0) scaleX(1)}}',
            // 蘑菇：蓄力下蹲挤压 -> 弹起
            '@keyframes gmAtkMushroom{0%{transform:translate(0,0) scale(1,1)}35%{transform:translate(0,2px) scale(1.12,.82)}56%{transform:translate(calc(var(--gm-dir,1)*3px),-7px) scale(.94,1.1)}76%{transform:translate(0,1px) scale(1.05,.94)}100%{transform:translate(0,0) scale(1,1)}}',
            // 未替换模型：通用小冲刺（作用于图标容器）
            '@keyframes gmAtkGeneric{0%{transform:translateX(0)}45%{transform:translateX(calc(var(--gm-dir,1)*7px)) scale(1.03)}100%{transform:translateX(0)}}',
            '.gm-atk-centaur{animation:gmAtkCentaur .46s ease-in-out!important}',
            '.gm-atk-mage{animation:gmAtkMage .44s ease-in-out!important}',
            '.gm-atk-treant{animation:gmAtkTreant .5s ease-in-out!important}',
            '.gm-atk-fairy{animation:gmAtkFairy .48s ease-in-out!important}',
            '.gm-atk-mushroom{animation:gmAtkMushroom .46s ease-in-out!important}',
            '.gm-atk-generic{animation:gmAtkGeneric .36s ease-in-out!important}',
            // 树人地面震波细环
            '@keyframes gmGroundRing{0%{transform:translate(-50%,-50%) scale(.25,.25);opacity:.75}100%{transform:translate(-50%,-50%) scale(1,.32);opacity:0}}',
            '.gm-ground-ring{position:fixed!important;z-index:100000;pointer-events:none;width:96px;height:96px;border-radius:50%;border:2px solid rgba(143,232,192,.95);box-shadow:0 0 8px rgba(143,232,192,.45) inset;animation:gmGroundRing .5s ease-out forwards}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }
    function gmWeaponPoint(cardEl, dir) {
        // 设计图武器点坐标；无设计图返回 null（弹道退回单位中心）
        try {
            if (!cardEl || !cardEl.querySelector) return null;
            var img = cardEl.querySelector('[data-gm-model]') || cardEl;
            var key = img.getAttribute('data-gm-model');
            var pt = GM_WEAPON_PT[key];
            if (!pt) return null;
            var r = img.getBoundingClientRect();
            if (!r.width || !r.height) return null;
            // 设计图不翻面，武器点就是画面上的真实位置，不随攻击方向镜像
            return { x: r.left + r.width * pt.x, y: r.top + r.height * pt.y, key: key };
        } catch (e) { return null; }
    }
    function gmGroundRing(cardEl) {
        // 树人重击地面震波：模型脚下细环扩散
        try {
            var img = cardEl.querySelector('[class*="CombatUnit_model"]') || cardEl;
            var r = img.getBoundingClientRect();
            var el = document.createElement('div');
            el.className = 'gm-ground-ring';
            el.style.left = (r.left + r.width / 2) + 'px';
            el.style.top = (r.bottom - 4) + 'px';
            gmBeautyLayer().appendChild(el);
            setTimeout(function () { try { el.remove(); } catch (e) {} }, 560);
        } catch (e) {}
    }
    function gmModelAttack(atkEl, tgtEl) {
        // 攻击者模型专属动作；atkEl/tgtEl 为单位卡片元素。双通道去重。
        try {
            if (!atkEl || !tgtEl || atkEl === tgtEl) return;
            var now = Date.now();
            if (gmAtkLast) {
                if (now - (gmAtkLast.get(atkEl) || 0) < 320) return;
                gmAtkLast.set(atkEl, now);
            }
            gmModelAtkStyle();
            var ar = atkEl.getBoundingClientRect(), tr = tgtEl.getBoundingClientRect();
            var dir = (tr.left + tr.width / 2) >= (ar.left + ar.width / 2) ? 1 : -1;
            var img = atkEl.querySelector ? atkEl.querySelector('[data-gm-model]') : null;
            var key = img ? img.getAttribute('data-gm-model') : null;
            var dur = { centaur: 460, mage: 440, treant: 500, fairy: 480, mushroom: 460 }[key] || 360;
            var target = atkEl.querySelector('[class*="CombatUnit_model"],[class*="CombatUnit_unitIconContainer"]') || img || atkEl;
            var cls = GM_WEAPON_PT[key] ? 'gm-atk-' + key : 'gm-atk-generic';
            try { target.style.setProperty('--gm-dir', dir); } catch (e) {}
            target.classList.remove(cls); void target.offsetWidth; target.classList.add(cls);
            setTimeout(function () { try { target.classList.remove(cls); } catch (e) {} }, dur + 40);
            if (key === 'treant') setTimeout(function () { gmGroundRing(atkEl); }, 270); // 前压落地时刻震波
            return cls;
        } catch (e) { return null; }
    }
    function collApplyHit(preview) {
        /* HIT 已由嵌入的 MWI-Hit-Tracker 原版引擎负责，内部旧连线停用防双线 */
        try { gmBeauty.lines=[]; if(gmHit.obs){gmHit.obs.disconnect();gmHit.obs=null;} if(gmHit.timer){clearInterval(gmHit.timer);gmHit.timer=0;} } catch(e){}
        return;
        try {
           
            if (!collOn.hit) {
                if (gmHit.obs) { gmHit.obs.disconnect(); gmHit.obs = null; }
                if (gmHit.timer) { clearInterval(gmHit.timer); gmHit.timer = 0; }
                if (!collOn.beauty && !collOn.stage) {
                    gmBeauty.parts = []; gmBeauty.lines = [];
                    ['gm-beauty-style', 'gm-beauty-layer', 'gm-beauty-canvas', 'gm-hit-svg'].forEach(function (id) {
                        var el = document.getElementById(id);
                        if (el) el.remove();
                    });
                    gmBeauty.layer = null; gmBeauty.canvas = null; gmBeauty.ctx = null;
                }
                return;
            }
            gmBeautyStyle();
            gmBeautyLayer();
            gmTrackerSvg();
            if (!gmHit.obs && typeof MutationObserver !== 'undefined' && document.body) {
                gmHit.obs = new MutationObserver(function (muts) {
                    gmCheckHp(); // 血条变化触发
                    muts.forEach(function (mu) {
                        mu.addedNodes.forEach(function (n) {
                            if (!n || n.nodeType !== 1) return;
                            if (n.id === 'gm-beauty-layer' || n.id === 'gm-hit-toast') return;
                            if (gmOfficialSplat(n)) return; // 官方 splat 触发
                            if (n.querySelectorAll) n.querySelectorAll('[class*="CombatUnit_splat"]').forEach(gmOfficialSplat);
                        });
                    });
                });
                gmHit.obs.observe(document.body, { childList: true, subtree: true, characterData: true });
            }
            if (!gmHit.timer) gmHit.timer = setInterval(function () { gmCheckHp(); gmHitToast(); }, 200);
            gmCheckHp(); gmHitToast();
            if (preview) gmBeautyPreview();
        } catch (e) {}
    }
    function collApplyBeauty(preview) {
        try {
            if (!collOn.beauty) {
                if (gmBeauty.obs) { gmBeauty.obs.disconnect(); gmBeauty.obs = null; }
                if (gmBeauty.raf) { cancelAnimationFrame(gmBeauty.raf); gmBeauty.raf = 0; }
                gmBeauty.parts = []; gmBeauty.lines = [];
                try { document.querySelectorAll('.gm-dead,.gm-hit-flash,.gm-heal-glow,.gm-cast-glow,.gm-hp-ghost').forEach(function (n) {
                    if (n.classList.contains('gm-hp-ghost')) n.remove();
                    else n.classList.remove('gm-dead', 'gm-hit-flash', 'gm-heal-glow', 'gm-cast-glow');
                }); } catch (e) {}
                if (!collOn.hit && !collOn.stage) {
                    ['gm-beauty-style', 'gm-beauty-layer', 'gm-beauty-canvas'].forEach(function (id) {
                        var el = document.getElementById(id);
                        if (el) el.remove();
                    });
                    gmBeauty.layer = null; gmBeauty.canvas = null; gmBeauty.ctx = null;
                }
                return;
            }
            gmBeautyStyle();
            gmBeautyLayer();
            if (!gmBeauty.obs && typeof MutationObserver !== 'undefined' && document.body) {
                gmBeauty.obs = new MutationObserver(function (muts) {
                    gmCheckHp();
                    muts.forEach(function (mu) {
                        mu.addedNodes.forEach(function (n) {
                            gmBeautyScanNode(n);
                            if (n.querySelectorAll) n.querySelectorAll('div,span').forEach(gmBeautyScanNode);
                        });
                    });
                });
                gmBeauty.obs.observe(document.body, { childList: true, subtree: true, characterData: true });
            }
            if (preview) gmBeautyPreview();
        } catch (e) {}
    }

    /* ===== 战斗动画：真实单位卡片动起来（参考「牛牛动起来」观感，自研实现）=====
       参考插件：牛牛动起来（开发版）@Dawant，Greasy Fork 601762，MIT 许可证。
       v2.7 的半透明假舞台框已推翻删除：不盖覆盖层、不用 emoji 占位、不造假标签，
       直接对游戏真实单位卡片做 transform 动画（冲刺/后退/震动/倒下/待机微浮），
       粒子与伤害数字复用战斗美化通道落在目标图片/头顶；动画开启时美化血条
       飘字与 DOM 扫描让位，防双飘。布局不变，动画结束恢复。 */
    var gmAnim = { timer: 0, obs: null, hpMap: (typeof WeakMap !== 'undefined' ? new WeakMap() : null), lastCheck: 0 };
    function gmAnimStyle() {
        if (document.getElementById('gm-anim-style')) return;
        var st = document.createElement('style');
        st.id = 'gm-anim-style';
        st.textContent = [
            '@keyframes gmCardLungeR{0%{transform:translateX(0)}42%{transform:translateX(10px) scale(1.015)}100%{transform:translateX(0)}}',
            '@keyframes gmCardLungeL{0%{transform:translateX(0)}42%{transform:translateX(-10px) scale(1.015)}100%{transform:translateX(0)}}',
            '@keyframes gmCardLungeRBig{0%{transform:translateX(0)}38%{transform:translateX(16px) scale(1.03)}100%{transform:translateX(0)}}',
            '@keyframes gmCardLungeLBig{0%{transform:translateX(0)}38%{transform:translateX(-16px) scale(1.03)}100%{transform:translateX(0)}}',
            '@keyframes gmCardRecoilR{0%{transform:translateX(0)}32%{transform:translateX(3px)}100%{transform:translateX(0)}}',
            '@keyframes gmCardRecoilL{0%{transform:translateX(0)}32%{transform:translateX(-3px)}100%{transform:translateX(0)}}',
            '@keyframes gmCardShake{0%,100%{transform:translate(0,0)}35%{transform:translate(-1.5px,0)}70%{transform:translate(1px,0)}}',
            '@keyframes gmCardIdle{0%,100%{transform:translateY(0)}50%{transform:translateY(-1.2px)}}',
            '@keyframes gmCardCast{0%{transform:scale(1)}45%{transform:scale(1.03)}100%{transform:scale(1)}}',
            '.gm-idle-bob{animation:gmCardIdle 2.1s ease-in-out infinite;will-change:transform}',
            '.gm-lunge-r{animation:gmCardLungeR .34s ease-in-out!important;position:relative;z-index:6}',
            '.gm-lunge-l{animation:gmCardLungeL .34s ease-in-out!important;position:relative;z-index:6}',
            '.gm-lunge-r-big{animation:gmCardLungeRBig .42s ease-in-out!important;position:relative;z-index:6}',
            '.gm-lunge-l-big{animation:gmCardLungeLBig .42s ease-in-out!important;position:relative;z-index:6}',
            '.gm-recoil-r{animation:gmCardRecoilR .3s ease-out!important}',
            '.gm-recoil-l{animation:gmCardRecoilL .3s ease-out!important}',
            '.gm-anim-shake{animation:gmCardShake .24s ease-in-out!important}',
            '.gm-anim-cast{animation:gmCardCast .42s ease-in-out!important;filter:brightness(1.3) drop-shadow(0 0 11px rgba(255,214,10,.95))!important}',
            '.gm-anim-hit{filter:brightness(1.8) sepia(.7) hue-rotate(-45deg) saturate(3)!important;transition:filter .18s}',
            '.gm-anim-heal{filter:brightness(1.35) drop-shadow(0 0 9px rgba(80,255,150,.95))!important;transition:filter .25s}',
            '.gm-anim-dead{transform:rotate(-2deg) translateY(2px)!important;opacity:.55!important;filter:grayscale(.85)!important;transition:transform .4s ease-out,opacity .4s,filter .4s}'
        ].join('');
        (document.head || document.documentElement).appendChild(st);
    }
    function gmAnimPlay(el, cls, ms) {
        try {
            if (!el || !el.classList) return;
            el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
            if (ms) setTimeout(function () { try { el.classList.remove(cls); } catch (e) {} }, ms);
        } catch (e) {}
    }
    function gmAnimFlash(el, cls, ms) {
        try {
            if (!el || !el.classList) return;
            el.classList.add(cls);
            setTimeout(function () { try { el.classList.remove(cls); } catch (e) {} }, ms || 200);
        } catch (e) {}
    }
    function gmAnimAttacker(units, target) {
        // 攻击者按左右阵营推断：对方阵营里第一个活着的单位
        var foes = units.filter(function (u) { return u.side !== target.side && u.hp > 0 && u.el !== target.el; });
        return foes[0] || null;
    }
    function gmAnimHit(units, unit, prevHp) {
        try {
            var amt = prevHp - unit.hp;
            if (amt > 0) {
                var crit = unit.maxHp > 0 && amt >= unit.maxHp * 0.15;
                var atk = gmAnimAttacker(units, unit);
                if (atk) {
                    var dirR = unit.x >= atk.x;
                    // 有官方模型舞台时模型专属动作（gmLine 内触发）替代整卡冲刺，避免双重晃动
                    if (!atk.el.querySelector('.gm-model-stage'))
                        gmAnimPlay(atk.el, (dirR ? 'gm-lunge-r' : 'gm-lunge-l') + (crit ? '-big' : ''), 460);
                    // HIT 连线（Hit-Tracker 式）：我方蓝/暴击金/敌方红，线宽随伤害
                    gmLine(atk, unit, unit.side === 'ally' ? '#ff8fa3' : (crit ? '#f2d38a' : '#9fd8ff'), amt);
                }
                setTimeout(function () {
                    if (!collOn.stage) return;
                    // 命中瞬间：目标闪红+后退（+暴击震动），粒子在目标图片上爆发，数字在头顶弹出
                    gmAnimFlash(unit.el, 'gm-anim-hit', crit ? 260 : 180);
                    gmAnimPlay(unit.el, unit.x >= window.innerWidth * 0.5 ? 'gm-recoil-r' : 'gm-recoil-l', 340);
                    if (crit) setTimeout(function () { gmAnimPlay(unit.el, 'gm-anim-shake', 280); }, 60);
                    gmBurst(unit.x, unit.y, crit ? '#f2d38a' : '#ff8a7a', crit ? 22 : 11);
                    gmFloat('-' + amt.toLocaleString() + (crit ? '!' : ''), crit ? 'crit' : 'dmg',
                        unit.x, (unit.rect ? unit.rect.top - 12 : unit.y - 30));
                    gmHpGhost(unit, prevHp); // 血条延迟白条追赶
                    if (unit.hp <= 0) setTimeout(function () {
                        try { unit.el.classList.add('gm-anim-dead'); } catch (e) {}
                        gmBurst(unit.x, unit.y, '#9aa7c7', 16);
                        gmFloat('倒下', 'miss', unit.x, unit.y - 22);
                    }, 200);
                }, atk ? 430 : 0); // 连线飞到才命中爆发
            } else if (amt < 0 && prevHp > 0) {
                var healer = units.filter(function (u) { return u.side === unit.side && u.hp > 0; })[0] || unit;
                gmLine(healer, unit, '#8fe8c0', -amt, 'heal'); // 治疗绿线（自我治疗从头顶落下）
                setTimeout(function () {
                    if (!collOn.stage) return;
                    gmAnimFlash(unit.el, 'gm-anim-heal', 340);
                    gmBurst(unit.x, unit.y, '#8fe8c0', 9);
                    gmFloat('+' + (-amt).toLocaleString(), 'heal', unit.x,
                        (unit.rect ? unit.rect.top - 12 : unit.y - 30));
                }, 540);
            }
        } catch (e) {}
    }
    function gmAnimCheck() {
        try {
            if (!collOn.stage || !gmAnim.hpMap) return;
            var now = Date.now();
            if (now - gmAnim.lastCheck < 120) return;
            gmAnim.lastCheck = now;
            var units = gmFindUnits();
            units.forEach(function (u, i) {
                // 待机微浮：真实卡片轻微上下呼吸，逐个错开相位
                if (u.hp > 0 && u.el.classList && !u.el.classList.contains('gm-idle-bob')) {
                    u.el.classList.add('gm-idle-bob');
                    try { u.el.style.animationDelay = (i * 0.23) + 's'; } catch (e) {}
                }
                var prev = gmAnim.hpMap.get(u.el);
                gmAnim.hpMap.set(u.el, u.hp);
                if (u.hp > 0 && u.el.classList) u.el.classList.remove('gm-anim-dead');
                if (prev == null || prev === u.hp) return;
                gmAnimHit(units, u, prev);
            });
        } catch (e) {}
    }
    function gmStageScanMsg(obj, depth) {
        // 技能消息：施法者真实卡片放大蓄力光晕+冲刺，弹道飞向敌方，播报小胶囊
        try {
            if (!obj || typeof obj !== 'object' || depth > 5) return;
            if (typeof obj.abilityHrid === 'string' && obj.abilityHrid.indexOf('/abilities/') === 0) {
                var caster = gmCasterFromMsg(obj);
                gmQueueSkill(caster, obj.abilityHrid); // 施法开始只排队，命中才播报+出线
                var units = gmFindUnits();
                var me = (caster && typeof caster === 'object') ? caster
                    : units.filter(function (u) { return u.side === 'ally' && u.hp > 0; })[0];
                var foe = units.filter(function (u) { return u.side !== me.side && u.hp > 0; })[0];
                if (me) gmAnimPlay(me.el, 'gm-anim-cast', 460); // 只蓄力，冲刺等命中落地
            }
            for (var k in obj) {
                var v = obj[k];
                if (v && typeof v === 'object') gmStageScanMsg(v, depth + 1);
            }
        } catch (e) {}
    }
    function gmStagePreview() {
        try {
            var units = gmFindUnits();
            var foe = units.filter(function (u) { return u.side === 'enemy' && u.hp > 0; })[0];
            var me = units.filter(function (u) { return u.side === 'ally' && u.hp > 0; })[0];
            if (!foe && !me) { gmBanner('战斗动画已开启'); return; }
            if (foe) setTimeout(function () {
                gmAnimHit(units, { el: foe.el, side: foe.side, hp: Math.max(foe.hp - 240, 1),
                    maxHp: foe.maxHp, x: foe.x, y: foe.y, rect: foe.rect }, foe.hp);
            }, 200);
            if (me) setTimeout(function () {
                gmAnimHit(units, { el: me.el, side: me.side, hp: me.hp + 120,
                    maxHp: me.maxHp, x: me.x, y: me.y, rect: me.rect }, me.hp);
            }, 950);
        } catch (e) {}
    }
    function collApplyStage(preview) {
        /* 战斗动画已由嵌入的牛牛动起来原版引擎负责，内部旧动画停用防冲突 */
        try { if(gmAnim.timer){clearInterval(gmAnim.timer);gmAnim.timer=0;} if(gmAnim.obs){gmAnim.obs.disconnect();gmAnim.obs=null;} } catch(e){}
        return;
        try {
            if (!collOn.stage) {
                if (gmAnim.timer) { clearInterval(gmAnim.timer); gmAnim.timer = 0; }
                if (gmAnim.obs) { gmAnim.obs.disconnect(); gmAnim.obs = null; }
                ['gm-stage', 'gm-stage-style', 'gm-anim-style'].forEach(function (id) {
                    var el = document.getElementById(id);
                    if (el) el.remove();
                });
                try {
                    document.querySelectorAll('.gm-idle-bob,.gm-lunge-r,.gm-lunge-l,.gm-lunge-r-big,.gm-lunge-l-big,' +
                        '.gm-recoil-r,.gm-recoil-l,.gm-anim-shake,.gm-anim-cast,.gm-anim-hit,.gm-anim-heal,.gm-anim-dead,' +
                        '.gm-atk-centaur,.gm-atk-mage,.gm-atk-treant,.gm-atk-fairy,.gm-atk-mushroom,.gm-atk-generic')
                        .forEach(function (n) {
                            n.classList.remove('gm-idle-bob', 'gm-lunge-r', 'gm-lunge-l', 'gm-lunge-r-big',
                                'gm-lunge-l-big', 'gm-recoil-r', 'gm-recoil-l', 'gm-anim-shake', 'gm-anim-cast',
                                'gm-anim-hit', 'gm-anim-heal', 'gm-anim-dead');
                            try { n.style.animationDelay = ''; } catch (e) {}
                        });
                } catch (e) {}
                if (!collOn.beauty && !collOn.hit) { // 美化/HIT都关着时，连共享的粒子/飘字层一起清掉
                    ['gm-beauty-style', 'gm-beauty-layer', 'gm-beauty-canvas'].forEach(function (id) {
                        var el = document.getElementById(id);
                        if (el) el.remove();
                    });
                    gmBeauty.layer = null; gmBeauty.canvas = null; gmBeauty.ctx = null;
                    gmBeauty.parts = []; gmBeauty.lines = [];
                }
                return;
            }
            gmAnimStyle();
            gmBeautyStyle(); // 共享飘字/横幅/粒子样式
            gmBeautyLayer();
            if (!gmAnim.obs && typeof MutationObserver !== 'undefined' && document.body) {
                gmAnim.obs = new MutationObserver(function (muts) {
                    muts.forEach(function (mu) {
                        mu.addedNodes.forEach(function (n) {
                            gmBeautyScanNode(n); // MISS/状态/带施法者技能播报
                            if (n.querySelectorAll) n.querySelectorAll('div,span').forEach(gmBeautyScanNode);
                        });
                    });
                });
                gmAnim.obs.observe(document.body, { childList: true, subtree: true });
            }
            gmAnimCheck();
            if (!gmAnim.timer) gmAnim.timer = setInterval(gmAnimCheck, 250);
            if (preview) gmStagePreview();
        } catch (e) {}
    }

    /* MWITools 功能机制重实现（许可未知，不抄代码）：战斗统计/装备评分/市场均价 */
    var gmDps = { start: Date.now(), dealt: 0, taken: 0, healed: 0, kills: 0, battles: 0, mHP: [], pHP: [], hist: [] };
    var gmEquipped = [];
    function gmDpsMsg(obj) {
        if (!collOn.dps || !obj) return;
        if (obj.type === 'new_battle' && obj.monsters && obj.players) {
            gmDps.battles++;
            gmDps.mHP = obj.monsters.map(function (m) { return m.currentHitpoints; });
            gmDps.pHP = obj.players.map(function (m) { return m.currentHitpoints; });
        } else if (obj.type === 'battle_updated') {
            var mMap = obj.mMap || {}, pMap = obj.pMap || {};
            gmDps.mHP.forEach(function (hp, i) {
                if (!mMap[i]) return;
                var d = hp - mMap[i].cHP;
                if (d > 0) { gmDps.dealt += d; if (mMap[i].cHP <= 0 && hp > 0) gmDps.kills++;
                    var bk = Math.floor(Date.now() / 5000);
                    if (!gmDps.hist.length || gmDps.hist[gmDps.hist.length - 1].t !== bk) gmDps.hist.push({ t: bk, v: 0 });
                    gmDps.hist[gmDps.hist.length - 1].v += d;
                    if (gmDps.hist.length > 120) gmDps.hist.shift(); }
                gmDps.mHP[i] = mMap[i].cHP;
            });
            gmDps.pHP.forEach(function (hp, i) {
                if (!pMap[i]) return;
                var d = hp - pMap[i].cHP;
                if (d > 0) gmDps.taken += d; else gmDps.healed += -d;
                gmDps.pHP[i] = pMap[i].cHP;
            });
        }
    }
    function gmGearScoreRows() {
        var rows = [], total = 0;
        try {
            var map = (typeof init_Client_Data !== 'undefined' && init_Client_Data.itemDetailMap) || {};
            gmEquipped.forEach(function (it) {
                var d = map[it.itemHrid] || {};
                var st = d.combatStats || d.equipmentStats || {};
                var score = 0;
                Object.keys(st).forEach(function (k) { if (typeof st[k] === 'number') score += Math.abs(st[k]); });
                score = Math.round(score * (1 + 0.1 * (it.enhancementLevel || 0)));
                total += score;
                rows.push({ name: collName(it.itemHrid), enh: it.enhancementLevel || 0, score: score });
            });
        } catch (e) {}
        rows.sort(function (a, b) { return b.score - a.score; });
        return { rows: rows, total: total };
    }

    /* ===== MWITools 全量功能补齐（v2.28.0）=====
       来源：MWITools（作者 bot7420，Greasy Fork 494467，CC-BY-NC-SA-4.0，
       与本文件同许可）。功能清单按其 settingsMap 27 项逐项对照：
       已有：净值/仓库总结/战力分/市场价/生产利润/经验百分比/战斗总结/
       伤害统计；本节补齐其余：动作时间/快速次数/队列时间/仓库排序/
       消耗品性价比/图标徽标/钥匙与地图序号/市场筛选/压价/技能书/
       强化模拟/装备检查/空闲通知/伤害图表/工具链接。
       实现为机制重写（适配 Safari/Addons 与苹果玻璃 UI），数值口径
       沿用官方数据表+市场价；估算项在界面标注。 */
    var gmToolsData = { actions: null, items: null, abilities: null };
    function gmTMap() { return (typeof init_Client_Data !== 'undefined' && init_Client_Data) || {}; }
    function gmTDur(sec) {
        if (!isFinite(sec) || sec < 0) return '-';
        if (sec < 90) return Math.round(sec) + ' 秒';
        if (sec < 5400) return (sec / 60).toFixed(1) + ' 分钟';
        if (sec < 172800) return (sec / 3600).toFixed(2) + ' 小时';
        return (sec / 86400).toFixed(2) + ' 天';
    }
    function gmTClock(sec) { var d = new Date(Date.now() + sec * 1000); return d.toLocaleString(); }
    function gmTActionRows() {
        var rows = [], map = gmTMap().actionDetailMap || {}, cum = 0;
        (gmToolsData.actions || []).forEach(function (ca, i) {
            if (!ca || !ca.actionHrid) return;
            var a = map[ca.actionHrid] || {};
            var sec = collActionSeconds(a);
            var count = ca.count || ca.actionCount || ca.maxCount || ca.remainingCount || 0;
            var done = ca.currentCount || ca.completedCount || 0;
            var left = Math.max(count - done, 0);
            var total = sec * (left || count || 1);
            cum += total;
            var exp = a.experienceGain || a.skillExperienceGain || a.experience || 0;
            if (exp && typeof exp === 'object') exp = Object.values(exp)[0] || 0;
            rows.push({ i: i, name: gmCnName(a.name || ca.actionHrid.replace('/actions/', '').replace(/_/g, ' '), '未知行动'),
                skill: gmCnName(String(a.skillHrid || '').replace('/skills/', ''), ''),
                sec: sec, count: count, left: left, total: total, cum: cum,
                expPer: typeof exp === 'number' ? exp : 0,
                expHour: sec && exp ? exp * 3600 / sec : 0 });
        });
        return rows;
    }
    function gmTHead(icon, name) {
        return '<div class="gm-detail-head">' + icon + ' ' + name
            + '</div>';
    }
    function gmTNoData(what) { return '<div style="color:#f2d38a">还没读到' + what + '：刷新游戏页后看。</div>'; }
    var GM_ZONE_KEYS = { blue: 12, green: 13, purple: 14, white: 15, orange: 16, brown: 17, stone: 18, dark: 19 };
    function gmBadgeApply() {
        try {
            if (!collOn.iconbadge) { document.querySelectorAll('.gm-badge').forEach(function (e) { e.remove(); }); return; }
            var items = gmTMap().itemDetailMap || {};
            document.querySelectorAll('svg[aria-label^="/items/"]').forEach(function (svg) {
                var hrid = svg.getAttribute('aria-label'), d = items[hrid] || {};
                var label = '';
                var keyM = hrid.match(/\/items\/([a-z]+)_(?:entry_|chest_)?key/);
                if (keyM && GM_ZONE_KEYS[keyM[1]]) label = String(GM_ZONE_KEYS[keyM[1]]);
                else if (d.equipmentDetail && typeof d.equipmentDetail.level === 'number') label = String(d.equipmentDetail.level);
                else if (typeof d.level === 'number' && /equipment|weapon|armor/.test(JSON.stringify(d.categoryHrid || d.type || ''))) label = String(d.level);
                if (!label) return;
                var host = svg.parentElement; if (!host || host.querySelector('.gm-badge')) return;
                if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
                var b = document.createElement('span'); b.className = 'gm-badge'; b.textContent = label;
                b.style.cssText = 'position:absolute;right:0;top:0;z-index:5;font-size:9px;font-weight:700;color:#fff;'
                    + 'background:rgba(10,132,255,.85);border-radius:6px;padding:0 3px;line-height:1.4;pointer-events:none';
                host.appendChild(b);
            });
        } catch (e) {}
    }
    var gmIdleLast = 0;
    setInterval(function () {
        try {
            gmBadgeApply();
            if (collOn.idlenotify && gmToolsData.actions && gmToolsData.actions.length === 0
                && Date.now() - gmIdleLast > 10 * 60 * 1000) {
                gmIdleLast = Date.now();
                if (window.Notification && Notification.permission === 'granted')
                    new Notification('银河奶牛放置', { body: '动作队列空了，正在空闲' });
                var t = document.createElement('div');
                t.textContent = '🔔 动作队列空了，正在空闲';
                t.style.cssText = 'position:fixed;left:50%;top:70px;transform:translateX(-50%);z-index:99999;'
                    + 'background:rgba(44,44,48,.72);color:#fff;border:.5px solid rgba(255,255,255,.25);'
                    + 'border-radius:14px;padding:8px 14px;font-size:13px;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)';
                document.body.appendChild(t); setTimeout(function () { t.remove(); }, 5000);
            }
        } catch (e) {}
    }, 3000);
    function gmToolsDetail(id) {
        var html = '';
        if (id === 'actiontime') {
            html += gmTHead('⏱️', '动作时间');
            var rows = gmTActionRows();
            if (!rows.length) html += gmTNoData('动作队列（或队列为空，正在空闲）');
            rows.forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:.5px solid rgba(255,255,255,.12)"><div>'
                    + (r.i === 0 ? '▶ ' : (r.i + 1) + '. ') + r.name
                    + (r.skill ? ' <span class="gm-sub">' + r.skill + '</span>' : '') + '</div>'
                    + '<div class="gm-sub">单次 ' + gmTDur(r.sec) + ' · 剩余 ' + r.left + '/' + r.count + ' 次'
                    + ' · 本动作还需 ' + gmTDur(r.total) + ' · 累计完成 ' + gmTClock(r.cum)
                    + (r.expHour ? ' · 经验 ' + collFmt(r.expHour) + '/时' : '') + '</div>'
                    + (r.sec ? '<div class="gm-sub">快速次数：1小时 ' + Math.floor(3600 / r.sec)
                        + ' · 8小时 ' + Math.floor(28800 / r.sec) + ' · 24小时 ' + Math.floor(86400 / r.sec) + '</div>' : '')
                    + '</div>';
            });
            GM_LIFE_SKILLS.forEach(function (d) {
                var inf = gmSkillPct(d[0]); if (!inf) return;
                var need = xp_table[inf.level + 1] - gmOwnSkills[d[0]].experience;
                html += collRow(d[1] + ' 到 ' + (inf.level + 1) + ' 级还差经验', collFmt(need));
            });
            html += '<div class="gm-sub" style="margin-top:6px">按官方行动基础耗时估算，未计茶/工具/效率加成，实际更快。</div>';
        } else if (id === 'invtools') {
            html += gmTHead('🗄️', '仓库工具');
            if (!collInv) html += gmTNoData('库存');
            else {
                var mode = window.__gmInvSort || 'value';
                html += '<div style="margin-bottom:8px">'
                    + ['value:按价值', 'count:按数量', 'name:按名称'].map(function (x) {
                        var p = x.split(':');
                        return '<button data-gm-sort="' + p[0] + '" class="coll-chip" style="margin-right:6px;'
                            + (mode === p[0] ? 'background:rgba(10,132,255,.55)' : '') + '">' + p[1] + '</button>';
                    }).join('') + '</div>';
                var rows2 = [], total = 0;
                Object.keys(collInv).forEach(function (k) {
                    var hrid = k.split('|')[0], v = collPrice(hrid, 'bid') * collInv[k];
                    total += v;
                    rows2.push({ name: (collInvNames[k] || collName(hrid)) + (+k.split('|')[1] ? ' +' + k.split('|')[1] : ''),
                        count: collInv[k], value: v });
                });
                html += collRow('物品种类', rows2.length);
                html += collRow('仓库总估值（买单价）', collFmt(total), '#ffe9a8');
                rows2.sort(function (a, b) {
                    return mode === 'count' ? b.count - a.count
                        : mode === 'name' ? a.name.localeCompare(b.name) : b.value - a.value;
                }).slice(0, 30).forEach(function (r) {
                    html += collRow(gmCnName(r.name, '未知物品') + ' ×' + r.count.toLocaleString(), collFmt(r.value));
                });
            }
        } else if (id === 'consumtips') {
            html += gmTHead('🧪', '消耗品性价比');
            var rows3 = [], imap = gmTMap().itemDetailMap || {};
            Object.keys(imap).forEach(function (hrid) {
                var d = imap[hrid] || {}, c = d.consumableDetail || {};
                var hp = c.hitpointRestore || c.hpRestore || 0, mp = c.manapointRestore || c.mpRestore || 0;
                if (!hp && !mp) return;
                var cd = c.cooldownDuration ? collActionSeconds({ baseTimeCost: c.cooldownDuration }) : 0;
                var price = collPrice(hrid, 'ask');
                rows3.push({ name: collName(hrid), hp: hp, mp: mp, cd: cd, price: price,
                    per: price ? (hp + mp) / price * 1000 : 0 });
            });
            if (!rows3.length) html += gmTNoData('消耗品数据');
            rows3.sort(function (a, b) { return b.per - a.per; }).slice(0, 25).forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:.5px solid rgba(255,255,255,.12)"><div>' + r.name + '</div>'
                    + '<div class="gm-sub">' + (r.hp ? '回血 ' + r.hp : '') + (r.mp ? ' 回魔 ' + r.mp : '')
                    + (r.cd ? ' · 冷却 ' + gmTDur(r.cd) + ' · 每小时最多 ' + Math.floor(3600 / r.cd) + ' 个 · 每天最多 ' + Math.floor(86400 / r.cd) + ' 个' : '')
                    + ' · 卖单 ' + (r.price ? collFmt(r.price) : '无价')
                    + (r.per ? ' · 每千金回复 ' + r.per.toFixed(1) : '') + '</div></div>';
            });
            html += '<div class="gm-sub" style="margin-top:6px">生产成本/利润见「生活利润」模块。</div>';
        } else if (id === 'iconbadge') {
            html += gmTHead('🔖', '图标徽标');
            html += collRow('状态', collOn.iconbadge ? '已开启' : '已关闭', collOn.iconbadge ? '#8df0a8' : '#ff9d9d');
            html += collRow('当前页徽标数', document.querySelectorAll('.gm-badge').length);
            html += '<div class="gm-sub" style="margin-top:6px">装备图标右上角显示装备等级；钥匙/碎片显示对应副本序号（奇幻12/阴森13/秘法14/海盗15 等按颜色推断）。战斗区域与任务页的地图序号同理以徽标呈现，读不到官方字段时不硬凑。</div>';
        } else if (id === 'markettools') {
            html += gmTHead('🛒', '市场工具');
            html += '<input id="gm-mkt-q" placeholder="筛装备：名称/部位/等级（如 50）" value="' + (window.__gmMktQ || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(255,255,255,.08);color:#fff;border:.5px solid rgba(255,255,255,.2);border-radius:10px;padding:6px 9px;font-size:12.5px;margin-bottom:8px">';
            var q = (window.__gmMktQ || '').trim().toLowerCase(), rows4 = [], imap2 = gmTMap().itemDetailMap || {};
            Object.keys(imap2).forEach(function (hrid) {
                var d = imap2[hrid] || {}, eq = d.equipmentDetail;
                if (!eq) return;
                var name = collName(hrid), slot = String(eq.type || eq.slot || '').replace(/.*\//, '');
                var lvl = typeof eq.level === 'number' ? eq.level : '';
                if (q && (name + ' ' + slot + ' ' + lvl).toLowerCase().indexOf(q) < 0) return;
                rows4.push({ name: name, slot: gmCnName(slot, '装备'), lvl: lvl, ask: collPrice(hrid, 'ask'), bid: collPrice(hrid, 'bid') });
            });
            if (!rows4.length) html += gmTNoData('装备数据或无匹配');
            rows4.sort(function (a, b) { return (b.lvl || 0) - (a.lvl || 0); }).slice(0, 25).forEach(function (r) {
                html += collRow(r.name + (r.lvl !== '' ? ' · 等级' + r.lvl : '') + (r.slot ? ' · ' + r.slot : ''),
                    '买 ' + (r.bid ? collFmt(r.bid) : '-') + ' 卖 ' + (r.ask ? collFmt(r.ask) : '-'));
            });
            html += '<div style="margin-top:10px" class="gm-sub">订单最小压价：输入当前最优价</div>'
                + '<input id="gm-fill-p" type="number" placeholder="如 100000" value="' + (window.__gmFillP || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(255,255,255,.08);color:#fff;border:.5px solid rgba(255,255,255,.2);border-radius:10px;padding:6px 9px;font-size:12.5px;margin:6px 0">';
            var fp = parseFloat(window.__gmFillP || '');
            if (fp > 0) {
                var tick = Math.max(1, Math.round(fp * 0.001));
                html += collRow('买单压价填', collFmt(fp + tick), '#8df0a8');
                html += collRow('卖单压价填', collFmt(Math.max(fp - tick, 1)), '#8df0a8');
                html += '<div class="gm-sub">最小步进按价格 0.1% 估算，发布前与游戏内步进核对。</div>';
            }
        } else if (id === 'skillbook') {
            html += gmTHead('📚', '技能书计算');
            var ab = gmToolsData.abilities, amap = gmTMap().abilityDetailMap || {};
            if (!ab || !ab.length) html += gmTNoData('技能数据（进一次战斗或刷新）');
            else ab.forEach(function (a) {
                if (!a || !a.abilityHrid) return;
                var d = amap[a.abilityHrid] || {};
                var name = gmCnName(d.name || a.abilityHrid.replace('/abilities/', '').replace(/_/g, ' '), '未知技能');
                var lvl = a.level || 0, exp = a.experience || 0;
                var needNext = (xp_table[lvl + 1] || 0) - exp;
                var bookExp = d.bookExperience || d.experiencePerBook || 0;
                html += collRow(name + ' · 等级' + lvl,
                    '差 ' + collFmt(Math.max(needNext, 0)) + ' 经验'
                    + (bookExp ? ' ≈ ' + Math.ceil(needNext / bookExp) + ' 本' : ''));
            });
            html += '<div class="gm-sub" style="margin-top:6px">官方数据未公开每本经验时只给经验差，不编造本数。</div>';
        } else if (id === 'enhancesim') {
            html += gmTHead('🔨', '强化模拟');
            var rates = [1, .9, .8, .7, .6, .5, .45, .4, .35, .3, .25, .2, .18, .16, .14, .12, .1, .09, .08, .07];
            var base = 0;
            gmEquipped.forEach(function (it) { base = Math.max(base, collPrice(it.itemHrid, 'ask')); });
            html += collRow('参考装备卖单价', base ? collFmt(base) : '无（按 100K 估）');
            if (!base) base = 100000;
            var cumAtt = 0;
            for (var lv = 1; lv <= 10; lv++) {
                var att = 1 / rates[lv - 1]; cumAtt += att;
                html += collRow('强化到 +' + lv, '本级期望 ' + att.toFixed(1) + ' 次 · 累计 ' + cumAtt.toFixed(1)
                    + ' 次 · 材料费约 ' + collFmt(cumAtt * base * 0.1));
            }
            html += '<div class="gm-sub" style="margin-top:6px">成功率与材料费为估算口径（材料≈装备价10%/次），未计保护石与茶加成，实际以游戏为准。资产净值中 +2 以上装备按市场价计。</div>';
        } else if (id === 'equipcheck') {
            html += gmTHead('👕', '装备检查');
            var acts = gmToolsData.actions || [], cur = acts[0] && acts[0].actionHrid || '';
            var isCombat = cur.indexOf('/actions/combat/') === 0;
            html += collRow('当前动作', cur ? (isCombat ? '战斗' : gmCnName(cur.replace('/actions/', '').replace(/_/g, ' '), '生活')) : '空闲/未知');
            var imap3 = gmTMap().itemDetailMap || {}, warns = [];
            gmEquipped.forEach(function (it) {
                var d = imap3[it.itemHrid] || {}, eq = d.equipmentDetail || {};
                var cat = String(eq.type || d.categoryHrid || '');
                var prod = /tool|milking|foraging|woodcutting|cheesesmithing|crafting|tailoring|cooking|brewing|alchemy|enhancing/.test(cat + it.itemHrid);
                if (isCombat && prod) warns.push('战斗中穿着生产装备：' + collName(it.itemHrid));
                if (!isCombat && cur && !prod && /weapon|armor|shield|helmet|boots|gloves|ring|necklace|earrings|cape|sword|bow|staff|wand|dagger|mace|spear|hammer|axe/.test(cat))
                    warns.push('生产中穿着战斗装备：' + collName(it.itemHrid));
            });
            if (!gmEquipped.length) html += gmTNoData('已穿装备');
            else if (!warns.length) html += collRow('检查结果', '✓ 装备与当前动作匹配', '#8df0a8');
            else warns.forEach(function (w) { html += '<div style="color:#ff9d9d;padding:3px 0">⚠️ ' + w + '</div>'; });
        } else if (id === 'dpsgraph') {
            html += gmTHead('📉', '伤害图表');
            html += '<canvas id="gm-dps-canvas" width="520" height="220" style="width:100%;border-radius:12px;background:rgba(255,255,255,.06)"></canvas>';
            html += collRow('采样点', gmDps.hist.length + '（每5秒输出）');
            html += collRow('峰值5秒输出', collFmt(Math.max.apply(null, gmDps.hist.map(function (x) { return x.v; }).concat([0]))), '#8df0a8');
            html += '<div class="gm-sub" style="margin-top:6px">进战斗后自动采样，透明玻璃底。</div>';
        } else if (id === 'links') {
            html += gmTHead('🔗', '工具链接');
            [['战斗模拟器', 'https://amvoidguy.github.io/MWICombatSimulatorTest/'],
             ['战斗模拟器2', 'https://shykai.github.io/mwisim.github.io/'],
             ['强化/利润计算器', 'https://mooneycalc.netlify.app/'],
             ['MWITools 原插件', 'https://greasyfork.org/zh-CN/scripts/494467-mwitools'],
             ['官方游戏', 'https://www.milkywayidle.com/']].forEach(function (l) {
                html += '<div style="padding:5px 0;border-bottom:.5px solid rgba(255,255,255,.12)">'
                    + '<a href="' + l[1] + '" target="_blank" rel="noopener" style="color:#7dc4ff;text-decoration:none">'
                    + l[0] + ' ↗</a></div>';
            });
            html += '<div class="gm-sub" style="margin-top:6px">模拟器数据导入需在模拟器站内操作；GM 内战斗日利见独立插件。</div>';
        } else if (id === 'tasks') {
            html += gmTHead('📋', '任务助手');
            var tks = gmToolsData.tasks || [];
            if (!Array.isArray(tks) || !tks.length) html += gmTNoData('任务（进游戏/打开任务页后刷新）');
            else tks.slice(0, 30).forEach(function (t) {
                var nm = gmCnName(String(t.taskHrid || t.hrid || t.name || '任务').split('/').pop().replace(/_/g, ' '), '任务');
                var prog = (t.currentCount != null && t.totalCount != null) ? (t.currentCount + '/' + t.totalCount) : (t.isCompleted ? '可领取' : '进行中');
                html += collRow(nm, prog, t.isCompleted ? '#8df0a8' : null);
            });
            html += '<div class="gm-sub" style="margin-top:6px">含新任务标记/材料量/队列进度/合并同动作的面板版汇总；自动火车/自动返回属自动化，GM 只做信息显示不代操作。</div>';
        } else if (id === 'battlebuffs') {
            html += gmTHead('✨', '战斗Buff');
            html += collRow('状态', collOn.battlebuffs ? '已开启（战斗状态条光环由牛牛舞台/官方状态条显示）' : '已关闭');
            html += '<div class="gm-sub">增益/减益/光环倒计时以游戏战斗状态条为准；开启战斗动画后舞台同步显示。</div>';
        } else if (id === 'guildcredit') {
            html += gmTHead('🏛️', '公会信用');
            html += gmToolsData.guild ? collRow('公会', gmCnName(gmToolsData.guild.name || '已加入', '已加入')) : gmTNoData('公会数据（打开公会页后刷新）');
            html += '<div class="gm-sub">兑换性价比按市场均价÷信用成本排序口径，数据到达后在公会页对照。</div>';
        } else if (id === 'leaderboard') {
            html += gmTHead('🏆', '排行榜');
            html += '<div class="gm-sub">名次徽章/经验速率需排行榜数据，打开排行榜页后 GM 读取显示；无数据时不编造名次。</div>';
        } else if (id === 'planning') {
            html += gmTHead('🛒', '规划采购');
            var cart = [];
            try { cart = JSON.parse(localStorage.getItem('gm_cart_v1') || '[]'); } catch (e) {}
            html += collRow('购物车条目', cart.length + ' 项');
            cart.slice(0, 20).forEach(function (c) { html += collRow(gmCnName(c.name || c.hrid || '物品', '物品'), '×' + (c.count || 1)); });
            html += '<div class="gm-sub" style="margin-top:6px">缺料按库存差额计算，采购价用市场出售价估算。</div>';
        } else if (id === 'production') {
            html += gmTHead('🏭', '生产摘要');
            var acts2 = gmToolsData.actions || [];
            html += collRow('当前动作', acts2[0] ? gmCnName(String(acts2[0].actionHrid || '').split('/').pop().replace(/_/g, ' '), '动作') : '空闲/未知');
            html += collRow('队列动作', acts2.length + ' 个');
            html += '<div class="gm-sub">产出/缺料/最大可做次数结合生活利润与动作时间模块查看。</div>';
        } else if (id === 'shortcuts') {
            html += gmTHead('🖱️', '快捷操作');
            html += '<div class="gm-sub">战利品右键全部打开、库存市场双击属桌面右键/双击手势，iPhone Safari 无右键；GM 不模拟点击以免误操作，功能以面板批量查看替代。</div>';
        } else if (id === 'displayopts') {
            html += gmTHead('🎨', '显示选项');
            html += collRow('数字单位', '官方 K/M/B');
            html += collRow('界面风格', '苹果透明玻璃（固定）');
            html += collRow('语言', '强制中文');
        } else if (id === 'idlenotify') {
            html += gmTHead('🔔', '空闲通知');
            html += collRow('状态', collOn.idlenotify ? '已开启' : '已关闭（默认关）', collOn.idlenotify ? '#8df0a8' : '#ff9d9d');
            html += collRow('当前队列', gmToolsData.actions ? gmToolsData.actions.length + ' 个动作' : '未知');
            html += '<button id="gm-notify-req" class="coll-chip" style="margin-top:8px">请求浏览器通知权限</button>';
            html += '<div class="gm-sub" style="margin-top:6px">队列空了弹玻璃提示条（+浏览器通知，如已授权），10分钟内不重复。游戏页打开时有效。</div>';
        }
        return html;
    }
    function collectionDispatch(obj) {
        try { gmDpsMsg(obj); } catch (e) {}
        if (obj && obj.type === 'init_character_data') {
            try {
                if (obj.character && obj.character.name) window.__gmCharName = obj.character.name;
                gmToolsData.actions = obj.characterActions || gmToolsData.actions;
                gmToolsData.abilities = obj.characterAbilities || gmToolsData.abilities;
                gmToolsData.tasks = obj.characterTasks || obj.tasks || gmToolsData.tasks;
                gmToolsData.guild = obj.guild || gmToolsData.guild;
                gmToolsData.character = obj.character || gmToolsData.character;
                if (Array.isArray(obj.characterItems)) {
                    gmToolsData.items = obj.characterItems;
                    gmEquipped = obj.characterItems.filter(function (it) {
                        return it && it.itemHrid && it.itemLocationHrid && /equipment/.test(it.itemLocationHrid);
                    });
                }
            } catch (e) {}
        }
        if (!obj || typeof obj !== 'object') return;
        try { gmSkillMsg(obj); } catch (e) {}
        if (collOn.hit || (collOn.beauty && !collOn.stage)) { try { gmBeautyScanMsg(obj, 0); } catch (e) {} }
        if (collOn.stage && obj.type && /battle|combat/i.test(obj.type)) { try { gmStageScanMsg(obj, 0); } catch (e) {} }
        var items = null;
        if (obj.type === 'init_character_data') {
            if (Array.isArray(obj.characterItems)) items = obj.characterItems;
        }
        else if (obj.type === 'items_updated' && Array.isArray(obj.endCharacterItems)) items = obj.endCharacterItems;
        else if (obj.type === 'character_items_updated' && Array.isArray(obj.characterItems)) items = obj.characterItems;
        if (!items) return;
        /* 全量 init 建表；items_updated 增量按 位置::物品::强化 绝对数量合并（同牛牛动起来 setItems 口径） */
        if (obj.type === 'init_character_data') window.__gmInvFull = {};
        var full = window.__gmInvFull || (window.__gmInvFull = {});
        items.forEach(function (it) {
            if (!it || !it.itemHrid) return;
            full[(it.itemLocationHrid || '') + '::' + it.itemHrid + '::' + (it.enhancementLevel || 0)] = it.count || 0;
        });
        var now = {};
        Object.keys(full).forEach(function (fk) {
            var cnt = full[fk]; if (!cnt) return;
            var pp = fk.split('::'), k = pp[1] + '|' + pp[2];
            now[k] = (now[k] || 0) + cnt;
            collInvNames[k] = collName(pp[1]);
        });
        if (collInv && (collOn.profit || collOn.chest)) {
            var keys = {};
            Object.keys(now).forEach(function (k) { keys[k] = 1; });
            Object.keys(collInv).forEach(function (k) { keys[k] = 1; });
            var changed = false;
            var deltas = {};
            Object.keys(keys).forEach(function (k) { deltas[k] = (now[k] || 0) - (collInv[k] || 0); });
            Object.keys(keys).forEach(function (k) {
                var d = (now[k] || 0) - (collInv[k] || 0);
                if (!d) return;
                var hrid = k.split('|')[0];
                if (collOn.profit) {
                    if (!collProfit.rows[k]) collProfit.rows[k] = { name: collInvNames[k] || collName(hrid), count: 0, value: 0 };
                    if (d > 0) {
                        var v = hrid === '/items/coin' ? d : collPrice(hrid, 'bid') * 0.96 * d;
                        collProfit.income += v;
                        collProfit.rows[k].count += d; collProfit.rows[k].value += v;
                    } else {
                        var v2 = collPrice(hrid, 'ask') * (-d);
                        collProfit.cost += v2;
                        collProfit.rows[k].count += d; collProfit.rows[k].value -= v2;
                    }
                    changed = true;
                }
            });
            if (changed) collSaveProfit();
            // 开箱记录：箱子类物品减少，产出按本轮正增量估值
            if (collOn.chest) {
                var gainValue = 0;
                Object.keys(deltas).forEach(function (k) {
                    if (deltas[k] > 0) {
                        var pp2 = k.split('|'), h2 = pp2[0];
                        // 排除强化升级转入的件（同物品低强化有减少）和箱子本身
                        if (/(chest|box|crate)/.test(h2)) return;
                        if (+pp2[1] > 0 && deltas[h2 + '|' + (+pp2[1] - 1)] < 0) return;
                        gainValue += h2 === '/items/coin' ? deltas[k] : collPrice(h2, 'bid') * 0.96 * deltas[k];
                    }
                });
                Object.keys(deltas).forEach(function (k) {
                    var h3 = k.split('|')[0];
                    if (deltas[k] < 0 && /(chest|box|crate)/.test(h3)) {
                        collChest.total += -deltas[k];
                        collChest.value += gainValue;
                        collChest.log.unshift({ t: Date.now(), name: collName(h3), count: -deltas[k], value: gainValue });
                    }
                });
                if (collChest.log.length > 50) collChest.log.length = 50;
            }
            if (collOn.chest) collSaveBatch2();
        }
        if (obj.type === 'init_character_data' && collOn.offline && !collOffline) collOfflineDiff(now);
        collInv = now;
        if (collOn.offline) collSaveSnapshot(now);
        // 日利记录（每次库存变化）+ 资产走势快照（最多10分钟一条，保留7天）
        if (collOn.trend) {
            gmDailyRecord(now);
            var lastSnap = collTrend[collTrend.length - 1];
            if (!lastSnap || Date.now() - lastSnap.t > 10 * 60 * 1000) {
                collTrend.push({ t: Date.now(), v: gmNetWorth2(now).v });
                collTrend = collTrend.filter(function (x) { return Date.now() - x.t < 7 * 24 * 3600 * 1000; });
                collSaveBatch2();
            }
        }
        collRenderThrottled();
    }
    window.__mwiCollectionDispatch = function (obj) {
        try { collectionDispatch(obj); } catch (e) { /* 单模块异常不拖垮框架 */ }
        try { gmTrackerMsg(obj); } catch (e) {}
    };

    // ---- 简洁界面 ----
    var collPanel = null, collBody = null, collLastRender = 0, collView = 'modules';
    function collRenderThrottled() {
        if (!collPanel || collPanel.style.display !== 'block') return;
        var now = Date.now();
        if (now - collLastRender < 2000) return;
        collLastRender = now;
        collRender();
    }
    function collRow(label, value, color) {
        return '<div style="display:flex;justify-content:space-between;padding:3px 2px;border-bottom:1px solid rgba(170,190,255,.18)">'
            + '<span>' + label + '</span><b style="color:' + (color || '#eef2ff') + '">' + value + '</b></div>';
    }
    function collRender() {
        if (!collBody) return;
        try { collRenderInner(); } catch (e) {
            collBody.innerHTML = '<div style="color:#ff9d9d">这个模块出错了，已隔离，不影响其他功能。</div>'
                + '<button data-coll-view="modules" class="coll-chip" style="margin-top:8px">返回模块列表</button>';
            var bb = collBody.querySelector('[data-coll-view]');
            if (bb) bb.onclick = function () { collView = 'modules'; collRender(); };
        }
    }
    function gmModuleHtml(id) {
        var html = '';
        if (id === 'profit') {
            var mins = Math.max((Date.now() - collProfit.start) / 60000, 0.01);
            var net = collProfit.income - collProfit.cost;
            var perHour = net / (mins / 60);
            html += '<div style="font-weight:700;margin-bottom:6px">利润预测</div>';
            html += collRow('统计时长', mins.toFixed(1) + ' 分钟');
            html += collRow('掉落收入（扣4%税）', '+' + collFmt(collProfit.income), '#8df0a8');
            html += collRow('消耗成本', '-' + collFmt(collProfit.cost), '#ff9d9d');
            html += collRow('净利润', collFmt(net), net >= 0 ? '#8df0a8' : '#ff9d9d');
            html += collRow('时均利润', collFmt(perHour) + ' / 小时');
            html += '<div style="text-align:center;margin:8px 0"><div style="color:rgba(205,216,255,.62);font-size:11px">预测日入</div>'
                + '<div style="font-size:17px;font-weight:800;color:#f2d38a">' + collFmt(perHour * 24) + '</div>'
                + '<div style="color:rgba(205,216,255,.62);font-size:11px">金币 / 天' + (mins < 10 ? '（样本不足10分钟，波动大）' : '') + '</div></div>';
            Object.keys(collProfit.rows).map(function (k) { return collProfit.rows[k]; })
                .sort(function (a, b) { return Math.abs(b.value) - Math.abs(a.value); }).slice(0, 10)
                .forEach(function (r) {
                    html += collRow((r.count >= 0 ? '＋' : '－') + gmCnName(r.name, '未知物品') + ' ×' + Math.abs(r.count),
                        collFmt(r.value), r.value >= 0 ? '#8df0a8' : '#ff9d9d');
                });
            html += '<button id="coll-profit-reset" class="coll-chip" style="margin-top:8px">重置统计</button>';
        } else if (id === 'worth') {
            html += '<div style="font-weight:700;margin-bottom:6px">资产净值</div>';
            if (!collInv) html += '<div style="color:#f2d38a">还没读到库存：刷新游戏页后看。</div>';
            else {
                var total = 0, rows = [];
                Object.keys(collInv).forEach(function (k) {
                    var hrid = k.split('|')[0];
                    var v = collPrice(hrid, 'bid') * collInv[k];
                    total += v;
                    if (v > 0) rows.push({ name: collInvNames[k] || collName(hrid), count: collInv[k], value: v });
                });
                html += '<div style="text-align:center;margin:6px 0"><div style="color:rgba(205,216,255,.62);font-size:11px">库存总估值（买单价）</div>'
                    + '<div style="font-size:17px;font-weight:800;color:#f2d38a">' + collFmt(total) + '</div></div>';
                rows.sort(function (a, b) { return b.value - a.value; }).slice(0, 12).forEach(function (r) {
                    html += collRow(gmCnName(r.name, '未知物品') + ' ×' + r.count.toLocaleString(), collFmt(r.value));
                });
            }
        } else if (id === 'trend') {
            html += '<div class="gm-detail-head">📊 日利·资产走势</div>';
            var dd = gmDailyToday();
            if (!dd) html += '<div style="color:#f2d38a">还没读到库存净值：刷新游戏页后开始记录今日盈亏。</div>';
            else {
                var up = dd.delta >= 0, col = up ? '#ff5c5c' : '#2ee68c';
                html += '<div style="text-align:center;margin:6px 0"><div style="color:rgba(205,216,255,.62);font-size:11px">今日新' + (up ? '赚' : '亏') + '（净值日变化）</div>'
                    + '<div style="font-size:20px;font-weight:800;color:' + col + '">' + (up ? '+' : '') + collFmt(dd.delta) + '</div>'
                    + '<div style="color:rgba(205,216,255,.62);font-size:11px">' + (up ? '+' : '') + dd.pct.toFixed(2) + '% · 净值 '
                    + collFmt(dd.rec.start) + ' → ' + collFmt(dd.rec.last) + '（' + dd.rec.basis + (dd.rec.unpriced ? '，' + dd.rec.unpriced + ' 种无价未计' : '') + '）</div></div>';
                if (!dd.rec.startFromPrev) html += '<div style="color:#f2d38a;font-size:11px">今日基准为首次记录时净值（无昨日结算），明天起按昨日收盘算。</div>';
            }
            var dkeys = Object.keys(gmDaily.days).sort().reverse().slice(0, 8);
            dkeys.forEach(function (k) {
                var r = gmDaily.days[k], end = (r.end !== undefined ? r.end : r.last), dl = end - r.start;
                html += collRow(k + (k === gmDayKey() ? '（今日）' : ''), (dl >= 0 ? '+' : '') + collFmt(dl), dl >= 0 ? '#ff5c5c' : '#2ee68c');
            });
            if (collTrend.length >= 2) {
                var cur = collTrend[collTrend.length - 1].v;
                html += collRow('当前净值', collFmt(cur), '#ffe9a8');
            }
            html += '<div class="gm-sub" style="margin-top:6px">口径：库存+装备+金币按官方估值（按强化等级）计，跨天以昨日最后净值为基准结算，保存 60 天。顶栏「今日」药丸红涨绿跌。</div>';
        } else if (id === 'chest') {
            html += '<div style="font-weight:700;margin-bottom:6px">开箱记录</div>';
            html += collRow('累计开箱', collChest.total);
            html += collRow('产出估值(扣4%税)', collFmt(collChest.value), '#8df0a8');
            html += collRow('平均每箱', collChest.total ? collFmt(collChest.value / collChest.total) : '-');
            collChest.log.slice(0, 15).forEach(function (x) {
                html += collRow(new Date(x.t).toLocaleTimeString() + ' ' + gmCnName(x.name, '未知物品') + ' ×' + x.count, collFmt(x.value), '#8df0a8');
            });
            html += '<button id="coll-chest-reset" class="coll-chip" style="margin-top:8px">清空记录</button>';
        } else if (id === 'lifeprofit') {
            html += '<div style="font-weight:700;margin-bottom:6px">生活利润</div>';
            html += '<input id="coll-life-q" placeholder="按技能/行动名筛选（如 挤奶）" value="' + (window.__collLifeQ || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(30,40,84,.6);color:#eef2ff;border:1px solid rgba(170,190,255,.4);border-radius:8px;padding:5px 8px;font-size:12.5px;margin-bottom:8px">';
            var lq = (window.__collLifeQ || '').trim().toLowerCase();
            var lrows = collLifeProfitRows().filter(function (r) {
                return !lq || r.name.toLowerCase().indexOf(lq) > -1 || r.skill.toLowerCase().indexOf(lq) > -1;
            });
            if (!lrows.length) html += '<div style="color:#f2d38a">没算出行动数据：等市场价拉到、刷新游戏页后再看；或换个筛选词。</div>';
            lrows.slice(0, 25).forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:1px solid rgba(170,190,255,.18)"><div>' + r.name
                    + (r.skill ? ' <span style="color:rgba(205,216,255,.62);font-size:11px">' + r.skill + '</span>' : '') + '</div>'
                    + '<div style="color:rgba(205,216,255,.62);font-size:12px">时均 <b style="color:' + (r.perHour >= 0 ? '#8df0a8' : '#ff9d9d') + '">'
                    + collFmt(r.perHour) + '</b> · 单次 ' + collFmt(r.net) + ' · ' + r.sec.toFixed(0) + '秒/次'
                    + (r.priced ? '' : ' · 部分无价(估算)') + '</div></div>';
            });
            html += '<div style="color:rgba(205,216,255,.62);font-size:11px;margin-top:6px">按官方行动数据+市场价估算（产出扣4%税），未计茶/工具/效率加成，实际更高。</div>';
        } else if (id === 'offline') {
            html += '<div style="font-weight:700;margin-bottom:6px">离线统计</div>';
            if (!collOffline) html += '<div style="color:#f2d38a">暂无离线数据：关掉游戏10分钟以上再回来，这里显示离线增减。快照已在记录中。</div>';
            else {
                html += collRow('离线时长', collOffline.gapMin >= 60
                    ? (collOffline.gapMin / 60).toFixed(1) + ' 小时' : collOffline.gapMin.toFixed(0) + ' 分钟');
                html += collRow('获得估值(扣4%税)', '+' + collFmt(collOffline.income), '#8df0a8');
                html += collRow('消耗估值', '-' + collFmt(collOffline.cost), '#ff9d9d');
                html += collRow('净增', collFmt(collOffline.income - collOffline.cost), '#ffe9a8');
                collOffline.rows.forEach(function (r) {
                    html += collRow((r.count >= 0 ? '＋' : '－') + gmCnName(r.name, '未知物品') + ' ×' + Math.abs(r.count).toLocaleString(),
                        collFmt(r.value), r.value >= 0 ? '#8df0a8' : '#ff9d9d');
                });
            }
        } else if (id === 'chestexp') {
            html += '<div style="font-weight:700;margin-bottom:6px">开箱期望</div>';
            var cerows = collChestExpRows();
            if (!cerows.length) html += '<div style="color:#f2d38a">没读到箱子数据：刷新游戏页、等市场价拉到后再看。</div>';
            cerows.slice(0, 30).forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:1px solid rgba(170,190,255,.18)"><div>' + r.name + '</div>'
                    + '<div style="color:rgba(205,216,255,.62);font-size:12px">'
                    + (r.hasDrops
                        ? '期望 <b style="color:#f2d38a">' + collFmt(r.ev) + '</b>' + (r.priced ? '' : '(部分无价)')
                          + ' · 市价卖单 ' + (r.ask ? collFmt(r.ask) : '无')
                          + (r.diff !== null ? ' · 差 <b style="color:' + (r.diff >= 0 ? '#8df0a8' : '#ff9d9d') + '">'
                              + (r.diff >= 0 ? '+' : '') + collFmt(r.diff) + '</b>' : '')
                        : '官方数据未公开掉落表，仅市价：卖单 ' + (r.ask ? collFmt(r.ask) : '无')
                          + ' / 买单 ' + (r.bid ? collFmt(r.bid) : '无'))
                    + '</div></div>';
            });
            html += '<div style="color:rgba(205,216,255,.62);font-size:11px;margin-top:6px">期望按官方掉落表×市场价估算（扣4%税），未计钥匙成本与开箱加成；差为正不等于稳赚，方差很大。</div>';
        } else if (id === 'labyrinth') {
            html += '<div style="font-weight:700;margin-bottom:6px">迷宫/怪物数据</div>';
            html += '<input id="coll-mon-q" placeholder="搜怪物名" value="' + (window.__collMonQ || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(30,40,84,.6);color:#eef2ff;border:1px solid rgba(170,190,255,.4);border-radius:8px;padding:5px 8px;font-size:12.5px;margin-bottom:8px">';
            var mq2 = (window.__collMonQ || '').trim().toLowerCase();
            var mrows = collMonsterRows().filter(function (r) {
                return !mq2 || r.name.toLowerCase().indexOf(mq2) > -1;
            });
            if (!mrows.length) html += '<div style="color:#f2d38a">没读到怪物数据：刷新游戏页后再看；或换个搜索词。</div>';
            mrows.slice(0, 25).forEach(function (r) {
                html += '<div style="padding:4px 0;border-bottom:1px solid rgba(170,190,255,.18)"><div>' + r.name
                    + (r.level !== undefined ? ' <span style="color:#f2d38a;font-size:12px">等级' + r.level + '</span>' : '')
                    + (r.hp !== undefined ? ' <span style="color:rgba(205,216,255,.62);font-size:12px">血量 ' + collFmt(r.hp) + '</span>' : '') + '</div>'
                    + '<div style="color:rgba(205,216,255,.62);font-size:12px">'
                    + (r.hasDrops ? '单杀掉落期望 <b style="color:#8df0a8">' + collFmt(r.ev) + '</b>' + (r.priced ? '' : '(部分无价)')
                        + (r.dropNames ? '<br>' + r.dropNames : '')
                        : '官方数据未公开掉落表')
                    + '</div></div>';
            });
            html += '<div style="color:rgba(205,216,255,.62);font-size:11px;margin-top:6px">胜率取决于你的装备/技能/食物，官方数据算不出可靠胜率，这里给怪物属性与掉落期望作参考（估算口径：掉率×数量×买单价扣4%税）。</div>';
        } else if (id === 'model') {
            html += '<div class="gm-detail-head">👑 官方模型</div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">官方套图矢量放大+光晕舞台呈现：战斗卡、战斗区域列表、区域详情弹窗三处，BOSS 金色微光，攻击时有动作。GM v' + GM_VERSION + '</div>';
            html += collRow('状态', collOn.model ? '已开启' : '已关闭（回主页打开开关）', collOn.model ? '#8df0a8' : '#ff9d9d');
            html += collRow('区域呈现', (gmModel.zoneCount || 0) + ' 处（当前页列表/弹窗）',
                (gmModel.zoneCount || 0) > 0 ? '#8df0a8' : '#f2d38a');
            html += '<div class="gm-sub" style="margin-top:8px">在战斗区域页打开本页看计数：大于 0 说明区域官方模型已呈现；为 0 截图发我排查。</div>';
        } else if (id === 'hit') {
            html += '<div class="gm-detail-head">🎯 HIT连线</div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">独立常开（默认开），不依赖战斗美化/战斗动画。攻击我方蓝线、暴击金线、敌方打我红线、治疗绿线，粗线+辉光+命中爆闪。GM v' + GM_VERSION + '</div>';
            html += collRow('状态', collOn.hit ? '已开启（进战斗自动画线）' : '已关闭（回主页打开开关）', collOn.hit ? '#8df0a8' : '#ff9d9d');
            html += '<button id="coll-hit-preview" class="coll-chip" style="margin-top:10px">▶ 预览连线</button>';
        } else if (id === 'beauty') {
            html += '<div class="gm-detail-head">✨ 战斗美化</div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">HIT 连线（我方蓝/暴击金/敌方红/治疗绿，线宽随伤害，命中才爆粒子+数字）、技能播报带施法者「谁 · 技能」、受击变色震动、血条延迟、死亡倒下、未命中/状态飘字。进战斗自动生效。</div>';
            html += gmOfficialStrip();
            html += collRow('状态', collOn.beauty ? '已开启' : '已关闭（回主页打开开关）', collOn.beauty ? '#8df0a8' : '#ff9d9d');
            html += '<button id="coll-beauty-preview" class="coll-chip" style="margin-top:10px">▶ 预览特效</button>';
        } else if (id === 'stage') {
            html += '<div class="gm-detail-head">🎭 战斗动画</div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">真实单位卡片直接动起来：攻击冲刺+HIT 连线命中、受击闪红后退、暴击震动、血条延迟、死亡倒下、待机微浮、技能播报带施法者；没有覆盖层。</div>';
            html += gmOfficialStrip();
            html += collRow('状态', collOn.stage ? '已开启（进战斗卡片自动动起来）' : '已关闭（回主页打开开关）', collOn.stage ? '#8df0a8' : '#ff9d9d');
            html += '<button id="coll-stage-preview" class="coll-chip" style="margin-top:10px">▶ 预览动画</button>';
        } else if (id === 'dps') {
            var dsec = Math.max((Date.now() - gmDps.start) / 1000, 1);
            html += '<div class="gm-detail-head">⚔️ 战斗统计</div>';
            html += collRow('统计时长', (dsec / 60).toFixed(1) + ' 分钟 · ' + gmDps.battles + ' 场');
            html += collRow('总输出', collFmt(gmDps.dealt), '#8df0a8');
            html += collRow('DPS（每秒输出）', collFmt(gmDps.dealt / dsec), '#8df0a8');
            html += collRow('总承伤', collFmt(gmDps.taken), '#ff9d9d');
            html += collRow('总治疗', collFmt(gmDps.healed));
            html += collRow('击杀', gmDps.kills);
            html += '<button id="coll-dps-reset" class="coll-chip" style="margin-top:8px">重置统计</button>';
        } else if (id === 'gearscore') {
            var gs = gmGearScoreRows();
            html += '<div class="gm-detail-head">🛡️ 装备评分</div>';
            if (!gs.rows.length) html += '<div style="color:#f2d38a">还没读到已穿装备：刷新游戏页后看。</div>';
            else {
                html += collRow('总评分', collFmt(gs.total), '#ffe9a8');
                gs.rows.forEach(function (r) {
                    html += collRow(gmCnName(r.name, '未知装备') + (r.enh ? ' +' + r.enh : ''), collFmt(r.score));
                });
                html += '<div class="gm-sub" style="margin-top:6px">评分=装备战斗属性绝对值之和×(1+0.1×强化等级)，自研口径，仅供横向对比。</div>';
            }
        } else if (id === 'marketavg') {
            html += '<div class="gm-detail-head">🏷️ 市场均价</div>';
            html += '<input id="coll-mkt-q" placeholder="搜物品名（如 牛奶）" value="' + (window.__collMktQ || '') + '" '
                + 'style="width:100%;box-sizing:border-box;background:rgba(255,255,255,.08);color:#fff;border:.5px solid rgba(255,255,255,.2);border-radius:10px;padding:6px 9px;font-size:12.5px;margin-bottom:8px">';
            var mq3 = (window.__collMktQ || '').trim().toLowerCase();
            var mktRows = [];
            try {
                var mm = (marketData && marketData.market) || {};
                Object.keys(mm).forEach(function (name) {
                    var cn = gmCnName(name, name);
                    if (mq3 && cn.toLowerCase().indexOf(mq3) < 0 && name.toLowerCase().indexOf(mq3) < 0) return;
                    var e = mm[name] || {};
                    if (!(e.bid > 0) && !(e.ask > 0)) return;
                    mktRows.push({ name: cn, bid: e.bid, ask: e.ask });
                });
            } catch (e) {}
            mktRows.sort(function (a, b) { return (b.ask || 0) - (a.ask || 0); });
            if (!mktRows.length) html += '<div style="color:#f2d38a">没读到市场价或无匹配：等市场价拉到、换个词。</div>';
            mktRows.slice(0, 25).forEach(function (r) {
                var avg = (r.bid > 0 && r.ask > 0) ? (r.bid + r.ask) / 2 : (r.ask || r.bid);
                html += collRow(r.name, '买 ' + (r.bid > 0 ? collFmt(r.bid) : '-') + ' · 卖 ' + (r.ask > 0 ? collFmt(r.ask) : '-') + ' · 均 ' + collFmt(avg));
            });
            html += '<div class="gm-sub" style="margin-top:6px">均价=(最高买单+最低卖单)/2，官方市场数据。</div>';
        } else if (['actiontime','invtools','consumtips','iconbadge','markettools','skillbook','enhancesim','equipcheck','dpsgraph','links','idlenotify','tasks','battlebuffs','guildcredit','leaderboard','planning','production','shortcuts','displayopts'].indexOf(id) > -1) {
            html += gmToolsDetail(id);
        } else if (id === 'skillring') {
            html += '<div class="gm-detail-head">⭕ 技能进度圈</div>';
            html += '<div class="gm-sub" style="margin-bottom:8px">左侧技能栏折叠时，每个生活技能图标旁显示小圆圈进度+百分比，不用展开看；展开时官方已显示百分比，小圆圈自动隐藏。战斗技能分类多，不加。GM v' + GM_VERSION + '</div>';
            html += collRow('状态', collOn.skillring ? '已开启' : '已关闭（回主页打开开关）', collOn.skillring ? '#8df0a8' : '#ff9d9d');
            html += collRow('已挂小圆圈', (gmRing.count || 0) + ' 个（折叠状态下）', (gmRing.count || 0) > 0 ? '#8df0a8' : '#f2d38a');
            html += collRow('经验数据来源', gmRing.src || '无');
            GM_LIFE_SKILLS.forEach(function (d) {
                var inf = gmSkillPct(d[0]);
                html += collRow(d[1], inf ? ('等级' + inf.level + ' · ' + inf.pct.toFixed(2) + '%') : '暂无数据', inf ? null : '#f2d38a');
            });
            html += '<div class="gm-sub" style="margin-top:8px">折叠侧栏后打开本页看计数：大于 0 说明已挂上；为 0 截图发我排查。百分比按官方经验表计算，获得经验后自动更新。</div>';
        }
        return html;
    }
    function collRenderInner() {
        if (collPanel) collPanel.className = 'gm-panel' + (collView === 'modules' ? '' : ' gm-detail-mode');
        var html = '';
        if (collView === 'modules') {
            html += '<div class="gm-title">GM <span style="font-size:11px;color:#8df0a8;font-weight:700">v' + GM_VERSION + '</span></div>';
            COLL_GROUPS.forEach(function (g) {
                html += '<div class="gm-group-name">' + g.name + '</div>';
                g.ids.forEach(function (id) {
                    var m = null;
                    COLL_MODULES.forEach(function (x) { if (x.id === id) m = x; });
                    if (!m) return;
                    var on = !!collOn[id];
                    var canOpen = false; /* 面板只留开关，内容原位注入 */
                    html += '<div class="gm-row' + (on ? '' : ' gm-off') + '">'
                        + '<span class="gm-icon"' + (canOpen ? ' data-coll-view="' + id + '"' : '') + '>'
                        + (COLL_ICONS[id] || '•') + '</span>'
                        + '<span class="gm-row-main"' + (canOpen ? ' data-coll-view="' + id + '"' : '') + '>'
                        + '<span class="gm-card-name">' + m.name + '</span>'
                        + '<span class="gm-card-desc">' + m.desc + '</span></span>'
                        + '<button data-coll-toggle="' + id + '" class="gm-switch' + (on ? ' gm-switch-on' : '') + '" aria-label="开关"><span></span></button>'
                        + '</div>';
                });
            });
            html += '<div class="gm-sub" style="margin-top:8px">内容原位注入对应游戏页面（市场/仓库/战斗/任务等），这里只留开关；关掉的模块不运行。</div>';
        } else {
            html += gmModuleHtml(collView);
        }
        collBody.innerHTML = html;
        collBody.querySelectorAll('[data-coll-toggle]').forEach(function (b) {
            b.onclick = function () {
                var id = b.getAttribute('data-coll-toggle');
                collOn[id] = !collOn[id];
                collSave(); collApplyVisibility(); collApplyHit(id === 'hit' && collOn.hit); collApplyModel(); gmRingApply(); collApplyBeauty(id === 'beauty' && collOn.beauty); collApplyStage(id === 'stage' && collOn.stage); gmBadgeApply(); try{gmInplaceApply();}catch(e){} collRender();
            };
        });
        collBody.querySelectorAll('[data-coll-view]').forEach(function (b) {
            b.onclick = function () { collView = b.getAttribute('data-coll-view'); collRender(); };
        });
        var lqEl = document.getElementById('coll-life-q');
        if (lqEl) lqEl.oninput = function () { window.__collLifeQ = lqEl.value; collRender();
            var nq2 = document.getElementById('coll-life-q'); if (nq2) { nq2.focus(); nq2.setSelectionRange(nq2.value.length, nq2.value.length); } };
        var monEl = document.getElementById('coll-mon-q');
        if (monEl) monEl.oninput = function () { window.__collMonQ = monEl.value; collRender();
            var nq3 = document.getElementById('coll-mon-q'); if (nq3) { nq3.focus(); nq3.setSelectionRange(nq3.value.length, nq3.value.length); } };
        var mktEl = document.getElementById('coll-mkt-q');
        if (mktEl) mktEl.oninput = function () { window.__collMktQ = mktEl.value; collRender();
            var nq4 = document.getElementById('coll-mkt-q'); if (nq4) { nq4.focus(); nq4.setSelectionRange(nq4.value.length, nq4.value.length); } };
        var dpsReset = document.getElementById('coll-dps-reset');
        if (dpsReset) dpsReset.onclick = function () {
            gmDps = { start: Date.now(), dealt: 0, taken: 0, healed: 0, kills: 0, battles: 0, mHP: gmDps.mHP, pHP: gmDps.pHP };
            collRender();
        };
        var cr = document.getElementById('coll-chest-reset');
        if (cr) cr.onclick = function () { collChest = { total: 0, value: 0, log: [] }; collSaveBatch2(); collRender(); };
        var hp2 = document.getElementById('coll-hit-preview');
        if (hp2) hp2.onclick = function () { if (collOn.hit) gmBeautyPreview(); };
        var bp = document.getElementById('coll-beauty-preview');
        if (bp) bp.onclick = function () { if (collOn.beauty) gmBeautyPreview(); };
        var sp = document.getElementById('coll-stage-preview');
        if (sp) sp.onclick = function () { if (collOn.stage) gmStagePreview(); };

        collBody.querySelectorAll('[data-gm-sort]').forEach(function (b) {
            b.onclick = function () { window.__gmInvSort = b.getAttribute('data-gm-sort'); collRender(); };
        });
        var gmMq = document.getElementById('gm-mkt-q');
        if (gmMq) gmMq.oninput = function () { window.__gmMktQ = gmMq.value; collRender();
            var nq5 = document.getElementById('gm-mkt-q'); if (nq5) { nq5.focus(); nq5.setSelectionRange(nq5.value.length, nq5.value.length); } };
        var gmFp = document.getElementById('gm-fill-p');
        if (gmFp) gmFp.oninput = function () { window.__gmFillP = gmFp.value; collRender();
            var nq6 = document.getElementById('gm-fill-p'); if (nq6) { nq6.focus(); } };
        var gmNr = document.getElementById('gm-notify-req');
        if (gmNr) gmNr.onclick = function () {
            if (window.Notification && Notification.requestPermission) Notification.requestPermission();
        };
        var gmCv = document.getElementById('gm-dps-canvas');
        if (gmCv && gmCv.getContext) {
            var ctx = gmCv.getContext('2d'), hist = gmDps.hist;
            ctx.clearRect(0, 0, 520, 220);
            if (hist.length > 1) {
                var mx = Math.max.apply(null, hist.map(function (x) { return x.v; }).concat([1]));
                ctx.beginPath();
                hist.forEach(function (pt, i) {
                    var x = 10 + i * 500 / (hist.length - 1), y = 205 - pt.v / mx * 185;
                    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
                });
                ctx.strokeStyle = '#30d158'; ctx.lineWidth = 3; ctx.stroke();
                ctx.lineTo(510, 210); ctx.lineTo(10, 210); ctx.closePath();
                ctx.fillStyle = 'rgba(48,209,88,.22)'; ctx.fill();
            } else {
                ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = '24px sans-serif';
                ctx.fillText('进战斗后开始采样', 150, 115);
            }
        }
        var resetBtn = document.getElementById('coll-profit-reset');
        if (resetBtn) resetBtn.onclick = function () {
            collProfit = { start: Date.now(), income: 0, cost: 0, rows: {} };
            collSaveProfit(); collRender();
        };
    }
    function collApplyVisibility() {
        var map = { loot: '.Button_battlePlayerLoot__custom', food: '.Button_battlePlayerFood__custom',
                    levelup: '.Button_battleLevelUp__custom' };
        Object.keys(map).forEach(function (id) {
            document.querySelectorAll(map[id]).forEach(function (el) {
                el.style.display = collOn[id] ? 'flex' : 'none';
            });
        });
    }

    /* ===== 原位注入层：面板版模块改为注入游戏对应页面，面板只留开关 ===== */
    /* 锚点/插入方式对照 MWITools 源码（mwi.js）：
       仓库总结 #script_inventory_summary 在 Inventory_items beforebegin、日利在总资产行内；
       市场筛选 #script_filters 在 MarketplacePanel_itemFilterContainer afterend；
       生产摘要在 SkillActionDetail 面板内；任务工具栏在 TasksPanel_taskList 前；
       Buff 条在战斗单位下；设置类在 SettingsPanel 内。 */
    var GM_INPLACE = {
        worth:{sels:['div[class*="Inventory_items"]','[class*="Inventory_inventory"]'],pos:'before',open:1},
        trend:{sels:['div[class*="Inventory_items"]','[class*="Inventory_inventory"]'],pos:'before',open:1},
        invtools:{sels:['div[class*="Inventory_items"]','[class*="Inventory_inventory"]'],pos:'before',open:0},
        gearscore:{sels:['div[class*="Inventory_items"]','[class*="Inventory_inventory"]'],pos:'before',open:0},
        marketavg:{sels:['[class*="MarketplacePanel_itemFilterContainer"]','[class*="MarketplacePanel_header"]'],pos:'after',open:1},
        markettools:{sels:['[class*="MarketplacePanel_itemFilterContainer"]','[class*="MarketplacePanel_header"]'],pos:'after',open:0},
        planning:{sels:['[class*="MarketplacePanel_itemFilterContainer"]','[class*="MarketplacePanel_header"]'],pos:'after',open:0},
        chestexp:{sels:['[class*="MarketplacePanel_itemFilterContainer"]','[class*="MarketplacePanel_header"]'],pos:'after',open:0},
        lifeprofit:{sels:['div[class*="SkillActionDetail_skillActionDetail"]','div[class*="SkillActionDetail_regularComponent"]'],pos:'append',open:0},
        production:{sels:['div[class*="SkillActionDetail_skillActionDetail"]','div[class*="SkillActionDetail_regularComponent"]'],pos:'append',open:1},
        actiontime:{sels:['div[class*="SkillActionDetail_skillActionDetail"]','div[class*="SkillActionDetail_regularComponent"]'],pos:'append',open:1},
        skillbook:{sels:['div[class*="SkillActionDetail_skillActionDetail"]','[class*="AbilitiesPanel_"]'],pos:'append',open:0},
        enhancesim:{sels:['[class*="EnhancingPanel_"]','div[class*="SkillActionDetail_skillActionDetail"]'],pos:'append',open:0},
        profit:{sels:['[class*="BattlePanel_battlePanel"]','[class*="CombatPanel_combatPanel"]'],pos:'append',open:0},
        dps:{sels:['[class*="BattlePanel_battlePanel"]','[class*="CombatPanel_combatPanel"]'],pos:'append',open:0},
        dpsgraph:{sels:['[class*="BattlePanel_battlePanel"]','[class*="CombatPanel_combatPanel"]'],pos:'append',open:0},
        battlebuffs:{sels:['[class*="BattlePanel_battlePanel"]','[class*="CombatPanel_combatPanel"]'],pos:'append',open:0},
        tasks:{sels:['[class*="TasksPanel_taskList"]','[class*="TasksPanel_"]'],pos:'before',open:1},
        guildcredit:{sels:['[class*="GuildPanel_exchangeModalContent"]','[class*="GuildPanel_"]'],pos:'append',open:0},
        leaderboard:{sels:['[class*="LeaderboardPanel_leaderboardTable"]','[class*="LeaderboardPanel_"]'],pos:'before',open:0},
        equipcheck:{sels:['div[class*="Header_actionInfo"]','[class*="Header_currentAction"]'],pos:'after',open:0},
        labyrinth:{sels:['[class*="LabyrinthPanel_"]','[class*="CombatPanel_combatPanel"]'],pos:'append',open:0},
        links:{sels:['[class*="SettingsPanel_settingsPanel"]','[class*="SettingsPanel_"]'],pos:'append',open:0},
        shortcuts:{sels:['[class*="SettingsPanel_settingsPanel"]','[class*="SettingsPanel_"]'],pos:'append',open:0},
        displayopts:{sels:['[class*="SettingsPanel_settingsPanel"]','[class*="SettingsPanel_"]'],pos:'append',open:0},
        idlenotify:{sels:['[class*="SettingsPanel_settingsPanel"]','[class*="SettingsPanel_"]'],pos:'append',open:0}
    };
    var GM_INPLACE_ORDER = Object.keys(GM_INPLACE);
    var gmInplaceCards = {};
    function gmInplaceAnchor(id){
        var sels = (GM_INPLACE[id] && GM_INPLACE[id].sels) || [];
        for (var i=0;i<sels.length;i++){
            var els=document.querySelectorAll(sels[i]);
            for (var j=0;j<els.length;j++){
                var el=els[j];
                if (el.closest && el.closest('.gm-panel,.gm-inplace')) continue;
                var r=el.getBoundingClientRect();
                if (r.width>80 && r.height>10) return el;
            }
        }
        return null;
    }
    function gmInplaceBind(card){
        card.querySelectorAll('[data-gm-sort]').forEach(function(b){
            b.onclick=function(){ window.__gmInvSort=b.getAttribute('data-gm-sort'); gmInplaceApply(true); };
        });
        var bind=function(id,key,focus){
            var el=card.querySelector('#'+id); if(!el) return;
            el.oninput=function(){ window[key]=el.value; gmInplaceApply(true);
                var n=card.querySelector('#'+id); if(n&&focus){n.focus(); try{n.setSelectionRange(n.value.length,n.value.length);}catch(e){}} };
        };
        bind('coll-life-q','__collLifeQ',1); bind('coll-mon-q','__collMonQ',1);
        bind('coll-mkt-q','__collMktQ',1); bind('gm-mkt-q','__gmMktQ',1); bind('gm-fill-p','__gmFillP',0);
        var q=function(sel,fn){ var el=card.querySelector(sel); if(el) el.onclick=fn; };
        q('#coll-profit-reset',function(){ collProfit={start:Date.now(),income:0,cost:0,rows:{}}; collSaveProfit(); gmInplaceApply(true); });
        q('#coll-chest-reset',function(){ collChest={total:0,value:0,log:[]}; collSaveBatch2(); gmInplaceApply(true); });
        q('#coll-dps-reset',function(){ gmDps={start:Date.now(),dealt:0,taken:0,healed:0,kills:0,battles:0,mHP:gmDps.mHP,pHP:gmDps.pHP,hist:[]}; gmInplaceApply(true); });
        q('#gm-notify-req',function(){ if(window.Notification&&Notification.requestPermission) Notification.requestPermission(); });
        var cv=card.querySelector('#gm-dps-canvas');
        if(cv&&cv.getContext){ try{
            var ctx=cv.getContext('2d'), hist=gmDps.hist||[];
            ctx.clearRect(0,0,520,220);
            if(hist.length>1){
                var mx=Math.max.apply(null,hist.map(function(x){return x.v;}).concat([1]));
                ctx.beginPath();
                hist.forEach(function(pt,i){ var x=10+i*500/(hist.length-1), y=205-pt.v/mx*185;
                    if(i===0)ctx.moveTo(x,y); else ctx.lineTo(x,y); });
                ctx.strokeStyle='#30d158'; ctx.lineWidth=3; ctx.stroke();
                ctx.lineTo(510,210); ctx.lineTo(10,210); ctx.closePath();
                ctx.fillStyle='rgba(48,209,88,.22)'; ctx.fill();
            } else { ctx.fillStyle='rgba(255,255,255,.6)'; ctx.font='24px sans-serif'; ctx.fillText('进战斗后开始采样',150,115); }
        }catch(e){} }
    }
    /* 逐模块原位卡：按 MWITools 锚点/插入方式摆放，幂等不重插防乱跳 */
    var gmInplaceOpen={};
    function gmInplaceApply(force){
        try{ gmDailyPill(); }catch(e){}
        document.querySelectorAll('.gm-inplace-wrap').forEach(function(c){ c.remove(); });
        /* beforebegin 同锚点逆序插入保持定义顺序 */
        var ids=GM_INPLACE_ORDER.slice();
        ids.forEach(function(id){
            var cfg=GM_INPLACE[id];
            var card=document.getElementById('gm-inplace-'+id);
            if(!collOn[id]){ if(card) card.remove(); return; }
            var anchor=gmInplaceAnchor(id);
            if(!anchor){ if(card) card.remove(); return; }
            if(!card){
                card=document.createElement('div');
                card.id='gm-inplace-'+id;
                card.className='gm-inplace';
                var m=null; COLL_MODULES.forEach(function(x){ if(x.id===id) m=x; });
                if(gmInplaceOpen[id]===undefined) gmInplaceOpen[id]=!!cfg.open;
                card.innerHTML='<div class="gm-inplace-head">'+(COLL_ICONS[id]||'•')+' '+(m?m.name:id)
                    +'<span class="gm-inplace-fold">'+(gmInplaceOpen[id]?'收起':'展开')+'</span></div>'
                    +'<div class="gm-inplace-body" style="display:'+(gmInplaceOpen[id]?'block':'none')+'"></div>';
                card._gmHtml='';
                card.querySelector('.gm-inplace-head').onclick=function(ev){
                    if(ev.target.closest('input,button,select,a')) return;
                    gmInplaceOpen[id]=!gmInplaceOpen[id];
                    card.querySelector('.gm-inplace-body').style.display=gmInplaceOpen[id]?'block':'none';
                    card.querySelector('.gm-inplace-fold').textContent=gmInplaceOpen[id]?'收起':'展开';
                    if(gmInplaceOpen[id]) gmInplaceApply(true);
                };
            }
            /* 只在位置不对时移动一次 */
            var placed=false;
            if(cfg.pos==='before'){ var ns=card.nextSibling;
                placed = card.parentNode===anchor.parentNode && (ns===anchor || (ns && ns.classList && ns.classList.contains('gm-inplace') && GM_INPLACE_ORDER.indexOf(ns.id.replace('gm-inplace-',''))>GM_INPLACE_ORDER.indexOf(id))); }
            else if(cfg.pos==='after'){ var ps=card.previousSibling;
                placed = card.parentNode===anchor.parentNode && (ps===anchor || (ps && ps.classList && ps.classList.contains('gm-inplace') && GM_INPLACE_ORDER.indexOf(ps.id.replace('gm-inplace-',''))<GM_INPLACE_ORDER.indexOf(id))); }
            else placed = card.parentNode===anchor;
            if(!placed){
                if(cfg.pos==='before' && anchor.parentNode) anchor.parentNode.insertBefore(card,anchor);
                else if(cfg.pos==='after' && anchor.parentNode){
                    var ref=anchor, sib=anchor.nextSibling;
                    while(sib && sib.classList && sib.classList.contains('gm-inplace') && GM_INPLACE_ORDER.indexOf(sib.id.replace('gm-inplace-',''))<GM_INPLACE_ORDER.indexOf(id)){ ref=sib; sib=sib.nextSibling; }
                    anchor.parentNode.insertBefore(card,ref.nextSibling);
                }
                else anchor.appendChild(card);
            }
            if(!gmInplaceOpen[id] && !force) return;
            if(card.contains(document.activeElement) && document.activeElement.tagName==='INPUT' && !force) return;
            try{
                var html=gmModuleHtml(id).replace(/<div class="gm-detail-head">[\s\S]*?<\/div>/,'').replace(/<div style="font-weight:700;margin-bottom:6px">[^<]*<\/div>/,'');
                if(!html || html.replace(/<[^>]+>/g,'').trim().length<4) html='<div style="color:#f2d38a;padding:4px 0">数据加载中…几秒后自动刷新</div>';
                if(html!==card._gmHtml){ card.querySelector('.gm-inplace-body').innerHTML=html; card._gmHtml=html; gmInplaceBind(card); }
            }catch(e){}
        });
    }
    var gmInplaceTimer=null;
    function gmInplaceStart(){
        if(gmInplaceTimer) return;
        gmInplaceTimer=setInterval(function(){ try{gmInplaceApply();}catch(e){} },4000);
        try{
            var obsT=null;
            var obs=new MutationObserver(function(muts){
                var relevant=muts.some(function(mu){ return !(mu.target.closest && mu.target.closest('.gm-inplace,.gm-panel')); });
                if(!relevant || obsT) return;
                obsT=setTimeout(function(){ obsT=null; try{gmInplaceApply();}catch(e){} },1500);
            });
            obs.observe(document.body,{childList:true,subtree:true});
        }catch(e){}
        gmInplaceApply();
    }
    function initCollectionUI() {
        var build = function () {
            if (!document.body) { setTimeout(build, 300); return; }
            if (document.getElementById('mwi-collection-btn')) return;
            var style = document.createElement('style');
            style.textContent = [
                /* 苹果透明玻璃：半透明磨砂+细描边+克制阴影 */
                '@keyframes gmPanelIn{0%{opacity:0;transform:translateY(8px) scale(.98)}100%{opacity:1;transform:none}}',
                '.gm-btn{position:fixed;right:10px;top:64px;z-index:99999;cursor:pointer;width:26px;height:26px;',
                'border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:9.5px;font-weight:600;',
                'color:#fff;letter-spacing:.3px;background:rgba(58,58,64,.55);',
                'border:.5px solid rgba(255,255,255,.28);box-shadow:0 4px 16px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.25);',
                'backdrop-filter:blur(16px) saturate(1.6);-webkit-backdrop-filter:blur(16px) saturate(1.6);',
                'user-select:none;-webkit-user-select:none;touch-action:none;font-family:-apple-system,system-ui,sans-serif}',
                '.gm-btn:active{transform:scale(.92);background:rgba(90,90,98,.6)}',
                '.gm-panel{position:fixed;right:8px;top:104px;z-index:99999;width:80vw;max-width:300px;',
                'background:linear-gradient(165deg,rgba(52,52,58,.68),rgba(30,30,34,.66));',
                'animation:gmPanelIn .24s cubic-bezier(.2,.9,.3,1);',
                'color:#f5f5f7;border:.5px solid rgba(255,255,255,.2);border-radius:18px;',
                'padding:14px 14px 10px;font-size:12.5px;line-height:1.4;display:none;max-height:74vh;overflow:auto;',
                'box-shadow:0 16px 44px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.16);',
                'backdrop-filter:blur(26px) saturate(1.7);-webkit-backdrop-filter:blur(26px) saturate(1.7);',
                'font-family:-apple-system,system-ui,sans-serif;scrollbar-width:none}',
                '.gm-panel::-webkit-scrollbar{display:none}',
                '.gm-title{font-size:15px;font-weight:600;letter-spacing:.2px;text-align:left;padding:0 2px 10px;color:#fff;',
                'border-bottom:.5px solid rgba(255,255,255,.14)}',
                '.gm-sub{color:rgba(235,235,245,.6);font-size:10.5px}',
                '.gm-group-name{font-size:10.5px;font-weight:600;color:rgba(235,235,245,.55);margin:13px 2px 4px;letter-spacing:1.2px}',
                '.gm-row{display:flex;align-items:center;gap:9px;min-height:38px;padding:4px 2px;border-radius:10px;',
                'border-bottom:.5px solid rgba(255,255,255,.09);transition:background .15s}',
                '.gm-row:active{background:rgba(255,255,255,.09)}',
                '.gm-row.gm-off{opacity:.45}',
                '.gm-icon{width:27px;height:27px;flex:none;font-size:14px;display:flex;align-items:center;justify-content:center;cursor:pointer;',
                'border-radius:8px;background:rgba(255,255,255,.1);border:.5px solid rgba(255,255,255,.14)}',
                '.gm-row-main{flex:1;min-width:0;display:flex;flex-direction:column;cursor:pointer}',
                '.gm-card-name{font-size:13px;font-weight:500;line-height:1.3;color:#fff}',
                '.gm-card-desc{font-size:10px;color:rgba(235,235,245,.55);line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
                '.gm-switch{width:40px;height:24px;flex:none;border-radius:999px;border:none;cursor:pointer;padding:2px;',
                'background:rgba(120,120,128,.36);transition:background .22s;display:inline-flex;justify-content:flex-start}',
                '.gm-switch span{width:20px;height:20px;border-radius:50%;background:#fff;display:block;',
                'box-shadow:0 2px 6px rgba(0,0,0,.3);transition:transform .22s cubic-bezier(.2,.9,.3,1)}',
                '.gm-switch-on{background:#30d158}',
                '.gm-switch-on span{transform:translateX(16px)}',
                '.gm-detail-head{font-size:14px;font-weight:600;margin-bottom:8px;padding-bottom:7px;color:#fff;',
                'border-bottom:.5px solid rgba(255,255,255,.14)}',
                '.gm-panel.gm-detail-mode{width:80vw;max-width:300px;padding:13px 14px;font-size:12.5px;line-height:1.5}',
                '.gm-alert{position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top,0px) + 8px);',
                'z-index:100000;max-width:92vw;padding:7px 14px;border-radius:999px;font-size:11.5px;font-weight:600;color:#fff;',
                'background:rgba(44,44,48,.68);border:.5px solid rgba(255,255,255,.22);',
                'box-shadow:0 8px 24px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.2);',
                'backdrop-filter:blur(20px) saturate(1.6);-webkit-backdrop-filter:blur(20px) saturate(1.6);',
                'font-family:-apple-system,system-ui,sans-serif;text-align:left;line-height:1.4}',
                '.gm-inplace{display:block;grid-column:1/-1;flex:0 0 100%;margin:.25rem 0;padding:5px 8px;border:1px solid rgba(255,255,255,.12);border-radius:7px;background:rgba(0,0,0,.18);color:var(--color-text-primary,#f3f5f7);font-family:inherit;font-size:.875rem;line-height:1.35;text-align:left;box-sizing:border-box;max-width:100%}',
                '.gm-inplace-head{font-weight:600;font-size:.875rem;padding:2px 0;cursor:pointer}',
                '.gm-inplace-fold{float:right;font-weight:400;font-size:.78rem;color:var(--color-text-secondary,#aeb5c0)}',
                '.gm-inplace-body{max-height:170px;overflow-y:auto;font-size:.8125rem}',
                '.coll-chip{background:rgba(255,255,255,.14);color:#fff;border:.5px solid rgba(255,255,255,.22);',
                'border-radius:999px;padding:4px 13px;cursor:pointer;font-size:11.5px;font-weight:600}',
                '.coll-chip:active{background:rgba(255,255,255,.26)}',
                /* iPhone 17 Pro 402x874 适配 */
                '@media (max-width:430px){',
                '.gm-panel{right:8px;left:auto;width:min(86vw,320px);max-width:calc(100vw - 16px);top:calc(env(safe-area-inset-top,0px) + 96px);max-height:calc(100dvh - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px) - 120px);box-sizing:border-box}',
                '.gm-panel.gm-detail-mode{width:min(88vw,330px);max-width:calc(100vw - 16px)}',
                '.gm-panel table{display:block;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}',
                '.gm-panel img,.gm-panel canvas{max-width:100%}',
                '.gm-inplace{max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;word-break:break-word}',
                '.gm-inplace table{display:block;max-width:100%;overflow-x:auto}',
                '.gm-banner{max-width:calc(100vw - 24px)!important;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
                '.gm-alert{max-width:calc(100vw - 24px);box-sizing:border-box}',
                '.gm-skill-ring{max-width:100%}',
                '[class*="TabsComponent_tabsContainer"] .MuiTabs-scroller{overflow-x:auto!important;-webkit-overflow-scrolling:touch;scrollbar-width:none}',
                '[class*="TabsComponent_tabsContainer"] .MuiTabs-scroller::-webkit-scrollbar{display:none}',
                '[class*="TabsComponent_tabsContainer"] .MuiTabs-flexContainer{flex-wrap:nowrap!important;width:max-content;min-width:100%}',
                '[class*="TabsComponent_tabsContainer"] .MuiTab-root{flex:none!important;min-width:0!important;padding-left:10px!important;padding-right:10px!important}',
                '.bfxl{width:min(340px,calc(100vw - 16px))!important;max-width:calc(100vw - 16px)}',
                '.bfxl-scene{width:100%!important}',
                '}'
            ].join('');
            document.head.appendChild(style);
            var btn = document.createElement('div');
            btn.id = 'mwi-collection-btn';
            btn.textContent = 'GM';
            btn.className = 'gm-btn';
            try{ gmInplaceStart(); }catch(e){}
            collPanel = document.createElement('div');
            collPanel.className = 'gm-panel';
            collBody = document.createElement('div');
            collPanel.appendChild(collBody);
            /* GM 入口固定在昵称左边，小尺寸不挡按钮；找不到昵称兜底右上小按钮 */
            var gmPinBtn = function () {
                try {
                    var name = window.__gmCharName;
                    var target = null;
                    if (name) {
                        var els = document.querySelectorAll('div,span');
                        for (var i = 0; i < els.length; i++) {
                            var el = els[i];
                            if (el.children.length === 0 && el.textContent.trim() === name) {
                                var r = el.getBoundingClientRect();
                                if (r.top > 0 && r.top < 180 && r.width > 10 &&
                                    (!target || r.top < target.top - 4 || (Math.abs(r.top - target.top) <= 4 && r.left > target.left))) target = r;
                            }
                        }
                    }
                    if (target) {
                        btn.style.left = Math.max(4, target.left - 32) + 'px';
                        btn.style.top = Math.max(4, target.top + target.height / 2 - 13) + 'px';
                        btn.style.right = 'auto'; btn.style.bottom = 'auto';
                        collPanel.style.top = (target.bottom + 44) + 'px';
                        collPanel.style.right = '8px'; collPanel.style.left = 'auto'; collPanel.style.bottom = 'auto';
                    } else {
                        btn.style.left = 'auto'; btn.style.right = '10px';
                        btn.style.top = '64px'; btn.style.bottom = 'auto';
                        collPanel.style.top = '104px'; collPanel.style.right = '8px';
                        collPanel.style.left = 'auto'; collPanel.style.bottom = 'auto';
                    }
                } catch (e) {}
            };
            btn.addEventListener('click', function () {
                collPanel.style.display = collPanel.style.display === 'block' ? 'none' : 'block';
                if (collPanel.style.display === 'block') { collLastRender = Date.now(); collRender(); }
            });
            gmPinBtn();
            setInterval(gmPinBtn, 1500);
            document.body.appendChild(collPanel);
            document.body.appendChild(btn);
            collApplyVisibility(); collApplyHit(); collApplyBeauty(); collApplyStage(); collApplyModel(); gmRingApply();
            setInterval(collApplyVisibility, 1500);
            setInterval(collRenderThrottled, 2000);
            };
        build();
    }


    hookWS();
    initFloatingWindow();
    initCollectionUI();
    // 主逻辑就绪：接管提前监听，并重放启动前缓存的消息
    // （只重放最后一条 init + 最后一条 new_battle，避免重复统计）
    window.__edibleHandleMessage = handleMessage;
    try {
        var queued = window.__edibleEarlyQueue || [];
        window.__edibleEarlyQueue = [];
        var lastInit = null, lastBattle = null, lastAction = null;
        queued.forEach(function (m) {
            try {
                var t = JSON.parse(m).type;
                if (t === "init_character_data") lastInit = m;
                else if (t === "new_battle") lastBattle = m;
                else if (t === "action_completed") lastAction = m;
            } catch (e) {}
        });
        if (lastInit) handleMessage(lastInit);
        if (lastAction) handleMessage(lastAction);
        if (lastBattle) handleMessage(lastBattle);
        updateFloatingStatus();
    } catch (e) { console.error("重放缓存消息失败", e); }

    try {
        // 尝试从 API 获取数据
        marketData = await fetchMarketData();
        console.log(`从 ${Edible_Tools_Set.marketApiSource} API 获取到的数据 ${marketData}`)
    } catch (error) {
        console.error('从 API 获取数据失败，尝试从本地存储获取数据。', error);
        const edibleMarketDataStr = localStorage.getItem('Edible_Tools_marketAPI_json');
        if (edibleMarketDataStr) {
            marketData = JSON.parse(edibleMarketDataStr);
            console.log('从 Edible_Tools_marketAPI_json 获取到的数据:', marketData);
        } else {
            const mwiMarketDataStr = localStorage.getItem('MWITools_marketAPI_json');
            if (mwiMarketDataStr) {
                marketData = formatmwiToolsMarketData(JSON.parse(mwiMarketDataStr), item_hrid_to_name);
                console.log('从 MWITools_marketAPI_json 获取并格式化的数据:', marketData);
            } else {
                alert('无法获取市场数据');
            }
        }
    }

    function getSpecialItemPrice(itemName, priceType) {
        if (marketData?.market?.[itemName]) {
            const itemPrice = marketData.market[itemName][priceType];
            if (itemPrice !== undefined && itemPrice !== -1) {
                return itemPrice;
            } else if (specialItemPrices?.[itemName]) {
                const itemPrice = specialItemPrices[itemName][priceType];
                if (itemPrice !== undefined && itemPrice !== -1) {
                    return itemPrice;
                }
            }
        } else if (specialItemPrices?.[itemName]) {
            const itemPrice = specialItemPrices[itemName][priceType];
            if (itemPrice !== undefined && itemPrice !== -1) {
                return itemPrice;
            }
        }
        console.error(`未找到物品 ${itemName} 的 ${priceType} 价格信息`);
        return null;
    }

    function formatPrice(value,n = 1) {
        const isNegative = value < 0;
        value = Math.abs(value);
        if (value >= 1e13 / n) {
            return (isNegative ? '-' : '') + (value / 1e12).toFixed(1) + 'T';
        } else if (value >= 1e10 / n) {
            return (isNegative ? '-' : '') + (value / 1e9).toFixed(1) + 'B';
        } else if (value >= 1e7 / n) {
            return (isNegative ? '-' : '') + (value / 1e6).toFixed(1) + 'M';
        } else if (value >= 1e4 / n) {
            return (isNegative ? '-' : '') + (value / 1e3).toFixed(1) + 'K';
        } else {
            return (isNegative ? '-' : '') + value.toFixed(0);
        }
    }

    function formatSeconds(seconds) {
        seconds = Math.floor(seconds);
        if (seconds < 0) {
            return "0秒";
        }
        if (seconds < 3600) {
            let minutes = Math.floor(seconds / 60);
            let secs = seconds % 60;
            return `${minutes}分${secs}秒`;
        } else if (seconds < 86400) {
            let hours = Math.floor(seconds / 3600);
            let minutes = Math.floor((seconds % 3600) / 60);
            return `${hours}小时${minutes}分`;
        } else {
            let days = Math.floor(seconds / 86400);
            let hours = Math.floor((seconds % 86400) / 3600);
            return `${days}天${hours}小时`;
        }
    }

// 修改 hookWS 里的 hookedGet 函数，增加如下内容：
function hookWS() {
    if (window.__edibleEarlyHookInstalled) return; // 提前监听已装，避免重复处理
    const dataProperty = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
    const oriGet = dataProperty.get;

    dataProperty.get = hookedGet;
    Object.defineProperty(MessageEvent.prototype, "data", dataProperty);

    function hookedGet() {
        const socket = this.currentTarget;
        if (!(socket instanceof WebSocket)) {
            return oriGet.call(this);
        }
        if (socket.url.indexOf("api.milkywayidle.com/ws") <= -1 && socket.url.indexOf("api-test.milkywayidle.com/ws") <= -1 && socket.url.indexOf("api-test.milkywayidlecn.com/ws") <= -1 && socket.url.indexOf("api.milkywayidlecn.com/ws") <= -1) {
            return oriGet.call(this);
        }
        lastWs = socket;

        const message = oriGet.call(this);
        Object.defineProperty(this, "data", { value: message }); // Anti-loop

        return handleMessage(message);
    }
}


    function handleMessage(message) {
        try {
            let obj = JSON.parse(message);
            if (window.__mwiCollectionDispatch) window.__mwiCollectionDispatch(obj);
            if (obj && obj.type === "new_battle") {
                if (window.__edibleMsgCounts) window.__edibleMsgCounts.battle++;
                if (!window.__mwiCollOn || window.__mwiCollOn('loot') || window.__mwiCollOn('food') || window.__mwiCollOn('levelup')) processCombatConsumables(obj);
                try { gmLevelUpRefresh(); } catch (e) {}
                updateFloatingStatus();
            } else if (obj && obj.type === "init_character_data") {
                if (window.__edibleMsgCounts) window.__edibleMsgCounts.init++;
                now_battle_map = undefined;
                battleDifficultyTier = undefined;
                processCombatConsumablesRunCount = 0;
                needTestFood = true;
                if (!window.__mwiCollOn || window.__mwiCollOn('loot') || window.__mwiCollOn('food') || window.__mwiCollOn('levelup')) processCharacterData(obj);
                refreshItemIconUrl();
                addBattlePlayerLootButton();
                addBattlePlayerFoodButton();
                addBattlePlayerLevelUpButton();
                updateFloatingStatus();
            } else if (obj && obj.type === "action_completed" && obj.endCharacterAction) {
                const actionHrid = obj.endCharacterAction.actionHrid;
                if (actionHrid.startsWith("/actions/combat/")) {
                    now_battle_map = actionHrid;
                    battleDifficultyTier = obj.endCharacterAction.difficultyTier || 0;
                }
            }
        } catch (error) {
            console.error("Error processing message:", error);
        }
        return message;
    }


function processCharacterData(init_character_data) {
    const init_client_data = init_Client_Data;
    const hrid2name = item_hrid_to_name;

    const character = init_character_data.character;
    if (character) {
        currentPlayerID = character.id;
        currentPlayerName = character.name;
    }
    // 「升级」：抓自己的技能等级/总经验作基准
    try { setSkillBase(currentPlayerName, extractSkillData(init_character_data)); } catch (e) {}

    let formattedShopData = {};
    if (init_character_data?.characterActions[0]?.actionHrid?.startsWith("/actions/combat/")) {
        now_battle_map = init_character_data.characterActions[0].actionHrid
        battleDifficultyTier = init_character_data.characterActions[0].difficultyTier
    }
    // 处理商店数据
    for (let [key, details] of Object.entries(init_client_data.shopItemDetailMap)) {
        const { itemHrid, costs } = details;
        const itemName = hrid2name[itemHrid] || formatItemName(itemHrid.split('/').pop());

        costs.forEach(cost => {
            const costItemName = hrid2name[cost.itemHrid] || formatItemName(cost.itemHrid.split('/').pop());
            const costCount = cost.count;
            if (costItemName === "Coin") {
                if (itemName.endsWith("Charm")) {
                    (specialItemPrices[itemName] ??= {}).ask = costCount;
                    (specialItemPrices[itemName] ??= {}).bid = costCount;
                }
                return;
            }

            if (!formattedShopData[costItemName]) {
                formattedShopData[costItemName] = { items: {}, 最挣钱: '', BID单价: 0 };
            }

            // 计算每种代币购买每个物品的收益
            let bidValue = getSpecialItemPrice(itemName,"bid") || 0;
            let profit = bidValue / costCount;

            formattedShopData[costItemName].items[itemName] = {
                花费: costCount
            };
            // 更新最赚钱的物品信息
            if (profit > formattedShopData[costItemName].BID单价) {
                formattedShopData[costItemName].最挣钱 = itemName;
                formattedShopData[costItemName].BID单价 = profit;
                (specialItemPrices[costItemName] ??= {}).ask = profit;
                (specialItemPrices[costItemName] ??= {}).bid = profit;
            }
        });
    }

    // 处理迷宫商店数据
    const labyrinthShopItemDetailMap = init_client_data.labyrinthShopItemDetailMap || {};

    // 处理迷宫代币价格
    for (let [key, details] of Object.entries(labyrinthShopItemDetailMap)) {
        const { itemHrid, cost, outputCount } = details;
        const itemName = hrid2name[itemHrid] || formatItemName(itemHrid.split('/').pop());
        const costItemName = hrid2name[cost.itemHrid] || formatItemName(cost.itemHrid.split('/').pop());
        const costCount = cost.count;

        // 对于卷轴和披风类物品，进行特殊价格处理
        if (itemName.startsWith("Scroll Of")) {
            // 卷轴价格设置为100K
            (specialItemPrices[itemName] ??= {}).ask = 100000;
            (specialItemPrices[itemName] ??= {}).bid = 100000;
        } else if (itemName.endsWith("Cape")) {
            // 披风价格设置为保护石的价格
            if (Edible_Tools_Set.enableCloakPrice) {
                const protectionMirrorAskPrice = getSpecialItemPrice('Mirror Of Protection', 'ask') || 12000000;
                const protectionMirrorBidPrice = getSpecialItemPrice('Mirror Of Protection', 'bid') || 11500000;
                (specialItemPrices[itemName] ??= {}).ask = protectionMirrorAskPrice;
                (specialItemPrices[itemName] ??= {}).bid = protectionMirrorBidPrice;
            } else {
                // 如果设置了忽略披风价格，设置为1500个迷宫精华的价格
                const labyrinthEssenceAskPrice = getSpecialItemPrice('Labyrinth Essence', 'ask') || 1850;
                const labyrinthEssenceBidPrice = getSpecialItemPrice('Labyrinth Essence', 'bid') || 1800;
                const AskPrice = labyrinthEssenceAskPrice * 1500;
                const BidPrice = labyrinthEssenceBidPrice * 1500;
                (specialItemPrices[itemName] ??= {}).ask = AskPrice;
                (specialItemPrices[itemName] ??= {}).bid = BidPrice;
            }
        }

        if (!formattedShopData[costItemName]) {
            formattedShopData[costItemName] = { items: {}, 最挣钱: '', BID单价: 0 };
        }

        // 计算每种代币购买每个物品的收益
        let bidValue = getSpecialItemPrice(itemName,"bid") || 0;
        // 考虑outputCount，计算实际收益
        bidValue *= outputCount;
        let profit = bidValue / costCount;

        formattedShopData[costItemName].items[itemName] = {
            花费: costCount
        };
        // 更新最赚钱的物品信息
        if (profit > formattedShopData[costItemName].BID单价) {
            formattedShopData[costItemName].最挣钱 = itemName;
            formattedShopData[costItemName].BID单价 = profit;
            (specialItemPrices[costItemName] ??= {}).ask = profit;
            (specialItemPrices[costItemName] ??= {}).bid = profit;
        }
    }
    const mostProfitableItems = Object.values(formattedShopData).map(item => item.最挣钱).filter(Boolean);
    //console.log(mostProfitableItems)

    // 处理箱子掉落物数据
    const disableRareItemExpectPrice = !Edible_Tools_Set.enableRareItemExpectPrice;
    for (let iteration = 0; iteration < 4; iteration++) {
        for (let [key, items] of Object.entries(init_client_data.openableLootDropMap)) {
            const boxName = hrid2name[key] || formatItemName(key.split('/').pop());

            if (!formattedChestDropData[boxName]) {
                formattedChestDropData[boxName] = { item: {} };
            }
            let TotalAsk = 0;
            let TotalBid = 0;
            let awa = 0;
            items.forEach(item => {
                const { itemHrid, dropRate, minCount, maxCount } = item;
                if (disableRareItemExpectPrice && dropRate < 0.01) return;
                const itemName = hrid2name[itemHrid] || formatItemName(itemHrid.split('/').pop());
                const expectedYield = ((minCount + maxCount) / 2) * dropRate;
                let bidPrice = -1;
                let askPrice = -1;
                let priceColor = '';

                if (specialItemPrices[itemName] && specialItemPrices[itemName].ask) {
                    askPrice = parseFloat(specialItemPrices[itemName].ask);
                    bidPrice = parseFloat(specialItemPrices[itemName].bid);
                    priceColor = '';
                } else if (marketData?.market?.[itemName]) {
                    bidPrice = marketData.market[itemName].bid;
                    askPrice = marketData.market[itemName].ask;
                } else {
                    console.log(`${itemName} 的价格未找到`);
                }

                if (formattedChestDropData[boxName].item[itemName] && iteration === 0) {
                    // 如果物品已存在，更新期望掉落和相关价格
                    const existingItem = formattedChestDropData[boxName].item[itemName];
                    existingItem.期望掉落 += expectedYield;
                } else if (iteration === 0) {
                    formattedChestDropData[boxName].item[itemName] = {
                        期望掉落: expectedYield,
                    };
                }

                // 判断 itemName 是否在最挣钱物品列表中
                if (mostProfitableItems.includes(itemName)) {
                    priceColor = '#FFb3E6';
                } else if (askPrice === -1 && bidPrice === -1) {
                    priceColor = 'yellow';
                } else if (askPrice === -1) {
                    askPrice = bidPrice;
                    priceColor = '#D95961';
                } else if (bidPrice === -1) {
                    priceColor = '#2FC4A7';
                }

                const existingItem = formattedChestDropData[boxName].item[itemName];
                existingItem.出售单价 = askPrice;
                existingItem.收购单价 = bidPrice;
                existingItem.出售总价 = (existingItem.出售单价 * existingItem.期望掉落).toFixed(2);
                existingItem.收购总价 = (existingItem.收购单价 * existingItem.期望掉落).toFixed(2);
                existingItem.Color = priceColor;
                const taxFactor = Edible_Tools_Set.enableMarketTaxCalculation && !(itemName in specialItemPrices) ? 0.96 : 1;
                // 累计总价
                TotalAsk += (askPrice * expectedYield) * taxFactor;
                TotalBid += (bidPrice * expectedYield) * taxFactor;
            });

            formattedChestDropData[boxName] = {
                ...formattedChestDropData[boxName],
                期望产出Ask: TotalAsk.toFixed(2),
                期望产出Bid: TotalBid.toFixed(2),
            };

            if (!specialItemPrices[boxName]) {
                specialItemPrices[boxName] = {}
            }
            if (chestCosts[boxName]) {
                const { keyAsk, keyBid, entryAsk, entryBid } = chestCosts[boxName];
                specialItemPrices[boxName].ask = formattedChestDropData[boxName].期望产出Ask - keyBid;
                specialItemPrices[boxName].bid = formattedChestDropData[boxName].期望产出Bid - keyAsk;
            } else {
                specialItemPrices[boxName].ask = formattedChestDropData[boxName].期望产出Ask;
                specialItemPrices[boxName].bid = formattedChestDropData[boxName].期望产出Bid;
            }
        }

        //计算任务代币和任务水晶价格
        if (iteration === 0) {
            const taskShopItemDetailMap = init_client_data.taskShopItemDetailMap || {};
            let maxTaskTokenValue = 0;

            for (let [key, details] of Object.entries(taskShopItemDetailMap)) {
                const { itemHrid, cost } = details;
                const itemName = hrid2name[itemHrid] || formatItemName(itemHrid.split('/').pop());
                const costItemName = hrid2name[cost.itemHrid] || formatItemName(cost.itemHrid.split('/').pop());
                const costCount = cost.count;

                if (costItemName === "Task Token" && itemName !== "Task Crystal") {
                    let bidValue = getSpecialItemPrice(itemName, "bid") || 0;
                    let taskTokenValue = bidValue / costCount;

                    if (taskTokenValue > maxTaskTokenValue) {
                        maxTaskTokenValue = taskTokenValue;
                    }
                }
            }

            if (maxTaskTokenValue > 0) {
                (specialItemPrices["Task Token"] ??= {}).ask = maxTaskTokenValue;
                (specialItemPrices["Task Token"] ??= {}).bid = maxTaskTokenValue;

                (specialItemPrices["Task Crystal"] ??= {}).ask = maxTaskTokenValue * 50;
                (specialItemPrices["Task Crystal"] ??= {}).bid = maxTaskTokenValue * 50;
            }
        }
    }

    const MWImarketData = JSON.parse(localStorage.getItem('MWITools_marketAPI_json'));
    for (const itemName in specialItemPrices) {
        if (!specialItemPrices.hasOwnProperty(itemName)) continue;
        const { ask, bid } = specialItemPrices[itemName];
        marketData.market[itemName] = { ask, bid };
        if (MWImarketData?.marketData) {
            const itemHrid = item_name_to_hrid[itemName];
            if (itemHrid) {
                MWImarketData.marketData[itemHrid] = MWImarketData.marketData[itemHrid] || {};
                MWImarketData.marketData[itemHrid]["0"] = { a: ask, b: bid };
            }
        }
    }
    if (MWImarketData?.marketData) {
        localStorage.setItem('MWITools_marketAPI_json', JSON.stringify(MWImarketData));
    }
    //处理战斗地图数据
    const combatMaps = {};
    const actionDetailMap = init_client_data.actionDetailMap;
    for (const [actionHrid, actionDetail] of Object.entries(actionDetailMap)) {
        if (!actionHrid.startsWith("/actions/combat/")) continue;
        if (!actionDetail.combatZoneInfo) continue;
        if (actionDetail.combatZoneInfo.isDungeon) {
            DungeonData[actionDetail.name] = {
                maxDifficulty : actionDetail.maxDifficulty,
                keyItemHrid : actionDetail.combatZoneInfo.dungeonInfo.keyItemHrid,
                rewardDropTable : actionDetail.combatZoneInfo.dungeonInfo.rewardDropTable
            }
            continue
        }
        const fightInfo = actionDetail.combatZoneInfo.fightInfo;
        const randomSpawnInfo = fightInfo?.randomSpawnInfo;
        const spawns = randomSpawnInfo?.spawns;

        if (!spawns || spawns.length === 0) continue;

        // 确定地图类型
        let mapType = "群战";
        if (spawns.length === 1) {
            mapType = "单怪";
        }

        const monsterGen = {};
        const maxSpawnCount = randomSpawnInfo.maxSpawnCount;
        const maxTotalStrength = randomSpawnInfo.maxTotalStrength;


        const expectedCounts = calculateExpectedSpawns(spawns, maxSpawnCount, maxTotalStrength);

        spawns.forEach(spawn => {
            monsterGen[spawn.combatMonsterHrid] = {
                期望数量: expectedCounts[spawn.combatMonsterHrid],
                //精英等级: spawn.difficultyTier
            };
        });

        // 处理BOSS数据
        const bossData = {};
        const bossSpawns = fightInfo.bossSpawns;
        const battlesPerBoss = fightInfo.battlesPerBoss;

        if (bossSpawns && bossSpawns.length > 0) {
            bossSpawns.forEach(boss => {
                if (boss.combatMonsterHrid) {
                    bossData[boss.combatMonsterHrid] = {
                        //精英等级: boss.difficultyTier
                    };
                }
            });
        }

        combatMaps[actionHrid] = {
            地图类型: mapType,
            BOSS波次: battlesPerBoss || 0,
            小怪生成: monsterGen,
            BOSS数据: Object.keys(bossData).length > 0 ? bossData : ""
        };
    }
    const combatMobDropData = {};
    const monsterMap = init_client_data.combatMonsterDetailMap;

    for (const [monsterHrid, monsterData] of Object.entries(monsterMap)) {
        const formattedDrops = {
            怪物名称: monsterData.name,
            普通掉落: [],
            稀有掉落: []
        };

        // 处理普通掉落表
        if (monsterData.dropTable) {
            monsterData.dropTable.forEach(drop => {
                formattedDrops.普通掉落.push({
                    掉落物名称: item_hrid_to_name[drop.itemHrid] || drop.itemHrid,
                    掉落物Hrid: drop.itemHrid,
                    掉落几率: drop.dropRate,
                    掉落数量: (drop.minCount + drop.maxCount) / 2,
                    难度掉率: drop.dropRatePerDifficultyTier || 0,
                });
            });
        }

        // 处理稀有掉落表
        if (monsterData.rareDropTable) {
            monsterData.rareDropTable.forEach(drop => {
                formattedDrops.稀有掉落.push({
                    掉落物名称: item_hrid_to_name[drop.itemHrid] || drop.itemHrid,
                    掉落物Hrid: drop.itemHrid,
                    掉落几率: drop.dropRate,
                    掉落数量: (drop.minCount + drop.maxCount) / 2,
                    难度掉率: drop.dropRatePerDifficultyTier || 0,
                });
            });
        }

        combatMobDropData[monsterHrid] = formattedDrops;
    }
    let edibleTools = JSON.parse(localStorage.getItem('Edible_Tools')) || {};
    edibleTools = {
        ...edibleTools,
        Chest_Drop_Data: formattedChestDropData,
        Combat_Data: {...edibleTools.Combat_Data, Combat_Map_Data: combatMaps ,Combat_Mob_Drop_Data: combatMobDropData}
    };

    edibleTools.Chest_Open_Data = edibleTools.Chest_Open_Data || {};
    if (edibleTools.Chest_Open_Data && !edibleTools.Chest_Open_Data[0]) {
        const oldData = { ...edibleTools.Chest_Open_Data };
        edibleTools.Chest_Open_Data = {};
        edibleTools.Chest_Open_Data[0] = {
            玩家昵称: "老版本开箱数据",
            开箱数据: oldData
        };
    }

    edibleTools.Chest_Open_Data[currentPlayerID] = edibleTools.Chest_Open_Data[currentPlayerID] || {
        玩家昵称: currentPlayerName,
        开箱数据: {}
    };

    try {
        localStorage.setItem('Edible_Tools', JSON.stringify(edibleTools));
    } catch (error) {
        console.error('保存数据时发生错误:', error);
    }
    // 打印结果
    //console.log("特殊物品价格表:",specialItemPrices)
    //console.log("箱子掉落物列表:", formattedChestDropData);
    //console.log("地牢商店列表:", formattedShopData);
    //console.log("战斗地图列表",combatMaps)
    //console.log("怪物掉落列表",combatMobDropData)
}

function calculateExpectedSpawns(spawns, maxSpawnCount, maxTotalStrength) {
    const monsterList = spawns.map(s => ({ hrid: s.combatMonsterHrid, strength: s.strength }));
    const spawnProbability = 1 / spawns.length;

    const dp = Array.from({ length: maxSpawnCount + 1 }, () => ({}));
    dp[0][0] = 1;

    const expectedCounts = {};
    monsterList.forEach(m => {
        expectedCounts[m.hrid] = 0;
    });

    for (let pos = 0; pos < maxSpawnCount; pos++) {
        const currentDP = dp[pos];
        const nextDP = dp[pos + 1] = {};

        for (const [currentStrengthStr, prob] of Object.entries(currentDP)) {
            const currentStrength = parseInt(currentStrengthStr);

            for (const monster of monsterList) {
                const newStrength = currentStrength + monster.strength;
                if (newStrength > maxTotalStrength) continue;

                const transitionProb = prob * spawnProbability;
                nextDP[newStrength] = (nextDP[newStrength] || 0) + transitionProb;

                expectedCounts[monster.hrid] += transitionProb;
            }
        }
    }
    return expectedCounts;
}

function processCombatConsumables(obj) {
    battlePlayerFood = {};
    battlePlayerLoot = {};
    battlePlayerData = {};
    battleDuration = (new Date() - new Date(obj.combatStartTime)) / 1000;
    battleRunCount = obj.battleId || 1;
    obj.players.forEach(player => {
        const playerName = player.character.name;

        // 初始化玩家数据
        battlePlayerFood[playerName] = { drinkConcentration: player.combatDetails.combatStats.drinkConcentration };
        battlePlayerLoot[playerName] = {};
        battlePlayerData[playerName] = { aura: null, skillexp: {} ,combatDropQuantity: player.combatDetails.combatStats.combatDropQuantity ,combatDropRate: player.combatDetails.combatStats.combatDropRate, combatRareFind: player.combatDetails.combatStats.combatRareFind};

        // 处理消耗品
        player.combatConsumables.forEach(consumable => {
            const itemname = item_hrid_to_name[consumable.itemHrid];
            battlePlayerFood[playerName][itemname] = {
                "数量": consumable.count,
                "颜色": "white",
                "ID": consumable.itemHrid
            };
        });

        // 处理战利品
        Object.values(player.totalLootMap).forEach(Loot => {
            const itemname = item_hrid_to_name[Loot.itemHrid];
            battlePlayerLoot[playerName][itemname] = {
                "数量": Loot.count,
                "ID": Loot.itemHrid
            };
        });

        // 处理光环
        player.combatAbilities.forEach(ability => {
            const isAura = Array.from(auraAbilities).some(aura => ability.abilityHrid.endsWith(aura));
            if (isAura) {
                battlePlayerData[playerName].aura = ability.abilityHrid;
            }
        });

        Object.keys(player.totalSkillExperienceMap).forEach(skillPath => {
            const skillname = skillPath.replace('/skills/', '');
            battlePlayerData[playerName].skillexp[skillname] = player.totalSkillExperienceMap[skillPath];
        });

        // 「升级」：玩家对象里若带绝对等级/总经验就更新基准；再记本场已获基线
        try {
            const absSkills = extractSkillData(player);
            if (Object.keys(absSkills).length > 0 && !skillStateByPlayer[playerName]) {
                setSkillBase(playerName, absSkills);
            }
            updateSkillGained(playerName, battlePlayerData[playerName].skillexp, obj.combatStartTime);
        } catch (e) {}
    });

    if (processCombatConsumablesRunCount % 10 === 0) {
        const edibleTools = getEdibleToolsData();
        obj.players.forEach(player => {
            const playerName = player.character.name;
            const combatStartTime = obj.combatStartTime;
            // 初始化玩家数据
            if (!edibleTools.Combat_Data.Combat_Player_Data[playerName]) {
                edibleTools.Combat_Data.Combat_Player_Data[playerName] = {
                    Food_Data: {
                        Start: {
                            Food: {},
                            Time: null
                        },
                        End: {
                            Food: {},
                            Time: null
                        },
                        Statistics: {
                            Food: {},
                            Time: null
                        },
                        Start_Time: null
                    }
                };
            }

            const playerData = edibleTools.Combat_Data.Combat_Player_Data[playerName];
            const foodData = playerData.Food_Data;
            // 初始化数据
            if (foodData.Start_Time !== combatStartTime) {
                foodData.Start.Food = {};
                player.combatConsumables.forEach(consumable => {
                    foodData.Start.Food[consumable.itemHrid] = consumable.count;
                });
                foodData.Start.Time = new Date().toISOString();
                foodData.Start_Time = combatStartTime;

                foodData.End = { Food: {}, Time: null };
                foodData.Statistics = { Food: {}, Time: null };
                //console.log(`初始化${playerName}的数据`,foodData)
            } else {
                //console.log(`后写入${playerName}的数据`,foodData)
                foodData.End.Food = {};
                player.combatConsumables.forEach(consumable => {
                    foodData.End.Food[consumable.itemHrid] = consumable.count;
                });
                foodData.End.Time = new Date().toISOString();

                const startTime = new Date(foodData.Start.Time).getTime();
                const endTime = new Date(foodData.End.Time).getTime();
                const timeDifference = (endTime - startTime) / 1000;
                if (timeDifference > 3600) {
                    const statistics = {
                        Food: {},
                        Time: timeDifference
                    };

                    let hasInvalidData = false;

                    // 计算食物差值
                    for (const itemHrid in foodData.Start.Food) {
                        const startCount = foodData.Start.Food[itemHrid] || 0;
                        const endCount = foodData.End.Food[itemHrid] || 0;
                        const difference = startCount - endCount;

                        // 异常处理
                        if (difference < 0) {
                            hasInvalidData = true;
                            break;
                        }

                        if (difference > 0 && statistics.Time > 0) {
                            const perHour = difference / (statistics.Time / 3600);
                            if (perHour > 108) {
                                hasInvalidData = true;
                                break;
                            }
                            statistics.Food[itemHrid] = difference;
                        } else if (difference > 0) {
                            statistics.Food[itemHrid] = difference;
                        }
                    }

                    if (hasInvalidData) {
                        //console.log(`有异常${playerName}的数据`,foodData)
                        processCombatConsumablesRunCount = -1;
                        foodData.Start = { Food: {}, Time: null };
                        foodData.End = { Food: {}, Time: null };
                        foodData.Statistics = { Food: {}, Time: null };
                        foodData.Start_Time = null;
                    } else {
                        //console.log(`无异常${playerName}的数据`,foodData)
                        foodData.Statistics = statistics;
                    }
                }
            }
        });

        // 保存到本地存储
        localStorage.setItem('Edible_Tools', JSON.stringify(edibleTools));
    }
    // 初始食物消耗检测
    if (needTestFood) {
        const edibleTools = getEdibleToolsData();

        Object.keys(battlePlayerFood).forEach(playerName => {
            const playerData = battlePlayerFood[playerName];
            const drinkConcentration = playerData.drinkConcentration || 0;
            const playerCombatData = edibleTools.Combat_Data.Combat_Player_Data[playerName]?.Food_Data?.Statistics;

            if (playerCombatData && playerCombatData.Time > 0) {
                Object.entries(playerData).forEach(([itemName, itemData]) => {
                    if (itemName === 'drinkConcentration') return;
                    const unitTime = getFoodUnitTime(itemName, drinkConcentration, playerCombatData, itemData.ID);
                    const remainingHours = (itemData.数量 * unitTime) / 3600;
                    if (remainingHours < Edible_Tools_Set.foodWarningThreshold) {
                        const warningMessage = isCN
                        ? `${playerName} 的 ${gmCnName(itemName, '未知物品')} 只剩 ${remainingHours.toFixed(1)} 小时了`
                                : `${playerName} 的 ${gmCnName(itemName, '未知物品')} 只剩 ${remainingHours.toFixed(1)} 小时了`;
                            showToast(warningMessage, 6000);
                        }
                    });
                }
            });

            needTestFood = false;
        }
        processCombatConsumablesRunCount++;
    }



    /* ===== 生活技能进度小圆圈 + 经验实时更新（v2.23.0 绿色环绕版）=====
       数据：init_character_data 的 characterSkills 为基准，skills_updated /
       经验增量字段实时更新；百分比按官方 levelExperienceTable 计算。
       侧栏定位：按技能名文本找行容器（折叠时名字可能隐藏，仍在 DOM 里），
       行宽 >115 视为展开（官方已显示百分比）不挂徽章；战斗技能不加。 */
    var GM_LIFE_SKILLS = [
        ['milking', '挤奶', 'Milking'], ['foraging', '采摘', 'Foraging'],
        ['woodcutting', '伐木', 'Woodcutting'], ['cheesesmithing', '奶酪锻造', 'Cheesesmithing'],
        ['crafting', '制作', 'Crafting'], ['tailoring', '缝纫', 'Tailoring'],
        ['cooking', '烹饪', 'Cooking'], ['brewing', '冲泡', 'Brewing'],
        ['alchemy', '炼金', 'Alchemy'], ['enhancing', '强化', 'Enhancing']
    ];
    var gmOwnSkills = {}, gmOwnName = null;
    var gmRing = { count: 0, obs: null, timer: null, last: 0, src: '无' };
    try {
        var _os = JSON.parse(localStorage.getItem('gm_own_skills_v1') || 'null');
        if (_os && _os.skills) { gmOwnSkills = _os.skills; gmOwnName = _os.name || null; gmRing.src = '本地缓存'; }
    } catch (e) {}
    function gmOwnSave() {
        try { localStorage.setItem('gm_own_skills_v1', JSON.stringify({ name: gmOwnName, skills: gmOwnSkills, at: Date.now() })); } catch (e) {}
    }
    function gmOwnMerge(skills, src) {
        if (!skills) return false;
        var changed = false;
        Object.keys(skills).forEach(function (k) {
            var sk = skills[k]; if (!sk) return;
            var cur = gmOwnSkills[k] || {};
            if (typeof sk.experience === 'number' && (typeof cur.experience !== 'number' || sk.experience > cur.experience)) {
                cur.experience = sk.experience; changed = true;
            }
            if (typeof sk.level === 'number' && sk.level !== (cur.level || null)) { cur.level = sk.level; changed = true; }
            gmOwnSkills[k] = cur;
        });
        if (changed) { if (src) gmRing.src = src; gmOwnSave(); }
        return changed;
    }
    function gmSkillPct(id) {
        var sk = gmOwnSkills[id];
        if (!sk || typeof sk.experience !== 'number' || !Array.isArray(xp_table)) return null;
        var lvl = levelFromExperience(sk.experience);
        if (lvl === null || lvl === undefined) lvl = sk.level;
        if (!lvl) return null;
        var cur = xp_table[lvl], nxt = xp_table[lvl + 1];
        if (typeof cur !== 'number' || typeof nxt !== 'number' || nxt <= cur) return null;
        var pct = (sk.experience - cur) / (nxt - cur) * 100;
        return { level: lvl, pct: Math.max(0, Math.min(100, pct)) };
    }
    function gmSkillMsg(obj) {
        var changed = false;
        try {
            if (obj.type === 'init_character_data') {
                if (obj.character && obj.character.name) gmOwnName = obj.character.name;
                changed = gmOwnMerge(extractSkillData(obj), '初始化数据') || changed;
            } else if (obj.type && /skill/i.test(obj.type)) {
                changed = gmOwnMerge(extractSkillData(obj), '技能更新消息') || changed;
            }
            var gainSrcs = [obj.experienceGains, obj.skillExperienceGains, obj.gainedExperienceMap,
                obj.endCharacterAction && obj.endCharacterAction.experienceGains,
                obj.endCharacterAction && obj.endCharacterAction.skillExperienceGains];
            gainSrcs.forEach(function (g) {
                if (!g) return;
                var add = function (id, amt) {
                    if (typeof amt !== 'number' || amt <= 0) return;
                    var cur = gmOwnSkills[id] || {};
                    if (typeof cur.experience === 'number') { cur.experience += amt; gmOwnSkills[id] = cur; changed = true; }
                };
                if (Array.isArray(g)) g.forEach(function (e) {
                    if (e && (e.skillHrid || e.hrid)) add(String(e.skillHrid || e.hrid).replace('/skills/', ''), e.experience || e.amount || e.gain);
                });
                else Object.keys(g).forEach(function (k) { add(k.replace('/skills/', ''), g[k]); });
            });
            if (currentPlayerName && skillStateByPlayer[currentPlayerName] && skillStateByPlayer[currentPlayerName].skills) {
                if (!gmOwnName) gmOwnName = currentPlayerName;
                changed = gmOwnMerge(skillStateByPlayer[currentPlayerName].skills, '初始化数据') || changed;
            }
        } catch (e) {}
        if (changed) { gmOwnSave(); gmRingApply(); gmLevelUpRefresh(); }
    }
    // 绿色细环完整环绕技能图标，百分比小药丸压在环底；整体不超出折叠侧栏
    function gmRingBadgeHtml(pct, size, level) {
        var half = size / 2, r = half - 2, c = 2 * Math.PI * r, off = c * (1 - pct / 100);
        return (level ? '<span style="display:block;text-align:center;font-size:8px;font-weight:700;color:#fff;line-height:1.25;white-space:nowrap;text-shadow:0 1px 2px #000">Lv' + level + '</span>' : '')
            + '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" style="display:block;margin:0 auto;transform:rotate(-90deg);filter:drop-shadow(0 0 3px rgba(46,230,140,.45))">'
            + '<circle cx="' + half + '" cy="' + half + '" r="' + r + '" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="2"/>'
            + '<circle cx="' + half + '" cy="' + half + '" r="' + r + '" fill="none" stroke="#2ee68c" stroke-width="2" stroke-linecap="round" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg>'
            + '<span style="display:block;text-align:center;font-size:8.5px;font-weight:700;color:#8ff5bc;line-height:1.25;white-space:nowrap;letter-spacing:-.2px;text-shadow:0 1px 2px #000">' + pct.toFixed(1) + '%</span>';
    }
    function gmRingApply() {
        try {
            if (currentPlayerName && skillStateByPlayer[currentPlayerName]) {
                gmOwnMerge(skillStateByPlayer[currentPlayerName].skills, '初始化数据');
            }
            if (!collOn.skillring) {
                document.querySelectorAll('.gm-skill-ring').forEach(function (e) { e.remove(); });
                gmRing.count = 0; return;
            }
            if (!document.body) return;
            var nameToId = {};
            GM_LIFE_SKILLS.forEach(function (d) { nameToId[d[1]] = d[0]; nameToId[d[2]] = d[0]; });
            nameToId['酿造'] = 'brewing';
            var rows = {};
            var els = document.querySelectorAll('div,span,a,button,li');
            for (var i = 0; i < els.length; i++) {
                var el = els[i];
                if (el.children && el.children.length > 0) continue;
                var t = (el.textContent || '').trim();
                var id = nameToId[t];
                if (!id) continue;
                if (el.closest && el.closest('.gm-panel,#edible-float-window,.gm-skill-ring')) continue;
                var node = el;
                for (var up = 0; up < 5 && node; up++) {
                    var nr = node.getBoundingClientRect();
                    if (nr.height >= 24 && nr.height <= 64 && nr.width >= 24 && nr.width <= 240 && nr.left < 220
                        && node.querySelector && node.querySelector('svg,img')) {
                        if (!rows[id] || nr.width < rows[id].getBoundingClientRect().width) rows[id] = node;
                        break; }
                    node = node.parentElement;
                }
            }
            var count = 0;
            GM_LIFE_SKILLS.forEach(function (d) {
                var row = rows[d[0]]; if (!row) return;
                var info = gmSkillPct(d[0]); if (!info) return;
                var badge = row.querySelector(':scope > .gm-skill-ring');
                var rowRect = row.getBoundingClientRect();
                if (rowRect.width > 115) { if (badge) badge.remove(); return; }
                // 以技能图标为中心画环：找行内最大的 svg/img（排除徽章自己的 svg）
                var icon = null, iconArea = 0;
                row.querySelectorAll('svg,img').forEach(function (n) {
                    if (n.closest && n.closest('.gm-skill-ring')) return;
                    var ir = n.getBoundingClientRect(), area = ir.width * ir.height;
                    if (ir.width >= 12 && ir.height >= 12 && area > iconArea) { icon = n; iconArea = area; }
                });
                if (!icon) { if (badge) badge.remove(); return; }
                var iRect = icon.getBoundingClientRect();
                // 环径：图标外扩一圈，但不超过行宽/行高太多，保证不溢出侧栏被裁
                var size = Math.round(Math.max(28, Math.min(34, Math.max(iRect.width, iRect.height) + 8, rowRect.width - 4)));
                var cx = iRect.left - rowRect.left + iRect.width / 2;
                var cy = iRect.top - rowRect.top + iRect.height / 2;
                var left = Math.max(0, Math.min(rowRect.width - size, cx - size / 2));
                var top = cy - (size + 20) / 2;
                if (!badge) {
                    badge = document.createElement('div');
                    badge.className = 'gm-skill-ring';
                    if (getComputedStyle(row).position === 'static') row.style.position = 'relative';
                    row.appendChild(badge);
                }
                badge.style.cssText = 'position:absolute;left:' + left.toFixed(1) + 'px;top:' + top.toFixed(1) + 'px;'
                    + 'width:' + size + 'px;height:' + (size + 20) + 'px;z-index:9999;pointer-events:none;'
                    + 'font-family:-apple-system,system-ui,sans-serif';
                var key = info.pct.toFixed(2) + '|' + info.level + '|' + size;
                if (badge.getAttribute('data-pct') !== key) {
                    badge.innerHTML = gmRingBadgeHtml(info.pct, size, info.level);
                    badge.setAttribute('data-pct', key);
                }
                badge.title = d[1] + ' 等级' + info.level + ' ' + info.pct.toFixed(2) + '%';
                count++;
            });
            gmRing.count = count;
            if (!gmRing.obs && typeof MutationObserver !== 'undefined') {
                gmRing.obs = new MutationObserver(function () {
                    var now = Date.now();
                    if (now - gmRing.last < 500) return;
                    gmRing.last = now;
                    setTimeout(gmRingApply, 60);
                });
                gmRing.obs.observe(document.body, { childList: true, subtree: true });
            }
            if (!gmRing.timer) gmRing.timer = setInterval(gmRingApply, 2000);
        } catch (e) {}
    }
    // 「升级」弹窗实时刷新：获得经验（new_battle/技能消息）后立刻重算重绘
    var gmLevelUpPopupEl = null;
    function gmLevelUpRefresh() {
        try {
            if (!gmLevelUpPopupEl || !gmLevelUpPopupEl.isConnected) { gmLevelUpPopupEl = null; return; }
            var body = gmLevelUpPopupEl.querySelector('#gm-levelup-body');
            if (!body) return;
            var st = gmLevelUpPopupEl.scrollTop;
            body.innerHTML = buildLevelUpHtml();
            gmLevelUpPopupEl.scrollTop = st;
        } catch (e) {}
    }

    /* ===== 战斗升级时间 =====
       等级/总经验：从 init_character_data（或 new_battle 的玩家对象）里递归找
       技能记录（skillHrid=/skills/xxx 带 level/experience，或以 /skills/xxx 为键的映射），
       不写死字段路径，游戏改字段名也不容易全挂。
       注意 new_battle 的 totalSkillExperienceMap 是「本场已获经验」不是总经验，必须排除。
       当前总经验 ≈ 基准总经验 + (本场已获 - 抓到基准时本场已获基线)；
       战斗重开（已获清零）时先把上一场增量折进基准，避免越算越少。 */
    const COMBAT_SKILLS = ['stamina', 'intelligence', 'attack', 'melee', 'defense', 'magic', 'ranged'];
    const COMBAT_SKILL_CN = { stamina: '耐力', intelligence: '智力', attack: '攻击', melee: '近战', defense: '防御', magic: '魔法', ranged: '远程' };

    function extractSkillData(root) {
        const found = {};
        const seen = new Set();
        const walk = (node, depth) => {
            if (!node || typeof node !== 'object' || depth > 8 || seen.has(node)) return;
            seen.add(node);
            if (Array.isArray(node)) { node.forEach(n => walk(n, depth + 1)); return; }
            const hrid = node.skillHrid || node.skill_hrid || node.hrid;
            if (typeof hrid === 'string' && hrid.startsWith('/skills/')) {
                const name = hrid.replace('/skills/', '');
                const exp = (typeof node.experience === 'number') ? node.experience
                    : (typeof node.exp === 'number' ? node.exp : null);
                const lvl = (typeof node.level === 'number') ? node.level : null;
                if (exp !== null || lvl !== null) {
                    const prev = found[name] || {};
                    found[name] = {
                        experience: exp !== null ? exp : (prev.experience ?? null),
                        level: lvl !== null ? lvl : (prev.level ?? null)
                    };
                }
            }
            for (const [k, v] of Object.entries(node)) {
                if (k === 'totalSkillExperienceMap') continue; // 本场已获，不是总经验
                if (k.startsWith('/skills/')) {
                    const name = k.replace('/skills/', '');
                    if (typeof v === 'number') {
                        if (!found[name]) found[name] = { experience: v, level: null };
                    } else if (v && typeof v === 'object') {
                        const exp = (typeof v.experience === 'number') ? v.experience : null;
                        const lvl = (typeof v.level === 'number') ? v.level : null;
                        if ((exp !== null || lvl !== null) && !found[name]) {
                            found[name] = { experience: exp, level: lvl };
                        }
                    }
                }
                walk(v, depth + 1);
            }
        };
        walk(root, 0);
        return found;
    }

    function saveSkillState() {
        try { localStorage.setItem('Edible_Tools_skillBase', JSON.stringify(skillStateByPlayer)); } catch (e) {}
    }

    function setSkillBase(playerName, skills) {
        if (!playerName || !skills || Object.keys(skills).length === 0) return;
        const prev = skillStateByPlayer[playerName] || {};
        skillStateByPlayer[playerName] = {
            skills: skills,
            at: Date.now(),
            baseline: null,          // 下一条 new_battle 的本场已获作为基线
            lastGained: prev.lastGained || {},
            combatStart: prev.combatStart || null
        };
        saveSkillState();
    }

    function updateSkillGained(playerName, gainedMap, combatStartTime) {
        const st = skillStateByPlayer[playerName];
        if (!st || !gainedMap) return;
        // 战斗重开：把上一场相对基线的增量折进基准总经验
        if (st.combatStart && combatStartTime && st.combatStart !== combatStartTime && st.baseline) {
            for (const skill of Object.keys(st.skills || {})) {
                const inc = (st.lastGained[skill] || 0) - (st.baseline[skill] || 0);
                if (inc > 0 && typeof st.skills[skill].experience === 'number') {
                    st.skills[skill].experience += inc;
                }
            }
            st.baseline = null;
            st.at = Date.now();
        }
        if (combatStartTime) st.combatStart = combatStartTime;
        if (!st.baseline) st.baseline = Object.assign({}, gainedMap);
        st.lastGained = Object.assign({}, gainedMap);
        saveSkillState();
    }

    // 由总经验反推等级（xp_table[L] = 升到 L 级所需总经验，与原版公会代码用法一致）
    function levelFromExperience(exp) {
        if (!Array.isArray(xp_table) || typeof exp !== 'number') return null;
        let lvl = 1;
        for (let L = 1; L < xp_table.length; L++) {
            if (typeof xp_table[L] === 'number' && exp >= xp_table[L]) lvl = L;
            else break;
        }
        return lvl;
    }

    // 返回某玩家某技能的升级信息；数据不够返回 null
    function getLevelUpInfo(playerName, skill) {
        const st = skillStateByPlayer[playerName];
        const base = st && st.skills ? st.skills[skill] : null;
        if (!base || typeof base.experience !== 'number') return null;
        const gained = battlePlayerData[playerName]?.skillexp?.[skill] || 0;
        const baseline = st.baseline ? (st.baseline[skill] || 0) : gained;
        const currentExp = base.experience + Math.max(0, gained - baseline);
        const level = levelFromExperience(currentExp) ?? base.level;
        if (level === null || level === undefined) return null;
        const nextExp = Array.isArray(xp_table) ? xp_table[level + 1] : undefined;
        const remaining = (typeof nextExp === 'number') ? Math.max(0, nextExp - currentExp) : null;
        const ratePerHour = (battleDuration > 0 && gained > 0) ? (3600 * gained / battleDuration) : 0;
        const etaSeconds = (remaining !== null && ratePerHour > 0) ? (remaining / ratePerHour * 3600) : null;
        return { level, currentExp, remaining, ratePerHour, etaSeconds, gained };
    }

    function formatEtaClock(etaSeconds) {
        if (etaSeconds === null || !isFinite(etaSeconds)) return '';
        const t = new Date(Date.now() + etaSeconds * 1000);
        const pad = n => String(n).padStart(2, '0');
        return `${t.getMonth() + 1}月${t.getDate()}日 ${pad(t.getHours())}:${pad(t.getMinutes())}`;
    }


function getEdibleToolsData() {
    const data = JSON.parse(localStorage.getItem('Edible_Tools')) || {};
    data.Combat_Data = data.Combat_Data || {};
    data.Combat_Data.Combat_Player_Data = data.Combat_Data.Combat_Player_Data || {};
    return data;
}


    /* ===== 悬浮窗入口（替代原版战斗页标签栏） =====
       原版 addBattlePlayerFoodButton / addBattlePlayerLootButton 会把按钮
       插入 getCombatTabsContainer() 返回的容器；这里让它返回悬浮窗内的
       按钮区，两个原版函数及其弹窗逻辑保持原文不变。 */
    function getCombatTabsContainer() {
        return floatingTabsContainer;
    }

    function refreshItemIconUrl() {
        const url = document.querySelector("div[class^='Item_itemContainer'] use")?.getAttribute("href")?.split("#")[0];
        if (url) item_icon_url = url;
    }

    function updateFloatingStatus() {
        if (!floatingStatusEl) return;
        const hasData = Object.keys(battlePlayerLoot || {}).length > 0;
        var counts = window.__edibleMsgCounts || { init: 0, battle: 0 };
        // 只用一个小圆点表示状态，不再用长文字把悬浮条撑大
        floatingStatusEl.textContent = '';
        floatingStatusEl.style.background = hasData ? '#3fb950' : '#f0c674';
        floatingStatusEl.title = hasData
            ? '战斗数据已抓到，点分赃/出警看'
            : '等战斗数据（初始化 ' + counts.init + ' / 战斗 ' + counts.battle + '）';
    }

    // 找「交战」标签：优先认官方 tab 排（同排有战斗区域/寻找队伍/我的队伍），
    // 其次 TabsComponent 容器，最后全页最小可见元素；排除我们自己的元素
    var gmCachedAnchor = null;
    function gmIsOurEl(el) {
        return el && (el.id === 'edible-float-window' || (el.closest && el.closest('#edible-float-window')));
    }
    function findCombatTabAnchor() {
        if (gmCachedAnchor && gmCachedAnchor.isConnected && !gmIsOurEl(gmCachedAnchor)
            && (gmCachedAnchor.textContent || '').trim().indexOf('交战') === 0) return gmCachedAnchor;
        gmCachedAnchor = null;
        // 官网真实结构优先：MUI Tabs，button.MuiTab-root（选中 .Mui-selected），
        // 文本 战斗区域/寻找队伍/交战 #N；锚点=交战 button，插入其父容器
        try {
            var muiTabs = document.querySelectorAll('button.MuiTab-root');
            var muiAnchor = null, muiOfficial = 0;
            for (var mi = 0; mi < muiTabs.length; mi++) {
                var mt = (muiTabs[mi].textContent || '').trim();
                if (mt.indexOf('交战') === 0 && mt.length <= 12 && !gmIsOurEl(muiTabs[mi])) muiAnchor = muiTabs[mi];
                if (mt === '战斗区域' || mt === '寻找队伍' || mt === '我的队伍') muiOfficial++;
            }
            if (muiAnchor && muiOfficial >= 1) {
                var mr = muiAnchor.getBoundingClientRect();
                if (mr.width > 0 && mr.height > 0) { gmCachedAnchor = muiAnchor; return muiAnchor; }
            }
        } catch (e) {}
        var rows = document.querySelectorAll('div');
        for (var i = 0; i < rows.length; i++) {
            var kids = rows[i].children;
            if (!kids || kids.length < 3 || kids.length > 12) continue;
            var anchor = null, official = 0;
            for (var k = 0; k < kids.length; k++) {
                var t = (kids[k].textContent || '').trim();
                if (t.indexOf('交战') === 0 && t.length <= 12 && !gmIsOurEl(kids[k])) anchor = kids[k];
                if (t === '战斗区域' || t === '寻找队伍' || t === '我的队伍'
                    || t === 'Battle Zones' || t === 'Find Party' || t === 'My Party') official++;
            }
            if (anchor && official >= 1) {
                var r0 = anchor.getBoundingClientRect();
                if (r0.width > 0 && r0.height > 0) { gmCachedAnchor = anchor; return anchor; }
            }
        }
        const containers = document.querySelectorAll('div[class*="TabsComponent_tabsContainer"] > div > div > div');
        for (const c of containers) {
            for (const child of c.children) {
                const txt = (child.textContent || '').trim();
                if ((txt.indexOf('交战') === 0 && txt.length <= 12) || txt === 'Battle' || txt === 'Combat') {
                    gmCachedAnchor = child; return child;
                }
            }
        }
        let best = null, bestArea = Infinity;
        document.querySelectorAll('div, span, button, a').forEach(el => {
            if (gmIsOurEl(el)) return;
            const txt = (el.textContent || '').trim();
            if (txt.length > 12) return;
            if (txt !== '交战' && txt !== 'Battle' && txt !== 'Combat'
                && txt.indexOf('交战') !== 0) return;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > window.innerHeight) return;
            const area = r.width * r.height;
            if (area < bestArea) { bestArea = area; best = el; }
        });
        gmCachedAnchor = best;
        return best;
    }

    // 把分赃/出警/升级作为官方同款 tab 插入「交战」旁边，钉死不动；
    // 找不到交战 tab 就隐藏（不飘在别处），GM 面板里仍可进这三个功能
    function pinFloatingWindow(win) {
        const anchor = findCombatTabAnchor();
        if (!anchor || !anchor.parentNode) { win.style.display = 'none'; return; }
        if (win.parentNode !== anchor.parentNode || win.previousElementSibling !== anchor) {
            anchor.parentNode.insertBefore(win, anchor.nextSibling);
        }
        win.style.display = 'contents';
        stylePinnedButtons(anchor);
    }

    function stylePinnedButtons(anchor) {
        if (!floatingTabsContainer) return;
        anchor = anchor || findCombatTabAnchor();
        if (!anchor) return;
        // 尺寸/字体/圆角克隆「交战」tab；底色取同排未选中 tab（交战是选中态蓝底，
        // 三个新 tab 若全蓝会像被选中），找不到未选中同排才用交战的底色
        var colorSrc = anchor;
        if (anchor.parentNode) {
            for (var i = 0; i < anchor.parentNode.children.length; i++) {
                var sib = anchor.parentNode.children[i];
                var st = (sib.textContent || '').trim();
                if (sib !== anchor && !gmIsOurEl(sib)
                    && !(sib.classList && sib.classList.contains('Mui-selected'))
                    && (st === '战斗区域' || st === '寻找队伍' || st === '我的队伍')) { colorSrc = sib; break; }
            }
        }
        var cs = getComputedStyle(anchor);
        var cc = getComputedStyle(colorSrc);
        var props = {
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            height: cs.height, minHeight: cs.minHeight, padding: cs.padding,
            margin: cs.margin, fontSize: cs.fontSize, fontFamily: cs.fontFamily,
            fontWeight: cs.fontWeight, lineHeight: cs.lineHeight,
            borderRadius: cs.borderRadius, border: cc.border,
            backgroundColor: cc.backgroundColor, backgroundImage: cc.backgroundImage,
            color: cc.color, cursor: 'pointer', whiteSpace: 'nowrap',
            boxSizing: cs.boxSizing, flexShrink: '0', userSelect: 'none',
            webkitUserSelect: 'none'
        };
        floatingTabsContainer.querySelectorAll('.Button_battlePlayerLoot__custom, .Button_battlePlayerFood__custom, .Button_battleLevelUp__custom')
            .forEach(btn => {
                btn.className = String(anchor.className || '').split(' ').filter(function (c) {
                    return c && c !== 'Mui-selected'; // 克隆 MUI tab 类名但不带选中态
                }).join(' ') + ' ' + btn.className.split(' ').filter(function (c) {
                    return c.indexOf('__custom') > -1;
                }).join(' ');
                Object.keys(props).forEach(function (k) { btn.style[k] = props[k]; });
            });
    }

    function initFloatingWindow() {
        const build = () => {
            if (!document.body) { setTimeout(build, 300); return; }
            if (document.getElementById('edible-float-window')) return;

            const win = document.createElement('div');
            win.id = 'edible-float-window';
            // 容器本身不渲染（display:contents），三个按钮直接成为官方 tab 排的一员；
            // 没找到交战 tab 前先隐藏，不飘在页面别处
            win.style.cssText = 'display:none;';

            floatingStatusEl = document.createElement('div');
            floatingStatusEl.style.cssText = 'display:none;'; // 状态点不进官方 tab 排，只留 title 诊断
            win.appendChild(floatingStatusEl);

            // 按钮区：前两个占位子元素供原版函数取 referenceTab / 插入位置
            floatingTabsContainer = document.createElement('div');
            floatingTabsContainer.style.cssText = 'display:contents;';
            const ph1 = document.createElement('span'); ph1.style.display = 'none';
            const ph2 = document.createElement('span'); ph2.style.display = 'none';
            floatingTabsContainer.appendChild(ph1);
            floatingTabsContainer.appendChild(ph2);
            // 没抓到战斗数据时先拦一下，避免点开是空弹窗/NaN
            floatingTabsContainer.addEventListener('click', function (e) {
                // 「升级」只要抓到过技能基准就能开（没战斗数据时只显示等级、没有预计时间）
                const isLevelBtn = e.target && e.target.closest && e.target.closest('.Button_battleLevelUp__custom');
                if (isLevelBtn && Object.keys(skillStateByPlayer || {}).length > 0) return;
                if (Object.keys(battlePlayerLoot || {}).length === 0) {
                    e.stopPropagation();
                    e.preventDefault();
                    showToast(isCN ? '还没抓到战斗数据：刷新游戏页，进战斗等状态变绿再点' : '还没抓到战斗数据：刷新游戏页，进战斗等状态变绿再点', 3500);
                }
            }, true);
            win.appendChild(floatingTabsContainer);

            document.body.appendChild(win);
            updateFloatingStatus();
            refreshItemIconUrl();
            addBattlePlayerLootButton();
            addBattlePlayerFoodButton();
            addBattlePlayerLevelUpButton();

            stylePinnedButtons();
            pinFloatingWindow(win);

            // 不可拖动：滚动/缩放/游戏重绘后都重新钉回「交战」旁边
            window.addEventListener('scroll', () => pinFloatingWindow(win), true);
            try {
                let pinTimer = null;
                const mo = new MutationObserver(() => {
                    if (pinTimer) return;
                    pinTimer = setTimeout(() => { pinTimer = null; pinFloatingWindow(win); }, 250);
                });
                mo.observe(document.body, { childList: true, subtree: true });
            } catch (e) {}
            window.addEventListener('resize', () => pinFloatingWindow(win));
            setInterval(() => {
                if (!win.isConnected) document.body.appendChild(win); // 暂存 body，pin 找不到交战会隐藏
                refreshItemIconUrl();
                addBattlePlayerLootButton();
                addBattlePlayerFoodButton();
                addBattlePlayerLevelUpButton();
                stylePinnedButtons();
                updateFloatingStatus();
                pinFloatingWindow(win);
            }, 600);
        };
        build();
    }


function addBattlePlayerFoodButton() {
    var tabsContainer = getCombatTabsContainer();
    var referenceTab = tabsContainer ? tabsContainer.children[1] : null;

    if (!tabsContainer || !referenceTab) return;
    if (tabsContainer.querySelector('.Button_battlePlayerFood__custom')) return;

    // 创建按钮
    var battlePlayerFoodButton = document.createElement('div');
    battlePlayerFoodButton.className = referenceTab.className + ' Button_battlePlayerFood__custom';
    battlePlayerFoodButton.setAttribute('script_translatedfrom', 'New Action');
    battlePlayerFoodButton.textContent = isCN ? "出警" : "出警";

    battlePlayerFoodButton.addEventListener('click', function () {
        const edibleTools = getEdibleToolsData();

        // 计算最大数量字符长度
        let maxQuantityLength = 0;
        Object.values(battlePlayerFood).forEach(playerData => {
            Object.entries(playerData).forEach(([itemName, itemData]) => {
                if (itemName === 'drinkConcentration') return;
                const length = formatPrice(itemData.数量).length;
                if (length > maxQuantityLength) maxQuantityLength = length;
            });
        });

        // 计算所有玩家的最短剩余时间
        let minTimeOverall = Infinity;
        let minTimePlayer = null;
        Object.keys(battlePlayerFood).forEach(playerName => {
            const playerData = battlePlayerFood[playerName];
            const drinkConcentration = playerData.drinkConcentration || 0;
            const playerCombatData = edibleTools.Combat_Data.Combat_Player_Data[playerName]?.Food_Data?.Statistics;
            let minTime = Infinity;

            Object.entries(playerData).forEach(([itemName, itemData]) => {
                if (itemName === 'drinkConcentration') return;
                const unitTime = getFoodUnitTime(itemName, drinkConcentration, playerCombatData, itemData.ID);
                const totalDays = (itemData.数量 * unitTime) / 86400;
                if (totalDays < minTime) minTime = totalDays;
            });

            if (minTime < minTimeOverall) {
                minTimeOverall = minTime;
                minTimePlayer = playerName;
            }
        });

        // 弹窗
        let dataHtml = `<div style="display: flex; padding: 0.625rem; gap: 0.9375rem;">`;

        Object.keys(battlePlayerFood).forEach(playerName => {
            const playerData = battlePlayerFood[playerName];
            const isMinTimePlayer = Object.keys(battlePlayerFood).length > 1 && playerName === minTimePlayer;

            dataHtml += `<div style="flex-shrink: 0; padding: 0.9375rem; border: 0.0625rem solid #98a7e9; border-radius: 0.625rem; background-color: #1e1e2f; white-space: nowrap;">
                <h3 style="color: ${isMinTimePlayer ? 'red' : '#98a7e9'}; margin: 0 0 0.9375rem 0; text-align: center;">
                    ${playerName}
                </h3>`;

                // 计算物品时间
                const drinkConcentration = playerData.drinkConcentration || 0;
                const playerCombatData = edibleTools.Combat_Data.Combat_Player_Data[playerName]?.Food_Data?.Statistics;
                let minTime = Infinity;
                const items = [];
                let totalHpR = 0;
                let totalMpR = 0;
                let HpRegenMax = 0;
                let MpRegenMax = 0;

                Object.entries(playerData).forEach(([itemName, itemData]) => {
                    if (itemName === 'drinkConcentration') return;
                    const unitTime = getFoodUnitTime(itemName, drinkConcentration, playerCombatData, itemData.ID);

                    if (!itemName.includes('Coffee') && playerCombatData?.Time != null && playerCombatData?.Food?.[itemData.ID] != null) {
                        const totalConsumed = playerCombatData.Food[itemData.ID];
                        const itemDetail = init_Client_Data.itemDetailMap[itemData.ID];
                        const hpr = itemDetail.consumableDetail.hitpointRestore || 0;
                        const mpr = itemDetail.consumableDetail.manapointRestore || 0;
                        totalHpR += hpr * totalConsumed;
                        totalMpR += mpr * totalConsumed;
                        HpRegenMax += hpr;
                        MpRegenMax += mpr;
                    }

                    const totalDays = (itemData.数量 * unitTime) / 86400;
                    items.push({ itemName, itemData, totalDays });
                    if (totalDays < minTime) minTime = totalDays;
                });

                const HpRegen = 60 * totalHpR / playerCombatData?.Time;
                const MpRegen = 60 * totalMpR / playerCombatData?.Time;

                // 物品显示
                items.forEach(({ itemName, itemData, totalDays }) => {
                    const isMinItem = totalDays === minTime;
                    const svgIcon = `<svg width="1.25rem" height="1.25rem" style="margin-right:0.5rem;vertical-align:middle">
                    <use href="${item_icon_url}#${itemData.ID.split('/').pop()}"></use>
                    </svg>`;

                    // 计算每小时消耗
                    let consumptionPerHour = 0;
                    if (playerCombatData?.Time != null && playerCombatData?.Food[itemData.ID] != null) {
                        const totalConsumed = playerCombatData.Food[itemData.ID];
                        const totalTime = playerCombatData.Time;
                        consumptionPerHour = (totalConsumed / totalTime) * 3600;
                    }

                    dataHtml += `
                        <div style="display: flex; align-items: center; background-color: #2c2e45; border-radius: 0.3125rem; padding: 0.25rem; margin-bottom: 0.5rem; border: 0.0625rem solid #98a7e9;"
                             data-alt="${consumptionPerHour.toFixed(1)}/时">
                            <span style="color: ${isMinItem ? 'red' : 'white'};
                                min-width: ${maxQuantityLength * 10}px;
                                text-align: center;">
                                ${formatPrice(itemData.数量)}
                            </span>
                            ${svgIcon}
                            <span style="color: ${isMinItem ? 'red' : 'white'};">${gmCnName(itemName, '未知物品')}</span>
                        </div>`;
                });

                // 时间显示
                const timeDisplay = minTime < 1
                ? `${(minTime * 24).toFixed(1)}小时`
                    : `${minTime.toFixed(1)}天`;
                dataHtml += `
                <div style="margin-top: 0.9375rem; padding-top: 0.625rem; border-top: 0.0625rem solid #98a7e9;">
                    <p style="color: ${isMinTimePlayer ? 'red' : '#4CAF50'}; margin: 0; font-weight: bold; text-align: center;">${isCN ? "剩余时间" : "剩余时间"}: ${timeDisplay}</p>
                </div>
                <div style="margin-top: 0.625rem; text-align: center;">
                    <p style="color: gold; margin: 0; font-weight: bold;">${isCN ? "每分回血" : "每分回血"}: ${isNaN(HpRegen) ? (isCN ? "等待数据稳定" : "等待数据稳定") : `${HpRegen.toFixed(0)}(${HpRegenMax})`}</p>
                    <p style="color: gold; margin: 0; font-weight: bold;">${isCN ? "每分回蓝" : "每分回蓝"}: ${isNaN(MpRegen) ? (isCN ? "等待数据稳定" : "等待数据稳定") : `${MpRegen.toFixed(0)}(${MpRegenMax})`}</p>
                </div>`;

                // 光环显示
                const playerAura = battlePlayerData[playerName]?.aura;
                if (playerAura) {
                    const auraHrid = playerAura.split('/').pop();
                    const auraItemHrid = `/items/${auraHrid}`;
                    const auraName = item_hrid_to_name[auraItemHrid] || auraHrid;
                    const transferAuraName = gmCnName(auraName, '光环');
                    dataHtml += `
                    <div style="margin-top: 0.625rem; text-align: center;">
                    <p style="color: #98a7e9; margin: 0; font-weight: bold;">${isCN ? "光环" : "光环"}: ${transferAuraName}</p></div>`;
                }

                dataHtml += `</div>`;
            });
            dataHtml += '</div>';

            // 弹窗容器
            let popup = document.createElement('div');
            popup.style.position = 'fixed';
            popup.style.top = '50%';
            popup.style.left = '50%';
            popup.style.transform = 'translate(-50%, -50%)';
            popup.style.backgroundColor = '#131419';
            popup.style.border = '0.0625rem solid #98a7e9';
            popup.style.borderRadius = '0.625rem';
            popup.style.zIndex = '10000';
            popup.style.maxWidth = '90%';

            // 水平容器
            let scrollWrapper = document.createElement('div');
            scrollWrapper.style.overflowX = 'auto';
            scrollWrapper.style.padding = '1.25rem';
            scrollWrapper.innerHTML = dataHtml;

            // 按钮区域
            let buttonContainer = document.createElement('div');
            buttonContainer.style.display = 'flex';
            buttonContainer.style.justifyContent = 'space-between';
            buttonContainer.style.padding = '0.625rem 1.25rem';
            buttonContainer.style.borderTop = '0.0625rem solid #98a7e9';
            buttonContainer.style.backgroundColor = '#1e1e2f';

            // 清除数据按钮
            let clearDataButton = document.createElement('button');
            clearDataButton.textContent = isCN ? '清除数据' : '清除数据';
            clearDataButton.style.backgroundColor = '#f44336';
            clearDataButton.style.color = 'white';
            clearDataButton.style.border = 'none';
            clearDataButton.style.padding = '0.625rem 1.25rem';
            clearDataButton.style.borderRadius = '0.3125rem';
            clearDataButton.style.cursor = 'pointer';
            clearDataButton.onclick = () => {
                if (confirm(isCN ? '确认清除所有数据？' : '确认清除所有数据？')) {
                    const edibleTools = JSON.parse(localStorage.getItem('Edible_Tools')) || {};
                    edibleTools.Combat_Data = edibleTools.Combat_Data || {};
                    edibleTools.Combat_Data.Combat_Player_Data = {};
                    localStorage.setItem('Edible_Tools', JSON.stringify(edibleTools));
                    alert(isCN ? '数据已清除！' : '数据已清除！');
                }
            };

            // 切换显示按钮
            let toggleConsumptionButton = document.createElement('button');
            toggleConsumptionButton.textContent = isCN ? '切换显示' : '切换显示';
            toggleConsumptionButton.style.backgroundColor = '#4357af';
            toggleConsumptionButton.style.color = 'white';
            toggleConsumptionButton.style.border = 'none';
            toggleConsumptionButton.style.padding = '0.625rem 1.25rem';
            toggleConsumptionButton.style.borderRadius = '0.3125rem';
            toggleConsumptionButton.style.cursor = 'pointer';

            // 切换按钮点击事件
            toggleConsumptionButton.addEventListener('click', () => {
                const itemElements = scrollWrapper.querySelectorAll('[data-alt]');
                itemElements.forEach(itemElement => {
                    const quantityElement = itemElement.querySelector('span:first-child');
                    const currentText = quantityElement.textContent.trim();
                    const altData = itemElement.getAttribute('data-alt');
                    // 交换数据
                    itemElement.setAttribute('data-alt', currentText);
                    quantityElement.textContent = altData;
                });
            });

            // 关闭按钮
            let closeButton = document.createElement('button');
            closeButton.textContent = isCN ? '关闭' : '关闭';
            closeButton.style.backgroundColor = '#4357af';
            closeButton.style.color = 'white';
            closeButton.style.border = 'none';
            closeButton.style.padding = '0.625rem 1.25rem';
            closeButton.style.borderRadius = '0.3125rem';
            closeButton.style.cursor = 'pointer';
            closeButton.onclick = () => document.body.removeChild(popup);

            // 添加按钮到容器
            buttonContainer.appendChild(clearDataButton);
            buttonContainer.appendChild(toggleConsumptionButton);
            buttonContainer.appendChild(closeButton);

            // 添加到弹窗
            popup.appendChild(scrollWrapper);
            popup.appendChild(buttonContainer);
            document.body.appendChild(popup);
        });

        // 插入按钮
        var lastTab = tabsContainer.children[tabsContainer.children.length - 1];
        tabsContainer.insertBefore(battlePlayerFoodButton, lastTab.nextSibling);

        // 按钮样式
        var style = document.createElement('style');
        style.innerHTML = `
            .Button_battlePlayerFood__custom {
                background-color: #546ddb;
                color: white;
                border-radius: 0.3125rem;
                padding: 0.3125rem 0.625rem;
                cursor: pointer;
                transition: background-color 0.3s;
            }
            .Button_battlePlayerFood__custom:hover {
                background-color: #6b84ff;
            }`;
        document.head.appendChild(style);
    }

function addBattlePlayerLootButton() {
    var tabsContainer = getCombatTabsContainer();
    var referenceTab = tabsContainer ? tabsContainer.children[1] : null;

    if (!tabsContainer || !referenceTab) {
        return;
    }

    // 如果按钮已经存在，直接返回
    if (tabsContainer.querySelector('.Button_battlePlayerLoot__custom')) {
        console.log('分赃按钮已存在');
        return;
    }

    // 创建按钮
    var battlePlayerLootButton = document.createElement('div');
    battlePlayerLootButton.className = referenceTab.className + ' Button_battlePlayerLoot__custom';
    battlePlayerLootButton.setAttribute('script_translatedfrom', 'New Action');
    battlePlayerLootButton.textContent = isCN ? "分赃" : "分赃";

    // 按钮点击事件
    battlePlayerLootButton.addEventListener('click', function() {
        const isMobile = window.innerWidth < 768; // 判断是否为移动设备
        const playerCount = Object.keys(battlePlayerLoot).length;
        let maxItemsToShow = 10; // 默认显示10个物品
        const EPH = (60 * 60 * (battleRunCount - 1) / battleDuration)

        const skillTranslation = {
            attack: isCN ? '攻击' : '攻击',
            defense: isCN ? '防御' : '防御',
            intelligence: isCN ? '智力' : '智力',
            melee: isCN ? '近战' : '近战',
            stamina: isCN ? '耐力' : '耐力',
            magic: isCN ? '魔法' : '魔法',
            ranged: isCN ? '远程' : '远程',
        };

        if (isMobile) {
            if (playerCount === 3) {
                maxItemsToShow = 3;
            } else if (playerCount === 2) {
                maxItemsToShow = 5;
            } else if (playerCount === 1) {
                maxItemsToShow = 10;
            } else if (playerCount > 3) {
                maxItemsToShow = 1;
            }
        }

        const edibleTools = getEdibleToolsData();
        const combatData = edibleTools.Combat_Data;
        const currentMapData = combatData.Combat_Map_Data?.[now_battle_map];
        const combatDropData = combatData.Combat_Mob_Drop_Data || {};
        const Mob_Kill_List = {};
        if (currentMapData && combatDropData) {
            const bossWave = currentMapData.BOSS波次;

            if (bossWave === 0) {
                Object.entries(currentMapData.小怪生成).forEach(([monsterHrid, data]) => {
                    Mob_Kill_List[monsterHrid] = {
                        击杀数量: data.期望数量 * (battleRunCount - 1),
                    };
                });
            } else {
                const fullCycles = Math.floor((battleRunCount - 1) / bossWave);
                const remainingWaves = (battleRunCount - 1) % bossWave;
                const normalWaves = fullCycles * (bossWave - 1) + remainingWaves;

                Object.entries(currentMapData.小怪生成).forEach(([monsterHrid, data]) => {
                    Mob_Kill_List[monsterHrid] = {
                        击杀数量: data.期望数量 * normalWaves,
                    };
                });

                if (currentMapData.BOSS数据 && typeof currentMapData.BOSS数据 === 'object') {
                    Object.entries(currentMapData.BOSS数据).forEach(([bossHrid, bossData]) => {
                        const existing = Mob_Kill_List[bossHrid] || { 击杀数量: 0 };
                        Mob_Kill_List[bossHrid] = {
                            击杀数量: existing.击杀数量 + fullCycles,
                        };
                    });
                }
            }
            console.log(Mob_Kill_List)
        }



        let dataHtml = '<div style="display: flex; flex-direction: ' + (isMobile ? 'column' : 'row') + '; flex-wrap: nowrap; background-color: #131419; padding: ' + (isMobile ? '0.3125rem' : '0.625rem') + '; border-radius: 0.625rem; color: white;">';
        const minPrice = 10000;

        // 获取所有玩家的总计价格
        let playerPrices = [];
        for (let player in battlePlayerLoot) {
            let totalPrice = 0;
            let lootItems = battlePlayerLoot[player];
            for (let item in lootItems) {
                let bidPrice = getSpecialItemPrice(item,"bid") || 0;
                totalPrice += bidPrice * lootItems[item].数量;
            }
            playerPrices.push({ player, totalPrice });
        }

        // 找到眉笔
        let minTotalPricePlayer = null;
        if (playerPrices.length > 1) {
            minTotalPricePlayer = playerPrices.reduce((min, current) =>
                                                      current.totalPrice < min.totalPrice ? current : min
                                                     ).player;
        }
        const diffTier = battleDifficultyTier || 0;
        // 显示高价值物品
        for (let player in battlePlayerLoot) {
            const PlayerBonusData = battlePlayerData[player];
            const playerExpectDrops = {};

            const commonDropRateMultiplier = 1 + (PlayerBonusData.combatDropRate || 0);
            const rareDropRateMultiplier = 1 + (PlayerBonusData.combatRareFind || 0);
            const dropQuantityMultiplier = 1 + (PlayerBonusData.combatDropQuantity || 0);

            for (const [monsterHrid, killInfo] of Object.entries(Mob_Kill_List)) {
                const monsterDrops = combatDropData[monsterHrid];
                if (!monsterDrops) continue;

                const processDrops = (drops, isRare) => {
                    for (const drop of drops) {
                        const difficultyTierMultiplier = 1 + 0.1 * diffTier
                        const rateMultiplier = isRare ? rareDropRateMultiplier : commonDropRateMultiplier;
                        const actualRate = Math.min((drop.掉落几率+drop.难度掉率*diffTier) * rateMultiplier * difficultyTierMultiplier, 1);
                        if (actualRate<0) continue;
                        const actualQuantity = drop.掉落数量 * dropQuantityMultiplier / playerCount;

                        const expected = killInfo.击杀数量 * actualRate * actualQuantity;

                        if (expected > 0) {
                            const key = drop.掉落物名称;
                            playerExpectDrops[key] = (playerExpectDrops[key] || 0) + expected;
                        }
                    }
                }

                if (monsterDrops.普通掉落) processDrops(monsterDrops.普通掉落, false);
                if (monsterDrops.稀有掉落) processDrops(monsterDrops.稀有掉落, true);
            }
            let totalExpectPrice = 0;
            for (const [itemName, expectedQuantity] of Object.entries(playerExpectDrops)) {
                const unitPrice = getSpecialItemPrice(itemName, 'bid');
                if (unitPrice !== null) {
                    const taxFactor = Edible_Tools_Set.enableMarketTaxCalculation && !(itemName in specialItemPrices) ? 0.96 : 1;
                    totalExpectPrice += unitPrice * expectedQuantity * taxFactor;
                }
            }

            const formattedExpectDrops = {};
            for (const [itemHrid, value] of Object.entries(playerExpectDrops)) {
                formattedExpectDrops[itemHrid] = Number(value.toFixed(2));
            }
            console.log(formattedExpectDrops)

            //计算食物期望消耗
            let totalFoodPrice = 0;
            const playerFood = battlePlayerFood[player];
            const playerCombatData = edibleTools.Combat_Data.Combat_Player_Data[player]?.Food_Data?.Statistics;

            for (let foodName in playerFood) {
                if (foodName === 'drinkConcentration') continue;

                const foodPrice = getSpecialItemPrice(foodName, 'ask') || 0;
                const drinkConc = playerFood.drinkConcentration || 0;
                const unitTime = getFoodUnitTime(foodName, drinkConc, playerCombatData, playerFood[foodName].ID);
                const consumptionPerHour = 3600 / unitTime;

                const totalConsumed = consumptionPerHour * (battleDuration / 3600);
                totalFoodPrice += totalConsumed * foodPrice;
            }

            let totalPrice = 0;

            dataHtml += `<div style="flex: 1 0 auto; min-width: 6.25rem; margin: ${isMobile ? '0.3125rem 0' : '0.625rem'}; padding: ${isMobile ? '0.3125rem' : '0.625rem'}; border-radius: 0.625rem; background-color: #1e1e2f; border: 0.0625rem solid #98a7e9;">`;
            dataHtml += `<h3 style="color: white; margin: ${isMobile ? '0 0 0.3125rem 0' : '0 0 0.625rem 0'}; font-size: ${isMobile ? '0.75rem' : '1.25rem'};">${player}</h3>`;

            // 计算总价格
            let lootItems = battlePlayerLoot[player];
            for (let item in lootItems) {
                let bidPrice = getSpecialItemPrice(item,"bid") || 0;
                totalPrice += bidPrice * lootItems[item].数量;
            }
            // 显示总计价格
            if (totalPrice > 0 && playerCount <= 3) {
                let color = '#4CAF50';
                if (player === minTotalPricePlayer) {
                    color = '#FF0000';
                }

                // 计算每天价格
                const pricePerDay = formatPrice((60 * 60 * 24 * totalPrice) / battleDuration);
                const ExpectPricePerDay = formatPrice((60 * 60 * 24 * totalExpectPrice) / battleDuration);
                const expectedProfit = totalExpectPrice - totalFoodPrice;
                const expectedProfitPerDay = (60 * 60 * 24 * expectedProfit) / battleDuration;

                dataHtml += `
                        <div style="color: ${color}; font-weight: bold; font-size: ${isMobile ? '0.625rem' : '1rem'}; margin: ${isMobile ? '0.125rem 0' : '0.625rem 0'};">
                            <div style="margin-bottom: ${isMobile ? '0.25rem' : '0.5rem'};">
                                ${isCN ? '总计价值' : '总计价值'}: ${formatPrice(totalPrice)}<br>
                                ${isCN ? '每天收入' : '每天收入'}: ${pricePerDay}/天
                            </div>
                            ${totalExpectPrice > 0 ? `
                                <div style="height: 0.0625rem; background: #98a7e9; margin: ${isMobile ? '0.1875rem 0' : '0.375rem 0'}; "></div>
                                <div style="color: ${totalPrice > totalExpectPrice ? '#4CAF50':'#FF0000'}; margin-bottom: ${isMobile ? '0.25rem' : '0.5rem'};">
                                    ${(!isMobile) ? `${isCN ? '期望产值' : '期望产值'}: ${formatPrice(totalExpectPrice)}<br>` : ''}
                                    ${isCN ? '期望日入' : '期望日入'}: ${ExpectPricePerDay}/天<br>
                                    ${isCN ? '期望日利' : '期望日利'}: ${formatPrice(expectedProfitPerDay)}/天
                                </div>
                            ` : ''}
                        </div>`;
                }

                let maxSkill = null;
                let maxXp = 0;
                let totalXp = 0;
                if (battlePlayerData[player]?.skillexp) {
                    for (let skill in battlePlayerData[player].skillexp) {
                        let xp = battlePlayerData[player].skillexp[skill];
                        if (xp > maxXp) {
                            maxXp = xp;
                            maxSkill = skill;
                        }
                        totalXp += xp
                    }
                }
                const xpPerHours = formatPrice((60 * 60 * maxXp) / battleDuration);
                const totalXpPerHours = formatPrice((60 * 60 * totalXp) / battleDuration);
                const translatedSkillName = skillTranslation[maxSkill] || maxSkill;

                dataHtml += `
                <div style="height: 0.0625rem; background: #98a7e9; margin: ${isMobile ? '0.1875rem 0' : '0.375rem 0'}; "></div>
                <div style="color: #FFC107; font-size: ${isMobile ? '0.625rem' : '1rem'}; font-weight: bold; margin: ${isMobile ? '0.125rem 0' : '0.625rem 0'};">
                    ${isCN ? `${translatedSkillName}经验` : `${translatedSkillName}经验`}: ${xpPerHours}/时<br>
                    ${isCN ? `总计经验` : `总计经验`}: ${totalXpPerHours}/时<br>
                    ${(() => {
                        const info = maxSkill ? getLevelUpInfo(player, maxSkill) : null;
                        if (!info) return '';
                        const eta = info.etaSeconds !== null
                            ? `${isCN ? '预计' : '预计'} ${formatSeconds(info.etaSeconds)}${isCN ? '后升级' : ''} (${formatEtaClock(info.etaSeconds)})`
                            : (isCN ? '升级时间待战斗数据' : '升级时间待战斗数据');
                        return `${isCN ? '当前' : '当前'} ${info.level} · ${eta}<br>`;
                    })()}
                </div>`;

                let sortedItems = Object.keys(lootItems)
                .map(item => {
                    let bidPrice = getSpecialItemPrice(item, "bid") || 0;
                    return {
                        item,
                        bidPrice,
                        quantity: lootItems[item].数量
                    };
                })
                .filter(item => item.bidPrice >= 10000)
                .sort((a, b) => b.bidPrice - a.bidPrice);

                let maxQuantityLength = Math.max(...sortedItems.map(item => item.quantity.toString().length));

                for (let i = 0; i < Math.min(sortedItems.length, maxItemsToShow); i++) {
                    let item = sortedItems[i].item;
                    let bidPrice = sortedItems[i].bidPrice;
                    let quantity = sortedItems[i].quantity;

                    // 创建图标
                    let svgIcon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                    svgIcon.setAttribute('width', isMobile ? '0.75rem' : '1.25rem');
                    svgIcon.setAttribute('height', isMobile ? '0.75rem' : '1.25rem');
                    svgIcon.style.marginRight = '0.1875rem';
                    svgIcon.style.verticalAlign = 'middle';

                    let useElement = document.createElementNS('http://www.w3.org/2000/svg', 'use');
                    useElement.setAttribute('href', `${item_icon_url}#${lootItems[item].ID.split('/').pop()}`);
                    svgIcon.appendChild(useElement);

                    // 显示物品数量、图标和名称
                    dataHtml += `
					<div style="display: flex; align-items: center; background-color: #2c2e45; border-radius: 0.3125rem; padding: ${isMobile ? '0.1875rem' : '0.5rem'}; margin-bottom: ${isMobile ? '0.1875rem' : '0.5rem'}; border: 0.0625rem solid #98a7e9; white-space: nowrap; flex-shrink: 0;">
							<span style="color: white; margin-right: 0.1875rem; min-width: ${isMobile ? maxQuantityLength * 0.3125 : maxQuantityLength * 0.5}rem; text-align: center; font-size: ${isMobile ? '0.625rem' : '1rem'}; line-height: 1.2;">${quantity}</span>
						${svgIcon.outerHTML}
						<span style="color: white; white-space: nowrap; font-size: ${isMobile ? '0.625rem' : '1rem'}; line-height: 1.2;">${gmCnName(item, '未知物品')}</span>
					</div>`;
                }
                dataHtml += '</div>';
            }
            dataHtml += '</div>';

            // 创建弹窗
            let popup = document.createElement('div');
            popup.style.position = 'fixed';
            popup.style.top = '50%';
            popup.style.left = '50%';
            popup.style.transform = 'translate(-50%, -50%)';
            popup.style.backgroundColor = '#131419';
            popup.style.border = '0.0625rem solid #98a7e9';
            popup.style.padding = isMobile ? '0.625rem 0.625rem 0.625rem' : '1.25rem 1.25rem 1.25rem';
            popup.style.borderRadius = '0.625rem';
            popup.style.zIndex = '10000';
            popup.style.maxWidth = '90%';
            popup.style.maxHeight = '90%';
            popup.style.overflowX = 'auto';
            popup.style.overflowY = 'auto';
            popup.style.whiteSpace = 'nowrap';
            popup.innerHTML = dataHtml;

            const newElement = document.createElement('div');
            newElement.textContent = `每小时 ${EPH.toFixed(1)} 场 · 已打 ${formatSeconds(battleDuration)}`;
            newElement.style.position = 'absolute';
            newElement.style.top = '0';
            newElement.style.left = '50%';
            newElement.style.transform = 'translateX(-50%)';
            newElement.style.height = isMobile ? '0.625rem' : '1.25rem';
            newElement.style.minWidth = isMobile ? '5rem' : '10rem';
            newElement.style.display = 'flex';
            newElement.style.alignItems = 'center';
            newElement.style.justifyContent = 'center';
            newElement.style.backgroundColor = '#4357af';
            newElement.style.borderRadius = '0 0 0.3125rem 0.3125rem';
            newElement.style.fontSize = isMobile ? '0.5rem' : '1rem';
            newElement.style.color = 'white';
            newElement.style.fontWeight = 'bold';
            newElement.style.lineHeight = '1';
            newElement.style.zIndex = '1';

            // 添加关闭按钮
            let closeButton = document.createElement('button');
            closeButton.textContent = '关闭';
            closeButton.style.position = 'sticky';
            closeButton.style.bottom = '0';
            closeButton.style.display = 'block';
            closeButton.style.margin = '0.3125rem auto 0 auto';
            closeButton.style.backgroundColor = '#4357af';
            closeButton.style.color = 'white';
            closeButton.style.border = 'none';
            closeButton.style.padding = isMobile ? '0.3125rem 0.625rem' : '0.625rem 1.25rem';
            closeButton.style.borderRadius = '0.3125rem';
            closeButton.style.cursor = 'pointer';
            closeButton.style.fontSize = isMobile ? '0.75rem' : '0.875rem';
            closeButton.onclick = function() {
                document.body.removeChild(popup);
            };
            popup.appendChild(newElement);
            popup.appendChild(closeButton);
            document.body.appendChild(popup);
        });

        // 将按钮插入到最后一个标签后面
        var lastTab = tabsContainer.children[tabsContainer.children.length - 1];
        tabsContainer.insertBefore(battlePlayerLootButton, lastTab.nextSibling);

        // 添加按钮样式
        var style = document.createElement('style');
        style.innerHTML = `
			.Button_battlePlayerLoot__custom {
				background-color: #db5454;
				color: white;
				border-radius: 0.3125rem;
					padding: 0.3125rem 0.625rem;
				cursor: pointer;
				transition: background-color 0.3s ease;
			}
			.Button_battlePlayerLoot__custom:hover {
				background-color: #ff6b6b;
			}
		`;
        document.head.appendChild(style);
    }


    function buildLevelUpHtml() {
        const isMobile = window.innerWidth < 768;
        const players = Object.keys(battlePlayerData || {}).length > 0
            ? Object.keys(battlePlayerData)
            : Object.keys(skillStateByPlayer || {});
        players.sort((a, b) => (b === currentPlayerName) - (a === currentPlayerName));
        let dataHtml = '<div style="display:flex;flex-direction:' + (isMobile ? 'column' : 'row')
            + ';flex-wrap:nowrap;background-color:#131419;padding:' + (isMobile ? '0.3125rem' : '0.625rem')
            + ';border-radius:0.625rem;color:white;">';
        let anyInfo = false;
        for (const player of players) {
            const rows = [];
            for (const skill of COMBAT_SKILLS) {
                const info = getLevelUpInfo(player, skill);
                const gained = battlePlayerData[player]?.skillexp?.[skill] || 0;
                const rate = (battleDuration > 0 && gained > 0) ? 3600 * gained / battleDuration : 0;
                if (!info && rate <= 0) continue;
                rows.push({ skill, info, rate });
            }
            if (rows.length === 0) continue;
            anyInfo = true;
            rows.sort((a, b) => b.rate - a.rate);
            const main = rows[0];
            dataHtml += `<div style="flex:1 0 auto;min-width:11rem;margin:${isMobile ? '0.3125rem 0' : '0.625rem'};padding:${isMobile ? '0.5rem' : '0.625rem'};border-radius:0.625rem;background-color:#1e1e2f;border:0.0625rem solid #98a7e9;">`;
            dataHtml += `<h3 style="color:white;margin:0 0 0.5rem 0;font-size:${isMobile ? '0.85rem' : '1.25rem'};">${player} · 战斗升级</h3>`;
            if (main.info && main.info.etaSeconds !== null) {
                dataHtml += `<div style="color:#FFC107;font-weight:bold;font-size:${isMobile ? '0.8rem' : '1rem'};margin-bottom:0.5rem;">`
                    + `${COMBAT_SKILL_CN[main.skill] || main.skill} 等级${main.info.level} → ${main.info.level + 1}：`
                    + `预计 ${formatSeconds(main.info.etaSeconds)}后 (${formatEtaClock(main.info.etaSeconds)})</div>`;
            } else if (!battleDuration) {
                dataHtml += `<div style="color:#f2d38a;font-size:${isMobile ? '0.75rem' : '0.9rem'};margin-bottom:0.5rem;">还没抓到战斗数据，先打一会儿再点，预计时间会出来</div>`;
            }
            for (const r of rows) {
                const name = COMBAT_SKILL_CN[r.skill] || r.skill;
                const lvl = r.info ? `等级${r.info.level}` : '等级?';
                const rateTxt = r.rate > 0 ? `${formatPrice(r.rate)}/时` : '—/时';
                const remainTxt = r.info && r.info.remaining !== null ? `还差 ${formatPrice(r.info.remaining)}` : '';
                const etaTxt = r.info && r.info.etaSeconds !== null ? `${formatSeconds(r.info.etaSeconds)} (${formatEtaClock(r.info.etaSeconds)})` : '待数据';
                const isMain = r === main;
                dataHtml += `<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:0.35rem 0.75rem;background-color:#2c2e45;border-radius:0.3125rem;padding:${isMobile ? '0.3rem 0.5rem' : '0.5rem'};margin-bottom:0.35rem;border:0.0625rem solid ${isMain ? '#FFC107' : '#98a7e9'};white-space:nowrap;font-size:${isMobile ? '0.75rem' : '0.95rem'};">`
                    + `<span style="color:${isMain ? '#FFC107' : 'white'};font-weight:${isMain ? 'bold' : 'normal'};">${name} ${lvl}</span>`
                    + `<span style="color:#aeb8e8;">${rateTxt}</span>`
                    + `<span style="color:#aeb8e8;">${remainTxt}</span>`
                    + `<span style="color:#4CAF50;font-weight:bold;">${etaTxt}</span></div>`;
            }
            dataHtml += '</div>';
        }
        if (!anyInfo) {
            dataHtml += `<div style="padding:1rem;color:#f2d38a;">还没抓到技能数据：刷新游戏页，等状态点变绿、打一会儿战斗再点「升级」。</div>`;
        }
        dataHtml += '</div>';
        dataHtml += '<div style="color:#8b96c9;font-size:0.7rem;text-align:center;margin-top:0.35rem;">实时更新：每场战斗获得经验后自动重算</div>';
        return dataHtml;
    }
    function openLevelUpPopup() {
        if (gmLevelUpPopupEl && gmLevelUpPopupEl.isConnected) { gmLevelUpRefresh(); return; }
        let popup = document.createElement('div');
        popup.style.cssText = 'position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);'
            + 'background-color:#131419;border:0.0625rem solid #98a7e9;padding:0.625rem;'
            + 'border-radius:0.625rem;z-index:10000;max-width:94%;max-height:90%;overflow:auto;';
        let body = document.createElement('div');
        body.id = 'gm-levelup-body';
        body.innerHTML = buildLevelUpHtml();
        popup.appendChild(body);
        let closeButton = document.createElement('button');
        closeButton.textContent = '关闭';
        closeButton.style.cssText = 'display:block;margin:0.5rem auto 0 auto;background-color:#4357af;color:white;'
            + 'border:none;padding:0.4rem 1.25rem;border-radius:0.3125rem;cursor:pointer;font-size:0.875rem;';
        closeButton.onclick = function () { gmLevelUpPopupEl = null; popup.remove(); };
        popup.appendChild(closeButton);
        document.body.appendChild(popup);
        gmLevelUpPopupEl = popup;
    }

    /* ===== 「升级」按钮：战斗技能升级时间 ===== */
    function addBattlePlayerLevelUpButton() {
        var tabsContainer = getCombatTabsContainer();
        var referenceTab = tabsContainer ? tabsContainer.children[1] : null;
        if (!tabsContainer || !referenceTab) return;
        if (tabsContainer.querySelector('.Button_battleLevelUp__custom')) return;

        var btn = document.createElement('div');
        btn.className = referenceTab.className + ' Button_battleLevelUp__custom';
        btn.setAttribute('script_translatedfrom', 'New Action');
        btn.textContent = isCN ? "升级" : "升级";
        btn.addEventListener('click', function () { openLevelUpPopup(); });
        var lastTab = tabsContainer.children[tabsContainer.children.length - 1];
        tabsContainer.insertBefore(btn, lastTab.nextSibling);
    }


})();
})();

/* ===== 嵌入引擎（模块隔离：各自 try/catch，开关状态读 GM 模块开关，切换后刷新生效） =====
   HIT：MWI-Hit-Tracker v1.2.5 by Artintel，MIT，Greasy Fork 535181 原版移植，视觉精简见下方覆盖样式。
   战斗动画/生活小窗：牛牛动起来 v0.21.96 by wow121，MIT，素材 CDN 加载不内嵌。 */
(function () {
    var mods = {};
    try { mods = JSON.parse(localStorage.getItem('mwi_collection_modules') || '{}'); } catch (e) {}
    var g = typeof globalThis !== 'undefined' ? globalThis : window;
    if (typeof g.GM_unregisterMenuCommand !== 'function') g.GM_unregisterMenuCommand = function () {};
    if (typeof g.GM_xmlhttpRequest !== 'function' && g.GM && g.GM.xmlHttpRequest) g.GM_xmlhttpRequest = g.GM.xmlHttpRequest;
    if (typeof g.unsafeWindow === 'undefined') { try { g.unsafeWindow = window; } catch (e) {} }
    window.__gmEmbedded = { hit: mods.hit !== false, stage: mods.stage === true };
    if (mods.hit !== false) {
        try {
            var st = document.createElement('style');
            st.textContent = 'canvas{ }';
            (document.head || document.documentElement).appendChild(st);
        } catch (e) {}
        try { 

(function() {
    'use strict';

    const isZHInGameSetting = localStorage.getItem("i18nextLng")?.toLowerCase()?.startsWith("zh"); // 获取游戏内设置语言
    let isZH = isZHInGameSetting; // MWITools 本身显示的语言默认由游戏内设置语言决定

    /*
    const lineColor = [
        "rgba(255, 99, 132, 1)", // 浅粉色
        "rgba(54, 162, 235, 1)", // 浅蓝色
        "rgba(255, 206, 86, 1)", // 浅黄色
        "rgba(75, 192, 192, 1)", // 浅绿色
        "rgba(153, 102, 255, 1)", // 浅紫色
        "rgba(255, 159, 64, 1)", // 浅橙色
        "rgba(255, 0, 0, 1)", // 敌人攻击颜色
    ];
    const filterColor = [
        "rgba(255, 99, 132, 0.8)", // 浅粉色
        "rgba(54, 162, 235, 0.8)", // 浅蓝色
        "rgba(255, 206, 86, 0.8)", // 浅黄色
        "rgba(75, 192, 192, 0.8)", // 浅绿色
        "rgba(153, 102, 255, 0.8)", // 浅紫色
        "rgba(255, 159, 64, 0.8)", // 浅橙色
        "rgba(255, 0, 0, 0.8)", // 敌人攻击颜色
    ];
    */
    let settingsMap = {
        tracker0 : {
            id: "tracker0",
            desc: isZH ? "启用玩家 #1 伤害线":"Enable player #1 damage line",
            isTrue: true,
            descH: isZH ? "启用玩家 #1 治疗线":"Enable player #1 healing line",
            isTrueH: true,
            r: 255,
            g: 99,
            b: 132,
        },
        tracker1 : {
            id: "tracker1",
            desc: isZH ? "启用玩家 #2 伤害线":"Enable player #2 damage line",
            isTrue: true,
            descH: isZH ? "启用玩家 #2 治疗线":"Enable player #2 healing line",
            isTrueH: true,
            r: 54,
            g: 162,
            b: 235,
        },
        tracker2 : {
            id: "tracker2",
            desc: isZH ? "启用玩家 #3 伤害线":"Enable player #3 damage line",
            isTrue: true,
            descH: isZH ? "启用玩家 #3 治疗线":"Enable player #3 healing line",
            isTrueH: true,
            r: 255,
            g: 206,
            b: 86,
        },
        tracker3 : {
            id: "tracker3",
            desc: isZH ? "启用玩家 #4 伤害线":"Enable player #4 damage line",
            isTrue: true,
            descH: isZH ? "启用玩家 #4 治疗线":"Enable player #4 healing line",
            isTrueH: true,
            r: 75,
            g: 192,
            b: 192,
        },
        tracker4 : {
            id: "tracker4",
            desc: isZH ? "启用玩家 #5 伤害线":"Enable player #5 damage line",
            isTrue: true,
            descH: isZH ? "启用玩家 #5 治疗线":"Enable player #5 healing line",
            isTrueH: true,
            r: 153,
            g: 102,
            b: 255,
        },
        tracker6 : {
            id: "tracker6",
            desc: isZH ? "启用敌人伤害线":"Enable enemies damage line",
            isTrue: true,
            descH: isZH ? "启用敌人治疗线":"Enable enemies healing line",
            isTrueH: true,
            r: 255,
            g: 0,
            b: 0,
        },
        missedLine : {
            id: "missedLine",
            desc: isZH ? "启用被闪避的攻击线":"Enable missed attack line",
            isTrue: true,
        },
        moreEffect : {
            id: "moreEffect",
            desc: isZH ? "特效拓展：击中时有粒子效果和目标震动":"Effects extension: particle effects & Target shake on hit",
            isTrue: true,
        }
    };
    readSettings();

    /* 脚本设置面板 */
    const waitForSetttins = () => {
        const targetNode = document.querySelector("div.SettingsPanel_profileTab__214Bj");
        if (targetNode) {
            if (!targetNode.querySelector("#tracker_settings")) {
                targetNode.insertAdjacentHTML("beforeend", `<div id="tracker_settings"></div>`);
                const insertElem = targetNode.querySelector("div#tracker_settings");
                insertElem.insertAdjacentHTML(
                    "beforeend",
                    `<div style="float: left; color: orange">${
                        isZH ? "MWI-Hit-Tracker 设置 ：" : "MWI-Hit-Tracker Settings: "
                    }</div></br>`
                );

                for (const setting of Object.values(settingsMap)) {
                    if (/^tracker\d$/.test(setting.id)){
                        insertElem.insertAdjacentHTML(
                            "beforeend",
                            `<div class="tracker-option"><input type="checkbox" data-number="${setting.id}" data-param="isTrue" ${setting.isTrue ? "checked" : ""}></input>
                        <span style="margin-right:5px">${setting.desc}</span>
                        <input type="checkbox" data-number="${setting.id}" data-param="isTrueH" ${setting.isTrueH ? "checked" : ""}></input>
                        <span style="margin-right:5px">${setting.descH}</span>
                        <div class="color-preview" id="colorPreview_${setting.id}"></div>${isZH ? "←点击自定义颜色" : "←click to customize color"}</div>`
                        );
                        // 颜色自定义
                        const colorPreview = document.getElementById('colorPreview_'+setting.id);
                        let currentColor = { r: setting.r, g: setting.g, b: setting.b };

                        // 点击打开颜色选择器
                        colorPreview.addEventListener('click', () => {
                            const settingColor = { r: settingsMap[setting.id].r, g: settingsMap[setting.id].g, b: settingsMap[setting.id].b }
                            const modal = createColorPicker(settingColor, (newColor) => {
                                currentColor = newColor;
                                settingsMap[setting.id].r = newColor.r;
                                settingsMap[setting.id].g = newColor.g;
                                settingsMap[setting.id].b = newColor.b;
                                localStorage.setItem("tracker_settingsMap", JSON.stringify(settingsMap));
                                updatePreview();
                            });
                            document.body.appendChild(modal);
                        });

                        function updatePreview() {
                            colorPreview.style.backgroundColor = `rgb(${currentColor.r},${currentColor.g},${currentColor.b})`;
                        }

                        updatePreview();
                        function createColorPicker(initialColor, callback) {
                            // 创建弹窗容器
                            const backdrop = document.createElement('div');
                            backdrop.className = 'modal-backdrop';

                            const modal = document.createElement('div');
                            modal.className = 'color-picker-modal';

                            // 颜色预览
                            //const preview = document.createElement('div');
                            //preview.className = 'color-preview';
                            //preview.style.height = '100px';
                            // 创建SVG容器
                            const preview = document.createElementNS("http://www.w3.org/2000/svg", "svg");
                            preview.setAttribute("width", "200");
                            preview.setAttribute("height", "150");
                            preview.style.display = 'block';
                            // 创建抛物线路径
                            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
                            Object.assign(path.style, {
                                strokeWidth: '5px',
                                fill: 'none',
                                strokeLinecap: 'round',
                            });
                            path.setAttribute("d", "M 0 130 Q 100 0 200 130");
                            preview.appendChild(path);

                            // 颜色控制组件
                            const controls = document.createElement('div');
                            ['r', 'g', 'b'].forEach(channel => {
                                const container = document.createElement('div');
                                container.className = 'slider-container';

                                // 标签
                                const label = document.createElement('label');
                                label.textContent = channel.toUpperCase() + ':';
                                label.style.color = "white";

                                // 滑块
                                const slider = document.createElement('input');
                                slider.type = 'range';
                                slider.min = 0;
                                slider.max = 255;
                                slider.value = initialColor[channel];

                                // 输入框
                                const input = document.createElement('input');
                                input.type = 'number';
                                input.min = 0;
                                input.max = 255;
                                input.value = initialColor[channel];
                                input.style.width = '60px';

                                // 双向绑定
                                const updateChannel = (value) => {
                                    value = Math.min(255, Math.max(0, parseInt(value) || 0));
                                    slider.value = value;
                                    input.value = value;
                                    currentColor[channel] = value;
                                    path.style.stroke = getColorString(currentColor);
                                };

                                slider.addEventListener('input', (e) => updateChannel(e.target.value));
                                input.addEventListener('change', (e) => updateChannel(e.target.value));

                                container.append(label, slider, input);
                                controls.append(container);
                            });

                            // 操作按钮
                            const actions = document.createElement('div');
                            actions.className = 'modal-actions';

                            const confirmBtn = document.createElement('button');
                            confirmBtn.textContent = isZH ? '确定':'OK';
                            confirmBtn.onclick = () => {
                                callback(currentColor);
                                backdrop.remove();
                            };

                            const cancelBtn = document.createElement('button');
                            cancelBtn.textContent = isZH ? '取消':'Cancel';
                            cancelBtn.onclick = () => backdrop.remove();

                            actions.append(cancelBtn, confirmBtn);

                            // 组装弹窗
                            const getColorString = (color) =>
                            `rgb(${color.r},${color.g},${color.b})`;

                            path.style.stroke = getColorString(settingsMap[setting.id]);
                            modal.append(preview, controls, actions);
                            backdrop.append(modal);

                            // 点击背景关闭
                            backdrop.addEventListener('click', (e) => {
                                if (e.target === backdrop) backdrop.remove();
                            });

                            return backdrop;
                        }
                    }else{
                        insertElem.insertAdjacentHTML(
                            "beforeend",
                            `<div class="tracker-option"><input type="checkbox" data-number="${setting.id}" data-param="isTrue" ${setting.isTrue ? "checked" : ""}></input>
                        <span style="margin-right:5px">${setting.desc}</span></div>`
                        );
                    }
                }

                insertElem.addEventListener("change", saveSettings);
            }
        }
        setTimeout(waitForSetttins, 500);
    };
    waitForSetttins();

    function saveSettings() {
        for (const checkbox of document.querySelectorAll("div#tracker_settings input")) {
            settingsMap[checkbox.dataset.number][checkbox.dataset.param] = checkbox.checked;
            localStorage.setItem("tracker_settingsMap", JSON.stringify(settingsMap));
        }
    }

    function readSettings() {
        const ls = localStorage.getItem("tracker_settingsMap");
        if (ls) {
            const lsObj = JSON.parse(ls);
            for (const option of Object.values(lsObj)) {
                if (settingsMap.hasOwnProperty(option.id)) {
                    settingsMap[option.id].isTrue = option.isTrue;
                    settingsMap[option.id].isTrueH = option.isTrueH;
                    settingsMap[option.id].r = option.r;
                    settingsMap[option.id].g = option.g;
                    settingsMap[option.id].b = option.b;
                }
            }
        }
    }

    let monstersHP = [];
    let monstersMP = [];
    let monstersDmgCounter = [];
    let playersHP = [];
    let playersMP = [];
    let playersDmgCounter = [];
    hookWS();

    function hookWS() {
        const dataProperty = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data");
        const oriGet = dataProperty.get;

        dataProperty.get = hookedGet;
        Object.defineProperty(MessageEvent.prototype, "data", dataProperty);

        function hookedGet() {
            const socket = this.currentTarget;
            if (!(socket instanceof WebSocket)) {
                return oriGet.call(this);
            }
            if (socket.url.indexOf("api.milkywayidle.com/ws") <= -1 && socket.url.indexOf("api-test.milkywayidle.com/ws") <= -1 && socket.url.indexOf("api.milkywayidlecn.com/ws") <= -1 && socket.url.indexOf("api-test.milkywayidlecn.com/ws") <= -1) {
                return oriGet.call(this);
            }

            const message = oriGet.call(this);
            Object.defineProperty(this, "data", { value: message }); // Anti-loop

            return handleMessage(message);
        }
    }

    // 创建Toast函数
    function showToast(message, duration = 5000) {
        // 创建Toast元素
        const toast = document.createElement('div');
        toast.textContent = message;
        toast.style.position = 'fixed';
        toast.style.left = '50%';
        toast.style.bottom = '50px';
        toast.style.transform = 'translateX(-50%)';
        toast.style.backgroundColor = 'rgba(60, 60, 60, 0.8)';
        toast.style.color = 'white';
        toast.style.padding = '12px 24px';
        toast.style.borderRadius = '4px';
        toast.style.zIndex = '9999';
        toast.style.transition = 'opacity 0.3s ease';
        toast.style.opacity = '0';

        // 添加到body
        document.body.appendChild(toast);

        // 触发重绘
        void toast.offsetWidth;

        // 显示Toast
        toast.style.opacity = '1';

        // 自动消失
        setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => {
                document.body.removeChild(toast);
            }, 300);
        }, duration);
    }

    // 动画效果
    const AnimationManager = {
        maxPaths: 50, // 最大同时存在path数
        activePaths: new Set(), // 当前活动路径集合
        isCoolingDown: false, // 冷却状态标志
        coolDownTimer: null, // 冷却计时器

        canCreate() {
            // 冷却期间禁止创建
            if (this.isCoolingDown) return false;
            // 超载进入冷却
            if (this.activePaths.size >= this.maxPaths) {
                this.triggerCoolDown();
                return false;
            }
            // 数量检查
            return this.activePaths.size < this.maxPaths;
        },

        addPath(path) {
            this.activePaths.add(path);
        },

        removePath(path) {
            this.activePaths.delete(path);
        },

        triggerCoolDown() {
            // 清除所有现有路径
            this.activePaths.clear();
            const svg = document.getElementById('svg-container');
            if(svg && svg !== undefined) {
                svg.innerHTML = '';
            }
            // 设置冷却状态
            showToast(isZH?'动画超过限制数'+this.maxPaths+'，进入5秒冷却':'Animation limit reached ('+this.maxPaths+'), entering 5s cooldown');
            this.isCoolingDown = true;

            // 清除现有计时器（防止重复调用）
            if (this.coolDownTimer) {
                clearTimeout(this.coolDownTimer);
            }

            // 设置5秒冷却计时器
            this.coolDownTimer = setTimeout(() => {
                this.isCoolingDown = false;
                this.coolDownTimer = null;
            }, 5000);
        }
    };

    function getElementCenter(element) {
        const rect = element.getBoundingClientRect();
        if (element.innerText.trim() === '') {
            return {
                x: rect.left + rect.width/2,
                y: rect.top
            };
        }
        return {
            x: rect.left + rect.width/2,
            y: rect.top + rect.height/2
        };
    }

    function createParabolaPath(startElem, endElem, reversed = false) {
        const start = getElementCenter(startElem);
        const end = getElementCenter(endElem);

        // 弧度调整位置（修改这个数值控制弧度）
        //const curveHeight = -120; // 数值越大弧度越高（负值向上弯曲）
        const curveRatio = reversed ? 4:2.5;
        const curveHeight = -Math.abs(start.x - end.x)/curveRatio;

        const controlPoint = {
            x: (start.x + end.x) / 2,
            y: Math.min(start.y, end.y) + curveHeight // 调整这里
        };

        if (reversed) {return `M ${end.x} ${end.y} Q ${controlPoint.x} ${controlPoint.y}, ${start.x} ${start.y}`;}
        return `M ${start.x} ${start.y} Q ${controlPoint.x} ${controlPoint.y}, ${end.x} ${end.y}`;
    }

    function createEffect(startElem, endElem, hpDiff, index, reversed = false) {
        // 尝试定位目标
        let hitTarget = undefined;
        let hitDamage = undefined;
        if (reversed) {
            if (hpDiff >= 0) {
                hitTarget = startElem.querySelector('.FullAvatar_fullAvatar__3RB2h');
            }
            const dmgDivs = startElem.querySelector('.CombatUnit_splatsContainer__2xcc0').querySelectorAll('div'); // 获取所有 div
            for (const div of dmgDivs) {
                if (div.innerText.trim() === '') {
                    startElem = div;
                    hitDamage = div;
                    break;
                }
            }
        } else {
            if (hpDiff >= 0) {
                hitTarget = endElem.querySelector('.CombatUnit_monsterIcon__2g3AZ');
            }
            const dmgDivs = endElem.querySelector('.CombatUnit_splatsContainer__2xcc0').querySelectorAll('div'); // 获取所有 div
            for (const div of dmgDivs) {
                if (div.innerText.trim() === '') {
                    endElem = div;
                    hitDamage = div;
                    break;
                }
            }
        }

        let strokeWidth = '1px';
        let filterWidth = '1px';
        let explosionSize = 1;
        // 治疗的粗细度因子翻倍
        const hpDiffCoeff = hpDiff > 0 ? hpDiff : (-2*hpDiff);
        if (hpDiffCoeff >= 1000){
            strokeWidth = '5px';
            filterWidth = '6px';
            explosionSize = 6;
        } else if (hpDiffCoeff >= 700) {
            strokeWidth = '4px';
            filterWidth = '5px';
            explosionSize = 5;
        } else if (hpDiffCoeff >= 500) {
            strokeWidth = '3px';
            filterWidth = '4px';
            explosionSize = 4;
        } else if (hpDiffCoeff >= 300) {
            strokeWidth = '2px';
            filterWidth = '3px';
            explosionSize = 3;
        } else if (hpDiffCoeff >= 100) {
            filterWidth = '2px';
            explosionSize = 2;
        }

        const svg = document.getElementById('svg-container');
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");

        if (reversed) {index = 6;}
        const trackerSetting = settingsMap["tracker"+index];
        const lineColor = "rgba("+trackerSetting.r+", "+trackerSetting.g+", "+trackerSetting.b+", 1)";
        const filterColor = "rgba("+trackerSetting.r+", "+trackerSetting.g+", "+trackerSetting.b+", 0.8)";
        Object.assign(path.style, {
            stroke: lineColor,
            strokeWidth: strokeWidth,
            fill: 'none',
            strokeLinecap: 'round',
            filter: 'drop-shadow(0 0 '+filterWidth+' '+filterColor+')'
        });
        const pathD = createParabolaPath(startElem, endElem, reversed);
        path.setAttribute('d', pathD);
        // 入场动画
        const length = path.getTotalLength();
        path.style.strokeDasharray = length;
        path.style.strokeDashoffset = length;
        path.style.opacity = '1';

        svg.appendChild(path);
        // 注册到管理器
        AnimationManager.addPath(path);
        // 移除逻辑
        const cleanUp = () => {
            try {
                if (path.parentNode) {
                    svg.removeChild(path);
                }
                AnimationManager.removePath(path);
            } catch(e) {
                console.error('Svg path cleanup error:', e);
            }
        };
        // 绘制动画
        const endXY = pathD.split(', ')[1].split(' ');
        if (hpDiff === 0) {
            requestAnimationFrame(() => {
                path.style.transition = 'stroke-dashoffset 0.1s linear, opacity 0.3s linear';
                path.style.strokeDashoffset = '0';
                path.style.opacity = '0.4';
            });
            createMissEffect(hitDamage);
        } else {
            requestAnimationFrame(() => {
                path.style.transition = 'stroke-dashoffset 0.1s linear';
                path.style.strokeDashoffset = '0';
                // 添加动画结束监听
                path.addEventListener('transitionend', () => {
                    createHitEffect({x:endXY[0], y:endXY[1]}, svg, path, hitTarget, explosionSize, hitDamage);
                }, {once: true}); // 只触发一次
            });
        }
        // 自动移除
        setTimeout(() => {
            // 1. 先重置transition
            path.style.transition = 'none';

            // 2. 重新设置dasharray实现反向动画
            requestAnimationFrame(() => {
                // 保持当前可见状态
                path.style.strokeDasharray = length;
                path.style.strokeDashoffset = '0';

                // 3. 开始消失动画
                path.style.transition = 'stroke-dashoffset 0.3s cubic-bezier(0.4, 0, 1, 1)';
                path.style.strokeDashoffset = -length;

                // 4. 动画结束后移除
                const removeElement = () => {
                    //svg.removeChild(path);
                    cleanUp();
                    path.removeEventListener('transitionend', removeElement);
                };
                path.addEventListener('transitionend', removeElement);
            });
        }, 600);
        // 强制清理保护
        const forceCleanupTimer = setTimeout(cleanUp, 5000); // 5秒后强制移除
        path.addEventListener('transitionend', () => clearTimeout(forceCleanupTimer));
        // 自动移除
        //setTimeout(() => {
        //    path.style.opacity = '0';
        //    path.style.transition = 'opacity 0.1s linear';
        //    setTimeout(() => svg.removeChild(path), 500);
        //}, 800);
    }

    // Miss特效创建函数
    function createMissEffect(hitDamage) {
        if (!settingsMap.moreEffect.isTrue) {
            return null;
        }
        if (hitDamage !== undefined) {
            hitDamage.animate(
                [{ opacity: 1 }, { opacity: 0 }, { opacity: 1 }],
                {
                    duration: 600,
                    easing: 'ease-in-out'
                }
            );
        }
    }

    // 命中特效创建函数
    function createHitEffect(point, container, path, hitTarget = undefined, explosionSize = 1, hitDamage = undefined) {
        if (!settingsMap.moreEffect.isTrue) {
            return null;
        }
        // 冲击波核心
        const WAVE_CONFIG = {
            startSize: explosionSize*2,// 初始半径（建议8-12px）
            endSize: explosionSize*4,// 最大扩散半径（建议25-40px）
            strokeWidth: 3,// 线宽（建议2-4px）
            duration: 500// 动画时长（毫秒）
        };
        const core = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        core.setAttribute("cx", point.x);
        core.setAttribute("cy", point.y);
        core.setAttribute("r", "0");
        core.style.fill = 'rgba(255,255,255,0.9)';
        core.style.filter = 'blur(4px)';
        container.appendChild(core);

        core.animate([
            {
                r: WAVE_CONFIG.startSize,
                opacity: 1,
                strokeWidth: WAVE_CONFIG.strokeWidth
            },
            {
                r: WAVE_CONFIG.endSize,
                opacity: 0,
                strokeWidth: 0
            }
        ], {
            duration: WAVE_CONFIG.duration,
            easing: 'ease-out'
        }).onfinish = () => core.remove();

        const PARTICLES_CONFIG = {
            count: explosionSize*3,// 粒子数量（建议12-20）
            baseSize: 1+explosionSize/3,// 基础半径（1.5-3px）
            sizeVariation: 1.5,// 尺寸随机变化量（±这个值）
            minSpeed: explosionSize*4,// 最小飞行距离（px）
            maxSpeed: explosionSize*8// 最大飞行距离（px）
        };

        for(let i=0; i<PARTICLES_CONFIG.count; i++) {
            const particle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
            const size = PARTICLES_CONFIG.baseSize + Math.random()*PARTICLES_CONFIG.sizeVariation;
            particle.setAttribute("cx", point.x);
            particle.setAttribute("cy", point.y);
            particle.setAttribute("r", size);
            particle.style.fill = path.style.stroke;
            container.appendChild(particle);


            const angle = Math.random() * Math.PI*2;
            const dist = PARTICLES_CONFIG.minSpeed + Math.random()*(PARTICLES_CONFIG.maxSpeed-PARTICLES_CONFIG.minSpeed);
            particle.animate([
                {transform: `translate(0,0)`, opacity: 1},
                {transform: `translate(${Math.cos(angle)*dist}px, ${Math.sin(angle)*dist}px)`, opacity: 0}
            ], {
                duration: 400,
                easing: 'ease-out'
            }).onfinish = () => particle.remove();
        }

        // 震动效果（需要CSS支持）
        if (hitTarget!==undefined) {
            const shake = explosionSize*2-1;
            if (explosionSize < 3) {
                hitTarget.animate([
                    {transform: 'translate(0,0)'},
                    {transform: `translate(-${shake*2}px,-${shake}px)`},
                    {transform: `translate(${shake}px,${shake*2}px)`},
                    {transform: 'translate(0,0)'}
                ], {
                    duration: 90+explosionSize*10,
                    iterations: 2
                });
            } else if (explosionSize < 5) {
                hitTarget.animate([
                    {transform: 'translate(0,0)'},
                    {transform: `translate(-${shake*2}px,-${shake}px)`},
                    {transform: `translate(${shake}px,${shake*2}px)`},
                    {transform: `translate(-${shake}px,-${shake}px)`},
                    {transform: 'translate(0,0)'}
                ], {
                    duration: 90+explosionSize*10,
                    iterations: 2
                });
            } else {
                hitTarget.animate([
                    {transform: 'translate(0,0)'},
                    {transform: `translate(-${shake*2}px,-${shake}px)`},
                    {transform: `translate(${shake}px,-${shake}px)`},
                    {transform: `translate(${shake}px,${shake*2}px)`},
                    {transform: `translate(-${shake}px,${shake}px)`},
                    {transform: 'translate(0,0)'}
                ], {
                    duration: 90+explosionSize*10,
                    iterations: 2
                });
            }
        }

        // 伤害数字蹦出
        if (hitDamage!==undefined) {
            const originalZIndex = hitDamage.style.zIndex || 'auto';
            if (explosionSize < 3) {
                hitDamage.animate([
                    { transform: 'scale(1)', offset: 0 },
                    { transform: 'scale(1.2)', offset: 0.6 },
                    { transform: 'scale(0.9)', offset: 0.85 },
                    { transform: 'scale(1)', offset: 1 }
                ], {
                    duration: 1500,
                    easing: 'cubic-bezier(0.175, 0.885, 0.32, 1.275)'
                });
            } else if (explosionSize < 5) {
                hitDamage.animate([
                    { transform: 'scale(1)', offset: 0 },
                    { transform: 'scale(1.4)', offset: 0.6 },
                    { transform: 'scale(0.9)', offset: 0.85 },
                    { transform: 'scale(1)', offset: 1 }
                ], {
                    duration: 1800,
                    easing: 'cubic-bezier(0.175, 0.885, 0.32, 1.275)'
                });
            } else {
                hitDamage.animate([
                    { transform: 'scale(1)', offset: 0 },
                    { transform: 'scale(1.6)', offset: 0.6 },
                    { transform: 'scale(0.9)', offset: 0.85 },
                    { transform: 'scale(1)', offset: 1 }
                ], {
                    duration: 2100,
                    easing: 'cubic-bezier(0.175, 0.885, 0.32, 1.275)'
                });
            }
        }
    }

    // 添加窗口resize监听
    let isResizeListenerAdded = false;
    function createLine(from, to, hpDiff, reversed = false) {
        if (hpDiff === 0 && !settingsMap.missedLine.isTrue) {return null;}
        if (hpDiff >= 0) {
            if (reversed){
                if (!settingsMap.tracker6.isTrue) {
                    return null;
                }
            } else {
                if (!settingsMap["tracker"+from].isTrue) {
                    return null;
                }
            }
        } else {
            if (reversed){
                if (!settingsMap.tracker6.isTrueH) {
                    return null;
                }
            } else {
                if (!settingsMap["tracker"+from].isTrueH) {
                    return null;
                }
            }
        }
        if (!AnimationManager.canCreate()) {
            return null; // 同时存在数量超出上限
        }
        const container = document.querySelector(".BattlePanel_playersArea__vvwlB");
        if (container && container.children.length > 0) {
            const playersContainer = container.children[0];
            const monsterContainer = document.querySelector(".BattlePanel_monstersArea__2dzrY").children[0];
            const effectFrom = (reversed&&hpDiff<0)?monsterContainer.children[from]:playersContainer.children[from];
            const effectTo = (!reversed&&hpDiff<0)?playersContainer.children[to]:monsterContainer.children[to];
            const svg = document.getElementById('svg-container');
            if(!svg){
                const svgContainer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
                svgContainer.id = 'svg-container';
                Object.assign(svgContainer.style, {
                    position: 'fixed',
                    top: '0',
                    left: '0',
                    width: '100%',
                    height: '100%',
                    pointerEvents: 'none',
                    overflow: 'visible',
                    zIndex: '190'
                });

                // 设置SVG原生属性
                svgContainer.setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);
                svgContainer.setAttribute('preserveAspectRatio', 'none');
                // 初始化viewBox
                const updateViewBox = () => {
                    if (document.getElementById('svg-container') !== undefined) {
                        document.getElementById('svg-container').setAttribute('viewBox', `0 0 ${window.innerWidth} ${window.innerHeight}`);
                    }
                };
                //playersContainer.appendChild(svgContainer);
                document.querySelector(".GamePage_mainPanel__2njyb").appendChild(svgContainer);
                updateViewBox();
                //document.body.appendChild(svgContainer);
                // 添加resize监听（确保只添加一次）
                if (!isResizeListenerAdded) {
                    window.addEventListener('resize', () => {
                        updateViewBox();
                    });
                    isResizeListenerAdded = true;
                }
            }

            if (reversed) {
                createEffect(effectFrom, effectTo, hpDiff, to, reversed);
            } else {
                createEffect(effectFrom, effectTo, hpDiff, from, reversed);
            }
        }

    }

    function handleMessage(message) {
        let obj = JSON.parse(message);
        if (obj && obj.type === "new_battle") {
            monstersHP = obj.monsters.map((monster) => monster.currentHitpoints);
            monstersMP = obj.monsters.map((monster) => monster.currentManapoints);
            monstersDmgCounter = obj.monsters.map((monster) => monster.damageSplatCounter);
            playersHP = obj.players.map((player) => player.currentHitpoints);
            playersMP = obj.players.map((player) => player.currentManapoints);
            playersDmgCounter = obj.players.map((player) => player.damageSplatCounter);
        } else if (obj && obj.type === "battle_updated" && monstersHP.length) {
            const mMap = obj.mMap;
            const pMap = obj.pMap;
            const monsterIndices = Object.keys(obj.mMap);
            const playerIndices = Object.keys(obj.pMap);

            let castMonster = -1;
            monsterIndices.forEach((monsterIndex) => {
                if(mMap[monsterIndex].cMP < monstersMP[monsterIndex]){castMonster = monsterIndex;}
                monstersMP[monsterIndex] = mMap[monsterIndex].cMP;
            });
            let castPlayer = -1;
            playerIndices.forEach((userIndex) => {
                if(pMap[userIndex].cMP < playersMP[userIndex]){castPlayer = userIndex;}
                playersMP[userIndex] = pMap[userIndex].cMP;
            });

            let hurtMonster = false;
            let hurtPlayer = false;
            let monsterLifeSteal = {from:null, to:null, hpDiff:null};
            let playerLifeSteal = {from:null, to:null, hpDiff:null};
            monstersHP.forEach((mHP, mIndex) => {
                const monster = mMap[mIndex];
                if (monster) {
                    const hpDiff = mHP - monster.cHP;
                    if (hpDiff > 0) {hurtMonster = true;}
                    let dmgSplat = false;
                    if (monstersDmgCounter[mIndex] < monster.dmgCounter) {dmgSplat = true;}//判断是否受击（包括命中和miss）
                    monstersHP[mIndex] = monster.cHP;
                    monstersDmgCounter[mIndex] = monster.dmgCounter;
                    if (dmgSplat && hpDiff >= 0 && playerIndices.length > 0) {
                        if (playerIndices.length > 1) {
                            playerIndices.forEach((userIndex) => {
                                if(userIndex === castPlayer) {
                                    createLine(userIndex, mIndex, hpDiff);
                                }
                            });
                        } else {
                            createLine(playerIndices[0], mIndex, hpDiff);
                        }
                    }
                    // 治疗线
                    if (hpDiff < 0 ) {
                        if (castMonster > -1){
                            createLine(mIndex, castMonster, hpDiff, true);
                        }else{
                            // 可能为吸血，暂存信息在之后判断
                            monsterLifeSteal.from=mIndex;
                            monsterLifeSteal.to=mIndex;
                            monsterLifeSteal.hpDiff=hpDiff;
                        }
                    }
                }
            });

            playersHP.forEach((pHP, pIndex) => {
                const player = pMap[pIndex];
                if (player) {
                    const hpDiff = pHP - player.cHP;
                    if (hpDiff > 0) {hurtPlayer = true;}
                    let dmgSplat = false;
                    if (playersDmgCounter[pIndex] < player.dmgCounter) {dmgSplat = true;}//判断是否受击（包括命中和miss）
                    playersHP[pIndex] = player.cHP;
                    playersDmgCounter[pIndex] = player.dmgCounter;
                    if (dmgSplat && hpDiff >= 0 && monsterIndices.length > 0) {
                        if (monsterIndices.length > 1) {
                            monsterIndices.forEach((monsterIndex) => {
                                if(monsterIndex === castMonster) {
                                    createLine(pIndex, monsterIndex, hpDiff, true);
                                }
                            });
                        } else {
                            createLine(pIndex, monsterIndices[0], hpDiff, true);
                        }
                    }
                    // 治疗线
                    if (hpDiff < 0 ) {
                        if (castPlayer > -1){
                            createLine(castPlayer, pIndex, hpDiff);
                        }else{
                            // 可能为吸血，暂存信息在之后判断
                            playerLifeSteal.from=pIndex;
                            playerLifeSteal.to=pIndex;
                            playerLifeSteal.hpDiff=hpDiff;
                        }
                    }
                }
            });

            // 补充场景：不使用MP（也就是普攻）吸血时造成治疗，即前提条件是伤及对方阵营
            if (hurtMonster && playerLifeSteal.from !== null) {
                createLine(playerLifeSteal.from, playerLifeSteal.to, playerLifeSteal.hpDiff);
            }
            if (hurtPlayer && monsterLifeSteal.from !== null) {
                createLine(monsterLifeSteal.from, monsterLifeSteal.to, monsterLifeSteal.hpDiff, true);
            }
        }
        return message;
    }

    const style = document.createElement('style');
    style.textContent = `
        .tracker-option {
          display: flex;
          align-items: center;
        }

        .color-preview {
            cursor: pointer;
            width: 20px;
            height: 20px;
            margin: 3px 3px;
            border: 1px solid #ccc;
            border-radius: 3px;
        }

        .color-picker-modal {
            position: fixed;
            top: 50%;
            left: 50%;
            transform: translate(-50%, -50%);
            background: rgba(0, 0, 0, 0.5);
            padding: 20px;
            border: 1px solid rgba(255, 255, 255, 0.2);
            border-radius: 8px;
            box-shadow: 0 0 20px rgba(0,0,0,0.2);
            z-index: 1000;
        }

        .modal-backdrop {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: 0;
            background: rgba(0,0,0,0.5);
            z-index: 999;
        }

        .modal-actions {
            margin-top: 20px;
            display: flex;
            gap: 10px;
            justify-content: flex-end;
        }
    `;
    document.head.appendChild(style);

})(); } catch (e) { console.warn('[GM] HIT引擎隔离报错', e); }
    }
    if (mods.stage === true) {
        try { 

(function () {
  "use strict"
  const W = typeof unsafeWindow !== "undefined" ? unsafeWindow : window

  const DEV = false
  const DEFAULTS = { lifeInfo: true, enabled: true, scale: 1, debug: false, stageH: 360, lookMode: "equip", assetBase: "", overlay: true, liveH: 300, guildOverlay: true, guildH: 460, life: true, lifeTown: true, lifeMin: false, lifePos: null, lifeW: 0.2, lifeWm: 0.62, trialOverlay: true, stageEngine: "rig", fxAlpha: 1, monGirl: false, quality: 0, shakeK: 1, camZoom: true }
  const DEFAULT_ASSET_BASE = "https://cdn.jsdelivr.net/gh/wow121/mwi-battle-fx@main"
  const ASSET_REV = "9167d72b6de45330a4a15750633530a0d8c3b5fc"
  const SPIKES_LEFT = /spiked_bulwark/
  const MIRROR = "https://gh-proxy.org/https://raw.githubusercontent.com/wow121/mwi-battle-fx/"
  const MANIFEST_URLS = [
    "https://raw.githubusercontent.com/wow121/mwi-battle-fx/main/assets/manifest.json",
    DEFAULT_ASSET_BASE.replace(/@main$/, "@" + ASSET_REV) + "/assets/manifest.json",
    DEFAULT_ASSET_BASE + "/assets/manifest.json",
    MIRROR + "main/assets/manifest.json",
  ]
  const cfg = { ...DEFAULTS, ...GM_getValue("battle_fx_cfg_v1", {}) }
  const saveCfg = () => GM_setValue("battle_fx_cfg_v1", cfg)

  let onWsMessage = null
  const earlyWs = []
  {
    const seen = new WeakSet()
    const desc = Object.getOwnPropertyDescriptor(W.MessageEvent.prototype, "data")
    const origGet = desc.get
    desc.get = function () {
      const msg = origGet.call(this)
      try {
        if (typeof msg === "string" && msg.length < 2e7 && !seen.has(this)) {
          const ws = this.currentTarget || this.target
          const url = ws && typeof ws.url === "string" ? ws.url : ""
          if (url.includes("milkywayidle")) {
            seen.add(this)
            if (onWsMessage) onWsMessage(msg)
            else if (earlyWs.length < 500) earlyWs.push(msg)
          }
        }
      } catch {}
      return msg
    }
    Object.defineProperty(W.MessageEvent.prototype, "data", desc)
  }

  const ABILITIES = {
    aqua_arrow: ["流水箭", "damage", "enemy", "ranged", "water"],
    berserk: ["狂暴", "buff", "self", "", ""],
    cleave: ["分裂斩", "damage", "allEnemies", "slash", "physical"],
    crippling_slash: ["致残斩", "damage", "allEnemies", "slash", "physical"],
    critical_aura: ["暴击光环", "buff", "allAllies", "", ""],
    elemental_affinity: ["元素增幅", "buff", "self", "", ""],
    elusiveness: ["闪避", "buff", "self", "", ""],
    entangle: ["缠绕", "damage", "enemy", "magic", "nature"],
    fierce_aura: ["物理光环", "buff", "allAllies", "", ""],
    fireball: ["火球", "damage", "enemy", "magic", "fire"],
    firestorm: ["火焰风暴", "damage", "allEnemies", "magic", "fire"],
    flame_arrow: ["烈焰箭", "damage", "enemy", "ranged", "fire"],
    flame_blast: ["熔岩爆裂", "damage", "allEnemies", "magic", "fire"],
    fracturing_impact: ["碎裂冲击", "damage", "allEnemies", "smash", "physical"],
    frenzy: ["狂速", "buff", "self", "", ""],
    frost_surge: ["冰霜爆裂", "damage", "allEnemies", "magic", "water"],
    guardian_aura: ["守护光环", "buff", "allAllies", "", ""],
    heal: ["自愈术", "heal", "self", "magic", ""],
    ice_spear: ["冰枪术", "damage", "enemy", "magic", "water"],
    impale: ["透骨之刺", "damage", "enemy", "stab", "physical"],
    insanity: ["疯狂", "buff", "self", "", ""],
    invincible: ["无敌", "buff", "self", "", ""],
    life_drain: ["生命吸取", "damage", "enemy", "magic", "nature"],
    maim: ["血刃斩", "damage", "enemy", "slash", "physical"],
    mana_spring: ["法力喷泉", "damage", "allEnemies", "magic", "water"],
    minor_heal: ["初级自愈术", "heal", "self", "magic", ""],
    mystic_aura: ["元素光环", "buff", "allAllies", "", ""],
    natures_veil: ["自然菌幕", "damage", "allEnemies", "magic", "nature"],
    penetrating_shot: ["贯穿射击", "damage", "enemy", "ranged", "physical"],
    penetrating_strike: ["贯心之刺", "damage", "enemy", "stab", "physical"],
    pestilent_shot: ["疫病射击", "damage", "enemy", "ranged", "physical"],
    poke: ["破胆之刺", "damage", "enemy", "stab", "physical"],
    precision: ["精确", "buff", "self", "", ""],
    promote: ["晋升", "promote", "self", "", ""],
    provoke: ["挑衅", "buff", "self", "", ""],
    puncture: ["破甲之刺", "damage", "enemy", "stab", "physical"],
    quick_aid: ["快速治疗术", "heal", "lowestHpAlly", "magic", ""],
    quick_shot: ["快速射击", "damage", "enemy", "ranged", "physical"],
    rain_of_arrows: ["箭雨", "damage", "allEnemies", "ranged", "physical"],
    rejuvenate: ["群体治疗术", "heal", "allAllies", "magic", ""],
    retribution: ["惩戒", "buff", "self", "", ""],
    revive: ["复活", "revive", "deadAlly", "magic", ""],
    scratch: ["爪影斩", "damage", "enemy", "slash", "physical"],
    shield_bash: ["盾击", "damage", "enemy", "smash", "physical"],
    silencing_shot: ["沉默之箭", "damage", "enemy", "ranged", "physical"],
    smack: ["重碾", "damage", "enemy", "smash", "physical"],
    smoke_burst: ["烟爆灭影", "damage", "enemy", "magic", "fire"],
    speed_aura: ["速度光环", "buff", "allAllies", "", ""],
    spike_shell: ["尖刺防护", "buff", "self", "", ""],
    steady_shot: ["稳定射击", "damage", "enemy", "ranged", "physical"],
    stunning_blow: ["重锤", "damage", "enemy", "smash", "physical"],
    sweep: ["重扫", "damage", "allEnemies", "smash", "physical"],
    taunt: ["嘲讽", "buff", "self", "", ""],
    toughness: ["坚韧", "buff", "self", "", ""],
    toxic_pollen: ["剧毒粉尘", "damage", "allEnemies", "magic", "nature"],
    vampirism: ["吸血", "buff", "self", "", ""],
    water_strike: ["流水冲击", "damage", "enemy", "magic", "water"],
  }
  const BUFF_SECONDS = {"berserk":20,"crippling_slash":12,"critical_aura":120,"elemental_affinity":20,"elusiveness":20,"fierce_aura":120,"fracturing_impact":12,"frenzy":20,"frost_surge":9,"guardian_aura":120,"ice_spear":8,"insanity":12,"invincible":12,"maim":12,"mana_spring":10,"mystic_aura":120,"pestilent_shot":12,"precision":20,"provoke":65,"puncture":12,"retribution":30,"smoke_burst":8,"speed_aura":120,"spike_shell":30,"taunt":65,"toughness":20,"toxic_pollen":10,"vampirism":20}
  const MONSTER_ZH = {"abyssal_imp":"深渊小鬼","acrobat":"杂技师","trial_hedgehog":"试炼刺猬","anchor_shark":"持锚鲨","aquahorse":"水马","trial_jellyfish":"试炼水母","black_bear":"黑熊","gobo_boomy":"轰轰","brine_marksman":"海盐射手","butterjerry":"蝶鼠","captain_fishhook":"鱼钩船长","centaur_archer":"半人马弓箭手","cyclops":"独眼巨人","chronofrost_sorcerer":"霜时巫师","dryad":"树精","crystal_colossus":"水晶巨像","frost_sniper":"霜冻狙击手","demonic_overlord":"恶魔霸主","deranged_jester":"小丑皇","dodocamel":"渡渡驼","dusk_revenant":"黄昏亡灵","trial_chameleon":"试炼变色龙","elementalist":"元素法师","enchanted_bishop":"秘法主教","enchanted_king":"秘法国王","enchanted_knight":"秘法骑士","enchanted_pawn":"秘法士兵","enchanted_queen":"秘法王后","enchanted_rook":"秘法堡垒","eye":"独眼","eyes":"叠眼","flame_sorcerer":"火焰巫师","fly":"苍蝇","trial_beetle":"试炼甲虫","trial_dragonfly":"试炼蜻蜓","trial_wasp":"试炼黄蜂","trial_firefly":"试炼萤火虫","frog":"青蛙","sea_snail":"蜗牛","giant_shoebill":"鲸头鹳","gobo_chieftain":"哥布林酋长","granite_golem":"花岗岩魔像","griffin":"狮鹫","grizzly_bear":"棕熊","gummy_bear":"软糖熊","crab":"螃蟹","ice_sorcerer":"冰霜巫师","infernal_warlock":"地狱术士","trial_badger":"试炼獾","jackalope":"鹿角兔","rat":"杰瑞","juggler":"杂耍者","jungle_sprite":"丛林精灵","giant_mantis":"巨螳螂","luna_empress":"月神之蝶","magician":"魔术师","magnetic_golem":"磁力魔像","manticore":"狮蝎兽","marine_huntress":"海洋猎手","giant_scorpion":"巨蝎","mimic":"宝箱怪","myconid":"蘑菇人","nom_nom":"咬咬鱼","novice_sorcerer":"新手巫师","panda":"熊猫","polar_bear":"北极熊","porcupine":"豪猪","rabid_rabbit":"疯魔兔","red_panda":"小熊猫","alligator":"夏洛克","gobo_shooty":"咻咻","skunk":"臭鼬","gobo_slashy":"砍砍","slimy":"史莱姆","gobo_smashy":"锤锤","soul_hunter":"灵魂猎手","squawker":"鹦鹉","gobo_stabby":"刺刺","stalactite_golem":"钟乳石魔像","pyre_hunter":"火焰猎手","swampy":"沼泽虫","the_kraken":"克拉肯","the_watcher":"观察者","snake":"蛇","tidal_conjuror":"潮汐召唤师","salamander":"火蜥蜴","shadow_archer":"暗影弓手","treant":"树人","turtle":"忍者龟","vampire":"吸血鬼","veyes":"复眼","siren":"海妖","werewolf":"狼人","zombie":"僵尸","zombie_bear":"僵尸熊"}
  const ZONE_ZH = {"fly":"苍蝇","rat":"杰瑞","skunk":"臭鼬","porcupine":"豪猪","slimy":"史莱姆","smelly_planet":"臭臭星球","frog":"青蛙","snake":"蛇","swampy":"沼泽虫","alligator":"夏洛克","swamp_planet":"沼泽星球","sea_snail":"蜗牛","crab":"螃蟹","aquahorse":"水马","nom_nom":"咬咬鱼","turtle":"忍者龟","aqua_planet":"海洋星球","jungle_sprite":"丛林精灵","myconid":"蘑菇人","treant":"树人","centaur_archer":"半人马弓箭手","jungle_planet":"丛林星球","gobo_stabby":"刺刺","gobo_slashy":"砍砍","gobo_smashy":"锤锤","gobo_shooty":"咻咻","gobo_boomy":"轰轰","gobo_planet":"哥布林星球","eye":"独眼","eyes":"叠眼","veyes":"复眼","planet_of_the_eyes":"眼球星球","novice_sorcerer":"新手巫师","ice_sorcerer":"冰霜巫师","flame_sorcerer":"火焰巫师","elementalist":"元素法师","sorcerers_tower":"巫师之塔","gummy_bear":"软糖熊","panda":"熊猫","black_bear":"黑熊","grizzly_bear":"棕熊","polar_bear":"北极熊","bear_with_it":"熊熊星球","magnetic_golem":"磁力魔像","stalactite_golem":"钟乳石魔像","granite_golem":"花岗岩魔像","golem_cave":"魔像洞穴","zombie":"僵尸","vampire":"吸血鬼","werewolf":"狼人","twilight_zone":"暮光之地","abyssal_imp":"深渊小鬼","soul_hunter":"灵魂猎手","infernal_warlock":"地狱术士","infernal_abyss":"地狱深渊","chimerical_den":"奇幻洞穴","sinister_circus":"阴森马戏团","enchanted_fortress":"秘法要塞","pirate_cove":"海盗基地"}
  const ELEMENT_COLOR = {
    fire: "#ff6a2b",
    water: "#3fb4ff",
    nature: "#62d65a",
    physical: "#ffe3a3",
    heal: "#6cff9a",
    buff: "#ffd84a",
    hurt: "#ff3b3b",
  }
  const zhUI = () => {
    try {
      const l = W.localStorage.getItem("i18nextLng") || document.documentElement.lang || ""
      return !/^en/i.test(l)
    } catch {
      return true
    }
  }  // UI text in the game's language: Chinese for a zh UI, English otherwise
  const L = (zh, en) => (zhUI() ? zh : en)

  const nameOf = (side, u) => (side === "m" && zhUI() && MONSTER_ZH[shortId(u?.hrid)]) || u?.name || ""
  function abilityInfo(hrid) {
    if (!hrid) return null
    const key = hrid.split("/").pop()
    const a = ABILITIES[key]
    const en = key.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())
    if (!a) return { key, name: en, kind: "damage", target: "enemy", style: "magic", element: "physical" }
    return { key, name: zhUI() ? a[0] : en, kind: a[1], target: a[2], style: a[3], element: a[4] || "physical" }
  }

  const units = { p: [], m: [] }

  function unitFrom(u) {
    const cd = u.combatDetails || {}
    const cs = cd.combatStats || {}
    return {
      name: u.name,
      hrid: u.hrid || null,
      hp: u.currentHitpoints ?? cd.currentHitpoints ?? 0,
      mp: u.currentManapoints ?? cd.currentManapoints ?? 0,
      maxHp: cd.maxHitpoints || 1,
      maxMp: cd.maxManapoints || 1,
      ability: u.preparingAbilityHrid || null,
      style: (cs.combatStyleHrids?.[0] || "/combat_styles/smash").split("/").pop(),
      element: (cs.damageType || "/damage_types/physical").split("/").pop(),
      counters: {},
      raw: u,
    }
  }

  function onNewBattle(obj) {
    units.p = (obj.players || []).map(unitFrom)
    units.m = (obj.monsters || []).map(unitFrom)
    units.p.forEach((u, i) => Looks.assign(u, i))
    if (cfg.enabled) Stage.newBattle()
    if (cfg.enabled) Arena.newBattle(units)
  }

  const gunits = { p: [], m: [] }
  const TANK_ABILITIES = new Set(["provoke", "taunt", "toughness", "spike_shell", "retribution", "guardian_aura", "invincible"])
  const ROLE_ORDER = ["tank", "melee", "ranged", "magic"]
  const roleOf = u => (u?.tank ? "tank" : u?.style === "ranged" ? "ranged" : u?.style === "magic" ? "magic" : "melee")
  const LINE_RANK = { ranged: 1, magic: 2 }
  function lineOrder(us) {
    const place = []
    us.map((u, i) => i)
      .sort((x, y) => (LINE_RANK[us[x]?.style] || 0) - (LINE_RANK[us[y]?.style] || 0) || x - y)
      .forEach((i, k) => (place[i] = k))
    return place
  }
  function onNewGuildBattle(obj) {
    gunits.tier = obj.tier ?? gunits.tier
    gunits.p = (obj.players || []).map(unitFrom)
    gunits.m = (obj.monsters || []).map(unitFrom)
    gunits.p.forEach(u => Looks.assignGuild(u))
    if (cfg.enabled) Stage.newBattle("guild")
    if (cfg.enabled) Arena.newBattle(gunits)
  }

  function guildDom() {
    const area = guildArea()
    if (!area) return { names: [], mons: [] }
    const names = [...area.querySelectorAll('[class*="MiniUnit_name"]')].map(e => e.textContent.trim())
    const grid = area.querySelector('[class*="BattlePanel_monstersArea"] [class*="BattlePanel_combatUnitGrid"]')
    const mons = [...(grid?.children || [])].map(c => (c.querySelector('use[href*="combat_monsters"]')?.getAttribute("href") || "").split("#")[1])
    return { names, mons }
  }
  function fillGuildUnits(obj) {
    let dom = null
    let added = false
    for (const side of ["p", "m"]) {
      for (const [k, e] of Object.entries(obj[side + "Map"] || {})) {
        const i = +k
        if (gunits[side][i]) continue
        dom ||= guildDom()
        const own = side === "p" && i === 0 && units.p.find(u => u.name === Looks.me.name)
        const mon = side === "m" ? dom.mons[i] : null
        const u = {
          name: side === "p" ? (i === 0 ? Looks.me.name : dom.names[i - 1]) || `#${i}` : MONSTER_ZH[mon] || mon || "?",
          hrid: mon ? "/monsters/" + mon : null,
          hp: e.cHP ?? 1, mp: e.cMP ?? 0, maxHp: e.mHP || e.cHP || 1, maxMp: e.mMP || 1,
          ability: null, style: own?.style || "slash", element: own?.element || "physical", counters: {}, raw: {}, guessed: true,
        }
        for (let n = 0; n < i; n++) gunits[side][n] ||= { name: side === "p" ? `#${n}` : "?", hp: 1, mp: 0, maxHp: 1, maxMp: 1, style: "slash", element: "physical", counters: {}, raw: {}, guessed: true }
        gunits[side][i] = u
        if (side === "p") Looks.assignGuild(u)
        added = true
      }
    }
    if (added) Stage.syncRoster("guild")
  }

  const other = side => (side === "p" ? "m" : "p")

  function onBattleUpdated(obj, U = units, src = "live") {
    if (U === gunits) {
      if (obj.tier !== undefined && obj.tier !== gunits.tier) (gunits.tier = obj.tier), Stage.setBackground()
      fillGuildUnits(obj)
    }
    if (!U.p.length && !U.m.length) return
    const changes = [] // {side, i, dHP, dMP, hp, maxHp, acted, prevAbility, died, revived}
    for (const side of ["p", "m"]) {
      const map = obj[side + "Map"] || {}
      for (const k of Object.keys(map)) {
        const i = +k
        const e = map[k]
        const u = U[side][i]
        if (!u || !e) continue
        const c = { side, i, dHP: 0, dMP: 0, hp: u.hp, maxHp: u.maxHp, acted: false, struck: false, prevAbility: u.ability, died: false, revived: false }
        if (typeof e.cHP === "number") {
          c.dHP = e.cHP - u.hp
          c.died = u.hp > 0 && e.cHP <= 0
          c.revived = u.hp <= 0 && e.cHP > 0
          u.hp = c.hp = e.cHP
        }
        if (typeof e.cMP === "number") {
          c.dMP = e.cMP - u.mp
          u.mp = e.cMP
        }
        const tick = key => typeof e[key] === "number" && u.counters[key] !== undefined && e[key] > u.counters[key]
        c.acted = tick("atkCounter")
        c.struck = tick("dmgCounter")
        c.hits = c.struck ? e.dmgCounter - u.counters.dmgCounter : 0
        c.crit = tick("critCounter")
        for (const key of ["atkCounter", "dmgCounter", "critCounter"]) if (typeof e[key] === "number") u.counters[key] = e[key]
        if (e.isStunned && !c.died) u.stunned ||= Date.now()
        else u.stunned = 0
        if (e.isBlinded && !c.died) u.blinded ||= Date.now()
        else u.blinded = 0
        if ("abilityHrid" in e) u.ability = e.abilityHrid || null
        if (TANK_ABILITIES.has(shortId(e.abilityHrid))) u.tank = true
        const st = ABILITIES[shortId(e.abilityHrid)]?.[3]
        if (u.guessed && st) (u.style = st), (u.element = ABILITIES[shortId(e.abilityHrid)][4] || u.element)
        else if (e.isAutoAtk) u.ability = null
        changes.push(c)
      }
    }
    const actions = resolve(changes, U)
    for (const act of actions) {
      const by = act.actor && changes.find(c => c.side === act.actor.side && c.i === act.actor.i)
      if (act.effect === "damage") for (const t of act.targets) t.crit = (t.crit || !!by?.crit) && t.dHP < 0
    }
    procs(actions, changes, U)
    if (cfg.enabled) Stage.play(actions, src)
    if (cfg.enabled && (src === "live" || src === "guild")) Arena.playLive(actions, U)
  }

  function resolve(changes, U = units) {
    const actions = []
    const countersKnown = changes.some(c => U[c.side][c.i]?.counters?.atkCounter !== undefined)
    const casters = changes.filter(c => c.prevAbility && (countersKnown ? c.acted : c.dMP < 0))
    const hurt = changes.filter(c => c.dHP < 0 || (c.struck && c.dHP === 0))
    const healed = changes.filter(c => c.dHP > 0)
    const used = new Set()

    for (const c of casters) {
      const ab = abilityInfo(c.prevAbility)
      const u = U[c.side][c.i]
      let effect = "buff"
      let targets = []
      if (ab.kind === "damage") {
        effect = "damage"
        targets = hurt.filter(h => h.side === other(c.side))
      } else if (ab.kind === "heal" || ab.kind === "revive") {
        effect = "heal"
        targets = healed.filter(h => h.side === c.side)
      }
      targets.forEach(t => used.add(t))
      actions.push({ actor: { side: c.side, i: c.i }, ab, effect, style: ab.style || u.style, element: ab.kind === "damage" ? ab.element : u.element, targets })
    }

    const loose = hurt.filter(h => !used.has(h))
    const mutual = loose.some(h => h.side === "p") && loose.some(h => h.side === "m")
    const casterKeys = new Set(casters.map(c => c.side + c.i))
    const bySrc = new Map()
    for (const t of hurt) {
      if (used.has(t)) continue
      const foes = U[other(t.side)]
      const acted = changes.filter(c => c.side === other(t.side) && c.acted && !casterKeys.has(c.side + c.i))
      let src = acted.length ? acted[0].i : -1
      const reflect = src < 0 && (casterKeys.has(t.side + t.i) || (countersKnown ? t.acted : mutual))
      if (src < 0 && !reflect && !countersKnown) {
        const alive = foes.map((u, i) => (u.hp > 0 ? i : -1)).filter(i => i >= 0)
        if (alive.length === 1) src = alive[0]
      }
      if (src < 0) {
        actions.push({ actor: null, ab: null, effect: "damage", style: reflect ? "reflect" : "dot", element: "physical", targets: [t] })
        continue
      }
      const key = other(t.side) + src
      if (!bySrc.has(key)) {
        const u = foes[src]
        const a = { actor: { side: other(t.side), i: src }, ab: null, effect: "damage", style: u.style, element: u.element, targets: [] }
        bySrc.set(key, a)
        actions.push(a)
      }
      bySrc.get(key).targets.push(t)
    }
    for (const side of ["p", "m"]) {
      const extra = changes.filter(c => c.side === side && c.acted && !casterKeys.has(c.side + c.i) && !bySrc.has(c.side + c.i))
      const hit = actions.find(a => a.actor?.side === side && !a.ab && a.targets.length)
      if (!hit) continue
      for (const c of extra) {
        const u = U[side][c.i]
        actions.push({ actor: { side, i: c.i }, ab: null, effect: "damage", style: u.style, element: u.element, targets: hit.targets.map(t => ({ ...t, quiet: true })) })
      }
    }
    for (const h of healed) if (!used.has(h)) actions.push({ actor: null, ab: null, effect: "regen", style: "", element: "heal", targets: [h] })
    return actions
  }

  const PROCS = {
    blazing_trident: "#ff7a2b", // blaze: a cast adds a fire hit on every enemy
    blooming_trident: "#7dff8a", // bloom: a cast adds a heal
    rippling_trident: "#4fc3ff", // ripple: a cast refunds 10 MP (and cuts cooldowns)
    chaotic_flail: "#ff4a6a", // mayhem: a missed auto attack swings at the next enemy
    sundering_crossbow: "#7ff6ff", // pierce: an auto attack goes on to the next enemy
    cursed_bow: "#b86bff", // curse: every landed hit stacks damage taken
    furious_spear: "#ff6a2a", // fury: every landed hit stacks accuracy / damage
    regal_sword: "#ffe27a", // parry: the holder takes an attack aimed at the party and strikes back
    griffin_bulwark: "#fff2b0", // weaken: whoever hits the holder deals less damage
  }
  const weaponOf = u => {
    const it = u?.items || {}
    return shortId(it.main_hand || it.two_hand)?.replace(/_refined$/, "") || null
  }
  const castDrop = {} // "<player>|<ability>" -> largest MP drop seen; a cast ~10 MP cheaper was rippled
  function procs(actions, changes, U = units) {
    const holders = U.p.map((u, i) => ({ i, w: weaponOf(u) })).filter(h => PROCS[h.w])
    if (!holders.length) return
    const flash = (act, h) => (act.procs ||= []).push({ side: "p", i: h.i, color: PROCS[h.w] })
    for (const act of actions) {
      const a = act.actor
      const h = a?.side === "p" && holders.find(x => x.i === a.i)
      if (h && act.ab) {
        const c = changes.find(x => x.side === "p" && x.i === a.i)
        if (h.w === "blazing_trident") {
          const foes = changes.filter(x => x.side === "m" && x.struck)
          if (foes.some(x => x.hits >= 2) || (act.ab.kind !== "damage" && foes.length) || (act.ab.target === "enemy" && foes.length > 1)) flash(act, h)
        } else if (h.w === "blooming_trident") {
          const healed = changes.filter(x => x.side === "p" && x.dHP > 0)
          if (act.ab.kind === "heal" ? act.ab.target !== "allAllies" && healed.length > 1 : healed.length) flash(act, h)
        } else if (h.w === "rippling_trident" && c?.dMP < 0) {
          const k = a.i + "|" + act.ab.key
          if (-c.dMP > (castDrop[k] || 0)) castDrop[k] = -c.dMP
          else if (-c.dMP <= castDrop[k] - 8) flash(act, h)
        }
      } else if (h && act.effect === "damage" && (h.w === "sundering_crossbow" || h.w === "chaotic_flail") && act.targets.length > 1) flash(act, h)
      if (h && act.effect === "damage" && (h.w === "cursed_bow" || h.w === "furious_spear") && act.targets.some(t => t.dHP < 0)) flash(act, h)
      if (act.effect === "damage" && a?.side === "m") {
        for (const t of act.targets) {
          const g = t.side === "p" && holders.find(x => x.w === "griffin_bulwark" && x.i === t.i)
          if (g) flash(act, g)
        }
      }
      if (!a && act.style === "reflect" && act.targets[0]?.side === "m") {
        const p = holders.find(x => x.w === "regal_sword" && U.p[x.i].hp > 0)
        if (p) {
          Object.assign(act, { actor: { side: "p", i: p.i }, style: U.p[p.i].style, element: U.p[p.i].element })
          flash(act, p)
        }
      }
    }
  }

  const later = (ms, fn) => (ms > 0 ? setTimeout(fn, ms) : fn())
  const fmt = n => {
    n = Math.abs(Math.round(n))
    return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? (n / 1e3).toFixed(1) + "K" : String(n)
  }
  const pct = (a, b) => Math.max(0, Math.min(100, (a / (b || 1)) * 100)) + "%"

  const isGuildArea = a => !!(a.querySelector('[class*="BattlePanel_guildPartyArea"]') || a.closest('[class*="GuildPanel_guildPanel"]'))
  const battleAreas = () => [...document.querySelectorAll('[class*="BattlePanel_battleArea"]')]
  const ownArea = () => battleAreas().find(a => !isGuildArea(a)) || null
  const guildArea = () => battleAreas().find(a => isGuildArea(a) && a.offsetParent) || null
  function cardEl(side, i) {
    const area = ownArea()?.querySelector(side === "p" ? '[class*="BattlePanel_playersArea"]' : '[class*="BattlePanel_monstersArea"]')
    const grid = area?.querySelector('[class*="BattlePanel_combatUnitGrid"]')
    return grid?.children[i] || null
  }

  const ZONE_LOC = {"abyssal_imp":"infernal_abyss","alligator":"swamp_planet","aqua_planet":"aqua_planet","aquahorse":"aqua_planet","bear_with_it":"bear_with_it","black_bear":"bear_with_it","centaur_archer":"jungle_planet","chimerical_den":"chimerical_den","crab":"aqua_planet","elementalist":"sorcerers_tower","enchanted_fortress":"enchanted_fortress","eye":"planet_of_the_eyes","eyes":"planet_of_the_eyes","flame_sorcerer":"sorcerers_tower","fly":"smelly_planet","frog":"swamp_planet","gobo_boomy":"gobo_planet","gobo_planet":"gobo_planet","gobo_shooty":"gobo_planet","gobo_slashy":"gobo_planet","gobo_smashy":"gobo_planet","gobo_stabby":"gobo_planet","golem_cave":"golem_cave","granite_golem":"golem_cave","grizzly_bear":"bear_with_it","gummy_bear":"bear_with_it","ice_sorcerer":"sorcerers_tower","infernal_abyss":"infernal_abyss","infernal_warlock":"infernal_abyss","jungle_planet":"jungle_planet","jungle_sprite":"jungle_planet","magnetic_golem":"golem_cave","myconid":"jungle_planet","nom_nom":"aqua_planet","novice_sorcerer":"sorcerers_tower","panda":"bear_with_it","pirate_cove":"pirate_cove","planet_of_the_eyes":"planet_of_the_eyes","polar_bear":"bear_with_it","porcupine":"smelly_planet","rat":"smelly_planet","sea_snail":"aqua_planet","sinister_circus":"sinister_circus","skunk":"smelly_planet","slimy":"smelly_planet","smelly_planet":"smelly_planet","snake":"swamp_planet","sorcerers_tower":"sorcerers_tower","soul_hunter":"infernal_abyss","stalactite_golem":"golem_cave","swamp_planet":"swamp_planet","swampy":"swamp_planet","treant":"jungle_planet","turtle":"aqua_planet","twilight_zone":"twilight_zone","vampire":"twilight_zone","veyes":"planet_of_the_eyes","werewolf":"twilight_zone","zombie":"twilight_zone"}
  const MONSTER_LOC = {"abyssal_imp":"infernal_abyss","alligator":"swamp_planet","sea_snail":"aqua_planet","crab":"aqua_planet","aquahorse":"aqua_planet","nom_nom":"aqua_planet","turtle":"aqua_planet","marine_huntress":"aqua_planet","gummy_bear":"bear_with_it","panda":"bear_with_it","black_bear":"bear_with_it","grizzly_bear":"bear_with_it","polar_bear":"bear_with_it","red_panda":"bear_with_it","centaur_archer":"jungle_planet","elementalist":"sorcerers_tower","eye":"planet_of_the_eyes","eyes":"planet_of_the_eyes","flame_sorcerer":"sorcerers_tower","fly":"smelly_planet","frog":"swamp_planet","gobo_boomy":"gobo_planet","gobo_stabby":"gobo_planet","gobo_slashy":"gobo_planet","gobo_smashy":"gobo_planet","gobo_shooty":"gobo_planet","gobo_chieftain":"gobo_planet","magnetic_golem":"golem_cave","stalactite_golem":"golem_cave","granite_golem":"golem_cave","crystal_colossus":"golem_cave","ice_sorcerer":"sorcerers_tower","soul_hunter":"infernal_abyss","infernal_warlock":"infernal_abyss","demonic_overlord":"infernal_abyss","jungle_sprite":"jungle_planet","myconid":"jungle_planet","treant":"jungle_planet","luna_empress":"jungle_planet","novice_sorcerer":"sorcerers_tower","veyes":"planet_of_the_eyes","the_watcher":"planet_of_the_eyes","porcupine":"smelly_planet","rat":"smelly_planet","skunk":"smelly_planet","slimy":"smelly_planet","snake":"swamp_planet","chronofrost_sorcerer":"sorcerers_tower","swampy":"swamp_planet","giant_shoebill":"swamp_planet","zombie":"twilight_zone","vampire":"twilight_zone","werewolf":"twilight_zone","dusk_revenant":"twilight_zone"}
  const where = { zone: null, tier: 0, labyrinth: false }
  const shortId = h => (h ? String(h).split("/").pop() : null)
  function combatActionIn(obj) {
    const party = obj.partyInfo?.party
    if (party?.actionHrid?.startsWith("/actions/combat/")) return party
    for (const list of [obj.endCharacterActions, obj.characterActions]) {
      if (!Array.isArray(list)) continue
      const a = list.find(x => x?.actionHrid?.startsWith("/actions/combat/") && !x.isDone)
      if (a) return a
    }
    return null
  }
  function labyrinthBg(floor) {
    const d = "labyrinth_d" + Math.min(5, Math.max(1, Math.ceil((floor || 1) / 4)))
    return Assets.has("bg", d) ? d : "labyrinth"
  }
  const unitSize = (SW, SH, n) => Math.min(SH * 0.5, (SW * 0.44) / (1 + 0.72 * (Math.max(n, 3) - 1)))
  function stageLocation() {
    if (where.labyrinth) return labyrinthBg(where.floor)
    const loc = ZONE_LOC[where.zone]
    if (loc) return loc
    const votes = {}
    for (const u of units.m) {
      const l = MONSTER_LOC[shortId(u.hrid)]
      if (l) votes[l] = (votes[l] || 0) + 1
    }
    return Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0] || null
  }

  const Assets = (() => {
    let manifest = GM_getValue("battle_fx_manifest_v1", null)
    let fetchedAt = GM_getValue("battle_fx_manifest_at_v1", 0)
    let loading = false
    const listeners = []
    const custom = () => !!cfg.assetBase && !/^https:\/\/cdn\.jsdelivr\.net\/gh\/wow121\/mwi-battle-fx@main\/*$/.test(cfg.assetBase)
    const base = () => (custom() ? cfg.assetBase : DEFAULT_ASSET_BASE).replace(/\/+$/, "")
    let source = ""
    function refresh(force) {
      if (loading || (!force && manifest && Date.now() - fetchedAt < 1800e3)) return
      loading = true
      const urls = custom() ? [base() + "/assets/manifest.json"] : MANIFEST_URLS
      const next = k => {
        if (k >= urls.length) return (loading = false)
        GM_xmlhttpRequest({
          method: "GET",
          url: urls[k] + "?t=" + Math.floor(Date.now() / 300e3),
          timeout: 15000,
          onload: r => {
            try {
              manifest = JSON.parse(r.responseText)
              if (!manifest.rev) manifest.rev = (/@([0-9a-f]{7,40})\//.exec(urls[k]) || [])[1]
              if (urls[k].includes("@" + ASSET_REV + "/")) {
                manifest.rev = ASSET_REV
                delete manifest.revs
              }
              fetchedAt = Date.now()
              source = urls[k]
              loading = false
              GM_setValue("battle_fx_manifest_v1", manifest)
              GM_setValue("battle_fx_manifest_at_v1", fetchedAt)
              index()
              listeners.forEach(f => f())
            } catch (e) {
              next(k + 1)
            }
          },
          onerror: () => next(k + 1),
          ontimeout: () => next(k + 1),
        })
      }
      next(0)
    }
    const has = (kind, id) => !!id && !!manifest?.[kind]?.includes(id)
    const JSD = DEFAULT_ASSET_BASE.replace(/@main$/, "@")
    let mirror = GM_getValue("battle_fx_mirror_v1", false)
    let probing = false
    let probedAt = 0
    function probe(again) {
      if (custom() || (!again && (probing || Date.now() - probedAt < 60e3))) return
      probing = true
      probedAt = Date.now()
      const done = ok => {
        if (!ok && !mirror && !again) return probe(true)
        probing = false
        if (mirror === !ok) return
        mirror = !ok
        GM_setValue("battle_fx_mirror_v1", mirror)
        for (const el of document.querySelectorAll("img")) if (!(el.complete && el.naturalWidth) && el.src.includes(other())) el.src = remap(el.src)
        listeners.forEach(f => f())
      }
      GM_xmlhttpRequest({
        method: "GET",
        url: JSD + (manifest?.rev || ASSET_REV) + "/assets/manifest.json?p=" + Date.now(),
        timeout: 20000,
        onload: r => {
          try {
            done(r.status < 400 && !!JSON.parse(r.responseText))
          } catch (e) {
            done(false)
          }
        },
        onerror: () => done(false),
        ontimeout: () => done(false),
      })
    }
    const other = () => (mirror ? JSD : MIRROR)
    const remap = src => String(src).split(other()).join(mirror ? MIRROR : JSD)
    const ours = src => !custom() && (String(src).startsWith(JSD) || String(src).startsWith(MIRROR))
    const failed = src => ours(src) && probe()
    const tries = new WeakMap()
    document.addEventListener(
      "error",
      e => {
        const el = e.target
        if (!(el instanceof HTMLImageElement)) return
        const src = el.getAttribute("src") || ""
        if (!ours(src)) return
        failed(src)
        const n = tries.get(el) || 0
        if (n >= 3) return
        tries.set(el, n + 1)
        setTimeout(() => {
          if (el.isConnected && el.getAttribute("src") === src) el.src = remap(src.replace(/[?&]r=\d+$/, "")) + "?r=" + (n + 1)
        }, [2e3, 6e3, 15e3][n])
      },
      true,
    )
    document.addEventListener("load", e => e.target instanceof HTMLImageElement && tries.delete(e.target), true)
    let revOf = null
    let revsOf = null
    function fileRev(path) {
      if (revsOf !== manifest) {
        revsOf = manifest
        revOf = new Map()
        for (const [r, paths] of Object.entries(manifest?.revs || {})) for (const f of paths) revOf.set(f, r)
      }
      return revOf.get(path) || manifest?.rev
    }
    const root = r => (custom() ? base() : mirror ? MIRROR + (r || "main") : r ? JSD + r : base())
    const netUrl = path => root(fileRev(path)) + "/assets/" + path
    const STORE = "bfx-art-v1"
    const KEY = "https://bfx-art.invalid/"
    const blobs = new Map() // "<rev>/<path>" -> blob: url
    const pending = new Map()
    let store = null
    const blobShows = () =>
      new Promise(ok => {
        const gif = Uint8Array.from(atob("R0lGODlhAQABAAAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="), c => c.charCodeAt(0))
        const im = new Image()
        im.onload = () => ok(true)
        im.onerror = () => ok(false)
        setTimeout(() => ok(false), 5000)
        im.src = URL.createObjectURL(new Blob([gif], { type: "image/gif" }))
      })
    const openStore = () => (store ||= (async () => (globalThis.caches && (await blobShows()) ? await caches.open(STORE) : null))().catch(() => null))
    const keyOf = path => (!custom() && manifest ? fileRev(path) + "/" + path : null)
    let indexed = null
    let indexedFor = null
    function index() {
      if (custom() || !manifest) return Promise.resolve()
      if (indexedFor !== manifest) {
        indexedFor = manifest
        indexed = (async () => {
          const c = await openStore()
          if (!c) return
          const keep = []
          for (const req of await c.keys()) {
            const k = req.url.slice(KEY.length)
            const path = k.slice(k.indexOf("/") + 1)
            if (keyOf(path) !== k) c.delete(req).catch(() => {})
            else if (!blobs.has(k)) keep.push([k, req])
          }
          await Promise.all(keep.map(async ([k, req]) => {
            const r = await c.match(req)
            if (r && !blobs.has(k)) blobs.set(k, URL.createObjectURL(await r.blob()))
          }))
        })().catch(e => {
        })
      }
      return indexed
    }
    function src(path) {
      const k = keyOf(path)
      if (!k) return Promise.resolve(netUrl(path))
      if (blobs.has(k)) return Promise.resolve(blobs.get(k))
      if (!pending.has(k))
        pending.set(
          k,
          (async () => {
            await index()
            if (blobs.has(k)) return blobs.get(k)
            const net = netUrl(path)
            const c = await openStore()
            if (!c) return net
            const r = await fetch(net, { cache: "force-cache" })
            if (!r.ok) throw new Error(r.status + " " + net)
            const b = await r.blob()
            let u = null
            try {
              await c.put(KEY + k, new Response(b, { headers: { "content-type": r.headers.get("content-type") || b.type } }))
              const back = await c.match(KEY + k)
              if (back) u = URL.createObjectURL(await back.blob())
            } catch (e) {
            }
            u ||= URL.createObjectURL(b)
            blobs.set(k, u)
            return u
          })().finally(() => pending.delete(k)),
        )
      return pending.get(k).catch(() => (failed(netUrl(path)), netUrl(path)))
    }
    const warming = new Set()
    function url(path) {
      const k = keyOf(path)
      if (k && blobs.has(k)) return blobs.get(k)
      if (k && !warming.has(k)) {
        warming.add(k)
        setTimeout(() => src(path).catch(() => {}), 3000)
      }
      return netUrl(path)
    }
    const fetchArt = path => src(path).then(u => fetch(u).catch(e => (u.startsWith("blob:") ? fetch(netUrl(path)) : Promise.reject(e))))
    index()
    return { info: () => ({ rev: manifest?.rev, source, fetchedAt, base: cfg.assetBase || "", mirror, cached: blobs.size }), refresh, probe, failed, has, url, net: netUrl, src, fetch: fetchArt, ready: index, list: kind => manifest?.[kind] || [], get: k => manifest?.[k], onChange: f => listeners.push(f) }
  })()

  const VISIBLE_SLOTS = ["head", "body", "legs", "feet", "hands", "main_hand", "two_hand", "off_hand", "back"]
  const Looks = (() => {
    const me = { name: null, avatar: null, outfit: null, items: {}, enh: {} }
    const profiles = GM_getValue("battle_fx_profiles_v1", {}) // player name -> {avatar, outfit, items, enh}
    function findKey(o, re, depth = 3) {
      if (!o || typeof o !== "object" || depth < 0) return undefined
      for (const k of Object.keys(o)) if (re.test(k) && typeof o[k] === "string") return o[k]
      for (const k of Object.keys(o)) {
        const v = o[k]
        if (v && typeof v === "object" && !Array.isArray(v)) {
          const r = findKey(v, re, depth - 1)
          if (r !== undefined) return r
        }
      }
      return undefined
    }
    const avatarOf = o => ({ avatar: shortId(findKey(o, /^avatarHrid$/i)), outfit: shortId(findKey(o, /^avatarOutfitHrid$/i)) })
    function itemsFrom(list) {
      const items = {}
      for (const it of Array.isArray(list) ? list : Object.values(list || {})) {
        const slot = shortId(it?.itemLocationHrid)
        if (VISIBLE_SLOTS.includes(slot) && it.itemHrid) items[slot] = shortId(it.itemHrid)
      }
      return items
    }
    function toolsFrom(list) {
      const out = {}
      for (const it of Array.isArray(list) ? list : Object.values(list || {})) {
        const slot = shortId(it?.itemLocationHrid) || ""
        if (slot.endsWith("_tool") && it.itemHrid) out[slot.replace(/_tool$/, "")] = { id: shortId(it.itemHrid), enh: it.enhancementLevel || 0 }
      }
      return out
    }
    function enhFrom(list) {
      const enh = {}
      for (const it of Array.isArray(list) ? list : Object.values(list || {})) {
        const slot = shortId(it?.itemLocationHrid)
        if (VISIBLE_SLOTS.includes(slot) && it.enhancementLevel > 0) enh[slot] = it.enhancementLevel
      }
      return enh
    }
    function onMessage(obj) {
      if (obj.type === "init_character_data") {
        me.name = obj.character?.name || me.name
        Object.assign(me, avatarOf(obj.character || {}))
        if (!me.avatar) Object.assign(me, avatarOf(obj))
        me.items = itemsFrom(obj.characterItems)
        me.enh = enhFrom(obj.characterItems)
      } else if (obj.type === "profile_shared") {
        const p = obj.profile || {}
        const name = p.sharableCharacter?.name
        if (name) {
          profiles[name] = { ...avatarOf(p.sharableCharacter), items: itemsFrom(p.wearableItemMap), enh: enhFrom(p.wearableItemMap), tools: toolsFrom(p.wearableItemMap) }
          GM_setValue("battle_fx_profiles_v1", profiles)
        }
      } else if (Array.isArray(obj.endCharacterItems)) {
        for (const it of obj.endCharacterItems) {
          const slot = shortId(it.itemLocationHrid)
          const id = shortId(it.itemHrid)
          if (VISIBLE_SLOTS.includes(slot) && it.count > 0) {
            me.items[slot] = id
            me.enh[slot] = it.enhancementLevel || 0
          } else {
            for (const s of VISIBLE_SLOTS) {
              if (me.items[s] !== id) continue
              delete me.items[s]
              delete me.enh[s]
            }
          }
        }
      }
    }
    function cardLook(i) {
      const out = {}
      for (const u of cardEl("p", i)?.querySelectorAll("use") || []) {
        const h = u.getAttribute("href") || u.getAttribute("xlink:href") || ""
        if (/avatar_outfits/.test(h)) out.outfit = h.split("#")[1]
        else if (/avatars?[_.]/.test(h) && !/background|border/.test(h)) out.avatar = h.split("#")[1]
      }
      return out
    }
    function hash(str) {
      let h1 = 0x811c9dc5
      let h2 = 0x01000193
      for (let i = 0; i < str.length; i++) {
        h1 = Math.imul(h1 ^ str.charCodeAt(i), 16777619)
        h2 = Math.imul(h2 ^ str.charCodeAt(i), 2246822519)
      }
      return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)
    }
    function spec(u, mode) {
      const items = u.items || {}
      const weapon = items.main_hand || items.two_hand || null
      if (mode === "equip" && Object.keys(items).length) {
        const sorted = {}
        for (const s of VISIBLE_SLOTS) if (items[s]) sorted[s] = items[s]
        return { mode: "equip", avatar: u.avatar || null, style: u.style, weapon, items: sorted }
      }
      if (u.avatar) return { mode: "outfit", avatar: u.avatar, outfit: u.outfit || null, style: u.style, weapon }
      return null
    }
    const idOf = sp => sp.mode[0] + "_" + hash(JSON.stringify(sp))
    function assign(u, i) {
      const prof = u.name && u.name === me.name ? me : profiles[u.name] || {}
      const fromBattle = avatarOf(u.raw || {})
      const card = cardLook(i)
      u.avatar = fromBattle.avatar || prof.avatar || card.avatar || null
      u.outfit = fromBattle.outfit || prof.outfit || card.outfit || null
      u.items = prof.items || {}
      u.enh = prof.enh || {}
      const modes = cfg.lookMode === "outfit" ? ["outfit", "equip"] : ["equip", "outfit"]
      u.lookId = null
      for (const m of modes) {
        const sp = spec(u, m)
        if (!sp) continue
        const id = idOf(sp)
        if (Assets.has("p", id)) {
          u.lookId = id
          break
        }
      }
    }
    function assignGuild(u) {
      const prof = u.name && u.name === me.name ? me : profiles[u.name] || {}
      const fromBattle = avatarOf(u.raw || {})
      u.avatar = fromBattle.avatar || prof.avatar || null
      u.outfit = fromBattle.outfit || prof.outfit || null
      u.items = prof.items || {}
      u.enh = prof.enh || {}
      u.lookId = null
      if (/shield|bulwark|aegis|buckler/.test(u.items.off_hand || u.items.two_hand || "")) u.tank = true
    }
    return { onMessage, assign, assignGuild, me, toolOf: (name, skill) => profiles[name]?.tools?.[skill] || null, profileOf: name => profiles[name] || null }
  })()

  const Doll = (() => {
    let index = null
    let loading = false
    const listeners = []
    function load() {
      if (index || loading || !Assets.get("doll")) return
      loading = true
      Assets.fetch("doll/index.json")
        .then(r => r.json())
        .then(j => {
          loading = false
          index = j
          listeners.forEach(f => f())
        })
        .catch(e => {
          loading = false
        })
    }
    Assets.onChange(load)
    const ready = () => (load(), !!index)
    const base = id => id && String(id).replace(/_refined$/, "")
    function held(id) {
      const k = ready() && base(id)
      const rects = k && index.layers[k]
      const r = rects && (rects.weapon || rects.off)
      if (!r) return null
      const [sx, sy, w, h, dx, dy] = r
      const fist = index.rig.pivots.fist
      const grip = rects.weapon ? [fist[0] / 2 - dx, fist[1] / 2 - dy] : [w / 2, h * 0.6]
      const W = Math.max(...Object.values(rects).map(x => x[0] + x[2])) + 2
      const H = Math.max(...Object.values(rects).map(x => x[1] + x[3]))
      return { url: Assets.url("doll/" + k + ".webp"), path: "doll/" + k + ".webp", rect: [sx, sy, w, h], grip, W, H, mid: !!index.dirs?.[k]?.[1], dir: index.dirs?.[k]?.[0] }
    }
    const list = prefix => (index ? Object.keys(index.layers).filter(k => (prefix ? k.startsWith(prefix) : !/^[ao]_/.test(k))) : [])
    return { ready, held, onLoad: f => listeners.push(f), list, slotOf: id => index?.slots?.[id], nameOf: id => index?.names?.[id] || id }
  })()

  const Stage = (() => {
    const SVGNS = "http://www.w3.org/2000/svg"
    const actors = { p: [], m: [] }
    const fx = [] // canvas effects {t0, dur, draw(ctx, p, now), done}
    let stageEl, viewEl, worldEl, canvas, ctx, banner, waitEl, bgEl, locEl
    const view = { z: 1, x: 0, y: 0 }
    let cres = 1
    let host = null
    let mode = ""
    let shown = units
    let bgKey = ""
    let tabBtn, panel, indicator
    let active = false
    let restore = [] // [element, prop, value] to undo when leaving our tab
    let boxObserver = null
    let SW = 0
    let SH = 0
    let dpr = 1
    let raf = 0
    let playersKey = ""
    let syncTimer = 0
    const now = () => performance.now()

    function injectCss() {
      if (document.getElementById("bfx-css")) return
      const st = document.createElement("style")
      st.id = "bfx-css"
      st.textContent = `
.bfx-panel{padding:6px 4px;font:12px/1.2 sans-serif;color:#dfe6ff}
/* isolate: our z-indexes stay inside the stage, so game popups and tooltips are never covered */
.bfx-stage{position:relative;isolation:isolate;z-index:0;width:100%;min-height:200px;overflow:hidden;resize:vertical;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:
 radial-gradient(ellipse 60% 30% at 50% 100%,rgba(120,140,255,.18),transparent),
 linear-gradient(180deg,#141b38 0%,#22305e 48%,#3a3a62 64%,#2b2742 65%,#1e1b30 100%)}
.bfx-view{position:absolute;inset:0;transform-origin:0 0}
.bfx-loc{position:absolute;left:6px;top:4px;z-index:20;padding:1px 9px;font:600 12px/18px sans-serif;color:#eef2ff;background:rgba(10,14,30,.6);border:1px solid rgba(255,255,255,.15);border-radius:10px;text-shadow:0 1px 2px #000}
.bfx-guild .bfx-loc{left:84px}
.bfx-world{position:absolute;inset:0}
.bfx-guild{cursor:grab;touch-action:none}
.bfx-stage.bfx-hot{cursor:pointer}
.bfx-zoom{display:none;position:absolute;left:4px;top:2px;z-index:20;gap:3px;pointer-events:auto!important}
.bfx-guild .bfx-zoom{display:flex}
.bfx-zoom button{width:22px;height:20px;padding:0;font:13px/18px sans-serif;color:#dfe6ff;background:rgba(20,26,52,.85);border:1px solid #4a5590;border-radius:6px;cursor:pointer}
.bfx-tiny .bfx-name,.bfx-tiny .bfx-chips,.bfx-guild .bfx-p .bfx-hpt{display:none}
.bfx-guild .bfx-p .bfx-name{font-size:1em}
/* names may spill past the unit's width (centred) before they are cut short */
.bfx-name{display:flex;justify-content:center;width:max-content;max-width:170%;margin-left:50%;transform:translateX(-50%)}
.bfx-name>span{min-width:0;overflow:hidden;text-overflow:ellipsis}
.bfx-name>b{flex:none;white-space:pre}
.bfx-guild .bfx-p .bfx-hud{width:90%}
.bfx-guild .bfx-p .bfx-bar{height:.3em;margin-top:.1em}
.bfx-bg{position:absolute;inset:0;background:center 85%/cover no-repeat;opacity:0;transition:opacity .6s}
.bfx-bg:after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.15),transparent 30%,transparent 70%,rgba(0,0,0,.35))}
/* frames are the 512px pose cell plus a 96px margin all round: scale up so the cell fills the actor box */
.bfx-sprite>img{position:absolute;left:-18.75%;top:-18.75%;width:137.5%;height:137.5%;display:block}
.bfx-art .bfx-shadow{bottom:2%;height:10%;width:56%}
.bfx-rings{position:absolute;left:50%;bottom:0;width:0;height:0}
.bfx-ring{position:absolute;border-radius:50%;border:2px solid;transform:translate(-50%,-50%);animation:bfx-ring 2.4s ease-in-out infinite}
@keyframes bfx-ring{0%,100%{opacity:.45}50%{opacity:.95}}
/* chips float above the name (growing upward) so a buff never pushes the name and bars down */
.bfx-chips{position:absolute;left:0;right:0;bottom:100%;display:flex;justify-content:center;flex-wrap:nowrap;gap:2px;margin-bottom:2px}
.bfx-chip{width:14px;height:14px;border-radius:50%;font:700 9px/14px sans-serif;text-align:center;color:#1a1a1a;box-shadow:0 0 3px rgba(0,0,0,.8)}
.bfx-chip.debuff{color:#fff;background:#5a1a24!important;border:1px solid #ff5a6a;line-height:12px}
.bfx-chip.more{width:auto!important;padding:0 3px;border-radius:7px;color:#fff;background:rgba(20,24,40,.85);border:1px solid rgba(255,255,255,.35);box-sizing:border-box}
.bfx-bubble{position:absolute;left:-12%;right:-12%;top:-8%;bottom:-4%;border-radius:50%;border:2px solid rgba(255,226,122,.85);background:radial-gradient(ellipse at 50% 35%,rgba(255,240,180,.08),rgba(255,214,90,.22) 70%,rgba(255,214,90,.05));box-shadow:0 0 14px rgba(255,214,90,.7),inset 0 0 12px rgba(255,214,90,.5);animation:bfx-ring 1.6s ease-in-out infinite;pointer-events:none}
.bfx-hpt{position:absolute;left:0;right:0;top:-1px;font-size:9px;line-height:5px;text-align:center;text-shadow:0 0 2px #000,0 0 2px #000}
.bfx-stage>*{pointer-events:none}
/* effects are light on black: screen-blend the whole canvas so black is see-through over the scene */
.bfx-stage canvas{position:absolute;inset:0;width:100%;height:100%;z-index:5000;mix-blend-mode:screen}
.bfx-actor{position:absolute;transform:translate(-50%,-100%)}
.bfx-shadow{position:absolute;left:50%;bottom:-6%;width:72%;height:16%;transform:translateX(-50%);border-radius:50%;background:radial-gradient(rgba(0,0,0,.55),transparent 70%)}
.bfx-move,.bfx-pose,.bfx-hit,.bfx-idle,.bfx-sprite{position:absolute;inset:0;transform-origin:50% 100%}
.bfx-idle{animation:bfx-bob 1.8s ease-in-out infinite}
@keyframes bfx-bob{0%,100%{transform:translateY(0) scale(1,1)}50%{transform:translateY(-3%) scale(1.025,.975)}}
.bfx-dead .bfx-idle{animation-play-state:paused}
.bfx-sprite svg{width:100%;height:100%;display:block;overflow:visible}
/* held weapon / off-hand on the game look: turned on the hand by pose (svg user units) */
.bfx-wpn,.bfx-off{transition:transform .14s ease-out}
.bfx-wpn{transform-origin:64px 72px}
.bfx-off{transform-origin:20px 78px}
[data-pose=windup] .bfx-wpn{transform:rotate(-60deg)}
[data-pose=strike] .bfx-wpn{transform:translate(4px,4px) rotate(75deg)}
[data-pose=strike] .bfx-off{transform:translateX(4px)}
[data-pose=windup] .bfx-wpn[data-mid]{transform:rotate(-15deg)}
[data-pose=strike] .bfx-wpn[data-mid]{transform:translateX(5px) rotate(12deg)}
/* melee weapon swings by style: slash sweeps from high behind, stab levels the weapon and thrusts, smash goes overhead */
[data-style=slash][data-pose=windup] .bfx-wpn{transform:rotate(-110deg)}
[data-style=slash][data-pose=strike] .bfx-wpn{transform:translate(4px,4px) rotate(100deg)}
[data-style=stab][data-pose=windup] .bfx-wpn{transform:translateX(-12px) rotate(82deg)}
[data-style=stab][data-pose=strike] .bfx-wpn{transform:translateX(16px) rotate(88deg)}
[data-style=smash][data-pose=windup] .bfx-wpn{transform:translateY(-8px) rotate(-125deg)}
[data-style=smash][data-pose=strike] .bfx-wpn{transform:translateY(6px) rotate(125deg)}
/* bulwarks bash: drawn back, then the whole shield shoved forward (no overhead swing) */
.bfx-sprite[data-pose=windup] .bfx-wpn[data-big]{transform:translateX(-6px) rotate(-8deg)}
.bfx-sprite[data-pose=strike] .bfx-wpn[data-big]{transform:translateX(14px) rotate(5deg)}
[data-style=ranged][data-pose=windup] .bfx-wpn{transform:translateX(-3px) rotate(-10deg)}
[data-style=ranged][data-pose=strike] .bfx-wpn{transform:translateX(-6px)}
[data-style=magic][data-pose=windup] .bfx-wpn,[data-pose=cast] .bfx-wpn{transform:translateY(-12px) rotate(-25deg)}
[data-style=magic][data-pose=strike] .bfx-wpn{transform:translate(6px,-4px) rotate(30deg)}
[data-pose=hurt] .bfx-wpn{transform:rotate(-25deg)}
[data-pose=hurt] .bfx-off{transform:rotate(12deg)}
[data-pose=dead] .bfx-wpn{transform:translate(8px,16px) rotate(100deg)}
.bfx-hud{position:absolute;left:50%;top:100%;width:min(84%,140px);transform:translateX(-50%);margin-top:2px}
.bfx-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:center;font-size:11px;font-weight:600;text-shadow:0 1px 2px #000,0 0 3px #000}
.bfx-bar{position:relative;height:4px;margin-top:2px;background:rgba(0,0,0,.6);border-radius:2px;overflow:visible;box-shadow:0 0 0 1px rgba(0,0,0,.4)}
.bfx-bar i{display:block;height:100%;width:100%;border-radius:2px;transition:width .3s}
.bfx-num.bfx-crit{font-style:italic;-webkit-text-stroke:1.5px #5a1a00;text-shadow:0 0 6px rgba(255,170,40,.9),0 2px 3px rgba(0,0,0,.7)}
.bfx-num.bfx-crit small{display:block;font-size:.5em;line-height:1;text-align:center;letter-spacing:1px;-webkit-text-stroke:1px #5a1a00}
.bfx-num{position:absolute;left:0;top:0;z-index:6000;font:900 16px/1 sans-serif;white-space:nowrap;-webkit-text-stroke:1px rgba(0,0,0,.85);paint-order:stroke fill;text-shadow:0 2px 3px rgba(0,0,0,.6)}
.bfx-banner{position:absolute;left:50%;top:8px;z-index:6000;transform:translateX(-50%);padding:4px 14px;border:1px solid rgba(255,255,255,.35);border-radius:4px;background:linear-gradient(#26306a,#121a3c);font-weight:700;font-size:13px;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.5);opacity:0}
.bfx-wait{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;opacity:.5}
.bfx-live-slot{position:absolute;inset:0;z-index:5}
.bfx-stage.bfx-live{position:absolute;inset:0;height:auto;min-height:0;resize:none;border-radius:6px}
.bfx-toggle{position:absolute;top:2px;right:4px;z-index:20;padding:2px 8px;font:12px/18px sans-serif;color:#dfe6ff;background:rgba(20,26,52,.85);border:1px solid #4a5590;border-radius:10px;cursor:pointer}
.bfx-toggle:hover{background:#2a3460}
.bfx-arena{position:relative;width:100%;overflow:hidden;border-radius:8px;border:1px solid rgba(255,255,255,.12);color:#dfe6ff;font:13px sans-serif}
.bfx-live-slot>.bfx-arena{position:absolute;inset:0;border-radius:6px}
`
      document.head.appendChild(st)
    }

    const TAB_RE = /^(交战|Battle|Combat)(\s*#\s*[\d,]+)?$/i
    const TAB_SEL = '.MuiTab-root,[role="tab"],button'
    function findBattleTab() {
      for (const b of document.querySelectorAll(TAB_SEL))
        if (!b.classList.contains("bfx-tab") && TAB_RE.test(b.textContent.replace(/\s+/g, " ").trim())) return b
      return null
    }
    function panelsBox(btn) {
      for (let el = btn.parentElement; el && el !== document.body; el = el.parentElement) {
        const c = el.querySelector('[class*="tabPanelsContainer"]')
        if (c) return c
      }
      return null
    }
    function ensureTab() {
      if (cfg.enabled && tabBtn?.isConnected && panel?.isConnected) return
      if (active) deactivate()
      tabBtn?.remove()
      panel?.remove()
      tabBtn = panel = null
      if (!cfg.enabled || !DEV) return
      const ref = findBattleTab()
      const box = ref && panelsBox(ref)
      if (!box) return
      injectCss()
      tabBtn = ref.cloneNode(true)
      tabBtn.classList.remove("Mui-selected")
      tabBtn.classList.add("bfx-tab")
      tabBtn.setAttribute("aria-selected", "false")
      tabBtn.removeAttribute("id")
      tabBtn.removeAttribute("aria-controls")
      const tw = document.createTreeWalker(tabBtn, NodeFilter.SHOW_TEXT)
      let labeled = false
      for (let n; (n = tw.nextNode()); ) {
        if (!n.nodeValue.trim()) continue
        n.nodeValue = labeled ? "" : L("动画测试", "FX Lab")
        labeled = true
      }
      ref.after(tabBtn)
      panel = document.createElement("div")
      panel.className = "bfx-panel"
      panel.style.display = "none"
      box.appendChild(panel)
      tabBtn.addEventListener("click", e => {
        e.preventDefault()
        e.stopPropagation()
        activate()
      })
      ref.parentElement.addEventListener(
        "click",
        e => {
          const b = e.target.closest?.(TAB_SEL)
          if (b && b !== tabBtn && active) deactivate()
        },
        true,
      )
    }
    function activate() {
      if (active || !panel) return
      if (mode === "live") detach()
      const set = (el, prop, val) => {
        restore.push([el, prop, el.style[prop]])
        el.style[prop] = val
      }
      const box = panel.parentElement
      const hideGamePanels = () => {
        for (const c of box.children) if (c !== panel && c.style.display !== "none") set(c, "display", "none")
      }
      hideGamePanels()
      boxObserver = new MutationObserver(hideGamePanels)
      boxObserver.observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] })
      for (const b of tabBtn.parentElement.querySelectorAll(".Mui-selected")) {
        b.classList.remove("Mui-selected")
        restore.push([b, "class", "Mui-selected"])
      }
      indicator = tabBtn.closest(".MuiTabs-root")?.querySelector(".MuiTabs-indicator")
      if (indicator) set(indicator, "opacity", "0")
      tabBtn.classList.add("Mui-selected")
      tabBtn.setAttribute("aria-selected", "true")
      panel.style.display = ""
      active = true
      attach(Lab.render(panel), "test")
    }
    function deactivate() {
      active = false
      boxObserver?.disconnect()
      boxObserver = null
      for (const [el, prop, val] of restore.reverse()) {
        if (prop === "class") el.classList.add(val)
        else el.style[prop] = val
      }
      restore = []
      tabBtn?.classList.remove("Mui-selected")
      tabBtn?.setAttribute("aria-selected", "false")
      if (panel) panel.style.display = "none"
      Lab.stop()
      if (mode === "test") detach()
      Live.ensure()
    }
    function open() {
      ensureTab()
      if (!tabBtn) return false
      activate()
      return true
    }
    function createStage() {
      stageEl = document.createElement("div")
      stageEl.className = "bfx-stage"
      stageEl.innerHTML =
        '<div class="bfx-view"><div class="bfx-world"><div class="bfx-bg"></div><canvas></canvas></div></div><div class="bfx-banner"></div><div class="bfx-loc"></div><div class="bfx-wait"></div>' +
        '<div class="bfx-zoom"><button data-z="1.25">＋</button><button data-z="0.8">－</button><button data-z="0">⟲</button></div>'
      viewEl = stageEl.querySelector(".bfx-view")
      worldEl = stageEl.querySelector(".bfx-world")
      bgEl = stageEl.querySelector(".bfx-bg")
      canvas = stageEl.querySelector("canvas")
      canvas.style.opacity = cfg.fxAlpha
      ctx = canvas.getContext("2d")
      banner = stageEl.querySelector(".bfx-banner")
      waitEl = stageEl.querySelector(".bfx-wait")
      locEl = stageEl.querySelector(".bfx-loc")
      waitEl.textContent = L("等待战斗…", "Waiting for battle…")
      zoomControls()
      let hTimer = 0
      new ResizeObserver(() => {
        layout()
        clearTimeout(hTimer)
        hTimer = setTimeout(() => {
          const h = Math.round(stageEl.getBoundingClientRect().height)
          if (mode === "test" && h > 0 && h !== cfg.stageH) {
            cfg.stageH = h
            saveCfg()
          }
        }, 400)
      }).observe(stageEl)
    }
    function setView(z, x, y) {
      view.z = Math.max(1, Math.min(4, z))
      view.x = Math.min(0, Math.max(SW - SW * view.z, x))
      view.y = Math.min(0, Math.max(SH - SH * view.z, y))
      if (viewEl) viewEl.style.transform = view.z === 1 ? "" : `translate(${view.x}px,${view.y}px) scale(${view.z})`
      stageEl?.classList.toggle("bfx-tiny", mode === "guild" && (actors.p[0]?.s || 0) * view.z < 90)
      const res = mode === "guild" && !crowded() ? Math.min(2, Math.ceil(view.z * 2) / 2) : 1
      if (res !== cres) layout()
    }
    function zoomAt(f, mx, my) {
      const z = Math.max(1, Math.min(4, view.z * f))
      setView(z, mx - ((mx - view.x) / view.z) * z, my - ((my - view.y) / view.z) * z)
    }
    function zoomControls() {
      const guild = () => mode === "guild"
      stageEl.addEventListener(
        "wheel",
        e => {
          if (!guild()) return
          e.preventDefault()
          const r = stageEl.getBoundingClientRect()
          zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top)
        },
        { passive: false },
      )
      let drag = null
      stageEl.addEventListener("pointerdown", e => {
        if (!guild() || e.button !== 0 || e.target.closest("button")) return
        drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }
        stageEl.setPointerCapture(e.pointerId)
      })
      stageEl.addEventListener("pointermove", e => drag && setView(view.z, drag.vx + e.clientX - drag.x, drag.vy + e.clientY - drag.y))
      stageEl.addEventListener("pointerup", () => (drag = null))
      stageEl.addEventListener("dblclick", () => guild() && setView(1, 0, 0))
      const unitAt = e => {
        if (mode !== "live" || e.target.closest("button")) return null
        let best = null
        for (const side of ["p", "m"])
          for (const a of actors[side]) {
            const r = a.el.getBoundingClientRect()
            const h = a.el.querySelector(".bfx-hud")?.getBoundingClientRect()
            const bottom = Math.max(r.bottom, h?.bottom || 0)
            if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > bottom) continue
            const d = Math.abs(e.clientX - (r.left + r.right) / 2)
            if (!best || d < best.d) best = { a, d }
          }
        return best && cardEl(best.a.side, best.a.i)
      }
      stageEl.addEventListener("click", e => {
        const card = unitAt(e)
        if (!card) return
        e.stopPropagation()
        ;(card.querySelector('[class*="CombatUnit_unitIconContainer"]') || card).click()
      })
      stageEl.addEventListener("mousemove", e => stageEl.classList.toggle("bfx-hot", !!unitAt(e)))
      stageEl.querySelector(".bfx-zoom").addEventListener("click", e => {
        const f = +e.target.closest("button")?.dataset.z
        if (f === 0) setView(1, 0, 0)
        else if (f) zoomAt(f, SW / 2, SH / 2)
      })
    }
    function attach(newHost, newMode) {
      injectCss()
      if (!stageEl) createStage()
      if (host === newHost && mode === newMode && stageEl.parentElement === newHost) return
      host = newHost
      mode = newMode
      shown = mode === "test" ? Lab.units : mode === "guild" ? gunits : units
      fx.length = 0
      stageEl.classList.toggle("bfx-live", mode === "live" || mode === "guild")
      stageEl.classList.toggle("bfx-guild", mode === "guild")
      view.z = 1
      view.x = view.y = 0
      viewEl.style.transform = ""
      stageEl.style.height = mode === "test" ? cfg.stageH + "px" : ""
      host.appendChild(stageEl)
      reload()
      preloadFx()
      Assets.refresh()
    }
    function detach() {
      fx.length = 0
      if (raf) cancelAnimationFrame(raf)
      raf = 0
      stageEl?.remove()
      host = null
      mode = ""
    }
    function reload() {
      if (!stageEl) return
      if (mode === "live") shown.p.forEach((u, i) => Looks.assign(u, i))
      if (mode === "guild") shown.p.forEach(u => Looks.assignGuild(u))
      playersKey = ""
      rebuild(true)
      setBackground()
      for (const side of ["p", "m"]) actors[side].forEach(a => (setBars(a), shown[side][a.i]?.hp <= 0 && die(a, true), renderStatus(a)))
    }
    function setLocation() {
      if (!locEl) return
      const zh = zhUI()
      const title = id => (zh && ZONE_ZH[id]) || (id || "").replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())
      let text = ""
      let tier = null
      if (mode === "guild") {
        const bosses = [...new Set(shown.m.map(u => nameOf("m", u)).filter(Boolean))]
        text = L("公会试炼", "Guild Trial") + (bosses.length ? " · " + bosses.join(" / ") : "")
        tier = gunits.tier ?? null
      } else if (mode === "test") {
        text = title(Lab.loc())
        tier = Lab.tier()
      } else if (where.labyrinth) text = L("迷宫", "Labyrinth") + (where.floor ? L(` · 第${where.floor}层`, ` · Floor ${where.floor}`) : "")
      else {
        const zone = where.zone && ZONE_ZH[where.zone] ? where.zone : stageLocation()
        text = zone ? title(zone) : ""
        tier = where.tier ?? null
      }
      locEl.style.display = text ? "" : "none"
      locEl.textContent = text
      if (text && tier !== null) locEl.appendChild(tierTag(tier))
    }
    function tierTag(tier) {
      const t = document.createElement("b")
      t.textContent = " T" + tier
      t.style.color = tier >= 4 ? "#ff6a5a" : tier >= 2 ? "#ffcf5a" : "#cfe0ff"
      return t
    }
    const DUNGEONS = new Set(["chimerical_den", "enchanted_fortress", "pirate_cove", "sinister_circus"])
    function tierOf(u) {
      const own = u?.raw?.difficultyTier
      if (typeof own === "number") return own
      if (mode === "guild") return gunits.tier ?? null
      if (mode === "test") return Lab.tier() ?? null
      return where.labyrinth || DUNGEONS.has(where.zone) ? null : where.tier ?? null
    }
    function setBackground() {
      setLocation()
      if (!bgEl) return
      const loc = mode === "test" ? Lab.loc() : mode === "guild" ? "guild_trial" : stageLocation()
      const t = mode === "test" ? Lab.tier() : mode === "guild" ? 0 : where.tier || 0
      const band = t >= 4 ? "__nightmare" : t >= 2 ? "__elite" : ""
      const name = loc && (Assets.has("bg", loc + band) ? loc + band : Assets.has("bg", loc) ? loc : null)
      const key = name + "|" + t
      if (key === bgKey) return
      bgKey = key
      if (!name) {
        bgEl.style.opacity = 0
        return
      }
      const url = Assets.url("bg/" + name + ".webp")
      const img = new Image()
      img.onerror = () => (Assets.failed(url), bgKey === key && (bgKey = ""))
      img.onload = () => {
        bgEl.style.backgroundImage = `url("${url}")`
        bgEl.style.filter = `brightness(${1 - t * 0.035}) saturate(${1 + t * 0.06}) contrast(${1 + t * 0.03})`
        bgEl.style.opacity = 1
      }
      img.src = url
    }
    const visible = () => cfg.enabled && !!stageEl?.isConnected && !document.hidden && (mode === "test" ? active : !!host?.offsetParent)

    const hrefOf = u => u.getAttribute("href") || u.getAttribute("xlink:href") || ""
    let monsterSheet = ""
    const sheets = {}
    const sheetAt = {}
    const sheetsSaved = GM_getValue("battle_fx_sheets_v1", {}) // last seen urls: the items sheet may not be on screen yet
    const HELD = { "bfx-wpn": [58, 30, 46], "bfx-off": [4, 50, 34] }
    const HANDS = { "bfx-wpn": [79, 66], "bfx-off": [21, 67] }
    const HELD_SCALE = 0.2
    const isBulwark = id => /bulwark/.test(id)
    const heldScale = (id, pc) =>
      HELD_SCALE *
      (isBulwark(id) ? 1.8 : Doll.slotOf(id) === "two_hand" && !/bow|shooter|boomstick/.test(id) ? Math.max(1, 470 / Math.hypot(pc.rect[2], pc.rect[3])) : 1)
    const PLAYER_SCALE = 0.75
    let glowSeq = 0
    const crowded = () => mode === "guild" && shown.p.length > 12
    function sheet(name) {
      if (sheets[name]) return sheets[name]
      if (now() - (sheetAt[name] ?? -1e9) > 3000) {
        sheetAt[name] = now()
        const url = sheetUrl(new RegExp("(^|/)" + name + "(_sprite)?[^#/]*\\.svg"))
        if (url) {
          if (sheetsSaved[name] !== url) GM_setValue("battle_fx_sheets_v1", Object.assign(sheetsSaved, { [name]: url }))
          return (sheets[name] = url)
        }
      }
      return sheetsSaved[name] || ""
    }
    function sheetUrl(re) {
      for (const u of document.querySelectorAll("use")) {
        const h = hrefOf(u)
        if (re.test(h)) return h.split("#")[0]
      }
      for (const e of performance.getEntriesByType("resource")) if (re.test(e.name)) return e.name
      return ""
    }
    function svgOf(hrefs) {
      const s = document.createElementNS(SVGNS, "svg")
      s.setAttribute("viewBox", "0 0 100 100")
      for (const h of hrefs) {
        const u = document.createElementNS(SVGNS, "use")
        u.setAttribute("href", h)
        s.appendChild(u)
      }
      return s
    }
    function fallbackSvg(side, u) {
      const s = document.createElementNS(SVGNS, "svg")
      s.setAttribute("viewBox", "0 0 100 100")
      const c = ELEMENT_COLOR[u?.element] || "#9aa"
      s.innerHTML =
        side === "p"
          ? `<circle cx="50" cy="28" r="15" fill="#f1d3b3"/><path d="M28 92 Q30 50 50 48 Q70 50 72 92 Z" fill="${c}" stroke="#0006" stroke-width="2"/><circle cx="55" cy="27" r="2.5" fill="#222"/>`
          : `<path d="M18 92 Q14 40 50 30 Q86 40 82 92 Z" fill="${c}" stroke="#0006" stroke-width="2"/><circle cx="38" cy="55" r="5" fill="#fff"/><circle cx="38" cy="55" r="2.5" fill="#000"/><circle cx="62" cy="55" r="5" fill="#fff"/><circle cx="62" cy="55" r="2.5" fill="#000"/>`
      return s
    }
    const ENCH = [[15, "rainbow", 2.6, 3.4, 1.6], [12, "#ff5a3c", 2.2, 3, 1.4], [10, "#ffa53a", 1.9, 2.6, 2.4], [8, "#c07bff", 1.6, 2.2, 0], [5, "#6fb6ff", 1.3, 2, 0]]
    const RAINBOW = "#ff4d4d;#ffb84d;#fff04d;#4dff88;#4dc3ff;#b84dff;#ff4d4d"
    function enchAura(level, content) {
      const tier = ENCH.find(([n]) => level >= n)
      if (!tier || !content.length) return null
      const [, tierColor, radius, blur, tierBreathe] = tier
      const still = crowded()
      const color = still && tierColor === "rainbow" ? "#ffd75a" : tierColor
      const breathe = still ? 0 : tierBreathe
      const id = "bfx-ench" + ++glowSeq
      const g = document.createElementNS(SVGNS, "g")
      g.setAttribute("class", "bfx-ench")
      g.setAttribute("filter", `url(#${id})`)
      g.setAttribute("opacity", breathe ? 0.7 : 0.9)
      const flood = color === "rainbow" ? `<feFlood flood-color="#ff4d4d"><animate attributeName="flood-color" values="${RAINBOW}" dur="3s" repeatCount="indefinite"/></feFlood>` : `<feFlood flood-color="${color}"/>`
      g.innerHTML =
        `<defs><filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feMorphology in="SourceAlpha" operator="dilate" radius="${radius}" result="a"/><feGaussianBlur in="a" stdDeviation="${blur}" result="b"/>${flood}<feComposite in2="b" operator="in" result="c"/><feMerge><feMergeNode in="c"/><feMergeNode in="c"/></feMerge></filter></defs>` +
        (breathe ? `<animate attributeName="opacity" values="0.55;1;0.55" dur="${breathe}s" repeatCount="indefinite"/>` : "")
      for (const ch of content) g.appendChild(ch.cloneNode(true))
      return g
    }
    function gameLook(i, build = true) {
      const u = shown.p[i]
      const card = mode === "live" ? cardEl("p", i) : null
      let hrefs = card ? [...card.querySelectorAll("use")].map(hrefOf).filter(h => /avatar/.test(h) && !/background|border/.test(h)) : []
      if (!hrefs.length && u?.avatar && sheet("avatars")) {
        hrefs = [sheet("avatars") + "#" + u.avatar]
        if (u.outfit && sheet("avatar_outfits")) hrefs.push(sheet("avatar_outfits") + "#" + u.outfit)
      }
      if (!hrefs.length) return null
      const it = u?.items || {}
      const enh = u?.enh || {}
      const held = [
        ["bfx-off", it.off_hand, enh.off_hand || 0],
        ["bfx-wpn", it.main_hand || it.two_hand, (it.main_hand ? enh.main_hand : enh.two_hand) || 0],
      ].filter(x => x[1] && (Doll.held(x[1]) || sheet("items")))
      const key = hrefs.join() + "|" + held.join() + (Doll.ready() ? "|d" : "") + (crowded() ? "|c" : "")
      if (!build) return { key, real: true, build: () => gameLook(i).node }
      const node = svgOf(hrefs)
      const attrs = (el, o) => Object.entries(o).forEach(([k, v]) => el.setAttribute(k, v))
      for (const [cls, id, level] of held) {
        const g = document.createElementNS(SVGNS, "g")
        g.setAttribute("class", cls)
        const pc = Doll.held(id)
        if (pc) {
          const [hx, hy] = HANDS[cls]
          const k = heldScale(id, pc)
          const box = document.createElementNS(SVGNS, "svg")
          const w = pc.rect[2] * k
          const h = pc.rect[3] * k
          const [x, y] = isBulwark(id) ? [hx - 15, 98 - h] : [hx - pc.grip[0] * k, hy - pc.grip[1] * k]
          attrs(box, { x, y, width: w, height: h, viewBox: pc.rect.join(" "), overflow: "hidden" })
          const img = document.createElementNS(SVGNS, "image")
          attrs(img, { href: pc.url, width: pc.W, height: pc.H })
          box.appendChild(img)
          if (/crossbow/.test(id) && pc.dir != null) {
            const lay = document.createElementNS(SVGNS, "g")
            const [cx, cy] = [x + w / 2, y + h / 2]
            lay.setAttribute("transform", `translate(${hx + h * 0.17 - cx} ${hy - 1 - cy}) rotate(${pc.dir - 90} ${cx} ${cy})`)
            lay.appendChild(box)
            g.appendChild(lay)
          } else if (SPIKES_LEFT.test(id)) {
            const flip = document.createElementNS(SVGNS, "g")
            flip.setAttribute("transform", `translate(${2 * x + w} 0) scale(-1 1)`)
            flip.appendChild(box)
            g.appendChild(flip)
          } else g.appendChild(box)
          g.style.transformOrigin = `${hx}px ${hy}px`
          if (pc.mid) g.dataset.mid = 1
          if (isBulwark(id)) g.dataset.big = 1
        } else {
          const w = document.createElementNS(SVGNS, "use")
          const [x, y, size] = HELD[cls]
          attrs(w, { href: sheet("items") + "#" + id, x, y, width: size, height: size })
          g.appendChild(w)
        }
        if (cls === "bfx-wpn") {
          const id = "bfx-glow" + ++glowSeq
          const defs = document.createElementNS(SVGNS, "defs")
          defs.innerHTML = `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%"><feMorphology in="SourceAlpha" operator="dilate" radius="1.3" result="a"/><feGaussianBlur in="a" stdDeviation="2" result="b"/><feFlood flood-color="#fff"/><feComposite in2="b" operator="in"/></filter>`
          const glow = document.createElementNS(SVGNS, "g")
          attrs(glow, { class: "bfx-glow", filter: `url(#${id})`, opacity: 0 })
          for (const ch of [...g.childNodes]) glow.appendChild(ch.cloneNode(true))
          glow.appendChild(defs)
          g.insertBefore(glow, g.firstChild)
        }
        const aura = enchAura(level, [...g.childNodes].filter(ch => !ch.classList?.contains("bfx-glow")))
        if (aura) g.insertBefore(aura, g.firstChild)
        node.appendChild(g)
      }
      return { key, node, real: true }
    }
    function spriteFor(side, i) {
      const u = shown[side][i]
      if (side === "p") {
        const look = gameLook(i, false)
        if (look) return look
      }
      if (side === "m" && u?.hrid) {
        monsterSheet ||= sheetUrl(/combat_monsters[^#]*\.svg/)
        if (monsterSheet) {
          const h = monsterSheet + "#" + u.hrid.split("/").pop()
          return { key: h, node: svgOf([h]), real: true }
        }
      }
      const card = cardEl(side, i)
      if (card) {
        const re = side === "p" ? /avatar/ : /combat_monsters/
        const hrefs = [...card.querySelectorAll("use")].map(hrefOf).filter(h => re.test(h) && !/background|border/.test(h))
        if (hrefs.length) return { key: hrefs.join(), node: svgOf(hrefs), real: true }
      }
      return { key: "fallback", node: fallbackSvg(side, u), real: false }
    }
    function artFor(side, i) {
      const u = shown[side][i]
      if (side === "m") {
        const id = shortId(u?.hrid)
        return Assets.has("m", id) ? "m/" + id : null
      }
      if (u?.lookId) return "p/" + u.lookId
      if (gameLook(i, false)) return null
      const d = "default_" + (u?.style || "slash")
      return Assets.has("p", d) ? "p/" + d : null
    }
    const frameUrl = (a, pose) => Assets.url(`${a.art}/${pose}.webp`)
    function setPose(a, pose, ms) {
      if (!a.art) {
        clearTimeout(a.poseTimer)
        if (a.dead && pose !== "dead") return
        a.spriteEl.dataset.pose = pose
        a.spriteEl.dataset.style = shown[a.side][a.i]?.style || ""
        if (ms > 0) a.poseTimer = setTimeout(() => (a.spriteEl.dataset.pose = a.dead ? "dead" : "idle"), ms)
        return
      }
      if (!a.img) return
      clearTimeout(a.poseTimer)
      if (a.dead && pose !== "dead") return
      showFrame(a, pose)
      if (ms > 0) a.poseTimer = setTimeout(() => showFrame(a, a.dead ? "dead" : "idle"), ms)
    }
    function showFrame(a, pose) {
      a.img.src = frameUrl(a, pose)
    }
    function flashWeapon(a, color) {
      const glow = a?.spriteEl.querySelector(".bfx-wpn .bfx-glow")
      if (!glow) return
      glow.querySelector("feFlood").setAttribute("flood-color", color)
      glow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0.8, offset: 0.55 }, { opacity: 0 }], { duration: 750, easing: "ease-out" })
      a.spriteEl.querySelector(".bfx-wpn").animate([{ filter: "none" }, { filter: "brightness(1.7)", offset: 0.2 }, { filter: "none" }], { duration: 600 })
    }
    function refreshSprite(a) {
      const art = artFor(a.side, a.i)
      if (art && art !== a.art) {
        a.art = art
        a.img = document.createElement("img")
        a.img.decoding = "async"
        showFrame(a, a.dead ? "dead" : "idle")
        a.pre = ["windup", "strike", "hurt", "cast", "dead"].map(p => {
          const im = new Image()
          im.onerror = () => Assets.failed(im.src)
          im.src = frameUrl(a, p)
          return im
        })
        a.spriteEl.replaceChildren(a.img)
        a.el.classList.add("bfx-art")
        a.real = true
        return
      }
      if (a.art) return
      const sp = spriteFor(a.side, a.i)
      if (sp.key === a.spriteKey || (a.real && !sp.real)) return
      a.el.classList.remove("bfx-art")
      a.spriteEl.replaceChildren(sp.node || sp.build())
      a.spriteKey = sp.key
      a.real = sp.real
    }

    function makeActor(side, i) {
      const u = shown[side][i] || {}
      const el = document.createElement("div")
      el.className = "bfx-actor bfx-" + side
      el.innerHTML =
        '<div class="bfx-rings"></div><div class="bfx-shadow"></div><div class="bfx-move"><div class="bfx-pose"><div class="bfx-hit"><div class="bfx-idle"><div class="bfx-sprite"></div></div></div></div></div>' +
        '<div class="bfx-hud"><div class="bfx-chips"></div><div class="bfx-name"></div><div class="bfx-bar"><i style="background:linear-gradient(#ff7a7a,#d93b3b)"></i><span class="bfx-hpt"></span></div><div class="bfx-bar"><i style="background:linear-gradient(#7ab8ff,#2f6fd9)"></i></div></div>'
      el.querySelector(".bfx-idle").style.animationDelay = -Math.random() * 1.8 + "s"
      const nameEl = el.querySelector(".bfx-name")
      const nm = document.createElement("span")
      nm.textContent = nameOf(side, u)
      nameEl.appendChild(nm)
      const tier = side === "m" ? tierOf(u) : null
      if (tier !== null) nameEl.appendChild(tierTag(tier))
      const [hpI, mpI] = el.querySelectorAll(".bfx-bar i")
      const hpT = el.querySelector(".bfx-hpt")
      const a = {
        side,
        i,
        el,
        dir: side === "p" ? 1 : -1,
        move: el.querySelector(".bfx-move"),
        pose: el.querySelector(".bfx-pose"),
        hit: el.querySelector(".bfx-hit"),
        spriteEl: el.querySelector(".bfx-sprite"),
        hpI,
        mpI,
        hpT,
        ringsEl: el.querySelector(".bfx-rings"),
        chipsEl: el.querySelector(".bfx-chips"),
        status: {}, // skill key -> {until, kind: "buff" | "debuff"}
        fxBusyUntil: 0,
        x: 0,
        y: 0,
        s: 60,
        busyUntil: 0,
        dead: false,
        deathAnim: null,
        spriteKey: "",
        real: false,
        art: null,
        img: null,
        doll: null,
        poseTimer: 0,
      }
      refreshSprite(a)
      worldEl.appendChild(el)
      return a
    }
    function rebuild(all) {
      const key = shown.p.map(u => u.name).join("|")
      if (all || key !== playersKey) {
        actors.p.forEach(a => a.el.remove())
        actors.p = shown.p.map((_, i) => makeActor("p", i))
        playersKey = key
      }
      actors.m.forEach(a => a.el.remove())
      actors.m = shown.m.map((_, i) => makeActor("m", i))
      waitEl.style.display = shown.p.length || shown.m.length ? "none" : ""
      layout()
    }
    function layout() {
      if (!stageEl) return
      const r = stageEl.getBoundingClientRect()
      if (!r.width) return
      SW = r.width
      SH = r.height
      dpr = crowded() ? Math.min(1.5, W.devicePixelRatio || 1) : W.devicePixelRatio || 1
      cres = mode === "guild" && !crowded() ? Math.min(2, Math.ceil(view.z * 2) / 2) : 1
      if (crowded()) Object.defineProperty(ctx, "shadowBlur", { configurable: true, get: () => 0, set: () => {} })
      else delete ctx.shadowBlur
      canvas.width = Math.round(SW * dpr * cres)
      canvas.height = Math.round(SH * dpr * cres)
      const ground = Math.min(SH * 0.84, SH - 34)
      for (const side of ["p", "m"]) {
        if (side === "p" && mode === "guild") {
          guildLayout(ground)
          continue
        }
        const list = actors[side]
        const n = list.length
        const s = unitSize(SW, SH, n) * cfg.scale * (side === "p" ? PLAYER_SCALE : 1)
        const room = SW * 0.44 - s
        const step = n > 1 ? Math.min(s * 0.78, room / (n - 1)) : 0
        const place = side === "p" ? lineOrder(list.map(a => shown.p[a.i])) : null
        list.forEach((a, j) => {
          const k = place ? place[j] : j
          a.s = s
          const back = k % 2 ? 1 : 0
          a.y = ground - back * SH * 0.035
          a.x = side === "p" ? SW * 0.46 - s / 2 - k * step : SW * 0.54 + s / 2 + k * step
          Object.assign(a.el.style, { left: a.x + "px", top: a.y + "px", width: s + "px", height: s + "px", zIndex: 100 - back * 10 - k })
        })
      }
    }
    function guildLayout(ground) {
      const list = actors.p
      const n = list.length
      if (!n) return
      const groups = ROLE_ORDER.map(r => list.filter(a => roleOf(shown.p[a.i]) === r)).filter(g => g.length)
      let rows = 1
      let s = 0
      for (let r = 1; r <= Math.min(8, n); r++) {
        const cols = groups.reduce((c, g) => c + Math.ceil(g.length / r), 0)
        const size = Math.min(SH * 0.4, (SW * 0.44) / (cols * 0.68 + (groups.length - 1) * 0.3 + 0.15 * (r - 1) + 0.9), (SH * 0.62) / (1 + 0.34 * (r - 1)))
        if (size > s * 1.02) (s = size), (rows = r)
      }
      s *= cfg.scale
      const dx = s * 0.68
      const dy = s * 0.34
      let col = 0
      for (const g of groups) {
        g.forEach((a, k) => {
          const c = col + Math.floor(k / rows)
          const r = k % rows
          a.s = s
          a.x = SW * 0.46 - s / 2 - c * dx - r * s * 0.15
          a.y = ground - r * dy
          Object.assign(a.el.style, { left: a.x + "px", top: a.y + "px", width: s + "px", height: s + "px", zIndex: 500 - r * 40 - Math.round(c), fontSize: s * 0.16 + "px" })
        })
        col += Math.ceil(g.length / rows) + 0.3
      }
      stageEl.classList.toggle("bfx-tiny", s * view.z < 90)
    }
    const actorOf = r => r && actors[r.side]?.[r.i]
    const mid = a => ({ x: a.x, y: a.y - a.s * 0.5 })

    function setBars(a) {
      const u = shown[a.side][a.i]
      if (!u) return
      a.hpI.style.width = pct(u.hp, u.maxHp)
      a.mpI.style.width = pct(u.mp, u.maxMp)
      a.hpT.textContent = `${fmt(u.hp)}/${fmt(u.maxHp)}`
    }
    function setHp(a, t) {
      const u = shown[a.side]?.[a.i]
      const hp = u && typeof u.hp === "number" ? u.hp : t.hp
      const max = u?.maxHp || t.maxHp
      a.hpI.style.width = pct(hp, max)
      a.hpT.textContent = `${fmt(hp)}/${fmt(max)}`
    }
    function syncSoon() {
      if (syncTimer) return
      syncTimer = setTimeout(() => {
        syncTimer = 0
        for (const side of ["p", "m"])
          for (const a of actors[side]) {
            const u = shown[side][a.i]
            if (!u) continue
            setBars(a)
            if (u.hp <= 0 && !a.dead) die(a, true)
            else if (u.hp > 0 && a.dead) revive(a, true)
            refreshSprite(a)
          }
      }, 900)
    }

    function addFx(dur, draw, delay = 0) {
      const f = { t0: now() + delay, dur, draw, done: null }
      fx.push(f)
      if (!raf) raf = requestAnimationFrame(loop)
      return f
    }
    function loop() {
      raf = 0
      if (!ctx) return
      const t = now()
      ctx.setTransform(dpr * cres, 0, 0, dpr * cres, 0, 0)
      ctx.clearRect(0, 0, SW, SH)
      for (let k = 0; k < fx.length; k++) {
        const f = fx[k]
        const p = (t - f.t0) / f.dur
        if (p < 0) continue
        if (p >= 1) {
          fx.splice(k--, 1)
          try {
            f.done?.()
          } catch (e) {
            console.warn("[战斗动画]", e)
          }
          continue
        }
        ctx.save()
        try {
          f.draw(ctx, p, t)
        } catch (e) {
          console.warn("[战斗动画]", e)
        }
        ctx.restore()
      }
      if (fx.length) raf = requestAnimationFrame(loop)
    }
    function burst(x, y, o = {}) {
      const { n = 14, color = "#fff", speed = 140, life = 520, size = 3, gravity = 260, spread = Math.PI * 2, angle = -Math.PI / 2, shape = "dot", delay = 0 } = o
      const ps = Array.from({ length: Math.round(n * cfg.scale * (crowded() ? 0.5 : 1)) || 1 }, () => {
        const a = angle + (Math.random() - 0.5) * spread
        const v = speed * (0.35 + Math.random() * 0.85) * cfg.scale
        return { vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: size * (0.6 + Math.random() * 0.8) * cfg.scale, l: 0.6 + Math.random() * 0.4 }
      })
      addFx(
        life,
        (c, p) => {
          const tt = (p * life) / 1000
          c.globalCompositeOperation = "lighter"
          c.fillStyle = c.strokeStyle = color
          c.shadowColor = color
          c.shadowBlur = 6
          for (const q of ps) {
            const pp = p / q.l
            if (pp >= 1) continue
            c.globalAlpha = 1 - pp
            const px = x + q.vx * tt
            const py = y + q.vy * tt + 0.5 * gravity * tt * tt
            if (shape === "plus") {
              c.fillRect(px - q.s * 1.5, py - q.s * 0.4, q.s * 3, q.s * 0.8)
              c.fillRect(px - q.s * 0.4, py - q.s * 1.5, q.s * 0.8, q.s * 3)
            } else if (shape === "shard") {
              const a = Math.atan2(q.vy + gravity * tt, q.vx)
              c.lineWidth = q.s * 0.7
              c.beginPath()
              c.moveTo(px, py)
              c.lineTo(px - Math.cos(a) * q.s * 4, py - Math.sin(a) * q.s * 4)
              c.stroke()
            } else {
              c.beginPath()
              c.arc(px, py, q.s * (1 - pp * 0.5), 0, Math.PI * 2)
              c.fill()
            }
          }
        },
        delay,
      )
    }
    function ringFx(x, y, r0, r1, color, dur, flat = 1, width = 3, delay = 0) {
      addFx(
        dur,
        (c, p) => {
          c.globalCompositeOperation = "lighter"
          c.globalAlpha = 1 - p
          c.strokeStyle = color
          c.shadowColor = color
          c.shadowBlur = 10
          c.lineWidth = width * cfg.scale * (1 - p * 0.6)
          c.beginPath()
          c.ellipse(x, y, r0 + (r1 - r0) * Math.sqrt(p), (r0 + (r1 - r0) * Math.sqrt(p)) * flat, 0, 0, Math.PI * 2)
          c.stroke()
        },
        delay,
      )
    }
    const fxImgs = {}
    function fxImg(name) {
      if (!Assets.has("fx", name)) return null
      let im = fxImgs[name]
      const src = Assets.url("fx/" + name + ".webp")
      if (!im || (im.src !== src && !(im.complete && im.naturalWidth))) {
        im = fxImgs[name] = new Image()
        im.onerror = () => Assets.failed(src)
        im.src = src
      }
      return im.complete && im.naturalWidth ? im : null
    }
    function preloadFx() {
      Assets.ready().then(() => {
        for (const n of Assets.list("fx")) fxImg(n)
      })
    }
    function drawFrame(c, im, f, w, h, anchor) {
      const fw = im.naturalWidth / 4
      const fh = im.naturalHeight / 2
      c.drawImage(im, (f % 4) * fw, Math.floor(f / 4) * fh, fw, fh, -w / 2, anchor === "bottom" ? -h : -h / 2, w, h)
    }
    function sprite(name, x, y, h, { dur = 560, anchor = "center", flip = false, rot = 0, delay = 0, alpha = 1 } = {}) {
      const im = fxImg(name)
      if (!im) return false
      const w = (h * im.naturalWidth) / 4 / (im.naturalHeight / 2)
      addFx(
        dur,
        (c, p) => {
          c.globalCompositeOperation = "lighter"
          c.globalAlpha = alpha
          c.translate(x, y)
          if (rot) c.rotate(rot)
          if (flip) c.scale(-1, 1)
          drawFrame(c, im, Math.min(7, Math.floor(p * 8)), w, h, anchor)
        },
        delay,
      )
      return true
    }
    const BURST = { fire: "fire_burst", water: "water_burst", nature: "nature_burst" }
    const ORB = { fire: "fire_orb", water: "ice_orb", nature: "nature_orb" }
    const CIRCLE = { fire: 0, water: 1, nature: 2 }

    function circleFx(a, color, dur, element) {
      const r = a.s * 0.55
      const im = fxImg("circles")
      addFx(dur, (c, p, t) => {
        c.globalCompositeOperation = "lighter"
        c.globalAlpha = p < 0.15 ? p / 0.15 : 1 - Math.max(0, p - 0.6) / 0.4
        c.translate(a.x, a.y)
        c.scale(1, 0.32)
        if (im) {
          const k = CIRCLE[element] ?? 3
          const cw = im.naturalWidth / 2
          const ch = im.naturalHeight / 2
          c.rotate(t / 900)
          c.drawImage(im, (k % 2) * cw + (cw - ch) / 2, Math.floor(k / 2) * ch, ch, ch, -r * 0.95, -r * 0.95, r * 1.9, r * 1.9)
          return
        }
        c.rotate(t / 260)
        c.strokeStyle = color
        c.shadowColor = color
        c.shadowBlur = 12
        c.lineWidth = 2.5
        c.beginPath()
        c.arc(0, 0, r, 0, Math.PI * 2)
        c.stroke()
        c.setLineDash([7, 5])
        c.beginPath()
        c.arc(0, 0, r * 0.72, 0, Math.PI * 2)
        c.stroke()
        c.setLineDash([])
        c.beginPath()
        for (let k = 0; k < 6; k++) {
          const an = (k / 6) * Math.PI * 2
          c.lineTo(Math.cos(an) * r * 0.72, Math.sin(an) * r * 0.72)
        }
        c.closePath()
        c.stroke()
      })
    }
    function pillarFx(x, yFeet, w, h, color, dur, delay = 0) {
      addFx(
        dur,
        (c, p) => {
          const a = Math.sin(p * Math.PI)
          const g = c.createLinearGradient(0, yFeet - h, 0, yFeet)
          g.addColorStop(0, "rgba(0,0,0,0)")
          g.addColorStop(1, color)
          c.globalCompositeOperation = "lighter"
          c.globalAlpha = a * 0.55
          c.fillStyle = g
          c.fillRect(x - (w / 2) * a, yFeet - h, w * a, h)
        },
        delay,
      )
    }
    function projectile(from, to, { kind, color, dur, arc = 0, size = 1, art, trail: streak }, onHit) {
      const trail = []
      const motes = [] // sparks shed along a streaked path
      const im = art && fxImg(art)
      const f = addFx(dur, (c, p) => {
        const e = kind === "meteor" ? p * p : p
        const x = from.x + (to.x - from.x) * e
        const y = from.y + (to.y - from.y) * e - arc * 4 * e * (1 - e)
        const ang = Math.atan2(to.y - from.y - arc * 4 * (1 - 2 * e), to.x - from.x)
        c.globalCompositeOperation = "lighter"
        if (kind === "arrow" || streak) {
          const sc = streak || color
          trail.push({ x, y })
          if (trail.length > 10) trail.shift()
          if (Math.random() < 0.6) motes.push({ x, y, vx: (Math.random() - 0.5) * 50, vy: (Math.random() - 0.5) * 50 - 15, t: p })
          c.save()
          c.lineCap = "round"
          c.shadowColor = sc
          c.shadowBlur = 10
          for (let k = 1; k < trail.length; k++) {
            c.globalAlpha = (k / trail.length) * 0.85
            c.strokeStyle = k > trail.length - 3 ? "#fff" : sc
            c.lineWidth = (1 + (k / trail.length) * 4 * size) * cfg.scale
            c.beginPath()
            c.moveTo(trail[k - 1].x, trail[k - 1].y)
            c.lineTo(trail[k].x, trail[k].y)
            c.stroke()
          }
          c.fillStyle = sc
          for (const m of motes) {
            const age = ((p - m.t) * dur) / 1000
            if (age > 0.35) continue
            c.globalAlpha = 1 - age / 0.35
            c.beginPath()
            c.arc(m.x + m.vx * age, m.y + m.vy * age, 1.6 * cfg.scale, 0, Math.PI * 2)
            c.fill()
          }
          c.restore()
        }
        if (im) {
          const h = 70 * cfg.scale * size
          c.translate(x, y)
          c.rotate(ang)
          drawFrame(c, im, Math.floor(p * dur / 60) % 8, (h * im.naturalWidth) / 4 / (im.naturalHeight / 2), h, "center")
          return
        }
        c.shadowColor = color
        c.shadowBlur = 12
        if (kind === "arrow") {
          const k = cfg.scale * size
          const len = 24 * k
          c.translate(x, y)
          c.rotate(ang)
          c.lineCap = "round"
          c.strokeStyle = "#f4e6c8"
          c.lineWidth = 2.2 * k
          c.beginPath()
          c.moveTo(-len, 0)
          c.lineTo(0, 0)
          c.stroke()
          c.fillStyle = color
          c.beginPath()
          c.moveTo(-len - 7 * k, -4.5 * k)
          c.lineTo(-len + 6 * k, 0)
          c.lineTo(-len - 7 * k, 4.5 * k)
          c.lineTo(-len - 3 * k, 0)
          c.closePath()
          c.fill()
          c.fillStyle = "#fff"
          c.beginPath()
          c.moveTo(7 * k, 0)
          c.lineTo(-3 * k, -4.5 * k)
          c.lineTo(-1 * k, 0)
          c.lineTo(-3 * k, 4.5 * k)
          c.closePath()
          c.fill()
        } else {
          trail.push({ x, y })
          if (trail.length > 12) trail.shift()
          const R = 9 * cfg.scale * size
          c.fillStyle = color
          trail.forEach((q, k) => {
            c.globalAlpha = (k / trail.length) * 0.5
            c.beginPath()
            c.arc(q.x, q.y, R * (k / trail.length) * 0.9, 0, Math.PI * 2)
            c.fill()
          })
          c.globalAlpha = 1
          const g = c.createRadialGradient(x, y, 0, x, y, R * 1.6)
          g.addColorStop(0, "#fff")
          g.addColorStop(0.3, color)
          g.addColorStop(1, "rgba(0,0,0,0)")
          c.fillStyle = g
          c.beginPath()
          c.arc(x, y, R * 1.6, 0, Math.PI * 2)
          c.fill()
        }
      })
      f.done = onHit
      return f
    }
    function muzzleFx(src, color, big) {
      const m = mid(src)
      const x = m.x + src.dir * src.s * 0.3
      const y = m.y
      addFx(big ? 320 : 220, (c, p) => {
        const r = src.s * (big ? 0.34 : 0.22) * (0.4 + p)
        const g = c.createRadialGradient(x, y, 0, x, y, r)
        g.addColorStop(0, "#fff")
        g.addColorStop(0.35, color)
        g.addColorStop(1, "rgba(0,0,0,0)")
        c.globalCompositeOperation = "lighter"
        c.globalAlpha = 1 - p
        c.fillStyle = g
        c.beginPath()
        c.arc(x, y, r, 0, Math.PI * 2)
        c.fill()
      })
      ringFx(x, y, src.s * 0.05, src.s * (big ? 0.42 : 0.26), color, big ? 320 : 240, 0.55, 2)
      burst(x, y, { n: big ? 12 : 7, color, angle: src.dir > 0 ? 0 : Math.PI, spread: 0.9, speed: 190, gravity: 0, life: 260, size: 2, shape: "shard" })
    }
    function pierceFx(from, to, color) {
      const dx = to.x - from.x
      const dy = to.y - from.y
      const len = Math.hypot(dx, dy) || 1
      const ex = to.x + (dx / len) * SW
      const ey = to.y + (dy / len) * SW
      addFx(320, (c, p) => {
        c.globalCompositeOperation = "lighter"
        c.globalAlpha = 1 - p
        c.lineCap = "round"
        c.shadowColor = color
        c.shadowBlur = 14
        c.strokeStyle = color
        c.lineWidth = (6 * (1 - p) + 1) * cfg.scale
        c.beginPath()
        c.moveTo(from.x, from.y)
        c.lineTo(ex, ey)
        c.stroke()
        c.strokeStyle = "#fff"
        c.lineWidth = 1.5 * cfg.scale
        c.stroke()
      })
    }
    function slashFx(x, y, r, dir, color, wide = 1) {
      const start = dir > 0 ? -0.85 * Math.PI : -0.15 * Math.PI
      const sweep = 1.15 * Math.PI * wide
      addFx(260, (c, p) => {
        const e = Math.min(1, p * 1.8)
        c.globalCompositeOperation = "lighter"
        c.globalAlpha = 1 - Math.max(0, p - 0.4) / 0.6
        c.shadowColor = color
        c.shadowBlur = 14
        for (let k = 0; k < 3; k++) {
          c.strokeStyle = k === 2 ? "#fff" : color
          c.lineWidth = (7 - k * 2.5) * cfg.scale
          c.beginPath()
          c.arc(x - dir * r * 0.25, y, r * (1 - k * 0.04), start, start + dir * sweep * e, dir < 0)
          c.stroke()
        }
      })
    }
    function thrustFx(x, y, dir, color, len) {
      addFx(200, (c, p) => {
        c.globalCompositeOperation = "lighter"
        c.globalAlpha = 1 - p
        c.strokeStyle = "#fff"
        c.shadowColor = color
        c.shadowBlur = 12
        c.lineWidth = 4 * cfg.scale * (1 - p)
        c.beginPath()
        c.moveTo(x - dir * len, y)
        c.lineTo(x + dir * len * (0.2 + p * 0.4), y)
        c.stroke()
      })
      burst(x, y, { n: 10, color, angle: dir > 0 ? 0 : Math.PI, spread: 1.2, speed: 220, gravity: 120, life: 380, size: 2, shape: "shard" })
    }
    function spikesFx(a, color, delay) {
      const base = a.y
      const offs = [-0.35, -0.12, 0.1, 0.32].map(o => o * a.s)
      addFx(
        520,
        (c, p) => {
          const h = a.s * 0.9 * Math.min(1, p * 4) * (p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1)
          c.globalCompositeOperation = "lighter"
          c.fillStyle = color
          c.shadowColor = color
          c.shadowBlur = 12
          offs.forEach((o, k) => {
            const hh = h * (0.6 + ((k * 37) % 5) / 10)
            c.globalAlpha = 0.85
            c.beginPath()
            c.moveTo(a.x + o - a.s * 0.08, base)
            c.lineTo(a.x + o + (k % 2 ? 0.04 : -0.04) * a.s, base - hh)
            c.lineTo(a.x + o + a.s * 0.08, base)
            c.closePath()
            c.fill()
          })
        },
        delay,
      )
    }
    function shake(amp = 5, dur = 260) {
      amp *= cfg.shakeK
      if (!amp) return
      worldEl.animate(
        [0, 1, 2, 3, 4, 5].map(k => ({ transform: k === 5 ? "none" : `translate(${(Math.random() - 0.5) * amp * 2}px,${(Math.random() - 0.5) * amp}px) scale(1.03)` })),
        { duration: dur },
      )
    }

    function number(a, text, kind) {
      const n = document.createElement("div")
      const crit = kind === "crit"
      n.className = "bfx-num" + (crit ? " bfx-crit" : "")
      n.textContent = text
      if (crit) n.insertAdjacentHTML("afterbegin", `<small>${L("暴击", "CRIT")}</small>`)
      n.style.color = kind === "heal" ? "#7dffa5" : kind === "miss" ? "#c8d2e8" : crit ? (a.side === "p" ? "#ff7a4a" : "#ffd23a") : a.side === "p" ? "#ffb0a8" : "#fff"
      n.style.fontSize = 16 * cfg.scale * (crit ? 1.75 : kind === "big" ? 1.25 : 1) + "px"
      worldEl.appendChild(n)
      const x = a.x + (Math.random() - 0.5) * a.s * 0.5
      const y = a.y - a.s * 0.85
      const tr = (dy, s) => `translate(${x}px,${y + dy}px) translate(-50%,-50%) scale(${s})`
      n.animate(
        [
          { transform: tr(0, 0.4), opacity: 0 },
          { transform: tr(-26, crit ? 1.7 : 1.3), opacity: 1, offset: 0.16 },
          { transform: tr(-12, 1), opacity: 1, offset: 0.3 },
          { transform: tr(-16, 1), opacity: 1, offset: 0.8 },
          { transform: tr(-30, 1), opacity: 0 },
        ],
        { duration: crit ? 1400 : 1100, fill: "forwards", easing: "ease-out" },
      ).onfinish = () => n.remove()
    }
    function showBanner(a, ab) {
      const u = shown[a.side][a.i]
      const who = nameOf(a.side, u)
      banner.textContent = (who ? who + L("：", ": ") : "") + ab.name
      banner.style.color = ab.kind === "heal" ? ELEMENT_COLOR.heal : ab.kind === "damage" ? ELEMENT_COLOR[ab.element] : ELEMENT_COLOR.buff
      banner.getAnimations().forEach(x => x.cancel())
      banner.animate(
        [
          { opacity: 0, transform: "translateX(-50%) translateY(-6px)" },
          { opacity: 1, transform: "translateX(-50%) translateY(0)", offset: 0.12 },
          { opacity: 1, transform: "translateX(-50%) translateY(0)", offset: 0.82 },
          { opacity: 0, transform: "translateX(-50%) translateY(0)" },
        ],
        { duration: 1300 },
      )
    }
    function castPose(a, color, dur, element) {
      setPose(a, "cast", dur + 260)
      a.pose.animate(
        [
          { transform: "translateY(0)", filter: "none" },
          { transform: `rotate(${a.dir * 2}deg) scale(1.02)`, filter: `brightness(1.3) drop-shadow(0 0 6px ${color})`, offset: 0.6 },
          { transform: "translateY(0)", filter: "none" },
        ],
        { duration: dur + 200, easing: "ease-in-out" },
      )
      circleFx(a, color, dur + 300, element)
      burst(a.x, a.y - a.s * 0.2, { n: 10, color, speed: 60, gravity: -120, life: dur + 200, size: 2.5, spread: 1.6 })
    }

    const AURA = { critical_aura: "#ff8a3c", fierce_aura: "#ff3c5a", mystic_aura: "#9a7cff", guardian_aura: "#4aa8ff", speed_aura: "#9cff4a" }
    const sideAuras = { p: {}, m: {} } // aura key -> expiry; recasting the same aura only refreshes it
    function grantAura(side, key) {
      sideAuras[side][key] = now() + (BUFF_SECONDS[key] || 120) * 1000
      actors[side].forEach(renderStatus)
    }
    function addStatus(a, key, kind) {
      a.status[key] = { until: now() + (BUFF_SECONDS[key] || 10) * 1000, kind }
      renderStatus(a)
    }
    const BUFF_LOOK = {
      berserk: "#ff3b2f", frenzy: "#ffd23c", vampirism: "#b0102a", spike_shell: "#ff8a2a", retribution: "#ffd76a",
      elemental_affinity: "#c77dff", precision: "#5ad6ff", insanity: "#d23cff", provoke: "#ff4040", taunt: "#ff4040", invincible: "#ffe27a",
    }
    function renderLook(a, active) {
      const glows = active.filter(k => BUFF_LOOK[k]).slice(0, 2)
      let filter = glows.map((k, n) => `drop-shadow(0 0 ${5 + n * 4}px ${BUFF_LOOK[k]})`).join(" ")
      if (active.includes("toughness")) filter += " saturate(.55) brightness(.92)"
      a.spriteEl.style.filter = filter.trim()
      a.spriteEl.style.opacity = active.includes("elusiveness") ? "0.72" : ""
      let bubble = a.el.querySelector(".bfx-bubble")
      if (active.includes("invincible") && !bubble) {
        bubble = document.createElement("div")
        bubble.className = "bfx-bubble"
        a.move.appendChild(bubble)
      } else if (!active.includes("invincible")) bubble?.remove()
    }
    function renderStatus(a) {
      const t = now()
      const auras = a.dead ? [] : Object.keys(AURA).filter(k => sideAuras[a.side][k] > t)
      const chips = [...auras.map(k => [k, "buff"]), ...Object.entries(a.status).filter(([, v]) => v.until > t && !a.dead).map(([k, v]) => [k, v.kind])]
      const sig = auras.join() + "|" + chips.join() + "|" + Math.round(a.s)
      if (sig === a.statusSig) return
      a.statusSig = sig
      a.ringsEl.replaceChildren(
        ...auras.map((k, n) => {
          const r = document.createElement("div")
          r.className = "bfx-ring"
          const w = a.s * (0.7 + n * 0.16)
          Object.assign(r.style, { width: w + "px", height: w * 0.26 + "px", borderColor: AURA[k], boxShadow: `0 0 8px ${AURA[k]}, inset 0 0 6px ${AURA[k]}`, animationDelay: -n * 0.4 + "s" })
          return r
        }),
      )
      renderLook(a, chips.filter(([, kind]) => kind === "buff").map(([k]) => k))
      const size = Math.max(8, Math.min(14, Math.round(a.s * 0.16)))
      const fit = Math.max(1, Math.floor((a.s + 2) / (size + 2)))
      const vis = chips.length > fit ? chips.slice(0, fit - 1) : chips
      const chipEl = (cls, bg, text) => {
        const c = document.createElement("div")
        c.className = "bfx-chip " + cls
        Object.assign(c.style, { width: size + "px", height: size + "px", fontSize: Math.round(size * 0.64) + "px", lineHeight: size - (cls === "debuff" ? 2 : 0) + "px" })
        if (bg) c.style.background = bg
        c.textContent = text
        return c
      }
      a.chipsEl.replaceChildren(
        ...vis.map(([k, kind]) => chipEl(kind, AURA[k] || ELEMENT_COLOR.buff, (abilityInfo("/abilities/" + k)?.name || "?")[0])),
        ...(chips.length > vis.length ? [chipEl("more", "", "+" + (chips.length - vis.length))] : []),
      )
    }
    function fxSlot(a, dur) {
      const t = now()
      const wait = Math.max(0, a.fxBusyUntil - t)
      a.fxBusyUntil = t + wait + dur * 0.7
      return wait
    }

    function impact(a, t, style, element, big, noBurst) {
      const color = ELEMENT_COLOR[element] || ELEMENT_COLOR.physical
      const m = mid(a)
      if (t && !t.dHP && !t.quiet) {
        a.hit.animate([{ transform: "none" }, { transform: `translateX(${-a.dir * a.s * 0.18}px) translateY(-6%)`, offset: 0.35 }, { transform: "none" }], { duration: 320, easing: "ease-out" })
        number(a, "MISS", "miss")
        return
      }
      if (!t?.died) setPose(a, "hurt", 420)
      a.hit.animate(
        [
          { transform: "translateX(0)" },
          { transform: `translateX(${-a.dir * a.s * 0.12}px) rotate(${-a.dir * 6}deg)`, offset: 0.2 },
          { transform: "translateX(0)" },
        ],
        { duration: 300, easing: "ease-out" },
      )
      a.spriteEl.animate([{ filter: "brightness(3) saturate(0)" }, { filter: "none" }], { duration: 180 })
      if (style === "dot") burst(m.x, m.y, { n: 8, color: "#b77cff", speed: 70, gravity: -60, life: 500, size: 2.5 })
      else if (style === "reflect") burst(m.x, m.y, { n: 12, color: "#ff9a3c", speed: 170, gravity: 0, life: 360, size: 2, shape: "shard" })
      else if (noBurst) {
      } else if (!sprite(BURST[element] || "phys_hit", m.x, m.y, a.s * (big ? 1.1 : 0.85), { dur: 520, flip: a.dir > 0 }))
        burst(m.x, m.y, { n: big ? 22 : 14, color, speed: big ? 200 : 150, life: 480 })
      if (style === "ranged") burst(m.x, m.y, { n: big ? 12 : 7, color, angle: a.dir > 0 ? Math.PI : 0, spread: 0.8, speed: 210, gravity: 120, life: 320, size: 2, shape: "shard" })
      if (style === "smash" && !sprite("smash", a.x, a.y + a.s * 0.05, a.s * 0.9, { dur: 560, anchor: "bottom" })) {
        ringFx(a.x, a.y, a.s * 0.1, a.s * 0.8, "#fff", 380, 0.3, 4)
        burst(a.x, a.y, { n: 12, color: "#c9b38a", angle: -Math.PI / 2, spread: 2.6, speed: 120, gravity: 300, life: 500, size: 3 })
      }
      if (t?.crit) {
        ringFx(m.x, m.y, a.s * 0.1, a.s * 0.7, "#ffe27a", 300, 0.9, 3)
        a.hit.animate([{ transform: "none" }, { transform: `translateX(${-a.dir * a.s * 0.2}px) rotate(${-a.dir * 10}deg)`, offset: 0.2 }, { transform: "none" }], { duration: 380, easing: "ease-out" })
      }
      if (t && !t.quiet) {
        number(a, fmt(t.dHP), t.crit ? "crit" : big ? "big" : "")
        setHp(a, t)
        if (t.died) later(160, () => die(a))
      }
    }
    function die(a, quiet) {
      if (a.dead) return
      a.dead = true
      a.el.classList.add("bfx-dead")
      a.status = {}
      renderStatus(a)
      const m = mid(a)
      setPose(a, "dead")
      if (!quiet && !sprite("death", m.x, m.y - a.s * 0.15, a.s * 1.1, { dur: 1000 })) burst(m.x, m.y, { n: 18, color: "#ddd", speed: 90, gravity: -80, life: 800, size: 3 })
      if (a.art) {
        setPose(a, "dead")
        a.deathAnim = a.pose.animate(
          a.side === "m"
            ? [{ opacity: 1, filter: "none" }, { opacity: 1, filter: "brightness(1.6)", offset: 0.15 }, { opacity: 1, filter: "grayscale(.6)", offset: 0.6 }, { opacity: 0, filter: "grayscale(1)" }]
            : [{ filter: "none" }, { filter: "grayscale(.7) brightness(.8)" }],
          { duration: quiet ? 1 : a.side === "m" ? 1600 : 700, fill: "forwards", easing: "ease-in" },
        )
        return
      }
      a.deathAnim =
        a.side === "m"
          ? a.pose.animate(
              [
                { opacity: 1, filter: "none", transform: "none" },
                { opacity: 1, filter: "brightness(2.5) sepia(1) hue-rotate(-30deg) saturate(3)", transform: "scale(1.05,.95)", offset: 0.2 },
                { opacity: 0, filter: "brightness(.5) grayscale(1)", transform: "translateY(6%) scale(.85,.6)" },
              ],
              { duration: quiet ? 1 : 900, fill: "forwards", easing: "ease-in" },
            )
          : a.pose.animate(
              [
                { transform: "none", filter: "none" },
                { transform: `translateY(-8%) rotate(${-a.dir * 15}deg)`, offset: 0.25 },
                { transform: `translateX(${-a.dir * 15}%) rotate(${-a.dir * 88}deg) translateY(10%)`, filter: "grayscale(1) brightness(.6)" },
              ],
              { duration: quiet ? 1 : 700, fill: "forwards", easing: "ease-in" },
            )
    }
    function revive(a, quiet) {
      if (!a.dead) return
      a.dead = false
      a.el.classList.remove("bfx-dead")
      a.deathAnim?.cancel()
      a.deathAnim = null
      if (a.art) showFrame(a, "idle")
      setPose(a, "idle")
      if (!quiet && !sprite("revive", a.x, a.y, a.s * 2, { dur: 1100, anchor: "bottom" })) {
        pillarFx(a.x, a.y, a.s * 0.9, a.s * 2.2, "#fff6c0", 900)
        burst(a.x, a.y - a.s * 0.3, { n: 18, color: "#fff6c0", speed: 80, gravity: -140, life: 900, size: 2.5 })
      }
    }

    function play(actions, src = "live") {
      if (mode !== src || !visible()) return
      if (actors.p.length !== shown.p.length || actors.m.length !== shown.m.length) rebuild()
      for (const act of actions) {
        try {
          run(act)
        } catch (e) {
          console.warn("[战斗动画]", e)
        }
      }
      syncSoon()
    }

    function run(act) {
      const T = now()
      const src = actorOf(act.actor)
      const tg = act.targets.map(t => ({ t, a: actorOf(t) })).filter(x => x.a)
      if (act.effect === "regen") {
        for (const { t, a } of tg) {
          if (t.revived) revive(a)
          if (t.dHP >= 1) number(a, "+" + fmt(t.dHP), "heal")
          setHp(a, t)
        }
        return
      }
      if (!src) {
        for (const { t, a } of tg) impact(a, t, act.style, act.element)
        return
      }
      refreshSprite(src)
      const quick = src.busyUntil > T || src.dead
      const ab = act.ab
      if (ab) showBanner(src, ab)
      let dur
      if (act.effect === "damage") {
        const aoe = ab?.target === "allEnemies" || tg.length > 1
        if (act.style === "magic") dur = magic(src, tg, act.element, ab, quick)
        else if (act.style === "ranged") dur = ranged(src, tg, act.element, aoe, quick, ab)
        else dur = melee(src, tg, act.style, act.element, aoe, quick, !!ab, ab)
        if (ab && BUFF_SECONDS[ab.key]) later(dur * 0.6, () => tg.forEach(({ a }) => addStatus(a, ab.key, "debuff")))
      } else if (act.effect === "heal") dur = heal(src, tg, quick, ab)
      else dur = buff(src, ab, quick)
      src.busyUntil = T + dur
      for (const p of act.procs || []) later(Math.min(dur, 900) * 0.45, () => flashWeapon(actorOf(p), p.color))
    }

    const PROJ = { fireball: "fire_orb", ice_spear: "ice_orb", quick_shot: 1, steady_shot: 1, penetrating_shot: 1, silencing_shot: 1, pestilent_shot: 1, aqua_arrow: 1, flame_arrow: 1 }
    const GROUND = new Set(["entangle", "water_strike", "firestorm", "flame_blast", "natures_veil", "toxic_pollen", "mana_spring", "frost_surge", "rain_of_arrows", "sweep", "fracturing_impact", "rejuvenate", "heal", "berserk", "frenzy", "toughness", "promote", "critical_aura", "fierce_aura", "mystic_aura", "guardian_aura", "speed_aura", "revive"])
    const RENAME = { frost_surge: "ice_spikes" }
    const SIZE = { firestorm: 1.75, mana_spring: 1.6, water_strike: 1.5, flame_blast: 1.5, natures_veil: 1.45, toxic_pollen: 1.4, rain_of_arrows: 1.5, cleave: 1.6, sweep: 1.4, fracturing_impact: 1.2, revive: 2, invincible: 1.5 }
    function fxSpec(ab) {
      if (!ab) return null
      const k = ab.key
      if (PROJ[k]) return { proj: PROJ[k] === 1 ? k : PROJ[k] }
      const spec = { h: SIZE[k] || 1.3, drain: k === "life_drain" }
      spec[GROUND.has(k) ? "ground" : "on"] = RENAME[k] || k
      return spec
    }
    function specFx(spec, a, delay = 0, dur = 820) {
      if (!spec || (!spec.ground && !spec.on)) return false
      const m = mid(a)
      return sprite(spec.ground || spec.on, a.x, spec.ground ? a.y + a.s * 0.04 : m.y, a.s * spec.h, { dur, anchor: spec.ground ? "bottom" : "center", delay })
    }
    function groupFx(spec, group, delay = 0, dur = 900) {
      if (!spec || (!spec.ground && !spec.on) || !group.length) return false
      const xs = group.map(a => a.x)
      const s = Math.max(...group.map(a => a.s))
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2
      const ground = Math.max(...group.map(a => a.y))
      const h = Math.min(SH * 0.95, Math.max(s * spec.h * 1.2, ((Math.max(...xs) - Math.min(...xs) + s) * 1.05) / 0.75))
      return sprite(spec.ground || spec.on, cx, spec.ground ? ground + s * 0.04 : ground - s * 0.5, h, { dur, anchor: spec.ground ? "bottom" : "center", delay })
    }
    const isAoe = (ab, tg) => ab?.target === "allEnemies" || ab?.target === "allAllies" || tg.length > 1
    const ELEMENT_FX = { fire: { ground: "flame_blast", h: 1.5 }, water: { ground: "water_strike", h: 1.5 }, nature: { ground: "entangle", h: 1.35 } }

    function magic(src, tg, element, ab, quick) {
      const color = ELEMENT_COLOR[element] || ELEMENT_COLOR.physical
      const castT = quick ? 120 : 360
      castPose(src, color, castT, element)
      const spec = ab ? fxSpec(ab) || ELEMENT_FX[element] || { proj: ORB[element] } : { proj: ORB[element] }
      if (isAoe(ab, tg) && (spec.ground || spec.on)) {
        later(castT, () => {
          const shown = groupFx(spec, tg.map(x => x.a))
          tg.forEach(({ t, a }, n) => {
            if (!shown) groundFallback(a, element, color, n * 90)
            later(220 + n * 50, () => impact(a, t, "magic", element, true, shown))
          })
        })
        return castT + 500 + tg.length * 50
      }
      later(castT, () =>
        tg.forEach(({ t, a }, n) => {
          const d = n * 90
          const m = mid(a)
          if (!spec.ground && !spec.on) {
            later(d, () => projectile(mid(src), m, { kind: "orb", color, dur: 340, art: spec.proj }, () => impact(a, t, "magic", element, !!ab)))
            return
          }
          const shown = specFx(spec, a, d)
          if (!shown) groundFallback(a, element, color, d)
          later(d + 200, () => impact(a, t, "magic", element, true, shown))
          if (spec.drain)
            for (let k = 0; k < 5; k++) later(d + 260 + k * 70, () => projectile({ x: m.x + (Math.random() - 0.5) * a.s * 0.4, y: m.y }, mid(src), { kind: "orb", color: "#ff5a6a", dur: 420, arc: 30 + k * 6, size: 0.45 }))
        }),
      )
      return castT + 420 + tg.length * 90
    }
    function groundFallback(a, element, color, d) {
      const m = mid(a)
      if (element === "fire") later(d, () => projectile({ x: m.x - a.dir * a.s * 0.9, y: -20 }, m, { kind: "meteor", color, dur: 320, size: 1.3 }))
      else if (element === "water") spikesFx(a, color, d)
      else burst(m.x, m.y, { n: 26, color, speed: 50, gravity: -30, life: 900, size: 4, delay: d })
    }

    const SHOT_COLOR = { pestilent_shot: "#9be15d", silencing_shot: "#c48cff", steady_shot: "#ffd75a", penetrating_shot: "#fff2c0" }
    function ranged(src, tg, element, aoe, quick, ab) {
      const spec = fxSpec(ab)
      let rainShown = false
      const color = SHOT_COLOR[ab?.key] || (element === "physical" ? "#ffe9b0" : ELEMENT_COLOR[element])
      const drawT = quick ? 60 : 200
      setPose(src, "windup", drawT)
      later(drawT, () => setPose(src, "strike", 320))
      src.pose.animate(
        [{ transform: "none" }, { transform: `translateX(${-src.dir * 8}%) rotate(${-src.dir * 8}deg)`, offset: 0.7 }, { transform: "none" }],
        { duration: drawT + 160, easing: "ease-out" },
      )
      later(drawT, () => {
        muzzleFx(src, color, !!ab)
        tg.forEach(({ t, a }, n) => {
          const m = mid(a)
          if (spec?.ground) {
            const shown = n === 0 ? (rainShown = groupFx(spec, tg.map(x => x.a), 0, 900)) : rainShown
            for (let k = 0; k < 3; k++) {
              const to = { x: m.x + (k - 1) * a.s * 0.3, y: a.y - a.s * 0.1 }
              later(n * 50 + k * 70, () => projectile({ x: to.x - a.dir * a.s * 0.8, y: -20 }, to, { kind: "arrow", color, dur: 240 }, () => burst(to.x, to.y, { n: 5, color, life: 280, speed: 90, shape: "shard" })))
            }
            later(260 + n * 50, () => impact(a, t, "ranged", element, true, shown))
          } else if (aoe) {
            for (let k = 0; k < 3; k++) {
              const from = { x: m.x - a.dir * (20 + k * 14), y: -10 - k * 25 }
              const to = { x: m.x + (k - 1) * a.s * 0.25, y: a.y - a.s * 0.15 }
              later(n * 70 + k * 60, () => projectile(from, to, { kind: "arrow", color, dur: 260 }, () => (k === 0 ? impact(a, t, "ranged", element) : burst(to.x, to.y, { n: 5, color, life: 300, speed: 80 }))))
            }
          } else {
            const arc = Math.min(30, SW * 0.04)
            later(n * 70, () =>
              projectile(mid(src), m, { kind: "arrow", color, dur: 300, arc, art: spec?.proj, size: 0.8, trail: ab ? color : null }, () => {
                impact(a, t, "ranged", element, !!ab)
                if (ab?.key === "penetrating_shot") pierceFx(mid(src), m, color)
              }),
            )
            if (ab?.key === "quick_shot") later(n * 70 + 90, () => projectile(mid(src), { x: m.x, y: m.y - a.s * 0.12 }, { kind: "arrow", color, dur: 260, arc, size: 0.7 }, () => burst(m.x, m.y - a.s * 0.12, { n: 6, color, life: 280, speed: 120, shape: "shard" })))
          }
        })
      })
      return drawT + 300 + tg.length * 70
    }

    function melee(src, tg, style, element, aoe, quick, isSkill, ab) {
      const spec = fxSpec(ab)
      const color = ELEMENT_COLOR[element] || ELEMENT_COLOR.physical
      if (!tg.length) return 0
      const cx = tg.reduce((s, x) => s + x.a.x, 0) / tg.length
      const cy = tg.reduce((s, x) => s + x.a.y, 0) / tg.length
      const lead = tg[0].a
      const run = quick ? 0 : 230
      const swing = MELEE_SWING[style] || MELEE_SWING.slash
      const jabs = style === "stab" && isSkill ? 3 : 1
      const strike = swing.hit + (jabs - 1) * 110
      setPose(src, "windup", run + swing.hit - 50)
      later(run + swing.hit - 50, () => setPose(src, "strike", 300 + (jabs - 1) * 110))
      for (let k = 1; k < jabs; k++) {
        later(run + swing.hit + (k - 1) * 110 + 40, () => setPose(src, "windup", 60))
        later(run + swing.hit + (k - 1) * 110 + 95, () => setPose(src, "strike", 300))
      }
      if (!quick) {
        const dx = cx - src.dir * lead.s * (aoe ? 1.1 : 0.75) - src.x
        const dy = cy - src.y
        const D = run + strike + 250 + 250
        src.el.style.zIndex = 4000
        const anim = src.move.animate(
          [
            { transform: "translate(0,0)" },
            { transform: `translate(${dx}px,${dy}px)`, offset: run / D, easing: "ease-in-out" },
            { transform: `translate(${dx}px,${dy}px)`, offset: (run + strike + 250) / D },
            { transform: "translate(0,0)" },
          ],
          { duration: D, easing: "ease-in-out" },
        )
        const z = src.el.style.zIndex
        anim.onfinish = anim.oncancel = () => (src.el.style.zIndex = z)
        src.pose.animate(
          [{ transform: "none" }, { transform: "translateY(-12%)", offset: 0.5 }, { transform: "none" }],
          { duration: run, iterations: 1 },
        )
      }
      later(run, () => {
        src.pose.animate(swing.body(src.dir, jabs), { duration: swing.dur + (jabs - 1) * 110, easing: "ease-out" })
        for (let k = 0; k < jabs - 1; k++)
          later(swing.hit + k * 110, () => tg.forEach(({ a }) => sprite("stab", mid(a).x - src.dir * a.s * 0.15, mid(a).y + (k - 0.5) * a.s * 0.12, a.s * 0.6, { dur: 220, flip: src.dir < 0 }) || thrustFx(mid(a).x, mid(a).y, src.dir, color, a.s * 0.5)))
        later(strike, () => {
          const groupShown = aoe && spec && groupFx(spec, tg.map(x => x.a), 0, 560)
          for (const { t, a } of tg) {
            const m = mid(a)
            if (groupShown) {
              impact(a, t, style, element, true, true)
              continue
            }
            if (spec && specFx({ ...spec, h: spec.h * (spec.ground ? 1 : 0.95) }, a, 0, 520)) {
              impact(a, t, style, element, true, true)
              continue
            }
            if (style === "stab") sprite("stab", m.x - src.dir * a.s * 0.15, m.y, a.s * 0.75, { dur: 300, flip: src.dir < 0 }) || thrustFx(m.x, m.y, src.dir, color, a.s * 0.6)
            else if (style === "slash" && !aoe) sprite("slash", m.x, m.y, a.s * 1.05, { dur: 320, flip: src.dir < 0 }) || slashFx(m.x, m.y, a.s * 0.5, src.dir, isSkill ? color : "#e8f0ff")
            impact(a, t, style, element, isSkill)
          }
          if (aoe && style === "slash" && !spec) sprite("slash", cx, cy - lead.s * 0.5, lead.s * 1.9, { dur: 360, flip: src.dir < 0 }) || slashFx(cx, cy - lead.s * 0.5, lead.s * 1.2, src.dir, color, 1.1)
          if (style === "smash") shake(isSkill ? 8 : 5)
        })
      })
      return run + strike + 250 + 250
    }
    const MELEE_SWING = {
      slash: {
        dur: 320,
        hit: 110,
        body: d => [
          { transform: "none" },
          { transform: `rotate(${-d * 18}deg) translateX(${-d * 4}%)`, offset: 0.25 },
          { transform: `rotate(${d * 26}deg) translateX(${d * 12}%)`, offset: 0.5 },
          { transform: "none" },
        ],
      },
      stab: {
        dur: 280,
        hit: 150,
        body: (d, jabs) => {
          const out = [{ transform: "none" }, { transform: `translateX(${-d * 8}%) scaleY(.92)`, offset: 0.3 / jabs }]
          for (let k = 0; k < jabs; k++) {
            out.push({ transform: `translateX(${d * 24}%) translateY(4%)`, offset: (0.55 + k) / (jabs + 0.45) })
            if (k < jabs - 1) out.push({ transform: `translateX(${d * 6}%)`, offset: (0.85 + k) / (jabs + 0.45) })
          }
          out.push({ transform: "none" })
          return out
        },
      },
      smash: {
        dur: 400,
        hit: 270,
        body: d => [
          { transform: "none" },
          { transform: `translateY(-28%) rotate(${-d * 10}deg)`, offset: 0.45 },
          { transform: `translateY(5%) rotate(${d * 8}deg) scaleY(.9)`, offset: 0.68 },
          { transform: "none" },
        ],
      },
    }

    function heal(src, tg, quick, ab) {
      const spec = fxSpec(ab) || { ground: "heal", h: 1.5 }
      const color = ELEMENT_COLOR.heal
      const castT = quick ? 100 : 300
      castPose(src, color, castT, "heal")
      later(castT, () => {
        const list = tg.length ? tg : [{ a: src, t: null }]
        const groupShown = isAoe(ab, tg) && groupFx(spec, list.map(x => x.a), 0, 1000)
        list.forEach(({ t, a }, n) => {
          if (groupShown) {
          } else if (!specFx(spec, a, n * 80 + fxSlot(a, 900), 900)) pillarFx(a.x, a.y, a.s * 0.8, a.s * 1.6, color, 700, n * 80)
          burst(a.x, a.y - a.s * 0.3, { n: 12, color, speed: 50, gravity: -160, life: 900, size: 3, shape: "plus", delay: n * 80 })
          if (t) {
            later(n * 80 + 150, () => {
              if (t.revived) revive(a)
              if (t.dHP > 0) number(a, "+" + fmt(t.dHP), "heal")
              setHp(a, t)
            })
          }
        })
      })
      return castT + 600
    }

    function buff(src, ab, quick) {
      const color = ELEMENT_COLOR.buff
      const castT = quick ? 80 : 240
      castPose(src, color, castT, "buff")
      const allies = ab?.target === "allAllies" ? actors[src.side].filter(a => !a.dead) : [src]
      const spec = fxSpec(ab) || { ground: "buff", h: 1.4 }
      later(castT, () => {
        if (ab && AURA[ab.key]) grantAura(src.side, ab.key)
        else if (ab && BUFF_SECONDS[ab.key]) addStatus(src, ab.key, "buff")
      })
      later(castT, () => {
        if (allies.length > 1 && groupFx(spec, allies, 0, 1000)) return
        allies.forEach((a, n) => {
          if (specFx(spec, a, n * 60 + fxSlot(a, 800), 800)) return
          ringFx(a.x, a.y, a.s * 0.2, a.s * 0.75, color, 600, 0.3, 3, n * 60)
          pillarFx(a.x, a.y, a.s * 0.7, a.s * 1.4, color, 600, n * 60)
          burst(a.x, a.y - a.s * 0.2, { n: 10, color, speed: 40, gravity: -150, life: 800, size: 2.5, delay: n * 60 })
        })
      })
      return castT + 500
    }

    function syncRoster(src) {
      if (mode !== src || !visible()) return
      const key = shown.p.map(u => u.name).join("|")
      if (key !== playersKey || actors.m.length !== shown.m.length) {
        rebuild(false)
        for (const side of ["p", "m"]) actors[side].forEach(a => (setBars(a), shown[side][a.i]?.hp <= 0 && die(a, true)))
        setLocation()
      }
    }
    function newBattle(src = "live") {
      if (mode !== src) return
      sideAuras.m = {}
      if (!visible()) return
      setBackground()
      const keepPlayers = shown.p.map(u => u.name).join("|") === playersKey
      rebuild(false)
      if (keepPlayers) actors.p.forEach(a => shown.p[a.i]?.hp > 0 && revive(a, true))
      actors.m.forEach((a, n) =>
        a.move.animate([{ transform: `translateX(${SW * 0.35}px)`, opacity: 0 }, { transform: "translateX(0)", opacity: 1 }], {
          duration: 600,
          delay: n * 90,
          fill: "backwards",
          easing: "ease-out",
        }),
      )
      for (const side of ["p", "m"]) actors[side].forEach(a => (setBars(a), shown[side][a.i]?.hp <= 0 && die(a, true)))
    }

    function start() {
      setInterval(ensureTab, 1000)
      setInterval(() => mode && ["p", "m"].forEach(side => actors[side].forEach(renderStatus)), 1000)
      Assets.onChange(() => {
        preloadFx()
        if (!mode) return
        if (mode === "live") shown.p.forEach((u, i) => Looks.assign(u, i))
        for (const side of ["p", "m"]) actors[side].forEach(refreshSprite)
        bgKey = ""
        setBackground()
      })
      Doll.onLoad(() => {
        Lab.redraw()
        if (mode) actors.p.forEach(refreshSprite)
      })
    }

    const refreshArt = () => ["p", "m"].forEach(side => actors[side].forEach(a => (a.art = null, a.real = false, a.spriteKey = "", refreshSprite(a))))
    return { sheet, play, syncRoster, flashWeapon: (side, i, color) => flashWeapon(actors[side][i], color), newBattle, layout, open, start, ensureTab, injectCss, actors, setBackground, attach, detach, reload, refreshArt, isTestActive: () => active, modeOf: () => mode }
  })()

  const touchLayout = () => matchMedia("(pointer: coarse)").matches || innerWidth < 700
  const QUALITY_NAMES = [["高", "high"], ["中", "medium"], ["低", "low"], ["最低", "lowest"]]
  const Live = (() => {
    let area = null
    let slot = null
    let btn = null
    let engineBtn = null
    let qualityBtn = null
    let arenaEl = null
    const LIVE = { units, loc: () => stageLocation(), tier: () => where.tier || 0, live: true }
    function cleanup() {
      if (arenaEl) Arena.close(arenaEl)
      slot?.remove()
      btn?.remove()
      engineBtn?.remove()
      qualityBtn?.remove()
      if (area) area.style.minHeight = ""
      slot = btn = engineBtn = qualityBtn = arenaEl = null
      if (Stage.modeOf() === "live") Stage.detach()
    }
    function ensure() {
      const a = cfg.enabled ? ownArea() : null
      if (a !== area) {
        cleanup()
        area = a
      }
      if (!area) return
      const panel = area.closest('[class*="BattlePanel_battlePanel"]','[class*="BattlePanel_battleArea"]') || area.parentElement
      if (!btn?.isConnected) {
        btn = document.createElement("button")
        btn.className = "bfx-toggle"
        btn.addEventListener("click", e => {
          e.stopPropagation()
          cfg.overlay = !cfg.overlay
          saveCfg()
          ensure()
        })
        if (getComputedStyle(panel).position === "static") panel.style.position = "relative"
        panel.appendChild(btn)
      }
      btn.textContent = cfg.overlay ? L("切换到原版", "Original view") : L("切换到动画", "Battle FX view")
      if (!cfg.overlay) {
        if (arenaEl) Arena.close(arenaEl)
        slot?.remove()
        engineBtn?.remove()
        qualityBtn?.remove()
        slot = engineBtn = qualityBtn = arenaEl = null
        area.style.minHeight = ""
        if (Stage.modeOf() === "live") Stage.detach()
        return
      }
      if (!slot?.isConnected) {
        Stage.injectCss()
        slot = document.createElement("div")
        slot.className = "bfx-live-slot"
        if (getComputedStyle(area).position === "static") area.style.position = "relative"
        area.appendChild(slot)
        arenaEl = null
      }
      if (!engineBtn?.isConnected) {
        engineBtn = document.createElement("button")
        engineBtn.className = "bfx-toggle bfx-engine"
        engineBtn.addEventListener("click", e => {
          e.stopPropagation()
          setEngine(cfg.stageEngine === "classic" ? "rig" : "classic")
        })
        panel.appendChild(engineBtn)
      }
      engineBtn.textContent = cfg.stageEngine === "classic" ? L("换新版舞台", "New stage") : L("换老版舞台", "Old stage")
      engineBtn.style.right = btn.offsetWidth + 10 + "px"
      if (cfg.stageEngine === "classic") {
        qualityBtn?.remove()
        qualityBtn = null
      } else {
        if (!qualityBtn?.isConnected) {
          qualityBtn = document.createElement("button")
          qualityBtn.className = "bfx-toggle"
          qualityBtn.addEventListener("click", e => {
            e.stopPropagation()
            cfg.quality = ((cfg.quality || 0) + 1) % QUALITY_NAMES.length
            saveCfg()
            Arena.setQuality()
            ensure()
          })
          panel.appendChild(qualityBtn)
        }
        const [zh, en] = QUALITY_NAMES[cfg.quality] || QUALITY_NAMES[0]
        qualityBtn.textContent = L(`画质：${zh}`, `Quality: ${en}`)
        qualityBtn.title = L("点击切换画质：高 = 屏幕原生清晰度；中 = 最多 2 倍；低 = 1.5 倍，粒子减半，无光晕；最低 = 1 倍，粒子最少，无光晕。卡顿时调低", "Click to switch: high = the screen's own density; medium = 2x at most; low = 1.5x, half the particles, no glow; lowest = 1x, fewest particles, no glow. Lower it if the stage stutters")
        qualityBtn.style.right = btn.offsetWidth + engineBtn.offsetWidth + 16 + "px"
      }
      area.style.minHeight = touchLayout() ? "" : cfg.liveH + "px"
      if (Stage.isTestActive() || GuildLive.active()) return
      if (cfg.stageEngine === "classic") {
        if (arenaEl) Arena.close(arenaEl)
        arenaEl?.remove()
        arenaEl = null
        Stage.attach(slot, "live")
      } else {
        if (Stage.modeOf() === "live") Stage.detach()
        if (!arenaEl?.isConnected) {
          arenaEl = document.createElement("div")
          arenaEl.className = "bfx-arena"
          slot.appendChild(arenaEl)
        }
        Arena.open(arenaEl, LIVE)
      }
    }
    function setEngine(v) {
      cfg.stageEngine = v
      saveCfg()
      ensure()
      GuildLive.ensure()
      menuSoon()
    }
    return { ensure, setEngine }
  })()

  const GuildLive = (() => {
    let area = null
    let slot = null
    let btn = null
    let arenaEl = null
    const GUILD = { units: gunits, loc: () => "guild_trial", tier: () => gunits.tier ?? 0, live: true, guild: true }
    function cleanup() {
      if (arenaEl) Arena.close(arenaEl)
      slot?.remove()
      btn?.remove()
      if (area) area.style.minHeight = ""
      slot = btn = arenaEl = null
      if (Stage.modeOf() === "guild") Stage.detach()
    }
    function ensure() {
      const a = cfg.enabled ? guildArea() : null
      if (a !== area) {
        cleanup()
        area = a
      }
      if (!area) return
      if (!btn?.isConnected) {
        btn = document.createElement("button")
        btn.className = "bfx-toggle"
        btn.addEventListener("click", e => {
          e.stopPropagation()
          cfg.guildOverlay = !cfg.guildOverlay
          saveCfg()
          ensure()
        })
        if (getComputedStyle(area).position === "static") area.style.position = "relative"
        area.appendChild(btn)
      }
      btn.textContent = cfg.guildOverlay ? L("切换到原版", "Original view") : L("切换到动画", "Battle FX view")
      if (!cfg.guildOverlay) {
        if (arenaEl) Arena.close(arenaEl)
        slot?.remove()
        slot = arenaEl = null
        area.style.minHeight = ""
        if (Stage.modeOf() === "guild") Stage.detach()
        return
      }
      if (!slot?.isConnected) {
        Stage.injectCss()
        slot = document.createElement("div")
        slot.className = "bfx-live-slot"
        area.appendChild(slot)
        arenaEl = null
      }
      area.style.minHeight = touchLayout() ? "" : cfg.guildH + "px"
      if (Stage.isTestActive()) return
      if (cfg.stageEngine === "classic") {
        if (arenaEl) Arena.close(arenaEl)
        arenaEl?.remove()
        arenaEl = null
        Stage.attach(slot, "guild")
      } else {
        if (Stage.modeOf() === "guild") Stage.detach()
        if (!arenaEl?.isConnected) {
          arenaEl = document.createElement("div")
          arenaEl.className = "bfx-arena"
          slot.appendChild(arenaEl)
        }
        Arena.open(arenaEl, GUILD)
      }
    }
    return { ensure, active: () => !!slot?.isConnected }
  })()

  const Life = (() => {
    const SVGNS = "http://www.w3.org/2000/svg"
    const SKILL = {
      milking: ["挤奶", "Milking", "gather", "squeeze"],
      foraging: ["采摘", "Foraging", "gather", "chop"],
      woodcutting: ["伐木", "Woodcutting", "gather", "chop"],
      cheesesmithing: ["奶酪锻造", "Cheesesmithing", "make", "chop"],
      crafting: ["制作", "Crafting", "make", "chop"],
      tailoring: ["缝纫", "Tailoring", "make", "stitch"],
      cooking: ["烹饪", "Cooking", "make", "stir"],
      brewing: ["冲泡", "Brewing", "make", "stir"],
      alchemy: ["炼金", "Alchemy", "alchemy", "pour"],
      enhancing: ["强化", "Enhancing", "enhancing", "chop"],
    }
    const FX = {
      milking: [["#ffffff", "#f3ecd6"], "drop"],
      foraging: [["#7bd35a", "#b6e36b", "#e9d36b"], "leaf"],
      woodcutting: [["#c48a4a", "#8a5a2b", "#e0b47a"], "chip"],
      cheesesmithing: [["#ffb347", "#ffd76a", "#fff3b0"], "spark"],
      crafting: [["#d9a066", "#a8743f"], "chip"],
      tailoring: [["#f6a6d0", "#9ad0ff", "#fff"], "dot"],
      cooking: [["#ffffffb0", "#ffe9c9a0"], "puff"],
      brewing: [["#9be8ff", "#c6a0ff", "#fff"], "bubble"],
      alchemy: [["#d07bff", "#ffe36b", "#7ff0ff"], "spark"],
      enhancing: [["#7fd0ff", "#ffffff", "#ffe36b"], "spark"],
    }
    const BG = {
      gather: "linear-gradient(#8fd0ff 0%,#cfeeff 58%,#7cc36a 58%,#5a9e4a 100%)",
      woodcutting: "linear-gradient(#a9d8b0 0%,#dff2d8 58%,#5e9d4c 58%,#3f7a37 100%)",
      make: "linear-gradient(#5b4636 0%,#7a5d45 60%,#4a3628 60%,#3a2a1f 100%)",
      alchemy: "linear-gradient(#2a1f45 0%,#463370 62%,#2b2140 62%,#1d1630 100%)",
      enhancing: "linear-gradient(#1f2a44 0%,#33456e 62%,#262c3e 62%,#191d2a 100%)",
    }
    const ACTION_ART = new Set("azure_cow burble_cow cow crimson_cow holy_cow unicow verdant_cow arcane_tree birch_tree cedar_tree ginkgo_tree purpleheart_tree redwood_tree tree asteroid_belt burble_beach farmland misty_forest olympus_mons shimmering_lake silly_cow_valley".split(" "))
    const FORAGE_AREA = {"apple":"shimmering_lake","arabica_coffee_bean":"shimmering_lake","asteroid_belt":"asteroid_belt","bamboo_branch":"burble_beach","blackberry":"misty_forest","blueberry":"shimmering_lake","burble_beach":"burble_beach","cocoon":"silly_cow_valley","cotton":"farmland","dragon_fruit":"olympus_mons","egg":"farmland","excelsa_coffee_bean":"silly_cow_valley","farmland":"farmland","fieriosa_coffee_bean":"olympus_mons","flax":"shimmering_lake","liberica_coffee_bean":"burble_beach","marsberry":"olympus_mons","misty_forest":"misty_forest","mooberry":"silly_cow_valley","olympus_mons":"olympus_mons","orange":"misty_forest","peach":"silly_cow_valley","plum":"burble_beach","radiant_fiber":"asteroid_belt","robusta_coffee_bean":"misty_forest","shimmering_lake":"shimmering_lake","silly_cow_valley":"silly_cow_valley","spaceberry":"asteroid_belt","spacia_coffee_bean":"asteroid_belt","star_fruit":"asteroid_belt","strawberry":"burble_beach","sugar":"farmland","wheat":"farmland"}
    const art = (kind, id) => !!id && !!Assets.get("life")?.[kind]?.includes(id)
    const artUrl = path => Assets.url("life/" + path + ".webp")
    const COW_POSES = ["idle", "graze", "milked", "startled", "moo", "happy"]
    const TREE_POSES = ["idle", "hit", "swayl", "swayr", "rustle", "leaves"]
    const RARE = /treasure_chest|artisans_crate|meteorite_cache|butter_of_proficiency|branch_of_insight|thread_of_expertise|^philosophers_stone$/
    const MINOR = /essence/
    function rarity(id) {
      if (id === "philosophers_stone") return "sage"
      if (/butter_of_proficiency|branch_of_insight|thread_of_expertise/.test(id)) return "legend"
      if (/meteorite_cache/.test(id)) return "meteor"
      if (/artisans_crate|treasure_chest/.test(id)) return "crate"
      return MINOR.test(id) ? "minor" : null
    }
    const RARE_NAMES = {
      small_artisans_crate: ["小工匠匣", "Small Artisan's Crate"],
      medium_artisans_crate: ["中工匠匣", "Medium Artisan's Crate"],
      large_artisans_crate: ["大工匠匣", "Large Artisan's Crate"],
      small_meteorite_cache: ["小陨石舱", "Small Meteorite Cache"],
      medium_meteorite_cache: ["中陨石舱", "Medium Meteorite Cache"],
      large_meteorite_cache: ["大陨石舱", "Large Meteorite Cache"],
      butter_of_proficiency: ["精通之油", "Butter of Proficiency"],
      branch_of_insight: ["洞察之枝", "Branch of Insight"],
      thread_of_expertise: ["专精之线", "Thread of Expertise"],
      philosophers_stone: ["贤者之石", "Philosopher's Stone"],
      crushed_philosophers_stone: ["贤者之石碎片", "Crushed Philosopher's Stone"],
    }
    const rareName = id => (RARE_NAMES[id] ? L(...RARE_NAMES[id]) : id.replace(/_/g, " "))
    const ENH_COLOR = [[15, "#ffd75a"], [12, "#ff5a3c"], [10, "#ffa53a"], [8, "#c07bff"], [5, "#6fb6ff"], [0, "#e8f4ff"]]
    const enhColor = n => ENH_COLOR.find(([k]) => n >= k)[1]
    const enhStage = n => (n >= 15 ? 5 : n >= 12 ? 4 : n >= 10 ? 3 : n >= 8 ? 2 : n >= 5 ? 1 : 0)
    const enhTint = n => (n >= 15 ? `hsl(${(performance.now() / 8) % 360},100%,65%)` : enhColor(n))

    const inv = {} // "<location>::<item>::<enh>" -> count
    const tools = {} // skill -> tool item id
    const toolEnh = {} // skill -> its enhancement level
    const skills = {} // skill hrid -> { level, experience }
    let queue = [] // the character's actions, not done, by ordinal
    let cur = null // the running one (queue[0])
    let cycleAt = 0 // performance.now() the current cycle started
    let measured = 0 // seconds between the last two completions (server time)
    let lastDone = null // { id, count, at: server ms }
    const seen = new Set() // duplicate action_completed (the server sometimes sends one twice)
    let enhLevel = 0 // level of the item being enhanced before this attempt
    let el = null
    let raf = 0
    let lastF = 0
    let sceneKey = ""
    let held = null // the drawn tool in the hand: { kind, geo }
    let staged = false // the storage (left) and the materials table (by the station) are drawn
    const walk = { x: -60, moves: [], action: null, carried: 0 }
    let posed = null // the drawn cow / tree: { kind: "cow" | "tree", imgs: { pose: img }, until, base }

    const skillOf = hrid => (hrid ? String(hrid).split("/")[2] : null)
    const keyOf = it => `${it.itemLocationHrid}::${it.itemHrid}::${it.enhancementLevel || 0}`
    const hashItem = h => {
      const p = String(h || "").split("::")
      return p.length >= 4 ? { id: shortId(p[2]), level: +p[3] || 0 } : null
    }
    const isLife = a => !!a && !!SKILL[skillOf(a.actionHrid)]
    function setItems(list, withTools = true) {
      for (const it of list || []) {
        inv[keyOf(it)] = it.count
        const loc = shortId(it.itemLocationHrid) || ""
        if (withTools && loc.endsWith("_tool")) {
          const s = loc.replace(/_tool$/, "")
          if (it.count > 0) {
            tools[s] = shortId(it.itemHrid)
            toolEnh[s] = it.enhancementLevel || 0
          } else if (tools[s] === shortId(it.itemHrid)) delete tools[s]
        }
      }
    }
    let lastPlayAt = 0
    let deferTimer = 0
    let deferFrom = 0 // when the running action was first found ended / replaced
    function setQueue(list, resume = false) {
      queue = list.filter(a => !a.isDone).sort((a, b) => (a.ordinal || 0) - (b.ordinal || 0))
      if (trial) return // the trial has the window; the queue takes over when it ends
      const next = queue[0] || null
      clearTimeout(deferTimer)
      if (!resume && isLife(cur) && next?.id !== cur.id && visible()) {
        const t = performance.now()
        deferFrom ||= t
        const wait = Math.max(isLife(next) ? 0 : deferFrom + 1500 - t, lastPlayAt + 3200 - t)
        if (wait > 0) {
          deferTimer = setTimeout(() => setQueue(queue), wait)
          return
        }
      }
      deferFrom = 0
      if (next?.id !== cur?.id) {
        if (next?.actionHrid !== cur?.actionHrid) measured = 0
        cur = next
        enhLevel = hashItem(cur?.primaryItemHash)?.level || 0
        cycleAt = performance.now() - (resume ? domProgress() * dur() * 1000 : 0)
        lastDone = null
      } else cur = next
      ensure()
    }

    let trial = null // { from, key, skill, title, data, at, ended }
    const guildChars = {} // character id -> { name, avatarHrid, avatarOutfitHrid, ... } (the guild's members)
    let myId = null
    const trialMates = () => (trial?.from === "guild" ? (trial.data.participantIds || []).filter(id => id !== myId).slice(0, 60) : [])
    let labyrinth = null
    const labPath = () => {
      try {
        const p = labyrinth?.pathData
        return (Array.isArray(p) ? p : JSON.parse(p || "[]"))[0] || null
      } catch {
        return null
      }
    }
    function labRoom() {
      const p = labPath()
      const room = p && labyrinth?.roomData?.[p.y]?.[p.x]
      return room ? { ...room, key: `${p.x},${p.y}` } : null
    }
    function trialActionId(skill, level) {
      const g = gameData()
      if (SKILL[skill][2] !== "gather") return skill + "_essence"
      let best = { milking: "cow", woodcutting: "tree", foraging: "farmland" }[skill]
      let bestLv = -1
      for (const [k, a] of Object.entries(g?.actions || {})) {
        const id = shortId(k)
        if (skillOf(k) !== skill || !ACTION_ART.has(id) || a.level > level || a.level < bestLv) continue
        best = id
        bestLv = a.level
      }
      return best
    }
    const trials = {} // "guild" | "lab" -> { from, key, skill, title, data, at, ended, cur }
    function onTrial(from, obj) {
      let skill
      let key
      let title
      const old = trials[from]
      if (from === "guild") {
        skill = shortId(obj.trialHrid)
        key = `guild:${obj.trialHrid}:${obj.tier}`
        title = `${L("公会试炼", "Guild trial")} · ${L(...(SKILL[skill] || [skill, skill]).slice(0, 2))} T${obj.tier}`
      } else {
        const room = labRoom()
        skill = shortId(room?.skillHrid) || old?.skill
        key = room ? `lab:${room.key}` : old?.key
        title = `${L("迷宫", "Labyrinth")} · ${L(...(SKILL[skill] || [skill, skill]).slice(0, 2))}${room?.recommendedLevel ? " Lv." + room.recommendedLevel : ""}`
      }
      if (!SKILL[skill] || !key) return
      let t = old
      if (t && t.key !== key) {
        if (!t.ended) trialEnd(t, true)
        const wait = 3000 - (performance.now() - t.ended)
        if (wait > 0) return later(wait, () => onTrial(from, obj))
        t = null
      }
      if (!t) {
        const id = trialActionId(skill, skills["/skills/" + skill]?.level || 1)
        t = trials[from] = { from, key, skill, title, data: obj, at: performance.now(), ended: 0 }
        t.cur = { id: "trial:" + key, trial: true, actionHrid: `/actions/${skill}/${id}`, currentCount: obj.actionCounter || 0, hasMaxCount: false, primaryItemHash: SKILL[skill][2] === "gather" ? "" : `0::/item_locations/inventory::/items/${skill}_essence::${obj.currentEnhLevel || 0}` }
        ensure()
        trialFinish(t, obj)
        return
      }
      const prev = t.data
      t.data = obj
      t.at = performance.now()
      if ((obj.actionCounter || 0) <= (prev.actionCounter || 0)) return
      t.cur = { ...t.cur, currentCount: obj.actionCounter }
      if (t === trial) {
        cur = t.cur
        measured = (obj.actionTimeMs || 0) / 1000 || measured
        cycleAt = performance.now()
        if (visible() && !cfg.lifeIcon) playTrial(prev, obj)
        else enhLevel = obj.currentEnhLevel || 0
      }
      trialFinish(t, obj)
    }
    function pickTrial() {
      for (const from of ["lab", "guild"]) if (trials[from] && trialHost(trials[from])) return trials[from]
      return null
    }
    function playTrial(prev, obj) {
      lastPlayAt = performance.now()
      setScene()
      const [cx, cy] = targetAt()
      const skill = trial.skill
      if (obj.targetLevel !== null && obj.targetLevel !== undefined) {
        const b = prev.currentEnhLevel || 0
        const a = obj.currentEnhLevel || 0
        enhLevel = a
        cur = trial.cur = { ...cur, primaryItemHash: `0::/item_locations/inventory::/items/${skill}_essence::${a}` }
        showEnh()
        if (trial.from === "lab") roomEvent(a > b, false)
        trialStage(true)
        if (a > b) enhSuccess(b, a)
        else enhFail(b, a, false)
        return
      }
      const gain = (obj.currentWorkValue || 0) - (prev.currentWorkValue || 0)
      const double = gain > 0 && obj.progressPerAction && gain >= obj.progressPerAction * 1.9
      if (trial.from === "lab") roomEvent(gain > 0, double)
      trialStage(true)
      const who = trial.from === "guild" ? memberAct(gain > 0) : null
      if (who) {
        const [mx, my] = boxAt(who.el)
        if (gain > 0) {
          later(480, () => {
            if (!tstage) return
            const [px, py] = boxAt(tstage.project)
            burst(skill, px + (mx < px ? -30 : 30), py + 10, double ? 14 : 7, double)
            produceArc(mx, my)
            tstage.project.animate([{ transform: "translateX(0)" }, { transform: `translateX(${mx < px ? 2 : -2}px)` }, { transform: "translateX(0)" }], { duration: 200 })
          })
          pop(`+${fmt(gain)}`, mx - 10, my - 40, 0, -30, 1400, { color: "#ffd75a", size: double ? 15 : 12, glow: double ? "#ffb300" : null, delay: 450 })
          if (double) later(450, () => banner(L("双倍进度！", "Double progress!")))
        } else pop(L("失败", "Failed"), mx - 12, my - 40, 0, -20, 1100, { color: "#ff7a6a", size: 11, delay: 200 })
        return
      }
      if (gain > 0) {
        pop(`+${fmt(gain)} ${L("进度", "progress")}`, cx - 20, cy - 30, 30, -60, 1500, { color: "#ffd75a", size: double ? 15 : 13, glow: double ? "#ffb300" : null })
        burst(skill, cx, cy - 20, double ? 16 : 8, double)
        if (double) banner(L("双倍进度！", "Double progress!"))
        if (posed) setPose(posed.kind === "cow" ? "happy" : "rustle", 900)
      } else {
        pop(L("失败", "Failed"), cx - 14, cy - 30, 0, -30, 1100, { color: "#ff7a6a", size: 13 })
        el.querySelector(".bfxl-target").animate([{ transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" }, { transform: "translateX(0)" }], { duration: 300 })
      }
    }
    function trialFinish(t, obj) {
      if (!t || t.ended) return
      const done = obj.targetLevel !== null && obj.targetLevel !== undefined ? (obj.currentEnhLevel || 0) >= obj.targetLevel : obj.targetWorkValue > 0 && obj.currentWorkValue >= obj.targetWorkValue
      if (done) trialEnd(t, true)
    }
    function trialEnd(t, ok, why) {
      if (!t || t.ended) return
      t.ended = performance.now()
      if (t === trial && visible() && !cfg.lifeIcon) {
        trialFinale(ok)
        const [cx, cy] = targetAt()
        const b = banner(ok ? (t.from === "guild" ? L("试炼完成！", "Trial cleared!") : L("房间通关！", "Room cleared!")) : why || L("试炼结束", "Trial over"), ok ? "#ffd75a" : "#ff7a6a")
        if (ok) {
          b?.classList.add("bless")
          burst("enhancing", cx, cy - 20, 24, true)
          FX.fireworks ||= [["#ff4d4d", "#ffb84d", "#fff04d", "#4dff88", "#4dc3ff", "#b84dff"], "spark"]
          for (let i = 0; i < 3; i++) later(250 + i * 300, () => burst("fireworks", cx + (Math.random() - 0.5) * 140, cy - 20, 12, true))
        }
      }
      later(3200, () => {
        if (trials[t.from] === t) delete trials[t.from]
        ensure()
      })
    }
    function trialCheckRoom() {
      const t = trials.lab
      if (!t || t.ended) return
      const room = labRoom()
      if (!labyrinth?.isActive || !room || `lab:${room.key}` !== t.key || room.roomType !== "/labyrinth_room_types/skilling") trialEnd(t, false, L("离开房间", "Left the room"))
    }
    function trialCheckGuild(obj) {
      const t = trials.guild
      if (!t || t.ended) return
      let data
      try {
        data = JSON.parse(obj.guild?.currentTrialsData || "{}")
      } catch {
        return
      }
      const party = data?.skilling?.parties?.["/guild_skilling/" + t.skill]
      if (party?.done || (data?.skilling && data.skilling.status !== "in_progress")) trialEnd(t, !!party?.done && (party.highestTier || 0) >= (t.data.tier || 1), L("试炼结束", "Trial over"))
    }
    function trialTick() {
      for (const t of Object.values(trials)) {
        if (t.ended) continue
        const d = t.data
        const quiet = performance.now() - t.at > Math.max(15000, 4 * (d.actionTimeMs || 0))
        const timedOut = d.timeoutAt && Date.now() > Date.parse(d.timeoutAt)
        if (timedOut) trialEnd(t, false, L("时间到", "Time's up"))
        else if (quiet) trialEnd(t, false)
      }
    }
    function trialLines() {
      const d = trial.data
      const pct = v => (Math.round((v || 0) * 1000) / 10).toString() + "%"
      const line1 = [`⏱ ${((d.actionTimeMs || 0) / 1000).toFixed(2)}s`, `${L("成功率", "Success")} ${pct(d.successRate)}`]
      if (d.efficiency) line1.push(`${L("效率", "Efficiency")} +${pct(d.efficiency)}`)
      const line2 = []
      if (d.targetLevel !== null && d.targetLevel !== undefined) line2.push(`${L("目标", "Target")} +${d.targetLevel}`, `${L("当前", "Now")} +${d.currentEnhLevel || 0}`)
      else line2.push(`${L("每次进度", "Per attempt")} ${fmt(d.progressPerAction || 0)}`)
      line2.push(`${L("双倍进度", "Double progress")} ${pct(d.doubleProgressChance)}`, `${L("次数", "Attempts")} ${d.actionCounter || 0}`)
      return [line1, line2]
    }
    function showTrialBar() {
      if (el) showSeal()
      const bar = el?.querySelector(".bfxl-tbar")
      if (!bar) return
      bar.style.display = trial ? "" : "none"
      if (!trial) return
      const d = trial.data
      const enh = d.targetLevel !== null && d.targetLevel !== undefined
      const k = enh ? (d.currentEnhLevel || 0) / (d.targetLevel || 1) : d.targetWorkValue ? (d.currentWorkValue || 0) / d.targetWorkValue : d.currentProgress || 0
      bar.querySelector("i").style.width = Math.min(100, k * 100) + "%"
      let left = ""
      if (d.timeoutAt) {
        const s = Math.max(0, Math.round((Date.parse(d.timeoutAt) - Date.now()) / 1000))
        left = ` · ${L("剩余", "left")} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
      }
      bar.querySelector("span").textContent = (enh ? `+${d.currentEnhLevel || 0} / +${d.targetLevel}` : `${fmt(d.currentWorkValue || 0)} / ${fmt(d.targetWorkValue || 0)} (${(k * 100).toFixed(1)}%)`) + left
    }

    const headerName = () => document.querySelector('[class*="Header_actionName"]')
    const headerScope = () => headerName()?.parentElement?.parentElement || null
    function domSeconds() {
      const t = headerScope()?.querySelector('[class*="ProgressBar_text"]')?.textContent || ""
      const m = /(\d+(?:\.\d+)?)\s*s/.exec(t)
      const v = m ? +m[1] : 0
      return v >= 0.5 && v <= 3600 ? v : 0
    }
    function domProgress() {
      const bar = headerScope()?.querySelector('[class*="ProgressBar_innerBar"]')
      const w = bar?.parentElement?.getBoundingClientRect().width
      return bar && w ? Math.max(0, Math.min(1, bar.getBoundingClientRect().width / w)) : 0
    }
    const dur = () => measured || domSeconds() || 6
    function actionName() {
      if (trial) return trial.title
      const t = (headerName()?.querySelector('[class*="Header_displayName"]') || headerName())?.textContent || ""
      const clean = t.replace(/\s*\[.*$/, "").trim()
      if (clean) return clean
      const id = shortId(cur?.actionHrid) || ""
      return id.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())
    }

    function onMessage(obj) {
      if (obj.guildSharableCharacterMap) Object.assign(guildChars, obj.guildSharableCharacterMap)
      if (obj.type === "chat_message_received") return townVisitor(obj.message)
      if (visitors.length && (obj.type === "profile_shared" || obj.guildSharableCharacterMap)) restyleVisitors()
      setHouses(obj)
      if (obj.type === "init_character_data") {
        myId = obj.character?.id ?? myId
        for (const k of Object.keys(inv)) delete inv[k]
        for (const k of Object.keys(tools)) delete tools[k]
        setItems(obj.characterItems)
        setBuffMaps(obj)
        for (const s of obj.characterSkills || []) skills[s.skillHrid] = { level: s.level, experience: s.experience }
        cur = null
        setQueue(obj.characterActions || [], true)
      } else if (obj.type === "actions_updated") {
        const byId = Object.fromEntries(queue.map(a => [a.id, a]))
        for (const a of obj.endCharacterActions || []) byId[a.id] = a
        setQueue(Object.values(byId))
      } else if (obj.type === "items_updated") {
        setItems(obj.endCharacterItems)
      } else if (/buff|house/.test(obj.type)) {
        setBuffMaps(obj)
      } else if (obj.type === "new_guild_skilling" || obj.type === "guild_skilling_updated") {
        onTrial("guild", obj)
      } else if (obj.type === "labyrinth_room_progress") {
        onTrial("lab", obj)
      } else if (obj.type === "labyrinth_updated") {
        labyrinth = obj.labyrinth || labyrinth
        trialCheckRoom()
      } else if (obj.type === "guild_updated") {
        trialCheckGuild(obj)
      } else if (obj.type === "action_completed") {
        onCompleted(obj)
      }
    }
    function onCompleted(obj) {
      const a = obj.endCharacterAction
      if (!a) return
      const key = `${a.id}|${a.currentCount}|${a.updatedAt}`
      if (seen.has(key)) return
      seen.add(key)
      if (seen.size > 200) seen.delete(seen.values().next().value)
      const gains = []
      const costs = []
      for (const it of obj.endCharacterItems || []) {
        if (shortId(it.itemLocationHrid) !== "inventory") continue
        const d = it.count - (inv[keyOf(it)] || 0)
        const g = { id: shortId(it.itemHrid), level: it.enhancementLevel || 0, n: Math.abs(d) }
        if (d > 0) gains.push(g)
        else if (d < 0) costs.push(g)
      }
      setItems(obj.endCharacterItems)
      const ups = []
      let exp = 0
      for (const s of obj.endCharacterSkills || []) {
        const old = skills[s.skillHrid]
        if (s.skillHrid !== "/skills/total_level" && old) {
          exp += Math.max(0, s.experience - old.experience)
          if (s.level > old.level) ups.push([shortId(s.skillHrid), s.level])
        }
        skills[s.skillHrid] = { level: s.level, experience: s.experience }
      }
      const i = queue.findIndex(x => x.id === a.id)
      if (i >= 0) queue[i] = a
      if (cur?.id === a.id) cur = a
      if (!isLife(a) || trial) return
      if (cur?.id !== a.id) setQueue(queue)
      const at = Date.parse(a.updatedAt)
      if (lastDone?.id === a.id && a.currentCount === lastDone.count + 1 && at > lastDone.at) {
        const s = (at - lastDone.at) / 1000
        if (s >= 0.5 && s <= 3600) measured = s
      }
      lastDone = { id: a.id, count: a.currentCount, at }
      cycleAt = performance.now()
      const before = enhLevel
      enhLevel = hashItem(a.primaryItemHash)?.level ?? enhLevel
      if (!visible()) return
      if (inTown()) return townDone(skillOf(a.actionHrid), gains)
      if (cfg.lifeIcon) {
        const big = gains.some(g => ["sage", "legend", "meteor", "crate"].includes(rarity(g.id)))
        el.querySelector(".bfxl-ico").animate([{ transform: "scale(1)" }, { transform: `scale(${big ? 1.5 : 1.15})`, filter: big ? "drop-shadow(0 0 10px #ffd75a)" : "none" }, { transform: "scale(1)" }], { duration: big ? 1200 : 350 })
        return
      }
      play({ skill: skillOf(a.actionHrid), gains, costs, exp, ups, enh: [before, enhLevel], action: a })
    }

    const sheet = name => Stage.sheet(name)
    function svgUse(sheetName, id, cls) {
      const s = document.createElementNS(SVGNS, "svg")
      s.setAttribute("viewBox", "0 0 100 100")
      if (cls) s.setAttribute("class", cls)
      const url = id && sheet(sheetName)
      if (url) {
        const u = document.createElementNS(SVGNS, "use")
        u.setAttribute("href", url + "#" + id)
        s.appendChild(u)
      }
      return s
    }
    const visible = () => !!el && el.style.display !== "none" && !document.hidden
    function injectCss() {
      if (document.getElementById("bfxl-css")) return
      const st = document.createElement("style")
      st.id = "bfxl-css"
      st.textContent = `
.bfxl{position:fixed;z-index:1100;width:340px;border-radius:10px;overflow:hidden;background:#1b2033;color:#eee;
  box-shadow:0 6px 24px #0008;font:12px/1.3 sans-serif;user-select:none}
.bfxl.docked{position:absolute;left:0;top:0;right:0;bottom:0;width:auto!important;border-radius:0;box-shadow:none;z-index:15}
.bfxl.docked .bfxl-size,.bfxl.docked .bfxl-min,.bfxl.docked .bfxl-x,.bfxl.docked .bfxl-grip{display:none}
.bfxl.docked .bfxl-head{cursor:default;padding-right:110px}
.bfxl-grip{position:absolute;right:0;bottom:0;width:14px;height:14px;cursor:nwse-resize;z-index:5;background:linear-gradient(135deg,transparent 50%,#8a93b8 50%,#8a93b8 60%,transparent 60%,transparent 72%,#8a93b8 72%,#8a93b8 82%,transparent 82%)}
.bfxl.icon .bfxl-grip{display:none}
.bfxl-head{display:flex;align-items:center;gap:6px;padding:4px 6px 4px 9px;background:#262d47;cursor:move}
.bfxl-name{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
.bfxl-count{opacity:.75;white-space:nowrap}
.bfxl-head button{background:none;border:0;color:#ccd;cursor:pointer;font-size:14px;line-height:1;padding:0 3px}
.bfxl-head button:hover{color:#fff}
.bfxl-head,.bfxl-grip,.bfxl-ico{touch-action:none}
@media (pointer:coarse){
.bfxl-head{padding:3px 4px 3px 9px;gap:2px}
.bfxl-head button{font-size:17px;padding:5px 7px}
.bfxl-grip{width:24px;height:24px}
}
.bfxl.min .bfxl-view,.bfxl.min .bfxl-bar{display:none}
.bfxl-view{position:relative;overflow:hidden;height:150px}
.bfxl-scene{position:relative;width:340px;height:150px;overflow:hidden;transform-origin:0 0;background:var(--bfxl-bg)}
.bfxl.docked .bfxl-view{background:var(--bfxl-bg)}
.bfxl.docked .bfxl-scene{background:none;overflow:visible}
.bfxl-scene svg{position:absolute;overflow:visible}
.bfxl-hero{position:absolute;left:62px;bottom:10px;width:96px;height:96px}
.bfxl-hero>svg{left:0;top:0;width:100%;height:100%}
.bfxl-tool{position:absolute;left:56%;top:26%;width:50%;height:50%;transform-origin:14% 86%}
.bfxl-tool svg{left:0;top:0;width:100%;height:100%}
.bfxl-target{position:absolute;right:30px;bottom:12px;width:100px;height:100px;transform-origin:50% 100%}
.bfxl-target>svg{left:0;top:0;width:100%;height:100%}
.bfxl-target.station>svg{left:14%;top:34%;width:72%;height:72%;opacity:.85}
.bfxl-target img{position:absolute;pointer-events:none}
.bfxl-target.cow{width:118px;height:118px;right:22px;bottom:4px}
.bfxl-target.tree{width:136px;height:136px;right:14px;bottom:2px}
.bfxl-target img.pose{left:-18.75%;top:-18.75%;width:137.5%;height:137.5%}
.bfxl-target.plant{width:96px;height:96px}
.bfxl-target img.cell{left:-4.7%;top:-4.7%;width:109.4%;height:109.4%}
.bfxl-target.station.drawn{width:84px;height:112px;bottom:6px;right:36px}
.bfxl-target.station.drawn img.cell{left:-6.25%;top:-4.7%;width:112.5%;height:109.4%}
.bfxl-target.station.drawn .bfxl-work{top:-12%;left:22%;width:56%;height:42%}
.bfxl-target.station.drawn.crafting{width:76px;height:101px}
.bfxl-target.station.drawn.brewing{width:72px;height:96px}
.bfxl-target.station.drawn.enhancing{width:76px;height:101px}
.bfxl-tool.drawn{z-index:1}
.bfxl-tool.ench5 img{filter:drop-shadow(0 0 2px #6fb6ff) drop-shadow(0 0 4px #6fb6ff)}
.bfxl-tool.ench8 img{filter:drop-shadow(0 0 2px #c07bff) drop-shadow(0 0 5px #c07bff)}
.bfxl-tool.ench10 img{animation:bfxl-b10 2.4s ease-in-out infinite}
.bfxl-tool.ench12 img{animation:bfxl-b12 1.4s ease-in-out infinite}
.bfxl-tool.ench15 img{animation:bfxl-b15 1.6s linear infinite}
@keyframes bfxl-b10{0%,100%{filter:drop-shadow(0 0 2px #ffa53a) drop-shadow(0 0 3px #ffa53a)}50%{filter:drop-shadow(0 0 3px #ffa53a) drop-shadow(0 0 8px #ffa53a)}}
@keyframes bfxl-b12{0%,100%{filter:drop-shadow(0 0 2px #ff5a3c) drop-shadow(0 0 4px #ffd75a)}50%{filter:drop-shadow(0 0 4px #ff5a3c) drop-shadow(0 0 10px #ffd75a)}}
@keyframes bfxl-b15{0%{filter:drop-shadow(0 0 3px #ff4d4d) drop-shadow(0 0 7px #ff4d4d)}17%{filter:drop-shadow(0 0 3px #ffb84d) drop-shadow(0 0 7px #ffb84d)}33%{filter:drop-shadow(0 0 3px #fff04d) drop-shadow(0 0 7px #fff04d)}50%{filter:drop-shadow(0 0 3px #4dff88) drop-shadow(0 0 7px #4dff88)}67%{filter:drop-shadow(0 0 3px #4dc3ff) drop-shadow(0 0 7px #4dc3ff)}83%{filter:drop-shadow(0 0 3px #b84dff) drop-shadow(0 0 7px #b84dff)}100%{filter:drop-shadow(0 0 3px #ff4d4d) drop-shadow(0 0 7px #ff4d4d)}}
.bfxl-hero{z-index:2}
.bfxl-carry{position:absolute;left:30%;top:-26%;width:40%;height:40%;filter:drop-shadow(0 2px 2px #0006)}
.bfxl-carry svg{left:0;top:0;width:100%;height:100%}
.bfxl-tool.drawn img{width:100%;height:100%;position:absolute;left:0;top:0}
.bfxl-work{position:absolute;left:25%;top:-10%;width:50%;height:50%;filter:drop-shadow(0 0 5px #fffa)}
.bfxl-work svg{left:0;top:0;width:100%;height:100%}
.bfxl-enh{position:absolute;left:0;right:0;top:-22%;text-align:center;font:700 16px sans-serif;text-shadow:0 1px 3px #000}
.bfxl-fx{position:absolute;inset:0;pointer-events:none;z-index:3}
.bfxl-fx>*{position:absolute;left:0;top:0;will-change:transform,opacity}
.bfxl-pop{white-space:nowrap;font-weight:700;text-shadow:0 1px 2px #000,0 0 3px #000;display:flex;align-items:center;gap:2px}
.bfxl-pop svg{position:static;width:22px;height:22px}
.bfxl-banner{left:0!important;right:0;top:34%!important;text-align:center;font:800 18px sans-serif;color:#ffe27a;
  text-shadow:0 0 8px #ff9d00,0 2px 3px #000}
.bfxl-big{position:absolute;left:0;top:0}
.bfxl-store{position:absolute;left:-10px;bottom:2px;width:100px;height:100px;pointer-events:none}
.bfxl-table{position:absolute;bottom:4px;width:56px;height:56px;pointer-events:none}
.bfxl-store img.cell,.bfxl-table img.cell{position:absolute;left:-4.7%;top:-4.7%;width:109.4%;height:109.4%}
.bfxl-slot{position:absolute;width:18px;height:18px;transform:translate(-50%,-100%);filter:drop-shadow(0 1px 1px #0009)}
.bfxl-slot svg{position:absolute;left:0;top:0;width:100%;height:100%}
.bfxl-slot b{position:absolute;left:50%;top:100%;transform:translateX(-50%);font:700 8.5px sans-serif;color:#fff;white-space:nowrap;text-shadow:0 0 2px #000,0 0 2px #000,0 0 1px #000}
.bfxl-target.proj{width:190px;height:127px;right:auto;left:75px;bottom:2px}
.bfxl-seal{position:absolute;left:50%;top:6px;width:44px;height:44px;margin-left:-22px;border-radius:50%;z-index:4;pointer-events:none;
  background:conic-gradient(#ffd75a var(--p,0deg),#3a2f5a55 0);box-shadow:0 0 10px #ffd75a88,inset 0 0 6px #000;animation:bfxl-seal 9s linear infinite}
.bfxl-seal i{position:absolute;inset:4px;border-radius:50%;background:radial-gradient(circle,#2a2140 55%,#4a3a70);border:1px dashed #ffd75aaa}
.bfxl-seal b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:700 10px sans-serif;color:#ffe9a0;text-shadow:0 0 4px #000}
.bfxl-seal.broken{background:conic-gradient(#ff4a3a var(--p,0deg),#3a0f0f88 0);box-shadow:0 0 12px #ff3a2a}
@keyframes bfxl-seal{to{rotate:360deg}}
.bfxl-seal b{animation:bfxl-seal 9s linear infinite reverse}
.bfxl.labroom .bfxl-seal,.bfxl.labroom .bfxl-info{display:none!important}
.bfxl-room{position:absolute;left:0;top:0;height:150px;transform-origin:0 0;pointer-events:none}
.bfxl-room svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible}
.bfxl-door{position:absolute;bottom:8px;width:130px;height:190px}
.bfxl-door.entry{left:0}
.bfxl-door.exit{right:0}
.bfxl-leaf{transform-box:fill-box;transition:transform 1.4s cubic-bezier(.5,0,.3,1)}
.bfxl-leaf.l{transform-origin:0 50%}
.bfxl-leaf.r{transform-origin:100% 50%}
.bfxl-door.open .bfxl-leaf{transform:scaleX(.12)}
.bfxl-dglow{opacity:0;transition:opacity 1.2s}
.bfxl-door.open .bfxl-dglow{opacity:1}
.bfxl-dseal{transition:opacity .6s}
.bfxl-door.open .bfxl-dseal{opacity:0}
.bfxl-dseal .ring{fill:#1a1430;stroke:#8a6cff;stroke-width:2;transition:stroke .2s;animation:bfxl-sealpulse 2.4s ease-in-out infinite}
.bfxl-dseal .r{fill:#3a2d66;transition:fill .4s}
.bfxl-dseal .r.lit{fill:#ffd75a;filter:drop-shadow(0 0 2px #ffd75a)}
.bfxl-dseal text{font:700 8.5px sans-serif;fill:#ffe9a0;text-anchor:middle}
.bfxl-dseal.red .ring{stroke:#ff4a3a;filter:drop-shadow(0 0 5px #ff3a2a)}
.bfxl-dseal.red .r.lit{fill:#ff6a4a}
@keyframes bfxl-sealpulse{50%{filter:drop-shadow(0 0 4px #8a6cff)}}
.bfxl-torch{position:absolute;top:62px;width:6px;height:16px;background:linear-gradient(#5a4a3a,#2a2018);border-radius:1px}
.bfxl-door.entry .bfxl-torch{left:-8px}
.bfxl-door.exit .bfxl-torch{right:-8px}
.bfxl-torch::before{content:"";position:absolute;left:-4px;top:-15px;width:14px;height:18px;border-radius:50% 50% 45% 45%/60% 60% 40% 40%;transform-origin:50% 100%;
  background:radial-gradient(ellipse at 50% 75%,#fff6c0,#ffb030 40%,#ff5a1a 68%,transparent 72%);animation:bfxl-flame .18s ease-in-out infinite alternate}
.bfxl-torch::after{content:"";position:absolute;left:-52px;top:-62px;width:110px;height:110px;border-radius:50%;background:radial-gradient(circle,#ffb04a50,transparent 65%);animation:bfxl-tglow 2.2s ease-in-out infinite alternate}
@keyframes bfxl-flame{from{transform:scale(1,1) skewX(-3deg)}to{transform:scale(.9,1.12) skewX(4deg)}}
@keyframes bfxl-tglow{from{opacity:.6}to{opacity:1}}
.bfxl-floor{position:absolute;left:calc(var(--sx) + 40px);top:100px;width:300px;height:80px}
.bfxl-runes text{font:700 15px serif;fill:#5e4fa8;text-anchor:middle;transition:fill .4s}
.bfxl-runes text.lit{fill:#ffe27a;filter:drop-shadow(0 0 3px #ffb300)}
.bfxl-ci{animation:bfxl-dash 8s linear infinite}
@keyframes bfxl-dash{to{stroke-dashoffset:-110}}
.bfxl-pile{position:absolute;left:calc(var(--sx) - 52px);bottom:10px;width:110px;height:80px}
.bfxl-pi{position:absolute;width:22px;height:22px;filter:drop-shadow(0 1px 1px #000a)}
.bfxl-peek{position:absolute;bottom:-17px;width:144px;height:144px;filter:brightness(.55) saturate(.8)}
.bfxl-amb{position:absolute;inset:0;pointer-events:none;z-index:5;overflow:hidden}
.bfxl-amb i{position:absolute;width:4px;height:4px;border-radius:50%;background:#bfffe9;box-shadow:0 0 6px 2px #5fffd0aa;animation:bfxl-fly 9s ease-in-out infinite alternate,bfxl-blink 2.6s ease-in-out infinite}
@keyframes bfxl-fly{to{transform:translate(var(--dx),var(--dy))}}
@keyframes bfxl-blink{0%,100%{opacity:.15}50%{opacity:.9}}
.bfxl-amb::after{content:"";position:absolute;left:-20%;right:-20%;bottom:0;height:30%;animation:bfxl-mist 14s ease-in-out infinite alternate;
  background:radial-gradient(ellipse at 30% 100%,#8fa8ff26,transparent 60%),radial-gradient(ellipse at 75% 100%,#b08fff20,transparent 55%)}
@keyframes bfxl-mist{to{transform:translateX(8%)}}
.bfxl-amb b{position:absolute;top:0;background:linear-gradient(#8a8898,#4a4858);clip-path:polygon(20% 0,85% 12%,100% 60%,70% 100%,10% 85%,0 35%)}
.bfxl-tablet{position:absolute;left:10px;top:8px;z-index:7;padding:5px 10px 6px;font:11px/1.55 sans-serif;color:#e8e2cc;pointer-events:none;
  background:linear-gradient(#4a4e62ee,#2c2f40ee);border:1px solid #7a7d94;border-radius:3px;box-shadow:inset 0 0 0 2px #1d2030,0 3px 10px #0008;text-shadow:0 1px 1px #000}
.bfxl-tablet .t{font-weight:700;color:#ffd98a;border-bottom:1px solid #ffffff22;margin-bottom:2px;padding-bottom:1px}
.bfxl-tablet span{margin-right:10px}
.bfxl-tablet span:last-child{margin-right:0}
.bfxl-target.obst{width:150px;height:100px;right:62px;bottom:4px}
.bfxl-target.source{right:150px}
.bfxl-project{position:absolute;width:150px;height:100px;right:6px;bottom:2px;pointer-events:none}
.bfxl-gate{position:absolute;width:126px;height:84px;right:-8px;bottom:4px;pointer-events:none}
.bfxl-target img.stage,.bfxl-project img.stage,.bfxl-gate img.stage{position:absolute;left:-3.125%;top:-4.6875%;width:106.25%;height:109.375%;pointer-events:none}
.bfxl-mates{position:absolute;inset:0;pointer-events:none;z-index:1}
.bfxl-crowd{position:absolute;inset:0;pointer-events:none;z-index:0}
.bfxl-crowd b{display:none}
.bfxl-mate{position:absolute;width:96px;height:96px;transform:scale(.82);transform-origin:50% 100%;filter:brightness(.92)}
.bfxl-mate>svg{position:absolute;left:0;top:0;width:100%;height:100%}
.bfxl-mate b{position:absolute;left:50%;top:-4px;transform:translateX(-50%);font:700 9px sans-serif;color:#fff;white-space:nowrap;text-shadow:0 0 2px #000,0 0 2px #000}
.bfxl-mats{position:absolute;left:4%;right:4%;display:flex;justify-content:center;gap:1px;transform:translateY(-100%);pointer-events:none;z-index:1}
.bfxl-mat{position:relative;width:19px;height:19px;filter:drop-shadow(0 1px 1px #0008)}
.bfxl-mat svg{position:absolute;left:0;top:0;width:100%;height:100%}
.bfxl-mat b{position:absolute;right:-3px;bottom:-4px;font:700 8px sans-serif;color:#fff;text-shadow:0 0 2px #000,0 0 2px #000}
.bfxl-mat.short{opacity:.55;filter:grayscale(.7)}
.bfxl-rune{position:absolute;left:8%;top:-8px;width:84%;aspect-ratio:1;border-radius:50%;border:2px solid var(--enh,#7fd0ff);box-shadow:0 0 8px var(--enh,#7fd0ff),inset 0 0 8px var(--enh,#7fd0ff);background:repeating-conic-gradient(#ffffff55 0 3deg,transparent 3deg 24deg);animation:bfxl-rune 7s linear infinite;pointer-events:none}
.st3 .bfxl-rune,.st4 .bfxl-rune{animation-duration:4s;border-width:3px}
.st5 .bfxl-rune{animation:bfxl-rune 3s linear infinite,bfxl-hue 2s linear infinite;border-width:3px}
.st5 .bfxl-orbit{filter:hue-rotate(0);animation-name:bfxl-orbit;animation-iteration-count:infinite}
.st5 .bfxl-orbit i{animation:bfxl-hue 1.5s linear infinite}
@keyframes bfxl-hue{to{filter:hue-rotate(360deg)}}
@keyframes bfxl-rune{from{transform:scaleY(.3) rotate(0)}to{transform:scaleY(.3) rotate(360deg)}}
.bfxl-orbit{position:absolute;left:50%;top:9%;width:0;height:0;animation:bfxl-orbit 2.4s linear infinite;pointer-events:none}
.bfxl-orbit i{position:absolute;width:5px;height:5px;margin:-2.5px;border-radius:50%;background:#fff;box-shadow:0 0 6px var(--enh,#7fd0ff),0 0 3px #fff}
@keyframes bfxl-orbit{from{transform:scaleY(.4) rotate(0)}to{transform:scaleY(.4) rotate(360deg)}}
.bfxl-beam{height:6px;transform-origin:0 50%;border-radius:3px;background:linear-gradient(90deg,#bfe8ff00,#bfe8ff 20%,#fff 60%,#7fd0ff);box-shadow:0 0 8px #7fd0ff}
.bfxl-fu{width:44px;height:44px;background:radial-gradient(circle,#ff4a3a,#c8141c);border:2px solid #ffd75a;border-radius:4px;box-shadow:0 0 14px #ff3b30,0 0 4px #ffd75a;display:flex;align-items:center;justify-content:center}
.bfxl-fu span{transform:rotate(-45deg);font:900 28px serif;color:#ffd75a;text-shadow:0 1px 2px #6a0000}
.bfxl-banner.bless{color:#ffd75a;text-shadow:0 0 10px #ff3b30,0 0 4px #ff8a1a,0 2px 3px #000}
.bfxl-num{font:900 24px sans-serif;width:60px;text-align:center}
.bfxl-shield{width:52px;height:52px;border-radius:50%;border:2px solid #9fe0ff;background:radial-gradient(circle,#7fd0ff22 40%,#7fd0ff66 75%,transparent);box-shadow:0 0 12px #7fd0ff}
.bfxl-wave{width:16px;height:16px;border-radius:50%;border:2px solid #9fe0ff;box-shadow:0 0 6px #7fd0ff,inset 0 0 4px #7fd0ff}
.bfxl-big svg{position:static!important;width:100%;height:100%}
.bfxl-meteor{width:16px;height:16px;border-radius:50%;background:radial-gradient(circle,#fff6c0 0%,#ffb030 45%,#ff5a1a 75%);box-shadow:0 0 10px #ff7a1a,0 0 22px #ff4a00}
.bfxl-meteor::after{content:"";position:absolute;left:14px;top:4px;width:60px;height:8px;border-radius:4px;background:linear-gradient(90deg,#ffb030cc,#ff5a1a55,transparent)}
.bfxl-flash{width:120px;height:120px;border-radius:50%;background:radial-gradient(circle,#fff 0%,#ffe0a0 35%,transparent 70%)}
.bfxl-ring{width:80px;height:24px;border-radius:50%;border:3px solid #ffd9a0;box-shadow:0 0 8px #ffb070}
.bfxl-dim{inset:0!important;background:#000}
.bfxl-pillar{top:0!important;width:44px;height:150px;transform-origin:50% 0;background:linear-gradient(90deg,transparent,#fff8d0cc 30%,#fff 50%,#fff8d0cc 70%,transparent);filter:blur(1px)}
.bfxl-rays{width:120px;height:120px;border-radius:50%;background:repeating-conic-gradient(#fff3a080 0 10deg,transparent 10deg 30deg);-webkit-mask:radial-gradient(circle,#000 20%,transparent 70%);mask:radial-gradient(circle,#000 20%,transparent 70%)}
.bfxl-circle{border-radius:50%;border:3px double #ff3d6e;box-shadow:0 0 12px #ff3d6e,inset 0 0 12px #ff3d6e;background:repeating-conic-gradient(#ffd75a55 0 4deg,transparent 4deg 30deg)}
.bfxl-circle.inner{border:2px dashed #ffd75a;box-shadow:0 0 8px #ffd75a;background:none}
.bfxl-banner.rainbow{background:linear-gradient(90deg,#ff5f5f,#ffd75a,#6fff8f,#5fc8ff,#c77dff,#ff5f5f);-webkit-background-clip:text;background-clip:text;color:transparent!important;text-shadow:none;filter:drop-shadow(0 0 4px #fff) drop-shadow(0 2px 2px #000)}
.bfxl-banner.sage{color:#ff6b8b;text-shadow:0 0 10px #ff2d55,0 0 4px #ffd75a,0 2px 3px #000}
.bfxl-ico{display:none;width:46px;height:46px;border-radius:50%;cursor:pointer;position:relative;box-shadow:0 3px 10px #0008}
.bfxl-ico svg{position:absolute;left:7px;top:7px;width:32px;height:32px;border-radius:50%;background:#1b2033}
.bfxl.icon{width:46px;border-radius:50%;background:none;box-shadow:none;overflow:visible}
.bfxl.icon .bfxl-head,.bfxl.icon .bfxl-view,.bfxl.icon .bfxl-bar,.bfxl.icon .bfxl-lab{display:none}
.bfxl.icon .bfxl-ico{display:block}
.bfxl-lab{background:#20263c;padding:6px 8px;display:flex;flex-wrap:wrap;gap:4px;align-items:center;font-size:11px}
.bfxl-lab select{background:#141828;color:#ddd;border:1px solid #445;border-radius:3px;font-size:11px;max-width:120px}
.bfxl-lab button{background:#33406a;color:#eef;border:0;border-radius:3px;padding:2px 6px;font-size:11px;cursor:pointer}
.bfxl-lab button:hover{background:#4a5c96}
.bfxl-lab b{width:100%;font-size:11px;opacity:.7}
.bfxl-town{position:absolute;left:0;top:0;width:340px;height:150px;overflow:hidden;transform-origin:0 0;z-index:6;opacity:0;visibility:hidden;
  transition:opacity .35s,visibility 0s .35s;touch-action:pan-y;cursor:grab;user-select:none;background:linear-gradient(#8fd0ff 0%,#d8f0ff 66%,#9ccf7a 66%)}
.bfxl-town.drag{cursor:grabbing}
.bfxl-out{display:none}
.bfxl.canout .bfxl-out{display:inline}
.bfxl.min .bfxl-out,.bfxl.docked .bfxl-out{display:none!important}
.bfxl-pan{position:absolute;top:0;bottom:0;width:26px;z-index:6;display:flex;align-items:center;justify-content:center;font:700 22px sans-serif;color:#fff;
  text-shadow:0 1px 3px #000;opacity:0;pointer-events:none;transition:opacity .2s;touch-action:none}
.bfxl-pan.l{left:0;background:linear-gradient(90deg,#0004,#0000)}
.bfxl-pan.r{right:0;background:linear-gradient(270deg,#0004,#0000)}
.bfxl-pan.on{opacity:.55;pointer-events:auto;cursor:pointer}
.bfxl-pan.on:hover{opacity:.9}
.bfxl-find{position:absolute;top:6px;z-index:7;display:none;align-items:center;gap:1px;padding:1px 4px;border-radius:9px;background:#262d47d8;color:#fff;
  font:700 11px sans-serif;cursor:pointer;box-shadow:0 1px 3px #0008}
.bfxl-find.on{display:flex}
.bfxl-find svg{width:16px;height:16px}
.bfxl-find.l{left:28px}
.bfxl-find.r{right:28px}
.bfxl-tring{position:absolute;bottom:26px;width:18px;height:18px;margin-left:-9px;border-radius:50%;z-index:2;display:none;
  -webkit-mask:radial-gradient(circle,transparent 5px,#000 5.5px);mask:radial-gradient(circle,transparent 5px,#000 5.5px);box-shadow:0 0 0 1px #0006}
.bfxl-tring.on{display:block}
.bfxl.intown .bfxl-town{opacity:1;visibility:visible;transition:opacity .35s}
.bfxl.docked .bfxl-town{display:none}
.bfxl-strip{position:absolute;left:0;top:0;height:150px;will-change:transform}
.bfxl-street{position:absolute;left:0;right:0;bottom:0;height:50px;background:linear-gradient(#7fb35e 0 5px,#b8a383 5px,#a48d6c)}
.bfxl-bld{position:absolute;bottom:34px;width:70px;height:72px;transform:translateX(-50%);transform-origin:50% 100%}
.bfxl-bld.drawn{width:80px;height:104px;bottom:22px}
.bfxl-bld.drawn.deco{width:62px;height:80px;bottom:24px}
.bfxl-bld>img{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none}
.bfxl-bld:not(.drawn)::before{content:"";position:absolute;left:4px;right:4px;bottom:0;height:62%;background:#d9c3a0;border-radius:2px;box-shadow:inset 0 -6px 0 #0002}
.bfxl-bld:not(.drawn)::after{content:"";position:absolute;left:-2px;right:-2px;top:0;height:42%;background:var(--roof,#b5523b);clip-path:polygon(50% 0,100% 100%,0 100%)}
.bfxl-bld:not(.drawn)>svg{position:absolute;left:30%;bottom:16%;width:40%;height:40%;z-index:1}
.bfxl-sign{position:absolute;left:58%;bottom:30%;width:26%;aspect-ratio:1;background:#f4e6c4;border:2px solid #7a5530;border-radius:3px;z-index:1}
.bfxl-sign svg{position:absolute;left:8%;top:8%;width:84%;height:84%}
.bfxl-lv{position:absolute;left:50%;top:6%;transform:translateX(-50%);padding:0 4px;border-radius:6px;background:#2b2140d0;font:700 8.5px sans-serif;color:#ffe9a0;white-space:nowrap;z-index:1}
.bfxl-bld.lv4 .bfxl-lv{background:#5a3a10e0;box-shadow:0 0 4px #ffd75a}
.bfxl-bld.lv7>img{filter:drop-shadow(0 0 2px #ffd75a) drop-shadow(0 0 5px #ffb74a88)}
.bfxl-bld.here>img{filter:brightness(1.12) drop-shadow(0 0 4px #fffa)}
.bfxl-thero{position:absolute;bottom:2px;width:96px;height:96px;margin-left:-48px;z-index:3}
.bfxl-thero>div{position:absolute;inset:0;transform-origin:50% 100%}
.bfxl-thero svg{position:absolute;left:0;top:0;width:100%;height:100%}
.bfxl-tvis{position:absolute;left:0;bottom:6px;width:96px;height:96px;margin-left:-48px;z-index:2;pointer-events:none}
.bfxl-tvis>div{position:absolute;inset:0;transform-origin:50% 100%;transform:scale(.55)}
.bfxl-tvis.l>div{transform:scale(-.55,.55)}
.bfxl-tvis.go{will-change:transform}
.bfxl-tvis svg{position:absolute;left:0;top:0;width:100%;height:100%}
.bfxl-tvis b{position:absolute;left:50%;top:30px;transform:translateX(-50%);padding:0 3px;border-radius:4px;background:#0007;font:600 8px sans-serif;color:#eef;white-space:nowrap}
.bfxl-tfx{position:absolute;inset:0;pointer-events:none;z-index:4}
.bfxl-tfx>*{position:absolute;left:0;top:0;font:700 12px sans-serif;color:#fff;text-shadow:0 1px 2px #000;white-space:nowrap}
.bfxl-tfx svg{width:20px;height:20px}
.bfxl-tfx span{display:flex;align-items:center;gap:1px}
.bfxl-bar{position:relative;height:14px;background:#11141f}
.bfxl-tbar{position:relative;height:13px;background:#1c1710}
.bfxl-tbar i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#c98a00,#ffd75a)}
.bfxl-tbar span{position:absolute;inset:0;text-align:center;font-size:10px;line-height:13px;text-shadow:0 1px 1px #000,0 0 2px #000}
.bfxl.min .bfxl-tbar,.bfxl.icon .bfxl-tbar{display:none!important}
.bfxl-info{padding:3px 8px 4px;background:#171b2b;font-size:10.5px;line-height:1.5;color:#c8d0e8}
.bfxl-info div{display:flex;flex-wrap:wrap;column-gap:9px}
.bfxl-info span{white-space:nowrap}
.bfxl.min .bfxl-info,.bfxl.icon .bfxl-info{display:none!important}
.bfxl-bar i{position:absolute;left:0;top:0;bottom:0;background:linear-gradient(90deg,#4f8cff,#7fd0ff)}
.bfxl-bar span{position:absolute;inset:0;text-align:center;font-size:10px;line-height:14px;text-shadow:0 1px 1px #000}
`
      document.head.appendChild(st)
    }
    function build() {
      injectCss()
      el = document.createElement("div")
      el.className = "bfxl"
      el.innerHTML = `<div class="bfxl-head"><span class="bfxl-name"></span><span class="bfxl-count"></span><button class="bfxl-out"></button><button class="bfxl-info-btn" title="${L("加成信息", "Bonuses")}">ⓘ</button><button class="bfxl-size" title="${L("大小", "Size")}">⤢</button><button class="bfxl-min" title="${L("折叠", "Collapse")}">–</button><button class="bfxl-x" title="${L("关闭（菜单里可重新打开）", "Close (reopen from the menu)")}">×</button></div><div class="bfxl-view"><div class="bfxl-scene"><div class="bfxl-store"></div><div class="bfxl-table"></div><div class="bfxl-target"></div><div class="bfxl-hero"></div><div class="bfxl-fx"></div></div><div class="bfxl-town"><div class="bfxl-strip"></div><div class="bfxl-pan l">‹</div><div class="bfxl-pan r">›</div><div class="bfxl-find"></div></div></div><div class="bfxl-bar"><i></i><span></span></div><div class="bfxl-tbar"><i></i><span></span></div><div class="bfxl-info"></div><div class="bfxl-ico"></div>`
      document.body.appendChild(el)
      const $ = s => el.querySelector(s)
      $(".bfxl-x").onclick = () => {
        cfg.lifeIcon = true
        saveCfg()
        ensure()
      }
      $(".bfxl-ico").addEventListener("pointerdown", e => {
        const r = el.getBoundingClientRect()
        const dx = e.clientX - r.left
        const dy = e.clientY - r.top
        let moved = false
        const move = ev => {
          if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return
          moved = true
          cfg.lifePos = [ev.clientX - dx, ev.clientY - dy]
          place()
        }
        const up = ev => {
          removeEventListener("pointermove", move)
          removeEventListener("pointerup", up)
          removeEventListener("pointercancel", up)
          if (!moved && ev.type === "pointerup") cfg.lifeIcon = false
          saveCfg()
          ensure()
        }
        addEventListener("pointermove", move)
        addEventListener("pointerup", up)
        addEventListener("pointercancel", up)
        e.preventDefault()
      })
      $(".bfxl-out").onclick = () => {
        town.out = !town.out
        town.free = false
        town.snap = true
        const was = inTown()
        ensure()
        if (was && !inTown()) walkIn()
      }
      townInput()
      $(".bfxl-info-btn").onclick = () => {
        cfg.lifeInfo = !cfg.lifeInfo
        saveCfg()
        showInfo()
        place()
      }
      $(".bfxl-min").onclick = () => {
        cfg.lifeMin = !cfg.lifeMin
        saveCfg()
        ensure()
      }
      $(".bfxl-size").onclick = () => {
        const k = widthKey()
        const sizes = narrow() ? [0.45, 0.62, 0.8, 1] : [0.15, 0.2, 0.3, 0.4, 0.5]
        cfg[k] = sizes.find(v => v > (cfg[k] || DEFAULTS[k]) + 0.001) || sizes[0]
        saveCfg()
        place()
      }
      const grip = document.createElement("div")
      grip.className = "bfxl-grip"
      el.appendChild(grip)
      grip.addEventListener("pointerdown", e => {
        const left = el.getBoundingClientRect().left
        const [lo, hi] = widthRange()
        const move = ev => {
          cfg[widthKey()] = Math.max(lo, Math.min(hi, (ev.clientX - left) / innerWidth))
          place()
        }
        const up = () => {
          removeEventListener("pointermove", move)
          removeEventListener("pointerup", up)
          removeEventListener("pointercancel", up)
          saveCfg()
        }
        addEventListener("pointermove", move)
        addEventListener("pointerup", up)
        addEventListener("pointercancel", up)
        e.preventDefault()
        e.stopPropagation()
      })
      $(".bfxl-head").addEventListener("pointerdown", e => {
        if (e.target.closest("button") || docked) return
        const r = el.getBoundingClientRect()
        const dx = e.clientX - r.left
        const dy = e.clientY - r.top
        let moved = false
        const move = ev => {
          if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return
          moved = true
          cfg.lifePos = [ev.clientX - dx, ev.clientY - dy]
          place()
        }
        const up = ev => {
          removeEventListener("pointermove", move)
          removeEventListener("pointerup", up)
          removeEventListener("pointercancel", up)
          if (!moved && ev.type === "pointerup") {
            if (performance.now() - lastTap < 400) {
              cfg.lifePos = null
              place()
              lastTap = 0
            } else lastTap = performance.now()
          }
          saveCfg()
        }
        addEventListener("pointermove", move)
        addEventListener("pointerup", up)
        addEventListener("pointercancel", up)
        e.preventDefault()
      })
      addEventListener("resize", place)
    }
    function navRight() {
      let e = document.querySelector('[class*="NavigationBar_"]')
      let right = 0
      while (e && e !== document.body) {
        const r = e.getBoundingClientRect()
        if (r.width > 0 && r.width < 420 && r.height > innerHeight * 0.5) right = r.right
        e = e.parentElement
      }
      return right
    }
    function chatTop() {
      let best = null
      for (const e of document.querySelectorAll('[class*="Chat"],[class*="chat"]')) {
        const r = e.getBoundingClientRect()
        if (r.width < 200 || r.height < 80 || r.top < innerHeight * 0.3) continue
        if (!best || r.width * r.height > best.width * best.height) best = r
      }
      return best ? best.top : 0
    }
    function defaultPos(w, h) {
      if (narrow()) {
        const hd = document.querySelector('[class*="Header_header"]') || document.querySelector('[class*="Header_"]')
        const b = hd ? hd.getBoundingClientRect().bottom : 0
        return [innerWidth - w - 4, (b > 0 && b < innerHeight * 0.4 ? b : 0) + 4]
      }
      const left = navRight()
      const top = chatTop()
      return [left ? left + 8 : innerWidth - w - 16, (top || innerHeight - 8) - h - 8]
    }
    const narrow = () => Math.min(innerWidth, screen.width || innerWidth) < 700
    const widthKey = () => (narrow() ? "lifeWm" : "lifeW")
    const widthRange = () => (narrow() ? [0.35, 1] : [0.12, 0.5])
    const winScale = () => {
      const [lo, hi] = widthRange()
      const k = widthKey()
      return Math.min(innerWidth - 8, Math.min(hi, Math.max(lo, cfg[k] || DEFAULTS[k])) * innerWidth) / 340
    }
    let curScale = 1 // the picture's scale as last placed (for measuring in it)
    let lastTap = 0 // last still tap on the title bar (double tap = back to the default spot)
    function place() {
      if (!el) return
      const scene = el.querySelector(".bfxl-scene")
      if (docked) {
        const view = el.querySelector(".bfxl-view")
        const bars = [...el.children].reduce((h, c) => h + (c === view ? 0 : c.offsetHeight), 0)
        const W = docked.clientWidth
        const H = trial?.from === "guild" ? cfg.guildH : cfg.liveH
        const s = (curScale = Math.max(0.5, (unitSize(W, H, 1) * 0.75 * cfg.scale) / 96))
        docked.style.minHeight = Math.ceil(H + bars) + "px"
        const Hv = Math.max(H, docked.clientHeight - bars)
        view.style.height = Hv + "px"
        const sceneL = Math.max(0, (W - 340 * s) / 2)
        const ground = Math.min(Hv * 0.84, Hv - 34)
        scene.style.transform = `scale(${s})`
        scene.style.marginLeft = sceneL + "px"
        scene.style.marginTop = Math.max(0, ground - 140 * s) + "px"
        roomGeo = { W, ground, s, sceneL }
        const room = roomEl()
        if (room) {
          const rw = Math.min(620, W / s)
          const rl = Math.max(0, Math.min(W - rw * s, sceneL - 140 * s))
          Object.assign(room.style, { left: rl + "px", top: Math.max(0, ground - 140 * s) + "px", width: rw + "px", transform: `scale(${s})` })
          room.style.setProperty("--sx", (sceneL - rl) / s + "px")
        }
        return
      }
      scene.style.marginLeft = scene.style.marginTop = ""
      const s = (curScale = winScale())
      el.style.width = cfg.lifeIcon ? "" : 340 * s + "px"
      el.querySelector(".bfxl-view").style.height = 150 * s + "px"
      scene.style.transform = el.querySelector(".bfxl-town").style.transform = `scale(${s})`
      const w = cfg.lifeIcon ? 46 : 340 * s
      const h = el.offsetHeight
      const [x, y] = cfg.lifePos || defaultPos(w, h)
      el.style.left = Math.max(0, Math.min(innerWidth - w, x)) + "px"
      el.style.top = Math.max(0, Math.min(innerHeight - Math.min(h, 40), y)) + "px"
    }
    let docked = null
    let trialBtn = null
    function trialHost(t) {
      const panel = document.querySelector(t?.from === "guild" ? '[class*="GuildPanel_inProgressTab"]' : '[class*="LabyrinthPanel_roomTab"]')
      return t && panel?.offsetParent && !panel.querySelector('[class*="BattlePanel_battleArea"]') ? panel : null
    }
    function dock(host) {
      if (host !== docked || (host && el.parentElement !== host)) {
        if (docked) docked.style.minHeight = ""
        trialBtn?.remove()
        trialBtn = null
        docked = host
        el.classList.toggle("docked", !!host)
        Object.assign(el.style, { left: "", top: "", width: "" })
        if (host) {
          if (getComputedStyle(host).position === "static") host.style.position = "relative"
          host.style.minHeight = "330px"
          host.appendChild(el)
        } else document.body.appendChild(el)
        layoutDirty = true
      }
      if (!host) return
      Stage.injectCss() // the corner button's style
      if (!trialBtn?.isConnected) {
        trialBtn = document.createElement("button")
        trialBtn.className = "bfx-toggle"
        trialBtn.addEventListener("click", e => {
          e.stopPropagation()
          cfg.trialOverlay = !cfg.trialOverlay
          saveCfg()
          ensure()
        })
        host.appendChild(trialBtn)
      }
      trialBtn.textContent = cfg.trialOverlay ? L("切换到原版", "Original view") : L("切换到动画", "Animated view")
    }
    function ensure() {
      const pick = pickTrial()
      if (pick !== trial) {
        trial = pick
        sceneKey = ""
        if (pick) {
          cur = pick.cur
          enhLevel = pick.data.currentEnhLevel || 0
          measured = (pick.data.actionTimeMs || 0) / 1000
          cycleAt = performance.now()
          lastDone = null
        } else {
          cur = null
          return setQueue(queue)
        }
      }
      const host = trial ? trialHost(trial) : null
      let shown = trial ? !!host : true
      const want = cfg.life && document.body && shown && (isLife(cur) || (!trial && cfg.lifeTown))
      if (el && !want && docked) dock(null)
      if (!want) {
        if (el) el.style.display = "none"
        cancelAnimationFrame(raf)
        raf = 0
        return
      }
      if (!el) build()
      dock(host)
      el.style.display = host && !cfg.trialOverlay ? "none" : ""
      el.classList.toggle("min", !!cfg.lifeMin && !docked)
      el.classList.toggle("icon", !!cfg.lifeIcon && !docked)
      if (cfg.lifeMin || cfg.lifeIcon) layoutDirty = true
      townSync()
      if (isLife(cur) && !town.trip) setScene()
      else setTownHead()
      showInfo()
      fillStore()
      showTrialBar()
      place()
      if (!raf && !cfg.lifeMin) raf = requestAnimationFrame(frame)
    }
    function makeTool(id, lv) {
      const node = document.createElement("div")
      node.className = "bfxl-tool"
      const geo = id && Assets.get("life")?.tool_geo?.[id]
      if (!art("tool", id) || !geo) {
        if (id) node.appendChild(svgUse("items", id))
        return { node, held: null }
      }
      const kind = id.split("_").pop()
      const [gx, gy, , reach] = geo
      const w = (TOOL_REACH[kind] || 44) / reach
      const h = w * TOOL_FRAME
      node.classList.add("drawn")
      Object.assign(node.style, { left: HAND[0] - gx * w + "px", top: HAND[1] - gy * h + "px", width: w + "px", height: h + "px", transformOrigin: `${gx * 100}% ${gy * 100}%` })
      node.appendChild(img("tool/" + id))
      const tier = [15, 12, 10, 8, 5].find(n => lv >= n)
      if (tier) node.classList.add("ench" + tier)
      return { node, held: { kind, geo } }
    }
    let tstage = null // { stages: [img], shown, project }
    let members = [] // guild trial: [{ el, ang, kind, slot: { x, bottom, k, flip }, act: { t0, ok } | null }]
    function stageImgs(box, path) {
      return [1, 2, 3, 4].map(k => {
        const im = img(`${path}_${k}`, "stage")
        im.style.visibility = k === 1 ? "visible" : "hidden"
        box.appendChild(im)
        return im
      })
    }
    function buildTrialScene(skill, id, target) {
      if (trial.from !== "guild" || !art("project", skill + "_1")) return false
      tstage = { shown: -1 }
      target.classList.add("proj")
      tstage.stages = stageImgs(target, `project/${skill}`)
      tstage.project = target
      trialStage(false)
      return true
    }
    const trialProgress = d => (d.targetLevel !== null && d.targetLevel !== undefined ? (d.currentEnhLevel || 0) / (d.targetLevel || 1) : d.targetWorkValue ? (d.currentWorkValue || 0) / d.targetWorkValue : d.currentProgress || 0)
    function trialStage(show) {
      showSeal()
      if (!tstage || !trial) return
      const p = trialProgress(trial.data)
      const k = p >= 1 ? 3 : p >= 2 / 3 ? 2 : p >= 1 / 3 ? 1 : 0
      if (k === tstage.shown || (k === 3 && show)) return
      const was = tstage.shown
      tstage.shown = k
      tstage.stages.forEach((im, i) => (im.style.visibility = i === k ? "visible" : "hidden"))
      if (show && was >= 0 && k > was) {
        const box = tstage.project
        box.animate([{ filter: "brightness(2.2)", transform: "scale(1.06)" }, { filter: "none", transform: "none" }], { duration: 600, easing: "ease-out" })
        const [x, y] = boxAt(box)
        burst(trial.skill, x, y, 14, true)
        banner(L(`阶段 ${k + 1} / 4`, `Stage ${k + 1} / 4`), "#ffd75a")
      }
    }
    function boxAt(e) {
      const s = el.querySelector(".bfxl-scene").getBoundingClientRect()
      const r = e.getBoundingClientRect()
      return [(r.left - s.left + r.width / 2) / curScale, (r.top - s.top + r.height / 2) / curScale]
    }
    function produceArc(x0, y0) {
      if (!tstage) return
      const [x1, y1] = boxAt(tstage.project)
      const item = trial.skill === "milking" ? "milk" : trial.skill === "foraging" ? gameData()?.actions[cur.actionHrid]?.drops?.[0]?.[0] || "apple" : null
      if (!item) return
      for (let i = 0; i < 2; i++) {
        const p = fxEl("bfxl-big", "width:16px;height:16px")
        p.appendChild(svgUse("items", item))
        p.animate(
          [{ transform: `translate(${x0 - 8}px,${y0 - 20}px) scale(.6)`, opacity: 0 }, { transform: `translate(${(x0 + x1) / 2 - 8}px,${Math.min(y0, y1) - 50}px) scale(1)`, opacity: 1, offset: 0.5 }, { transform: `translate(${x1 - 8}px,${y1 - 10}px) scale(.5)`, opacity: 0 }],
          { duration: 750, delay: i * 120, easing: "ease-in-out", fill: "backwards" },
        ).onfinish = gone(p)
      }
    }
    const RUNES = "ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃ"
    const PEEKERS = ["rat", "myconid", "slimy", "zombie", "abyssal_imp", "dusk_revenant", "eye", "mimic", "jungle_sprite", "vampire", "skunk", "snake"]
    const PILE = [7, 6, 5, 4, 3, 2, 1].flatMap((n, row) => Array.from({ length: n }, (_, j) => [55 + (j - (n - 1) / 2) * 15 + (((row * 7 + j * 5) % 5) - 2), row * 10]))
    let roomGeo = null // { W, ground, s, sceneL }: the view as last placed, in view pixels
    let nextPeek = 0
    const roomEl = () => el?.querySelector(".bfxl-room")
    function doorSvg(exit) {
      const leaf = l =>
        `<g class="bfxl-leaf ${l ? "l" : "r"}"><path d="${l ? "M25 190V70A40 40 0 0 1 65 30V190Z" : "M105 190V70A40 40 0 0 0 65 30V190Z"}" fill="url(#bfxl-wood)" stroke="#24160c" stroke-width="1.2"/>` +
        `<path d="${l ? "M38 46V190M51 34V190" : "M79 34V190M92 46V190"}" stroke="#2a1a0e" stroke-width="1"/>` +
        `<rect x="${l ? 25 : 65}" y="96" width="40" height="5" fill="#2c2c34"/><rect x="${l ? 25 : 65}" y="152" width="40" height="5" fill="#2c2c34"/>` +
        `<circle cx="${l ? 31 : 99}" cy="98.5" r="1.6" fill="#8a8a90"/><circle cx="${l ? 31 : 99}" cy="154.5" r="1.6" fill="#8a8a90"/>` +
        `<circle cx="${l ? 58 : 72}" cy="134" r="3.5" fill="none" stroke="#8a8a90" stroke-width="1.4"/></g>`
      const seal = exit
        ? `<g class="bfxl-dseal"><circle class="ring" cx="65" cy="118" r="15"/>` +
          Array.from({ length: 8 }, (_, k) => `<circle class="r" cx="${(65 + 21 * Math.cos(((k * 45 - 90) * Math.PI) / 180)).toFixed(1)}" cy="${(118 + 21 * Math.sin(((k * 45 - 90) * Math.PI) / 180)).toFixed(1)}" r="2.6"/>`).join("") +
          `<text x="65" y="121.5"></text></g>`
        : ""
      return (
        `<svg viewBox="0 0 130 190"><defs><linearGradient id="bfxl-stone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#666c88"/><stop offset="1" stop-color="#30344a"/></linearGradient>` +
        `<linearGradient id="bfxl-wood" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#5b3b22"/><stop offset=".5" stop-color="#6e4a2c"/><stop offset="1" stop-color="#4a2f1a"/></linearGradient>` +
        `<radialGradient id="bfxl-gold" cx=".5" cy=".7" r=".7"><stop offset="0" stop-color="#fff6c8"/><stop offset=".45" stop-color="#ffd75a"/><stop offset="1" stop-color="#b8741a"/></radialGradient>` +
        `<radialGradient id="bfxl-mist" cx=".5" cy="1" r=".9"><stop offset="0" stop-color="#3a4a8a"/><stop offset=".6" stop-color="#121633"/><stop offset="1" stop-color="#05060c"/></radialGradient></defs>` +
        `<path d="M25 190V70A40 40 0 0 1 105 70V190Z" fill="${exit ? "#120d08" : "url(#bfxl-mist)"}"/>` +
        (exit ? `<path class="bfxl-dglow" d="M25 190V70A40 40 0 0 1 105 70V190Z" fill="url(#bfxl-gold)"/>` : "") +
        leaf(true) +
        leaf(false) +
        seal +
        `<path d="M4 190V70A61 61 0 0 1 126 70V190H105V70A40 40 0 0 0 25 70V190Z" fill="url(#bfxl-stone)" stroke="#171a26" stroke-width="1.5"/>` +
        `<path d="M4 100H25M4 130H25M4 160H25M105 100H126M105 130H126M105 160H126M10 40L29 52M120 40L101 52M40 13L48 33M90 13L82 33" stroke="#1c2030" stroke-width="1.2"/>` +
        `<path d="M57 7H73L70 31H60Z" fill="#6a7090" stroke="#171a26"/><rect x="-4" y="184" width="138" height="6" rx="1" fill="#3a3e52"/></svg>`
      )
    }
    function floorSvg() {
      const runes = [...RUNES].map((r, i) => {
        const a = ((90 + i * 30) * Math.PI) / 180
        return `<text x="${(150 + 132 * Math.cos(a)).toFixed(1)}" y="${(45.5 + 31 * Math.sin(a)).toFixed(1)}">${r}</text>`
      })
      return (
        `<svg viewBox="0 0 300 80"><defs><radialGradient id="bfxl-cglow"><stop offset="0" stop-color="#ffd75a" stop-opacity=".5"/><stop offset="1" stop-color="#ffd75a" stop-opacity="0"/></radialGradient></defs>` +
        `<ellipse class="bfxl-cg" cx="150" cy="40" rx="150" ry="40" fill="url(#bfxl-cglow)"/>` +
        `<ellipse cx="150" cy="40" rx="144" ry="36" fill="none" stroke="#6d5fb0" stroke-opacity=".7" stroke-width="2"/>` +
        `<path class="bfxl-cp" d="M150 76A144 36 0 1 1 150 4A144 36 0 1 1 150 76" fill="none" stroke="#ffd75a" stroke-width="3" pathLength="100" stroke-dasharray="0 100" style="filter:drop-shadow(0 0 3px #ffb300)"/>` +
        `<ellipse class="bfxl-ci" cx="150" cy="40" rx="118" ry="27" fill="none" stroke="#9f8cff" stroke-opacity=".8" stroke-width="1.2" stroke-dasharray="6 5"/>` +
        `<ellipse cx="150" cy="40" rx="70" ry="16" fill="none" stroke="#9f8cff" stroke-opacity=".45"/><g class="bfxl-runes">${runes.join("")}</g></svg>`
      )
    }
    function roomItem() {
      const sk = trial.skill
      if (SKILL[sk][2] !== "gather") return sk + "_essence"
      return sk === "milking" ? "milk" : gameData()?.actions[cur.actionHrid]?.drops?.[0]?.[0] || sk + "_essence"
    }
    const roomPileN = d => (d.targetLevel !== null && d.targetLevel !== undefined ? 0 : Math.round((d.currentWorkValue || 0) / (d.progressPerAction || 1)))
    function showRoom() {
      const want = !!el && trial?.from === "lab" && !!docked
      let room = roomEl()
      if (!want || room?.dataset.key !== trial.key) {
        room?.remove()
        el?.querySelectorAll(".bfxl-amb,.bfxl-tablet").forEach(e => e.remove())
        room = null
      }
      el?.classList.toggle("labroom", want)
      if (!want) return
      const view = el.querySelector(".bfxl-view")
      if (!room) {
        room = document.createElement("div")
        room.className = "bfxl-room"
        room.dataset.key = trial.key
        room.innerHTML = `<div class="bfxl-door entry open">${doorSvg(false)}<i class="bfxl-torch"></i></div><div class="bfxl-door exit">${doorSvg(true)}<i class="bfxl-torch"></i></div><div class="bfxl-floor">${floorSvg()}</div><div class="bfxl-pile"></div>`
        view.insertBefore(room, view.firstChild)
        const r = (a, b) => a + Math.random() * (b - a)
        const amb = document.createElement("div")
        amb.className = "bfxl-amb"
        amb.innerHTML = Array.from({ length: 16 }, () => `<i style="left:${r(3, 95)}%;top:${r(12, 80)}%;--dx:${r(-60, 60)}px;--dy:${r(-40, 30)}px;animation-duration:${r(6, 13)}s,${r(1.8, 3.6)}s;animation-delay:-${r(0, 12)}s,-${r(0, 3)}s"></i>`).join("")
        view.appendChild(amb)
        const tab = document.createElement("div")
        tab.className = "bfxl-tablet"
        view.appendChild(tab)
        nextPeek = performance.now() + r(5000, 12000)
        layoutDirty = true
      }
      const d = trial.data
      const enh = d.targetLevel !== null && d.targetLevel !== undefined
      const p = Math.max(0, Math.min(1, trialProgress(d)))
      const lit = Math.floor(p * 12 + 1e-6)
      room.querySelectorAll(".bfxl-runes text").forEach((t, i) => t.classList.toggle("lit", i < lit))
      room.querySelector(".bfxl-cp").setAttribute("stroke-dasharray", `${p * 100} 100`)
      room.querySelector(".bfxl-cg").style.opacity = 0.2 + p * 0.8
      const seal = room.querySelector(".bfxl-dseal")
      seal.querySelectorAll(".r").forEach((c, i) => c.classList.toggle("lit", i < Math.floor(p * 8 + 1e-6)))
      seal.querySelector("text").textContent = enh ? `+${d.currentEnhLevel || 0}/${d.targetLevel}` : Math.floor(p * 100) + "%"
      pileSet(roomPileN(d), false)
      const floor = labyrinth?.currentFloor
      const rm = labRoom()
      const head = `${floor ? L(`迷宫 第 ${floor} 层`, `Labyrinth floor ${floor}`) : L("迷宫", "Labyrinth")} · ${L(...(SKILL[trial.skill] || [trial.skill, trial.skill]).slice(0, 2))}${rm?.recommendedLevel ? " Lv." + rm.recommendedLevel : ""}`
      const html = `<div class="t">${head}</div>` + trialLines().map(l => `<div>${l.map(x => `<span>${x}</span>`).join("")}</div>`).join("")
      const tab = view.querySelector(".bfxl-tablet")
      if (tab.innerHTML !== html) tab.innerHTML = html
    }
    function pileSet(n, fly) {
      const pile = roomEl()?.querySelector(".bfxl-pile")
      if (!pile) return
      const item = roomItem()
      if (pile.dataset.item !== item) {
        pile.innerHTML = ""
        pile.dataset.item = item
      }
      n = Math.min(n, PILE.length)
      while (pile.children.length > n) pile.lastChild.remove()
      for (let k = pile.children.length, i = 0; k < n; k++, i++) {
        const [x, y] = PILE[k]
        const it = document.createElement("div")
        it.className = "bfxl-pi"
        Object.assign(it.style, { left: x - 11 + "px", bottom: y + "px" })
        it.appendChild(svgUse("items", item))
        pile.appendChild(it)
        if (fly) it.animate([{ transform: `translate(${182 - x}px,${y - 60}px) scale(.6)`, opacity: 0 }, { transform: `translate(${(182 - x) / 2}px,${y - 105}px)`, opacity: 1, offset: 0.5 }, { transform: "none", opacity: 1 }], { duration: 650, delay: 300 + i * 120, easing: "ease-in", fill: "backwards" })
      }
    }
    function roomEvent(ok, double) {
      const room = roomEl()
      if (!room) return
      if (ok) {
        pileSet(roomPileN(trial.data), true)
        showRoom()
        room.querySelector(".bfxl-floor").animate([{ filter: "brightness(1)" }, { filter: "brightness(2.2)" }, { filter: "brightness(1)" }], { duration: 600, iterations: double ? 2 : 1 })
        const lit = room.querySelectorAll(".bfxl-runes text.lit")
        lit[lit.length - 1]?.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 260, iterations: 3 })
      } else {
        const seal = room.querySelector(".bfxl-dseal")
        seal.classList.add("red")
        later(700, () => seal.classList.remove("red"))
        room.animate([{ translate: "0 0" }, { translate: "-3px 0" }, { translate: "3px 1px" }, { translate: "0 0" }], { duration: 300 })
        rocks(4)
      }
    }
    function rocks(n) {
      const amb = el.querySelector(".bfxl-amb")
      if (!amb || !roomGeo) return
      const { W, ground, s } = roomGeo
      for (let i = 0; i < n; i++) {
        const b = document.createElement("b")
        const sz = (5 + Math.random() * 7) * s
        Object.assign(b.style, { left: W / 2 + (Math.random() - 0.5) * 380 * s + "px", width: sz + "px", height: sz + "px" })
        amb.appendChild(b)
        const rot = (Math.random() - 0.5) * 540
        b.animate([{ transform: "translateY(-20px)", opacity: 1 }, { transform: `translateY(${ground - sz}px) rotate(${rot}deg)`, opacity: 1, offset: 0.8 }, { transform: `translateY(${ground - sz - 5}px) rotate(${rot * 1.1}deg)`, opacity: 0 }], { duration: 700 + Math.random() * 300, delay: i * 90, easing: "ease-in", fill: "backwards" }).onfinish = gone(b)
      }
    }
    function roomTick() {
      const room = roomEl()
      if (!room || !visible() || performance.now() < nextPeek) return
      nextPeek = performance.now() + 14000 + Math.random() * 16000
      const ids = PEEKERS.filter(id => Assets.has("m", id))
      if (!ids.length) return
      const id = ids[(Math.random() * ids.length) | 0]
      const left = Math.random() < 0.5
      const pk = document.createElement("img")
      pk.className = "bfxl-peek"
      pk.src = Assets.url(`m/${id}/idle.webp`)
      pk.draggable = false
      pk.style[left ? "left" : "right"] = "-7px"
      room.insertBefore(pk, room.querySelector(left ? ".entry" : ".exit"))
      const f = left ? "scaleX(-1)" : ""
      const out = left ? 80 : -80
      pk.animate([{ transform: `translateX(0) ${f}` }, { transform: `translateX(${out}px) ${f}`, offset: 0.2 }, { transform: `translateX(${out}px) translateY(-3px) ${f}`, offset: 0.45 }, { transform: `translateX(${out}px) ${f}`, offset: 0.75 }, { transform: `translateX(0) ${f}` }], { duration: 4200, easing: "ease-in-out" }).onfinish = gone(pk)
    }
    function roomFinale(ok) {
      const room = roomEl()
      const exit = room.querySelector(".exit")
      const [x, y] = boxAt(exit)
      if (ok) {
        showRoom()
        room.querySelector(".bfxl-floor").animate([{ filter: "brightness(1)" }, { filter: "brightness(3)" }, { filter: "brightness(1.5)" }], { duration: 1200, fill: "forwards" })
        later(400, () => exit.classList.add("open"))
        later(1000, () => {
          FX.shards ||= [["#ffd75a", "#9fe0ff", "#ffffff"], "chip"]
          burst("shards", x, y, 24, true)
          bigItem("labyrinth_token", x, y + 20, 34, "#ffd75a", 2000, 30)
        })
      } else {
        room.querySelector(".bfxl-dseal").classList.add("red")
        rocks(9)
        const f = fxEl("bfxl-dim", "background:#600")
        f.animate([{ opacity: 0 }, { opacity: 0.45 }, { opacity: 0 }], { duration: 900 }).onfinish = gone(f)
      }
      return true
    }
    function showSeal() {
      showRoom()
      const room = trial?.from === "lab"
      let seal = el?.querySelector(".bfxl-seal")
      if (!room || seal?.dataset.key !== trial.key) seal?.remove()
      if (!room) return
      seal = el.querySelector(".bfxl-seal")
      if (!seal) {
        seal = document.createElement("div")
        seal.className = "bfxl-seal"
        seal.innerHTML = "<i></i><b></b>"
        seal.dataset.key = trial.key
        el.querySelector(".bfxl-scene").appendChild(seal)
      }
      const d = trial.data
      const p = Math.min(1, trialProgress(d))
      seal.style.setProperty("--p", p * 360 + "deg")
      seal.querySelector("b").textContent = d.targetLevel !== null && d.targetLevel !== undefined ? `+${d.currentEnhLevel || 0}/${d.targetLevel}` : Math.floor(p * 100) + "%"
    }
    function trialFinale(ok) {
      if (roomEl()) return roomFinale(ok)
      const seal = el.querySelector(".bfxl-seal")
      if (seal) {
        const [x, y] = boxAt(seal)
        if (ok) {
          seal.animate([{ transform: "scale(1)", filter: "brightness(1)" }, { transform: "scale(1.4)", filter: "brightness(3)" }, { transform: "scale(.2)", opacity: 0 }], { duration: 700, easing: "ease-in", fill: "forwards" })
          later(500, () => {
            FX.shards ||= [["#ffd75a", "#9fe0ff", "#ffffff"], "chip"]
            burst("shards", x, y, 24, true)
            bigItem("labyrinth_token", x, y + 30, 34, "#ffd75a", 2000, 30)
          })
        } else {
          seal.classList.add("broken")
          seal.animate([{ transform: "translateX(0)" }, { transform: "translateX(-4px)" }, { transform: "translateX(4px)" }, { transform: "translateX(0)" }], { duration: 400 })
          const f = fxEl("bfxl-dim", "background:#600")
          f.animate([{ opacity: 0 }, { opacity: 0.45 }, { opacity: 0 }], { duration: 900 }).onfinish = gone(f)
        }
        return true
      }
      if (!tstage) return false
      const box = tstage.project
      const [x, y] = boxAt(box)
      const showLast = () => {
        tstage.shown = 3
        tstage.stages.forEach((im, i) => (im.style.visibility = i === 3 ? "visible" : "hidden"))
        box.animate([{ filter: "brightness(2.5)", transform: "scale(1.08)" }, { filter: "none", transform: "none" }], { duration: 800, easing: "ease-out" })
        burst("enhancing", x, y - 10, 20, true)
      }
      if (!ok) return true
      if (trial.skill === "woodcutting") {
        const st = tstage.stages[2]
        st.style.transformOrigin = "75% 92%"
        st.animate([{ transform: "rotate(0)" }, { transform: "rotate(78deg)" }], { duration: 900, easing: "cubic-bezier(.5,0,1,1)", fill: "forwards" }).onfinish = () => {
          st.getAnimations().forEach(a => a.cancel())
          showLast()
          shake(6, 500)
          FX.dust ||= [["#c9a77a", "#8b6b4a", "#e8d3b0"], "chip"]
          burst("dust", x + 40, y + 40, 24, true)
          banner("Timber!", "#ffe27a")
        }
        return true
      }
      showLast()
      if (trial.skill === "tailoring") box.animate([{ transform: "scaleY(.6)" }, { transform: "scaleY(1.05)" }, { transform: "none" }], { duration: 700, easing: "ease-out" })
      if (trial.skill === "brewing" || trial.skill === "cooking") {
        FX.steam ||= [["#ffffffc0", "#ffe9c9b0"], "puff"]
        for (let i = 0; i < 3; i++) later(i * 250, () => burst("steam", x + (Math.random() - 0.5) * 60, y - 30, 8, true))
      }
      for (const m of members) m.el.animate([{ translate: "0 0" }, { translate: "0 -10px" }, { translate: "0 0" }], { duration: 400, iterations: 3, delay: Math.random() * 300 })
      return true
    }
    const mix = id => (Math.imul(Number(id) || 7, 2654435761) >>> 0) % 997
    function buildMates(skill) {
      el.querySelectorAll(".bfxl-mates,.bfxl-crowd").forEach(e => e.remove())
      members = []
      const guild = trial?.from === "guild" && tstage
      el.querySelector(".bfxl-hero").style.display = guild ? "none" : ""
      if (!guild) return
      const ids = [...new Set([myId, ...(trial.data.participantIds || [])])].filter(id => id !== null && id !== undefined).slice(0, 60)
      ids.sort((a, b) => mix(a) - mix(b))
      const front = document.createElement("div")
      front.className = "bfxl-mates"
      const back = document.createElement("div")
      back.className = "bfxl-crowd"
      const slots = memberSlots(ids.length)
      ids.forEach((id, i) => {
        const me = id === myId
        const c = me ? { name: Looks.me.name, avatarHrid: Looks.me.avatar, avatarOutfitHrid: Looks.me.outfit } : guildChars[id] || {}
        const m = document.createElement("div")
        m.className = "bfxl-mate"
        const body = document.createElementNS(SVGNS, "svg")
        body.setAttribute("viewBox", "0 0 100 100")
        for (const [sh, sid] of [["avatars", shortId(c.avatarHrid) || "person_default"], ["avatar_outfits", shortId(c.avatarOutfitHrid)]]) {
          if (!sid || !sheet(sh)) continue
          const u = document.createElementNS(SVGNS, "use")
          u.setAttribute("href", sheet(sh) + "#" + sid)
          body.appendChild(u)
        }
        m.appendChild(body)
        const own = me ? { id: tools[skill], enh: toolEnh[skill] || 0 } : Looks.toolOf(c.name, skill)
        const made = makeTool(own?.id || tools[skill], own ? own.enh : 0)
        m.appendChild(made.node)
        const name = document.createElement("b")
        name.textContent = c.name || "#" + id
        m.appendChild(name)
        const slot = slots[i]
        ;(slot.front ? front : back).appendChild(m)
        members.push({ el: m, tool: made.node, ang: made.held?.geo[2], kind: made.held?.kind || held?.kind, slot, act: null, phase: Math.random() })
      })
      const scene = el.querySelector(".bfxl-scene")
      scene.insertBefore(front, el.querySelector(".bfxl-hero"))
      scene.insertBefore(back, el.querySelector(".bfxl-target"))
      placeMates()
    }
    function memberSlots(n) {
      const out = []
      const rows = [4, 6, 9, 9, 9, 9, 9, 9]
      let r = 0
      let j = 0
      for (let i = 0; i < n; i++) {
        if (j >= rows[r]) {
          r++
          j = 0
        }
        out.push({ row: r, j, of: Math.min(rows[r], n - (i - j)), front: r === 0 })
        j++
      }
      return out
    }
    function placeMates() {
      if (!el || !members.length || !tstage) return
      const proj = tstage.project
      const left = proj.offsetLeft
      const right = proj.offsetLeft + proj.offsetWidth
      const mid = (left + right) / 2
      for (const m of members) {
        const { row, j, of } = m.slot
        let x
        let k
        let bottom
        if (row === 0) {
          const side = j % 2 ? 1 : -1
          const step = Math.floor(j / 2)
          x = side < 0 ? left + 6 - 34 - 30 * step : right - 6 + 34 + 30 * step
          k = 0.8
          bottom = 8 + 6 * step
        } else {
          x = 20 + ((300 / Math.max(1, of - 1)) * j || 150) + (row % 2) * 8
          k = Math.max(0.3, 0.62 - 0.07 * row)
          bottom = 40 + 11 * row
        }
        x = Math.max(10, Math.min(330, x))
        m.slot.x = x
        m.slot.k = k
        m.slot.flip = x > mid
        m.el.style.left = x - 48 + "px"
        m.el.style.bottom = bottom + "px"
        m.el.style.zIndex = 20 - row
        m.el.style.transform = `scale(${m.slot.flip ? -k : k},${k})`
        m.el.querySelector("b").style.transform = m.slot.flip ? "translateX(-50%) scaleX(-1)" : ""
        m.el.querySelector("b").style.display = row <= 1 ? "" : "none"
      }
    }
    function memberAct(ok) {
      if (!members.length) return null
      const pool = members.filter(m => m.slot.row <= 1 && !m.act)
      const m = (pool.length && Math.random() < 0.8 ? pool : members)[(Math.random() * (pool.length && Math.random() < 0.8 ? pool.length : members.length)) | 0]
      if (!m) return null
      m.act = { t0: performance.now(), ok }
      return m
    }
    function animateMembers(now) {
      for (const m of members) {
        if (!m.kind) continue
        const toward = m.slot.flip ? -1 : 1
        let f = 0
        let lunge = 0
        let droop = 0
        if (m.act) {
          const p = (now - m.act.t0) / 700
          if (p >= 1) m.act = null
          else if (m.act.ok) {
            f = p
            lunge = Math.sin(Math.PI * p) * 10
          } else droop = Math.sin(Math.PI * p)
        }
        const [dir, x, y, turn] = m.act && m.act.ok ? toolPose(m.kind, f) : toolPose(m.kind, 0)
        const sway = m.act ? 0 : 5 * Math.sin(now / 600 + m.phase * 6)
        const rot = (dir === null ? 0 : dir - (m.ang ?? held?.geo[2] ?? 0)) + turn + sway + droop * 35
        m.tool.style.transform = `translate(${x}px,${y + droop * 4}px) rotate(${rot}deg)`
        m.el.style.translate = `${lunge * toward * m.slot.k}px 0`
      }
    }
    function setScene() {
      const skill = skillOf(cur.actionHrid)
      const [, , kind] = SKILL[skill]
      const id = shortId(cur.actionHrid)
      const work = hashItem(cur.primaryItemHash)?.id
      const me = Looks.me
      const key = [cur.id, id, work, tools[skill], toolEnh[skill], !!gameData(), trialMates().map(i => i + (guildChars[i]?.avatarHrid || "") + (Looks.toolOf(guildChars[i]?.name, skill)?.id || "")).join(), me.avatar, me.outfit, sheet("avatars"), sheet("items"), sheet("actions"), sheet("skills"), Assets.get("rev")].join("|")
      el.querySelector(".bfxl-name").textContent = actionName()
      el.querySelector(".bfxl-ico").title = actionName()
      el.querySelector(".bfxl-count").textContent = cur.trial ? "" : cur.hasMaxCount ? `${cur.currentCount} / ${cur.maxCount}` : cur.currentCount ? "#" + cur.currentCount : ""
      if (key === sceneKey) return
      sceneKey = key
      const ico = el.querySelector(".bfxl-ico")
      ico.innerHTML = ""
      ico.appendChild(svgUse("skills", skill))
      const scene = el.querySelector(".bfxl-scene")
      el.querySelector(".bfxl-fx").innerHTML = ""
      const guildBg = trial?.from === "guild" && art("bg", "guild_" + skill) ? "guild_" + skill : null
      const bg = guildBg || (kind === "gather" && skill === "foraging" ? FORAGE_AREA[id] : skill)
      const trialBg = trial?.from === "lab" ? labyrinthBg(labyrinth?.currentFloor) : null
      el.style.setProperty(
        "--bfxl-bg",
        trialBg && Assets.has("bg", trialBg)
          ? `url("${Assets.url("bg/" + trialBg + ".webp")}") center 70% / cover no-repeat, ${BG[kind]}`
          : (art("bg", bg) ? `url("${artUrl("bg/" + bg)}") center 75% / cover no-repeat, ` : "") + (BG[skill] || BG[kind]),
      )
      const hero = el.querySelector(".bfxl-hero")
      hero.innerHTML = ""
      hero.getAnimations().forEach(a => a.cancel()) // e.g. faded out through a labyrinth gate
      hero.appendChild(heroBody(me))
      const made = makeTool(tools[skill], toolEnh[skill] || 0)
      const tool = made.node
      held = made.held
      hero.appendChild(tool)
      const target = el.querySelector(".bfxl-target")
      target.innerHTML = ""
      target.className = "bfxl-target"
      posed = null
      tstage = null
      el.querySelectorAll(".bfxl-project,.bfxl-gate").forEach(e => e.remove())
      if (cur.trial && buildTrialScene(skill, id, target)) {
      } else if (kind === "gather") {
        if (art("t", id)) {
          const cow = id.endsWith("cow")
          target.classList.add(cow ? "cow" : "tree")
          posed = { kind: cow ? "cow" : "tree", imgs: {}, until: 0, base: "idle", next: performance.now() + 3000 }
          for (const p of cow ? COW_POSES : TREE_POSES) {
            const im = img(`t/${id}/${p}`, "pose")
            im.style.visibility = p === "idle" ? "visible" : "hidden"
            posed.imgs[p] = im
            target.appendChild(im)
          }
        } else if (art("plant", id)) {
          target.classList.add("plant")
          target.appendChild(img("plant/" + id, "cell"))
        } else target.appendChild(ACTION_ART.has(id) && sheet("actions") ? svgUse("actions", id) : svgUse("items", id))
      } else {
        target.classList.add("station")
        if (art("station", skill)) {
          target.classList.add("drawn", skill)
          target.appendChild(img("station/" + skill, "cell"))
        } else target.appendChild(svgUse("skills", skill))
        const w = document.createElement("div")
        w.className = "bfxl-work"
        const outs = kind === "make" ? [id] : kind === "alchemy" ? alchemyOutputs() : [work]
        outs.forEach((o, i) => {
          const sv = svgUse("items", o)
          if (i) sv.style.visibility = "hidden"
          w.appendChild(sv)
        })
        target.appendChild(w)
        const mats = materials()
        if (mats.length) {
          const row = document.createElement("div")
          row.className = "bfxl-mats"
          row.style.top = (TABLE_TOP[skill] ?? 0.35) * 100 + "%"
          const [x0, x1] = TABLE_X[skill] || [0.04, 0.96]
          Object.assign(row.style, { left: x0 * 100 + "%", right: (1 - x1) * 100 + "%" })
          for (const [mid, n] of mats) {
            const m = document.createElement("div")
            m.className = "bfxl-mat"
            m.dataset.id = mid
            m.dataset.n = n
            m.appendChild(svgUse("items", mid))
            if (n > 1) m.insertAdjacentHTML("beforeend", `<b>${n >= 1000 ? fmt(n) : n}</b>`)
            row.appendChild(m)
          }
          target.appendChild(row)
          markShort()
        }
        if (kind === "enhancing") {
          const rune = document.createElement("div")
          rune.className = "bfxl-rune"
          target.insertBefore(rune, w)
          const orbit = document.createElement("div")
          orbit.className = "bfxl-orbit"
          orbit.innerHTML = "<i></i><i></i><i></i>"
          target.appendChild(orbit)
          const t = document.createElement("div")
          t.className = "bfxl-enh"
          target.appendChild(t)
        }
      }
      showEnh()
      buildMates(skill) // after the target: the trial's layout decides where they stand
      buildStage(kind, target)
      relayout()
      if (walk.action !== cur.id) {
        walk.action = cur.id
        walk.x = -60
        walk.moves = staged && kind !== "gather" ? fetchMoves(null) : [{ to: workX(), work: true }]
        if (staged && kind !== "gather") setMats(false)
      } else walk.moves = walk.moves.map(m => (m.work ? { ...m, to: workX() } : m))
    }
    let layoutDirty = true
    function relayout() {
      const scene = el.querySelector(".bfxl-scene")
      layoutDirty = !scene.offsetWidth
      if (layoutDirty || !cur) return
      const target = el.querySelector(".bfxl-target")
      const hero = el.querySelector(".bfxl-hero")
      const store = el.querySelector(".bfxl-store")
      const table = el.querySelector(".bfxl-table")
      if (staged && table.style.display !== "none") table.style.left = Math.max(store.offsetLeft + store.offsetWidth - 14, workX() - table.offsetWidth + 22) + "px"
      const hand = [workX() + HAND[0], hero.offsetTop + HAND[1]]
      if (held?.kind === "pot") POUR = [Math.max(-6, Math.min(20, target.offsetLeft + target.offsetWidth * 0.25 - hand[0])), Math.max(-16, Math.min(0, target.offsetTop + target.offsetHeight * 0.4 - 14 - hand[1]))]
      if (held?.kind === "chisel") {
        const r = TOOL_REACH.chisel * 0.9
        POUR = [Math.max(-10, Math.min(24, target.offsetLeft + target.offsetWidth * 0.3 - hand[0] - r)), Math.max(-16, Math.min(0, target.offsetTop + target.offsetHeight * 0.36 - hand[1]))]
      }
      const x = workX()
      placeMates()
      walk.moves = walk.moves.map(m => (m.work ? { ...m, to: x } : m))
      if (!walk.moves.length && Math.abs(walk.x - x) > 2 && walk.action === cur.id) walk.moves.push({ to: x, work: true })
    }
    const STORE_SLOTS = {
      storage_wood: [[0.45, 0.4], [0.72, 0.4], [0.45, 0.625], [0.72, 0.625]],
      storage_crates: [[0.51, 0.37], [0.3, 0.62], [0.86, 0.49], [0.65, 0.7]],
      storage_arcane: [[0.4, 0.45], [0.66, 0.45], [0.4, 0.66], [0.66, 0.66]],
    }
    const PROP_TOP = 0.43 // the side tables' top
    function buildStage(kind, target) {
      const store = el.querySelector(".bfxl-store")
      const table = el.querySelector(".bfxl-table")
      store.innerHTML = ""
      table.innerHTML = ""
      const storeId = kind === "gather" ? "storage_crates" : kind === "make" ? "storage_wood" : "storage_arcane"
      staged = art("prop", storeId) && !cur.trial
      store.style.display = staged ? "" : "none"
      table.style.display = staged && kind !== "gather" ? "" : "none"
      if (!staged) return
      store.dataset.prop = storeId
      store.appendChild(img("prop/" + storeId, "cell"))
      STORE_SLOTS[storeId].forEach(([x, y], i) => {
        const slot = document.createElement("div")
        slot.className = "bfxl-slot"
        Object.assign(slot.style, { left: x * 100 + "%", top: y * 100 + "%" })
        slot.dataset.i = i
        store.appendChild(slot)
      })
      fillStore()
      if (kind === "gather") return
      table.appendChild(img("prop/" + (kind === "make" ? "table_wood" : "table_stone"), "cell"))
      const row = target.querySelector(".bfxl-mats")
      if (row) {
        Object.assign(row.style, { top: PROP_TOP * 100 + "%", left: "6%", right: "6%" })
        table.appendChild(row)
      }
    }
    function storeItems() {
      const skill = skillOf(cur.actionHrid)
      const kind = SKILL[skill][2]
      const g = gameData()
      const work = hashItem(cur.primaryItemHash)?.id
      let ids = []
      if (kind === "gather") ids = [...(g?.actions[cur.actionHrid]?.drops || []).map(([d]) => d), skill + "_essence"]
      else if (kind === "make") ids = [shortId(cur.actionHrid), ...materials().map(([d]) => d)]
      else if (kind === "alchemy") ids = [alchemyOutputs()[0], ...materials().map(([d]) => d)]
      else ids = [work, ...materials().map(([d]) => d)]
      return [...new Set(ids.filter(Boolean))].slice(0, 4)
    }
    const short = n => (n >= 1e6 ? +(n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1e3 ? +(n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + "K" : String(n))
    const invCount = id => Object.entries(inv).reduce((t, [k, c]) => (k.startsWith(`/item_locations/inventory::/items/${id}::`) ? t + c : t), 0)
    function fillStore() {
      const slots = el?.querySelectorAll(".bfxl-slot")
      if (!slots?.length || !cur) return
      const items = storeItems()
      slots.forEach((slot, i) => {
        const id = items[i]
        if (slot.dataset.id !== (id || "")) {
          slot.dataset.id = id || ""
          slot.innerHTML = ""
          if (id) {
            slot.appendChild(svgUse("items", id))
            slot.appendChild(document.createElement("b"))
          }
        }
        const b = slot.querySelector("b")
        if (b) b.textContent = short(invCount(id))
      })
    }
    function bumpStore(id) {
      fillStore()
      const slot = [...(el.querySelectorAll(".bfxl-slot") || [])].find(s => s.dataset.id === id) || el.querySelector(".bfxl-slot")
      slot?.animate([{ transform: "translate(-50%,-100%) scale(1)" }, { transform: "translate(-50%,-100%) scale(1.35)" }, { transform: "translate(-50%,-100%) scale(1)" }], { duration: 350 })
    }
    function setMats(on) {
      const row = el.querySelector(".bfxl-mats")
      if (!row) return
      row.style.visibility = on ? "visible" : "hidden"
      for (const m of row.children) m.getAnimations().forEach(a => a.cancel())
      if (on) {
        ;[...row.children].forEach((m, i) => m.animate([{ transform: "translateY(-10px)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, delay: i * 70, easing: "ease-out", fill: "backwards" }))
        markShort()
      }
    }
    const storeX = () => 26
    function fetchMoves(product) {
      const first = materials()[0]?.[0] || null
      const table = el.querySelector(".bfxl-table")
      return [
        { to: storeX(), carry: product, speed: 190, then: () => (product && bumpStore(product), first && bumpStore(first)) },
        { to: () => table.offsetLeft + table.offsetWidth / 2 - HAND[0] + 6, carry: first, speed: 190, then: () => setMats(true) },
        { to: workX(), work: true, speed: 160 },
      ]
    }
    function workX() {
      const target = el?.querySelector(".bfxl-target")
      if (!target || !cur) return 62
      const kind = SKILL[skillOf(cur.actionHrid)][2]
      const reach = held ? TOOL_REACH[held.kind] || 44 : 30
      const front = target.offsetLeft + target.offsetWidth * (kind === "gather" ? 0.2 : 0.1)
      return Math.max(4, Math.min(150, front - HAND[0] - reach * 0.45))
    }
    function carryOut(item) {
      const back = workX()
      walk.moves.push({ to: staged ? storeX() : 6, carry: item, speed: 190, then: () => staged && bumpStore(item) }, { to: back, work: true, speed: 190 })
    }
    function img(path, cls) {
      const im = document.createElement("img")
      im.src = artUrl(path)
      im.draggable = false
      if (cls) im.className = cls
      return im
    }
    function setPose(p, ms) {
      if (!posed?.imgs[p]) return
      for (const [k, im] of Object.entries(posed.imgs)) im.style.visibility = k === p ? "visible" : "hidden"
      posed.until = performance.now() + ms
    }
    function idlePose(t) {
      if (!posed) return
      if (t < posed.until) return
      if (t > posed.next) {
        posed.next = t + 3000 + Math.random() * 3000
        if (posed.kind === "cow") return setPose(Math.random() < 0.7 ? "graze" : "moo", 1400)
        setPose("swayl", 500)
        return later(500, () => setPose("swayr", 500))
      }
      setPose("idle", 0)
    }
  function lzUTF16(input) {
    if (!input) return null
    const reset = 16384
    const next = i => input.charCodeAt(i) - 32
    const dict = [0, 1, 2]
    const out = []
    let enlargeIn = 4
    let dictSize = 4
    let numBits = 3
    let val = next(0)
    let pos = reset
    let index = 1
    const read = n => {
      let bits = 0
      for (let power = 1, max = 1 << n; power !== max; power <<= 1) {
        const b = val & pos
        pos >>= 1
        if (pos === 0) {
          pos = reset
          val = next(index++)
        }
        if (b > 0) bits |= power
      }
      return bits
    }
    const first = read(2)
    if (first === 2) return ""
    let w = String.fromCharCode(read(first === 0 ? 8 : 16))
    dict[3] = w
    out.push(w)
    for (;;) {
      if (index > input.length) return ""
      let c = read(numBits)
      if (c === 2) return out.join("")
      if (c < 2) {
        dict[dictSize++] = String.fromCharCode(read(c === 0 ? 8 : 16))
        c = dictSize - 1
        if (--enlargeIn === 0) enlargeIn = 1 << numBits++
      }
      const entry = dict[c] !== undefined ? dict[c] : c === dictSize ? w + w.charAt(0) : null
      if (entry === null) return null
      out.push(entry)
      dict[dictSize++] = w + entry.charAt(0)
      w = entry
      if (--enlargeIn === 0) enlargeIn = 1 << numBits++
    }
  }
    let gd = null
    let gdTried = 0
    function gameData() {
      if (gd || Date.now() - gdTried < 10000) return gd
      gdTried = Date.now()
      try {
        const all = JSON.parse(lzUTF16(W.localStorage.getItem("initClientData")) || "null")
        const h = all?.clientData || all?.data || all
        if (!h?.actionDetailMap) return null
        const actions = {}
        const pairs = list => (list || []).map(x => [shortId(x.itemHrid), x.count])
        for (const [k, a] of Object.entries(h.actionDetailMap)) actions[k] = { level: a.levelRequirement?.level || 0, time: (a.baseTimeCost || 0) / 1e9, inputs: pairs(a.inputItems), upgrade: shortId(a.upgradeItemHrid) || null, drops: pairs(a.dropTable) }
        const items = {}
        for (const [k, it] of Object.entries(h.itemDetailMap || {})) items[shortId(k)] = { level: it.itemLevel || 0, transmute: it.alchemyDetail?.transmuteSuccessRate, bulk: it.alchemyDetail?.bulkMultiplier || 1, costs: pairs(it.enhancementCosts), decompose: pairs(it.alchemyDetail?.decomposeItems), drops: pairs(it.alchemyDetail?.transmuteDropTable) }
        gd = { actions, items, enhance: h.enhancementLevelSuccessRateTable || [] }
      } catch (e) {
      }
      return gd
    }
    const buffMaps = {} // "<source>ActionTypeBuffsMap" -> action type -> buffs (equipment, teas, house, community, ...)
    function setBuffMaps(obj) {
      for (const k of Object.keys(obj)) if (/ActionTypeBuffsMap$/.test(k)) buffMaps[k] = obj[k] || {}
    }
    function buffsFor(skill) {
      const out = {}
      for (const m of Object.values(buffMaps))
        for (const b of m?.["/action_types/" + skill] || []) {
          const t = shortId(b.typeHrid)
          out[t] = (out[t] || 0) + (b.flatBoost || 0) + (b.ratioBoost || 0)
        }
      return out
    }
    const pctS = v => (v >= 0 ? "+" : "") + (Math.round(v * 1000) / 10).toString() + "%"
    function infoLines() {
      if (trial) return trialLines()
      if (!isLife(cur)) return townLines()
      const skill = skillOf(cur.actionHrid)
      const kind = SKILL[skill][2]
      const b = buffsFor(skill)
      const g = gameData()
      const a = g?.actions[cur.actionHrid]
      const level = (skills["/skills/" + skill]?.level || 0) + (b[skill + "_level"] || 0)
      const speed = b.action_speed || 0
      const time = a?.time ? a.time / (1 + speed) : dur()
      const work = hashItem(cur.primaryItemHash)
      const item = work && g?.items[work.id]
      const req = kind === "alchemy" ? item?.level || 0 : a?.level || 0
      const eff = kind === "enhancing" ? 0 : Math.max(0, level - req) * 0.01 + (b.efficiency || 0)
      const line1 = [`⏱ ${time.toFixed(2)}s`, `${L("行动速度", "Speed")} ${pctS(speed)}`]
      if (kind !== "enhancing") line1.push(`${L("效率", "Efficiency")} ${pctS(eff)}`)
      line1.push(`≈${Math.round((3600 / time) * (1 + eff))}${L("次/时", "/h")}`)
      const line2 = [`${L("经验", "XP")} ${pctS(b.wisdom || 0)}`]
      if (kind === "gather") {
        line2.push(`${L("采集数量", "Gathering")} ${pctS(b.gathering || 0)}`)
        if (b.processing) line2.push(`${L("加工", "Processing")} ${pctS(b.processing)}`)
      }
      if (kind === "make") {
        if (b.artisan) line2.push(`${L("工匠", "Artisan")} ${pctS(b.artisan)}`)
        if (b.gourmet) line2.push(`${L("美食", "Gourmet")} ${pctS(b.gourmet)}`)
      }
      if (kind === "enhancing" && item && g) {
        const lv = work.level
        const base = g.enhance[lv] ?? 0
        const ratio = (level >= item.level ? (level - item.level) * 0.0005 : -0.5 * (1 - level / item.level)) + (b.enhancing_success || 0)
        line2.unshift(`${L("成功率", "Success")} ${(Math.min(1, base * (1 + ratio)) * 100).toFixed(1)}% (+${lv}→+${lv + 1})`)
        if (b.blessed) line2.push(`${L("福气", "Blessed")} ${pctS(b.blessed)}`)
        if (cur.enhancingMaxLevel) line2.push(`${L("目标", "Target")} +${cur.enhancingMaxLevel}`)
      }
      if (kind === "alchemy" && g) {
        const how = shortId(cur.actionHrid)
        const base = how === "coinify" ? 0.7 : how === "decompose" ? 0.6 : item?.transmute || 0
        const cat = hashItem(cur.secondaryItemHash)?.id || ""
        const catalyst = cat === "prime_catalyst" ? 0.25 : /catalyst/.test(cat) ? 0.15 : 0
        const lvRatio = item && level < item.level ? -0.9 * (1 - level / item.level) : 0
        if (base) line2.unshift(`${L("成功率", "Success")} ${(Math.min(1, base * (1 + lvRatio + (b.alchemy_success || 0) + catalyst)) * 100).toFixed(1)}%`)
      }
      line2.push(`${L("精华发现", "Essence")} ${pctS(b.essence_find || 0)}`, `${L("稀有发现", "Rare")} ${pctS(b.rare_find || 0)}`)
      return [line1, line2]
    }
    function showInfo() {
      const box = el?.querySelector(".bfxl-info")
      if (!box) return
      box.style.display = cfg.lifeInfo ? "" : "none"
      if (!cfg.lifeInfo) return
      const html = infoLines()
        .map(l => `<div>${l.map(x => `<span>${x}</span>`).join("")}</div>`)
        .join("")
      if (box.innerHTML !== html) box.innerHTML = html
    }
    const TABLE_TOP = { cheesesmithing: 0.44, crafting: 0.4, tailoring: 0.4, cooking: 0.28, brewing: 0.36, alchemy: 0.42, enhancing: 0.5 }
    const TABLE_X = { cheesesmithing: [0, 0.55] }
    function alchemyOutputs() {
      const work = hashItem(cur?.primaryItemHash)
      const it = gameData()?.items[work?.id]
      const how = shortId(cur?.actionHrid)
      if (how === "coinify") return ["coin"]
      if (how === "decompose") return it?.decompose?.length ? it.decompose.map(([d]) => d) : [work?.id]
      if (how === "transmute") return it?.drops?.length ? it.drops.map(([d]) => d) : [work?.id]
      return [work?.id]
    }
    function materials() {
      const g = gameData()
      if (!g || !cur) return []
      const skill = skillOf(cur.actionHrid)
      const kind = SKILL[skill][2]
      const work = hashItem(cur.primaryItemHash)
      const extra = hashItem(cur.secondaryItemHash)
      let out = []
      if (kind === "make") {
        const a = g.actions[cur.actionHrid]
        out = [...(a?.inputs || [])]
        if (a?.upgrade) out.unshift([a.upgrade, 1])
      } else if (kind === "enhancing") {
        out = [...(g.items[work?.id]?.costs || [])]
        if (extra) out.push([extra.id, 1])
      } else if (kind === "alchemy" && work) {
        out = [[work.id, g.items[work.id]?.bulk || 1]]
        if (extra) out.push([extra.id, 1])
      }
      return out.filter(([id]) => id).slice(0, 5)
    }
    function markShort() {
      for (const m of el?.querySelectorAll(".bfxl-mat") || []) {
        const prefix = `/item_locations/inventory::/items/${m.dataset.id}::`
        const have = Object.entries(inv).reduce((t, [k, c]) => (k.startsWith(prefix) ? t + c : t), 0)
        m.classList.toggle("short", m.dataset.id !== "coin" && have < +m.dataset.n)
      }
    }
    function useMaterials(delay, kind, gains, key) {
      if (staged) {
        const table = el.querySelector(".bfxl-table")
        const target = el.querySelector(".bfxl-target")
        const dx = target.offsetLeft + target.offsetWidth / 2 - (table.offsetLeft + table.offsetWidth / 2)
        const mats = [...el.querySelectorAll(".bfxl-mat")]
        mats.forEach((m, i) => m.animate([{ transform: "none", opacity: 1 }, { transform: `translate(${dx}px,-30px) scale(.3)`, opacity: 0 }], { duration: 450, delay: delay + i * 60, easing: "ease-in", fill: "forwards" }))
        later(delay + 450 + mats.length * 60, () => key === sceneKey && setMats(false))
        const fetch = dur() >= 2.5 || ++walk.carried % 3 === 0
        if (fetch) {
          const main = gains.find(g => !MINOR.test(g.id) && !RARE.test(g.id)) || gains[0]
          later(delay + 700, () => key === sceneKey && walk.moves.push(...fetchMoves(main?.id || null)))
        } else later(delay + 900, () => key === sceneKey && setMats(true))
        return
      }
      const mats = [...el.querySelectorAll(".bfxl-mat")]
      mats.forEach((m, i) =>
        m.animate(
          [
            { transform: "none", opacity: 1 },
            { transform: `translate(${(mats.length / 2 - i - 0.5) * 12}px,-6px) scale(.2)`, opacity: 0, offset: 0.35 },
            { transform: "translateY(-8px) scale(.6)", opacity: 0, offset: 0.7 },
            { transform: "none", opacity: 1 },
          ],
          { duration: 1100, delay: delay + i * 40, easing: "ease-in-out" },
        ),
      )
      later(delay + 1100, markShort)
    }
    function showEnh() {
      const t = el?.querySelector(".bfxl-enh")
      if (!t) return
      t.textContent = "+" + enhLevel
      t.style.color = enhColor(enhLevel)
      const target = el.querySelector(".bfxl-target")
      const next = enhLevel + 1
      const st = enhStage(next)
      target.style.setProperty("--enh", next >= 15 ? "#ff4d4d" : enhColor(next))
      for (let i = 0; i <= 5; i++) target.classList.toggle("st" + i, i === st)
      const orbit = el.querySelector(".bfxl-orbit")
      const n = 3 + st
      if (orbit && orbit.childElementCount !== n) {
        orbit.innerHTML = ""
        for (let i = 0; i < n; i++) {
          const d = document.createElement("i")
          const a = (i / n) * Math.PI * 2
          d.style.transform = `translate(${28 * Math.cos(a)}px,${28 * Math.sin(a)}px)`
          orbit.appendChild(d)
        }
      }
    }

    function setCarry(item) {
      const hero = el.querySelector(".bfxl-hero")
      hero?.querySelector(".bfxl-carry")?.remove()
      if (!item || !hero) return
      const c = document.createElement("div")
      c.className = "bfxl-carry"
      c.appendChild(svgUse("items", item))
      hero.appendChild(c)
    }
    function dropCarry() {
      const c = el.querySelector(".bfxl-carry")
      if (!c) return
      c.animate([{ transform: "translateY(0) scale(1)", opacity: 1 }, { transform: "translateY(40px) scale(.6)", opacity: 0 }], { duration: 350, easing: "ease-in" }).onfinish = () => c.remove()
    }
    function pose(style, f) {
      const ease = x => x * x * (3 - 2 * x)
      if (style === "chop") {
        if (f < 0.6) return [-55 * ease(f / 0.6), 0, 0]
        if (f < 0.72) return [-55 + 85 * ((f - 0.6) / 0.12), 0, 0]
        return [30 * (1 - ease((f - 0.72) / 0.28)), 0, 0]
      }
      if (style === "stir") return [14 * Math.sin(2 * Math.PI * f), 7 * Math.cos(2 * Math.PI * f), 0]
      if (style === "stitch") return [-8, 0, -12 * Math.abs(Math.sin(Math.PI * f))]
      if (style === "pour") return [f < 0.5 ? 50 * ease(f / 0.5) : 50 * (1 - ease((f - 0.5) / 0.5)), 0, -4 * Math.sin(Math.PI * f)]
      return [12 * Math.sin(2 * Math.PI * f), 3 * Math.sin(2 * Math.PI * f), 0] // squeeze
    }
    const HIT = { chop: 0.72, stir: 0.5, stitch: 0.5, pour: 0.5, squeeze: 0.5 }
    const HAND = [76, 63]
    const TOOL_REACH = { pot: 34, alembic: 36, needle: 34, chisel: 38, brush: 40 }
    const TOOL_FRAME = 560 / 432
    let POUR = [14, -26] // how far the teapot / chisel is brought to the table top (set per scene)
    const TOOL_MOVE = {
      hatchet: [1.7, 0.68, "chop"],
      hammer: [1.5, 0.68, "chop"],
      brush: [0.9, 0.5, "squeeze"],
      shears: [0.9, 0.5, "squeeze"],
      chisel: [0.7, 0.85, "chop"],
      needle: [0.9, 0.75, "stitch"],
      spatula: [1.4, 0.45, "stir"],
      pot: [2.6, 0.55, "pour"],
      alembic: [1.6, 0.5, "pour"],
      enhancer: [1.6, 0.62, "pour"],
    }
    function toolPose(kind, f) {
      const ease = x => x * x * (3 - 2 * x)
      const seg = (a, b) => Math.max(0, Math.min(1, (f - a) / (b - a)))
      const wave = Math.sin(2 * Math.PI * f)
      switch (kind) {
        case "hatchet":
        case "hammer": {
          const hitAt = kind === "hammer" ? 30 : 15
          if (f < 0.55) return [-70 - 70 * ease(seg(0, 0.55)), 0, -3 * ease(seg(0, 0.55)), 0]
          if (f < 0.68) return [-140 + (140 + hitAt) * seg(0.55, 0.68), 4 * seg(0.55, 0.68), 0, 0]
          return [hitAt - (hitAt + 70) * ease(seg(0.68, 1)), 4 * (1 - seg(0.68, 1)), 0, 0]
        }
        case "brush": // long strokes along the cow's side
          return [-10 + 6 * wave, 12 * (0.5 - 0.5 * Math.cos(2 * Math.PI * f)) - 6, 0, 0]
        case "shears": {
          const b = Math.sin(Math.PI * f) ** 3
          return [-20 - 10 * b, 9 * b, -2 * b, 0]
        }
        case "chisel": {
          const [ax, ay] = POUR
          if (f < 0.75) return [0, ax - 4 * ease(seg(0, 0.75)), ay, 0]
          if (f < 0.85) return [0, ax - 4 + 10 * seg(0.75, 0.85), ay, 0]
          return [0, ax + 6 * (1 - ease(seg(0.85, 1))), ay, 0]
        }
        case "needle": // loops through the cloth
          return [-30 + 40 * wave, 6 * Math.cos(2 * Math.PI * f), -9 * wave, 0]
        case "spatula": // slides under, flips, comes back
          if (f < 0.35) return [10, 6 * ease(seg(0, 0.35)), 0, 0]
          if (f < 0.5) return [10 - 70 * seg(0.35, 0.5), 6, -6 * seg(0.35, 0.5), 0]
          return [-60 + 70 * ease(seg(0.5, 1)), 6 * (1 - ease(seg(0.5, 1))), -6 * (1 - ease(seg(0.5, 1))), 0]
        case "pot": {
          const lift = f < 0.25 ? ease(seg(0, 0.25)) : f < 0.9 ? 1 : 1 - ease(seg(0.9, 1))
          const tilt = f < 0.25 ? 0 : f < 0.45 ? ease(seg(0.25, 0.45)) : f < 0.75 ? 1 : f < 0.9 ? 1 - ease(seg(0.75, 0.9)) : 0
          return [null, POUR[0] * lift, POUR[1] * lift, 55 * tilt]
        }
        case "alembic": // swirled
          return [null, 0, -3 * Math.abs(wave), 18 * wave]
        case "enhancer": {
          const p = f < 0.6 ? ease(seg(0, 0.6)) : 1 - ease(seg(0.6, 1))
          return [-28 - 6 * p, -3 * p + (f > 0.6 && f < 0.7 ? -2 : 0), -2 * p, 0]
        }
      }
      return [null, 0, 0, 0]
    }
    const TOWN = [["gate", null, 80], ["home", null, 80], ["fountain", null, 62], ["dairy_barn", "milking", 80], ["garden", "foraging", 80], ["log_shed", "woodcutting", 80], ["market", null, 62], ["forge", "cheesesmithing", 80], ["workshop", "crafting", 80], ["sewing_parlor", "tailoring", 80], ["lamp", null, 62], ["kitchen", "cooking", 80], ["brewery", "brewing", 80], ["laboratory", "alchemy", 80], ["observatory", "enhancing", 80]]
    const TOWN_X = {} // a building's middle
    let townW = 12
    for (const [id, , w] of TOWN) {
      TOWN_X[id] = townW + w / 2
      townW += w + 6
    }
    townW += 6
    const ROOM_OF = Object.fromEntries(TOWN.filter(b => b[1]).map(([id, sk]) => [sk, id]))
    const SKILL_AT = Object.fromEntries(TOWN.filter(b => b[1]).map(([id, sk]) => [id, sk]))
    const TOWN_BG_W = 400
    const TOWN_BG_Y = 95
    const houses = {} // house room id -> level (from the messages; empty until the character data came)
    function setHouses(obj) {
      const map = obj.characterHouseRoomMap || (obj.characterHouseRoom ? { x: obj.characterHouseRoom } : null)
      for (const r of Object.values(map || {})) if (r?.houseRoomHrid) houses[shortId(r.houseRoomHrid)] = r.level || 0
      for (const r of obj.endCharacterHouseRooms || []) if (r?.houseRoomHrid) houses[shortId(r.houseRoomHrid)] = r.level || 0
    }
    const town = { at: null, trip: null, x: 0, cam: 0, snap: true, key: "", zAt: 0, lastT: 0, out: false, free: false, dragging: false, dragAt: 0, vel: 0, hold: 0 }
    const placeOf = a => (!a ? "home" : isLife(a) ? ROOM_OF[skillOf(a.actionHrid)] : "gate")
    const restX = p => TOWN_X[p] + (p === "home" ? 30 : p === "gate" ? -14 : 0)
    const inTown = () => !!el && !docked && !cfg.lifeIcon && el.classList.contains("intown")
    function heroBody(me) {
      const body = document.createElementNS(SVGNS, "svg")
      body.setAttribute("viewBox", "0 0 100 100")
      for (const [sh, sid] of [["avatars", me.avatar], ["avatar_outfits", me.outfit]]) {
        if (!sid || !sheet(sh)) continue
        const u = document.createElementNS(SVGNS, "use")
        u.setAttribute("href", sheet(sh) + "#" + sid)
        body.appendChild(u)
      }
      return body
    }
    function townSync() {
      if (!cfg.lifeTown || trial || docked) {
        el.classList.remove("intown", "canout")
        town.trip = null
        town.out = false
        return
      }
      if (!isLife(cur)) town.out = false
      const to = placeOf(cur)
      if (town.at === null || !visible() || cfg.lifeMin || cfg.lifeIcon) {
        town.at = to
        town.trip = null
        town.x = restX(to)
        town.snap = true
      } else if (to !== (town.trip ? town.trip.to : town.at)) {
        const from = town.trip || town.at === "home" ? town.x : TOWN_X[town.at]
        town.trip = { to, from, t0: performance.now(), appear: !town.trip && town.at !== "home" }
        if (!inTown()) town.snap = true
        if (performance.now() - town.dragAt > 5000) town.free = false
      }
      const show = town.out || !!town.trip || !isLife(cur)
      if (!show) town.free = false
      el.classList.toggle("intown", show)
      el.classList.toggle("canout", isLife(cur))
      const btn = el.querySelector(".bfxl-out")
      btn.textContent = town.out ? "🏠" : "🏘"
      btn.title = town.out ? L("回屋", "Back inside") : L("出门看看小镇", "Step out into the town")
      buildTown()
    }
    function buildTown() {
      const me = Looks.me
      const key = [JSON.stringify(houses), me.avatar, me.outfit, sheet("avatars"), sheet("skills"), Assets.get("rev")].join("|")
      if (key === town.key) return
      town.key = key
      const bg = art("bg", "town") ? `url("${artUrl("bg/town")}")` : ""
      const box = el.querySelector(".bfxl-town")
      box.style.background = bg ? `${bg} 0 ${-TOWN_BG_Y}px / ${TOWN_BG_W}px auto no-repeat` : ""
      delete box.__bfx // the shorthand reset its position
      const strip = el.querySelector(".bfxl-strip")
      strip.innerHTML = ""
      town.goal = undefined
      strip.style.width = townW + "px"
      const street = document.createElement("div")
      street.className = "bfxl-street"
      if (bg) street.style.background = `${bg} 0 ${-(100 + TOWN_BG_Y)}px / ${TOWN_BG_W}px auto repeat-x`
      strip.appendChild(street)
      for (const [id, skill] of TOWN) {
        const b = document.createElement("div")
        const lv = skill ? houses[id] : undefined
        const lot = lv === 0
        const pic = lot ? "lot" : id
        b.className = "bfxl-bld" + (skill || id === "gate" || id === "home" ? "" : " deco") + (lv >= 7 ? " lv7 lv4" : lv >= 4 ? " lv4" : "")
        b.dataset.id = id
        b.style.left = TOWN_X[id] + "px"
        if (art("town", pic)) {
          b.classList.add("drawn")
          b.appendChild(img("town/" + pic))
        } else {
          if (skill && !lot) b.appendChild(svgUse("skills", skill))
          b.style.setProperty("--roof", { gate: "#8a8f9a", fountain: "#7aa6c8", market: "#d65a5a", lamp: "#556" }[id] || "#b5523b")
        }
        if (lot) {
          const sign = document.createElement("div")
          sign.className = "bfxl-sign"
          sign.appendChild(svgUse("skills", skill))
          b.appendChild(sign)
        } else if (lv > 0) b.insertAdjacentHTML("beforeend", `<span class="bfxl-lv">Lv${lv}</span>`)
        strip.appendChild(b)
      }
      strip.insertAdjacentHTML("beforeend", '<div class="bfxl-tring"></div>')
      const hero = document.createElement("div")
      hero.className = "bfxl-thero"
      hero.appendChild(document.createElement("div")).appendChild(heroBody(me))
      strip.appendChild(hero)
      for (const v of visitors) strip.appendChild(v.el)
      strip.insertAdjacentHTML("beforeend", '<div class="bfxl-tfx"></div>')
    }
    function setTownHead() {
      const name = cur ? actionName() : L("小镇 · 休息中", "Town · resting")
      el.querySelector(".bfxl-name").textContent = name
      el.querySelector(".bfxl-count").textContent = isLife(cur) && cur.hasMaxCount ? `${cur.currentCount} / ${cur.maxCount}` : ""
      const ico = el.querySelector(".bfxl-ico")
      ico.title = name
      const k = isLife(cur) ? skillOf(cur.actionHrid) : cur ? "combat" : "house"
      if (ico.dataset.k !== k) {
        ico.dataset.k = k
        ico.innerHTML = ""
        ico.appendChild(svgUse(isLife(cur) ? "skills" : "misc", k))
      }
      el.querySelector(".bfxl-bar i").style.width = "0"
      el.querySelector(".bfxl-bar span").textContent = isLife(cur) ? L("前往中…", "On the way…") : cur ? L("出征中", "Out fighting") : L("空闲", "Idle")
    }
    function townLines() {
      const rooms = TOWN.filter(b => b[1]).map(b => houses[b[0]])
      if (!rooms.some(v => v !== undefined)) return []
      const built = rooms.filter(v => v > 0)
      return [[`${L("小镇", "Town")}: ${L("已建", "built")} ${built.length} / ${rooms.length}`, `${L("房屋总等级", "House levels")} ${built.reduce((a, b) => a + b, 0)}`]]
    }
    function townPop(node, x, y, ms) {
      const box = el.querySelector(".bfxl-tfx")
      if (!box) return
      const e = document.createElement("div")
      e.append(node)
      box.appendChild(e)
      e.animate([{ transform: `translate(${x}px,${y}px)`, opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: `translate(${x + 10}px,${y - 24}px)`, opacity: 0 }], { duration: ms, easing: "ease-out" }).onfinish = () => e.remove()
    }
    function townDone(skill, gains) {
      const id = ROOM_OF[skill]
      const b = el.querySelector(`.bfxl-bld[data-id="${id}"]`)
      if (!b) return
      gains.slice(0, 2).forEach((g, i) => {
        const n = document.createElement("span")
        n.append(svgUse("items", g.id), "+" + fmt(g.n))
        setTimeout(() => townPop(n, TOWN_X[id] + 12, 34, 1700), i * 300)
      })
      if (gains.some(g => ["sage", "legend", "meteor", "crate"].includes(rarity(g.id))))
        b.animate([{ filter: "none" }, { filter: "brightness(1.7) drop-shadow(0 0 8px #ffd75a)", transform: "translateX(-50%) scale(1.08)" }, { filter: "none" }], { duration: 1400 })
    }
    const STAY_MS = 600000
    const visitors = [] // { name, el, x, to, dir, until, next }
    function visitorLook(name) {
      const g = Object.values(guildChars).find(c => c?.name === name)
      if (g?.avatarHrid) return { avatar: shortId(g.avatarHrid), outfit: shortId(g.avatarOutfitHrid) }
      const prof = Looks.profileOf(name)
      if (prof?.avatar) return prof
      const doll = Doll.list("a_").map(k => k.slice(2)).filter(k => !k.startsWith("custom_"))
      const pool = doll.length ? doll : ["blue_person_1", "blue_person_2", "blue_person_3", "bunny_1", "bunny_2", "cat_1", "cat_2", "cat_3"]
      let h = 0
      for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
      const wear = ["tshirt_default", "suit_1", "suit_3", "suit_5", "dress_1", "dress_4", "dress_7", "mage_1", "mage_2", "ranger_1", "ranger_2", "warrior_1", "warrior_2", "pirate_1", "tshirt_milking", "tshirt_cooking", "uniform_crafting", "uniform_brewing"]
      return { avatar: pool[h % pool.length], outfit: wear[(h >>> 8) % wear.length] }
    }
    function restyleVisitors() {
      for (const v of visitors) v.el.firstChild.replaceChildren(heroBody(visitorLook(v.name)))
    }
    function townVisitor(m) {
      const name = m?.sName
      const strip = el?.querySelector(".bfxl-strip")
      if (!name || m.gm || name === Looks.me.name || !strip || !cfg.lifeTown) return
      const now = performance.now()
      const seen = visitors.find(v => v.name === name)
      if (seen) return (seen.until = now + STAY_MS)
      const e = document.createElement("div")
      e.className = "bfxl-tvis"
      e.appendChild(document.createElement("div")).appendChild(heroBody(visitorLook(name)))
      e.insertAdjacentHTML("beforeend", "<b></b>")
      e.lastChild.textContent = name
      strip.appendChild(e)
      const v = { name, el: e, until: now + STAY_MS, next: now + 15000 + Math.random() * 45000 }
      if (inTown() && visible()) {
        v.dir = Math.random() < 0.5 ? 1 : -1
        v.x = v.dir > 0 ? town.cam - 40 : town.cam + 380
        v.to = town.cam + 40 + Math.random() * 260
      } else {
        v.x = v.to = 20 + Math.random() * (townW - 40)
        v.dir = Math.random() < 0.5 ? 1 : -1
      }
      e.style.transform = `translateX(${v.x}px)`
      visitors.push(v)
    }
    function moveVisitors(now, dt) {
      for (let i = visitors.length - 1; i >= 0; i--) {
        const v = visitors[i]
        if (now > v.until) {
          v.el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 800 }).onfinish = () => v.el.remove()
          visitors.splice(i, 1)
          continue
        }
        if (now > v.next && Math.abs(v.to - v.x) < 1) {
          v.next = now + 15000 + Math.random() * 45000
          v.to = Math.max(20, Math.min(townW - 20, v.x + (Math.random() < 0.5 ? -1 : 1) * (20 + Math.random() * 60)))
        }
        const d = v.to - v.x
        const walking = Math.abs(d) >= 1
        if (walking) {
          v.dir = d > 0 ? 1 : -1
          v.x += v.dir * Math.min(Math.abs(d), 55 * dt)
        }
        const seen = v.x > town.cam - 60 && v.x < town.cam + 400
        put(v.el, "display", seen ? "" : "none")
        if (!seen) continue
        const bob = walking ? Math.round(-20 * Math.abs(Math.sin((now / 1000) * Math.PI * 3))) / 10 : 0
        put(v.el, "transform", `translate(${Math.round(v.x * 10) / 10}px,${bob}px)`)
        const cls = "bfxl-tvis" + (v.dir < 0 ? " l" : "") + (walking ? " go" : "")
        if (v.el.className !== cls) v.el.className = cls
      }
    }
    function walkIn() {
      if (!isLife(cur)) return
      walk.x = -60
      walk.moves.forEach(m => delete m.t0)
      if (!walk.moves.length) walk.moves.push({ to: workX(), work: true })
    }
    function townInput() {
      const box = el.querySelector(".bfxl-town")
      const moved = () => {
        town.free = true
        town.dragAt = performance.now()
      }
      box.addEventListener("pointerdown", e => {
        if (e.button || e.target.closest(".bfxl-pan,.bfxl-find")) return
        const x0 = e.clientX
        const cam0 = town.cam
        let drag = false
        let lx = x0
        let lt = performance.now()
        town.vel = 0
        const move = ev => {
          if (!drag && Math.abs(ev.clientX - x0) < 5) return
          if (!drag) {
            drag = town.dragging = true
            box.classList.add("drag")
          }
          const now = performance.now()
          const v = -(ev.clientX - lx) / curScale / Math.max(0.008, (now - lt) / 1000)
          town.vel = town.vel * 0.5 + v * 0.5
          lx = ev.clientX
          lt = now
          town.cam = cam0 - (ev.clientX - x0) / curScale
          moved()
        }
        const up = () => {
          removeEventListener("pointermove", move)
          removeEventListener("pointerup", up)
          removeEventListener("pointercancel", up)
          town.dragging = false
          box.classList.remove("drag")
          town.vel = performance.now() - lt > 80 ? 0 : Math.max(-1500, Math.min(1500, town.vel))
        }
        addEventListener("pointermove", move)
        addEventListener("pointerup", up)
        addEventListener("pointercancel", up)
      })
      box.addEventListener(
        "wheel",
        e => {
          const d = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 340 : 1)
          if (!d) return
          e.preventDefault()
          town.vel = 0
          town.cam += (d * 0.8) / curScale
          moved()
        },
        { passive: false },
      )
      for (const [cls, dir] of [["l", -1], ["r", 1]]) {
        const a = box.querySelector(".bfxl-pan." + cls)
        a.addEventListener("pointerdown", e => {
          e.preventDefault()
          e.stopPropagation()
          try {
            a.setPointerCapture(e.pointerId)
          } catch {}
          town.hold = dir
          town.vel = 0
        })
        for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) a.addEventListener(ev, () => (town.hold = 0))
      }
      box.querySelector(".bfxl-find").addEventListener("click", () => (town.free = false))
    }
    function put(n, k, v) {
      const c = (n.__bfx ||= {})
      if (c[k] === v) return
      c[k] = v
      n.style[k] = v
    }
    function townFrame(now) {
      const hero = el.querySelector(".bfxl-thero")
      if (!hero || cfg.lifeIcon) return
      const dt = Math.min(0.1, (now - (town.lastT || now)) / 1000)
      town.lastT = now
      const tr = town.trip
      let opacity = town.at === "gate" || SKILL_AT[town.at] ? 0 : 1
      let walking = false
      let facing = town.at === "home" ? -1 : 1
      if (tr) {
        if (tr.ms === undefined) {
          tr.x1 = restX(tr.to)
          tr.wait = tr.appear ? 450 : 0
          tr.ms = Math.max(600, Math.min(2600, (Math.abs(tr.x1 - tr.from) / 170) * 1000))
          tr.end = tr.to === "home" ? 0 : 380
        }
        const e = now - tr.t0
        const k = Math.max(0, Math.min(1, (e - tr.wait) / tr.ms))
        town.x = tr.from + (tr.x1 - tr.from) * k
        facing = tr.x1 < tr.from ? -1 : 1
        walking = e >= tr.wait && k < 1
        opacity = e < tr.wait ? e / tr.wait : k < 1 ? 1 : 1 - (e - tr.wait - tr.ms) / (tr.end || 1)
        if (k >= 1 && e - tr.wait - tr.ms >= tr.end) {
          town.at = tr.to
          town.trip = null
          ensure()
          if (!inTown()) walkIn()
          return
        }
      } else if (town.at !== "gate") town.x = restX(town.at)
      const maxCam = townW - 340
      const focus = tr || town.at === "home" ? town.x : TOWN_X[town.at]
      if (town.hold) {
        town.cam += town.hold * 320 * dt
        town.free = true
        town.dragAt = now
      } else if (town.free && !town.dragging) {
        town.cam += town.vel * dt
        town.vel *= Math.exp(-dt * 4)
      }
      if (!town.free) {
        const target = Math.max(0, Math.min(maxCam, focus - 170))
        town.cam = town.snap || Math.abs(target - town.cam) < 0.2 ? target : town.cam + (target - town.cam) * (1 - Math.exp(-dt * 7))
      } else if (Math.abs(town.vel) < 2) town.vel = 0
      town.cam = Math.max(0, Math.min(maxCam, town.cam))
      town.snap = false
      const box = el.querySelector(".bfxl-town")
      box.querySelector(".bfxl-pan.l").classList.toggle("on", town.cam > 1)
      box.querySelector(".bfxl-pan.r").classList.toggle("on", town.cam < maxCam - 1)
      const find = box.querySelector(".bfxl-find")
      const side = focus < town.cam + 12 ? "l" : focus > town.cam + 328 ? "r" : ""
      find.classList.toggle("on", !!side)
      if (side) {
        const k = side + (isLife(cur) ? skillOf(cur.actionHrid) : cur ? "combat" : "house")
        if (find.dataset.k !== k) {
          find.dataset.k = k
          find.className = "bfxl-find on " + side
          find.innerHTML = ""
          find.append(side === "l" ? "◂" : "", isLife(cur) ? svgUse("skills", skillOf(cur.actionHrid)) : svgUse("misc", cur ? "combat" : "house"), side === "r" ? "▸" : "")
          find.title = L("回到角色", "Back to the hero")
        }
      }
      const ring = el.querySelector(".bfxl-tring")
      const working = !tr && isLife(cur) && SKILL_AT[town.at]
      ring?.classList.toggle("on", !!working)
      if (working) {
        const d = dur()
        let t = (now - cycleAt) / (d * 1000)
        if (t > 1.6) {
          cycleAt = now
          t = 0
        }
        put(ring, "left", TOWN_X[town.at] + "px")
        put(ring, "background", `conic-gradient(#7fd0ff ${Math.round(Math.min(1, t) * 120) * 3}deg,#2b3350d0 0)`)
        put(el.querySelector(".bfxl-bar i"), "width", Math.round(Math.min(100, t * 100) * 2) / 2 + "%")
        const sec = d.toFixed(2) + "s"
        const lab = el.querySelector(".bfxl-bar span")
        if (lab.textContent !== sec) lab.textContent = sec
      }
      moveVisitors(now, dt)
      const cam = Math.round(town.cam * 10) / 10
      put(el.querySelector(".bfxl-strip"), "transform", `translateX(${-cam}px)`)
      put(box, "backgroundPositionX", Math.round(-(cam / Math.max(1, maxCam)) * (TOWN_BG_W - 340) * 10) / 10 + "px")
      put(hero, "left", Math.round(town.x * 10) / 10 + "px")
      put(hero, "opacity", String(Math.round(Math.max(0, Math.min(1, opacity)) * 50) / 50))
      const bob = walking ? Math.round(-30 * Math.abs(Math.sin((now / 1000) * Math.PI * 4))) / 10 : 0
      put(hero.firstChild, "transform", `translateY(${bob}px) scale(.62) scaleX(${facing})`)
      const goal = tr?.to || (working ? town.at : null)
      if (town.goal !== goal) {
        town.goal = goal
        for (const b of el.querySelectorAll(".bfxl-bld")) b.classList.toggle("here", b.dataset.id === goal)
      }
      if (!tr && now - town.zAt > 1700) {
        town.zAt = now
        if (town.at === "home") townPop("z", town.x + 4, 72, 1800)
        else if (town.at === "gate") townPop(sheet("misc") ? svgUse("misc", "combat") : "⚔", TOWN_X.gate - 10, 40, 2200)
      }
    }
    function frame() {
      raf = 0
      if (!visible() || cfg.lifeMin) return
      if (inTown()) {
        raf = requestAnimationFrame(frame)
        return townFrame(performance.now())
      }
      if (!isLife(cur)) return
      raf = requestAnimationFrame(frame)
      const skill = skillOf(cur.actionHrid)
      const style = SKILL[skill][3]
      const d = dur()
      let t = (performance.now() - cycleAt) / (d * 1000)
      if (t > 1.6) {
        cycleAt = performance.now()
        t = 0
      }
      if (layoutDirty && !cfg.lifeIcon) relayout()
      if (cfg.lifeIcon) {
        el.querySelector(".bfxl-ico").style.background = `conic-gradient(#7fd0ff ${Math.min(1, t) * 360}deg,#2b3350 0)`
        return
      }
      const move = held && TOOL_MOVE[held.kind]
      const n = Math.max(1, Math.min(8, Math.round(d / (move ? move[0] : style === "stitch" ? 0.8 : 1.7))))
      const sub = Math.min(t, 1) * n
      const f = t >= 1 ? 0.999 : sub % 1
      const now = performance.now()
      const hero = el.querySelector(".bfxl-hero")
      const m = walk.moves[0]
      let facing = 1
      let walking = false
      if (m) {
        if (m.t0 === undefined) {
          m.t0 = now
          m.from = walk.x
          if (typeof m.to === "function") m.to = m.to()
          m.ms = Math.max(120, (Math.abs(m.to - m.from) / (m.speed || 150)) * 1000)
          setCarry(m.carry)
        }
        const k = Math.min(1, (now - m.t0) / m.ms)
        walk.x = m.from + (m.to - m.from) * k
        walking = true
        if (m.to < m.from) facing = -1
        if (k >= 1) {
          walk.moves.shift()
          if (m.carry) dropCarry()
          m.then?.()
        }
      }
      if (hero) {
        hero.style.left = walk.x + "px"
        const bob = walking ? -3 * Math.abs(Math.sin((now / 1000) * Math.PI * 4)) : -2 * Math.abs(Math.sin(Math.PI * f))
        hero.style.transform = `translateY(${bob}px) scaleX(${facing})`
      }
      const tool = el.querySelector(".bfxl-hero > .bfxl-tool")
      if (walking) {
        if (tool) tool.style.transform = move ? `rotate(${(toolPose(held.kind, 0)[0] ?? held.geo[2]) - held.geo[2]}deg)` : ""
        lastF = f
      } else if (tool && move) {
        const [dir, x, y, turn] = toolPose(held.kind, f)
        const rot = (dir === null ? 0 : dir - held.geo[2]) + turn
        tool.style.transform = `translate(${x}px,${y}px) rotate(${rot}deg)`

      } else if (tool) {
        const [rot, x, y] = pose(style, f)
        tool.style.transform = `translate(${x}px,${y}px) rotate(${rot}deg)`
      }
      idlePose(now)
      const work = el.querySelector(".bfxl-work")
      if (work) work.style.transform = `translateY(${3 * Math.sin(performance.now() / 500)}px)`
      if (work && work.childElementCount > 1) {
        const k = Math.floor(performance.now() / 180) % work.childElementCount
        ;[...work.children].forEach((c, i) => (c.style.visibility = i === k ? "visible" : "hidden"))
      }
      if (work && (SKILL[skill][2] === "make" || SKILL[skill][2] === "alchemy")) work.style.opacity = 0.3 + 0.6 * Math.min(1, t)
      if (work && skill === "enhancing") {
        const c = enhTint(enhLevel + 1)
        const k = Math.min(1, t)
        work.style.filter = `drop-shadow(0 0 ${3 + 9 * k}px ${c}) drop-shadow(0 0 ${2 + 4 * k}px #fff) brightness(${1 + 0.35 * k})`
        const orbit = el.querySelector(".bfxl-orbit")
        if (orbit) orbit.style.animationDuration = 2.4 - 1.6 * k + "s"
      }
      const bar = el.querySelector(".bfxl-bar i")
      bar.style.width = Math.min(100, t * 100) + "%"
      el.querySelector(".bfxl-bar span").textContent = d.toFixed(2) + "s"
      animateMembers(now)
      const hitAt = move ? move[1] : HIT[style]
      if (!members.length && !walking && t < 1 && f >= hitAt && lastF < hitAt) hit(skill, move ? move[2] : style)
      lastF = t >= 1 ? 1 : f
    }
    function targetAt() {
      const s = el.querySelector(".bfxl-scene").getBoundingClientRect()
      const r = el.querySelector(".bfxl-target").getBoundingClientRect()
      const k = curScale
      return [(r.left - s.left + r.width / 2) / k, (r.top - s.top + r.height / 2) / k]
    }
    function hornWave() {
      const hero = el.querySelector(".bfxl-hero")
      const work = el.querySelector(".bfxl-work") || tstage?.project
      if (!hero || !work) return
      const s = el.querySelector(".bfxl-scene").getBoundingClientRect()
      const k = curScale
      const a = ((-32 * Math.PI) / 180)
      const r = (TOOL_REACH.enhancer || 44) * 0.85
      const bx = hero.offsetLeft + HAND[0] + Math.cos(a) * r
      const by = hero.offsetTop + HAND[1] + Math.sin(a) * r
      const w = work.getBoundingClientRect()
      const tx = (w.left - s.left + w.width / 2) / k
      const ty = (w.top - s.top + w.height / 2) / k
      for (let i = 0; i < 3; i++) {
        const ring = fxEl("bfxl-wave", `border-color:${enhTint(enhLevel + 1)};box-shadow:0 0 6px ${enhTint(enhLevel + 1)}`)
        ring.animate(
          [
            { transform: `translate(${bx - 8}px,${by - 8}px) scale(.4)`, opacity: 0 },
            { transform: `translate(${bx - 8}px,${by - 8}px) scale(.8)`, opacity: 1, offset: 0.15 },
            { transform: `translate(${tx - 8}px,${ty - 8}px) scale(1.8)`, opacity: 0 },
          ],
          { duration: 620, delay: i * 120, easing: "ease-out", fill: "backwards" },
        ).onfinish = gone(ring)
      }
      const len = Math.hypot(tx - bx, ty - by)
      const bc = enhTint(enhLevel + 1)
      const beam = fxEl("bfxl-beam", `width:${len}px;transform:translate(${bx}px,${by - 3}px) rotate(${Math.atan2(ty - by, tx - bx)}rad);background:linear-gradient(90deg,transparent,${bc} 20%,#fff 60%,${bc});box-shadow:0 0 ${6 + 2 * enhStage(enhLevel + 1)}px ${bc}`)
      beam.animate([{ opacity: 0, clipPath: "inset(0 100% 0 0)" }, { opacity: 1, clipPath: "inset(0 0 0 0)", offset: 0.35 }, { opacity: 0, clipPath: "inset(0 0 0 60%)" }], { duration: 520, easing: "ease-out" }).onfinish = gone(beam)
      later(450, () => burst("enhancing", tx, ty, 4))
    }
    function itemAt() {
      const work = el.querySelector(".bfxl-work")
      if (!work) return targetAt()
      const s = el.querySelector(".bfxl-scene").getBoundingClientRect()
      const w = work.getBoundingClientRect()
      const k = curScale
      return [(w.left - s.left + w.width / 2) / k, Math.max(44, (w.top - s.top + w.height / 2) / k)]
    }
    function enhSuccess(b, a) {
      const [x, y] = itemAt()
      const st = enhStage(a)
      const c = enhColor(a)
      const work = el.querySelector(".bfxl-work")
      const f = fxEl("bfxl-flash")
      f.animate([{ transform: `translate(${x - 60}px,${y - 60}px) scale(.2)`, opacity: 1 }, { transform: `translate(${x - 60}px,${y - 60}px) scale(${1 + 0.15 * st})`, opacity: 0 }], { duration: 450, easing: "ease-out" }).onfinish = gone(f)
      if (st >= 1) {
        const rays = fxEl("bfxl-rays", `left:${x - 60}px;top:${y - 60}px;background:repeating-conic-gradient(${c}aa 0 10deg,transparent 10deg 30deg)`)
        if (st >= 5) rays.style.animation = "bfxl-hue 1s linear infinite"
        rays.animate([{ transform: "rotate(0) scale(.2)", opacity: 0 }, { transform: `rotate(40deg) scale(${0.8 + 0.1 * st})`, opacity: 1, offset: 0.2 }, { transform: "rotate(150deg) scale(1.1)", opacity: 0 }], { duration: 1200 + 150 * st }).onfinish = gone(rays)
      }
      const r = fxEl("bfxl-ring", `border-color:${c};box-shadow:0 0 10px ${c}`)
      r.animate([{ transform: `translate(${x - 40}px,${y - 12}px) scale(.2)`, opacity: 1 }, { transform: `translate(${x - 40}px,${y - 12}px) scale(2.4,1.6)`, opacity: 0 }], { duration: 700, easing: "ease-out" }).onfinish = gone(r)
      work?.animate([{ transform: "scale(1)" }, { transform: "scale(1.35) rotate(-8deg)" }, { transform: "scale(1)" }], { duration: 500, easing: "ease-out" })
      const num = fxEl("bfxl-num", `color:${c};text-shadow:0 0 10px ${c},0 0 4px #fff,0 2px 3px #000`)
      num.textContent = "+" + a
      if (st >= 5) num.style.animation = "bfxl-hue 1s linear infinite"
      num.animate([{ transform: `translate(${x - 70}px,${y - 20}px) scale(.3)`, opacity: 0 }, { transform: `translate(${x - 70}px,${y - 34}px) scale(${1.2 + 0.1 * st})`, opacity: 1, offset: 0.25 }, { transform: `translate(${x - 70}px,${y - 36}px) scale(1)`, opacity: 1, offset: 0.75 }, { transform: `translate(${x - 70}px,${y - 44}px) scale(1)`, opacity: 0 }], { duration: 1600, easing: "ease-out" }).onfinish = gone(num)
      burst("enhancing", x, y, 10 + 4 * st, st >= 1)
      if (st >= 2) later(250, () => burst("enhancing", x, y - 10, 6 + 2 * st, true))
      if (st >= 5) {
        FX.fireworks ||= [["#ff4d4d", "#ffb84d", "#fff04d", "#4dff88", "#4dc3ff", "#b84dff"], "spark"]
        for (let i = 0; i < 5; i++) later(300 + i * 280, () => burst("fireworks", x + (Math.random() - 0.5) * 150, y - 10 + (Math.random() - 0.5) * 50, 12, true))
      }
      if (a >= 10) {
        const dim = fxEl("bfxl-dim")
        dim.animate([{ opacity: 0 }, { opacity: 0.5, offset: 0.15 }, { opacity: 0.5, offset: 0.7 }, { opacity: 0 }], { duration: 2200 }).onfinish = gone(dim)
        const pillar = fxEl("bfxl-pillar", `left:${x - 22}px;background:linear-gradient(90deg,transparent,${c}cc 30%,#fff 50%,${c}cc 70%,transparent)`)
        pillar.animate([{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(1)", opacity: 1, offset: 0.15 }, { transform: "scaleY(1)", opacity: 0 }], { duration: 1800 }).onfinish = gone(pillar)
        shake(3, 350)
      }
      if (a - b >= 2) return blessShow(b, a, x, y)
      const b2 = banner(L(`强化成功 +${a}`, `Success +${a}`), c)
      if (a >= 15) b2?.classList.add("rainbow")
    }
    function blessShow(b, a, x, y) {
      const fu = fxEl("bfxl-fu")
      fu.innerHTML = "<span>福</span>"
      fu.animate(
        [
          { transform: `translate(${x - 22}px,${y - 70}px) rotate(45deg) scale(.3) rotateY(0)`, opacity: 0 },
          { transform: `translate(${x - 22}px,${y - 24}px) rotate(45deg) scale(1.2) rotateY(360deg)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${x - 22}px,${y - 22}px) rotate(45deg) scale(1) rotateY(360deg)`, opacity: 1, offset: 0.7 },
          { transform: `translate(${x - 22}px,${y - 22}px) rotate(45deg) scale(1.7) rotateY(360deg)`, opacity: 0 },
        ],
        { duration: 1500, easing: "ease-out" },
      ).onfinish = gone(fu)
      later(1050, () => {
        const fx = el.querySelector(".bfxl-fx")
        for (let i = 0; i < 18; i++) {
          const coin = document.createElement("i")
          coin.style.cssText = "width:9px;height:9px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#fff6b0,#ffd23a 45%,#c98a00);box-shadow:0 0 4px #ffcf40"
          fx.appendChild(coin)
          const ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.8
          const v = 40 + Math.random() * 45
          const ex = x + Math.cos(ang) * v
          coin.animate(
            [
              { transform: `translate(${x}px,${y - 30}px) scaleX(1)`, opacity: 1 },
              { transform: `translate(${(x + ex) / 2}px,${y - 30 + Math.sin(ang) * v}px) scaleX(.2)`, opacity: 1, offset: 0.4 },
              { transform: `translate(${ex}px,${y + 40}px) scaleX(1)`, opacity: 0 },
            ],
            { duration: 900 + Math.random() * 400, easing: "ease-in" },
          ).onfinish = gone(coin)
        }
      })
      ;[b + 1, a].forEach((n, i) =>
        later(300 + i * 450, () => {
          const num = fxEl("bfxl-num", `color:${enhColor(n)};text-shadow:0 0 8px #ff3b30,0 0 4px #ffd75a,0 2px 3px #000`)
          num.textContent = "+" + n + (i ? "!!" : "!")
          num.animate([{ transform: `translate(${x - 80 + i * 14}px,${y - 14}px) scale(.3)`, opacity: 0 }, { transform: `translate(${x - 80 + i * 14}px,${y - 30 - i * 6}px) scale(1.3)`, opacity: 1, offset: 0.3 }, { transform: `translate(${x - 80 + i * 14}px,${y - 38 - i * 6}px) scale(1)`, opacity: 0 }], { duration: 1100, easing: "ease-out" }).onfinish = gone(num)
        }),
      )
      FX.firecracker ||= [["#ff3b30", "#ffd75a", "#ff8a1a", "#fff"], "spark"]
      for (let i = 0; i < 4; i++) later(200 + i * 260, () => burst("firecracker", x + (Math.random() - 0.5) * 120, y - 20 + (Math.random() - 0.5) * 40, 9, true))
      const bn = banner(L(`福气！+${b} → +${a}`, `Blessed! +${b} → +${a}`), "#ffd75a")
      bn?.classList.add("bless")
    }
    function enhFail(b, a, prot) {
      const [x, y] = itemAt()
      const st = enhStage(b)
      const work = el.querySelector(".bfxl-work")
      if (prot) {
        const sh = fxEl("bfxl-shield")
        sh.animate([{ transform: `translate(${x - 26}px,${y - 26}px) scale(.5)`, opacity: 0 }, { transform: `translate(${x - 26}px,${y - 26}px) scale(1.1)`, opacity: 1, offset: 0.2 }, { transform: `translate(${x - 26}px,${y - 26}px) scale(1)`, opacity: 0.8, offset: 0.7 }, { transform: `translate(${x - 26}px,${y - 26}px) scale(1.3)`, opacity: 0 }], { duration: 1000 }).onfinish = gone(sh)
      }
      const f = fxEl("bfxl-flash", "background:radial-gradient(circle,#ff6a5a 0%,#ff2a2a66 40%,transparent 70%)")
      f.animate([{ transform: `translate(${x - 60}px,${y - 60}px) scale(.3)`, opacity: 1 }, { transform: `translate(${x - 60}px,${y - 60}px) scale(1.2)`, opacity: 0 }], { duration: 450 }).onfinish = gone(f)
      work?.animate([0, 1, 2, 3, 4, 5, 6].map(i => ({ transform: i === 6 ? "none" : `translateX(${(i % 2 ? -1 : 1) * 7 * (1 - i / 6)}px) rotate(${(i % 2 ? 1 : -1) * 10 * (1 - i / 6)}deg)` })), { duration: 480 })
      FX.smoke ||= [["#555a", "#777a", "#333a"], "puff"]
      burst("smoke", x, y, 6 + 3 * st, true)
      if (a < b) {
        const num = fxEl("bfxl-num", "color:#ff6a5a;text-shadow:0 0 6px #f00,0 2px 3px #000")
        num.textContent = "+" + b
        num.animate([{ transform: `translate(${x - 30}px,${y - 46}px) scale(1.2)`, opacity: 1 }, { transform: `translate(${x - 30}px,${y + 10}px) scale(.7) rotate(18deg)`, opacity: 0 }], { duration: 900, easing: "ease-in" }).onfinish = gone(num)
      }
      shake(1 + st, 250 + 50 * st)
      banner(a < b ? L(`失败 +${b} → +${a}`, `Failed +${b} → +${a}`) + (prot ? L("（保护）", " (protected)") : "") : L("强化失败", "Failed"), "#ff7a6a")
    }
    function hit(skill, style) {
      if (held?.kind === "enhancer") hornWave()
      if (skill === "foraging" && !walk.moves.length && Math.random() < 0.6) {
        const base = workX()
        walk.moves.push({ to: base - 4 - Math.random() * 18, speed: 110 }, { to: base, work: true, speed: 110 })
      }
      const target = el.querySelector(".bfxl-target")
      const kind = SKILL[skill][2]
      if ((style === "chop" || style === "squeeze") && !posed)
        target.animate(
          skill === "woodcutting" ? [{ transform: "rotate(0)" }, { transform: "rotate(-4deg)" }, { transform: "rotate(2deg)" }, { transform: "rotate(0)" }] : [{ transform: "translateX(0)" }, { transform: "translateX(3px)" }, { transform: "translateX(-2px)" }, { transform: "translateX(0)" }],
          { duration: 260 },
        )
      if (posed) setPose(posed.kind === "cow" ? "milked" : "hit", posed.kind === "cow" ? 500 : 260)
      const [cx, cy] = targetAt()
      burst(skill, cx - (kind === "gather" ? 30 : 10), cy + (kind === "gather" ? 0 : -20), style === "stir" || style === "pour" ? 3 : 5)
    }
    function burst(skill, x, y, count, big) {
      const fx = el.querySelector(".bfxl-fx")
      if (!fx || fx.childElementCount > 70) return
      const [colors, shape] = FX[skill] || FX.enhancing
      for (let i = 0; i < count; i++) {
        const p = document.createElement("i")
        const c = colors[(Math.random() * colors.length) | 0]
        const s = (big ? 5 : 3) + Math.random() * 4
        const round = shape === "chip" ? "1px" : shape === "leaf" ? "60% 0" : "50%"
        p.style.cssText = `width:${s}px;height:${shape === "drop" ? s * 1.4 : s}px;background:${shape === "bubble" ? "transparent" : c};border:${shape === "bubble" ? "1.5px solid " + c : "0"};border-radius:${round};box-shadow:${shape === "spark" ? "0 0 6px " + c : "none"}`
        fx.appendChild(p)
        const up = shape === "puff" || shape === "bubble"
        const a = up ? -Math.PI / 2 + (Math.random() - 0.5) * 0.9 : -Math.PI / 2 + (Math.random() - 0.5) * 2.6
        const v = (big ? 70 : 34) + Math.random() * 30
        const ex = x + Math.cos(a) * v
        const ey = y + Math.sin(a) * v + (up ? 0 : 40)
        p.animate(
          [
            { transform: `translate(${x}px,${y}px) scale(1)`, opacity: 1 },
            { transform: `translate(${(x + ex) / 2}px,${y + Math.sin(a) * v * 0.8}px) scale(${up ? 1.6 : 1}) rotate(${Math.random() * 360}deg)`, opacity: 0.9, offset: 0.45 },
            { transform: `translate(${ex}px,${ey}px) scale(${up ? 2.2 : 0.6})`, opacity: 0 },
          ],
          { duration: (up ? 1100 : 650) + Math.random() * 250, easing: "ease-out" },
        ).onfinish = () => p.remove()
      }
    }
    function pop(html, x, y, dx, dy, ms, opts = {}) {
      const fx = el.querySelector(".bfxl-fx")
      if (!fx) return
      const p = document.createElement("div")
      p.className = "bfxl-pop"
      if (opts.icon) p.appendChild(svgUse("items", opts.icon))
      const t = document.createElement("span")
      t.textContent = html
      t.style.color = opts.color || "#fff"
      t.style.fontSize = (opts.size || 13) + "px"
      p.appendChild(t)
      if (opts.glow) p.style.filter = `drop-shadow(0 0 6px ${opts.glow})`
      fx.appendChild(p)
      p.animate(
        [
          { transform: `translate(${x}px,${y}px) scale(${opts.from ?? 0.6})`, opacity: 0 },
          { transform: `translate(${x}px,${y - 8}px) scale(1)`, opacity: 1, offset: 0.15 },
          { transform: `translate(${x + dx * 0.6}px,${y + dy * 0.6}px) scale(1)`, opacity: 1, offset: 0.7 },
          { transform: `translate(${x + dx}px,${y + dy}px) scale(0.85)`, opacity: 0 },
        ],
        { duration: ms, delay: opts.delay || 0, easing: "ease-out", fill: "backwards" },
      ).onfinish = () => p.remove()
    }
    function banner(text, color) {
      const fx = el.querySelector(".bfxl-fx")
      const b = document.createElement("div")
      b.className = "bfxl-banner"
      b.textContent = text
      if (color) b.style.color = color
      fx.appendChild(b)
      b.animate(
        [
          { transform: "scale(.4)", opacity: 0 },
          { transform: "scale(1.15)", opacity: 1, offset: 0.12 },
          { transform: "scale(1)", opacity: 1, offset: 0.25 },
          { transform: "scale(1)", opacity: 1, offset: 0.8 },
          { transform: "translateY(-14px)", opacity: 0 },
        ],
        { duration: 2200, easing: "ease-out" },
      ).onfinish = () => b.remove()
      return b
    }
    function fxEl(cls, css) {
      const e = document.createElement("div")
      e.className = cls
      if (css) e.style.cssText = css
      el.querySelector(".bfxl-fx").appendChild(e)
      return e
    }
    const gone = e => () => e.remove()
    function bigItem(id, x, y, size, glow, ms, rise = 40) {
      const b = fxEl("bfxl-big", `width:${size}px;height:${size}px;filter:drop-shadow(0 0 8px ${glow}) drop-shadow(0 0 3px ${glow})`)
      b.appendChild(svgUse("items", id))
      b.animate(
        [
          { transform: `translate(${x - size / 2}px,${y - size / 2}px) scale(.2)`, opacity: 0 },
          { transform: `translate(${x - size / 2}px,${y - size / 2 - rise * 0.8}px) scale(1.15)`, opacity: 1, offset: 0.2 },
          { transform: `translate(${x - size / 2}px,${y - size / 2 - rise}px) scale(1)`, opacity: 1, offset: 0.8 },
          { transform: `translate(${x - size / 2}px,${y - size / 2 - rise - 10}px) scale(.9)`, opacity: 0 },
        ],
        { duration: ms, easing: "ease-out" },
      ).onfinish = gone(b)
      return b
    }
    function shake(px, ms) {
      px *= cfg.shakeK
      if (!px) return
      el.querySelector(".bfxl-view").animate(
        [0, 1, 2, 3, 4, 5].map(i => ({ transform: i === 5 ? "none" : `translate(${(i % 2 ? -1 : 1) * px * (1 - i / 5)}px,${(i % 3 - 1) * px * 0.6}px)` })),
        { duration: ms },
      )
    }
    function rareShow(g, skill, cx, cy) {
      const kind = rarity(g.id)
      const label = `${rareName(g.id)}${g.n > 1 ? " ×" + g.n : ""}`
      if (posed) setPose(posed.kind === "cow" ? "startled" : "leaves", 1400)
      if (kind === "crate") {
        const k = /large/.test(g.id) ? 1.3 : /medium/.test(g.id) ? 1.15 : 1
        bigItem(g.id, cx, cy - 20, 34 * k, "#ffb300", 2200)
        burst(skill, cx, cy - 30, Math.round(14 * k), true)
        banner(L("稀有掉落！", "Rare drop!") + " " + label)
      } else if (kind === "meteor") {
        const gx = cx - 18
        const gy = cy + 34
        const m = fxEl("bfxl-meteor")
        m.animate([{ transform: "translate(330px,-40px) rotate(-35deg)" }, { transform: `translate(${gx}px,${gy - 8}px) rotate(-35deg)` }], { duration: 650, easing: "cubic-bezier(.5,0,1,1)" }).onfinish = () => {
          m.remove()
          const f = fxEl("bfxl-flash")
          f.animate([{ transform: `translate(${gx - 60}px,${gy - 60}px) scale(.2)`, opacity: 1 }, { transform: `translate(${gx - 60}px,${gy - 60}px) scale(1.6)`, opacity: 0 }], { duration: 500, easing: "ease-out" }).onfinish = gone(f)
          const r = fxEl("bfxl-ring")
          r.animate([{ transform: `translate(${gx - 40}px,${gy - 12}px) scale(.2,.2)`, opacity: 1 }, { transform: `translate(${gx - 40}px,${gy - 12}px) scale(2.2,1.2)`, opacity: 0 }], { duration: 700, easing: "ease-out" }).onfinish = gone(r)
          shake(5, 420)
          FX.dust ||= [["#c9a77a", "#8b6b4a", "#e8d3b0"], "chip"]
          burst("dust", gx, gy, 18, true)
          burst("cheesesmithing", gx, gy - 6, 10, true)
          bigItem(g.id, gx, gy - 20, 40, "#ff8a3c", 2400, 30)
          banner(L("天降陨石！", "Meteorite!") + " " + label, "#ffb070")
        }
      } else if (kind === "legend") {
        const dim = fxEl("bfxl-dim")
        dim.animate([{ opacity: 0 }, { opacity: 0.6, offset: 0.15 }, { opacity: 0.6, offset: 0.8 }, { opacity: 0 }], { duration: 4200 }).onfinish = gone(dim)
        const pillar = fxEl("bfxl-pillar", `left:${cx - 22}px`)
        pillar.animate([{ transform: "scaleY(0)", opacity: 0 }, { transform: "scaleY(1)", opacity: 1, offset: 0.12 }, { transform: "scaleY(1)", opacity: 0.9, offset: 0.75 }, { transform: "scaleY(1)", opacity: 0 }], { duration: 4000 }).onfinish = gone(pillar)
        later(350, () => {
          const rays = fxEl("bfxl-rays", `left:${cx - 60}px;top:${cy - 100}px`)
          rays.animate([{ transform: "rotate(0) scale(.3)", opacity: 0 }, { transform: "rotate(60deg) scale(1)", opacity: 1, offset: 0.2 }, { transform: "rotate(240deg) scale(1)", opacity: 1, offset: 0.85 }, { transform: "rotate(280deg) scale(1.2)", opacity: 0 }], { duration: 3600 }).onfinish = gone(rays)
          bigItem(g.id, cx, cy - 10, 48, "#fff3a0", 3600, 30)
          for (let i = 0; i < 6; i++) later(i * 450, () => burst("enhancing", cx + (Math.random() - 0.5) * 80, cy - 50 - Math.random() * 20, 6, true))
          const b = banner(L("传说掉落！", "Legendary!") + " " + label, "#fff")
          b?.classList.add("rainbow")
        })
      } else if (kind === "sage") {
        const full = true
        const ms = full ? 4200 : 2600
        const ccx = cx
        const ccy = cy + 30
        for (const [cls, sz, turn] of [["bfxl-circle", 150, 1], ["bfxl-circle inner", 100, -1]]) {
          const c = fxEl(cls, `width:${sz}px;height:${sz}px;left:${ccx - sz / 2}px;top:${ccy - sz / 2}px`)
          c.animate([{ transform: "scaleY(.35) rotate(0) scale(.2)", opacity: 0 }, { transform: `scaleY(.35) rotate(${turn * 90}deg) scale(1)`, opacity: 1, offset: 0.2 }, { transform: `scaleY(.35) rotate(${turn * 400}deg) scale(1)`, opacity: 1, offset: 0.85 }, { transform: `scaleY(.35) rotate(${turn * 460}deg) scale(1.3)`, opacity: 0 }], { duration: ms }).onfinish = gone(c)
        }
        const dim = fxEl("bfxl-dim", "background:#2a0018")
        dim.animate([{ opacity: 0 }, { opacity: 0.55, offset: 0.2 }, { opacity: 0.55, offset: 0.8 }, { opacity: 0 }], { duration: ms }).onfinish = gone(dim)
        const fx = el.querySelector(".bfxl-fx")
        for (let i = 0; i < (full ? 26 : 14); i++) {
          const p = document.createElement("i")
          const c = i % 3 ? "#ff3d6e" : "#ffd75a"
          p.style.cssText = `width:5px;height:5px;border-radius:50%;background:${c};box-shadow:0 0 6px ${c}`
          fx.appendChild(p)
          const a0 = Math.random() * Math.PI * 2
          const frames = []
          for (let k = 0; k <= 8; k++) {
            const r = 90 * (1 - k / 8)
            const a = a0 + k * 0.7
            frames.push({ transform: `translate(${ccx + Math.cos(a) * r}px,${cy - 10 + Math.sin(a) * r * 0.6}px)`, opacity: k === 8 ? 0 : 1 })
          }
          p.animate(frames, { duration: 900 + Math.random() * 500, delay: Math.random() * (full ? 900 : 500), easing: "ease-in", fill: "backwards" }).onfinish = gone(p)
        }
        later(full ? 1500 : 1000, () => {
          const f = fxEl("bfxl-flash", "background:radial-gradient(circle,#fff 0%,#ffd0dc 35%,transparent 70%)")
          f.animate([{ transform: `translate(${ccx - 60}px,${cy - 70}px) scale(.3)`, opacity: 1 }, { transform: `translate(${ccx - 60}px,${cy - 70}px) scale(2.2)`, opacity: 0 }], { duration: 600, easing: "ease-out" }).onfinish = gone(f)
          shake(full ? 4 : 2, 350)
          const st = bigItem(g.id, ccx, cy - 10, full ? 52 : 38, "#ff2d55", ms - (full ? 1500 : 1000), 26)
          st.animate([{ filter: "drop-shadow(0 0 4px #ff2d55) drop-shadow(0 0 2px #ffd75a)" }, { filter: "drop-shadow(0 0 14px #ff2d55) drop-shadow(0 0 6px #ffd75a)" }], { duration: 500, iterations: 8, direction: "alternate" })
          burst("alchemy", ccx, cy - 20, full ? 20 : 10, true)
          const b = banner(full ? L("贤者之石！", "Philosopher's Stone!") : label, "#ff6b8b")
          b?.classList.add("sage")
        })
      }
    }
    function play({ skill, gains, costs, exp, ups, enh, action }) {
      lastPlayAt = performance.now()
      setScene()
      const key = sceneKey
      const kind = SKILL[skill][2]
      const [cx, cy] = targetAt()
      const target = el.querySelector(".bfxl-target")
      let delay = 0
      if (kind === "make") {
        if (el.querySelector(".bfxl-mat")) useMaterials(0, kind, gains, key)
        else costs.forEach((c, i) => pop("-" + fmt(c.n), 100, 60 + i * 6, cx - 120, cy - 70, 650, { icon: c.id, color: "#ffb0a0", size: 11, delay: i * 90, from: 1 }))
        delay = 420
        target.animate([{ transform: "scale(1)" }, { transform: "scale(1.08,0.94)" }, { transform: "scale(1)" }], { duration: 300, delay })
      }
      if (kind === "enhancing" || kind === "alchemy") useMaterials(150, kind, gains, key)
      if (kind === "enhancing") {
        const [b, a] = enh
        showEnh()
        if (a > b) enhSuccess(b, a)
        else enhFail(b, a, a === b - 1 && b >= (action.enhancingProtectionMinLevel || Infinity))
      }
      if (kind === "alchemy") {
        const ok = gains.length > 0
        if (!gains.some(g => rarity(g.id) === "sage")) banner(ok ? L("炼金成功", "Success") : L("炼金失败", "Failed"), ok ? "#ffe27a" : "#ff7a6a")
        if (ok) burst("alchemy", cx, cy - 20, 14, true)
        delay = 300
      }
      const shown = kind === "enhancing" ? gains.filter(g => g.id !== hashItem(action.primaryItemHash)?.id) : gains
      const order = ["sage", "legend", "meteor", "crate"]
      const star = shown.filter(g => order.includes(rarity(g.id))).sort((a, b) => order.indexOf(rarity(a.id)) - order.indexOf(rarity(b.id)))[0]
      shown
        .filter(g => g !== star)
        .slice(0, 5)
        .forEach((g, i) => {
          const minor = rarity(g.id) === "minor"
          pop("+" + fmt(g.n), cx - 16 + i * 10, cy - 30, 60 - i * 6, -70, 1500, {
            icon: g.id,
            delay: delay + i * 160,
            color: minor ? "#8ff0e0" : "#fff",
            glow: minor ? "#3fe0c8" : null,
          })
        })
      if (star) later(delay + 250, () => key === sceneKey && rareShow(star, skill, cx, cy))
      if ((kind === "gather" || (kind === "make" && !staged)) && gains.length && (dur() >= 2.5 || ++walk.carried % 3 === 0)) {
        const main = gains.find(g => !MINOR.test(g.id) && !RARE.test(g.id)) || gains[0]
        later(delay + 300, () => key === sceneKey && carryOut(main.id))
      }
      if (posed && !star) setPose(posed.kind === "cow" ? "happy" : "rustle", 900)
      if (exp > 0) pop(`+${exp >= 100 ? fmt(exp) : +exp.toFixed(1)} ${L("经验", "XP")}`, 46, 26, 0, -24, 1300, { color: "#9fd3ff", size: 11, delay: delay + 200 })
      for (const [s, lv] of ups) later(delay + 500, () => key === sceneKey && banner(`${SKILL[s] ? L(SKILL[s][0], SKILL[s][1]) : s} Lv.${lv}`))
    }
    setInterval(() => {
      trialTick()
      ensure()
      roomTick()
      if (el && !cfg.lifePos) place()
      if (raf === 0 && visible() && !cfg.lifeMin && (isLife(cur) || inTown())) raf = requestAnimationFrame(frame)
    }, 1000)
    return { onMessage, ensure }
  })()

  const MONSTERS = {"abyssal_imp":["深渊小鬼","magic","fire"],"acrobat":["杂技师","smash","physical"],"alligator":["夏洛克","slash","physical"],"anchor_shark":["持锚鲨","smash","physical"],"aquahorse":["水马","ranged","water"],"black_bear":["黑熊","stab","physical"],"brine_marksman":["海盐射手","ranged","physical"],"butterjerry":["蝶鼠","stab","physical"],"captain_fishhook":["鱼钩船长","slash","physical"],"centaur_archer":["半人马弓箭手","ranged","physical"],"chronofrost_sorcerer":["霜时巫师","magic","water"],"crab":["螃蟹","smash","physical"],"crystal_colossus":["水晶巨像","stab","physical"],"cyclops":["独眼巨人","smash","physical"],"demonic_overlord":["恶魔霸主","magic","fire"],"deranged_jester":["小丑皇","smash","physical"],"dodocamel":["渡渡驼","smash","physical"],"dryad":["树精","magic","nature"],"dusk_revenant":["黄昏亡灵","ranged","physical"],"elementalist":["元素法师","magic","fire"],"enchanted_bishop":["秘法主教","magic","nature"],"enchanted_king":["秘法国王","slash","physical"],"enchanted_knight":["秘法骑士","slash","physical"],"enchanted_pawn":["秘法士兵","smash","physical"],"enchanted_queen":["秘法王后","magic","water"],"enchanted_rook":["秘法堡垒","ranged","physical"],"eye":["独眼","slash","physical"],"eyes":["叠眼","slash","physical"],"flame_sorcerer":["火焰巫师","magic","fire"],"fly":["苍蝇","smash","physical"],"frog":["青蛙","smash","physical"],"frost_sniper":["霜冻狙击手","ranged","water"],"giant_mantis":["巨螳螂","slash","physical"],"giant_scorpion":["巨蝎","stab","physical"],"giant_shoebill":["鲸头鹳","smash","physical"],"gobo_boomy":["轰轰","magic","fire"],"gobo_chieftain":["哥布林酋长","stab","physical"],"gobo_shooty":["咻咻","ranged","physical"],"gobo_slashy":["砍砍","slash","physical"],"gobo_smashy":["锤锤","smash","physical"],"gobo_stabby":["刺刺","stab","physical"],"granite_golem":["花岗岩魔像","smash","physical"],"griffin":["狮鹫","slash","physical"],"grizzly_bear":["棕熊","slash","physical"],"gummy_bear":["软糖熊","smash","physical"],"ice_sorcerer":["冰霜巫师","magic","water"],"infernal_warlock":["地狱术士","magic","fire"],"jackalope":["鹿角兔","magic","nature"],"juggler":["杂耍者","ranged","physical"],"jungle_sprite":["丛林精灵","magic","nature"],"luna_empress":["月神之蝶","magic","nature"],"magician":["魔术师","magic","fire"],"magnetic_golem":["磁力魔像","smash","physical"],"manticore":["狮蝎兽","ranged","physical"],"marine_huntress":["海洋猎手","ranged","water"],"mimic":["宝箱怪","stab","physical"],"myconid":["蘑菇人","magic","nature"],"nom_nom":["咬咬鱼","stab","physical"],"novice_sorcerer":["新手巫师","magic","water"],"panda":["熊猫","smash","physical"],"polar_bear":["北极熊","smash","physical"],"porcupine":["豪猪","ranged","physical"],"pyre_hunter":["火焰猎手","ranged","fire"],"rabid_rabbit":["疯魔兔","slash","physical"],"rat":["杰瑞","stab","physical"],"red_panda":["小熊猫","slash","physical"],"salamander":["火蜥蜴","magic","fire"],"sea_snail":["蜗牛","smash","physical"],"shadow_archer":["暗影弓手","ranged","physical"],"siren":["海妖","magic","water"],"skunk":["臭鼬","slash","physical"],"slimy":["史莱姆","magic","water"],"snake":["蛇","stab","physical"],"soul_hunter":["灵魂猎手","ranged","physical"],"squawker":["鹦鹉","magic","nature"],"stalactite_golem":["钟乳石魔像","stab","physical"],"swampy":["沼泽虫","smash","physical"],"the_kraken":["克拉肯","ranged","physical"],"the_watcher":["观察者","ranged","physical"],"tidal_conjuror":["潮汐召唤师","magic","water"],"treant":["树人","magic","nature"],"trial_badger":["试炼獾","slash","physical"],"trial_beetle":["试炼甲虫","smash","physical"],"trial_chameleon":["试炼变色龙","ranged","physical"],"trial_dragonfly":["试炼蜻蜓","ranged","physical"],"trial_firefly":["试炼萤火虫","magic","fire"],"trial_hedgehog":["试炼刺猬","magic","nature"],"trial_jellyfish":["试炼水母","magic","water"],"trial_wasp":["试炼黄蜂","stab","physical"],"turtle":["忍者龟","smash","physical"],"vampire":["吸血鬼","stab","physical"],"veyes":["复眼","slash","physical"],"werewolf":["狼人","slash","physical"],"zombie":["僵尸","slash","physical"],"zombie_bear":["僵尸熊","stab","physical"]}
  const WEAPON_AXIS = {"arcane_bow":[16,257,52,2],"arcane_crossbow":[5,88,128,88],"arcane_fire_staff":[13,379,58,8],"arcane_nature_staff":[26,270,26,2],"arcane_water_staff":[12,349,71,7],"azure_bulwark":[75,210,75,8],"azure_mace":[7,189,147,24],"azure_spear":[20,399,19,9],"azure_sword":[9,235,183,5,0.118],"birch_bow":[13,304,58,1,0.463],"birch_crossbow":[58,172,58,7],"birch_fire_staff":[17,397,30,8,0.765],"birch_nature_staff":[11,266,27,2],"birch_water_staff":[10,332,59,9],"blazing_trident":[10,402,46,12,0.295],"blooming_trident":[27,437,63,12],"burble_bulwark":[58,164,61,6],"burble_mace":[7,186,152,22],"burble_spear":[20,400,25,9],"burble_sword":[7,200,148,3,0.161],"cedar_bow":[10,269,60,1,0.418],"cedar_crossbow":[10,176,54,9,0.184],"cedar_fire_staff":[8,309,67,7],"cedar_nature_staff":[7,260,48,0],"cedar_water_staff":[7,336,67,4],"chaotic_flail":[-11,160,164,37],"cheese_bulwark":[65,178,65,7],"cheese_mace":[6,203,161,23],"cheese_spear":[24,378,25,9],"cheese_sword":[12,213,153,4,0.14],"crimson_bulwark":[65,180,65,7],"crimson_mace":[6,190,153,22],"crimson_spear":[18,371,19,9],"crimson_sword":[12,261,175,5,0.128],"cursed_bow":[24,337,65,10],"frost_staff":[12,360,64,3],"furious_spear":[42,436,40,12],"ginkgo_bow":[6,307,44,2,0.442],"ginkgo_crossbow":[46,203,46,8],"ginkgo_fire_staff":[10,295,63,7],"ginkgo_nature_staff":[13,353,43,3],"ginkgo_water_staff":[13,358,58,10],"gobo_boomstick":[6,279,81,13,0.661],"gobo_defender":[144,240,6,8,0.172],"gobo_shooter":[33,105,112,33],"gobo_slasher":[6,203,159,-6],"gobo_smasher":[1,214,163,4],"gobo_stabber":[6,184,139,3,0.172],"granite_bludgeon":[6,192,161,7],"griffin_bulwark":[75,211,75,11],"holy_bulwark":[73,196,75,8],"holy_mace":[7,208,156,21],"holy_spear":[23,390,25,10],"holy_sword":[8,222,176,6,0.117],"infernal_battlestaff":[-2,387,96,-1],"jackalope_staff":[10,353,60,0],"purpleheart_bow":[21,311,54,3,0.452],"purpleheart_crossbow":[10,99,126,99],"purpleheart_fire_staff":[15,406,37,8],"purpleheart_nature_staff":[27,271,25,2],"purpleheart_water_staff":[11,305,61,8],"rainbow_bulwark":[32,230,32,8],"rainbow_mace":[21,288,74,12],"rainbow_spear":[7,372,23,9],"rainbow_sword":[35,299,38,6,0.117],"redwood_bow":[13,309,100,1,0.424],"redwood_crossbow":[-1,169,72,13],"redwood_fire_staff":[11,288,30,8],"redwood_nature_staff":[12,304,48,2],"redwood_water_staff":[10,341,64,6],"regal_sword":[6,241,177,6,0.1],"rippling_trident":[14,375,63,10,0.324],"snake_fang_dirk":[4,14,184,62,0.214],"soul_hunter_crossbow":[21,168,56,5],"spiked_bulwark":[69,223,87,9],"stalactite_spear":[7,378,22,9],"sundering_crossbow":[44,237,44,8],"vampire_fang_dirk":[2,6,171,34,0.201],"vampiric_bow":[28,386,42,4],"verdant_bulwark":[70,195,72,8],"verdant_mace":[6,194,155,23],"verdant_spear":[6,374,25,8,0.723],"verdant_sword":[7,247,178,5,0.105],"werewolf_slasher":[15,273,205,35],"wooden_bow":[15,297,39,3,0.459],"wooden_crossbow":[23,186,71,8,0.202],"wooden_fire_staff":[8,319,62,7],"wooden_nature_staff":[27,251,28,2,0.602],"wooden_water_staff":[9,330,59,4],"rig:arcane_crossbow":[0,63,200,63],"rig:birch_crossbow":[0,57,200,57],"rig:cedar_crossbow":[0,46,200,46],"rig:ginkgo_crossbow":[0,43,200,43],"rig:purpleheart_crossbow":[0,39,200,39],"rig:redwood_crossbow":[0,47,200,47],"rig:soul_hunter_crossbow":[0,52,200,52],"rig:sundering_crossbow":[0,61,200,61],"rig:wooden_crossbow":[0,53,200,53]}
  const RIG_GRIP = {"rig:bishops_codex":[71,83],"rig:tome_of_healing":[71,83],"rig:tome_of_the_elements":[72,83]}
  const GRIPS = {
    sword: { at: 0.12, aim: 172 },
    mace: { at: 0.12, aim: 172 },
    spear: { at: 0.3, aim: 96, two: 0.56 },
    staff: { at: 0.3, aim: 166, gap: true },
    bow: { at: 0.5, aim: 180, hand: "ho" },
    crossbow: { at: 0.4, aim: 90, scale: 1.25, z: 4.2 },
    bulwark: { at: 0.5, aim: 180, hand: "ho", two: 0.38, scale: 1.35, z: 4.3 },
    great: { at: 0.1, aim: 172, two: 0.24 },
    sai: { at: 0.14, aim: 172 },
  }
  const GRIP_AT = { gobo_shooter: 0.14, gobo_boomstick: 0.12 }
  function gripOf(items) {
    const id = String(items?.main_hand || items?.two_hand || "").split("/").pop().replace(/_refined$/, "")
    if (/crossbow/.test(id)) return "crossbow"
    if (/_bow$/.test(id) || id === "gobo_shooter") return "bow"
    if (/staff|trident|boomstick/.test(id)) return "staff"
    if (id === "gobo_stabber") return "sai"
    if (/spear/.test(id)) return "spear"
    if (/bulwark/.test(id)) return "bulwark"
    if (/slasher|smasher/.test(id)) return "great"
    if (/mace|flail|bludgeon/.test(id)) return "mace"
    return "sword"
  }
  const Lab = { units: { p: [], m: [] }, render() {}, stop() {}, redraw() {}, loc: () => null, tier: () => 0 }

  const Arena = (() => {
    const LIBS = [
      ["npm/pixi.js@8.15.0/dist/pixi.min.js", "sha384-XsQM0TmvTn7Xeu+3OrF/JihVw9wIw5ShifnHENTbcxlmhPtBsmGFl48bcjdVk+O0"],
      ["npm/pixi-filters@6.1.5/dist/pixi-filters.js", "sha384-wOxcZA+vaqcNDmX7OgdhG7HetEjyw12tVVIUix+CShtNNE3TJRSlg40M2bfkYpEg"],
    ]
    const LIB_HOSTS = ["https://cdn.jsdelivr.net/", "https://fastly.jsdelivr.net/", "https://gcore.jsdelivr.net/"]
    const COLOR = { fire: 0xff6a2b, water: 0x3fb4ff, nature: 0x62d65a, physical: 0xffe3a3, heal: 0x6cff9a, buff: 0xffd84a }
    const SKILL_COL = { toxic_pollen: 0xa45cff, natures_veil: 0xc77dff, life_drain: 0xc8306e }
    const TOXIC = [0x8a3fd8, 0xa45cff, 0x6a2aa8, 0x9be15d]
    const FRAG = `in vec2 vTextureCoord;
out vec4 finalColor;
uniform sampler2D uTexture;
uniform float uFlash;
uniform vec3 uColor;
uniform float uDis;
uniform float uSeed;
float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233))+uSeed)*43758.5453);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x),f.y);}
void main(){
  vec4 c=texture(uTexture,vTextureCoord);
  c.rgb=mix(c.rgb,uColor*c.a,uFlash);
  if(uDis>0.0){
    float n=noise(vTextureCoord*14.0)*0.65+noise(vTextureCoord*41.0)*0.35;
    float th=uDis*1.1;
    if(n<th-0.07) c=vec4(0.0);
    else if(n<th) c=vec4(vec3(1.0,0.55,0.15)*c.a*1.6,c.a);
  }
  finalColor=c;
}`

    const ACTIONS = {
      player: {
        idle: { dur: 1400, loop: true, keys: [{ t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } }, { t: 700, a: { body: 2, hm: [-0.04, 0.04, 4], ho: [0.06, -0.035, 2] }, y: -0.01 }, { t: 1400, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } }] },
        attack: {
          dur: 430, hit: 150, lunge: true,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 90, e: "out", a: { body: -8, hm: [0.1, 0.5, 80], ho: [0.04, 0.02, 0] }, x: -0.02 },
            { t: 150, e: "in", a: { body: 12, hm: [0.45, 0.12, -110], ho: [-0.04, 0, 0] }, x: 0.05 },
            { t: 330, a: { body: 10, hm: [0.44, 0.1, -112], ho: [-0.04, 0, 0] }, x: 0.045 },
            { t: 430, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        attack2: {
          dur: 520, hit: 220, lunge: true,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 140, e: "out", a: { body: 8, hm: [0.3, -0.05, -175], ho: [0.02, -0.02, 0] }, y: -0.03 },
            { t: 220, e: "in", a: { body: -10, hm: [0.4, 0.5, 20], ho: [-0.03, 0.03, 0] }, x: 0.05, y: 0.03 },
            { t: 400, a: { body: -9, hm: [0.4, 0.48, 22], ho: [-0.03, 0.03, 0] }, x: 0.045, y: 0.02 },
            { t: 520, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        attack3: {
          dur: 560, hit: 200, ring: 200, lunge: true,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 100, e: "out", a: { body: -10, hm: [0.1, 0.55, 80], ho: [0.05, 0.1, 0] }, y: 0.25 },
            { t: 200, e: "in", a: { body: 22, hm: [0.5, 0.05, -120], ho: [0.1, 0, 0] }, x: 0.08 },
            { t: 420, a: { body: 20, hm: [0.49, 0.04, -121], ho: [0.1, 0, 0] }, x: 0.075 },
            { t: 560, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        attack4: {
          dur: 600, hit: 220, lunge: true,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 120, e: "out", a: { body: -6, hm: [-0.05, 0.05, 40], ho: [-0.1, 0, 0] }, x: -0.03 },
            { t: 220, e: "in", a: { body: 18, hm: [0, 0.05, 30], ho: [0.25, 0.03, 0] }, x: 0.1 },
            { t: 420, a: { body: 16, hm: [0, 0.05, 30], ho: [0.24, 0.03, 0] }, x: 0.095 },
            { t: 600, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:cleave": {
          dur: 1250, hit: 760, ring: 760, lunge: true,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 220, e: "out", a: { body: -10, hm: [0.4, 0.25, -60], ho: [-0.05, 0.05, 0] }, y: -0.02 },
            { t: 300, a: { body: -6, hm: [0.45, 0.25, -60], ho: [-0.05, 0.05, 0] }, y: 0.04 },
            { t: 760, e: "linear", a: { body: -6, hm: [0.45, 0.25, -60], ho: [-0.05, 0.05, 0] }, y: 0.06, r: 720 },
            { t: 820, e: "out", a: { body: 15, hm: [0.45, 0.1, -100], ho: [0, 0, 0] }, x: 0.04, r: 720 },
            { t: 1000, a: { body: 14, hm: [0.44, 0.1, -102], ho: [0, 0, 0] }, x: 0.04, r: 720 },
            { t: 1250, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] }, r: 720 },
          ],
        },
        "skill:maim": {
          dur: 1200, hit: 800, hits: [380, 520, 660], lunge: true, color: 0xff3b3b,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 220, e: "out", a: { body: -8, hm: [0.15, 0.25, -60], ho: [-0.05, 0.03, 0] }, x: -0.03 },
            { t: 380, e: "in", a: { body: 14, hm: [0.6, 0.25, -60], ho: [-0.05, 0, 0] }, x: 0.06 },
            { t: 450, a: { body: 10, hm: [0.3, 0.27, -60], ho: [-0.05, 0, 0] }, x: 0.06 },
            { t: 520, e: "in", a: { body: 14, hm: [0.62, 0.22, -60], ho: [-0.05, 0, 0] }, x: 0.07 },
            { t: 590, a: { body: 10, hm: [0.3, 0.25, -60], ho: [-0.05, 0, 0] }, x: 0.07 },
            { t: 660, e: "in", a: { body: 14, hm: [0.63, 0.27, -60], ho: [-0.05, 0, 0] }, x: 0.08 },
            { t: 730, a: { body: 8, hm: [0.3, 0.25, -60], ho: [-0.05, 0, 0] }, x: 0.08 },
            { t: 800, e: "in", a: { body: 18, hm: [0.7, 0.25, -60], ho: [-0.08, 0, 0] }, x: 0.12 },
            { t: 1000, a: { body: 16, hm: [0.68, 0.25, -61], ho: [-0.08, 0, 0] }, x: 0.11 },
            { t: 1200, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:crippling_slash": {
          dur: 1300, hit: 820, hits: [520], ring: 820, lunge: true, color: 0xff8a3b,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 220, e: "out", a: { body: -12, hm: [-0.12, 0, 130], ho: [0.08, 0.05, 0] }, y: -0.03 },
            { t: 420, a: { body: -13, hm: [-0.13, -0.01, 132], ho: [0.08, 0.05, 0] }, y: -0.03 },
            { t: 520, e: "in", a: { body: 16, hm: [0.5, -0.02, -125], ho: [-0.05, 0, 0] }, x: 0.06 },
            { t: 600, e: "out", a: { body: 12, hm: [0.46, 0.02, -132], ho: [-0.05, 0, 0] }, x: 0.06 },
            { t: 720, e: "out", a: { body: -8, hm: [0.02, 0.32, 90], ho: [0.04, 0.04, 0] }, x: 0.05 },
            { t: 820, e: "in", a: { body: 20, hm: [0.52, -0.05, -128], ho: [-0.06, 0, 0] }, x: 0.1 },
            { t: 1050, a: { body: 18, hm: [0.51, -0.05, -129], ho: [-0.06, 0, 0] }, x: 0.095 },
            { t: 1300, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        skill: {
          dur: 1100, hit: 650, ring: 650, lunge: true,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 260, e: "out", a: { body: -8, hm: [0.1, 0.6, 30], ho: [0, 0.03, 0] }, y: 0.02 },
            { t: 560, a: { body: -9, hm: [0.1, 0.62, 32], ho: [0, 0.03, 0] }, y: 0.02 },
            { t: 650, e: "in", a: { body: 22, hm: [0.5, 0.05, -120], ho: [0.05, 0, 0] }, x: 0.08 },
            { t: 900, a: { body: 20, hm: [0.49, 0.04, -121], ho: [0.05, 0, 0] }, x: 0.075 },
            { t: 1100, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        hurt: {
          dur: 400,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 70, e: "out", a: { body: -12, hm: [-0.08, 0.05, 30], ho: [0.1, 0.08, 10] }, x: -0.05 },
            { t: 230, a: { body: -8, hm: [-0.06, 0.06, 25], ho: [0.09, 0.07, 8] }, x: -0.04 },
            { t: 400, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        cast: {
          dur: 1100,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 280, e: "out", a: { hm: [0.1, 0.62, 30], ho: [0, 0.02, 0] }, y: 0.03 },
            { t: 800, a: { hm: [0.1, 0.63, 30], ho: [0, 0.02, 0] }, y: 0.03 },
            { t: 1100, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        dead: {
          dur: 650,
          keys: [
            { t: 0, a: { hm: [-0.04, 0.02, 0], ho: [0.06, -0.05, 0] } },
            { t: 200, a: { body: -25, hm: [-0.1, 0.1, 20], ho: [-0.05, 0.05, 20] } },
            { t: 650, e: "in", a: { body: -84, hm: [-0.25, -0.25, 30], ho: [-0.2, -0.5, -90] } },
          ],
        },
      },
      "player:bow": {
        idle: { dur: 1400, loop: true, keys: [{ t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } }, { t: 700, a: { body: 2, hm: [0.04, 0, 2], ho: [-0.09, -0.095, -118] }, y: -0.01 }, { t: 1400, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } }] },
        attack: {
          dur: 700, shot: 330, hit: 520, from: "ho",
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 120, e: "out", a: { body: -3, hm: [0.5, 0.12, 0], ho: [0.09, 0.07, 0] } },
            { t: 300, a: { body: -6, hm: [0.24, 0.14, 0], ho: [0.1, 0.08, 0] } },
            { t: 330, e: "out", a: { body: -8, hm: [0.16, 0.17, 10], ho: [0.07, 0.09, 6] }, x: -0.01 },
            { t: 520, a: { body: -7, hm: [0.17, 0.16, 8], ho: [0.08, 0.085, 4] }, x: -0.01 },
            { t: 700, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        attack2: {
          dur: 520, shot: 200, hit: 360, from: "ho",
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 90, e: "out", a: { body: 2, hm: [0.46, 0.08, 0], ho: [0.07, 0.01, -35] } },
            { t: 180, a: { body: -4, hm: [0.28, 0.11, 0], ho: [0.07, 0.01, -35] } },
            { t: 200, e: "out", a: { body: -5, hm: [0.2, 0.13, 15], ho: [0.05, 0.02, -30] } },
            { t: 360, a: { body: -4, hm: [0.21, 0.12, 12], ho: [0.05, 0.02, -31] } },
            { t: 520, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        attack3: {
          dur: 760, shot: 360, hit: 540, from: "ho",
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 140, e: "out", a: { body: -8, hm: [0.5, 0.14, 0], ho: [0.09, 0.1, 10] }, x: -0.12, y: 0.18 },
            { t: 320, a: { body: -10, hm: [0.22, 0.16, 0], ho: [0.09, 0.1, 10] }, x: -0.15, y: 0.22 },
            { t: 360, e: "out", a: { body: -12, hm: [0.12, 0.2, 20], ho: [0.06, 0.12, 14] }, x: -0.16, y: 0.2 },
            { t: 560, e: "in", a: { body: 4, hm: [0.1, 0.05, 10], ho: [0.02, 0.02, -40] }, x: -0.1 },
            { t: 760, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        skill: {
          dur: 1250, shot: 900, hit: 1080, from: "ho",
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 200, e: "out", a: { body: -2, hm: [0.5, 0.12, 0], ho: [0.1, 0.08, 0] } },
            { t: 520, a: { body: -10, hm: [0.12, 0.16, 0], ho: [0.12, 0.08, 0] }, x: -0.03 },
            { t: 860, a: { body: -11, hm: [0.11, 0.165, 0], ho: [0.12, 0.08, 0] }, x: -0.03 },
            { t: 900, e: "out", a: { body: -16, hm: [0.02, 0.22, 30], ho: [0.06, 0.1, 10] }, x: -0.07 },
            { t: 1080, a: { body: -14, hm: [0.03, 0.21, 26], ho: [0.07, 0.095, 8] }, x: -0.065 },
            { t: 1250, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        "skill:quick_shot": {
          dur: 720, shots: [165], shot: 335, hit: 520, from: "ho",
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 80, e: "out", a: { body: 0, hm: [0.46, 0.1, 0], ho: [0.08, 0.06, -8] } },
            { t: 150, a: { body: -3, hm: [0.24, 0.14, 0], ho: [0.09, 0.07, -6] } },
            { t: 165, e: "out", a: { body: -5, hm: [0.15, 0.17, 12], ho: [0.08, 0.08, -4] } },
            { t: 250, e: "out", a: { body: -2, hm: [0.46, 0.1, 0], ho: [0.09, 0.07, -6] } },
            { t: 320, a: { body: -4, hm: [0.24, 0.14, 0], ho: [0.1, 0.08, -4] } },
            { t: 335, e: "out", a: { body: -7, hm: [0.14, 0.18, 15], ho: [0.08, 0.09, 0] }, x: -0.015 },
            { t: 520, a: { body: -6, hm: [0.15, 0.17, 12], ho: [0.08, 0.085, 0] }, x: -0.015 },
            { t: 720, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        "skill:steady_shot": {
          dur: 1300, shot: 950, hit: 1120, from: "ho",
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 240, e: "out", a: { body: 4, hm: [0.52, 0.1, 0], ho: [0.13, 0.07, 0] }, x: 0.02 },
            { t: 560, a: { body: 6, hm: [0.1, 0.15, 0], ho: [0.14, 0.07, 0] }, x: 0.02 },
            { t: 940, a: { body: 6, hm: [0.095, 0.152, 0], ho: [0.14, 0.07, 0] }, x: 0.02 },
            { t: 960, e: "out", a: { body: 2, hm: [0.03, 0.17, 10], ho: [0.12, 0.075, 2] }, x: 0.01 },
            { t: 1120, a: { body: 2, hm: [0.035, 0.168, 8], ho: [0.12, 0.075, 2] }, x: 0.01 },
            { t: 1300, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        "skill:penetrating_shot": {
          dur: 1300, shot: 900, hit: 1000, from: "ho", pierce: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 220, e: "out", a: { body: -4, hm: [0.5, 0.12, 0], ho: [0.1, 0.08, 0] } },
            { t: 600, a: { body: -16, hm: [0.08, 0.16, 0], ho: [0.13, 0.1, 4] }, x: -0.05 },
            { t: 880, a: { body: -17, hm: [0.07, 0.162, 0], ho: [0.13, 0.1, 4] }, x: -0.055 },
            { t: 900, e: "out", a: { body: -24, hm: [0.0, 0.22, 34], ho: [0.04, 0.13, 16] }, x: -0.12 },
            { t: 1100, a: { body: -20, hm: [0.01, 0.21, 30], ho: [0.05, 0.12, 12] }, x: -0.11 },
            { t: 1300, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        "skill:rain_of_arrows": {
          dur: 1300, shot: 700, hit: 1150, from: "ho", rain: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 220, e: "out", a: { body: -6, hm: [0.44, 0.19, 0], ho: [0.03, 0.21, 45] } },
            { t: 600, a: { body: -12, hm: [0.29, 0.06, 0], ho: [0.03, 0.21, 45] }, x: -0.02 },
            { t: 700, e: "out", a: { body: -14, hm: [0.2, 0.02, 20], ho: [0.02, 0.23, 50] }, x: -0.03 },
            { t: 1150, a: { body: -12, hm: [0.21, 0.03, 18], ho: [0.02, 0.22, 48] }, x: -0.03 },
            { t: 1300, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        hurt: {
          dur: 400,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 70, e: "out", a: { body: -12, hm: [0.05, 0, 10], ho: [-0.05, 0.02, -20] }, x: -0.05 },
            { t: 230, a: { body: -8, hm: [0.05, 0, 8], ho: [-0.05, 0.01, -25] }, x: -0.04 },
            { t: 400, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        cast: {
          dur: 1100,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 280, e: "out", a: { hm: [0.1, 0.1, 0], ho: [-0.05, 0.54, 0] }, y: 0.03 },
            { t: 800, a: { hm: [0.1, 0.1, 0], ho: [-0.05, 0.55, 0] }, y: 0.03 },
            { t: 1100, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
          ],
        },
        dead: {
          dur: 650,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [-0.09, -0.11, -120] } },
            { t: 200, a: { body: -25, hm: [-0.05, 0.1, 10], ho: [-0.1, 0, -100] } },
            { t: 650, e: "in", a: { body: -84, hm: [-0.25, -0.25, 30], ho: [-0.1, -0.66, -90] } },
          ],
        },
      },
      "player:mace": {
        idle: { dur: 1600, loop: true, keys: [{ t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } }, { t: 800, a: { body: 2, hm: [0.1, 0.135, 62], ho: [0.06, -0.035, 2] }, y: -0.01 }, { t: 1600, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } }] },
        attack: {
          dur: 620, hit: 260, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 140, e: "out", a: { body: -10, hm: [0.05, 0.5, 95], ho: [0.04, 0.02, 0] }, x: -0.02 },
            { t: 260, e: "in", a: { body: 18, hm: [0.45, 0.05, -115], ho: [-0.04, 0, 0] }, x: 0.06 },
            { t: 460, a: { body: 16, hm: [0.44, 0.05, -116], ho: [-0.04, 0, 0] }, x: 0.055 },
            { t: 620, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        attack2: {
          dur: 600, hit: 250, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 140, e: "out", a: { body: -12, hm: [-0.1, 0.2, 90], ho: [0.04, 0, 0] }, x: -0.02 },
            { t: 250, e: "in", a: { body: 14, hm: [0.42, 0.22, -80], ho: [-0.04, 0, 0] }, x: 0.05 },
            { t: 450, a: { body: 12, hm: [0.41, 0.21, -81], ho: [-0.04, 0, 0] }, x: 0.045 },
            { t: 600, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        attack3: {
          dur: 600, hit: 250, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 140, e: "out", a: { body: 8, hm: [0.2, -0.1, -150], ho: [0.04, -0.03, 0] } },
            { t: 250, e: "in", a: { body: -12, hm: [0.35, 0.45, 20], ho: [-0.02, 0.02, 0] }, x: 0.04, y: 0.05 },
            { t: 450, a: { body: -10, hm: [0.34, 0.44, 21], ho: [-0.02, 0.02, 0] }, x: 0.04, y: 0.03 },
            { t: 600, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        attack4: {
          dur: 600, hit: 220, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 120, e: "out", a: { body: -6, hm: [0.05, 0.12, 70], ho: [-0.1, 0, 0] }, x: -0.03 },
            { t: 220, e: "in", a: { body: 18, hm: [0.1, 0.14, 60], ho: [0.25, 0.03, 0] }, x: 0.1 },
            { t: 420, a: { body: 16, hm: [0.1, 0.14, 60], ho: [0.24, 0.03, 0] }, x: 0.095 },
            { t: 600, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:stunning_blow": {
          dur: 1300, hit: 800, ring: 800, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 300, e: "out", a: { body: -14, hm: [0, 0.6, 120], ho: [0.03, 0.03, 0] }, y: 0.05 },
            { t: 700, a: { body: -15, hm: [0, 0.62, 122], ho: [0.03, 0.03, 0] }, y: 0.05 },
            { t: 800, e: "in", a: { body: 24, hm: [0.5, 0, -125], ho: [-0.05, 0, 0] }, x: 0.1 },
            { t: 1050, a: { body: 22, hm: [0.49, 0, -126], ho: [-0.05, 0, 0] }, x: 0.095 },
            { t: 1300, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:shield_bash": {
          dur: 1000, hit: 560, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 300, e: "out", a: { body: -10, hm: [0.02, 0.12, 75], ho: [-0.12, 0.03, 0] }, x: -0.06 },
            { t: 480, a: { body: -11, hm: [0.02, 0.12, 76], ho: [-0.13, 0.03, 0] }, x: -0.065 },
            { t: 560, e: "in", a: { body: 22, hm: [0.12, 0.14, 60], ho: [0.32, 0.05, -10] }, x: 0.14 },
            { t: 800, a: { body: 20, hm: [0.12, 0.14, 60], ho: [0.31, 0.05, -10] }, x: 0.13 },
            { t: 1000, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:sweep": {
          dur: 1200, hit: 700, ring: 700, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 260, e: "out", a: { body: -16, hm: [-0.18, 0.18, 110], ho: [0.08, 0.02, 0] }, x: -0.03 },
            { t: 580, a: { body: -17, hm: [-0.19, 0.18, 112], ho: [0.08, 0.02, 0] }, x: -0.035 },
            { t: 700, e: "in", a: { body: 16, hm: [0.5, 0.15, -95], ho: [-0.05, 0, 0] }, x: 0.07 },
            { t: 780, e: "out", a: { body: 20, hm: [0.42, 0.12, -115], ho: [-0.06, 0, 0] }, x: 0.08 },
            { t: 980, a: { body: 18, hm: [0.41, 0.12, -116], ho: [-0.06, 0, 0] }, x: 0.075 },
            { t: 1200, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:smack": {
          dur: 1150, hit: 760, hits: [430], lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 220, e: "out", a: { body: -10, hm: [0.05, 0.5, 95], ho: [0.04, 0.02, 0] }, x: -0.02 },
            { t: 430, e: "in", a: { body: 18, hm: [0.45, 0.05, -115], ho: [-0.04, 0, 0] }, x: 0.06 },
            { t: 580, e: "out", a: { body: 8, hm: [0.25, -0.1, -160], ho: [-0.02, -0.02, 0] }, x: 0.06, y: -0.02 },
            { t: 760, e: "in", a: { body: -12, hm: [0.38, 0.45, 15], ho: [0, 0.02, 0] }, x: 0.08, y: 0.04 },
            { t: 950, a: { body: -10, hm: [0.37, 0.44, 16], ho: [0, 0.02, 0] }, x: 0.075, y: 0.03 },
            { t: 1150, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:all": {
          dur: 1100, hit: 620, ring: 620, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 250, e: "out", a: { body: -10, hm: [0.05, 0.55, 95], ho: [0.03, 0.05, 0] }, y: 0.3 },
            { t: 500, a: { body: -12, hm: [0.05, 0.57, 98], ho: [0.03, 0.05, 0] }, y: 0.3 },
            { t: 620, e: "in", a: { body: 26, hm: [0.42, -0.05, -125], ho: [-0.04, -0.02, 0] }, x: 0.08 },
            { t: 880, a: { body: 24, hm: [0.41, -0.05, -126], ho: [-0.04, -0.02, 0] }, x: 0.075 },
            { t: 1100, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        skill: {
          dur: 1250, hit: 760, ring: 760, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 220, e: "out", a: { body: -10, hm: [0.4, 0.25, -60], ho: [-0.05, 0.05, 0] }, y: -0.02 },
            { t: 300, a: { body: -6, hm: [0.45, 0.25, -60], ho: [-0.05, 0.05, 0] }, y: 0.04 },
            { t: 760, e: "linear", a: { body: -6, hm: [0.45, 0.25, -60], ho: [-0.05, 0.05, 0] }, y: 0.06, r: 720 },
            { t: 820, e: "out", a: { body: 18, hm: [0.45, 0.05, -115], ho: [0, 0, 0] }, x: 0.04, r: 720 },
            { t: 1000, a: { body: 16, hm: [0.44, 0.05, -116], ho: [0, 0, 0] }, x: 0.04, r: 720 },
            { t: 1250, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] }, r: 720 },
          ],
        },
        hurt: {
          dur: 400,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 70, e: "out", a: { body: -12, hm: [0.02, 0.12, 70], ho: [0.1, 0.08, 10] }, x: -0.05 },
            { t: 230, a: { body: -8, hm: [0.04, 0.12, 66], ho: [0.09, 0.07, 8] }, x: -0.04 },
            { t: 400, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        cast: {
          dur: 1100,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 280, e: "out", a: { hm: [0.1, 0.62, 8], ho: [0, 0.02, 0] }, y: 0.03 },
            { t: 800, a: { hm: [0.1, 0.63, 8], ho: [0, 0.02, 0] }, y: 0.03 },
            { t: 1100, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
          ],
        },
        dead: {
          dur: 650,
          keys: [
            { t: 0, a: { hm: [0.1, 0.12, 60], ho: [0.06, -0.05, 0] } },
            { t: 200, a: { body: -25, hm: [0, 0.15, 40], ho: [-0.05, 0.05, 20] } },
            { t: 650, e: "in", a: { body: -84, hm: [-0.1, -0.6, -82], ho: [-0.2, -0.5, -90] } },
          ],
        },
      },
      "player:bulwark": {
        idle: { dur: 1600, loop: true, keys: [{ t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } }, { t: 800, a: { body: 2, hm: [0.04, 0, 0], ho: [0.02, -0.045, 1] }, y: -0.01 }, { t: 1600, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } }] },
        attack: {
          dur: 600, hit: 220, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 120, e: "out", a: { body: -6, hm: [0.02, 0, 0], ho: [-0.06, -0.04, 8] }, x: -0.03 },
            { t: 220, e: "in", a: { body: 16, hm: [0.2, 0.02, 0], ho: [0.25, 0, -6] }, x: 0.1 },
            { t: 420, a: { body: 14, hm: [0.2, 0.02, 0], ho: [0.24, 0, -6] }, x: 0.095 },
            { t: 600, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        attack2: {
          dur: 720, hit: 300, ring: 300, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 180, e: "out", a: { body: -10, hm: [0.1, 0.3, 0], ho: [0, 0.45, 30] }, y: 0.05 },
            { t: 300, e: "in", a: { body: 20, hm: [0.2, 0.05, 0], ho: [0.25, -0.05, -40] }, x: 0.07 },
            { t: 520, a: { body: 18, hm: [0.2, 0.05, 0], ho: [0.24, -0.05, -41] }, x: 0.065 },
            { t: 720, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        attack3: {
          dur: 720, hit: 380, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 100, e: "out", a: { body: -4, hm: [0.04, 0, 0], ho: [0, -0.04, 0] } },
            { t: 340, e: "linear", a: { body: 0, hm: [0.1, 0, 0], ho: [0.15, 0, 0] }, x: 0.04, r: 360 },
            { t: 380, e: "in", a: { body: 14, hm: [0.15, 0.02, 0], ho: [0.3, 0, -10] }, x: 0.08, r: 360 },
            { t: 560, a: { body: 12, hm: [0.15, 0.02, 0], ho: [0.29, 0, -10] }, x: 0.075, r: 360 },
            { t: 720, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] }, r: 360 },
          ],
        },
        skill: {
          dur: 1150, hit: 780, lunge: true, through: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 300, e: "out", a: { body: 10, hm: [0.1, 0, 0], ho: [0.05, 0, -5] }, x: -0.05 },
            { t: 700, a: { body: 11, hm: [0.1, 0, 0], ho: [0.05, 0, -5] }, x: -0.055 },
            { t: 780, e: "in", a: { body: 20, hm: [0.25, 0.02, 0], ho: [0.3, 0.02, -8] }, x: 0.14 },
            { t: 950, a: { body: 18, hm: [0.25, 0.02, 0], ho: [0.29, 0.02, -8] }, x: 0.13 },
            { t: 1150, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        "skill:shield_bash": {
          dur: 1000, hit: 560, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 280, e: "out", a: { body: -10, hm: [0, 0, 0], ho: [-0.1, -0.04, 10] }, x: -0.06 },
            { t: 480, a: { body: -11, hm: [0, 0, 0], ho: [-0.11, -0.04, 11] }, x: -0.065 },
            { t: 560, e: "in", a: { body: 22, hm: [0.25, 0.02, 0], ho: [0.35, 0.02, -10] }, x: 0.15 },
            { t: 800, a: { body: 20, hm: [0.25, 0.02, 0], ho: [0.34, 0.02, -10] }, x: 0.14 },
            { t: 1000, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        "skill:stunning_blow": {
          dur: 1300, hit: 800, ring: 800, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 300, e: "out", a: { body: -14, hm: [0.1, 0.4, 0], ho: [-0.02, 0.6, 35] }, y: 0.06 },
            { t: 700, a: { body: -15, hm: [0.1, 0.41, 0], ho: [-0.02, 0.61, 37] }, y: 0.06 },
            { t: 800, e: "in", a: { body: 24, hm: [0.22, 0.05, 0], ho: [0.28, 0, -60] }, x: 0.08 },
            { t: 1050, a: { body: 22, hm: [0.22, 0.05, 0], ho: [0.27, 0, -61] }, x: 0.075 },
            { t: 1300, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        "skill:sweep": {
          dur: 1200, hit: 720, ring: 720, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 280, e: "out", a: { body: -14, hm: [-0.08, 0, 0], ho: [-0.2, 0.02, 45] }, x: -0.04 },
            { t: 600, a: { body: -15, hm: [-0.09, 0, 0], ho: [-0.21, 0.02, 47] }, x: -0.045 },
            { t: 720, e: "in", a: { body: 18, hm: [0.22, 0.02, 0], ho: [0.36, 0.03, -35] }, x: 0.09 },
            { t: 800, e: "out", a: { body: 20, hm: [0.24, 0.02, 0], ho: [0.33, 0.02, -50] }, x: 0.1 },
            { t: 1000, a: { body: 18, hm: [0.24, 0.02, 0], ho: [0.32, 0.02, -51] }, x: 0.095 },
            { t: 1200, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        "skill:all": {
          dur: 1100, hit: 650, ring: 650, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 260, e: "out", a: { body: -10, hm: [0.1, 0.35, 0], ho: [0, 0.5, 20] }, y: 0.3 },
            { t: 520, a: { body: -12, hm: [0.1, 0.36, 0], ho: [0, 0.52, 22] }, y: 0.3 },
            { t: 650, e: "in", a: { body: 18, hm: [0.2, 0, 0], ho: [0.25, -0.1, -20] }, x: 0.06 },
            { t: 900, a: { body: 16, hm: [0.2, 0, 0], ho: [0.24, -0.1, -20] }, x: 0.055 },
            { t: 1100, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        hurt: {
          dur: 400,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 70, e: "out", a: { body: -6, hm: [0.04, 0, 0], ho: [0.06, 0.04, 4] }, x: -0.03 },
            { t: 230, a: { body: -4, hm: [0.04, 0, 0], ho: [0.05, 0.03, 3] }, x: -0.025 },
            { t: 400, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        cast: {
          dur: 1100,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 280, e: "out", a: { hm: [0.1, 0.4, 0], ho: [-0.05, 0.55, 0] }, y: 0.03 },
            { t: 800, a: { hm: [0.1, 0.41, 0], ho: [-0.05, 0.56, 0] }, y: 0.03 },
            { t: 1100, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
          ],
        },
        dead: {
          dur: 650,
          keys: [
            { t: 0, a: { hm: [0.04, -0.02, 0], ho: [0.02, -0.06, 0] } },
            { t: 200, a: { body: -25, hm: [-0.05, 0.1, 10], ho: [-0.05, 0.02, -20] } },
            { t: 650, e: "in", a: { body: -84, hm: [-0.25, -0.25, 30], ho: [-0.1, -0.66, -90] } },
          ],
        },
      },
      "player:crossbow": {
        idle: { dur: 1400, loop: true, keys: [{ t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } }, { t: 700, a: { body: 2, hm: [0.36, -0.105, -10], ho: [0.06, -0.095, 2] }, y: -0.01 }, { t: 1400, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } }] },
        attack: {
          dur: 620, shot: 260, hit: 420,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 140, e: "out", a: { body: -2, hm: [0.42, 0.06, 0], ho: [0.06, -0.01, 0] } },
            { t: 255, a: { body: -2, hm: [0.42, 0.06, 0], ho: [0.06, -0.01, 0] } },
            { t: 275, e: "out", a: { body: -6, hm: [0.36, 0.08, 14], ho: [0.04, 0, 0] }, x: -0.02 },
            { t: 420, a: { body: -4, hm: [0.38, 0.07, 8], ho: [0.05, -0.005, 0] }, x: -0.015 },
            { t: 620, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        attack2: {
          dur: 480, shot: 150, hit: 300,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 100, e: "out", a: { body: 2, hm: [0.4, -0.08, -2], ho: [0.06, -0.09, 0] } },
            { t: 165, e: "out", a: { body: -4, hm: [0.34, -0.06, 12], ho: [0.04, -0.08, 0] }, x: -0.015 },
            { t: 300, a: { body: -3, hm: [0.35, -0.07, 8], ho: [0.05, -0.085, 0] }, x: -0.01 },
            { t: 480, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        attack3: {
          dur: 800, shot: 400, hit: 560,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 180, e: "out", a: { body: -2, hm: [0.44, 0.04, 0], ho: [0.06, -0.02, 0] }, x: -0.08 },
            { t: 395, a: { body: -3, hm: [0.44, 0.045, 0], ho: [0.06, -0.02, 0] }, x: -0.08 },
            { t: 415, e: "out", a: { body: -8, hm: [0.38, 0.07, 16], ho: [0.04, -0.01, 0] }, x: -0.1 },
            { t: 560, a: { body: -6, hm: [0.39, 0.06, 10], ho: [0.05, -0.015, 0] }, x: -0.09 },
            { t: 800, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        skill: {
          dur: 1200, shot: 860, hit: 1040,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 240, e: "out", a: { body: -3, hm: [0.44, 0.06, 0], ho: [0.06, -0.01, 0] } },
            { t: 820, a: { body: -4, hm: [0.445, 0.06, 0], ho: [0.06, -0.01, 0] } },
            { t: 860, e: "out", a: { body: -14, hm: [0.28, 0.14, 28], ho: [0.02, 0.02, 0] }, x: -0.08 },
            { t: 1040, a: { body: -11, hm: [0.3, 0.12, 22], ho: [0.03, 0.01, 0] }, x: -0.07 },
            { t: 1200, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        "skill:quick_shot": {
          dur: 700, shots: [150], shot: 320, hit: 480,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 100, e: "out", a: { body: -2, hm: [0.42, 0.05, 0], ho: [0.06, -0.02, 0] } },
            { t: 150, e: "out", a: { body: -5, hm: [0.36, 0.08, 13], ho: [0.04, -0.01, 0] }, x: -0.01 },
            { t: 250, a: { body: -2, hm: [0.42, 0.05, 0], ho: [0.06, -0.02, 0] }, x: -0.01 },
            { t: 320, e: "out", a: { body: -6, hm: [0.35, 0.08, 15], ho: [0.04, -0.01, 0] }, x: -0.025 },
            { t: 480, a: { body: -4, hm: [0.37, 0.07, 9], ho: [0.05, -0.015, 0] }, x: -0.02 },
            { t: 700, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        "skill:steady_shot": {
          dur: 1250, shot: 900, hit: 1060,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 260, e: "out", a: { body: 6, hm: [0.46, 0.03, 0], ho: [0.14, -0.02, 0] }, x: 0.02 },
            { t: 890, a: { body: 6, hm: [0.462, 0.03, 0], ho: [0.14, -0.02, 0] }, x: 0.02 },
            { t: 910, e: "out", a: { body: 2, hm: [0.42, 0.05, 8], ho: [0.12, -0.01, 0] }, x: 0.01 },
            { t: 1060, a: { body: 2, hm: [0.43, 0.045, 5], ho: [0.12, -0.015, 0] }, x: 0.01 },
            { t: 1250, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        "skill:penetrating_shot": {
          dur: 1250, shot: 860, hit: 960, pierce: true,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 260, e: "out", a: { body: -8, hm: [0.4, 0.06, 0], ho: [0.06, -0.01, 0] }, x: -0.03 },
            { t: 850, a: { body: -9, hm: [0.4, 0.06, 0], ho: [0.06, -0.01, 0] }, x: -0.035 },
            { t: 870, e: "out", a: { body: -22, hm: [0.2, 0.18, 40], ho: [0, 0.04, 0] }, x: -0.13 },
            { t: 1060, a: { body: -16, hm: [0.24, 0.14, 30], ho: [0.02, 0.02, 0] }, x: -0.11 },
            { t: 1250, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        "skill:rain_of_arrows": {
          dur: 1300, shot: 640, hit: 1150, rain: true,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 260, e: "out", a: { body: -8, hm: [0.36, 0.18, 45], ho: [0.04, 0.04, 0] } },
            { t: 635, a: { body: -9, hm: [0.36, 0.18, 46], ho: [0.04, 0.04, 0] } },
            { t: 655, e: "out", a: { body: -12, hm: [0.31, 0.22, 60], ho: [0.02, 0.06, 0] }, x: -0.03 },
            { t: 1150, a: { body: -10, hm: [0.32, 0.21, 55], ho: [0.03, 0.05, 0] }, x: -0.025 },
            { t: 1300, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        hurt: {
          dur: 400,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 70, e: "out", a: { body: -12, hm: [0.26, -0.07, 25], ho: [0.08, 0, 8] }, x: -0.05 },
            { t: 230, a: { body: -8, hm: [0.27, -0.08, 20], ho: [0.07, -0.01, 6] }, x: -0.04 },
            { t: 400, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        cast: {
          dur: 1100,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
            { t: 280, e: "out", a: { hm: [0.25, 0.45, 90], ho: [0.02, 0.04, 0] }, y: 0.03 },
            { t: 800, a: { hm: [0.25, 0.46, 90], ho: [0.02, 0.04, 0] }, y: 0.03 },
            { t: 1100, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.11, 0] } },
          ],
        },
        dead: {
          dur: 650,
          keys: [
            { t: 0, a: { hm: [0.36, -0.12, -12], ho: [0.06, -0.05, 0] } },
            { t: 200, a: { body: -25, hm: [0.1, 0.08, 10], ho: [-0.05, 0.05, 20] } },
            { t: 650, e: "in", a: { body: -84, hm: [-0.05, -0.62, 0], ho: [-0.2, -0.5, -90] } },
          ],
        },
      },
      "player:staff": {
        idle: { dur: 1600, loop: true, keys: [{ t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } }, { t: 800, a: { body: 2, hm: [0.02, 0.02, 3], ho: [0.06, -0.03, 2] }, y: -0.01 }, { t: 1600, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } }] },
        attack: {
          dur: 640, shot: 260, hit: 520, missile: "orb",
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 120, e: "out", a: { body: -6, hm: [-0.02, 0.12, 40], ho: [0.04, 0, 0] } },
            { t: 240, e: "in", a: { body: 10, hm: [0.49, 0.14, -70], ho: [-0.05, 0.03, 0] }, x: 0.03 },
            { t: 440, a: { body: 9, hm: [0.48, 0.14, -71], ho: [-0.05, 0.03, 0] }, x: 0.03 },
            { t: 640, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        attack2: {
          dur: 720, shot: 330, hit: 560, missile: "orb",
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 150, e: "out", a: { body: -8, hm: [0.1, 0.3, 80], ho: [0.03, 0.02, 0] } },
            { t: 310, e: "in", a: { body: 14, hm: [0.4, 0.2, -100], ho: [-0.04, 0, 0] }, x: 0.04 },
            { t: 520, a: { body: 12, hm: [0.39, 0.19, -101], ho: [-0.04, 0, 0] }, x: 0.04 },
            { t: 720, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        attack3: {
          dur: 820, shot: 480, hit: 700, missile: "orb",
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 100, e: "out", a: { hm: [0.2, 0.15, 0], ho: [0.04, 0, 0] } },
            { t: 380, e: "linear", a: { body: -4, hm: [0.25, 0.18, -360], ho: [0.04, 0.02, 0] } },
            { t: 460, e: "out", a: { body: 8, hm: [0.45, 0.14, -430], ho: [-0.03, 0.02, 0] }, x: 0.02 },
            { t: 680, a: { body: 7, hm: [0.44, 0.14, -431], ho: [-0.03, 0.02, 0] }, x: 0.02 },
            { t: 820, a: { hm: [0.02, 0, -360], ho: [0.06, -0.05, 0] } },
          ],
        },
        skill: {
          dur: 1200, shot: 820, hit: 1050, missile: "orb",
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 260, e: "out", a: { body: -5, hm: [0.19, 0.44, 0], ho: [0.05, 0.15, 0] }, y: 0.03 },
            { t: 740, a: { body: -6, hm: [0.19, 0.46, 4], ho: [0.05, 0.16, 0] }, y: 0.03 },
            { t: 800, e: "in", a: { body: 12, hm: [0.5, 0.2, -75], ho: [0, 0.05, 0] }, x: 0.04 },
            { t: 1000, a: { body: 11, hm: [0.49, 0.2, -76], ho: [0, 0.05, 0] }, x: 0.04 },
            { t: 1200, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:fireball": {
          dur: 1300, shot: 860, hit: 1180, missile: "orb",
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 260, e: "out", a: { body: -7, hm: [0.14, 0.46, 24], ho: [0.05, 0.16, 0] }, y: 0.03 },
            { t: 740, a: { body: -9, hm: [0.12, 0.48, 32], ho: [0.05, 0.17, 0] }, y: 0.03, x: -0.02 },
            { t: 860, e: "in", a: { body: 15, hm: [0.42, 0.22, -100], ho: [-0.04, 0, 0] }, x: 0.05 },
            { t: 1080, a: { body: 13, hm: [0.41, 0.21, -101], ho: [-0.04, 0, 0] }, x: 0.05 },
            { t: 1300, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:ice_spear": {
          dur: 1000, shot: 560, hit: 760, missile: "shard",
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 240, e: "out", a: { body: -8, hm: [-0.12, 0.05, -76], ho: [0.06, 0.06, 0] }, x: -0.03 },
            { t: 480, a: { body: -9, hm: [-0.13, 0.05, -76], ho: [0.06, 0.06, 0] }, x: -0.035 },
            { t: 560, e: "in", a: { body: 12, hm: [0.5, 0.06, -78], ho: [-0.04, 0.03, 0] }, x: 0.04 },
            { t: 780, a: { body: 11, hm: [0.49, 0.06, -79], ho: [-0.04, 0.03, 0] }, x: 0.04 },
            { t: 1000, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:entangle": {
          dur: 1100, hit: 700, ring: 640,
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 250, e: "out", a: { body: -6, hm: [0.5, 0.33, -6], ho: [0.05, 0.12, 0] }, y: 0.04 },
            { t: 560, a: { body: -7, hm: [0.5, 0.34, -5], ho: [0.05, 0.13, 0] }, y: 0.04 },
            { t: 640, e: "in", a: { body: 10, hm: [0.46, -0.02, -10], ho: [0.02, 0, 0] } },
            { t: 880, a: { body: 9, hm: [0.46, -0.02, -10], ho: [0.02, 0, 0] } },
            { t: 1100, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:life_drain": {
          dur: 1400, hit: 600, drain: true,
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 240, e: "out", a: { body: 8, hm: [0.45, 0.2, -70], ho: [0.06, 0.06, 0] }, x: 0.02 },
            { t: 600, a: { body: 8, hm: [0.46, 0.2, -71], ho: [0.06, 0.06, 0] }, x: 0.02 },
            { t: 1100, e: "inout", a: { body: -8, hm: [0.44, 0.16, -55], ho: [0.04, 0.1, 0] }, x: -0.02 },
            { t: 1400, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:firestorm": {
          dur: 1400, hit: 950,
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 220, e: "out", a: { body: -5, hm: [0.5, 0.42, 0], ho: [0.05, 0.15, 0] }, y: 0.03 },
            { t: 760, e: "linear", a: { body: -6, hm: [0.5, 0.44, -720], ho: [0.05, 0.16, 0] }, y: 0.04 },
            { t: 880, e: "out", a: { body: 12, hm: [0.52, 0.3, -770], ho: [0, 0.06, 0] }, x: 0.03 },
            { t: 1150, a: { body: 11, hm: [0.51, 0.3, -771], ho: [0, 0.06, 0] }, x: 0.03 },
            { t: 1400, a: { hm: [0.02, 0, -720], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:toxic_pollen": {
          dur: 1200, hit: 850,
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 260, e: "out", a: { body: -8, hm: [0.08, -0.04, 100], ho: [0.05, 0.1, 0] } },
            { t: 620, a: { body: -9, hm: [0.07, -0.04, 102], ho: [0.05, 0.1, 0] } },
            { t: 850, e: "inout", a: { body: 12, hm: [0.45, 0.12, -100], ho: [-0.02, 0.04, 0] }, x: 0.03 },
            { t: 1040, a: { body: 11, hm: [0.44, 0.12, -101], ho: [-0.02, 0.04, 0] }, x: 0.03 },
            { t: 1200, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        "skill:all": {
          dur: 1300, hit: 900, ring: 900,
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 280, e: "out", a: { body: -6, hm: [0.2, 0.45, 0], ho: [0.05, 0.18, 0] }, y: 0.05 },
            { t: 820, a: { body: -7, hm: [0.2, 0.47, 2], ho: [0.05, 0.19, 0] }, y: 0.06 },
            { t: 900, e: "in", a: { body: 10, hm: [0.3, 0.05, -15], ho: [0.02, 0, 0] } },
            { t: 1100, a: { body: 9, hm: [0.3, 0.05, -15], ho: [0.02, 0, 0] } },
            { t: 1300, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        hurt: {
          dur: 400,
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 70, e: "out", a: { body: -12, hm: [-0.05, 0.04, 25], ho: [0.06, 0.06, 10] }, x: -0.05 },
            { t: 230, a: { body: -8, hm: [-0.04, 0.04, 20], ho: [0.06, 0.05, 8] }, x: -0.04 },
            { t: 400, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        cast: {
          dur: 1100,
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 280, e: "out", a: { hm: [0.12, 0.5, 14], ho: [0.02, 0.12, 0] }, y: 0.03 },
            { t: 800, a: { hm: [0.12, 0.51, 14], ho: [0.02, 0.12, 0] }, y: 0.03 },
            { t: 1100, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
          ],
        },
        dead: {
          dur: 650,
          keys: [
            { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
            { t: 200, a: { body: -25, hm: [-0.05, 0.1, 30], ho: [-0.05, 0.05, 20] } },
            { t: 650, e: "in", a: { body: -84, hm: [0.14, -0.6, 104], ho: [-0.2, -0.5, -90] } },
          ],
        },
      },
      "player:spear": {
        idle: { dur: 1400, loop: true, keys: [{ t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } }, { t: 700, a: { body: 2, hm: [0.06, -0.065, -2], ho: [0.1, 0.115, 2] }, y: -0.01 }, { t: 1400, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } }] },
        attack: {
          dur: 460, hit: 170, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 90, e: "out", a: { body: -6, hm: [-0.06, -0.05, -2], ho: [0.08, 0.13, 0] }, x: -0.03 },
            { t: 170, e: "in", a: { body: 12, hm: [0.42, -0.03, -4], ho: [0, 0.15, 0] }, x: 0.06 },
            { t: 330, a: { body: 11, hm: [0.41, -0.03, -4], ho: [0, 0.15, 0] }, x: 0.055 },
            { t: 460, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        attack2: {
          dur: 640, hit: 380, hits: [190], lunge: true,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 100, e: "out", a: { body: -4, hm: [-0.04, -0.02, 0], ho: [0.08, 0.13, 0] }, x: -0.02 },
            { t: 190, e: "in", a: { body: 10, hm: [0.4, 0, -2], ho: [0.01, 0.15, 0] }, x: 0.05 },
            { t: 280, a: { body: 4, hm: [0.05, -0.03, -2], ho: [0.04, 0.14, 0] }, x: 0.05 },
            { t: 380, e: "in", a: { body: 14, hm: [0.48, -0.05, -8], ho: [-0.01, 0.15, 0] }, x: 0.08 },
            { t: 520, a: { body: 13, hm: [0.47, -0.05, -8], ho: [-0.01, 0.15, 0] }, x: 0.075 },
            { t: 640, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        attack3: {
          dur: 620, hit: 260, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 130, e: "out", a: { body: -8, hm: [0, 0.34, 40], ho: [0.08, 0.19, 0] }, y: 0.04 },
            { t: 260, e: "in", a: { body: 18, hm: [0.35, 0.1, -40], ho: [0, 0.15, 0] }, x: 0.07 },
            { t: 440, a: { body: 16, hm: [0.34, 0.1, -41], ho: [0, 0.15, 0] }, x: 0.065 },
            { t: 620, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        attack4: {
          dur: 600, hit: 240, lunge: true,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 120, e: "out", a: { body: 6, hm: [0.1, -0.2, -50], ho: [0.08, 0.11, 0] }, y: -0.03 },
            { t: 240, e: "in", a: { body: -10, hm: [0.3, 0.22, 70], ho: [0.02, 0.18, 0] }, x: 0.05 },
            { t: 420, a: { body: -9, hm: [0.29, 0.21, 71], ho: [0.02, 0.18, 0] }, x: 0.045 },
            { t: 600, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        "skill:puncture": {
          dur: 1000, hit: 640, hits: [340, 480], lunge: true, color: 0xffb03b,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 240, e: "out", a: { body: -8, hm: [-0.1, -0.03, 0], ho: [0.07, 0.13, 0] }, x: -0.04 },
            { t: 340, e: "in", a: { body: 12, hm: [0.45, 0.02, 2], ho: [0, 0.15, 0] }, x: 0.06 },
            { t: 410, a: { body: 6, hm: [0.1, -0.02, 0], ho: [0.04, 0.15, 0] }, x: 0.06 },
            { t: 480, e: "in", a: { body: 12, hm: [0.46, -0.06, -8], ho: [0, 0.15, 0] }, x: 0.07 },
            { t: 560, a: { body: 4, hm: [0.05, -0.03, -2], ho: [0.04, 0.15, 0] }, x: 0.07 },
            { t: 640, e: "in", a: { body: 18, hm: [0.58, -0.02, -4], ho: [-0.02, 0.15, 0] }, x: 0.1 },
            { t: 840, a: { body: 16, hm: [0.57, -0.02, -4], ho: [-0.02, 0.15, 0] }, x: 0.095 },
            { t: 1000, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        "skill:poke": {
          dur: 820, hit: 470, hits: [250], lunge: true, color: 0xffe08a,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 120, e: "out", a: { body: -6, hm: [-0.05, -0.05, -2], ho: [0.08, 0.13, 0] }, x: -0.02 },
            { t: 250, e: "in", a: { body: 8, hm: [0.3, -0.04, -4], ho: [0.03, 0.14, 0] }, x: 0.03 },
            { t: 340, e: "out", a: { body: -8, hm: [-0.1, -0.04, 2], ho: [0.08, 0.13, 0] }, x: -0.03 },
            { t: 470, e: "in", a: { body: 16, hm: [0.55, -0.02, -2], ho: [-0.02, 0.15, 0] }, x: 0.1 },
            { t: 650, a: { body: 14, hm: [0.54, -0.02, -2], ho: [-0.02, 0.15, 0] }, x: 0.095 },
            { t: 820, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        "skill:impale": {
          dur: 1150, hit: 680, ring: 680, lunge: true, color: 0xff5050,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 200, e: "out", a: { body: -8, hm: [-0.05, -0.1, 0], ho: [0.08, 0.1, 0] }, y: -0.04 },
            { t: 420, e: "out", a: { body: -12, hm: [0, 0.45, 60], ho: [0.06, 0.25, 0] }, y: 0.35 },
            { t: 560, a: { body: -14, hm: [-0.02, 0.5, 65], ho: [0.05, 0.27, 0] }, y: 0.4 },
            { t: 680, e: "in", a: { body: 24, hm: [0.4, 0.05, -60], ho: [0, 0.12, 0] }, x: 0.08 },
            { t: 920, a: { body: 22, hm: [0.39, 0.04, -61], ho: [0, 0.12, 0] }, x: 0.075 },
            { t: 1150, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        skill: {
          dur: 1100, hit: 700, lunge: true, through: true,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 260, e: "out", a: { body: -12, hm: [-0.15, -0.03, 0], ho: [0.06, 0.12, 0] }, x: -0.06, y: -0.03 },
            { t: 620, a: { body: -13, hm: [-0.16, -0.03, 0], ho: [0.06, 0.12, 0] }, x: -0.065, y: -0.03 },
            { t: 700, e: "in", a: { body: 18, hm: [0.55, -0.03, -4], ho: [-0.02, 0.15, 0] }, x: 0.12 },
            { t: 900, a: { body: 16, hm: [0.54, -0.03, -4], ho: [-0.02, 0.15, 0] }, x: 0.11 },
            { t: 1100, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        hurt: {
          dur: 400,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 70, e: "out", a: { body: -12, hm: [-0.06, -0.04, 20], ho: [0.14, 0.25, 10] }, x: -0.05 },
            { t: 230, a: { body: -8, hm: [-0.05, -0.04, 16], ho: [0.13, 0.24, 8] }, x: -0.04 },
            { t: 400, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
          ],
        },
        cast: {
          dur: 1100,
          keys: [
            { t: 0, a: { hm: [0.06, -0.08, -4], ho: [0.1, 0.1, 0] } },
            { t: 280, e: "out", a: { hm: [0.12, 0.45, 84], ho: [0, 0.08, 0] }, y: 0.03 },
            { t: 800, a: { hm: [0.12, 0.46, 84], ho: [0, 0.08, 0] }, y: 0.03 },
            { t: 1100, a: { hm: [0.06, 0, -4], ho: [0.06, 0, 0] } },
          ],
        },
        dead: {
          dur: 650,
          keys: [
            { t: 0, a: { hm: [0.06, 0, -4], ho: [0.06, -0.05, 0] } },
            { t: 200, a: { body: -25, hm: [-0.05, 0.08, 10], ho: [-0.05, 0.05, 20] } },
            { t: 650, e: "in", a: { body: -84, hm: [-0.2, -0.6, -6], ho: [-0.2, -0.5, -90] } },
          ],
        },
      },
    }
    ACTIONS["player:staff"]["skill:natures_veil"] = {
      dur: 1150, shot: 600, hit: 950, missile: "orb",
      keys: [
        { t: 0, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
        { t: 220, e: "out", a: { body: -6, hm: [0.12, 0.4, 40], ho: [0.05, 0.14, 0] }, y: 0.03 },
        { t: 520, a: { body: -7, hm: [0.1, 0.42, 48], ho: [0.05, 0.15, 0] }, y: 0.03, x: -0.02 },
        { t: 600, e: "in", a: { body: 13, hm: [0.4, 0.22, -95], ho: [-0.04, 0, 0] }, x: 0.04 },
        { t: 820, a: { body: 12, hm: [0.39, 0.21, -96], ho: [-0.04, 0, 0] }, x: 0.04 },
        { t: 1150, a: { hm: [0.02, 0, 0], ho: [0.06, -0.05, 0] } },
      ],
    }
    const MT = {
      biped: {
        idle: { rel: true, dur: 1600, loop: true, keys: [{ t: 0, a: { arm_m: 2, arm_o: -2 } }, { t: 800, a: { torso: -2, arm_m: -3, arm_o: 3 }, y: -0.012 }, { t: 1600, a: { arm_m: 2, arm_o: -2 } }] },
        hurt: { rel: true, dur: 480, keys: [{ t: 0, a: {} }, { t: 80, e: "out", a: { torso: -16, arm_m: -25, arm_o: -30, leg_f: 8 }, x: -0.05 }, { t: 230, a: { torso: -11, arm_m: -10, arm_o: -15, leg_f: 5 }, x: -0.045 }, { t: 480, a: {} }] },
        cast: { dur: 1000, keys: [{ t: 0, a: {} }, { t: 160, e: "out", a: { torso: 6, leg_f: 5, leg_b: -5 }, y: -0.02 }, { t: 380, e: "out", a: { torso: -8, arm_m: 165, weapon: 178, arm_o: 150, leg_f: 12, leg_b: -8 }, y: 0.08 }, { t: 750, a: { torso: -8, arm_m: 168, weapon: 180, arm_o: 155 }, y: 0.02 }, { t: 1000, a: {} }] },
        dead: { rel: true, fall: true, dur: 800, keys: [{ t: 0, a: {} }, { t: 140, e: "out", a: { torso: -20, arm_m: -30, arm_o: -40, leg_f: 10 }, x: -0.05, y: 0.06 }, { t: 800, e: "in", a: { torso: -86, arm_m: -70, arm_o: -50, leg_f: 25, leg_b: 10 }, x: -0.12 }] },
      },
      robed: {
        idle: { rel: true, dur: 2400, loop: true, keys: [{ t: 0, a: { torso: 1.5, arm_m: 2, arm_o: -2 } }, { t: 1200, a: { torso: -1.5, arm_m: -3, arm_o: 3 }, y: -0.008 }, { t: 2400, a: { torso: 1.5, arm_m: 2, arm_o: -2 } }] },
        hurt: { rel: true, dur: 520, keys: [{ t: 0, a: {} }, { t: 90, e: "out", a: { torso: -12, arm_m: -20, arm_o: -25 }, x: -0.04 }, { t: 260, a: { torso: -8, arm_m: -8, arm_o: -12 }, x: -0.035 }, { t: 520, a: {} }] },
        cast: { dur: 1100, keys: [{ t: 0, a: {} }, { t: 200, e: "out", a: { torso: 4 } }, { t: 450, e: "out", a: { torso: -8, arm_m: 165, weapon: 178, arm_o: 150 }, y: 0.05 }, { t: 850, a: { torso: -8, arm_m: 168, weapon: 180, arm_o: 155 }, y: 0.04 }, { t: 1100, a: {} }] },
        dead: { rel: true, fall: true, lift: 0.05, dur: 900, keys: [{ t: 0, a: {} }, { t: 180, e: "out", a: { torso: -15, arm_m: -20, arm_o: -30 }, x: -0.04, y: 0.03 }, { t: 900, e: "in", a: { torso: -86, arm_m: -60, arm_o: -45 }, x: -0.1 }] },
      },
      quad: {
        idle: { rel: true, dur: 2000, loop: true, keys: [{ t: 0, a: { head: 0 } }, { t: 1000, a: { torso: -1.5, head: 3 }, y: -0.006 }, { t: 2000, a: { head: 0 } }] },
        hurt: { rel: true, dur: 500, keys: [{ t: 0, a: {} }, { t: 90, e: "out", a: { torso: -8, head: -18, leg_fn: -10 }, x: -0.04 }, { t: 250, a: { torso: -5, head: -10, leg_fn: -5 }, x: -0.035 }, { t: 500, a: {} }] },
        cast: { dur: 1100, keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: -18, head: -28, leg_fn: 15, leg_ff: 10 } }, { t: 850, a: { torso: -19, head: -30, leg_fn: 16, leg_ff: 11 } }, { t: 1100, a: {} }] },
        dead: { rel: true, fall: true, lift: 0, dur: 800, keys: [{ t: 0, a: {} }, { t: 150, e: "out", a: { torso: -8, head: -20 }, x: -0.03 }, { t: 800, e: "in", a: { torso: 6, head: 30, leg_fn: 75, leg_ff: 65, leg_bn: -70, leg_bf: -60 }, x: -0.06, y: -0.2 }] },
      },
      "quad:stab": {
        attack: {
          dur: 900, hit: 430, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: -6, head: -22, leg_fn: -12, leg_bn: 8 }, x: -0.05 }, { t: 360, a: { torso: -7, head: -24, leg_fn: -13 }, x: -0.055 }, { t: 430, e: "in", a: { torso: 10, head: 28, leg_fn: 28, leg_ff: 18, leg_bn: -18, leg_bf: -12 }, x: 0.14 }, { t: 700, a: { torso: 9, head: 26, leg_fn: 26, leg_ff: 16, leg_bn: -16, leg_bf: -10 }, x: 0.135 }, { t: 900, a: {} }],
        },
        attack2: {
          dur: 1000, hit: 600, hits: [340], lunge: true,
          keys: [{ t: 0, a: {} }, { t: 240, e: "out", a: { torso: -5, head: -20 }, x: -0.03 }, { t: 340, e: "in", a: { torso: 8, head: 25, leg_fn: 20, leg_bn: -10 }, x: 0.09 }, { t: 470, e: "out", a: { torso: 0, head: -18, leg_fn: 5 }, x: 0.07 }, { t: 600, e: "in", a: { torso: 10, head: 30, leg_fn: 25, leg_ff: 15, leg_bn: -15 }, x: 0.13 }, { t: 820, a: { torso: 9, head: 28, leg_fn: 23, leg_ff: 14, leg_bn: -14 }, x: 0.125 }, { t: 1000, a: {} }],
        },
        skill: {
          dur: 1300, hit: 720, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: 6, head: -10, leg_fn: -20, leg_ff: -15, leg_bn: 20, leg_bf: 15 }, x: -0.04 }, { t: 560, e: "out", a: { torso: -12, head: -15, leg_fn: 55, leg_ff: 45, leg_bn: -50, leg_bf: -40 }, x: 0.08, y: 0.25 }, { t: 720, e: "in", a: { torso: 14, head: 32, leg_fn: 30, leg_ff: 20, leg_bn: -20, leg_bf: -15 }, x: 0.16 }, { t: 1050, a: { torso: 12, head: 30, leg_fn: 28, leg_ff: 18, leg_bn: -18, leg_bf: -13 }, x: 0.155 }, { t: 1300, a: {} }],
        },
      },
      "quad:slash": {
        attack: {
          dur: 1000, hit: 520, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { torso: -21, head: -12, leg_fn: 125, leg_ff: 40 }, x: -0.02 }, { t: 450, a: { torso: -22, head: -14, leg_fn: 130, leg_ff: 42 }, x: -0.025 }, { t: 520, e: "in", a: { torso: 8, head: 15, leg_fn: 25, leg_ff: 30 }, x: 0.1 }, { t: 780, a: { torso: 7, head: 13, leg_fn: 23, leg_ff: 28 }, x: 0.095 }, { t: 1000, a: {} }],
        },
        attack2: null,
        skill: {
          dur: 1300, hit: 760, ring: 760, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 500, e: "out", a: { torso: -32, head: -20, leg_fn: 135, leg_ff: 120 }, y: 0.02 }, { t: 660, a: { torso: -33, head: -22, leg_fn: 140, leg_ff: 125 }, y: 0.02 }, { t: 760, e: "in", a: { torso: 12, head: 20, leg_fn: 30, leg_ff: 25 }, x: 0.1 }, { t: 1050, a: { torso: 10, head: 18, leg_fn: 28, leg_ff: 23 }, x: 0.095 }, { t: 1300, a: {} }],
        },
      },
      "quad:smash": {
        attack: {
          dur: 1100, hit: 600, ring: 600, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 420, e: "out", a: { torso: -28, head: -18, leg_fn: 70, leg_ff: 55 }, y: 0.02 }, { t: 520, a: { torso: -30, head: -20, leg_fn: 72, leg_ff: 57 }, y: 0.02 }, { t: 600, e: "in", a: { torso: 12, head: 18, leg_fn: 20, leg_ff: 15 }, x: 0.09 }, { t: 880, a: { torso: 10, head: 16, leg_fn: 18, leg_ff: 13 }, x: 0.085 }, { t: 1100, a: {} }],
        },
        attack2: null,
        skill: {
          dur: 1400, hit: 820, ring: 820, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: 6, head: 5, leg_fn: -15, leg_bn: 15 }, x: -0.03 }, { t: 600, e: "out", a: { torso: -30, head: -20, leg_fn: 80, leg_ff: 65, leg_bn: -20 }, x: 0.05, y: 0.25 }, { t: 720, a: { torso: -32, head: -22, leg_fn: 82, leg_ff: 67, leg_bn: -20 }, x: 0.07, y: 0.26 }, { t: 820, e: "in", a: { torso: 14, head: 22, leg_fn: 20, leg_ff: 15 }, x: 0.12 }, { t: 1150, a: { torso: 12, head: 20, leg_fn: 18, leg_ff: 13 }, x: 0.115 }, { t: 1400, a: {} }],
        },
      },
      fly: {
        idle: { rel: true, dur: 900, loop: true, keys: [{ t: 0, a: { torso: 2 } }, { t: 450, e: "inout", a: { torso: -2 }, y: 0.035 }, { t: 900, e: "inout", a: { torso: 2 } }] },
        hurt: { rel: true, dur: 480, keys: [{ t: 0, a: {} }, { t: 80, e: "out", a: { torso: -25 }, x: -0.07, y: 0.04 }, { t: 240, a: { torso: -15 }, x: -0.06, y: 0.03 }, { t: 480, a: {} }] },
        cast: { rel: true, dur: 1000, keys: [{ t: 0, a: {} }, { t: 350, e: "out", a: { torso: -15 }, y: 0.15 }, { t: 700, a: { torso: -16 }, y: 0.16 }, { t: 1000, a: {} }] },
        dead: { rel: true, fall: true, dur: 900, keys: [{ t: 0, a: {} }, { t: 200, e: "out", a: { torso: -40 }, x: -0.04, y: 0.05 }, { t: 900, e: "in", a: { torso: -170 }, x: -0.08, g: 1 }] },
      },
      "fly:stab": {
        attack: {
          dur: 850, hit: 430, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 320, e: "out", a: { torso: -25 }, x: -0.06, y: 0.12 }, { t: 370, a: { torso: -27 }, x: -0.065, y: 0.13 }, { t: 430, e: "in", a: { torso: 35 }, x: 0.15, y: -0.05 }, { t: 650, a: { torso: 30 }, x: 0.14, y: -0.04 }, { t: 850, a: {} }],
        },
        attack2: {
          dur: 950, hit: 560, hits: [330], lunge: true,
          keys: [{ t: 0, a: {} }, { t: 220, e: "out", a: { torso: -20 }, x: -0.04, y: 0.1 }, { t: 330, e: "in", a: { torso: 30 }, x: 0.12, y: -0.03 }, { t: 450, e: "out", a: { torso: -15 }, x: 0.04, y: 0.1 }, { t: 560, e: "in", a: { torso: 35 }, x: 0.15, y: -0.04 }, { t: 760, a: { torso: 30 }, x: 0.14, y: -0.03 }, { t: 950, a: {} }],
        },
        skill: {
          dur: 1200, hit: 700, lunge: true, through: true,
          keys: [{ t: 0, a: {} }, { t: 500, e: "out", a: { torso: -35 }, x: -0.08, y: 0.25 }, { t: 620, a: { torso: -37 }, x: -0.085, y: 0.26 }, { t: 700, e: "in", a: { torso: 45 }, x: 0.18, y: -0.05 }, { t: 950, a: { torso: 38 }, x: 0.17, y: -0.04 }, { t: 1200, a: {} }],
        },
      },
      "fly:smash": {
        attack: {
          dur: 900, hit: 580, hits: [330], lunge: true,
          keys: [{ t: 0, a: {} }, { t: 230, e: "out", a: { torso: -15 }, x: -0.05, y: 0.06 }, { t: 330, e: "in", a: { torso: 20 }, x: 0.12 }, { t: 450, e: "out", a: { torso: -10 }, x: 0.02, y: 0.06 }, { t: 580, e: "in", a: { torso: 25 }, x: 0.14 }, { t: 760, a: { torso: 20 }, x: 0.13 }, { t: 900, a: {} }],
        },
        skill: {
          dur: 1200, hit: 720, ring: 720, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 520, e: "out", a: { torso: -30 }, x: -0.04, y: 0.3 }, { t: 620, a: { torso: -32 }, y: 0.31 }, { t: 720, e: "in", a: { torso: 40 }, x: 0.14, y: -0.06 }, { t: 980, a: { torso: 35 }, x: 0.13, y: -0.05 }, { t: 1200, a: {} }],
        },
      },
      "fly:ranged": {
        attack: {
          dur: 900, shot: 470, hit: 680, missile: "orb",
          keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { torso: -20 }, x: -0.04, y: 0.12 }, { t: 470, e: "in", a: { torso: 15 }, y: 0.08 }, { t: 700, a: { torso: 12 }, y: 0.07 }, { t: 900, a: {} }],
        },
        skill: {
          dur: 1200, shot: 760, hit: 980, missile: "orb",
          keys: [{ t: 0, a: {} }, { t: 620, e: "out", a: { torso: -28 }, x: -0.06, y: 0.25 }, { t: 760, e: "in", a: { torso: 18 }, y: 0.18 }, { t: 1000, a: { torso: 14 }, y: 0.16 }, { t: 1200, a: {} }],
        },
      },
      "biped:slash": {
        attack: {
          dur: 900, hit: 430, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: -12, arm_m: 160, weapon: 225, arm_o: 30, leg_f: -6 }, x: -0.03, y: 0.02 }, { t: 360, a: { torso: -13, arm_m: 165, weapon: 232, arm_o: 32 }, x: -0.035, y: 0.02 }, { t: 430, e: "in", a: { torso: 18, arm_m: 70, weapon: 50, arm_o: -25, leg_f: 12, leg_b: -10 }, x: 0.08 }, { t: 680, a: { torso: 16, arm_m: 66, weapon: 46, arm_o: -22, leg_f: 10, leg_b: -9 }, x: 0.075 }, { t: 900, a: {} }],
        },
        attack2: {
          dur: 900, hit: 420, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 290, e: "out", a: { torso: -10, arm_m: -30, weapon: -85, arm_o: 25 }, x: -0.03, y: -0.02 }, { t: 340, a: { torso: -11, arm_m: -35, weapon: -90, arm_o: 27 }, x: -0.035, y: -0.02 }, { t: 420, e: "in", a: { torso: 14, arm_m: 105, weapon: 125, arm_o: -30, leg_f: 12 }, x: 0.07 }, { t: 680, a: { torso: 12, arm_m: 102, weapon: 122, arm_o: -28, leg_f: 10 }, x: 0.065 }, { t: 900, a: {} }],
        },
        skill: {
          dur: 1250, hit: 700, ring: 700, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 220, e: "out", a: { torso: 10, leg_f: -10, leg_b: 10 }, y: -0.04 }, { t: 480, e: "out", a: { torso: -16, arm_m: 170, weapon: 235, arm_o: 150, leg_f: 25, leg_b: -20 }, x: 0.04, y: 0.35 }, { t: 590, a: { torso: -18, arm_m: 175, weapon: 240, arm_o: 155, leg_f: 25, leg_b: -20 }, x: 0.06, y: 0.36 }, { t: 700, e: "in", a: { torso: 24, arm_m: 65, weapon: 45, arm_o: -20, leg_f: 14, leg_b: -12 }, x: 0.11 }, { t: 1000, a: { torso: 22, arm_m: 62, weapon: 42, arm_o: -18, leg_f: 12, leg_b: -11 }, x: 0.105 }, { t: 1250, a: {} }],
        },
      },
      "biped:stab": {
        attack: {
          dur: 820, hit: 400, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 280, e: "out", a: { torso: -14, arm_m: 15, weapon: 100, arm_o: 40, leg_f: -8 }, x: -0.06, y: -0.03 }, { t: 330, a: { torso: -15, arm_m: 10, weapon: 102, arm_o: 42 }, x: -0.065, y: -0.03 }, { t: 400, e: "in", a: { torso: 20, arm_m: 95, weapon: 90, arm_o: -30, leg_f: 18, leg_b: -14 }, x: 0.13 }, { t: 620, a: { torso: 18, arm_m: 94, weapon: 90, arm_o: -28, leg_f: 16, leg_b: -12 }, x: 0.125 }, { t: 820, a: {} }],
        },
        attack2: {
          dur: 900, hit: 520, hits: [300], lunge: true,
          keys: [{ t: 0, a: {} }, { t: 200, e: "out", a: { torso: -10, arm_m: 25, weapon: 100, arm_o: 40 }, x: -0.04 }, { t: 300, e: "in", a: { torso: 14, arm_m: 90, weapon: 92, arm_o: 10, leg_f: 10 }, x: 0.07 }, { t: 420, e: "out", a: { torso: -4, arm_m: 35, weapon: 98, arm_o: 30 }, x: 0.03 }, { t: 520, e: "in", a: { torso: 18, arm_m: 95, weapon: 88, arm_o: -25, leg_f: 15, leg_b: -10 }, x: 0.1 }, { t: 720, a: { torso: 17, arm_m: 94, weapon: 88, arm_o: -23, leg_f: 13, leg_b: -9 }, x: 0.095 }, { t: 900, a: {} }],
        },
        skill: {
          dur: 1200, hit: 680, lunge: true, through: true,
          keys: [{ t: 0, a: {} }, { t: 420, e: "out", a: { torso: -20, arm_m: -10, weapon: 105, arm_o: 50, leg_f: -12, leg_b: 8 }, x: -0.1, y: -0.04 }, { t: 600, a: { torso: -22, arm_m: -15, weapon: 106, arm_o: 52, leg_f: -13, leg_b: 9 }, x: -0.11, y: -0.04 }, { t: 680, e: "in", a: { torso: 26, arm_m: 100, weapon: 90, arm_o: -40, leg_f: 25, leg_b: -20 }, x: 0.17 }, { t: 960, a: { torso: 24, arm_m: 98, weapon: 90, arm_o: -38, leg_f: 22, leg_b: -18 }, x: 0.16 }, { t: 1200, a: {} }],
        },
      },
      "biped:smash": {
        attack: {
          dur: 1000, hit: 520, ring: 520, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { torso: -14, arm_m: 165, weapon: 210, arm_o: 30, leg_f: -6 }, x: -0.03, y: 0.03 }, { t: 450, a: { torso: -15, arm_m: 170, weapon: 216, arm_o: 32 }, x: -0.035, y: 0.03 }, { t: 520, e: "in", a: { torso: 22, arm_m: 70, weapon: 60, arm_o: -20, leg_f: 13, leg_b: -10 }, x: 0.08 }, { t: 800, a: { torso: 20, arm_m: 66, weapon: 56, arm_o: -18, leg_f: 11, leg_b: -9 }, x: 0.075 }, { t: 1000, a: {} }],
        },
        attack2: {
          dur: 1000, hit: 500, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 360, e: "out", a: { torso: -12, arm_m: -30, weapon: -85, arm_o: 30 }, x: -0.04, y: -0.02 }, { t: 420, a: { torso: -13, arm_m: -35, weapon: -90, arm_o: 32 }, x: -0.045, y: -0.02 }, { t: 500, e: "in", a: { torso: 16, arm_m: 100, weapon: 115, arm_o: -25, leg_f: 10 }, x: 0.07 }, { t: 780, a: { torso: 14, arm_m: 97, weapon: 111, arm_o: -22, leg_f: 9 }, x: 0.065 }, { t: 1000, a: {} }],
        },
        skill: {
          dur: 1350, hit: 780, ring: 780, lunge: true,
          keys: [{ t: 0, a: {} }, { t: 260, e: "out", a: { torso: 12, leg_f: -10, leg_b: 10 }, y: -0.05 }, { t: 560, e: "out", a: { torso: -18, arm_m: 172, weapon: 215, arm_o: 150, leg_f: 25, leg_b: -20 }, x: 0.04, y: 0.4 }, { t: 680, a: { torso: -20, arm_m: 176, weapon: 220, arm_o: 155, leg_f: 25, leg_b: -20 }, x: 0.06, y: 0.41 }, { t: 780, e: "in", a: { torso: 26, arm_m: 65, weapon: 55, arm_o: -20, leg_f: 14, leg_b: -12 }, x: 0.1 }, { t: 1100, a: { torso: 24, arm_m: 62, weapon: 52, arm_o: -18, leg_f: 12, leg_b: -11 }, x: 0.095 }, { t: 1350, a: {} }],
        },
      },
      "biped:ranged": {
        attack: {
          dur: 900, shot: 480, hit: 700, missile: "orb",
          keys: [{ t: 0, a: {} }, { t: 200, e: "out", a: { torso: -4, arm_m: 92, weapon: "rest", arm_o: 70 } }, { t: 420, e: "out", a: { torso: -8, arm_m: 95, weapon: "rest", arm_o: -40 }, x: -0.02 }, { t: 480, e: "in", a: { torso: 6, arm_m: 90, weapon: "rest", arm_o: 30 }, x: 0.01 }, { t: 700, a: { torso: 5, arm_m: 90, weapon: "rest", arm_o: 25 }, x: 0.01 }, { t: 900, a: {} }],
        },
        skill: {
          dur: 1150, shot: 700, hit: 920, missile: "orb",
          keys: [{ t: 0, a: {} }, { t: 220, e: "out", a: { torso: -4, arm_m: 98, weapon: "rest", arm_o: 75 } }, { t: 600, e: "out", a: { torso: -14, arm_m: 102, weapon: "rest", arm_o: -55, leg_f: -8 }, x: -0.04 }, { t: 700, e: "in", a: { torso: 10, arm_m: 95, weapon: "rest", arm_o: 35, leg_f: 8 }, x: 0.02 }, { t: 950, a: { torso: 8, arm_m: 95, weapon: "rest", arm_o: 30 }, x: 0.02 }, { t: 1150, a: {} }],
        },
      },
      "biped:magic": {
        attack: {
          dur: 1050, shot: 560, hit: 800, missile: "orb",
          keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { torso: -16, arm_m: 160, weapon: 225, arm_o: 30, leg_f: -8 }, x: -0.02, y: 0.02 }, { t: 480, a: { torso: -17, arm_m: 163, weapon: 230, arm_o: 32 }, x: -0.025, y: 0.02 }, { t: 560, e: "in", a: { torso: 14, arm_m: 100, weapon: 130, arm_o: -15, leg_f: 10 }, x: 0.03 }, { t: 840, a: { torso: 12, arm_m: 98, weapon: 128, arm_o: -13, leg_f: 9 }, x: 0.03 }, { t: 1050, a: {} }],
        },
        skill: {
          dur: 1400, shot: 820, hit: 1080, missile: "orb",
          keys: [{ t: 0, a: {} }, { t: 500, e: "out", a: { torso: -16, arm_m: 165, weapon: 215, arm_o: 150, leg_f: -6 }, y: 0.06 }, { t: 740, a: { torso: -17, arm_m: 168, weapon: 220, arm_o: 155 }, y: 0.07 }, { t: 820, e: "in", a: { torso: 16, arm_m: 100, weapon: 110, arm_o: 60, leg_f: 12 }, x: 0.04 }, { t: 1150, a: { torso: 14, arm_m: 98, weapon: 108, arm_o: 55, leg_f: 10 }, x: 0.04 }, { t: 1400, a: {} }],
        },
      },
    }
    MT.blob = {
      idle: { rel: true, dur: 1800, loop: true, keys: [{ t: 0, a: { sq: 0 } }, { t: 900, e: "inout", a: { sq: 4, torso: -1, head: -3, limbs: -4 } }, { t: 1800, e: "inout", a: { sq: 0 } }] },
      hurt: { rel: true, dur: 520, keys: [{ t: 0, a: {} }, { t: 80, e: "out", a: { sq: -16, torso: -10, head: -15, limbs: -25 }, x: -0.05 }, { t: 240, a: { sq: 6, torso: -6, head: -8, limbs: -10 }, x: -0.045 }, { t: 520, a: {} }] },
      cast: { rel: true, dur: 1100, keys: [{ t: 0, a: {} }, { t: 250, e: "out", a: { sq: -15 } }, { t: 500, e: "out", a: { sq: 18, torso: -4, head: -25, limbs: -35 }, y: 0.06 }, { t: 850, a: { sq: 16, torso: -4, head: -27, limbs: -38 }, y: 0.05 }, { t: 1100, a: {} }] },
      dead: { rel: true, fall: true, lift: 0, dur: 1000, keys: [{ t: 0, a: {} }, { t: 150, e: "out", a: { sq: -15, torso: -8, head: -20 }, x: -0.03 }, { t: 380, e: "out", a: { sq: 10, torso: -4, head: -25 }, x: -0.04 }, { t: 1000, e: "in", a: { sq: -42, torso: -10, head: 25, limbs: 35 }, x: -0.06, g: 1 }] },
    }
    MT["blob:stab"] = {
      attack: {
        dur: 850, hit: 420, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { sq: -20, torso: -12, head: -35, limbs: -25 }, x: -0.04 }, { t: 360, a: { sq: -22, torso: -13, head: -38, limbs: -28 }, x: -0.045 }, { t: 420, e: "in", a: { sq: 16, torso: 14, head: 15, limbs: 35 }, x: 0.15 }, { t: 650, a: { sq: 10, torso: 12, head: 12, limbs: 30 }, x: 0.14 }, { t: 850, a: {} }],
      },
      attack2: {
        dur: 950, hit: 560, hits: [330], lunge: true,
        keys: [{ t: 0, a: {} }, { t: 220, e: "out", a: { sq: -15, torso: -8, head: -30 }, x: -0.03 }, { t: 330, e: "in", a: { sq: 12, torso: 10, head: 10, limbs: 25 }, x: 0.1 }, { t: 450, e: "out", a: { sq: -12, torso: -4, head: -30 }, x: 0.06 }, { t: 560, e: "in", a: { sq: 16, torso: 14, head: 15, limbs: 35 }, x: 0.15 }, { t: 760, a: { sq: 10, torso: 12, head: 12, limbs: 30 }, x: 0.14 }, { t: 950, a: {} }],
      },
      skill: {
        dur: 1250, hit: 720, lunge: true, through: true,
        keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { sq: -28, torso: -10, head: -35, limbs: -35 }, x: -0.05 }, { t: 560, e: "out", a: { sq: 22, torso: 10, head: -20, limbs: -20 }, x: 0.06, y: 0.3 }, { t: 720, e: "in", a: { sq: -18, torso: 16, head: 18, limbs: 40 }, x: 0.17 }, { t: 1000, a: { sq: -5, torso: 12, head: 12, limbs: 30 }, x: 0.16 }, { t: 1250, a: {} }],
      },
    }
    MT["blob:slash"] = {
      attack: {
        dur: 900, hit: 430, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { sq: -10, torso: -16, head: -20, limbs: -50 }, x: -0.03 }, { t: 360, a: { sq: -12, torso: -17, head: -22, limbs: -55 }, x: -0.035 }, { t: 430, e: "in", a: { sq: 10, torso: 18, head: 12, limbs: 70 }, x: 0.12 }, { t: 680, a: { sq: 6, torso: 15, head: 10, limbs: 60 }, x: 0.11 }, { t: 900, a: {} }],
      },
      attack2: MT["blob:stab"].attack,
      skill: {
        dur: 1200, hit: 680, lunge: true, through: true,
        keys: [{ t: 0, a: {} }, { t: 400, e: "out", a: { sq: -22, torso: -12, limbs: -40 }, x: -0.05 }, { t: 680, e: "in", a: { sq: 12, torso: 8, limbs: 60 }, x: 0.16, y: 0.1, r: 360 }, { t: 950, a: { sq: 5, torso: 6, limbs: 40 }, x: 0.15, r: 360 }, { t: 1200, a: {}, r: 360 }],
      },
    }
    MT["blob:smash"] = {
      attack: {
        dur: 1100, hit: 680, ring: 680, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 260, e: "out", a: { sq: -25, torso: -6, head: -15, limbs: -20 } }, { t: 500, e: "out", a: { sq: 22, torso: -6, head: -20, limbs: -35 }, x: 0.05, y: 0.32 }, { t: 590, a: { sq: 18, torso: -4, head: -22, limbs: -38 }, x: 0.07, y: 0.33 }, { t: 680, e: "in", a: { sq: -30, torso: 10, head: 15, limbs: 30 }, x: 0.12 }, { t: 900, a: { sq: -8, torso: 8, head: 10, limbs: 20 }, x: 0.11 }, { t: 1100, a: {} }],
      },
      attack2: {
        dur: 1000, hit: 640, hits: [340], lunge: true,
        keys: [{ t: 0, a: {} }, { t: 160, e: "out", a: { sq: -18 } }, { t: 260, e: "out", a: { sq: 15, torso: 6, limbs: -20 }, x: 0.05, y: 0.15 }, { t: 340, e: "in", a: { sq: -22, torso: 10, limbs: 25 }, x: 0.1 }, { t: 460, e: "out", a: { sq: 15, torso: 4, limbs: -20 }, x: 0.11, y: 0.15 }, { t: 640, e: "in", a: { sq: -26, torso: 12, limbs: 30 }, x: 0.14 }, { t: 820, a: { sq: -6, torso: 8, limbs: 20 }, x: 0.13 }, { t: 1000, a: {} }],
      },
      skill: {
        dur: 1400, hit: 860, ring: 860, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { sq: -32, torso: -8, head: -20, limbs: -30 } }, { t: 660, e: "out", a: { sq: 28, torso: -8, head: -28, limbs: -45 }, x: 0.06, y: 0.5 }, { t: 760, a: { sq: 24, torso: -6, head: -30, limbs: -48 }, x: 0.08, y: 0.51 }, { t: 860, e: "in", a: { sq: -36, torso: 12, head: 18, limbs: 35 }, x: 0.13 }, { t: 1150, a: { sq: -10, torso: 10, head: 12, limbs: 25 }, x: 0.12 }, { t: 1400, a: {} }],
      },
    }
    MT["blob:ranged"] = {
      attack: {
        dur: 950, shot: 470, hit: 690, missile: "orb",
        keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { sq: -20, torso: -10, head: -25, limbs: -30 }, x: -0.02 }, { t: 470, e: "in", a: { sq: 16, torso: 12, head: 15, limbs: 30 }, x: 0.03 }, { t: 720, a: { sq: 12, torso: 10, head: 12, limbs: 25 }, x: 0.03 }, { t: 950, a: {} }],
      },
      skill: {
        dur: 1300, shot: 780, hit: 1020, missile: "orb",
        keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { sq: -18 } }, { t: 640, e: "out", a: { sq: 22, torso: -10, head: -30, limbs: -45 }, y: 0.06 }, { t: 780, e: "in", a: { sq: -10, torso: 14, head: 18, limbs: 35 }, x: 0.04 }, { t: 1050, a: { sq: -4, torso: 12, head: 15, limbs: 30 }, x: 0.04 }, { t: 1300, a: {} }],
      },
    }
    MT["blob:magic"] = MT["blob:ranged"]
    MT.fish = {
      idle: { rel: true, dur: 1400, loop: true, keys: [{ t: 0, a: { torso: 2 } }, { t: 700, e: "inout", a: { torso: -2, sq: 3, head: -4 }, y: 0.03 }, { t: 1400, e: "inout", a: { torso: 2 } }] },
      hurt: { rel: true, dur: 500, keys: [{ t: 0, a: {} }, { t: 80, e: "out", a: { torso: -22, sq: -12, head: -15, limbs: -30 }, x: -0.07, y: 0.03 }, { t: 250, a: { torso: -12, sq: 5, head: -8 }, x: -0.06, y: 0.02 }, { t: 500, a: {} }] },
      cast: { rel: true, dur: 1100, keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { sq: -10 } }, { t: 550, e: "out", a: { torso: -14, sq: 12, head: -25, limbs: -35 }, y: 0.12 }, { t: 850, a: { torso: -15, sq: 10, head: -27, limbs: -38 }, y: 0.13 }, { t: 1100, a: {} }] },
      dead: { rel: true, fall: true, dur: 1000, keys: [{ t: 0, a: {} }, { t: 180, e: "out", a: { torso: -30, sq: -10, head: -25 }, x: -0.04, y: 0.05 }, { t: 1000, e: "in", a: { torso: -170, sq: -8, head: 20, limbs: 30 }, x: -0.08, g: 1 }] },
    }
    MT["fish:stab"] = {
      attack: {
        dur: 850, hit: 420, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: -16, sq: -12, head: -30, limbs: -35 }, x: -0.06, y: 0.06 }, { t: 360, a: { torso: -17, sq: -13, head: -32, limbs: -38 }, x: -0.065, y: 0.065 }, { t: 420, e: "in", a: { torso: 16, sq: 14, head: 15, limbs: 40 }, x: 0.17, y: -0.03 }, { t: 650, a: { torso: 13, sq: 9, head: 12, limbs: 32 }, x: 0.16, y: -0.02 }, { t: 850, a: {} }],
      },
      attack2: {
        dur: 950, hit: 560, hits: [330], lunge: true,
        keys: [{ t: 0, a: {} }, { t: 220, e: "out", a: { torso: -12, sq: -10, head: -25, limbs: -30 }, x: -0.04, y: 0.05 }, { t: 330, e: "in", a: { torso: 12, sq: 10, head: 10, limbs: 30 }, x: 0.12 }, { t: 450, e: "out", a: { torso: -8, sq: -8, head: -25, limbs: -25 }, x: 0.06, y: 0.05 }, { t: 560, e: "in", a: { torso: 16, sq: 14, head: 15, limbs: 40 }, x: 0.16, y: -0.02 }, { t: 760, a: { torso: 13, sq: 9, head: 12, limbs: 32 }, x: 0.15 }, { t: 950, a: {} }],
      },
      skill: {
        dur: 1200, hit: 680, lunge: true, through: true,
        keys: [{ t: 0, a: {} }, { t: 450, e: "out", a: { torso: -22, sq: -18, head: -35, limbs: -45 }, x: -0.09, y: 0.12 }, { t: 600, a: { torso: -24, sq: -20, head: -37, limbs: -48 }, x: -0.1, y: 0.13 }, { t: 680, e: "in", a: { torso: 18, sq: 18, head: 18, limbs: 45 }, x: 0.19, y: -0.03 }, { t: 950, a: { torso: 14, sq: 10, head: 14, limbs: 35 }, x: 0.18 }, { t: 1200, a: {} }],
      },
    }
    MT["fish:slash"] = MT["fish:smash"] = MT["fish:stab"]
    MT["fish:ranged"] = {
      attack: {
        dur: 950, shot: 470, hit: 690, missile: "orb", from: "head",
        keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { torso: -18, sq: -10, head: -28, limbs: -35 }, x: -0.03, y: 0.08 }, { t: 470, e: "in", a: { torso: 12, sq: 12, head: 20, limbs: 30 }, x: 0.02, y: 0.04 }, { t: 720, a: { torso: 10, sq: 8, head: 16, limbs: 25 }, x: 0.02, y: 0.04 }, { t: 950, a: {} }],
      },
      skill: {
        dur: 1300, shot: 780, hit: 1020, missile: "orb", from: "head",
        keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { sq: -12 } }, { t: 640, e: "out", a: { torso: -24, sq: 14, head: -35, limbs: -45 }, x: -0.04, y: 0.18 }, { t: 780, e: "in", a: { torso: 15, sq: -8, head: 22, limbs: 35 }, x: 0.03, y: 0.1 }, { t: 1050, a: { torso: 12, sq: -3, head: 18, limbs: 30 }, x: 0.03, y: 0.09 }, { t: 1300, a: {} }],
      },
    }
    MT["fish:magic"] = MT["fish:ranged"]
    MT.centaur = {
      idle: { rel: true, dur: 1600, loop: true, keys: [{ t: 0, a: { arm_m: 2, arm_o: -2 } }, { t: 800, a: { torso: -2, horse: -1, arm_m: -3, arm_o: 3 }, y: -0.008 }, { t: 1600, a: { arm_m: 2, arm_o: -2 } }] },
      hurt: { rel: true, dur: 480, keys: [{ t: 0, a: {} }, { t: 80, e: "out", a: { torso: -14, horse: -6, arm_m: -20, arm_o: -25, scut: 8 }, x: -0.05 }, { t: 240, a: { torso: -9, horse: -4, arm_m: -8, arm_o: -12 }, x: -0.045 }, { t: 480, a: {} }] },
      cast: { dur: 1000, keys: [{ t: 0, a: {} }, { t: 160, e: "out", a: { torso: 4, horse: 4 } }, { t: 380, e: "out", a: { torso: -8, horse: -16, arm_m: 165, weapon: 178, arm_o: 150 } }, { t: 750, a: { torso: -8, horse: -17, arm_m: 168, weapon: 180, arm_o: 155 } }, { t: 1000, a: {} }] },
      dead: { rel: true, fall: true, lift: 0, dur: 900, keys: [{ t: 0, a: {} }, { t: 150, e: "out", a: { torso: -15, horse: -6, arm_m: -20, arm_o: -30, scut: 10 }, x: -0.03 }, { t: 900, e: "in", a: { torso: -35, horse: 5, arm_m: -45, arm_o: -55, legs: 75, legs_b: -70 }, x: -0.06, y: -0.2 }] },
    }
    MT["centaur:ranged"] = {
      attack: MT["biped:ranged"].attack,
      skill: { ...MT["biped:ranged"].skill, keys: MT["biped:ranged"].skill.keys.map(k => ({ ...k, a: { ...k.a, horse: { 220: -6, 600: -18, 700: -4, 950: -3 }[k.t] ?? 0 } })) },
    }
    MT["centaur:magic"] = MT["centaur:ranged"]
    MT.bug = {
      idle: { rel: true, dur: 1600, loop: true, keys: [{ t: 0, a: { claws: 0 } }, { t: 800, e: "inout", a: { torso: -1.5, claws: -6, tail: -5, head: -3, sq: 2 } }, { t: 1600, e: "inout", a: { claws: 0 } }] },
      hurt: { rel: true, dur: 500, keys: [{ t: 0, a: {} }, { t: 80, e: "out", a: { torso: -10, claws: -25, tail: -20, head: -15, scut: 10, sq: -6 }, x: -0.05 }, { t: 250, a: { torso: -6, claws: -12, tail: -10, head: -8, scut: 6 }, x: -0.045 }, { t: 500, a: {} }] },
      cast: { rel: true, dur: 1100, keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: -12, claws: -50, tail: -30, head: -20, sq: 6 } }, { t: 800, a: { torso: -13, claws: -55, tail: -32, head: -22, sq: 6 } }, { t: 1100, a: {} }] },
      dead: { rel: true, fall: true, dur: 900, keys: [{ t: 0, a: {} }, { t: 150, e: "out", a: { torso: -15, claws: -30, tail: -20, scut: 15 }, x: -0.03 }, { t: 900, e: "in", a: { torso: -170, claws: 40, tail: 30, head: 20, scut: 25 }, x: -0.06 }] },
    }
    MT["bug:smash"] = {
      attack: {
        dur: 1000, hit: 560, ring: 560, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { torso: -12, claws: -60, head: -25, tail: -20, scut: 12 }, x: -0.02 }, { t: 470, a: { torso: -13, claws: -64, head: -27, tail: -22, scut: 12 }, x: -0.025 }, { t: 560, e: "in", a: { torso: 12, claws: 40, head: 25, tail: 10, sq: -6 }, x: 0.12 }, { t: 800, a: { torso: 10, claws: 35, head: 22, tail: 8 }, x: 0.115 }, { t: 1000, a: {} }],
      },
      attack2: {
        dur: 950, hit: 560, hits: [330], lunge: true,
        keys: [{ t: 0, a: {} }, { t: 220, e: "out", a: { torso: -8, claws: -35, head: -20, scut: 10 }, x: -0.02 }, { t: 330, e: "in", a: { torso: 8, claws: 30, head: 18 }, x: 0.08 }, { t: 450, e: "out", a: { torso: -4, claws: -30, head: -18, scut: 10 }, x: 0.06 }, { t: 560, e: "in", a: { torso: 10, claws: 35, head: 22 }, x: 0.12 }, { t: 760, a: { torso: 9, claws: 32, head: 20 }, x: 0.115 }, { t: 950, a: {} }],
      },
      skill: {
        dur: 1300, hit: 780, ring: 780, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: 6, sq: -12, scut: 8 } }, { t: 600, e: "out", a: { torso: -16, claws: -70, head: -30, tail: -25, sq: 8, legs: 25 }, x: 0.06, y: 0.3 }, { t: 690, a: { torso: -17, claws: -72, head: -32, tail: -26, sq: 8, legs: 25 }, x: 0.08, y: 0.31 }, { t: 780, e: "in", a: { torso: 14, claws: 45, head: 28, tail: 12, sq: -10 }, x: 0.13 }, { t: 1050, a: { torso: 12, claws: 40, head: 25, tail: 10 }, x: 0.125 }, { t: 1300, a: {} }],
      },
    }
    MT["bug:stab"] = {
      attack: {
        dur: 900, hit: 450, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 320, e: "out", a: { torso: -8, tail: -30, claws: -20, head: -10, scut: 10 }, x: -0.03 }, { t: 380, a: { torso: -9, tail: -33, claws: -22, head: -11, scut: 10 }, x: -0.035 }, { t: 450, e: "in", a: { torso: 10, tail: 60, claws: 30, head: 12 }, x: 0.1 }, { t: 700, a: { torso: 9, tail: 55, claws: 26, head: 10 }, x: 0.095 }, { t: 900, a: {} }],
      },
      attack2: {
        dur: 950, hit: 560, hits: [330], lunge: true,
        keys: [{ t: 0, a: {} }, { t: 220, e: "out", a: { torso: -6, claws: -35, tail: -10, scut: 10 }, x: -0.02 }, { t: 330, e: "in", a: { torso: 8, claws: 35, tail: 5 }, x: 0.09 }, { t: 450, e: "out", a: { torso: -2, claws: -30, scut: 10 }, x: 0.07 }, { t: 560, e: "in", a: { torso: 10, claws: 40, tail: 10 }, x: 0.12 }, { t: 760, a: { torso: 9, claws: 36, tail: 8 }, x: 0.115 }, { t: 950, a: {} }],
      },
      skill: {
        dur: 1250, hit: 720, lunge: true, through: true,
        keys: [{ t: 0, a: {} }, { t: 480, e: "out", a: { torso: -14, tail: -45, claws: -40, head: -15, scut: 14 }, x: -0.06 }, { t: 640, a: { torso: -15, tail: -48, claws: -42, head: -16, scut: 14 }, x: -0.065 }, { t: 720, e: "in", a: { torso: 14, tail: 75, claws: 40, head: 15 }, x: 0.16 }, { t: 1000, a: { torso: 12, tail: 70, claws: 36, head: 13 }, x: 0.15 }, { t: 1250, a: {} }],
      },
    }
    MT["bug:slash"] = {
      attack: {
        dur: 950, hit: 470, lunge: true,
        keys: [{ t: 0, a: {} }, { t: 340, e: "out", a: { torso: -15, claws: -70, head: -10, tail: -15, scut: 10 }, x: -0.02 }, { t: 400, a: { torso: -16, claws: -74, head: -11, tail: -16, scut: 10 }, x: -0.025 }, { t: 470, e: "in", a: { torso: 15, claws: 80, head: 12, tail: 10 }, x: 0.12 }, { t: 720, a: { torso: 13, claws: 72, head: 10, tail: 8 }, x: 0.115 }, { t: 950, a: {} }],
      },
      attack2: MT["bug:smash"].attack2,
      skill: {
        dur: 1300, hit: 760, hits: [420], lunge: true, through: true,
        keys: [{ t: 0, a: {} }, { t: 300, e: "out", a: { torso: -15, claws: -70, scut: 12 }, x: -0.03 }, { t: 420, e: "in", a: { torso: 12, claws: 70 }, x: 0.08 }, { t: 640, e: "out", a: { torso: -12, claws: -75, scut: 12 }, x: 0.06 }, { t: 760, e: "in", a: { torso: 16, claws: 85, head: 12 }, x: 0.17 }, { t: 1050, a: { torso: 14, claws: 78, head: 10 }, x: 0.16 }, { t: 1300, a: {} }],
      },
    }
    MT["bug:ranged"] = MT["bug:magic"] = {
      attack: { ...MT["fish:ranged"].attack, keys: MT["bug:stab"].attack.keys.map(k => ({ ...k, x: (k.x || 0) * 0.3 })), shot: 450, hit: 670 },
      skill: { ...MT["fish:ranged"].skill, keys: MT["bug:stab"].skill.keys.map(k => ({ ...k, x: (k.x || 0) * 0.3 })), shot: 720, hit: 950, through: false },
    }
    MT["quad:slash"].attack2 = MT["quad:smash"].attack2 = MT["quad:stab"].attack
    MT["quad:ranged"] = {
      attack: {
        dur: 950, shot: 470, hit: 690, missile: "orb", from: "head",
        keys: [{ t: 0, a: {} }, { t: 380, e: "out", a: { torso: -10, head: -25, leg_fn: 10 }, x: -0.03 }, { t: 470, e: "in", a: { torso: 8, head: 22, leg_fn: -5, leg_bn: -8 }, x: 0.03 }, { t: 720, a: { torso: 7, head: 20 }, x: 0.03 }, { t: 950, a: {} }],
      },
      skill: {
        dur: 1250, shot: 760, hit: 1000, missile: "orb", from: "head",
        keys: [{ t: 0, a: {} }, { t: 620, e: "out", a: { torso: -20, head: -32, leg_fn: 25, leg_ff: 15 }, x: -0.04 }, { t: 760, e: "in", a: { torso: 10, head: 26, leg_fn: 5, leg_bn: -10 }, x: 0.05 }, { t: 1000, a: { torso: 9, head: 24 }, x: 0.05 }, { t: 1250, a: {} }],
      },
    }
    MT["quad:magic"] = MT["quad:ranged"]
    MT["fly:magic"] = MT["fly:ranged"]
    const STILL_BOW = new Set(["girl_pyre_hunter", "girl_shadow_archer", "girl_centaur_archer", "girl_brine_marksman", "girl_frost_sniper", "girl_gobo_shooty"])
    function monsterActions(id, def) {
      const tmpl = def.tmpl
      if (!MT[tmpl] || ACTIONS[id]?.__tmpl) return
      const style = MONSTERS[id.replace(/^girl_/, "")]?.[1] || "smash"
      const src = { ...MT[tmpl], ...(MT[tmpl + ":" + style] || MT["biped:" + style] || MT[tmpl + ":smash"] || MT["biped:smash"]) }
      const P = def.parts
      const rest = n => P[n]?.aim || 0
      const set = { __tmpl: tmpl }
      for (const [name, act] of Object.entries(src)) {
        const keys = act.keys.map(k => ({ ...k, a: { ...k.a } }))
        for (const k of keys) {
          const a = k.a
          const t = (a.torso || 0) + (a.horse || 0)
          if (!act.rel) {
            const A = a.arm_m
            const W = !P.weapon ? null : a.weapon === "rest" ? rest("weapon") : a.weapon
            delete a.weapon
            if (def.two && W != null) a.arm_m = W - rest("weapon") + t
            else if (A != null) {
              a.arm_m = A - rest("arm_m") + t
              if (W != null) a.weapon = W - rest("weapon") - A + rest("arm_m")
            }
            if (a.arm_o != null) a.arm_o += t - rest("arm_o")
          }
          if (STILL_BOW.has(id)) (a.arm_m = 0), delete a.weapon
          if (def.two) a.arm_o = a.arm_m
          const lean = tmpl === "centaur" ? a.horse || 0 : t
          if (!act.fall && lean) for (const n of Object.keys(P)) if (n.startsWith("leg")) a[n] = (a[n] || 0) + lean
          if (act.fall && k.y < 0 && def.legs) k.y = (k.y * def.legs) / 0.45
          if (k.g) k.y = (k.y || 0) - (def.hover || 0) * k.g
        }
        if (!act.rel)
          for (const n of ["arm_m", "arm_o", "weapon"]) {
            const first = keys.find(k => k.a[n] != null)
            if (!first) continue
            const off = -Math.round(first.a[n] / 360) * 360
            for (const k of keys) if (k.a[n] != null) k.a[n] += off
          }
        set[name] = { ...act, keys }
      }
      ACTIONS[id] = Object.assign(set, ACTIONS[id])
    }
    ACTIONS["player:great"] = {
      idle: { dur: 1800, loop: true, keys: [{ t: 0, a: { hm: [0.06, -0.05, 104] } }, { t: 900, a: { body: 2, hm: [0.06, -0.035, 102] }, y: -0.01 }, { t: 1800, a: { hm: [0.06, -0.05, 104] } }] },
      attack: {
        dur: 760, hit: 300, ring: 300, lunge: true,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 180, e: "out", a: { body: -12, hm: [0.02, 0.45, 75] }, x: -0.03 },
          { t: 300, e: "in", a: { body: 20, hm: [0.48, 0.07, -112] }, x: 0.07 },
          { t: 560, a: { body: 18, hm: [0.47, 0.06, -113] }, x: 0.065 },
          { t: 760, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      attack2: {
        dur: 760, hit: 300, lunge: true,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 180, e: "out", a: { body: -14, hm: [-0.16, 0.2, 98] }, x: -0.03 },
          { t: 300, e: "in", a: { body: 14, hm: [0.5, 0.22, -78] }, x: 0.06 },
          { t: 400, e: "out", a: { body: 18, hm: [0.38, 0.1, -124] }, x: 0.07 },
          { t: 580, a: { body: 17, hm: [0.37, 0.09, -125] }, x: 0.065 },
          { t: 760, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      attack3: {
        dur: 1000, hit: 560, hits: [260], ring: 560, lunge: true,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 160, e: "out", a: { body: 10, hm: [0.12, -0.12, 150] }, y: -0.03 },
          { t: 260, e: "in", a: { body: -14, hm: [0.4, 0.5, 15] }, x: 0.05, y: 0.04 },
          { t: 420, e: "out", a: { body: -12, hm: [0.05, 0.55, 80] }, x: 0.05, y: 0.08 },
          { t: 560, e: "in", a: { body: 22, hm: [0.48, 0.06, -114] }, x: 0.1 },
          { t: 800, a: { body: 20, hm: [0.47, 0.05, -115] }, x: 0.095 },
          { t: 1000, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      "skill:cleave": {
        dur: 1300, hit: 700, ring: 700, lunge: true,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 200, e: "out", a: { body: 8, hm: [0.0, -0.05, 130] }, x: -0.02, y: -0.04 },
          { t: 450, e: "out", a: { body: -18, hm: [0.0, 0.5, 95] }, x: 0.02, y: 0.35 },
          { t: 580, a: { body: -20, hm: [0.02, 0.58, 105] }, x: 0.05, y: 0.36 },
          { t: 700, e: "in", a: { body: 28, hm: [0.52, 0.04, -116] }, x: 0.12 },
          { t: 1050, a: { body: 26, hm: [0.51, 0.03, -117] }, x: 0.115 },
          { t: 1300, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      "skill:maim": {
        dur: 1350, hit: 900, hits: [380, 640], lunge: true, color: 0xff3b3b,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 240, e: "out", a: { body: -12, hm: [0.02, 0.48, 80] }, x: -0.03 },
          { t: 380, e: "in", a: { body: 18, hm: [0.48, 0.07, -112] }, x: 0.06 },
          { t: 520, e: "out", a: { body: 12, hm: [0.3, -0.1, -160] }, x: 0.06, y: -0.02 },
          { t: 640, e: "in", a: { body: -12, hm: [0.42, 0.5, 18] }, x: 0.08, y: 0.04 },
          { t: 770, e: "out", a: { body: -14, hm: [0.05, 0.56, 85] }, x: 0.08, y: 0.06 },
          { t: 900, e: "in", a: { body: 24, hm: [0.52, 0.05, -115] }, x: 0.13 },
          { t: 1150, a: { body: 22, hm: [0.51, 0.04, -116] }, x: 0.125 },
          { t: 1350, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      "skill:crippling_slash": {
        dur: 1400, hit: 900, hits: [520], ring: 900, lunge: true, color: 0xff8a3b,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 260, e: "out", a: { body: -14, hm: [-0.14, 0.02, 116] }, y: -0.04 },
          { t: 420, a: { body: -15, hm: [-0.15, 0.01, 117] }, y: -0.04 },
          { t: 520, e: "in", a: { body: 16, hm: [0.5, 0.0, -100] }, x: 0.06 },
          { t: 620, e: "out", a: { body: 14, hm: [0.42, -0.04, -130] }, x: 0.06 },
          { t: 780, e: "inout", a: { body: -16, hm: [-0.15, 0.02, 120] }, x: 0.04, y: -0.03 },
          { t: 900, e: "in", a: { body: 22, hm: [0.52, -0.01, -102] }, x: 0.11 },
          { t: 1150, a: { body: 20, hm: [0.51, -0.02, -103] }, x: 0.105 },
          { t: 1400, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      "skill:stunning_blow": {
        dur: 1350, hit: 820, ring: 820, lunge: true,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 320, e: "out", a: { body: -16, hm: [-0.02, 0.6, 115] }, y: 0.05 },
          { t: 720, a: { body: -17, hm: [-0.02, 0.62, 117] }, y: 0.05 },
          { t: 820, e: "in", a: { body: 26, hm: [0.5, 0.05, -115] }, x: 0.11 },
          { t: 1100, a: { body: 24, hm: [0.49, 0.04, -116] }, x: 0.105 },
          { t: 1350, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      "skill:sweep": {
        dur: 1300, hit: 720, ring: 720, lunge: true,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 280, e: "out", a: { body: -18, hm: [-0.22, 0.16, 105] }, x: -0.04 },
          { t: 600, a: { body: -19, hm: [-0.23, 0.16, 107] }, x: -0.045 },
          { t: 720, e: "in", a: { body: 16, hm: [0.52, 0.16, -88] }, x: 0.07 },
          { t: 820, e: "out", a: { body: 20, hm: [0.42, 0.1, -122] }, x: 0.08 },
          { t: 1050, a: { body: 18, hm: [0.41, 0.09, -123] }, x: 0.075 },
          { t: 1300, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      skill: {
        dur: 1400, hit: 880, ring: 880, lunge: true,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 220, e: "out", a: { body: -10, hm: [0.42, 0.18, -75] }, y: -0.02 },
          { t: 820, e: "linear", a: { body: -6, hm: [0.42, 0.18, -75] }, y: 0.05, r: 720 },
          { t: 880, e: "in", a: { body: 24, hm: [0.5, 0.05, -114] }, x: 0.06, r: 720 },
          { t: 1150, a: { body: 22, hm: [0.49, 0.04, -115] }, x: 0.06, r: 720 },
          { t: 1400, a: { hm: [0.06, -0.05, 104] }, r: 720 },
        ],
      },
      hurt: {
        dur: 450,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 80, e: "out", a: { body: -12, hm: [0.06, 0.08, 20] }, x: -0.05 },
          { t: 250, a: { body: -8, hm: [0.06, 0.07, 25] }, x: -0.04 },
          { t: 450, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      cast: {
        dur: 1150,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 300, e: "out", a: { body: -6, hm: [0.08, 0.6, 20] }, y: 0.03 },
          { t: 850, a: { body: -6, hm: [0.08, 0.61, 20] }, y: 0.03 },
          { t: 1150, a: { hm: [0.06, -0.05, 104] } },
        ],
      },
      dead: {
        dur: 700,
        keys: [
          { t: 0, a: { hm: [0.06, -0.05, 104] } },
          { t: 220, a: { body: -25, hm: [-0.05, 0.1, 60] } },
          { t: 700, e: "in", a: { body: -84, hm: [-0.15, -0.6, -84] } },
        ],
      },
    }
    const shifted = (set, dhm, dho, skip) =>
      Object.fromEntries(
        Object.entries(set).map(([n, a]) => [
          n,
          skip.includes(n)
            ? a
            : { ...a, keys: a.keys.map(k => ({ ...k, a: { ...k.a, ...(k.a.hm && { hm: k.a.hm.map((v, i) => v + dhm[i]) }), ...(k.a.ho && { ho: k.a.ho.map((v, i) => v + dho[i]) }) } })) },
        ]),
      )
    ACTIONS["player:spear:shield"] = shifted(ACTIONS["player:spear"], [0, 0, 0], [-0.12, -0.15, 0], ["cast", "dead"])
    const offOf = id => {
      const k = String(id || "")
      return !k ? "" : /dirk|defender/.test(k) ? "dagger" : /codex|tome/.test(k) ? "book" : /eye_watch|relic/.test(k) ? "relic" : "shield"
    }
    const OFF_TRACKS = {
      book: {
        idle: [{ t: 0, ho: [0.02, -0.03, 0] }, { t: 0.5, ho: [0.02, -0.015, 2] }, { t: 1, ho: [0.02, -0.03, 0] }],
        attack: [{ t: 0, ho: [0.02, -0.03, 0] }, { t: "pre", ho: [0.1, -0.06, -5] }, { t: "hit", ho: [0.26, -0.09, -15] }, { t: "hold", ho: [0.25, -0.09, -13] }, { t: 1, ho: [0.02, -0.03, 0] }],
        hurt: [{ t: 0, ho: [0.02, -0.03, 0] }, { t: 0.2, ho: [-0.02, 0.01, 15] }, { t: 1, ho: [0.02, -0.03, 0] }],
        cast: [{ t: 0, ho: [0.02, -0.03, 0] }, { t: 0.25, ho: [0, 0.33, -10] }, { t: 0.75, ho: [0, 0.34, -10] }, { t: 1, ho: [0.02, -0.03, 0] }],
        dead: [{ t: 0, ho: [0.02, -0.03, 0] }, { t: 0.3, ho: [-0.05, -0.02, 20] }, { t: 1, ho: [0.05, -0.6, -90] }],
      },
      relic: {
        idle: [{ t: 0, ho: [0.04, 0.1, 0] }, { t: 0.5, ho: [0.04, 0.12, 0] }, { t: 1, ho: [0.04, 0.1, 0] }],
        attack: [{ t: 0, ho: [0.04, 0.1, 0] }, { t: "pre", ho: [0.06, 0.16, 0] }, { t: "hit", ho: [0.16, 0.22, 0] }, { t: "hold", ho: [0.15, 0.21, 0] }, { t: 1, ho: [0.04, 0.1, 0] }],
        hurt: [{ t: 0, ho: [0.04, 0.1, 0] }, { t: 0.2, ho: [-0.02, 0.12, 15] }, { t: 1, ho: [0.04, 0.1, 0] }],
        cast: [{ t: 0, ho: [0.04, 0.1, 0] }, { t: 0.25, ho: [-0.02, 0.5, 0] }, { t: 0.75, ho: [-0.02, 0.52, 0] }, { t: 1, ho: [0.04, 0.1, 0] }],
        dead: [{ t: 0, ho: [0.04, 0.1, 0] }, { t: 0.3, ho: [-0.05, 0.05, 20] }, { t: 1, ho: [0.08, -0.62, 0] }],
      },
      dagger: {
        idle: [{ t: 0, ho: [0.05, -0.06, -15] }, { t: 0.5, ho: [0.05, -0.045, -13] }, { t: 1, ho: [0.05, -0.06, -15] }],
        attack: [{ t: 0, ho: [0.05, -0.06, -15] }, { t: "pre", ho: [0.02, 0.04, 20] }, { t: "hold", ho: [0.02, 0.04, 20] }, { t: 1, ho: [0.05, -0.06, -15] }],
        hurt: [{ t: 0, ho: [0.05, -0.06, -15] }, { t: 0.2, ho: [0.02, 0.06, 45] }, { t: 1, ho: [0.05, -0.06, -15] }],
        cast: [{ t: 0, ho: [0.05, -0.06, -15] }, { t: 0.25, ho: [0, 0.4, 80] }, { t: 0.75, ho: [0, 0.41, 80] }, { t: 1, ho: [0.05, -0.06, -15] }],
        dead: [{ t: 0, ho: [0.05, -0.06, -15] }, { t: 0.3, ho: [-0.05, 0.05, 20] }, { t: 1, ho: [0.1, -0.64, 0] }],
      },
    }
    const OFF_ACTIONS = {
      "off:stab": {
        dur: 420, hit: 150, lunge: true, tip: "off", own: true,
        keys: [
          { t: 0, a: { ho: [0.05, -0.06, -15] } },
          { t: 80, e: "out", a: { body: -6, ho: [-0.04, 0.02, 5] }, x: -0.02 },
          { t: 150, e: "in", a: { body: 12, ho: [0.38, 0.06, -5] }, x: 0.06 },
          { t: 300, a: { body: 10, ho: [0.37, 0.06, -5] }, x: 0.055 },
          { t: 420, a: { ho: [0.05, -0.06, -15] } },
        ],
      },
      "off:slash": {
        dur: 480, hit: 200, lunge: true, tip: "off", own: true,
        keys: [
          { t: 0, a: { ho: [0.05, -0.06, -15] } },
          { t: 110, e: "out", a: { body: -8, ho: [0.1, 0.3, 70] }, y: 0.02 },
          { t: 200, e: "in", a: { body: 14, ho: [0.35, 0, -60] }, x: 0.05 },
          { t: 360, a: { body: 12, ho: [0.34, 0, -61] }, x: 0.045 },
          { t: 480, a: { ho: [0.05, -0.06, -15] } },
        ],
      },
    }
    const trackCache = new WeakMap()
    function offPose(off, name, act, at) {
      const cls = name === "idle" ? "idle" : name === "hurt" ? "hurt" : name === "cast" ? "cast" : name === "dead" ? "dead" : "attack"
      const tr = OFF_TRACKS[off]?.[cls]
      if (!tr || act.own) return null
      let per = trackCache.get(act)
      if (!per) trackCache.set(act, (per = {}))
      if (!per[off]) {
        const hit = act.hit ?? act.dur * 0.5
        const T = { pre: hit * 0.6, hit, hold: hit + (act.dur - hit) * 0.5 }
        per[off] = { keys: tr.map(k => ({ t: typeof k.t === "string" ? T[k.t] : k.t * act.dur, a: { ho: k.ho } })) }
      }
      return sample(per[off], at).a.ho
    }
    const actionOf = (kind, name) => ACTIONS[kind]?.[name] || OFF_ACTIONS[name] || null
    const playerKind = u => {
      const g = gripOf(u.items?.main_hand || u.items?.two_hand ? u.items : null)
      if (g === "spear" && offOf(u.items?.off_hand) === "shield") return "player:spear:shield"
      return ACTIONS["player:" + g] ? "player:" + g : "player"
    }
    const EASE = {
      linear: p => p,
      in: p => p * p * p,
      out: p => 1 - Math.pow(1 - p, 3),
      inout: p => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2),
    }
    const vec = v => (Array.isArray(v) ? v : [0, 0, v || 0])
    const mix = (a, b, p) => (Array.isArray(a) || Array.isArray(b) ? vec(a).map((x, i) => lerp(x, vec(b)[i], p)) : lerp(a || 0, b || 0, p))
    function sample(act, t) {
      const keys = act.keys
      if (!keys?.length) return { a: {}, x: 0, y: 0 }
      if (t <= keys[0].t) return { a: { ...keys[0].a }, x: keys[0].x || 0, y: keys[0].y || 0, r: keys[0].r || 0 }
      for (let k = 1; k < keys.length; k++) {
        const b = keys[k]
        if (t > b.t) continue
        const a = keys[k - 1]
        const p = (EASE[b.e] || EASE.inout)(b.t > a.t ? (t - a.t) / (b.t - a.t) : 1)
        const out = { a: {}, x: lerp(a.x || 0, b.x || 0, p), y: lerp(a.y || 0, b.y || 0, p), r: lerp(a.r || 0, b.r || 0, p) }
        for (const n of new Set([...Object.keys(a.a), ...Object.keys(b.a)])) out.a[n] = mix(a.a[n], b.a[n], p)
        return out
      }
      const z = keys[keys.length - 1]
      return { a: { ...z.a }, x: z.x || 0, y: z.y || 0, r: z.r || 0 }
    }

    let P, F, app, host, world, scene, back, bg, decalLayer, lights, unitsLayer, smokeLayer, shotLayer, fxLayer, partLayer, textLayer, bloom, glowLayer
    const GONE = { children: true, context: true, style: true }
    const loadTex = (url, data) => P.Assets.load({ src: url, parser: "texture", data })
    const loadArt = (path, data) =>
      Assets.src(path).then(u =>
        loadTex(u, data).then(
          t => [t, u],
          e => (u.startsWith("blob:") ? loadTex(Assets.net(path), data).then(t => [t, Assets.net(path)]) : Promise.reject(e)),
        ),
      )
    const loadMip = (path, res = 1) => loadArt(path, { autoGenerateMipmaps: true, resolution: res }).then(([t]) => t)
    const mipTex = c => new P.Texture({ source: new P.CanvasSource({ resource: c, autoGenerateMipmaps: true }) })
    let source = null
    let resizer = null
    let loading = null
    let starting = false
    let units = { p: [], m: [] }
    let dot, glow, smokeTex, streakTex, rayTex, hazeTex, leafTex, pillarTex
    let shock = null
    const worldFx = new Set()
    const setWorldFx = () => scene && (scene.filters = worldFx.size ? [...worldFx] : null)
    const hazeFx = new Set()
    const setHazeFx = () => back && (back.filters = hazeFx.size ? [...hazeFx] : null)
    let shake = 0
    let punch = 0
    let dim = 0
    const tweens = []
    const parts = []
    let clock = performance.now()
    let slowUntil = 0
    let slowK = 1
    const now = () => clock
    let focus = null
    const later = (ms, f) => tweens.push({ t0: now() + ms, dur: 0, f: () => f() })
    const tween = (dur, f, delay = 0) => tweens.push({ t0: now() + delay, dur, f })
    const lerp = (a, b, p) => a + (b - a) * p
    const ease = p => 1 - (1 - p) * (1 - p)

    function loadScript(src, integrity) {
      return new Promise((ok, fail) => {
        const s = document.createElement("script")
        s.src = src
        if (integrity) {
          s.integrity = integrity
          s.crossOrigin = "anonymous"
        }
        s.onload = ok
        s.onerror = () => fail(new Error(src))
        document.head.appendChild(s)
      })
    }
    async function libs() {
      const load = async ([path, hash]) => {
        for (let k = 0; ; k++)
          try {
            return await loadScript(LIB_HOSTS[k] + path, hash)
          } catch (e) {
            if (k === LIB_HOSTS.length - 1) throw e
          }
      }
      if (!W.PIXI?.Application) await load(LIBS[0])
      if (!W.PIXI?.filters) await load(LIBS[1])
      P = W.PIXI
      F = W.PIXI.filters
    }
    function canvasTex(size, paint) {
      const c = document.createElement("canvas")
      c.width = c.height = size
      paint(c.getContext("2d"), size)
      return P.Texture.from(c)
    }
    function stripTex(w, h, paint) {
      const c = document.createElement("canvas")
      c.width = w
      c.height = h
      paint(c.getContext("2d"), w, h)
      return P.Texture.from(c)
    }
    const radial = (stops, size) =>
      canvasTex(size, (c, s) => {
        const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2)
        stops.forEach(([o, col]) => g.addColorStop(o, col))
        c.fillStyle = g
        c.fillRect(0, 0, s, s)
      })

    async function open(view, from) {
      if (from) source = from
      view.classList.toggle("bfx-guild", !!source?.guild)
      if (host === view && app) return
      host = view
      setView(1, 0, 0)
      if (app) {
        app.resizeTo = view
        resizer?.observe(view)
        view.appendChild(app.canvas)
        app.ticker.start()
        return sync()
      }
      if (starting) return
      starting = true
      view.textContent = "载入 PixiJS…"
      try {
        loading = loading || libs()
        await loading
      } catch (e) {
        loading = null
        starting = false
        view.textContent = "PixiJS 载入失败：" + e.message
        return
      }
      view.textContent = ""
      app = new P.Application()
      await app.init({ resizeTo: view, backgroundColor: 0x10142a, antialias: true, resolution: Math.max(1, Math.min(3, (devicePixelRatio || 1) * (view.clientWidth ? view.getBoundingClientRect().width / view.clientWidth : 1))), autoDensity: true, preference: "webgl" })
      view.appendChild(app.canvas)
      dot = radial([[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,.8)"], [1, "rgba(255,255,255,0)"]], 32)
      glow = radial([[0, "rgba(255,255,255,.9)"], [0.4, "rgba(255,255,255,.35)"], [1, "rgba(255,255,255,0)"]], 256)
      smokeTex = canvasTex(96, (c, n) => {
        for (let k = 0; k < 7; k++) {
          const x = n * (0.3 + Math.random() * 0.4)
          const y = n * (0.3 + Math.random() * 0.4)
          const r = n * (0.18 + Math.random() * 0.14)
          const g = c.createRadialGradient(x, y, 0, x, y, r)
          g.addColorStop(0, "rgba(255,255,255,.55)")
          g.addColorStop(1, "rgba(255,255,255,0)")
          c.fillStyle = g
          c.fillRect(0, 0, n, n)
        }
      })
      pillarTex = (() => {
        const c = document.createElement("canvas")
        c.width = 64
        c.height = 256
        const x = c.getContext("2d")
        const im = x.createImageData(64, 256)
        for (let y = 0; y < 256; y++)
          for (let i = 0; i < 64; i++) {
            const v = Math.pow(y / 255, 1.4) * Math.pow(Math.max(0, 1 - Math.abs(i - 31.5) / 32), 1.6)
            const o = (y * 64 + i) * 4
            im.data[o] = im.data[o + 1] = im.data[o + 2] = 255
            im.data[o + 3] = Math.round(255 * v)
          }
        x.putImageData(im, 0, 0)
        return P.Texture.from(c)
      })()
      leafTex = canvasTex(32, (c, n) => {
        c.fillStyle = "#fff"
        c.beginPath()
        c.moveTo(n * 0.08, n / 2)
        c.quadraticCurveTo(n / 2, n * 0.12, n * 0.92, n / 2)
        c.quadraticCurveTo(n / 2, n * 0.88, n * 0.08, n / 2)
        c.fill()
        c.strokeStyle = "rgba(255,255,255,.5)"
        c.lineWidth = 1.5
        c.beginPath()
        c.moveTo(n * 0.15, n / 2)
        c.lineTo(n * 0.85, n / 2)
        c.stroke()
      })
      streakTex = stripTex(64, 8, (c, w, h) => {
        const g = c.createLinearGradient(0, 0, w, 0)
        g.addColorStop(0, "rgba(255,255,255,0)")
        g.addColorStop(0.8, "rgba(255,255,255,.9)")
        g.addColorStop(1, "rgba(255,255,255,1)")
        c.fillStyle = g
        c.beginPath()
        c.moveTo(0, h / 2)
        c.lineTo(w * 0.85, 0)
        c.lineTo(w, h / 2)
        c.lineTo(w * 0.85, h)
        c.fill()
      })
      rayTex = stripTex(128, 16, (c, w, h) => {
        const g = c.createLinearGradient(0, 0, w, 0)
        g.addColorStop(0, "rgba(255,255,255,1)")
        g.addColorStop(1, "rgba(255,255,255,0)")
        c.fillStyle = g
        c.beginPath()
        c.moveTo(0, 0)
        c.lineTo(w, h / 2)
        c.lineTo(0, h)
        c.fill()
      })
      hazeTex = canvasTex(128, (c, n) => {
        const im = c.createImageData(n, n)
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const d = Math.min(1, Math.hypot(x - n / 2, y - n / 2) / (n / 2))
            const fall = Math.max(0, 1 - d * d)
            const i = (y * n + x) * 4
            im.data[i] = 128 + 110 * fall * Math.sin(x * 0.35 + Math.sin(y * 0.21) * 2)
            im.data[i + 1] = 128 + 110 * fall * Math.sin(y * 0.42 + Math.cos(x * 0.17) * 2)
            im.data[i + 2] = 128
            im.data[i + 3] = 255
          }
        c.putImageData(im, 0, 0)
      })
      world = new P.Container()
      bg = new P.Sprite()
      lights = new P.Container()
      unitsLayer = new P.Container()
      unitsLayer.sortableChildren = true
      shotLayer = new P.Container()
      fxLayer = new P.Container()
      partLayer = new P.Container()
      textLayer = new P.Container()
      lights.blendMode = fxLayer.blendMode = partLayer.blendMode = "add"
      bloom = new F.AdvancedBloomFilter({ threshold: 0.45, bloomScale: 1, brightness: 1, blur: 8, quality: 6 })
      bloom.blendMode = "add"
      glowLayer = new P.Container()
      glowLayer.addChild(fxLayer, partLayer)
      glowLayer.blendMode = "add"
      glowLayer.filters = perf.glow ? [bloom] : null
      decalLayer = new P.Container()
      smokeLayer = new P.Container()
      scene = new P.Container()
      back = new P.Container()
      back.addChild(bg, decalLayer, lights, unitsLayer, smokeLayer)
      scene.addChild(back, shotLayer, glowLayer)
      world.addChild(scene, textLayer)
      app.stage.addChild(world)
      setFxAlpha()
      warmUp()
      app.ticker.add(frame)
      camera(app.canvas)
      resizer = new ResizeObserver(() =>
        requestAnimationFrame(() => {
          if (!app || !host) return
          if (app.screen.width !== host.clientWidth || app.screen.height !== host.clientHeight) app.renderer.resize(host.clientWidth, host.clientHeight)
          sharp()
          layout()
        }),
      )
      resizer.observe(view)
      starting = false
      if (host !== view) {
        const next = host
        host = view
        close()
        return next && open(next)
      }
      sync()
    }

    function close(view) {
      if (view && host !== view) return
      host = null
      clearTimeout(resumeAt)
      if (!app) return
      app.ticker.stop()
      app.canvas.remove()
    }
    const liveOn = () => !!(app && source?.live && host?.isConnected)
    function newBattle(U) {
      if (U && source?.units !== U) return
      sideAuras.m = {}
      statuses.m = {}
      if (liveOn()) sync()
    }
    let stale = false
    const onScreen = () => !document.hidden && !!host?.offsetParent
    function freshen() {
      if (!stale || !onScreen()) return
      stale = false
      sync()
    }
    function playLive(actions, U = source?.units) {
      if (!liveOn() || source.units !== U) return
      if (!onScreen()) return void (stale = true)
      if (stale) return freshen()
      if (["p", "m"].some(side => units[side].length !== U[side].length || units[side].some((a, i) => a.u !== U[side][i]))) sync()
      try {
        play(actions)
      } catch (e) {
        console.warn("[战斗动画] arena", e)
      }
    }
    let locEl = null
    function setLoc() {
      if (!host || !source) return
      if (!locEl) {
        locEl = document.createElement("div")
        locEl.className = "bfx-loc"
      }
      if (locEl.parentElement !== host) host.appendChild(locEl)
      const title = id => (zhUI() && ZONE_ZH[id]) || (id || "").replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())
      let text = ""
      let tier = null
      if (!source.live) (text = title(source.loc())), (tier = source.tier())
      else if (source.guild) {
        const bosses = [...new Set(source.units.m.map(u => nameOf("m", u)).filter(Boolean))]
        text = L("公会试炼", "Guild Trial") + (bosses.length ? " · " + bosses.join(" / ") : "")
        tier = source.tier()
      } else if (where.labyrinth) text = L("迷宫", "Labyrinth") + (where.floor ? L(` · 第${where.floor}层`, ` · Floor ${where.floor}`) : "")
      else {
        const zone = where.zone && ZONE_ZH[where.zone] ? where.zone : stageLocation()
        text = zone ? title(zone) : ""
        tier = where.tier ?? null
      }
      locEl.style.display = text ? "" : "none"
      locEl.textContent = text
      if (text && tier != null) {
        const b = document.createElement("b")
        b.textContent = " T" + tier
        b.style.color = tier >= 4 ? "#ff6a5a" : tier >= 2 ? "#ffcf5a" : "#cfe0ff"
        locEl.appendChild(b)
      }
    }
    function background() {
      if (!app || !source) return
      setLoc()
      const loc = source.loc()
      const t = source.tier()
      const band = t >= 4 ? "__nightmare" : t >= 2 ? "__elite" : ""
      const name = Assets.has("bg", loc + band) ? loc + band : Assets.has("bg", loc) ? loc : null
      if (name)
        loadArt("bg/" + name + ".webp").then(([tex]) => ((bg.texture = tex), layout()))
    }
    let syncing = 0
    function teardown(a) {
      const fs = new Set([a.filter])
      a.cont.destroy(GONE)
      for (const f of fs) f?.destroy?.()
    }
    function clearFx() {
      for (const w of tweens.splice(0))
        if (w.dur)
          try {
            w.f(1)
          } catch (e) {}
      for (const q of parts.splice(0)) q.s.destroy()
      for (const layer of [fxLayer, shotLayer, partLayer, textLayer, lights, decalLayer, smokeLayer])
        for (const c of layer.removeChildren()) if (c !== trailG) c.destroy(GONE)
      if (trailG) fxLayer.addChild(trailG)
      worldFx.clear()
      setWorldFx()
      hazeFx.clear()
      setHazeFx()
      shock?.f.destroy()
      shock = null
      focus = null
      slowUntil = 0
      punch = shake = dim = 0
    }
    async function sync() {
      if (!app || !source) return
      const run = ++syncing
      if (source.guild) zoomButtons(host)
      background()
      clearFx()
      for (const side of ["p", "m"]) {
        units[side].forEach(teardown)
        units[side] = []
      }
      for (const side of ["p", "m"]) source.units[side].forEach((u, i) => units[side].push(makeUnit(side, i, u)))
      layout()
      later(1500, () => AREA.forEach(loadArea))
      await Promise.all(
        ["p", "m"].flatMap(side =>
          units[side].map(async a => {
            const r = await (side === "p" ? loadPlayerRig(a.u) : loadRig(a.kind)).catch(e => console.warn("[动画测试] rig", a.kind, e))
            if (run !== syncing || !units[side].includes(a)) return
            if (r) buildRig(a, r)
            else if (side === "m") {
              const f = await loadFlat(a.kind.replace(/^girl_/, "")).catch(() => null)
              if (run !== syncing || !units[side].includes(a)) return
              buildFlat(a, f)
            }
          }),
        ),
      )
    }
    const DUNGEON_ZONES = new Set(["chimerical_den", "enchanted_fortress", "pirate_cove", "sinister_circus"])
    function tierOfU(u) {
      const own = u?.raw?.difficultyTier
      if (typeof own === "number") return own
      if (!source?.live || source.guild) return source?.tier() ?? null
      return where.labyrinth || DUNGEON_ZONES.has(where.zone) ? null : where.tier ?? null
    }
    const monKind = id => (cfg.monGirl && Assets.has("rig", "girl_" + id) ? "girl_" + id : id)
    function makeUnit(side, i, u) {
      const a = { side, i, u, kind: side === "p" ? playerKind(u) : monKind((u.hrid || "").split("/").pop()), off: side === "p" ? (gripOf(u.items) === "sai" ? "dagger" : offOf(u.items?.off_hand)) : "", dead: u.hp <= 0, hp: u.hp, maxHp: u.maxHp, jig: 0, dash: 0, act: null, life: 0 }
      a.cont = new P.Container()
      a.filter = P.Filter.from({
        resolution: "inherit",
        gl: { vertex: F.vertex, fragment: FRAG, name: "bfx-body" },
        resources: { u: { uFlash: { value: 0, type: "f32" }, uColor: { value: new Float32Array([1, 1, 1]), type: "vec3<f32>" }, uDis: { value: a.dead ? 1 : 0, type: "f32" }, uSeed: { value: Math.random() * 50, type: "f32" } } },
      })
      a.uni = a.filter.resources.u.uniforms
      a.shadow = new P.Sprite(dot)
      a.shadow.anchor.set(0.5)
      a.shadow.tint = 0x000000
      a.shadow.alpha = 0.45
      a.hpBar = new P.Graphics()
      a.hud = new P.Container()
      a.label = new P.Text({ text: nameOf(side, u), style: { fontFamily: "sans-serif", fontSize: 11, fontWeight: "700", fill: "#eef2ff", stroke: { color: "#000", width: 3 } } })
      a.label.anchor.set(0.5, 0)
      const tier = side === "m" && !source?.guild ? tierOfU(u) : null
      a.tierT = new P.Text({ text: tier != null ? " T" + tier : "", style: { fontFamily: "sans-serif", fontSize: 11, fontWeight: "700", fill: tier >= 4 ? "#ff6a5a" : tier >= 2 ? "#ffcf5a" : "#cfe0ff", stroke: { color: "#000", width: 3 } } })
      a.tierT.anchor.set(0, 0)
      const numStyle = { fontFamily: "sans-serif", fontSize: 8, fontWeight: "700", fill: "#ffffff", stroke: { color: "#000", width: 2.5 } }
      a.hpT = new P.Text({ text: "", style: numStyle })
      a.hpT.anchor.set(0.5, 0.5)
      a.mpT = new P.Text({ text: "", style: numStyle })
      a.mpT.anchor.set(0.5, 0.5)
      a.chips = new P.Container()
      a.chipKey = ""
      a.rings = new P.Graphics()
      a.over = new P.Graphics()
      a.hud.addChild(a.chips, a.label, a.tierT, a.hpBar, a.hpT, a.mpT)
      a.cont.addChild(a.rings, a.shadow, a.hud, a.over)
      unitsLayer.addChild(a.cont)
      return a
    }
    function layout() {
      if (!app) return
      const W2 = app.screen.width
      const H = app.screen.height
      if (bg.texture && bg.texture !== P.Texture.EMPTY) {
        const k = Math.max(W2 / bg.texture.width, H / bg.texture.height)
        bg.scale.set(k)
        bg.position.set((W2 - bg.texture.width * k) / 2, (H - bg.texture.height * k) * 0.85)
      }
      const ground = Math.min(H * 0.84, H - 40) // (the HUD, with its MP numbers, fits under it)
      const formed = source?.guild ? formation(W2, H, ground) : null
      const place = formed ? null : lineOrder(units.p.map(a => a.u))
      for (const side of ["p", "m"])
        units[side].forEach((a, j, all) => {
          const i = side === "p" && place ? place[j] : j
          const n = all.length
          const box = side === "p" && formed ? formed.box : unitSize(W2, H, n) * cfg.scale * (side === "p" ? 0.75 : 1)
          const step = n > 1 ? Math.min(box * 0.78, (W2 * 0.44 - box) / (n - 1)) : 0
          a.h = side === "p" ? box * 1.08 : ((a.rig?.def.h || 220) * box * 1.375) / 400
          a.x0 = side === "p" ? W2 * 0.46 - box / 2 - i * step : W2 * 0.54 + box / 2 + i * step
          a.y0 = ground - (i % 2) * H * 0.035
          if (side === "p" && formed) [a.x0, a.y0] = formed.at.get(a)
          a.dir = side === "p" ? 1 : -1
          a.cont.position.set(a.x0, a.y0)
          a.cont.zIndex = a.y0
          a.shadow.width = a.h * 0.6
          a.shadow.height = a.h * 0.12
          a.box = box
          const row = n > 1 && !(side === "p" && formed)
          a.hudW = row ? Math.max(30, step * 0.94) : Infinity
          a.hud.y = row ? ground - a.y0 : 0
          fitLabel(a)
          a.hudKey = ""
          drawHp(a)
          if (a.rig) rigScale(a)
          if (a.flat) a.flat.k = 0
        })
      hudSize()
    }
    function formation(SW, SH, ground) {
      const list = units.p
      const groups = ROLE_ORDER.map(r => list.filter(a => roleOf(a.u) === r)).filter(g => g.length)
      let rows = 1
      let s = 0
      for (let r = 1; r <= Math.min(8, list.length); r++) {
        const cols = groups.reduce((c, g) => c + Math.ceil(g.length / r), 0)
        const size = Math.min(SH * 0.4, (SW * 0.44) / (cols * 0.68 + (groups.length - 1) * 0.3 + 0.15 * (r - 1) + 0.9), (SH * 0.62) / (1 + 0.34 * (r - 1)))
        if (size > s * 1.02) (s = size), (rows = r)
      }
      s *= cfg.scale
      const at = new Map()
      let col = 0
      for (const g of groups) {
        g.forEach((a, k) => {
          const c = col + Math.floor(k / rows)
          const r = k % rows
          at.set(a, [SW * 0.46 - s / 2 - c * s * 0.68 - r * s * 0.15, ground - r * s * 0.34])
        })
        col += Math.ceil(g.length / rows) + 0.3
      }
      return { box: s * 0.8, at }
    }
    function fitLabel(a) {
      a.name0 ??= a.label.text
      if (a.label.text !== a.name0) a.label.text = a.name0
      a.label.scale.set(1)
      a.tierT.visible = !!a.tierT.text && a.label.width + a.tierT.width <= a.hudW
      const w = a.label.width + (a.tierT.visible ? a.tierT.width : 0)
      const k = Math.max(0.7, Math.min(1, a.hudW / w))
      a.label.scale.set(k)
      for (let n = a.name0.length - 1; n > 1 && a.label.width > a.hudW; n--) a.label.text = a.name0.slice(0, n) + "…"
      a.label.position.set(a.tierT.visible ? -a.tierT.width / 2 : 0, 2)
      a.tierT.position.set(a.label.x + a.label.width / 2, 2)
    }
    const crowd = () => !!source?.guild && units.p.length > 12
    function hudSize() {
      const many = crowd()
      for (const a of units.p) {
        a.hpT.visible = a.mpT.visible = !many
        a.label.scale.set(many ? 1 / view.z : 1)
        a.label.visible = !many || a.i === 0 || a.label.width <= (a.box || 0) * 0.85
        drawHp(a)
      }
    }
    const view = { z: 1, x: 0, y: 0 }
    function setView(z, x, y) {
      if (!app) return
      const SW = app.screen.width
      const SH = app.screen.height
      view.z = Math.max(1, Math.min(4, z))
      view.x = Math.min(0, Math.max(SW - SW * view.z, x))
      view.y = Math.min(0, Math.max(SH - SH * view.z, y))
      app.stage.scale.set(view.z)
      app.stage.position.set(view.x, view.y)
      hudSize()
    }
    const zoomAt = (f, mx, my) => {
      const z = Math.max(1, Math.min(4, view.z * f))
      setView(z, mx - ((mx - view.x) / view.z) * z, my - ((my - view.y) / view.z) * z)
    }
    function camera(cv) {
      const on = () => !!source?.guild && host?.contains(cv)
      const at = e => {
        const r = cv.getBoundingClientRect()
        return [e.clientX - r.left, e.clientY - r.top]
      }
      cv.addEventListener(
        "wheel",
        e => {
          if (!on()) return
          e.preventDefault()
          zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, ...at(e))
        },
        { passive: false },
      )
      const touches = new Map()
      let drag = null
      let pinch = null
      cv.addEventListener("pointerdown", e => {
        if (!on() || (e.pointerType === "mouse" && e.button !== 0)) return
        touches.set(e.pointerId, at(e))
        try {
          cv.setPointerCapture(e.pointerId)
        } catch (err) {}
        const pts = [...touches.values()]
        if (pts.length === 2) {
          drag = null
          pinch = { d: Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) || 1, z: view.z }
        } else if (pts.length === 1) drag = { p: pts[0], vx: view.x, vy: view.y }
      })
      cv.addEventListener("pointermove", e => {
        if (!touches.has(e.pointerId)) return
        touches.set(e.pointerId, at(e))
        const pts = [...touches.values()]
        if (pinch && pts.length >= 2) {
          const d = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1])
          zoomAt((pinch.z * d) / pinch.d / view.z, (pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2)
        } else if (drag) setView(view.z, drag.vx + pts[0][0] - drag.p[0], drag.vy + pts[0][1] - drag.p[1])
      })
      const up = e => {
        touches.delete(e.pointerId)
        if (touches.size < 2) pinch = null
        drag = null
      }
      cv.addEventListener("pointerup", up)
      cv.addEventListener("pointercancel", up)
      cv.addEventListener("dblclick", () => on() && setView(1, 0, 0))
    }
    function zoomButtons(view2) {
      if (view2.querySelector(".bfx-zoom")) return
      const z = document.createElement("div")
      z.className = "bfx-zoom"
      z.innerHTML = '<button data-z="1.4">+</button><button data-z="0.714">−</button><button data-z="0">⟲</button>'
      z.addEventListener("click", e => {
        e.stopPropagation()
        const f = +e.target.closest("button")?.dataset.z
        if (!app) return
        if (f === 0) setView(1, 0, 0)
        else if (f) zoomAt(f, app.screen.width / 2, app.screen.height / 2)
      })
      view2.appendChild(z)
    }
    function drawHp(a) {
      const mp = a.u.mp ?? 0
      const maxMp = a.u.maxMp || 1
      const thin = a.side === "p" && crowd()
      const key = [a.dead, a.hp, a.maxHp, thin ? 0 : mp, maxMp, a.box, a.label.visible && Math.round(a.label.height), thin].join()
      if (key === a.hudKey) return
      a.hudKey = key
      a.hud.visible = !a.dead
      const g = a.hpBar
      g.clear()
      const hpF = Math.max(0, a.hp) / (a.maxHp || 1)
      if (thin) {
        const me = a.i === 0
        const w = (a.box || a.h) * (me ? 0.8 : 0.55)
        const y = a.label.visible ? 3 + a.label.height : 3
        g.rect(-w / 2 - 1, y - 1, w + 2, me ? 5 : 4).fill(me ? 0xffd75a : { color: 0x000000, alpha: 0.6 })
        g.rect(-w / 2, y, w, me ? 3 : 2).fill({ color: 0x000000, alpha: 0.8 })
        if (hpF > 0) g.rect(-w / 2, y, w * Math.min(1, hpF), me ? 3 : 2).fill(hpF < 0.3 ? 0xff5a3a : 0xd93b3b)
        return
      }
      const w = Math.min((a.box || a.h) * 0.84, 140, a.hudW || Infinity)
      const bar = (y, f, c1) => {
        g.roundRect(-w / 2 - 1, y - 1, w + 2, 9, 2).fill({ color: 0x000000, alpha: 0.6 })
        if (f > 0) g.roundRect(-w / 2, y, w * Math.min(1, f), 7, 2).fill(c1)
      }
      bar(16, hpF, 0xd93b3b)
      bar(25, mp / maxMp, 0x2f6fd9)
      if (!a.hpT.visible) return
      a.hpT.text = `${fmt(Math.max(0, a.hp))}/${fmt(a.maxHp)}`
      a.hpT.position.set(0, 19.5)
      a.mpT.text = `${fmt(mp)}/${fmt(maxMp)}`
      a.mpT.position.set(0, 28.5)
      a.hpT.alpha = a.mpT.alpha = a.hpT.width <= w + 6 ? 1 : 0
    }

    const rigs = {} // monster id -> Promise<{ def, tex }>
    const RIG_KEEP = 16
    const rigUrls = {} // monster id -> its loaded part images, once all are in
    let rigOrder = [] // ids, the one used last at the end
    function loadRig(id) {
      if (!Assets.has("rig", id)) return Promise.resolve(null)
      rigOrder = [...rigOrder.filter(k => k !== id), id]
      if (!rigs[id])
        rigs[id] = (async () => {
          const def = await (await Assets.fetch(`rig/${id}/rig.json`)).json()
          if (def.tmpl) monsterActions(id, def)
          const tex = {}
          const got = await Promise.all(Object.values(def.parts).map(q => loadArt(`rig/${id}/${q.img}`, { autoGenerateMipmaps: true, resolution: def.res || 1 })))
          const list = got.map(x => x[0])
          const urls = got.map(x => x[1])
          Object.keys(def.parts).forEach((n, k) => (tex[n] = list[k]))
          rigUrls[id] = urls
          trimRigs()
          return { def, tex }
        })().catch(e => {
          delete rigs[id]
          rigOrder = rigOrder.filter(k => k !== id)
          throw e
        })
      return rigs[id]
    }
    function trimRigs() {
      const on = new Set(units.m.map(a => a.kind))
      for (const id of rigOrder.slice(0, -RIG_KEEP)) {
        if (on.has(id) || !rigUrls[id]) continue
        P.Assets.unload(rigUrls[id]).catch(() => {})
        delete rigUrls[id]
        delete rigs[id]
        rigOrder = rigOrder.filter(k => k !== id)
      }
    }
    const iconTex = {}
    let itemsSvg = null
    let itemsSvgP = null
    const ICON_FLIP = new Set(["gobo_boomstick"])
    const ICON_CUT = { gobo_stabber: { keep: [3, 48.3, 27.5, 5, 9.7], drop: [48.7, 37, 13, 2, 8.7], core: 1.05, axis: [3, 48.3, 27.5, 5] } }
    async function gameIcon(id, unstrung = false) {
      const key = unstrung ? id + "|bare" : id
      if (iconTex[key] !== undefined) return iconTex[key]
      const url = Stage.sheet("items")
      if (!url) return null
      try {
        itemsSvgP ||= fetch(url)
          .then(r => r.text())
          .then(t => (itemsSvg = new DOMParser().parseFromString(t, "image/svg+xml")))
          .catch(e => ((itemsSvgP = null), Promise.reject(e)))
        await itemsSvgP
        const sym = itemsSvg.getElementById(id)
        if (!sym) return (iconTex[key] = null)
        const N = 560
        const refs = new Map()
        const scan = html => {
          for (const m of html.matchAll(/url\(#([^)]+)\)|href="#([^"]+)"/g)) {
            const rid = m[1] || m[2]
            if (refs.has(rid)) continue
            const el = itemsSvg.getElementById(rid)
            refs.set(rid, el ? el.outerHTML : "")
            if (el) scan(el.outerHTML)
          }
        }
        scan(sym.outerHTML)
        const defs = "<defs>" + [...refs.values()].join("") + "</defs>"
        const attrs = [...sym.attributes].filter(x => !/^(id|viewBox|xmlns.*)$/.test(x.name)).map(x => `${x.name}="${x.value}"`).join(" ")
        let inner = sym.innerHTML
        let line = null
        if (unstrung)
          inner = inner.replace(/<path d="M\s*(-?[\d.]+)[ ,]+(-?[\d.]+)[ ,]*(?:L\s*)?(-?[\d.]+)[ ,]+(-?[\d.]+)\s*"[^>]*?(?:\/>|><\/path>)/g, (m, a, b, c, d) => ((line ||= [+a, +b, +c, +d]), ""))
        if (unstrung && !line) return (iconTex[key] = null)
        const vb = (sym.getAttribute("viewBox") || "0 0 100 100").split(/[ ,]+/).map(Number)
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${vb.join(" ")}" width="${N}" height="${N}">${defs}<g ${attrs}>${inner}</g></svg>`
        const img = new Image()
        img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
        await img.decode()
        const c = document.createElement("canvas")
        c.width = c.height = N
        const g = c.getContext("2d")
        g.drawImage(img, 0, 0, N, N)
        const px = g.getImageData(0, 0, N, N).data
        let lo = [0, 0, Infinity]
        let hi = [0, 0, -Infinity]
        for (let y = 0; y < N; y += 2)
          for (let x = 0; x < N; x += 2)
            if (px[(y * N + x) * 4 + 3] > 128) {
              const t = x - y
              if (t < lo[2]) lo = [x, y, t]
              if (t > hi[2]) hi = [x, y, t]
            }
        const cut = ICON_CUT[id]
        if (cut) {
          const q = N / 50
          const near = (x, y, [ax, ay, bx, by]) => {
            const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy)
            const t = ((x - ax) * dx + (y - ay) * dy) / L / L
            return t < -0.05 || t > 1.05 ? Infinity : Math.abs((x - ax) * dy - (y - ay) * dx) / L
          }
          const im = g.getImageData(0, 0, N, N)
          for (let y = 0; y < N; y++)
            for (let x = 0; x < N; x++) {
              const d1 = near(x / q, y / q, cut.keep)
              const d2 = near(x / q, y / q, cut.drop)
              if (!(d1 < cut.keep[4] && (d2 > cut.drop[4] || d1 < cut.core))) im.data[(y * N + x) * 4 + 3] = 0
            }
          g.putImageData(im, 0, 0)
          return (iconTex[key] = { tex: mipTex(c), axis: cut.axis.map(v => v * q), k: 0.5 })
        }
        let axis = ICON_FLIP.has(id) ? [hi[0], hi[1], lo[0], lo[1]] : [lo[0], lo[1], hi[0], hi[1]]
        if (line) {
          const sc = N / Math.max(vb[2], vb[3])
          const px = (x, y) => [(x - vb[0]) * sc + (N - vb[2] * sc) / 2, (y - vb[1]) * sc + (N - vb[3] * sc) / 2]
          const A = px(line[0], line[1])
          const B = px(line[2], line[3])
          axis = A[0] - A[1] < B[0] - B[1] ? [...A, ...B] : [...B, ...A]
        }
        return (iconTex[key] = { tex: mipTex(c), axis, k: 0.5 })
      } catch (e) {
        console.warn("[动画测试] icon", id, e)
        return (iconTex[key] = null)
      }
    }
    const shieldTex = {}
    async function turnedShield(id) {
      if (shieldTex[id] !== undefined) return shieldTex[id]
      const ic = await gameIcon(id)
      if (!ic) return (shieldTex[id] = null)
      const src = ic.tex.source.resource
      const N = src.width
      const px = src.getContext("2d").getImageData(0, 0, N, N).data
      let x0 = N, x1 = 0, y0 = N, y1 = 0
      for (let y = 0; y < N; y += 2)
        for (let x = 0; x < N; x += 2)
          if (px[(y * N + x) * 4 + 3] > 64) (x0 = Math.min(x0, x)), (x1 = Math.max(x1, x)), (y0 = Math.min(y0, y)), (y1 = Math.max(y1, y))
      const w = x1 - x0 + 2
      const h = y1 - y0 + 2
      const fw = Math.round(w * 0.6)
      const t = Math.round(w * 0.09)
      const face = document.createElement("canvas")
      face.width = w
      face.height = h
      const fg = face.getContext("2d")
      if (SPIKES_LEFT.test(id)) fg.setTransform(-1, 0, 0, 1, w, 0)
      fg.drawImage(src, x0, y0, w, h, 0, 0, w, h)
      const c = document.createElement("canvas")
      c.width = fw + t
      c.height = h
      const g = c.getContext("2d")
      g.filter = "brightness(0.55)"
      g.drawImage(face, 0, 0, fw, h)
      g.filter = "brightness(0.7)"
      g.drawImage(face, t * 0.5, 0, fw, h)
      g.filter = "none"
      g.drawImage(face, t, 0, fw, h)
      const cx = t + fw / 2
      return (shieldTex[id] = { tex: mipTex(c), grip: [cx, h / 2], axis: [cx, h, cx, 0], k: ic.k })
    }
    let playerBase = null
    const FULL_OUTFITS = new Set(["halloween_ghost"])
    async function loadPlayerRig(u) {
      if (!Assets.has("rig", "player")) return null
      if (!playerBase)
        playerBase = Assets.fetch("rig/player/rig.json")
          .then(r => r.json())
          .catch(e => ((playerBase = null), Promise.reject(e)))
      const base = await playerBase
      const avatar = base.avatars.includes(u.avatar) ? u.avatar : base.avatars[0]
      const outfit = base.outfits.includes(u.outfit) ? u.outfit : base.outfits[0]
      const def = { ...base, parts: { ...base.parts } }
      const L = n => loadMip(`rig/player/${n}.webp`)
      const tex = {}
      const whole = FULL_OUTFITS.has(outfit)
      const names = []
      const both = n => (!whole && names.push(`a_${avatar}_${n}`), outfit && names.push(`o_${outfit}_${n}`))
      for (const part of Object.keys(base.parts)) both(part)
      for (const arm of Object.keys(base.arms || {})) for (const seg of ["up", "lo"]) both(`${arm}_${seg}`)
      for (const n of names) L(n).catch(() => null)
      for (const part of Object.keys(base.parts)) tex[part] = [!whole && (await L(`a_${avatar}_${part}`)), outfit && (await L(`o_${outfit}_${part}`))]
      for (let k = 0; k < 30 && !Doll.ready(); k++) await new Promise(r => setTimeout(r, 200))
      const piece = async id => {
        id = id && String(id).replace(/_refined$/, "")
        const iid = id && String(id).split("/").pop()
        const pole = iid && /staff|trident|spear|boomstick|stabber|sword|mace|bludgeon|slasher|smasher|shooter|(^|_)bow$/.test(iid) && (await gameIcon(iid))
        if (pole && /(^|_)bow$/.test(iid)) {
          const bare = await gameIcon(iid, true)
          if (bare) return { tex: bare.tex, grip: [0, 0], axis: bare.axis, k: bare.k, unstrung: true }
        }
        if (pole) return { tex: pole.tex, grip: [0, 0], axis: pole.axis, k: pole.k }
        const shield = iid && /bulwark/.test(iid) && (await turnedShield(iid))
        if (shield) return shield
        const k = String(id || "").replace(/_refined$/, "")
        if (k && Assets.list("weapons").includes(k)) {
          const t = await loadMip(`rig/weapons/${k}.webp`)
          const axis = WEAPON_AXIS["rig:" + k]
          return { tex: t, grip: RIG_GRIP["rig:" + k] || [t.width / 2, t.height / 2], axis }
        }
        const h = id && Doll.held(id)
        if (!h) return null
        const t = await loadMip(h.path)
        return { tex: new P.Texture({ source: t.source, frame: new P.Rectangle(...h.rect) }), grip: h.grip, axis: WEAPON_AXIS[String(id).replace(/_refined$/, "")] }
      }
      const along = (ax, f) => [ax[0] + (ax[2] - ax[0]) * f, ax[1] + (ax[3] - ax[1]) * f]
      const angle = ax => (Math.atan2(ax[2] - ax[0], ax[3] - ax[1]) * 180) / Math.PI
      const items = u.items?.main_hand || u.items?.two_hand ? u.items : { main_hand: "holy_sword" }
      const G = GRIPS[gripOf(items)]
      const offP = piece(u.items?.off_hand || (G === GRIPS.sai && items.two_hand))
      offP.catch(() => null)
      const w = await piece(items.main_hand || items.two_hand)
      if (w) {
        tex.weapon = w.tex
        if (base.parts.hm) {
          const ax = G.at != null && w.axis
          const ho = G.hand === "ho"
          const wid = String(items.main_hand || items.two_hand).split("/").pop().replace(/_refined$/, "")
          const at = GRIP_AT[wid] ?? (ax && G.gap && ax[4] > 0.15 && ax[4] < 0.5 ? ax[4] : G.at)
          def.parts.weapon = { pivot: ax ? along(ax, at) : w.grip, tip: ax && along(ax, 1), at: ho ? base.fist : base.back, parent: ho ? "ho" : "hm", z: G.z || (G === GRIPS.spear && offOf(u.items?.off_hand) === "shield" ? 4.2 : ho ? 3.95 : 2.9), rot: ax ? angle(ax) - G.aim : -30, scale: base.scale * (G.scale || 1) * (w.k || 1) }
          if (ax && G.two && !u.items?.off_hand) def.two = along(ax, G.two)
          if (ax && G === GRIPS.bow && wid !== "gobo_shooter") def.string = [ax.slice(0, 2), ax.slice(2)]
          if (w.unstrung) def.stringAlways = true
        } else def.parts.weapon = base.parts.bfore
          ? // at rest the blade points up and forward from the back hand
            { pivot: w.grip, at: base.back, parent: "bfore", z: 2.2, rot: -60, scale: base.scale }
          : { pivot: w.grip, at: base.fist, parent: base.parts.fore ? "fore" : "arm", z: 5, rot: 58 - base.armAngle - 40, scale: base.scale }
      }
      if (base.arms) {
        def.armTex = {}
        for (const arm of Object.keys(base.arms))
          for (const seg of ["up", "lo"]) def.armTex[arm + "_" + seg] = [!whole && (await L(`a_${avatar}_${arm}_${seg}`).catch(() => null)), outfit && (await L(`o_${outfit}_${arm}_${seg}`).catch(() => null))].filter(Boolean)
        const C = base.armColors || {}
        const sleeve = outfit && C["o_" + outfit]?.armf?.cover > 0.5 ? C["o_" + outfit].armf : C["a_" + avatar]?.armf
        def.armColor = sleeve || { fill: "#c8c8c8", line: "#6e6e6e" }
      }
      const off = await offP
      if (off) {
        tex.off = off.tex
        def.parts.off = base.parts.ho
          ? // (a dagger turned to point forward, held over the break between its pommel and grip where the art has one,
            { pivot: off.axis ? along(off.axis, off.axis[4] < 0.4 ? off.axis[4] : 0.08) : off.grip, tip: off.axis && along(off.axis, 1), rot: off.axis ? angle(off.axis) - 90 : 0, at: base.fist, parent: "ho", z: offOf(u.items?.off_hand) === "book" ? 3.7 : 4.1, scale: base.scale * (off.k || 1) }
          : base.parts.bfore
          ? { pivot: off.grip, at: base.fist, parent: "fore", z: 4.5, upright: true, scale: base.scale }
          : { pivot: off.grip, at: base.back, parent: "body", z: 0, scale: base.scale }
      }
      return { def, tex }
    }
    const FALLERS = new Set(["quad", "centaur"])
    function buildRig(a, { def, tex }) {
      for (const h of a.halos || []) h.destroy()
      a.halos = []
      a.glowKey = ""
      a.rig?.root.destroy(GONE)
      const root = new P.Container()
      const list = Object.entries(def.parts)
        .sort((x, y) => x[1].z - y[1].z)
        .map(([name, p]) => {
          const layers = [].concat(tex[name]).filter(Boolean)
          const s = new P.Container()
          for (const t of layers) {
            const sp = new P.Sprite(t)
            sp.pivot.set(p.pivot[0], p.pivot[1])
            sp.scale.set(p.scale || 1)
            s.addChild(sp)
          }
          root.addChild(s)
          const w = layers[0]?.width || 0
          const h = layers[0]?.height || 0
          const sign = (p.sign ?? (h / 2 > p.pivot[1] ? 1 : -1)) * (def.face === "right" ? -1 : 1)
          const tip = (name === "weapon" || (name === "off" && p.tip)) && (p.tip || [[0, 0], [w, 0], [0, h], [w, h]].sort((u, v) => Math.hypot(v[0] - p.pivot[0], v[1] - p.pivot[1]) - Math.hypot(u[0] - p.pivot[0], u[1] - p.pivot[1]))[0])
          return { name, s, p, w, h, tip, sign, rest: ((p.rot || 0) * Math.PI) / 180, x: 0, y: 0, wr: 0, fall: null }
        })
      const by = Object.fromEntries(list.map(q => [q.name, q]))
      const order = []
      const add = q => {
        if (order.includes(q)) return
        if (q.p.parent) add(by[q.p.parent])
        order.push(q)
      }
      list.forEach(add)
      root.sortableChildren = true
      list.forEach(q => (q.s.zIndex = q.p.z))
      const arms = Object.entries(def.arms || {}).map(([name, arm]) => {
        const g = new P.Graphics()
        g.zIndex = arm.z
        root.addChild(g)
        const seg = k => {
          const pad = Array.isArray(arm.pad) ? arm.pad[k === "up" ? 0 : 1] : arm.pad
          const ts = def.armTex?.[name + "_" + k]
          if (!ts?.length) return null
          const c = new P.Container()
          for (const t of ts) {
            const sp = new P.Sprite(t)
            sp.anchor.set(pad / t.width, 0.5)
            c.addChild(sp)
          }
          c.zIndex = arm.z + (k === "lo" ? 0.02 : 0.01)
          root.addChild(c)
          return c
        }
        return { name, arm, g, up: seg("up"), lo: seg("lo") }
      })
      let str = null
      if (def.string) {
        str = new P.Graphics()
        str.zIndex = 3.92
        root.addChild(str)
      }
      a.bodyOn = null
      a.cont.addChildAt(root, a.cont.getChildIndex(a.shadow) + 1)
      a.glowKey = ""
      a.rig = { root, parts: list, by, order, def, arms, str, fallen: false, back: 0, crumble: def.face !== "right" && !FALLERS.has(def.tmpl) && !a.kind.startsWith("girl_") }
      enchGlow(a)
      layout()
      if (a.dead) {
        if (a.rig.crumble) rigCrumble(a, true)
        else play1(a, "dead", { at: 1e6 })
      } else play1(a, "idle")
    }
    const FLAT_POSES = ["idle", "windup", "strike", "hurt", "cast", "dead"]
    const flats = {}
    function loadFlat(id) {
      if (!Assets.has("m", id)) return Promise.resolve(null)
      flats[id] ||= Promise.all(FLAT_POSES.map(n => loadMip(`m/${id}/${n}.webp`).catch(() => null))).then(list => (list[0] ? Object.fromEntries(FLAT_POSES.map((n, k) => [n, list[k] || list[0]])) : null))
      return flats[id]
    }
    function buildFlat(a, tex) {
      a.flat?.root.destroy(GONE)
      const root = new P.Container()
      let body
      if (tex) {
        body = new P.Sprite(tex.idle)
        body.anchor.set(0.5, 0.5 + 0.5 / 1.375)
      } else {
        body = new P.Graphics()
        body.moveTo(-32, 0).quadraticCurveTo(-36, -52, 0, -62).quadraticCurveTo(36, -52, 32, 0).closePath()
        body.fill(COLOR[a.u.element] || 0x99aaaa).stroke({ color: 0x000000, width: 2, alpha: 0.4 })
        for (const x of [-12, 12]) body.circle(x, -37, 5).fill(0xffffff).circle(x - 2, -37, 2.5).fill(0x000000)
      }
      root.addChild(body)
      a.cont.addChildAt(root, a.cont.getChildIndex(a.shadow) + 1)
      a.bodyOn = null
      a.flat = { root, body, tex, melee: !/ranged|magic/.test(a.u.style || "") }
      layout()
      play1(a, a.dead ? "dead" : "idle")
    }
    function flatScale(a) {
      const F2 = a.flat
      F2.k = F2.tex ? (a.box * 1.375) / F2.tex.idle.width : a.h / 62
    }
    function playFlat(a, name, at = 0) {
      const F2 = a.flat
      const strike = /^(attack|skill)/.test(name)
      const def =
        name === "dead" ? { dur: 1 } : name === "hurt" ? { dur: 320 } : name === "cast" ? { dur: 800 }
        : strike && F2.melee ? { dur: 900, hit: 450, lunge: true }
        : strike ? { dur: 900, hit: 560, shot: 300, missile: a.u.style === "magic" ? "orb" : "arrow" }
        : { dur: 1e9 }
      a.act = { name, def, t0: now() - at }
      return def
    }
    function flatFrame(a, t) {
      const F2 = a.flat
      if (!F2.k) flatScale(a)
      const A = a.act
      const at = A ? t - A.t0 : 0
      let pose = "idle"
      let lean = 0
      if (a.dead) pose = "dead"
      else if (A && at < A.def.dur) {
        if (A.name === "hurt") (pose = "hurt"), (lean = -0.12 * (1 - at / A.def.dur))
        else if (A.name === "cast") pose = "cast"
        else if (A.def.hit != null) {
          const go = A.def.shot ?? A.def.hit - 120
          if (at < go) (pose = A.name.startsWith("skill") && !F2.melee ? "cast" : "windup"), (lean = -0.1 * Math.min(1, at / go))
          else if (at < A.def.hit + 260) (pose = "strike"), (lean = 0.12)
        }
      }
      if (F2.tex) {
        F2.body.texture = F2.tex[pose]
        lean *= 0.4
      }
      const k = F2.k
      const breathe = a.dead ? 0 : 0.015 * Math.sin(t / 420 + a.i)
      F2.root.scale.set((a.dir < 0 ? 1 : -1) * k, k * (1 + breathe))
      F2.root.rotation = lean * a.dir
      F2.root.x = a.jig * a.h * 0.04 * Math.sin(t / 30)
      if (!F2.tex && a.dead) F2.root.rotation = -a.dir * 1.3
    }
    function rigScale(a) {
      const k = a.h / a.rig.def.h
      a.rig.root.scale.set((a.rig.def.face === "right") === a.dir > 0 ? k : -k, k)
      const cy = a.rig.def.h * 0.45
      a.rig.root.pivot.set(0, -cy)
      a.rig.root.position.set(0, -cy * k)
      a.rig.k = [a.rig.root.scale.x, k, cy]
    }
    function play1(a, name, { at = 0, blend = 120 } = {}) {
      if (a.flat) return playFlat(a, name, at)
      const act = actionOf(a.kind, name) || actionOf(a.kind, "idle")
      if (!act) return null
      a.from = a.pose ? { ...a.pose, a: { ...a.pose.a } } : null
      a.blend = blend
      a.act = { name, def: act, t0: now() - at }
      return act
    }
    function rigFrame(a, t) {
      const R = a.rig
      if (R.fallen) return rigDebris(a)
      const A = a.still ? { name: a.still[0], def: actionOf(a.kind, a.still[0]) || actionOf(a.kind, "idle"), t0: t - a.still[1] } : a.act
      let at = A ? t - A.t0 : 0
      if (A && at >= A.def.dur) {
        if (A.def.loop) at %= A.def.dur
        else if (A.name === "dead") at = A.def.dur
        else {
          play1(a, "idle")
          return rigFrame(a, t)
        }
      }
      let pose = A ? sample(A.def, at) : { a: {}, x: 0, y: 0 }
      if (A && a.off) {
        const ho = offPose(a.off, A.name, A.def, at)
        if (ho) pose.a.ho = ho
        if (A.def.own && pose.a.hm == null) pose.a.hm = actionOf(a.kind, "idle")?.keys[0].a.hm
      }
      if (a.from && A && t - A.t0 < a.blend) {
        const p = ease((t - A.t0) / a.blend)
        const b = pose
        const short = (from, to) => to + ((((from || 0) - to) % 360) + 540) % 360 - 180
        pose = { a: {}, x: lerp(a.from.x, b.x, p), y: lerp(a.from.y, b.y, p), r: lerp(short(a.from.r, b.r || 0), b.r || 0, p) }
        for (const n of new Set([...Object.keys(a.from.a), ...Object.keys(b.a)])) {
          const f = a.from.a[n]
          const to = b.a[n]
          if (Array.isArray(f) || Array.isArray(to)) {
            const A = vec(f)
            const B = vec(to)
            pose.a[n] = [lerp(A[0], B[0], p), lerp(A[1], B[1], p), lerp(short(A[2], B[2]), B[2], p)]
          } else pose.a[n] = lerp(short(f, to || 0), to || 0, p)
        }
      }
      a.pose = pose
      const D = Math.PI / 180
      R.root.rotation = (pose.r || 0) * D * a.dir
      if (R.k) {
        const sq = (pose.a.sq || 0) / 100
        R.root.scale.set(R.k[0] * (1 - sq * 0.5), R.k[1] * (1 + sq))
        R.root.position.y = -R.k[2] * R.k[1] * (1 + sq)
      }
      const wob = a.jig * 10 * Math.sin(t / 30)
      const h = R.def.h
      for (const q of R.order) {
        const v = vec(pose.a[q.name])
        let deg = v[2]
        if (q.name === "body") deg = Math.max(-88, Math.min(88, deg))
        if (q.name === "head" && R.def.headk != null) deg *= R.def.headk
        if (q.name === "body" || q.name === "torso" || (q.name === "head" && !R.def.hands)) deg -= wob
        if (q.p.wing != null && !a.dead && A?.name !== "dead") deg += Math.sin(t / (q.p.wper || 38) + q.p.wing) * (q.p.wamp ?? 28)
        if (q.p.sway != null) {
          const fish = R.def.tmpl === "fish"
          deg += (pose.a[q.p.ch || "limbs"] || 0) * (R.def.chk?.[q.p.ch] ?? 1) + (a.dead ? 0 : Math.sin(t / (q.p.per || (fish ? 130 : 320)) + q.p.sway) * (q.p.amp ?? (fish ? 16 : 9)))
          if (q.p.ch?.startsWith("legs") && pose.a.scut && !(A?.name === "dead" && at >= A.def.dur)) deg += Math.sin(t / 40 + q.p.sway * 1.6) * pose.a.scut
        }
        const r = deg * q.sign * D
        const par = q.p.parent && R.by[q.p.parent]
        if (par) {
          const dx = q.p.at[0] - par.p.at[0]
          const dy = q.p.at[1] - par.p.at[1]
          const c = Math.cos(par.wr)
          const s = Math.sin(par.wr)
          q.x = par.x + dx * c - dy * s
          q.y = par.y + dx * s + dy * c
          q.wr = q.p.upright ? (R.by.body || R.by.torso || par).wr + q.rest : par.wr + r + q.rest
        } else {
          const fwd = R.def.face === "right" ? 1 : -1
          q.x = q.p.at[0] - R.def.foot[0] + (pose.x + v[0]) * h * fwd
          const tip = Math.max(0, Math.min(1, (Math.abs(pose.a.body || pose.a.torso || 0) - 30) / 58))
          q.y = q.p.at[1] - R.def.foot[1] - ((A?.def.fall ? pose.y : Math.max(0, pose.y)) + (R.def.hover || 0) + v[1] + (A?.def.fall && R.def.lie != null ? R.def.lie : A?.def.lift ?? 0.3) * tip) * h
          q.wr = r + q.rest
          if (q.p.float != null) {
            q.y += Math.sin(t / 650 + q.p.float) * h * 0.03
            q.wr += Math.sin(t / 900 + q.p.float * 2) * 0.12
            q.s.alpha = a.dead ? Math.max(0, q.s.alpha - 0.04) : Math.min(1, q.s.alpha + 0.04)
          }
        }
        const b = R.back
        q.s.position.set(b ? lerp(q.x, q.fx, b) : q.x, b ? lerp(q.y, q.fy, b) : q.y)
        q.s.rotation = b ? lerp(q.wr, q.fr, b) : q.wr
      }
      const body = R.by.body
      const shoulder = arm => {
        const dx0 = arm.shoulder[0] - body.p.at[0]
        const dy0 = arm.shoulder[1] - body.p.at[1]
        const c = Math.cos(body.wr)
        const s = Math.sin(body.wr)
        return [body.x + dx0 * c - dy0 * s, body.y + dx0 * s + dy0 * c]
      }
      const reachOf = arm => (arm.len[0] + arm.len[1]) * 1.15 + (R.by[arm.hand]?.w || 0) * 0.32
      if (R.def.arms && body && !R.back)
        for (const arm of Object.values(R.def.arms)) {
          const hand = R.by[arm.hand]
          if (!hand) continue
          const [Sx, Sy] = shoulder(arm)
          const d = Math.hypot(hand.x - Sx, hand.y - Sy)
          const reach = reachOf(arm)
          if (d <= reach) continue
          const mx = (Sx - hand.x) * (1 - reach / d)
          const my = (Sy - hand.y) * (1 - reach / d)
          const moved = new Set([hand])
          for (const q of R.order)
            if (moved.has(q) || moved.has(R.by[q.p.parent])) {
              moved.add(q)
              q.x += mx
              q.y += my
              q.s.position.set(q.x, q.y)
            }
        }
      if (R.str) {
        R.str.clear()
        const q = R.by.weapon
        const hm = R.by.hm
        const k = q.p.scale || 1
        const c = Math.cos(q.wr)
        const s = Math.sin(q.wr)
        const [E, F2] = R.def.string.map(([px, py]) => {
          const dx = (px - q.p.pivot[0]) * k
          const dy = (py - q.p.pivot[1]) * k
          return { x: q.x + dx * c - dy * s, y: q.y + dx * s + dy * c }
        })
        const L = Math.hypot(F2.x - E.x, F2.y - E.y) || 1
        const behind = ((F2.y - E.y) * (hm.x - E.x) - (F2.x - E.x) * (hm.y - E.y)) / L
        if (!R.back && A?.def.shot != null && behind > 4 && behind < h * 0.7) R.str.moveTo(E.x, E.y).lineTo(hm.x, hm.y).lineTo(F2.x, F2.y).stroke({ width: 3, color: 0xf4efe0, alpha: 0.95 })
        else if (R.def.stringAlways && !R.back) R.str.moveTo(E.x, E.y).lineTo(F2.x, F2.y).stroke({ width: 2, color: 0xf4efe0, alpha: 0.9 })
      }
      const w = R.def.two && R.by.weapon
      if (w && R.by.ho && !R.back) {
        const lead = R.by[w.p.parent]
        const ho = lead === R.by.ho ? R.by.hm : R.by.ho
        const k = w.p.scale || 1
        const dx = (R.def.two[0] - w.p.pivot[0]) * k
        const dy = (R.def.two[1] - w.p.pivot[1]) * k
        const c = Math.cos(w.wr)
        const s = Math.sin(w.wr)
        const arm = body && Object.values(R.def.arms || {}).find(m => R.by[m.hand] === ho)
        let f = 1
        if (arm) {
          const [Sx, Sy] = shoulder(arm)
          const reach = reachOf(arm)
          const at = t => [w.x + (dx * c - dy * s) * t, w.y + (dx * s + dy * c) * t]
          const dist = t => Math.hypot(at(t)[0] - Sx, at(t)[1] - Sy)
          if (dist(1) > reach) {
            let best = 1
            for (let t = 0; t <= 1.4001; t += 0.05) {
              const fits = dist(t) <= reach
              if ((fits && (dist(best) > reach || Math.abs(t - 1) < Math.abs(best - 1))) || (!fits && dist(best) > reach && dist(t) < dist(best))) best = t
            }
            f = best
          }
        }
        ho.x = w.x + (dx * c - dy * s) * f
        ho.y = w.y + (dx * s + dy * c) * f
        ho.s.position.set(ho.x, ho.y)
        ho.s.rotation = ho.wr = lead.wr
      }
    }
    function rigArms(a) {
      const R = a.rig
      const body = R.by.body
      for (const { arm, g, up, lo } of R.arms) {
        g.visible = armsOn && !up
        if (up) up.visible = lo.visible = armsOn
        if (!armsOn) continue
        const hand = R.by[arm.hand]
        const dx0 = arm.shoulder[0] - body.p.at[0]
        const dy0 = arm.shoulder[1] - body.p.at[1]
        const c = Math.cos(body.s.rotation)
        const s = Math.sin(body.s.rotation)
        const S = { x: body.s.x + dx0 * c - dy0 * s, y: body.s.y + dx0 * s + dy0 * c }
        const Hx = hand.s.x
        const Hy = hand.s.y
        const fr = hand.w * 0.32
        const dH = Math.hypot(S.x - Hx, S.y - Hy) || 1
        const W = { x: Hx + ((S.x - Hx) / dH) * fr, y: Hy + ((S.y - Hy) / dH) * fr }
        const d = Math.hypot(W.x - S.x, W.y - S.y) || 1
        const k = Math.max(0.35, Math.min(1, d / (0.75 * (arm.len[0] + arm.len[1]) * 1.15)))
        const [L1, L2] = arm.len.map(l => l * 1.15 * k)
        let E
        if (d >= L1 + L2 - 0.5) E = { x: S.x + ((W.x - S.x) * L1) / (L1 + L2), y: S.y + ((W.y - S.y) * L1) / (L1 + L2) }
        else {
          const along = Math.max(-L1, Math.min(L1, (d * d + L1 * L1 - L2 * L2) / (2 * d)))
          const off = Math.sqrt(Math.max(0, L1 * L1 - along * along))
          const ux = (W.x - S.x) / d
          const uy = (W.y - S.y) / d
          const side = ux >= 0 ? 1 : -1
          E = { x: S.x + ux * along - uy * off * side, y: S.y + uy * along + ux * off * side }
        }
        if (up) {
          const lay = (c, A, B, len) => {
            c.position.set(A.x, A.y)
            c.rotation = Math.atan2(B.y - A.y, B.x - A.x)
            c.scale.set(Math.max(0.6, Math.hypot(B.x - A.x, B.y - A.y) / len), 1)
          }
          lay(up, S, E, arm.len[0])
          lay(lo, E, W, arm.len[1])
          continue
        }
        const col = R.def.armColor
        const shade = arm.hand === "hm" ? 0xb0b0b0 : 0xd0d0d0
        const w = arm.width[0]
        g.clear()
        g.moveTo(S.x, S.y).lineTo(E.x, E.y).lineTo(W.x, W.y).stroke({ width: w + 7, color: new P.Color(col.line).multiply(0xb0b0b0).toNumber(), cap: "round", join: "round" })
        g.moveTo(S.x, S.y).lineTo(E.x, E.y).lineTo(W.x, W.y).stroke({ width: w, color: new P.Color(col.fill).multiply(shade).toNumber(), cap: "round", join: "round" })
      }
    }
    let armsOn = GM_getValue("battle_fx_lab_v2", {}).arms !== false
    function setArms(on) {
      armsOn = on
    }

    function rigCrumble(a, instant) {
      const R = a.rig
      R.fallen = true
      for (const q of R.parts) {
        const wait = /^arm/.test(q.name) ? 0 : q.name === "head" || q.name === "torso" ? 0.35 : 0.5
        const arm = /^arm/.test(q.name)
        q.fall = { vx: arm ? 30 + Math.random() * 120 : 60 + Math.random() * 220, vy: arm ? -(40 + Math.random() * 80) : -(120 + Math.random() * 260), vr: (Math.random() - 0.5) * (arm ? 6 : 12), floor: -Math.min(q.w, q.h) * 0.3, wait }
        if (instant) {
          q.s.position.set(q.p.at[0] - R.def.foot[0] + 80 + Math.random() * 120, q.fall.floor)
          q.s.rotation = (Math.random() - 0.5) * 3
          q.fall = null
        }
      }
    }
    let dt = 0.016
    function rigDebris(a) {
      for (const q of a.rig.parts) {
        const f = q.fall
        if (!f) continue
        if (f.wait > 0) {
          f.wait -= dt
          continue
        }
        f.vy += 1500 * dt
        q.s.x += f.vx * dt
        q.s.y += f.vy * dt
        q.s.rotation += f.vr * dt
        if (q.s.y > f.floor) {
          q.s.y = f.floor
          f.vy *= -0.32
          f.vx *= 0.55
          f.vr *= 0.5
          if (Math.abs(f.vy) < 40) q.fall = null
        }
      }
    }
    function rigRise(a) {
      const R = a.rig
      R.fallen = false
      for (const q of R.parts) {
        q.fx = q.s.x
        q.fy = q.s.y
        q.fr = q.s.rotation
        q.fall = null
      }
      R.back = 1
      tween(650, p => (R.back = 1 - ease(p)))
    }

    const K = h => h / 120
    const ELEM_COL = { mana: 0x8f9cff, fire: 0xff7a2a, water: 0x5ac8ff, nature: 0x62d65a, heal: 0x6cff9a, buff: 0xffd84a, physical: 0xffe3a3 }
    const FIRE = [0xffb848, 0xff8a2a, 0xff6a1a, 0xffd070]
    function flameColumn(x, y, w, h, dur, { rate = 3 } = {}) {
      light(x, y - h * 0.4, 0xff7a2a, Math.max(w, h) * 0.8, dur, 1.2)
      tween(dur, p => {
        if (p >= 1) return
        const f = p < 0.12 ? p / 0.12 : p > 0.7 ? (1 - p) / 0.3 : 1
        for (let k = 0; k < rate * f * 0.6; k++) {
          const off = (Math.random() - 0.5) * w
          emit(x + off, y - Math.random() * h * 0.08, { n: 1, color: FIRE, color1: 0x5a0800, alpha: 0.42, size: 0.85 * K(h) * (1 - Math.abs(off) / w), size1: 0.15, speed: 20, angle: -Math.PI / 2, up: h * 1.1, gravity: -h * 1.1, drag: 0.5, life: 700 })
        }
      })
    }
    function fireExplosion(x, y, r) {
      light(x, y, 0xff9a3a, r * 2.4, 420, 1.3)
      emit(x, y, { n: 22, color: FIRE, color1: 0x5a0800, alpha: 0.5, size: 0.8 * K(r * 2.4), size1: 0.2, speed: r * 5, drag: 0.02, gravity: -r * 2, life: 560 })
      emit(x, y, { n: 6, color: 0xfff0c0, alpha: 0.7, size: 0.5 * K(r * 2.4), size1: 0.1, speed: r * 2, drag: 0.02, life: 220 })
    }
    function fireTornado(x, y, h, dur) {
      light(x, y - h * 0.5, 0xff7a2a, h, dur, 1.2)
      tween(dur, p => {
        if (p >= 1) return
        const f = p < 0.12 ? p / 0.12 : p > 0.75 ? (1 - p) / 0.25 : 1
        for (let k = 0; k < 3 * f; k++) emit(x, y, { n: 1, color: FIRE, color1: 0x5a0800, alpha: 0.55, size: 0.42 * K(h), size1: 0.3, life: 850, orbit: { cx: x, y, r: h * 0.2, spin: 7 + Math.random() * 2, rise: h * 1.25, widen: 1.3 } })
      })
    }
    function waterColumn(x, y, w, h, dur, { body = 0x2f8fe8, core = 0x9fd8ff, spray = [0x5ab8ff, 0xbfe8ff, 0xffffff] } = {}) {
      light(x, y - h * 0.4, 0x3fb4ff, Math.max(w, h) * 0.5, dur, 0.7)
      const g = new P.Graphics()
      smokeLayer.addChild(g)
      const flows = Array.from({ length: 6 }, () => ({ u: Math.random() - 0.5, ph: Math.random(), len: 0.12 + Math.random() * 0.12 }))
      tween(dur, p => {
        g.clear()
        const up = Math.min(1, p / 0.18)
        const H = h * (1 - Math.pow(1 - up, 3)) * (p > 0.7 ? 1 - (p - 0.7) / 0.3 * 0.6 : 1)
        const W = w * 0.5 * (p > 0.7 ? 1 - (p - 0.7) / 0.3 * 0.7 : 1)
        const a = p > 0.8 ? (1 - p) / 0.2 : 1
        const top = y - H
        g.moveTo(x - W, y).bezierCurveTo(x - W * 0.8, y - H * 0.5, x - W * 0.6, top + W * 0.3, x, top).bezierCurveTo(x + W * 0.6, top + W * 0.3, x + W * 0.8, y - H * 0.5, x + W, y).closePath().fill({ color: body, alpha: 0.5 * a })
        g.moveTo(x - W * 0.45, y).bezierCurveTo(x - W * 0.35, y - H * 0.5, x - W * 0.2, top + W * 0.5, x, top + W * 0.3).bezierCurveTo(x + W * 0.2, top + W * 0.5, x + W * 0.35, y - H * 0.5, x + W * 0.45, y).closePath().fill({ color: core, alpha: 0.45 * a })
        for (const f of flows) {
          const v = (f.ph + p * dur * 0.0025) % 1
          const fy = y - H * v
          g.moveTo(x + f.u * W * 1.2 * (1 - v * 0.5), fy).lineTo(x + f.u * W * 1.2 * (1 - v * 0.5), fy - H * f.len).stroke({ color: 0xffffff, width: Math.max(1.5, w * 0.03), alpha: 0.7 * a, cap: "round" })
        }
        if (p < 0.75 && H > h * 0.5 && Math.random() < 0.8) emit(x, top + W * 0.2, { n: 2, color: spray, alpha: 0.85, size: 0.35, speed: h * 1.4, angle: -Math.PI / 2, spread: 2.4, gravity: h * 4, life: 600 })
        if (p >= 1) g.destroy()
      })
    }
    function waveCrash(a, dir, { from = a.x0 - dir * a.h * 1.45, travel = 280 } = {}) {
      const g = new P.Graphics()
      smokeLayer.addChild(g)
      const y = a.y0
      const W = a.h * 1.1
      const H = a.h * 1.15
      const dur = travel + 520
      const end = a.x0 - dir * a.h * 0.15
      let broke = false
      tween(dur, p => {
        g.clear()
        const t = p * dur
        const e = 1 - Math.pow(1 - Math.min(1, t / travel), 2)
        const cx = from + (end - from) * e
        const hh = H * (0.3 + 0.7 * e)
        const al = t < travel + 120 ? 1 : 1 - (t - travel - 120) / (dur - travel - 120)
        const X = u => cx + dir * u
        g.moveTo(X(-W * 0.75), y)
          .bezierCurveTo(X(-W * 0.4), y - hh * 0.2, X(-W * 0.2), y - hh * 1.05, X(W * 0.12), y - hh)
          .bezierCurveTo(X(W * 0.38), y - hh * 0.95, X(W * 0.45), y - hh * 0.62, X(W * 0.3), y - hh * 0.55)
          .bezierCurveTo(X(W * 0.2), y - hh * 0.5, X(W * 0.12), y - hh * 0.3, X(W * 0.25), y)
          .closePath()
          .fill({ color: 0x2f8fe8, alpha: 0.62 * al })
        g.moveTo(X(-W * 0.5), y)
          .bezierCurveTo(X(-W * 0.3), y - hh * 0.25, X(-W * 0.15), y - hh * 0.8, X(W * 0.08), y - hh * 0.82)
          .bezierCurveTo(X(W * 0.0), y - hh * 0.5, X(W * 0.05), y - hh * 0.2, X(W * 0.12), y)
          .closePath()
          .fill({ color: 0x8fd0ff, alpha: 0.5 * al })
        g.moveTo(X(-W * 0.3), y - hh * 0.78)
          .bezierCurveTo(X(-W * 0.12), y - hh * 1.04, X(W * 0.25), y - hh * 1.02, X(W * 0.36), y - hh * 0.7)
          .stroke({ color: 0xffffff, width: a.h * 0.05, alpha: 0.9 * al, cap: "round" })
        if (t < travel && Math.random() < 0.7) emit(X(W * 0.2), y - hh * 0.95, { n: 1, color: [0xffffff, 0xbfe8ff], size: 0.35, speed: 120, angle: dir > 0 ? -0.6 : Math.PI + 0.6, spread: 0.8, gravity: 900, life: 450 })
        if (!broke && t >= travel) {
          broke = true
          splash(a, true)
          emit(a.x0, y - a.h * 0.5, { n: 26, color: [0x5ab8ff, 0xbfe8ff, 0xffffff], alpha: 0.9, size: 0.45, speed: a.h * 3.5, angle: dir > 0 ? -0.5 : Math.PI + 0.5, spread: 1.6, gravity: a.h * 6, life: 700 })
        }
        if (p >= 1) g.destroy()
      })
    }
    function iceSpikes(x, y, w, h, { n = 7, dur = 1100 } = {}) {
      const g = new P.Graphics()
      smokeLayer.addChild(g)
      const sp = Array.from({ length: n }, (_, k) => {
        const u = n > 1 ? k / (n - 1) - 0.5 : 0
        return { x: x + u * w + (Math.random() - 0.5) * w * 0.08, h: h * (0.5 + Math.random() * 0.5) * (1 - Math.abs(u) * 0.9), lean: u * 0.6 + (Math.random() - 0.5) * 0.3, wd: h * (0.07 + Math.random() * 0.05), t: Math.random() * 0.12 }
      })
      light(x, y - h * 0.4, 0x9fe6ff, w * 0.7 + h * 0.3, dur, 1.1)
      tween(dur, p => {
        g.clear()
        for (const s of sp) {
          const e = 1 - Math.pow(1 - Math.min(1, Math.max(0, (p - s.t) / 0.1)), 3)
          const hh = s.h * e
          const tx = s.x + s.lean * hh
          const ty = y - hh
          g.poly([s.x - s.wd, y, tx, ty, s.x, y]).fill({ color: 0xd8f6ff, alpha: 0.95 })
          g.poly([s.x, y, tx, ty, s.x + s.wd, y]).fill({ color: 0x5fb8e8, alpha: 0.95 })
          g.moveTo(s.x, y).lineTo(tx, ty).stroke({ color: 0xffffff, width: 1.5, alpha: 0.9 })
        }
        g.alpha = p > 0.8 ? (1 - p) / 0.2 : 1
        if (p >= 1) g.destroy()
      })
      later(dur * 0.8, () => sp.forEach(s => emit(s.x + s.lean * s.h * 0.5, y - s.h * 0.5, { n: 6, tex: "streak", color: [0xd8f6ff, 0xffffff], size: 0.45, speed: 320, gravity: 900, life: 450, jitter: s.h * 0.5 })))
    }
    function vinesGrow(x, y, w, h, dur) {
      const back = new P.Graphics()
      const front = new P.Graphics()
      decalLayer.addChild(back)
      smokeLayer.addChild(front)
      decal("crack", x, y, w * 0.9, { dur: dur + 600 })
      debris(x, y, h, 12)
      const vs = Array.from({ length: 4 }, (_, k) => ({ ph: (k / 4) * Math.PI * 2 + Math.random() * 0.8, turns: 0.9 + Math.random() * 0.35, R: w * 0.55 * (0.85 + Math.random() * 0.3), H: h * (0.8 + Math.random() * 0.35), t0: k * 0.05 }))
      const N = 30
      let burst = false
      tween(dur, p => {
        back.clear()
        front.clear()
        const squeeze = p < 0.45 ? 1 : 1 - 0.18 * Math.min(1, (p - 0.45) / 0.15)
        for (const v of vs) {
          const e = 1 - Math.pow(1 - Math.min(1, Math.max(0, (p - v.t0) / 0.32)), 2)
          if (e <= 0) continue
          const pt = t => {
            const an = v.ph + t * v.turns * Math.PI * 2
            return { x: x + Math.sin(an) * v.R * squeeze * (1 - t * 0.3), y: y - t * v.H, front: Math.cos(an) > 0 }
          }
          const runs = []
          let run = null
          for (let i = 0; i <= N; i++) {
            const q = pt((i / N) * e)
            if (!run || run.front !== q.front || run.pts.length > 6) {
              if (run) run.pts.push(q)
              run = { front: q.front, pts: run ? [run.pts[run.pts.length - 2], q] : [q], wd: h * 0.075 * (1 - (i / N) * 0.75) }
              runs.push(run)
            } else run.pts.push(q)
          }
          for (const pass of [0, 1])
            for (const r of runs) {
              if (r.pts.length < 2) continue
              const g = r.front ? front : back
              g.moveTo(r.pts[0].x, r.pts[0].y)
              for (const q of r.pts.slice(1)) g.lineTo(q.x, q.y)
              g.stroke(pass ? { color: r.front ? 0x5fb84a : 0x3f8a36, width: r.wd, cap: "round", join: "round" } : { color: 0x24561f, width: r.wd + 3, cap: "round", join: "round" })
            }
          let q0 = pt(0)
          for (let i = 1; i <= N; i++) {
            const q = pt((i / N) * e)
            const g = q.front ? front : back
            const wd = h * 0.075 * (1 - (i / N) * 0.75)
            if (i % 5 === 0) g.poly([q.x - wd * 0.4, q.y, q.x + (q.x >= x ? 1 : -1) * wd * 1.4, q.y - wd * 0.8, q.x + wd * 0.4, q.y]).fill(0x24561f)
            if (i % 7 === 3) {
              const s2 = q.x >= x ? 1 : -1
              g.poly([q.x, q.y, q.x + s2 * h * 0.08, q.y - h * 0.06, q.x + s2 * h * 0.16, q.y - h * 0.02, q.x + s2 * h * 0.07, q.y + h * 0.02]).fill(q.front ? 0x7fd85a : 0x4f9a40)
            }
            q0 = q
          }
        }
        const al = p > 0.82 ? (1 - p) / 0.18 : 1
        back.alpha = front.alpha = al
        if (!burst && p >= 0.82) {
          burst = true
          emit(x, y - h * 0.5, { n: 26, tex: "leaf", color: [0x5fd35a, 0x8fe86a, 0x3f9a3a], size: 0.55, speed: 260, up: 120, gravity: 260, drag: 0.5, life: 1300, jitter: h * 0.5 })
        }
        if (p >= 1) {
          back.destroy()
          front.destroy()
        }
      })
    }
    function pillar(x, y, w, h, color, dur, peak = 1) {
      const s = new P.Sprite(pillarTex)
      s.anchor.set(0.5, 1)
      s.tint = color
      s.position.set(x, y)
      fxLayer.addChild(s)
      tween(dur, p => {
        const f = Math.sin(Math.PI * Math.min(1, p))
        s.width = w * (0.4 + 0.6 * f)
        s.height = h * (0.7 + 0.3 * Math.min(1, p * 3))
        s.alpha = f * peak
        if (p >= 1) s.destroy()
      })
    }
    function slashArc(x, y, r, dir, color, { tilt = 0, dur = 300, width = 1 } = {}) {
      const g = new P.Graphics()
      g.position.set(x, y)
      g.scale.x = dir
      g.rotation = dir * tilt
      fxLayer.addChild(g)
      const start = -2.1
      const sweep = 2.5
      const arc = (e, th, color, alpha) => {
        const N = 16
        const out = []
        const inn = []
        for (let i = 0; i <= N; i++) {
          const u = (i / N) * e
          const an = start + sweep * u
          const t = th * Math.sin(Math.PI * (i / N))
          out.push(Math.cos(an) * r, Math.sin(an) * r)
          inn.unshift(Math.cos(an) * (r - t), Math.sin(an) * (r - t))
        }
        for (let i = 0; i < inn.length; i += 2) out.push(inn[i], inn[i + 1])
        g.poly(out).fill({ color, alpha })
      }
      tween(dur, p => {
        g.clear()
        const e = Math.min(1, p / 0.4)
        const a = p < 0.4 ? 1 : 1 - (p - 0.4) / 0.6
        arc(1 - Math.pow(1 - e, 3), r * 0.22 * width, color, a)
        arc(1 - Math.pow(1 - e, 3), r * 0.08 * width, 0xffffff, a)
        if (p >= 1) g.destroy()
      })
    }
    function thrust(x, y, dir, len, color, dur = 260) {
      const g = new P.Graphics()
      g.position.set(x, y)
      g.scale.x = dir
      fxLayer.addChild(g)
      const w = len * 0.07
      tween(dur, p => {
        g.clear()
        const e = Math.min(1, p / 0.3)
        const L = len * (1 - Math.pow(1 - e, 3))
        const a = p < 0.3 ? 1 : 1 - (p - 0.3) / 0.7
        g.poly([0, -w, L, 0, 0, w]).fill({ color, alpha: a })
        g.poly([L * 0.2, -w * 0.4, L, 0, L * 0.2, w * 0.4]).fill({ color: 0xffffff, alpha: a })
        if (p >= 1) g.destroy()
      })
    }
    function impactStar(x, y, r, color) {
      light(x, y, color, r * 2, 260, 1.5)
      rays(x, y, color, r * 1.4, { n: 7, dur: 240 })
      shockRing(x, y, r * 1.6, color)
      emit(x, y, { n: 12, tex: "streak", color: [color, 0xffffff], size: 0.45, speed: r * 7, gravity: 600, drag: 0.08, life: 320 })
    }
    const claws = (x, y, r, dir, color) => [-1, 0, 1].forEach(k => slashArc(x + dir * k * r * 0.12, y + k * r * 0.22, r, dir, color, { tilt: 0.5, width: 0.6, dur: 280 }))
    function circle(a, element, dur) {
      const color = typeof element === "number" ? element : (ELEM_COL[element] ?? 0xffe680)
      const R = a.h * 0.75
      const c = new P.Container()
      c.position.set(a.x0 + (a.dash || 0), a.y0)
      c.scale.set(1, 0.32)
      const g = new P.Graphics()
      g.circle(0, 0, R).stroke({ color, width: R * 0.035 })
      g.circle(0, 0, R * 0.86).stroke({ color, width: R * 0.018 })
      g.circle(0, 0, R * 0.5).stroke({ color, width: R * 0.02 })
      for (let k = 0; k < 24; k++) {
        const an = (k / 24) * Math.PI * 2
        const r1 = R * (k % 2 ? 0.92 : 0.96)
        g.moveTo(Math.cos(an) * R * 0.86, Math.sin(an) * R * 0.86).lineTo(Math.cos(an) * r1, Math.sin(an) * r1)
      }
      g.stroke({ color, width: R * 0.015 })
      for (const off of [0, Math.PI / 3]) {
        const pts = [0, 1, 2].flatMap(k => {
          const an = off + (k / 3) * Math.PI * 2 - Math.PI / 2
          return [Math.cos(an) * R * 0.86, Math.sin(an) * R * 0.86]
        })
        g.poly(pts).stroke({ color, width: R * 0.02 })
      }
      for (let k = 0; k < 6; k++) {
        const an = (k / 6) * Math.PI * 2
        g.circle(Math.cos(an) * R * 0.68, Math.sin(an) * R * 0.68, R * 0.06).stroke({ color, width: R * 0.015 })
      }
      c.addChild(g)
      fxLayer.addChild(c)
      tween(dur, p => {
        g.rotation = (p * dur) / 900
        const s = p < 0.15 ? 0.6 + 0.4 * (p / 0.15) : 1
        g.scale.set(s)
        c.alpha = p < 0.15 ? p / 0.15 : 1 - Math.max(0, p - 0.6) / 0.4
        if (p >= 1) c.destroy(GONE)
      })
      emit(a.x0, a.y0 - a.h * 0.2, { n: 12, color: [color, 0xffffff], size: 0.35, speed: 60, up: 120, gravity: -120, life: dur, jitter: a.h * 0.4 })
    }
    function hitFx(a, src, style, el, big, crit) {
      const m = mid(a)
      const dir = src ? src.dir : -(a.dir || 1)
      const k = (big ? 1.25 : 1) * (crit ? 1.2 : 1)
      if (el === "fire") fireExplosion(m.x, m.y, a.h * 0.35 * k)
      else if (el === "water") splash(a, big)
      else if (el === "nature") leaves(a, big)
      const c = el !== "physical" ? ELEM_COL[el] || 0xeef4ff : 0xeef4ff
      if (style === "slash") slashArc(m.x, m.y, a.h * 0.5 * k, dir, c, { tilt: (Math.random() - 0.5) * 0.7 })
      else if (style === "stab") thrust(m.x - dir * a.h * 0.35, m.y, dir, a.h * 0.9 * k, c)
      else if (style === "magic") light(m.x, m.y, c, a.h * 0.8 * k, 300, 1.4)
      else impactStar(m.x, m.y, a.h * (style === "ranged" ? 0.3 : 0.45) * k, el !== "physical" ? c : 0xffe3a3)
    }
    function muzzle(pt, a, color, big) {
      light(pt.x, pt.y, color, a.h * (big ? 0.45 : 0.3), big ? 320 : 220, 1.4)
      const g = new P.Graphics()
      g.position.set(pt.x, pt.y)
      fxLayer.addChild(g)
      tween(big ? 320 : 240, p => {
        g.clear()
        const r = a.h * (0.05 + (big ? 0.42 : 0.26) * ease(p))
        g.ellipse(0, 0, r * 0.55, r).stroke({ color, width: a.h * 0.035 * (1 - p) + 1, alpha: 1 - p })
        if (p >= 1) g.destroy()
      })
      for (let k = 0; k < (big ? 12 : 7); k++) {
        const s = new P.Sprite(dot)
        s.anchor.set(0.5)
        s.tint = color
        s.position.set(pt.x, pt.y)
        s.scale.set(0.35)
        partLayer.addChild(s)
        const an = (Math.random() - 0.5) * 0.9
        const v = 190 * (0.5 + Math.random())
        parts.push({ s, vx: Math.cos(an) * v * a.dir, vy: Math.sin(an) * v, t0: now(), life: 260, g: 0 })
      }
    }
    function beam(from, to, color, h) {
      const dx = to.x - from.x
      const dy = to.y - from.y
      const len = Math.hypot(dx, dy) || 1
      const W = app.screen.width
      const end = { x: to.x + (dx / len) * W, y: to.y + (dy / len) * W }
      const g = new P.Graphics()
      fxLayer.addChild(g)
      tween(340, p => {
        g.clear()
        g.moveTo(from.x, from.y).lineTo(end.x, end.y).stroke({ color, width: h * 0.07 * (1 - p) + 2, alpha: 1 - p, cap: "round" })
        g.moveTo(from.x, from.y).lineTo(end.x, end.y).stroke({ color: 0xffffff, width: 2, alpha: 1 - p })
        if (p >= 1) g.destroy()
      })
    }
    const mixColor = (a, b, p) => {
      const c = sh => Math.round(lerp((a >> sh) & 255, (b >> sh) & 255, p)) << sh
      return c(16) | c(8) | c(0)
    }
    const MAX_PARTS = 700
    function emit(x, y, o = {}) {
      const n = Math.min(Math.ceil((o.n ?? 10) * (many ? 0.35 : 1) * perf.fx), Math.floor(MAX_PARTS * perf.fx) - parts.length)
      const tex = o.tex === "smoke" ? smokeTex : o.tex === "streak" ? streakTex : o.tex === "leaf" ? leafTex : dot
      const layer = o.tex === "smoke" || o.tex === "leaf" ? smokeLayer : partLayer
      const cols = [].concat(o.color ?? 0xffffff)
      for (let k = 0; k < n; k++) {
        const s = new P.Sprite(tex)
        s.anchor.set(o.tex === "streak" ? 1 : 0.5, 0.5)
        const c0 = cols[Math.floor(Math.random() * cols.length)]
        s.tint = c0
        const j = o.jitter || 0
        s.position.set(x + (Math.random() - 0.5) * j, y + (Math.random() - 0.5) * j * (o.flat ?? 1))
        const ang = o.angle == null ? Math.random() * Math.PI * 2 : o.angle + (Math.random() - 0.5) * (o.spread ?? 0.6)
        const v = (o.speed ?? 200) * (0.4 + Math.random() * 0.8)
        const s0 = (o.size ?? 0.5) * (0.6 + Math.random() * 0.8)
        s.scale.set(s0)
        if (o.tex === "smoke" || o.tex === "leaf") s.rotation = Math.random() * 6.3
        layer.addChild(s)
        parts.push({
          s,
          vx: Math.cos(ang) * v,
          vy: Math.sin(ang) * v - (o.up || 0),
          t0: now(),
          life: (o.life ?? 600) * (0.6 + Math.random() * 0.6),
          g: o.gravity ?? 0,
          drag: o.drag,
          s0,
          s1: o.size1 != null ? (o.size1 * s0) / (o.size ?? 0.5) : null,
          c0,
          c1: o.color1 ?? null,
          a0: o.alpha,
          fadeIn: o.fadeIn,
          to: o.to,
          pull: o.pull || 0,
          spin: o.tex === "smoke" ? (Math.random() - 0.5) * 1.2 : o.tex === "leaf" ? (Math.random() - 0.5) * 8 : 0,
          stretch: o.tex === "streak" ? (o.stretch ?? 0.004) : 0,
          orb: o.orbit && { ...o.orbit, ang: Math.random() * Math.PI * 2 },
        })
      }
    }
    function gather(at, color, h, ms) {
      tween(ms, p => {
        const T = at()
        if (!T || p >= 1) return
        for (let k = 0; k < 2; k++) {
          const an = Math.random() * Math.PI * 2
          const r = h * (0.35 + Math.random() * 0.3)
          emit(T.x + Math.cos(an) * r, T.y + Math.sin(an) * r, { n: 1, color: [color, 0xffffff], size: 0.32, speed: 1, life: 320, to: at, pull: 38, drag: 0.02, fadeIn: 0.3 })
        }
      })
    }
    function rays(x, y, color, h, { n = 9, dur = 260 } = {}) {
      for (let k = 0; k < n; k++) {
        const s = new P.Sprite(rayTex)
        s.anchor.set(0, 0.5)
        s.tint = k % 3 ? color : 0xffffff
        s.position.set(x, y)
        s.rotation = (k / n) * Math.PI * 2 + Math.random() * 0.5
        const len = h * (0.5 + Math.random() * 0.5)
        fxLayer.addChild(s)
        tween(dur, p => {
          s.scale.set((len / 128) * ease(p), (0.25 + 0.5 * (1 - p)) * (h / 160))
          s.alpha = 1 - p
          if (p >= 1) s.destroy()
        })
      }
    }
    function slow(ms, k) {
      if (many) return
      slowUntil = Math.max(slowUntil, performance.now() + ms)
      slowK = k
    }
    function focusOn(x, y, amt, ms) {
      if (many || !cfg.camZoom) return
      focus = { x, y, amt, t0: now(), until: now() + ms }
    }
    function haze(x, y, w, h, dur, amp = 7) {
      if (perf.level >= 2) return
      const map = new P.Sprite(hazeTex)
      map.anchor.set(0.5)
      map.position.set(x, y)
      map.width = w
      map.height = h
      map.alpha = 0
      fxLayer.addChild(map)
      const f = new P.DisplacementFilter({ sprite: map, scale: 0, resolution: "inherit" })
      hazeFx.add(f)
      setHazeFx()
      tween(dur, p => {
        const a = amp * Math.sin(Math.PI * Math.min(1, p * 1.4)) * (p > 0.7 ? (1 - p) / 0.3 : 1)
        f.scale.x = a * (1 + 0.3 * Math.sin(p * dur * 0.02))
        f.scale.y = a
        map.position.set(x + Math.sin(p * dur * 0.006) * w * 0.06, y - p * h * 0.15)
        if (p >= 1) {
          hazeFx.delete(f)
          setHazeFx()
          f.destroy()
          if (!map.destroyed) map.destroy()
        }
      })
    }
    function zoomBlur(x, y, dur, strength = 0.05) {
      if (!F.ZoomBlurFilter || perf.level >= 2 || !cfg.camZoom) return
      const f = new F.ZoomBlurFilter({ strength, center: { x, y }, innerRadius: 90, resolution: "inherit" })
      worldFx.add(f)
      setWorldFx()
      tween(dur, p => {
        f.strength = strength * (1 - p) * (1 - p)
        if (p >= 1) {
          worldFx.delete(f)
          setWorldFx()
          f.destroy()
        }
      })
    }
    function decal(kind, x, y, r, { color = 0xff7a2a, dir = 1, dur = 2600 } = {}) {
      const g = new P.Graphics()
      g.position.set(x, y)
      if (kind === "scorch") {
        for (let k = 0; k < 4; k++) g.ellipse((Math.random() - 0.5) * r * 0.3, 0, r * (1 - k * 0.2), r * 0.24 * (1 - k * 0.2)).fill({ color: 0x140804, alpha: 0.22 })
        const rim = new P.Graphics()
        rim.ellipse(0, 0, r * 0.85, r * 0.2).stroke({ color, width: r * 0.08, alpha: 0.9 })
        rim.blendMode = "add"
        g.addChild(rim)
        tween(900, p => (rim.alpha = 1 - p))
      } else if (kind === "crack") {
        for (let k = 0; k < 7; k++) {
          const an = (k / 7) * Math.PI * 2 + Math.random() * 0.4
          g.moveTo(0, 0)
          for (let st = 1; st <= 3; st++) g.lineTo(Math.cos(an + (Math.random() - 0.5) * 0.5) * r * st * 0.33, Math.sin(an + (Math.random() - 0.5) * 0.5) * r * st * 0.33 * 0.25)
        }
        g.stroke({ color: 0x1a120c, width: r * 0.035, alpha: 0.75 })
      } else if (kind === "frost") {
        g.ellipse(0, 0, r, r * 0.24).fill({ color: 0xcff2ff, alpha: 0.35 })
        for (let k = 0; k < 9; k++) {
          const x = (Math.random() - 0.5) * r * 1.6
          const sh = r * (0.12 + Math.random() * 0.22)
          g.poly([x - r * 0.04, 0, x, -sh, x + r * 0.04, 0]).fill({ color: k % 2 ? 0xe8fbff : 0x9fe6ff, alpha: 0.85 })
        }
      } else if (kind === "vines") {
        for (let k = 0; k < 6; k++) {
          const x = (k / 5 - 0.5) * r * 0.8
          const hh = r * (0.35 + Math.random() * 0.3)
          const bend = (Math.random() - 0.5) * r * 0.4
          g.moveTo(x, 0).quadraticCurveTo(x + bend, -hh * 0.6, x - bend * 0.5, -hh).stroke({ color: k % 2 ? 0x3f9a3a : 0x5fc350, width: r * 0.035, cap: "round" })
          g.ellipse(x - bend * 0.5, -hh, r * 0.05, r * 0.025).fill(0x8fe86a)
        }
      } else if (kind === "arrow") {
        const ex = -dir * r * 0.45
        const ey = -r * 0.8
        g.moveTo(0, 0).lineTo(ex, ey).stroke({ color: 0x8a5a2b, width: r * 0.05 })
        g.moveTo(ex, ey).lineTo(ex - dir * r * 0.08, ey - r * 0.12).stroke({ color, width: r * 0.09 })
      }
      ;(kind === "vines" ? smokeLayer : decalLayer).addChild(g)
      tween(dur, p => {
        g.alpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3
        if (p >= 1 && !g.destroyed) g.destroy(GONE)
      })
    }
    function crescent(from, dir, color, h, dist, dur) {
      const g = new P.Graphics()
      const R = h * 0.6
      g.arc(0, 0, R, -1.2, 1.2).arc(-R * 0.35, 0, R * 0.85, 1.05, -1.05, true).fill(color)
      g.arc(0, 0, R * 0.92, -0.9, 0.9).arc(-R * 0.2, 0, R * 0.8, 0.8, -0.8, true).fill(0xffffff)
      g.position.set(from.x, from.y)
      g.scale.set(dir * 0.6, 0.6)
      partLayer.addChild(g)
      tween(dur, p => {
        g.x = from.x + dir * dist * ease(p)
        g.scale.set(dir * (0.6 + 0.7 * p), 0.6 + 0.7 * p)
        g.alpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3
        if (Math.random() < 0.7) emit(g.x, g.y + (Math.random() - 0.5) * R, { n: 1, tex: "streak", color, size: 0.4, speed: 120, angle: dir > 0 ? Math.PI : 0, spread: 0.4, life: 260 })
        if (p >= 1) g.destroy()
      })
    }
    function sparks(x, y, color, n, { speed = 260, up = 0, life = 600, size = 0.5, gravity = 500 } = {}) {
      if (many) n = Math.ceil(n * 0.35)
      for (let k = 0; k < n; k++) {
        const s = new P.Sprite(dot)
        s.anchor.set(0.5)
        s.tint = color
        s.position.set(x, y)
        const ang = Math.random() * Math.PI * 2
        const v = speed * (0.3 + Math.random() * 0.9)
        s.scale.set(size * (0.5 + Math.random()))
        partLayer.addChild(s)
        parts.push({ s, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - up, t0: now(), life: life * (0.6 + Math.random() * 0.6), g: gravity })
      }
    }
    function light(x, y, color, r, dur, peak = 1) {
      if (many) return
      const s = new P.Sprite(glow)
      s.anchor.set(0.5)
      s.tint = color
      s.position.set(x, y)
      s.width = s.height = r * 2
      s.alpha = 0
      lights.addChild(s)
      tween(dur, p => {
        s.alpha = peak * Math.sin(Math.PI * Math.min(1, p))
        if (p >= 1) s.destroy()
      })
      if (!many) tween(dur, p => (dim = Math.max(dim, 0.45 * Math.sin(Math.PI * Math.min(1, p)))))
    }
    const textK = () => Math.max(0.55, Math.min(1, app.screen.width / 760))
    function number(a, text, color, big) {
      const k = textK()
      const tx = new P.Text({ text, style: { fontFamily: "sans-serif", fontSize: (big ? 30 : 20) * (many ? 0.65 : 1) * k, fontWeight: "900", fill: color, stroke: { color: "#000", width: (big ? 6 : 4) * k }, dropShadow: { color: "#000", blur: 4 * k, distance: 0, alpha: 0.8 } } })
      tx.anchor.set(0.5)
      const x = a.x0 + (Math.random() - 0.5) * a.h * 0.3
      const y = a.y0 - a.h * 0.95
      tx.position.set(x, y)
      textLayer.addChild(tx)
      tween(big ? 1100 : 850, p => {
        tx.position.y = y - 46 * k * ease(p)
        tx.scale.set(p < 0.15 ? lerp(big ? 2.2 : 1.5, 1, p / 0.15) : 1)
        tx.alpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3
        if (p >= 1) tx.destroy(GONE)
      })
    }
    function flash(a, color, dur = 220) {
      const c = new P.Color(color).toArray()
      a.uni.uColor = new Float32Array([c[0], c[1], c[2]])
      tween(dur, p => (a.uni.uFlash = p >= 1 ? 0 : 0.9 * (1 - p)))
    }
    function crit(a) {
      if (many || perf.level >= 2) return
      shake = Math.max(shake, 1)
      if (!cfg.camZoom) return
      punch = 1
      const f = new F.ShockwaveFilter({ center: { x: a.x0, y: a.y0 - a.h * 0.4 }, amplitude: 14, wavelength: 110, speed: 560, brightness: 1.05, radius: a.h * 2.4, resolution: "inherit" })
      if (shock) worldFx.delete(shock.f), shock.f.destroy()
      shock = { f, t0: now() }
      worldFx.add(f)
      setWorldFx()
    }
    const mid = a => ({ x: a.x0 + (a.dash || 0), y: a.y0 - a.h * 0.45 })
    function tipOf(a, inner = 1) {
      const q = a.rig?.by[a.act?.def.tip === "off" ? "off" : "weapon"]
      if (!q?.tip || a.rig.fallen || q.s.destroyed) return null
      const sp = q.s.children[0]
      if (!sp) return null
      if (STILL_BOW.has(a.kind) && q.name === "weapon") return world.toLocal(sp.toGlobal(new P.Point(q.w / 2, q.h / 2)))
      const g = sp.toGlobal(new P.Point(q.p.pivot[0] + (q.tip[0] - q.p.pivot[0]) * inner, q.p.pivot[1] + (q.tip[1] - q.p.pivot[1]) * inner))
      return world.toLocal(g)
    }
    function mouthOf(a) {
      const q = a.rig?.by.head || (a.rig?.def.tmpl === "fish" && a.rig.by.torso)
      if (!q || a.rig.fallen || q.s.destroyed) return null
      const sp = q.s.children[0]
      if (!sp) return null
      return world.toLocal(sp.toGlobal(new P.Point(sp.texture.width * 0.1, sp.texture.height * 0.6)))
    }
    function handOf(a, name) {
      const q = a.rig?.by[name]
      if (!q || a.rig.fallen || q.s.destroyed) return null
      return world.toLocal(q.s.toGlobal(new P.Point(0, 0)))
    }
    function shoot(kind, A, B, dur, { color = 0xffffff, big = false, arc = 0.12, h = 100, element = "", onFly = null, onLand = null } = {}) {
      const dist = Math.hypot(B.x - A.x, B.y - A.y)
      let s
      if (kind === "arrow") {
        s = new P.Graphics()
        const L = h * (big ? 0.42 : 0.32)
        const wd = h * (big ? 0.022 : 0.016)
        s.moveTo(-L, 0).lineTo(0, 0).stroke({ width: wd, color: 0x8a5a2b, cap: "round" })
        s.poly([0, -wd * 2.6, L * 0.2, 0, 0, wd * 2.6]).fill(big ? color : 0xdfe6f0)
        s.poly([-L, 0, -L * 0.82, -wd * 2.4, -L * 0.7, -wd * 2.4, -L * 0.86, 0, -L * 0.7, wd * 2.4, -L * 0.82, wd * 2.4]).fill(big ? color : 0xf2f2f2)
        shotLayer.addChild(s)
      } else if (kind === "shard") {
        s = new P.Graphics()
        const L = h * 0.5
        const wd = h * 0.05
        s.poly([L * 0.5, 0, 0, -wd, -L * 0.5, 0, 0, wd]).fill(color)
        s.poly([L * 0.4, 0, 0, -wd * 0.4, -L * 0.3, 0, 0, wd * 0.4]).fill(0xeaf8ff)
        partLayer.addChild(s)
        arc = 0
      } else {
        s = new P.Container()
        const halo = new P.Sprite(glow)
        halo.anchor.set(0.5)
        halo.tint = color
        halo.width = halo.height = h * (big ? 0.62 : 0.42)
        const core = new P.Sprite(glow)
        core.anchor.set(0.5)
        core.width = core.height = h * (big ? 0.26 : 0.18)
        s.addChild(halo, core)
        partLayer.addChild(s)
      }
      s.position.set(A.x, A.y)
      const at = p => ({ x: lerp(A.x, B.x, p), y: lerp(A.y, B.y, p) - arc * dist * 4 * p * (1 - p) })
      const streak = kind === "arrow" || kind === "orb" ? new P.Graphics() : null
      if (streak) fxLayer.addChild(streak)
      const pts = []
      tween(dur, p => {
        const q = at(p)
        const n = at(Math.min(1, p + 0.02))
        s.position.set(q.x, q.y)
        if (kind !== "orb") s.rotation = Math.atan2(n.y - q.y, n.x - q.x)
        else {
          s.scale.set(1 + 0.12 * Math.sin(p * dur * 0.05))
          if (element === "fire") emit(q.x, q.y, { n: 1, color: FIRE, color1: 0x5a0800, alpha: 0.55, size: 0.6 * K(h) * (big ? 1 : 0.7), size1: 0.1, speed: 30, gravity: -h * 0.8, life: 380, jitter: h * 0.08 })
          else if (element === "water" && Math.random() < 0.7) emit(q.x, q.y, { n: 1, color: [0x8fdcff, 0xffffff], size: 0.35, speed: 40, gravity: 600, life: 400, jitter: h * 0.1 })
          else if (element === "nature" && Math.random() < 0.5) emit(q.x, q.y, { n: 1, tex: "leaf", color: [0x5fd35a, 0x8fe86a], size: 0.35, speed: 40, gravity: 150, life: 600 })
        }
        if (kind !== "arrow" && Math.random() < 0.8) sparks(q.x, q.y, color, 1, { speed: 30, gravity: 0, life: 350, size: big ? 0.5 : 0.35 })
        if (streak) {
          pts.push(q)
          if (pts.length > 10) pts.shift()
          streak.clear()
          for (let k = 1; k < pts.length; k++)
            streak.moveTo(pts[k - 1].x, pts[k - 1].y).lineTo(pts[k].x, pts[k].y).stroke({ color: k > pts.length - 3 ? 0xffffff : color, width: (1 + (k / pts.length) * (big ? 5 : 3)) * (h / 100), alpha: (k / pts.length) * 0.85, cap: "round" })
          if (Math.random() < 0.5) sparks(q.x, q.y, color, 1, { speed: 40, gravity: 0, life: 300, size: 0.25 })
        }
        onFly?.(q)
        if (p >= 1) {
          s.destroy()
          streak?.destroy()
          onLand?.(B)
        }
      })
    }
    function relicGlow(a) {
      const h = handOf(a, "ho")
      if (!h) return
      light(h.x, h.y, 0xffe9a0, a.h * 0.4, 600, 1.3)
      sparks(h.x, h.y, 0xffe9a0, 14, { speed: 90, gravity: 0, life: 500, size: 0.35 })
    }
    function banner(a, text, color) {
      if (!text || many) return
      const k = textK()
      const tx = new P.Text({ text, style: { fontFamily: "sans-serif", fontSize: 22 * k, fontWeight: "900", fill: new P.Color(color).toHex(), stroke: { color: "#000", width: 5 * k }, dropShadow: { color: "#000", blur: 6 * k, distance: 0, alpha: 0.9 } } })
      tx.anchor.set(0.5)
      const y = a.y0 - a.h * 1.25
      tx.position.set(a.x0, y)
      textLayer.addChild(tx)
      tween(1000, p => {
        tx.scale.set(p < 0.12 ? lerp(1.8, 1, p / 0.12) : 1)
        tx.position.y = y - 14 * k * p
        tx.alpha = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25
        if (p >= 1) tx.destroy(GONE)
      })
    }
    function ring(a, color) {
      const g = new P.Graphics()
      g.position.set(a.x0 + (a.dash || 0), a.y0)
      fxLayer.addChild(g)
      tween(520, p => {
        g.clear()
        const r = a.h * (0.3 + 1.4 * ease(p))
        g.ellipse(0, 0, r, r * 0.22).stroke({ color, width: a.h * 0.06 * (1 - p), alpha: 1 - p })
        if (p >= 1) g.destroy()
      })
      sparks(a.x0 + (a.dash || 0), a.y0, 0xd8c8a8, 26, { speed: 220, up: 120, gravity: 600, life: 600, size: 0.4 })
      shake = Math.max(shake, 0.8)
    }
    let trailG = null
    function trails(t) {
      if (!trailG) {
        trailG = new P.Graphics()
        fxLayer.addChild(trailG)
      }
      trailG.clear()
      for (const side of ["p", "m"])
        for (const a of units[side]) {
          const T = a.trail
          if (!T) continue
          if (T.on) {
            const o = tipOf(a)
            const i = tipOf(a, 0.35)
            const last = T.pts[T.pts.length - 1]
            if (o && i && (!last || Math.hypot(o.x - last.o.x, o.y - last.o.y) > 2)) T.pts.push({ o, i, t })
          }
          while (T.pts.length && t - T.pts[0].t > T.life) T.pts.shift()
          for (let k = 1; k < T.pts.length; k++) {
            const A = T.pts[k - 1]
            const B = T.pts[k]
            if (Math.hypot(B.o.x - A.o.x, B.o.y - A.o.y) < 6) continue
            const age = 1 - (t - B.t) / T.life
            const ii = { x: lerp(B.o.x, B.i.x, T.w), y: lerp(B.o.y, B.i.y, T.w) }
            const ia = { x: lerp(A.o.x, A.i.x, T.w), y: lerp(A.o.y, A.i.y, T.w) }
            trailG.poly([A.o.x, A.o.y, B.o.x, B.o.y, ii.x, ii.y, ia.x, ia.y]).fill({ color: T.color, alpha: 0.6 * age * age })
            const ci = { x: lerp(B.o.x, B.i.x, T.w * 0.3), y: lerp(B.o.y, B.i.y, T.w * 0.3) }
            const ca = { x: lerp(A.o.x, A.i.x, T.w * 0.3), y: lerp(A.o.y, A.i.y, T.w * 0.3) }
            trailG.poly([A.o.x, A.o.y, B.o.x, B.o.y, ci.x, ci.y, ca.x, ca.y]).fill({ color: 0xffffff, alpha: 0.85 * age * age * age })
          }
        }
    }

    function hit(a, tg, src, e, isSkill, shown) {
      if (!a) return
      const el = e.element || "physical"
      const color = SKILL_COL[e.ab?.key] ?? (COLOR[el] || COLOR.physical)
      const m = mid(a)
      a.hp = tg.hp
      if (tg.quiet) {
        a.jig = Math.max(a.jig, 0.6)
        return drawHp(a)
      }
      const told = !many || a === units.p[0] || src === units.p[0]
      if (tg.dHP === 0) return told ? number(a, "Miss", "#cfd6ff", false) : undefined
      const small = many && a.side === "p" && a !== units.p[0]
      if (!shown && !small) hitFx(a, src, e.style || "smash", el, isSkill, tg.crit)
      if (!small) sparks(m.x, m.y, color, tg.crit ? 70 : 18, { speed: tg.crit ? 420 : 240, size: tg.crit ? 0.7 : 0.45 })
      flash(a, tg.crit ? 0xfff2a0 : 0xffffff)
      a.jig = tg.crit ? 1.3 : 0.9
      if (told) number(a, String(-tg.dHP), tg.crit ? "#ffd84a" : "#ffffff", tg.crit)
      if (tg.crit) {
        crit(a)
        slow(160, 0.3)
        focusOn(m.x, m.y, 0.06, 420)
      }
      if (tg.died) {
        slow(280, 0.25)
        focusOn(m.x, m.y, 0.08, 600)
      }
      if (tg.stunned && !tg.died) a.stunUntil = now() + tg.stunned
      if (a.u.stunned) a.stunSeen = a.u.stunned
      if (tg.blinded && !tg.died) a.blindUntil = now() + tg.blinded
      if (a.u.blinded) a.blindSeen = a.u.blinded
      if (isSkill && !tg.died) afflict(a, e.ab)
      drawHp(a)
      if (tg.died) die(a)
      else if ((a.rig || a.flat) && !a.act?.def.hit) play1(a, "hurt")
    }
    const STUN_MAX = 3300
    function isStunned(a, t) {
      if (a.dead) return false
      if (a.stunUntil > t) return true
      const s = a.u.stunned
      if (!s) return false
      const age = Date.now() - s
      return age < STUN_MAX && (a.stunSeen === s || age > 1000)
    }
    function stunFrame(a, t) {
      const on = isStunned(a, t)
      if (!on && !a.stars?.visible) return
      if (!a.stars) {
        a.stars = new P.Container()
        for (let k = 0; k < 3; k++) {
          const s = new P.Text({ text: "★", style: { fontFamily: "sans-serif", fontSize: 18 * textK(), fill: "#ffe14a", stroke: { color: "#6b4a00", width: 3 } } })
          s.anchor.set(0.5)
          a.stars.addChild(s)
        }
        a.cont.addChild(a.stars)
        a.stars.alpha = 0
      }
      a.stars.visible = true
      a.stars.alpha = Math.max(0, Math.min(1, a.stars.alpha + (on ? dt : -dt) * 5))
      if (!on && a.stars.alpha <= 0) return void (a.stars.visible = false)
      a.stars.children.forEach((s, k) => {
        const an = (t * Math.PI) / 300 + (k * Math.PI * 2) / 3
        s.position.set(Math.cos(an) * a.h * 0.28, -a.h * 1.02 + Math.sin(an) * a.h * 0.07)
        s.scale.set(Math.sin(an) > 0 ? 1 : 0.75)
      })
    }
    const BLIND_MAX = 5300
    function isBlind(a, t) {
      if (a.dead) return false
      if (a.blindUntil > t) return true
      const s = a.u.blinded
      if (!s) return false
      const age = Date.now() - s
      return age < BLIND_MAX && (a.blindSeen === s || age > 1000)
    }
    function blindFrame(a, t) {
      const on = isBlind(a, t)
      if (!on && !a.mist?.visible) return
      if (!a.mist) {
        a.mist = new P.Container()
        for (let k = 0; k < 6; k++) {
          const s = new P.Sprite(smokeTex)
          s.anchor.set(0.5)
          s.tint = [0x7a36c0, 0xc77dff, 0x5a2a8a][k % 3]
          s.rotation = k
          a.mist.addChild(s)
        }
        a.cont.addChild(a.mist)
        a.mist.alpha = 0
      }
      a.mist.visible = true
      a.mist.alpha = Math.max(0, Math.min(0.85, a.mist.alpha + (on ? dt : -dt) * 3))
      if (!on && a.mist.alpha <= 0) return void (a.mist.visible = false)
      a.mist.children.forEach((s, k) => {
        const an = (t * Math.PI) / 1400 + (k * Math.PI * 2) / 6
        s.position.set(Math.cos(an) * a.h * 0.26, -a.h * 0.88 + Math.sin(an) * a.h * 0.07)
        s.scale.set((a.h * 0.45) / 96)
        s.rotation += 0.01
      })
      if (Math.random() < 0.15) emit(a.x0 + (a.dash || 0) + (Math.random() - 0.5) * a.h * 0.5, a.y0 - a.h * 0.9, { n: 1, color: [0xe6c2ff, 0xb46cff], size: 0.25, size1: 0.05, speed: 10, up: 20, life: 700 })
    }
    function die(a) {
      a.dead = true
      const life = ++a.life
      drawHp(a)
      a.hud.visible = false
      if (a.flat) {
        play1(a, "dead")
        return tween(1500, p => a.life === life && (a.uni.uDis = ease(p)), 900)
      }
      if (!a.rig) return
      if (a.rig.crumble) {
        rigCrumble(a)
        tween(1500, p => a.life === life && (a.uni.uDis = ease(p)), 900)
        for (let k = 0; k < 6; k++) later(900 + k * 180, () => a.life === life && sparks(a.x0 + (Math.random() - 0.5) * a.h * 0.4, a.y0 - Math.random() * a.h * 0.6, 0xff8a3a, 10, { speed: 50, up: 90, gravity: -60, life: 1200, size: 0.35 }))
      } else {
        play1(a, "dead")
        if (a.side === "m") tween(1500, p => a.life === life && (a.uni.uDis = ease(p)), 1400)
      }
    }
    function revive(a, tg) {
      a.dead = false
      const life = ++a.life
      a.hp = tg.hp
      a.hud.visible = true
      a.hudKey = ""
      light(a.x0, a.y0 - a.h * 0.4, COLOR.heal, a.h * 0.9, 900)
      if (a.flat) {
        play1(a, "idle")
        tween(900, p => a.life === life && (a.uni.uDis = 1 - ease(p)))
      }
      if (a.rig) {
        if (a.rig.fallen) {
          rigRise(a)
          tween(900, p => a.life === life && (a.uni.uDis = 1 - ease(p)))
        } else {
          a.uni.uDis = 0
          play1(a, "idle", { blend: 650 })
        }
      }
      drawHp(a)
    }
    function heal(a, tg) {
      if (!a) return
      if (tg.revived) return revive(a, tg)
      a.hp = tg.hp
      drawHp(a)
      flash(a, COLOR.heal, 380)
      light(a.x0, a.y0 - a.h * 0.4, COLOR.heal, a.h * 0.7, 700, 0.8)
      sparks(a.x0, a.y0 - a.h * 0.2, COLOR.heal, 24, { speed: 60, up: 140, gravity: -80, life: 900, size: 0.4 })
      if (tg.dHP > 0 && (!many || a === units.p[0])) number(a, "+" + Math.round(tg.dHP), "#6cff9a", false)
    }

    const fireBurst = (a, big) => {
      const m = mid(a)
      emit(m.x, m.y, { n: big ? 40 : 26, color: [0xffe08a, 0xff9a3a, 0xff5a1a], color1: 0x601000, size: 0.4, size1: 0.08, speed: 300, up: 140, gravity: -160, drag: 0.25, life: 1200, jitter: a.h * 0.3 })
      emit(m.x, m.y - a.h * 0.35, { n: big ? 8 : 5, tex: "smoke", color: [0x5a4a42, 0x6a5a50], alpha: 0.4, size: 0.6, size1: 1.7, speed: 40, up: 70, drag: 0.4, life: 1500, jitter: a.h * 0.4 })
      decal("scorch", a.x0, a.y0, a.h * (big ? 0.75 : 0.55), { dur: 3200 })
      rays(m.x, m.y, 0xff8a3a, a.h * (big ? 1.5 : 1.1), { n: 11, dur: 320 })
    }
    const span = list => {
      const xs = list.map(a => a.x0)
      const h = Math.max(...list.map(a => a.h))
      return { cx: (Math.min(...xs) + Math.max(...xs)) / 2, w: Math.max(...xs) - Math.min(...xs) + h * 1.6, h, ground: Math.max(...list.map(a => a.y0)) }
    }
    const blaze = ({ tgs }) => {
      if (!tgs.length) return
      const list = tgs.map(([a]) => a)
      const S = span(list)
      haze(S.cx, S.ground - S.h * 0.7, S.w, S.h * 2, 1600, 9)
      zoomBlur(S.cx, S.ground - S.h * 0.5, 260, 0.06)
      shake = Math.max(shake, 1)
      list.forEach(a => fireBurst(a, true))
      tween(1300, p => {
        if (p < 1 && Math.random() < 0.7) emit(S.cx + (Math.random() - 0.5) * S.w, S.ground - Math.random() * S.h * 0.3, { n: 1, color: [0xffb04a, 0xff6a2a], color1: 0x501000, size: 0.3, size1: 0.05, speed: 30, up: 160, gravity: -60, life: 1100 })
      })
    }
    function ripple(x, y, r, color, { n = 2, dur = 900, gap = 160 } = {}) {
      for (let k = 0; k < n; k++)
        later(k * gap, () => {
          const g = new P.Graphics()
          fxLayer.addChild(g)
          tween(dur, p => {
            g.clear()
            const R = r * (0.2 + 0.8 * ease(p))
            g.ellipse(x, y, R, R * 0.22).stroke({ color, width: r * 0.05 * (1 - p) + 1, alpha: (1 - p) * 0.9 })
            if (p >= 1) g.destroy()
          })
        })
    }
    const splash = (a, big, color = 0x5ac8ff) => {
      const m = mid(a)
      emit(m.x, m.y, { n: big ? 34 : 20, color: [color, 0xbfefff, 0xffffff], size: 0.4, size1: 0.15, speed: 340, up: 220, gravity: 900, drag: 0.4, life: 800, jitter: a.h * 0.3 })
      emit(a.x0, a.y0, { n: big ? 14 : 8, color: [color, 0xffffff], size: 0.35, speed: 260, angle: -Math.PI / 2, spread: 1.6, gravity: 1000, life: 600, jitter: a.h * 0.5, flat: 0.3 })
      emit(m.x, m.y, { n: 4, tex: "smoke", color: 0xbfe8ff, alpha: 0.3, size: 0.6, size1: 1.5, speed: 40, up: 20, drag: 0.3, life: 1100, jitter: a.h * 0.3 })
      ripple(a.x0, a.y0, a.h * (big ? 1 : 0.7), color)
    }
    const shatter = (a, big) => {
      const m = mid(a)
      emit(m.x, m.y, { n: big ? 26 : 16, tex: "streak", color: [0xbff4ff, 0x7fd8ff, 0xffffff], size: 0.45, speed: 480, up: 120, gravity: 900, drag: 0.2, life: 600, jitter: a.h * 0.2 })
      emit(m.x, m.y, { n: big ? 14 : 8, color: [0xe8fbff, 0x9fe6ff], size: 0.3, size1: 0.05, speed: 60, gravity: -20, life: 1400, jitter: a.h * 0.6 })
      emit(a.x0, a.y0 - a.h * 0.2, { n: 5, tex: "smoke", color: 0xdff6ff, alpha: 0.3, size: 0.7, size1: 1.8, speed: 30, drag: 0.3, life: 1500, jitter: a.h * 0.5, flat: 0.5 })
      decal("frost", a.x0, a.y0, a.h * (big ? 0.8 : 0.6), { dur: 3200 })
      flash(a, 0x9fe6ff, 600)
    }
    const leaves = (a, big) => {
      const m = mid(a)
      emit(m.x, m.y, { n: big ? 18 : 11, tex: "leaf", color: [0x5fd35a, 0x8fe86a, 0x3fae4a], size: 0.5, speed: 220, up: 160, gravity: 220, drag: 0.5, life: 1500, jitter: a.h * 0.3 })
      emit(m.x, m.y, { n: 10, color: [0xb8ff9a, 0xffffff], size: 0.3, size1: 0.05, speed: 80, gravity: -60, life: 1000, jitter: a.h * 0.5 })
    }
    const cloud = (x, y, w, h, dur, colors, alpha = 0.35) =>
      tween(dur, p => {
        if (p < 1 && Math.random() < 0.8) emit(x + (Math.random() - 0.5) * w, y - Math.random() * h, { n: 1, tex: "smoke", color: colors, alpha, size: 0.5, size1: 1.4, speed: 20, up: 15, drag: 0.5, life: 1300, fadeIn: 0.3 })
      })
    const debris = (x, y, h, n = 14) => emit(x, y, { n, color: [0x8a7458, 0x6a5840, 0xb09a78], size: 0.35, speed: 320, angle: -Math.PI / 2, spread: 1.8, gravity: 1300, life: 700, jitter: h * 0.4, flat: 0.3 })
    const through = (a, dir, color, n = 18) => {
      const m = mid(a)
      emit(m.x + dir * a.h * 0.2, m.y, { n, tex: "streak", color: [color, 0xffffff], size: 0.5, speed: 760, angle: dir > 0 ? 0 : Math.PI, spread: 0.35, drag: 0.05, life: 280 })
    }
    function lance(from, to, color, h, { over = 1.3, w = 0.08, dur = 320, delay = 0 } = {}) {
      const dx = to.x - from.x
      const dy = to.y - from.y
      const len = Math.hypot(dx, dy) + h * over
      const g = new P.Graphics()
      g.position.set(from.x, from.y)
      g.rotation = Math.atan2(dy, dx)
      g.visible = false
      fxLayer.addChild(g)
      tween(
        dur,
        p => {
          g.visible = true
          g.clear()
          const e = Math.min(1, p / 0.25)
          const L = len * (1 - Math.pow(1 - e, 3))
          const a = p < 0.25 ? 1 : 1 - (p - 0.25) / 0.75
          const th = h * w * (p < 0.25 ? 1 : 1 - (0.6 * (p - 0.25)) / 0.75)
          g.poly([0, -th * 2.4, L, 0, 0, th * 2.4]).fill({ color, alpha: a * 0.3 })
          g.poly([0, -th, L, 0, 0, th]).fill({ color, alpha: a })
          g.poly([L * 0.1, -th * 0.35, L, 0, L * 0.1, th * 0.35]).fill({ color: 0xffffff, alpha: a })
          if (p >= 1) g.destroy()
        },
        delay,
      )
    }
    function coneRings(x, y, ang, color, h, n = 3) {
      for (let k = 0; k < n; k++) later(k * 45, () => shockRing(x + Math.cos(ang) * k * h * 0.38, y + Math.sin(ang) * k * h * 0.38, h * (1 - k * 0.18), color))
    }
    const SPEAR_COL = 0xa8dcff
    const isSpear = a => /^player:spear/.test(a?.kind || "")
    function spearBlow(src, tgs, color, big, name) {
      const hand = handOf(src, "hm") || mid(src)
      const tip = tipOf(src) || mid(src)
      const ang = Math.atan2(tip.y - hand.y, tip.x - hand.x)
      for (const [a] of tgs) {
        const m = mid(a)
        const to = { x: m.x, y: (m.y + tip.y) / 2 }
        const past = (hand.x - m.x) * src.dir > -a.h * 0.2
        lance(past ? { x: m.x - src.dir * a.h * 1.2, y: to.y } : hand, to, color, a.h, big ? { over: 2.4, w: 0.14, dur: 460 } : { over: 1.2, w: 0.075, dur: 280 })
        coneRings(m.x, m.y, ang, color, a.h * (big ? 1.2 : 0.8), big ? 4 : 2)
        through(a, src.dir, color, big ? 28 : 12)
        light(m.x, m.y, color, a.h * (big ? 1.5 : 0.8), big ? 320 : 220, 1.5)
        if (big) rays(m.x, m.y, color, a.h * 1.4, { n: 12, dur: 320 })
        if (name === "attack3") (decal("crack", a.x0, a.y0, a.h * 0.6), debris(a.x0, a.y0, a.h, 8))
        if (name === "attack4") slashArc(m.x, m.y, a.h * 0.55, src.dir, color, { tilt: -0.9 })
      }
      punch = Math.max(punch, big ? 0.9 : 0.4)
      shake = Math.max(shake, big ? 0.7 : 0.25)
    }
    const AURA_C = { critical_aura: 0xff8a3c, fierce_aura: 0xff3c5a, mystic_aura: 0x9a7cff, guardian_aura: 0x4aa8ff, speed_aura: 0x9cff4a }
    const BUFF_C = { berserk: 0xff3b2f, frenzy: 0xffd23c, vampirism: 0xb0102a, spike_shell: 0xff8a2a, retribution: 0xffd76a, elemental_affinity: 0xc77dff, precision: 0x5ad6ff, insanity: 0xd23cff, provoke: 0xff4040, taunt: 0xff4040, invincible: 0xffe27a }
    const sideAuras = { p: {}, m: {} } // aura key -> until (arena ms)
    const statuses = { p: {}, m: {} } // slot -> { buff key -> until }
    function grant(src, ab) {
      if (!src || !ab) return
      const until = now() + (BUFF_SECONDS[ab.key] || (AURA_C[ab.key] ? 120 : 10)) * 1000
      if (AURA_C[ab.key]) sideAuras[src.side][ab.key] = until
      else if (BUFF_SECONDS[ab.key]) (statuses[src.side][src.i] ||= {})[ab.key] = { until, kind: "buff" }
    }
    function afflict(a, ab) {
      if (a && ab && BUFF_SECONDS[ab.key]) (statuses[a.side][a.i] ||= {})[ab.key] = { until: now() + BUFF_SECONDS[ab.key] * 1000, kind: "debuff" }
    }
    function drawChips(a, list) {
      const key = list.join() + "|" + Math.round(a.box || 0)
      if (key === a.chipKey) return
      a.chipKey = key
      a.chips.removeChildren().forEach(c => c.destroy(GONE))
      const size = Math.max(8, Math.min(14, Math.round((a.box || a.h) * 0.16)))
      const fit = Math.max(1, Math.floor(((a.box || a.h) + 2) / (size + 2)))
      const vis = list.length > fit ? list.slice(0, fit - 1) : list
      const items = vis.map(([k, kind]) => [kind, kind === "debuff" ? 0x5a1a24 : AURA_C[k] ?? 0xffd76a, (abilityInfo("/abilities/" + k)?.name || "?")[0]])
      if (list.length > vis.length) items.push(["more", 0x141828, "+" + (list.length - vis.length)])
      const total = items.length * (size + 2) - 2
      items.forEach(([kind, bg, text], n) => {
        const c = new P.Container()
        const g = new P.Graphics()
        const x = -total / 2 + n * (size + 2) + size / 2
        if (kind === "more") g.roundRect(-size / 2 - 2, -size / 2, size + 4, size, size / 2).fill({ color: bg, alpha: 0.85 }).stroke({ color: 0xffffff, width: 1, alpha: 0.35 })
        else g.circle(0, 0, size / 2).fill(bg).stroke(kind === "debuff" ? { color: 0xff5a6a, width: 1 } : { color: 0x000000, width: 1, alpha: 0.5 })
        const t = new P.Text({ text, style: { fontFamily: "sans-serif", fontSize: Math.round(size * 0.64), fontWeight: "700", fill: kind === "buff" ? "#1a1a1a" : "#ffffff" } })
        t.anchor.set(0.5)
        c.position.set(x, 0)
        c.addChild(g, t)
        a.chips.addChild(c)
      })
      a.chips.y = -size / 2 - 1
    }
    function statusFrame(a, t) {
      const st = statuses[a.side][a.i] || {}
      const auras = a.dead ? [] : Object.keys(AURA_C).filter(k => sideAuras[a.side][k] > t)
      const live = a.dead ? [] : Object.keys(st).filter(k => st[k].until > t)
      const buffs = live.filter(k => st[k].kind === "buff")
      drawChips(a, [...auras.map(k => [k, "buff"]), ...live.map(k => [k, st[k].kind])])
      drawHp(a)
      if (auras.length || a.ringsOn) a.rings.clear()
      a.ringsOn = auras.length > 0
      auras.forEach((k, n) => {
        const w = a.h * (0.8 + n * 0.2)
        const al = 0.55 + 0.4 * Math.sin(t / 400 - n * 0.9)
        a.rings.ellipse(0, -2, w / 2, w * 0.13).stroke({ color: AURA_C[k], width: 7, alpha: al * 0.3 })
        a.rings.ellipse(0, -2, w / 2, w * 0.13).stroke({ color: AURA_C[k], width: 2, alpha: al })
      })
      const shield = buffs.includes("invincible")
      if (shield || a.overOn) a.over.clear()
      a.overOn = shield
      if (shield) {
        const r = a.h * 0.62
        const al = 0.5 + 0.2 * Math.sin(t / 300)
        a.over.circle(0, -a.h * 0.5, r).fill({ color: 0xfff2b0, alpha: 0.1 }).stroke({ color: 0xffe27a, width: 3, alpha: al })
      }
      if (a.flat) return bodyFilters(a)
      if (!a.rig) return
      a.rig.root.alpha = buffs.includes("elusiveness") ? 0.72 : 1
      const glows = many && a.side === "p" ? [] : buffs.filter(k => BUFF_C[k]).slice(0, 2)
      const key = glows.join()
      if (key !== a.glowKey) {
        a.glowKey = key
        for (const h of a.halos || []) h.destroy()
        a.halos = glows.map(k => {
          const h = new P.Sprite(glow)
          h.anchor.set(0.5)
          h.tint = BUFF_C[k]
          h.blendMode = "add"
          a.cont.addChildAt(h, a.cont.getChildIndex(a.shadow) + 1)
          return h
        })
      }
      ;(a.halos || []).forEach((h, n) => {
        const r = a.h * (1.15 + n * 0.25)
        h.width = r
        h.height = r * 1.15
        h.position.set(0, -a.h * 0.5)
        h.alpha = 0.55 + 0.25 * Math.sin(t / 320 + n)
      })
      bodyFilters(a)
      for (const g of a.ench || []) {
        if (g.breathe) g.s.alpha = 0.5 + 0.5 * Math.sin(t / g.breathe)
        if (g.rainbow) g.s.tint = new P.Color({ h: (t / 8) % 360, s: 90, l: 60 }).toNumber()
      }
    }
    function bodyFilters(a) {
      const root = a.rig?.root || a.flat.root
      const on = a.uni.uFlash > 0 || (a.uni.uDis > 0 && a.uni.uDis < 1)
      root.visible = a.uni.uDis < 1
      if (on === a.bodyOn) return
      a.bodyOn = on
      root.filters = on ? [a.filter] : null
    }
    const haloTex = new Map()
    function haloOf(tex) {
      if (haloTex.has(tex.uid)) return haloTex.get(tex.uid)
      let out = null
      try {
        const f = tex.frame
        const src = tex.source.resource
        const pad = Math.ceil(Math.max(f.width, f.height) * 0.06) + 4
        const w = Math.ceil(f.width) + pad * 2
        const h = Math.ceil(f.height) + pad * 2
        const sil = document.createElement("canvas")
        sil.width = w
        sil.height = h
        const sg = sil.getContext("2d")
        sg.drawImage(src, f.x, f.y, f.width, f.height, pad, pad, f.width, f.height)
        sg.globalCompositeOperation = "source-in"
        sg.fillStyle = "#fff"
        sg.fillRect(0, 0, w, h)
        const c = document.createElement("canvas")
        c.width = w
        c.height = h
        const g = c.getContext("2d")
        for (const [r, al] of [[pad * 0.95, 0.12], [pad * 0.7, 0.18], [pad * 0.45, 0.25], [pad * 0.22, 0.3]])
          for (let k = 0; k < 16; k++) {
            g.globalAlpha = al
            g.drawImage(sil, Math.cos((k / 16) * Math.PI * 2) * r, Math.sin((k / 16) * Math.PI * 2) * r)
          }
        out = { tex: mipTex(c), pad }
      } catch (e) {
        console.warn("[战斗动画] glow", e)
      }
      haloTex.set(tex.uid, out)
      return out
    }
    const ENCH_T = [[15, "rainbow", 4, 260], [12, 0xff5a3c, 3.6, 220], [10, 0xffa53a, 3.2, 380], [8, 0xc07bff, 2.8, 0], [5, 0x6fb6ff, 2.4, 0]]
    function enchGlow(a) {
      a.ench = []
      if (a.side !== "p" || crowd()) return
      const it = a.u.items || {}
      const enh = a.u.enh || {}
      for (const [part, level] of [["weapon", it.main_hand ? enh.main_hand : enh.two_hand], ["off", enh.off_hand]]) {
        const q = a.rig.by[part]
        const tier = ENCH_T.find(([n]) => (level || 0) >= n)
        if (!q || !tier) continue
        const [, color, , breathe] = tier
        const sp = q.s.children[0]
        const g = sp && haloOf(sp.texture)
        if (!g) continue
        const s = new P.Sprite(g.tex)
        s.pivot.set(sp.pivot.x + g.pad, sp.pivot.y + g.pad)
        s.scale.copyFrom(sp.scale)
        s.tint = color === "rainbow" ? 0xff4d4d : color
        q.s.addChildAt(s, 0)
        a.ench.push({ s, breathe: breathe || (color === "rainbow" ? 300 : 0), rainbow: color === "rainbow" })
      }
    }
    function shockRing(x, y, h, color) {
      const g = new P.Graphics()
      g.position.set(x, y)
      fxLayer.addChild(g)
      tween(300, p => {
        g.clear()
        const r = h * (0.1 + 0.55 * ease(p))
        g.ellipse(0, 0, r * 0.4, r).stroke({ color, width: h * 0.05 * (1 - p) + 1, alpha: 1 - p })
        if (p >= 1) g.destroy()
      })
    }
    function bubble(a, color, dur) {
      const g = new P.Graphics()
      fxLayer.addChild(g)
      tween(dur, p => {
        g.clear()
        const x = a.x0 + (a.dash || 0)
        const y = a.y0 - a.h * 0.45
        const al = (p < 0.15 ? p / 0.15 : 1 - Math.max(0, p - 0.6) / 0.4) * (0.75 + 0.25 * Math.sin(p * dur * 0.02))
        g.ellipse(x, y, a.h * 0.42, a.h * 0.58).fill({ color, alpha: 0.12 * al }).stroke({ color, width: a.h * 0.025, alpha: 0.9 * al })
        if (p >= 1) g.destroy()
      })
    }
    const spanOf = tgs => span(tgs.map(([a]) => a))
    const each = f => ({ tgs, src, color }) => tgs.forEach(([a]) => f(a, src, color))
    function buffFx(a, color, { motes = 26, streaks = 10 } = {}) {
      ripple(a.x0, a.y0, a.h * 0.9, color, { n: 2, dur: 700, gap: 140 })
      tween(700, p => {
        if (p < 1 && Math.random() < 0.8) emit(a.x0 + (Math.random() - 0.5) * a.h * 0.6, a.y0, { n: 1, color: [color, 0xffffff], size: 0.35, size1: 0.05, speed: 20, up: 260, gravity: -80, life: 800 })
      })
      emit(a.x0, a.y0 - a.h * 0.3, { n: streaks, tex: "streak", color: [color, 0xffffff], size: 0.5, speed: 420, angle: -Math.PI / 2, spread: 0.7, drag: 0.1, life: 420, jitter: a.h * 0.5 })
      emit(a.x0, a.y0 - a.h * 0.5, { n: motes, color, size: 0.3, size1: 0.05, speed: 90, gravity: -40, life: 900, jitter: a.h * 0.5 })
    }
    const BUFF_FX = {
      berserk: [0xff3b2a, a => cloud(a.x0, a.y0, a.h * 0.6, a.h * 0.8, 900, [0xff4a2a, 0xff8a3a], 0.25)],
      frenzy: [0xffd84a, a => emit(a.x0 - a.dir * a.h * 0.4, a.y0 - a.h * 0.45, { n: 16, tex: "streak", color: [0xffe680, 0xffffff], size: 0.6, speed: 700, angle: a.dir > 0 ? Math.PI : 0, spread: 0.25, life: 300, jitter: a.h * 0.8 })],
      toughness: [0x8fb4ff, a => bubble(a, 0x8fb4ff, 1100)],
      invincible: [0xffe680, a => bubble(a, 0xffe680, 1500)],
      spike_shell: [0xc8b090, a => emit(a.x0, a.y0 - a.h * 0.45, { n: 14, tex: "streak", color: [0xe0d0b0, 0xffffff], size: 0.5, speed: 300, drag: 0.02, life: 360 })],
      precision: [0xff8a3c, a => ripple(a.x0, a.y0 - a.h * 0.5, a.h * 0.5, 0xff8a3c, { n: 3, dur: 500, gap: 100 })],
      elusiveness: [0x9cff9a, a => emit(a.x0, a.y0 - a.h * 0.4, { n: 14, tex: "streak", color: [0xc8ffc8, 0xffffff], size: 0.5, speed: 380, angle: a.dir > 0 ? Math.PI : 0, spread: 0.6, life: 360, jitter: a.h * 0.7 })],
      vampirism: [0xd01a3a, a => gather(() => mid(a), 0xff2a4a, a.h * 1.4, 600)],
      insanity: [0xc040ff, a => cloud(a.x0, a.y0, a.h * 0.6, a.h * 0.9, 900, [0x8a2ad0, 0xc040ff], 0.25)],
      elemental_affinity: [0x9a7cff, a => gather(() => mid(a), 0x9a7cff, a.h * 1.4, 600)],
      retribution: [0xff9a3c, a => bubble(a, 0xff9a3c, 1000)],
      provoke: [0xff5050, a => ripple(a.x0, a.y0, a.h * 1.4, 0xff5050, { n: 3, dur: 600, gap: 120 })],
      taunt: [0xff5050, a => ripple(a.x0, a.y0, a.h * 1.4, 0xff5050, { n: 3, dur: 600, gap: 120 })],
      critical_aura: [0xff8a3c],
      fierce_aura: [0xff3c5a],
      mystic_aura: [0x9a7cff],
      guardian_aura: [0x4aa8ff],
      speed_aura: [0x9cff4a],
    }
    function healFx(a, key) {
      if (key === "revive") {
        light(a.x0, a.y0 - a.h * 0.6, 0xffe680, a.h * 1.2, 1100, 1.3)
        emit(a.x0, a.y0, { n: 40, tex: "streak", color: [0xffe680, 0xffffff], size: 0.5, speed: 500, angle: -Math.PI / 2, spread: 0.3, drag: 0.15, life: 700, jitter: a.h * 0.4 })
        ripple(a.x0, a.y0, a.h * 1.3, 0xffe680, { n: 3 })
        return
      }
      ripple(a.x0, a.y0, a.h * 0.8, COLOR.heal, { n: 1, dur: 700 })
      tween(800, p => {
        if (p < 1 && Math.random() < 0.7) emit(a.x0 + (Math.random() - 0.5) * a.h * 0.6, a.y0 - Math.random() * a.h * 0.3, { n: 1, color: [COLOR.heal, 0xffffff], size: 0.35, size1: 0.05, speed: 15, up: 150, gravity: -40, life: 1000 })
      })
      if (key === "rejuvenate") emit(a.x0, a.y0 - a.h * 0.9, { n: 10, tex: "leaf", color: [0xffb0d0, 0xfff0f6, 0x9fe88a], size: 0.4, speed: 60, gravity: 90, drag: 0.6, life: 1600, jitter: a.h * 0.8 })
    }

    function fireOrb(h) {
      const c = new P.Container()
      for (const [tint, k] of [[0xff5a1a, 0.95], [0xffa040, 0.55], [0xfff0c0, 0.26]]) {
        const s = new P.Sprite(glow)
        s.anchor.set(0.5)
        s.tint = tint
        s.width = s.height = h * k
        c.addChild(s)
      }
      partLayer.addChild(c)
      return c
    }
    function fireCharge(at, h, ms) {
      const o = fireOrb(h)
      o.scale.set(0.1)
      tween(ms, p => {
        const T = at()
        if (o.destroyed) return
        if (T) o.position.set(T.x, T.y)
        o.scale.set((0.1 + 0.9 * ease(p)) * (1 + 0.1 * Math.sin(p * ms * 0.05)))
        if (T && p < 1) {
          const an = Math.random() * Math.PI * 2
          const r = h * (0.4 + Math.random() * 0.3)
          emit(T.x + Math.cos(an) * r, T.y + Math.sin(an) * r, { n: 1, color: FIRE, color1: 0xffe0a0, alpha: 0.6, size: 0.4 * K(h), size1: 0.1, speed: 1, life: 300, to: at, pull: 40, drag: 0.02, fadeIn: 0.3 })
          if (Math.random() < 0.5) emit(T.x, T.y, { n: 1, color: FIRE, color1: 0x5a0800, alpha: 0.45, size: 0.5 * K(h) * ease(p), size1: 0.1, speed: 20, up: h * 0.6, gravity: -h * 0.6, life: 380 })
        }
      })
      return o
    }
    function fireFlight(o, A, B, dur, h, onLand) {
      const dist = Math.hypot(B.x - A.x, B.y - A.y)
      const at = p => ({ x: lerp(A.x, B.x, p), y: lerp(A.y, B.y, p) - 0.08 * dist * 4 * p * (1 - p) })
      tween(dur, p => {
        const q = at(p)
        const n = at(Math.min(1, p + 0.03))
        const back = Math.atan2(q.y - n.y, q.x - n.x)
        o.position.set(q.x, q.y)
        o.scale.set(1.05 + 0.12 * Math.sin(p * dur * 0.06))
        emit(q.x, q.y, { n: 3, color: FIRE, color1: 0x5a0800, alpha: 0.55, size: 0.95 * K(h), size1: 0.12, speed: h * 1.6, angle: back, spread: 0.5, drag: 0.1, life: 260, jitter: h * 0.12 })
        if (Math.random() < 0.6) emit(q.x, q.y, { n: 1, tex: "smoke", color: 0x2e2420, alpha: 0.4, size: 0.35, size1: 1, speed: 20, up: 25, life: 650 })
        if (Math.random() < 0.7) emit(q.x, q.y, { n: 1, color: [0xffd27a, 0xff7a2a], color1: 0x601000, size: 0.3, size1: 0.05, speed: 70, gravity: -40, life: 500, jitter: h * 0.15 })
        if (p >= 1) {
          if (!o.destroyed) o.destroy(GONE)
          onLand?.()
        }
      })
      light(A.x, A.y, 0xff8a3a, h * 0.8, dur, 1)
    }
    function fireballBlast(a, dir) {
      const m = mid(a)
      light(m.x, m.y, 0xfff0c0, a.h * 1.6, 240, 1.6)
      fireExplosion(m.x, m.y, a.h * 0.8)
      later(70, () => fireExplosion(m.x + dir * a.h * 0.3, m.y - a.h * 0.12, a.h * 0.5))
      shockRing(m.x, m.y, a.h * 1.4, 0xffb04a)
      ripple(a.x0, a.y0, a.h * 1.5, 0xff8a3a, { n: 2, dur: 650, gap: 90 })
      flameColumn(a.x0, a.y0, a.h * 0.9, a.h * 1.1, 1000, { rate: 3 })
      emit(m.x, m.y - a.h * 0.2, { n: 10, tex: "smoke", color: [0x3a2e2a, 0x4a3a32], alpha: 0.5, size: 0.7, size1: 2.2, speed: 60, up: a.h * 0.9, angle: -Math.PI / 2, spread: 1.2, drag: 0.5, life: 1700, jitter: a.h * 0.3 })
      emit(m.x, m.y, { n: 18, color: [0xffd27a, 0xff7a2a], color1: 0x601000, size: 0.3, size1: 0.06, speed: a.h * 3, angle: -Math.PI / 2, spread: 2.6, gravity: a.h * 5, life: 900 })
      zoomBlur(m.x, m.y, 220, 0.05)
      shake = Math.max(shake, 0.9)
    }

    function toxicBubbles(x, y, w, h, dur) {
      tween(dur, p => {
        if (p >= 1 || Math.random() > 0.35) return
        const bx = x + (Math.random() - 0.5) * w
        const rise = h * (0.15 + Math.random() * 0.35)
        const life = 500 + Math.random() * 300
        emit(bx, y, { n: 1, color: [0xb46cff, 0x9be15d], alpha: 0.7, size: 0.28 * K(h), size1: 0.5 * K(h), speed: 1, up: (rise * 1000) / life, life, jitter: 0 })
        later(life * 0.85, () => emit(bx, y - rise, { n: 5, color: TOXIC, size: 0.22, size1: 0.05, speed: h * 0.9, drag: 0.2, life: 380 }))
      })
    }
    function toxicPuddle(x, y, r, dur = 2600) {
      const g = new P.Graphics()
      g.position.set(x, y)
      for (let k = 0; k < 3; k++) g.ellipse((Math.random() - 0.5) * r * 0.3, 0, r * (1 - k * 0.25), r * 0.22 * (1 - k * 0.25)).fill({ color: k ? 0x6a2aa8 : 0x2a0e44, alpha: 0.35 })
      const rim = new P.Graphics()
      rim.ellipse(0, 0, r * 0.9, r * 0.2).stroke({ color: 0x9be15d, width: r * 0.05, alpha: 0.7 })
      rim.blendMode = "add"
      g.addChild(rim)
      decalLayer.addChild(g)
      tween(dur, p => {
        g.alpha = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3
        rim.alpha = 0.6 + 0.4 * Math.sin(p * dur * 0.008)
        if (p >= 1 && !g.destroyed) g.destroy(GONE)
      })
    }
    function drainWisps(a) {
      flash(a, 0x3a0828, 900)
      const m = mid(a)
      emit(m.x, m.y, { n: 18, color: [0xc8306e, 0x8a2ad0, 0xff6a9a], color1: 0x2a0418, size: 0.4, size1: 0.08, speed: 50, up: a.h * 0.7, gravity: -a.h * 0.3, drag: 0.4, life: 1100, jitter: a.h * 0.5 })
      emit(m.x, m.y, { n: 6, tex: "smoke", color: [0x3a0a2a, 0x4a1040], alpha: 0.5, size: 0.5, size1: 1.4, speed: 30, up: 50, drag: 0.5, life: 1200, jitter: a.h * 0.3 })
    }

    function sporeStream(from, S, travel) {
      const A = from()
      if (!A) return
      const B = { x: S.cx, y: S.ground - S.h * 0.45 }
      tween(travel, p => {
        if (p >= 1) return
        const x = lerp(A.x, B.x, p)
        const y = lerp(A.y, B.y, p) - Math.sin(p * Math.PI) * S.h * 0.25
        const w = S.h * (0.1 + 0.5 * p)
        emit(x, y, { n: 3, color: TOXIC, alpha: 0.85, size: 0.35, size1: 0.12, speed: 40, life: 650, jitter: w })
        if (Math.random() < 0.5) emit(x, y, { n: 1, tex: "smoke", color: [0x5a2a8a, 0x6a2aa8], alpha: 0.45, size: 0.3, size1: 0.9, speed: 20, life: 700, jitter: w })
      })
    }
    function poisonCloud(S, dur) {
      const n = Math.max(7, Math.round(S.w / (S.h * 0.28)))
      const puffs = []
      for (let k = 0; k < n * 2; k++) {
        const s = new P.Sprite(smokeTex)
        s.anchor.set(0.5)
        s.tint = k % 2 ? 0x4a1a78 : 0x7a36c0
        s.rotation = Math.random() * 6.3
        s.alpha = 0
        smokeLayer.addChild(s)
        puffs.push({ s, u: Math.random() - 0.5, v: Math.random(), r: S.h * (0.55 + Math.random() * 0.4), t: Math.random() * 0.2, ph: Math.random() * 6, spin: (Math.random() - 0.5) * 0.6, a: k % 2 ? 0.5 : 0.42 })
      }
      tween(dur, p => {
        const t = p * dur
        const out = p > 0.6 ? (p - 0.6) / 0.4 : 0
        for (const q of puffs) {
          if (q.s.destroyed) continue
          const e = Math.min(1, Math.max(0, (p - q.t) / 0.25))
          const grow = 1 - Math.pow(1 - e, 3)
          q.s.position.set(S.cx + q.u * S.w * 0.9 + Math.sin(t * 0.002 + q.ph) * S.h * 0.1, S.ground - S.h * (0.2 + q.v * 0.6) - out * S.h * 0.5 - grow * S.h * 0.12)
          q.s.scale.set(((q.r * (0.3 + 0.7 * grow) * (1 + 0.3 * out)) / 96) * 2)
          q.s.rotation += q.spin * 0.016
          q.s.alpha = q.a * grow * (1 - out)
          if (p >= 1) q.s.destroy()
        }
        if (p < 0.8 && Math.random() < 0.7) emit(S.cx + (Math.random() - 0.5) * S.w * 0.9, S.ground - Math.random() * S.h * 0.9, { n: 2, color: [0xb6ff5a, 0x9be15d, 0xd8a8ff], size: 0.4, size1: 0.05, speed: 10, up: 30, life: 900, fadeIn: 0.3 })
      })
    }
    let veilFrames = null
    let veilLoading = null
    function loadVeilSheet() {
      if (veilFrames || veilLoading || !Assets.has("fx", "natures_veil")) return
      veilLoading = Assets.fetch("fx/natures_veil.webp")
        .then(r => r.blob())
        .then(b => createImageBitmap(b))
        .then(bm => {
          const c = document.createElement("canvas")
          c.width = bm.width
          c.height = bm.height
          const x = c.getContext("2d")
          x.drawImage(bm, 0, 0)
          bm.close?.()
          const im = x.getImageData(0, 0, c.width, c.height)
          const d = im.data
          const th = (165 * Math.PI) / 180
          const co = Math.cos(th)
          const si = Math.sin(th)
          const M = [0.213 + co * 0.787 - si * 0.213, 0.715 - co * 0.715 - si * 0.715, 0.072 - co * 0.072 + si * 0.928, 0.213 - co * 0.213 + si * 0.143, 0.715 + co * 0.285 + si * 0.14, 0.072 - co * 0.072 - si * 0.283, 0.213 - co * 0.213 - si * 0.787, 0.715 - co * 0.715 + si * 0.715, 0.072 + co * 0.928 + si * 0.072]
          for (let o = 0; o < d.length; o += 4) {
            const r = d[o]
            const g = d[o + 1]
            const b = d[o + 2]
            d[o] = M[0] * r + M[1] * g + M[2] * b
            d[o + 1] = M[3] * r + M[4] * g + M[5] * b
            d[o + 2] = M[6] * r + M[7] * g + M[8] * b
          }
          x.putImageData(im, 0, 0)
          const base = P.Texture.from(c)
          const fw = Math.floor(c.width / 4)
          const fh = Math.floor(c.height / 2)
          veilFrames = Array.from({ length: 8 }, (_, k) => new P.Texture({ source: base.source, frame: new P.Rectangle((k % 4) * fw, Math.floor(k / 4) * fh, fw, fh) }))
        })
        .catch(e => {
          veilLoading = null
          console.warn("[战斗动画] natures_veil sheet", e)
        })
    }
    function sporePod(h) {
      const c = new P.Container()
      const halo = new P.Sprite(glow)
      halo.anchor.set(0.5)
      halo.tint = 0xb46cff
      halo.width = halo.height = h * 0.7
      halo.blendMode = "add"
      const g = new P.Graphics()
      const w = h * 0.12
      g.ellipse(0, 0, w, w * 1.25).fill(0x6a2aa8)
      g.ellipse(-w * 0.25, -w * 0.35, w * 0.55, w * 0.7).fill({ color: 0xb46cff, alpha: 0.8 })
      for (const [u, v, r] of [[0.3, -0.3, 0.16], [-0.35, 0.3, 0.13], [0.25, 0.45, 0.11], [-0.1, -0.7, 0.1]]) g.circle(u * w, v * w, r * w).fill(0xf0d8ff)
      g.moveTo(0, -w * 1.25).lineTo(0, -w * 1.6).stroke({ color: 0x4a1a78, width: w * 0.18, cap: "round" })
      c.addChild(halo, g)
      shotLayer.addChild(c)
      return c
    }
    function sporeFog(S, at, dur = 2300) {
      light(at.x, at.y, 0xd8a8ff, S.h * 2, 320, 1.5)
      shockRing(at.x, at.y, S.h * 1.6, 0xd8a8ff)
      emit(at.x, at.y, { n: 40, color: [0xe6c2ff, 0xff9ad8, 0xb46cff, 0xffffff], size: 0.4, size1: 0.1, speed: S.h * 3, drag: 0.12, gravity: S.h * 0.8, life: 1300 })
      zoomBlur(at.x, at.y, 220, 0.04)
      const n = Math.max(10, Math.round(S.w / (S.h * 0.2)))
      const puffs = []
      for (let k = 0; k < n; k++) {
        const lit = k % 4 === 3
        const s = new P.Sprite(lit ? glow : smokeTex)
        s.anchor.set(0.5)
        s.tint = lit ? 0xb46cff : [0x5a2490, 0x7a36c0, 0x8a3fa8][k % 3]
        if (lit) s.blendMode = "add"
        s.alpha = 0
        s.rotation = Math.random() * 6.3
        ;(lit ? fxLayer : smokeLayer).addChild(s)
        puffs.push({ s, lit, tx: S.cx + ((k + 0.5) / n - 0.5) * S.w * 0.95 + (Math.random() - 0.5) * S.h * 0.2, ty: S.ground - S.h * (0.15 + Math.random() * 1.05), r: S.h * (0.5 + Math.random() * 0.35), ph: Math.random() * 6, spin: (Math.random() - 0.5) * 0.8, t: Math.random() * 0.06 })
      }
      tween(dur, p => {
        const t = p * dur
        const out = p > 0.6 ? (p - 0.6) / 0.4 : 0
        for (const q of puffs) {
          if (q.s.destroyed) continue
          const e = Math.min(1, Math.max(0, (t / dur - q.t) / 0.2))
          const k = 1 - Math.pow(1 - e, 3)
          q.s.position.set(lerp(at.x, q.tx, k) + Math.sin(t * 0.002 + q.ph) * S.h * 0.08, lerp(at.y, q.ty, k) - out * S.h * 0.3)
          q.s.scale.set(((q.r * (0.25 + 0.75 * k) * (1 + 0.25 * out)) / (q.lit ? 256 : 96)) * (q.lit ? 2.6 : 2))
          q.s.rotation += q.spin * 0.016
          q.s.alpha = (q.lit ? 0.14 : 0.5) * k * (1 - out)
          if (p >= 1) q.s.destroy()
        }
        if (p > 0.1 && p < 0.85 && Math.random() < 0.8) emit(S.cx + (Math.random() - 0.5) * S.w, S.ground - S.h * (0.3 + Math.random() * 1.1), { n: 1, color: [0xe6c2ff, 0xff9ad8, 0xffffff], size: 0.3, size1: 0.06, speed: 12, angle: Math.PI / 2, spread: 1, gravity: 25, life: 1400, fadeIn: 0.2 })
      })
    }
    function mushroomClump(a, dur = 1500) {
      if (!veilFrames) return
      const s = new P.Sprite(veilFrames[0])
      s.anchor.set(0.5, 0.9)
      const h = a.h * 1.55
      s.scale.set(h / veilFrames[0].height)
      s.position.set(a.x0 + (Math.random() - 0.5) * a.h * 0.15, a.y0 + a.h * 0.04)
      s.blendMode = "add"
      s.alpha = 0.9
      smokeLayer.addChild(s)
      tween(dur, p => {
        if (s.destroyed) return
        s.texture = veilFrames[Math.min(7, Math.floor(p * 8))]
        if (p >= 1) s.destroy()
      })
    }
    function drainTether(a, src, dur = 900) {
      const g = new P.Graphics()
      fxLayer.addChild(g)
      const beads = Array.from({ length: 6 }, (_, k) => ({ t0: 0.15 + k * 0.09 }))
      const ph = Math.random() * 6
      tween(dur, p => {
        g.clear()
        if (p >= 1) return g.destroy()
        const A = mid(a)
        const B = mid(src)
        const t = p * dur
        const reach = Math.min(1, p / 0.18)
        const fade = p > 0.8 ? (1 - p) / 0.2 : 1
        const dx = B.x - A.x
        const pt = u => ({ x: A.x + dx * u, y: A.y + (B.y - A.y) * u - Math.sin(u * Math.PI) * a.h * 0.35 + Math.sin(u * 9 + t * 0.02 + ph) * a.h * 0.05 * Math.sin(u * Math.PI) })
        const N = 24
        const end = Math.max(1, Math.round(N * reach))
        const wd = a.h * (0.05 + 0.03 * Math.sin(t * 0.03))
        for (const [color, w, al] of [[0x5a0420, 4, 0.45], [0xc8306e, 2, 0.85], [0xffc0d8, 0.6, 0.95]]) {
          const q0 = pt(0)
          g.moveTo(q0.x, q0.y)
          for (let i = 1; i <= end; i++) {
            const q = pt(i / N)
            g.lineTo(q.x, q.y)
          }
          g.stroke({ color, width: wd * w, alpha: al * fade, cap: "round", join: "round" })
        }
        for (const b of beads) {
          const u = (p - b.t0) / 0.45
          if (u <= 0 || u >= 1) continue
          const q = pt(u)
          g.circle(q.x, q.y, a.h * 0.07).fill({ color: 0xff4a7a, alpha: fade })
          g.circle(q.x, q.y, a.h * 0.02).fill({ color: 0xffffff, alpha: fade })
          if (u > 0.92) {
            light(B.x, B.y, 0xff3a6a, src.h * 0.6, 300, 1.1)
            emit(B.x, B.y, { n: 4, color: [0xff4a7a, 0xffc0d8], size: 0.3, size1: 0.05, speed: 90, life: 380 })
          }
        }
      })
      ripple(a.x0, a.y0, a.h * 1.1, 0xc8306e, { n: 3, dur: 700, gap: 200 })
    }

    const AREA = new Set(["natures_veil", "toxic_pollen", "firestorm", "flame_blast", "frost_surge", "mana_spring", "rain_of_arrows", "crippling_slash", "sweep", "fracturing_impact"])
    const AREA_TURN = new Set(["rain_of_arrows", "crippling_slash", "sweep"])
    const AREA_LEFT = new Set(["rain_of_arrows"])
    const AREA_DUR = 1500
    const AREA_LEAD = 560
    const areaLoad = {}
    const areaFrames = {}
    function loadArea(key) {
      const n = "area_" + key
      if (!AREA.has(key) || !Assets.has("fx", n)) return
      areaLoad[key] ||= loadMip(`fx/${n}.webp`)
        .then(t => {
          const fw = t.width / 2
          const fh = t.height / 4
          areaFrames[key] = Array.from({ length: 8 }, (_, k) => new P.Texture({ source: t.source, frame: new P.Rectangle((k % 2) * fw, Math.floor(k / 2) * fh, fw, fh) }))
        })
        .catch(e => {
          delete areaLoad[key]
          console.warn("[战斗动画] area", key, e)
        })
    }
    function areaFx(key, list, dir) {
      const fr = areaFrames[key]
      if (!fr || !list.length) return
      const S = span(list)
      const w = S.w * 1.05
      const s = new P.Sprite(fr[0])
      s.anchor.set(0.5, 0.85)
      s.position.set(S.cx, S.ground + S.h * 0.04)
      const k = w / fr[0].width
      const flip = AREA_TURN.has(key) && (AREA_LEFT.has(key) ? dir > 0 : dir < 0)
      s.scale.set(flip ? -k : k, k)
      s.blendMode = "add"
      s.alpha = many && list[0].side === "p" ? 0.45 : 0.95
      smokeLayer.addChild(s)
      tween(AREA_DUR, p => {
        if (s.destroyed) return
        s.texture = fr[Math.min(7, Math.floor(p * 8))]
        if (p >= 1) s.destroy()
      })
    }

    const SKILL_FX = {
      fireball: {
        fly: (q, src) => {
          if (Math.random() < 0.6) emit(q.x, q.y, { n: 1, tex: "smoke", color: 0x2e2420, alpha: 0.45, size: 0.3, size1: 0.9, speed: 15, up: 25, life: 650 })
          if (Math.random() < 0.8) emit(q.x, q.y, { n: 1, color: [0xffd27a, 0xff7a2a], color1: 0x601000, size: 0.3, size1: 0.05, speed: 60, gravity: -40, life: 500, jitter: src.h * 0.1 })
        },
        hit: ({ tgs }) =>
          tgs.forEach(([a]) => {
            fireBurst(a, false)
            haze(a.x0, a.y0 - a.h * 0.6, a.h * 1.4, a.h * 1.6, 1000, 6)
          }),
      },
      flame_blast: { hit: blaze },
      firestorm: { hit: blaze },
      cleave: {
        hit: ({ src, tgs, color, area }) => {
          if (!tgs.length) return
          const list = tgs.map(([a]) => a)
          const far = list.reduce((b, a) => (Math.abs(a.x0 - src.x0) > Math.abs(b.x0 - src.x0) ? a : b))
          const from = mid(src)
          if (!area) crescent(from, src.dir, color, src.h * 1.3, Math.abs(far.x0 - from.x) + far.h * 0.8, 380)
          const m = mid(list[0])
          slow(240, 0.22)
          focusOn(m.x, m.y, 0.1, 700)
          zoomBlur(m.x, m.y, 240, 0.05)
          decal("crack", src.x0 + (src.dash || 0), src.y0, src.h * 0.9)
        },
      },
      smoke_burst: {
        hit: each(a => {
          const m = mid(a)
          emit(m.x, m.y, { n: 14, tex: "smoke", color: [0x1e1818, 0x2a2222, 0x3a2e2a], alpha: 0.75, size: 0.7, size1: 2, speed: 160, drag: 0.15, life: 1500, jitter: a.h * 0.3 })
          emit(m.x, m.y, { n: 20, color: [0xffb04a, 0xff5a1a], color1: 0x401000, size: 0.3, size1: 0.05, speed: 260, gravity: -80, drag: 0.3, life: 900 })
          cloud(a.x0, a.y0, a.h * 0.8, a.h * 0.8, 900, [0x1e1818, 0x2a2222], 0.5)
        }),
      },

      ice_spear: {
        fly: q => {
          if (Math.random() < 0.6) emit(q.x, q.y, { n: 1, tex: "smoke", color: 0xdff6ff, alpha: 0.35, size: 0.25, size1: 0.8, speed: 10, life: 500 })
          if (Math.random() < 0.7) emit(q.x, q.y, { n: 1, color: [0xe8fbff, 0x9fe6ff], size: 0.28, size1: 0.05, speed: 40, life: 600 })
        },
        hit: each(a => shatter(a, false)),
      },
      frost_surge: {
        hit: ({ tgs }) => {
          if (!tgs.length) return
          const S = spanOf(tgs)
          tgs.forEach(([a]) => shatter(a, true))
          cloud(S.cx, S.ground, S.w, S.h * 0.3, 1200, [0xdff6ff, 0xc8eeff], 0.35)
          zoomBlur(S.cx, S.ground - S.h * 0.5, 240, 0.05)
          shake = Math.max(shake, 0.8)
        },
      },
      mana_spring: { hit: ({ tgs }) => tgs.forEach(([a]) => ripple(a.x0, a.y0, a.h * 1.2, 0x8f9cff, { n: 3 })) },
      entangle: {
        hit: each(a => {
          leaves(a, false)
        }),
      },
      life_drain: { hit: each((a, src) => (drainWisps(a), drainTether(a, src, 1000))) },
      toxic_pollen: {
        hit: ({ tgs, area }) => {
          if (!tgs.length) return
          const S = spanOf(tgs)
          if (!area) poisonCloud(S, 2000)
          zoomBlur(S.cx, S.ground - S.h * 0.5, 220, 0.04)
          tween(1600, p => p < 1 && Math.random() < 0.6 && emit(S.cx + (Math.random() - 0.5) * S.w, S.ground - Math.random() * S.h * 0.6, { n: 1, color: TOXIC, size: 0.3, size1: 0.06, speed: 15, up: 40, gravity: -20, life: 1200, fadeIn: 0.3 }))
          light(S.cx, S.ground - S.h * 0.4, 0x8a3fd8, S.w * 0.5, 1600, 0.9)
          tgs.forEach(([a]) => {
            flash(a, 0xa45cff, 800)
            toxicPuddle(a.x0, a.y0, a.h * 0.8)
            toxicBubbles(a.x0, a.y0, a.h * 0.8, a.h, 1500)
            emit(a.x0, a.y0 - a.h * 0.3, { n: 16, color: TOXIC, size: 0.35, size1: 0.1, speed: 40, up: 90, gravity: -30, life: 1400, jitter: a.h * 0.6 })
          })
        },
      },
      natures_veil: {
        hit: each(a => {
          flash(a, 0xc77dff, 700)
          emit(mid(a).x, mid(a).y, { n: 14, color: [0xe6c2ff, 0xff9ad8, 0xb46cff], size: 0.3, size1: 0.08, speed: 90, gravity: -20, drag: 0.4, life: 1200, jitter: a.h * 0.4 })
        }),
      },
      quick_shot: {
        fly: q => Math.random() < 0.5 && emit(q.x, q.y, { n: 1, tex: "streak", color: 0xffffff, size: 0.35, speed: 10, life: 160 }),
        hit: ({ tgs, src, color }) => tgs.forEach(([a]) => shockRing(mid(a).x - src.dir * a.h * 0.15, mid(a).y, a.h * 0.8, color)),
      },
      steady_shot: {
        hit: ({ tgs, src, color }) =>
          tgs.forEach(([a]) => {
            shockRing(mid(a).x - src.dir * a.h * 0.15, mid(a).y, a.h * 1.1, color)
            through(a, src.dir, color, 14)
          }),
      },
      penetrating_shot: {
        hit: ({ tgs, src, color }) =>
          tgs.forEach(([a]) => {
            through(a, src.dir, color, 28)
            shockRing(mid(a).x, mid(a).y, a.h * 1.2, color)
          }),
      },
      aqua_arrow: {
        fly: q => Math.random() < 0.7 && emit(q.x, q.y, { n: 1, color: [0x5ac8ff, 0xbfefff], size: 0.28, speed: 50, gravity: 500, life: 400 }),
        hit: each(a => splash(a, false)),
      },
      flame_arrow: {
        fly: q => {
          if (Math.random() < 0.7) emit(q.x, q.y, { n: 1, color: [0xffd27a, 0xff7a2a], color1: 0x601000, size: 0.28, size1: 0.05, speed: 40, gravity: -40, life: 450 })
          if (Math.random() < 0.35) emit(q.x, q.y, { n: 1, tex: "smoke", color: 0x2e2420, alpha: 0.35, size: 0.2, size1: 0.6, speed: 10, up: 20, life: 500 })
        },
        hit: each(a => fireBurst(a, false)),
      },
      silencing_shot: {
        fly: q => Math.random() < 0.6 && emit(q.x, q.y, { n: 1, color: [0xc48cff, 0xffffff], size: 0.28, size1: 0.05, speed: 30, life: 450 }),
        hit: each(a => {
          const g = new P.Graphics()
          fxLayer.addChild(g)
          tween(1000, p => {
            g.clear()
            const r = a.h * (0.5 - 0.22 * ease(Math.min(1, p * 2)))
            const x = a.x0
            const y = a.y0 - a.h * 0.85
            g.ellipse(x, y, r, r * 0.3).stroke({ color: 0xc48cff, width: a.h * 0.03, alpha: p < 0.7 ? 1 : (1 - p) / 0.3 })
            if (p >= 1) g.destroy()
          })
          emit(a.x0, a.y0 - a.h * 0.85, { n: 14, color: [0xc48cff, 0xffffff], size: 0.3, size1: 0.05, speed: 120, life: 600 })
        }),
      },
      pestilent_shot: {
        fly: q => Math.random() < 0.6 && emit(q.x, q.y, { n: 1, tex: "smoke", color: 0x8fd14a, alpha: 0.35, size: 0.2, size1: 0.6, speed: 10, life: 500 }),
        hit: each(a => {
          cloud(a.x0, a.y0, a.h * 0.6, a.h * 0.8, 1300, [0x8fd14a, 0x6fae3a], 0.7)
          emit(a.x0, a.y0 - a.h * 0.4, { n: 12, color: [0xb6ff5a, 0x6fd13a], size: 0.3, size1: 0.1, speed: 30, up: 80, gravity: -30, life: 1200, jitter: a.h * 0.5 })
        }),
      },
      maim: {
        hit: ({ tgs, src }) =>
          tgs.forEach(([a]) => {
            through(a, src.dir, 0xff3b3b, 22)
            emit(mid(a).x, mid(a).y, { n: 5, tex: "smoke", color: [0x8a1020, 0xb01a2a], alpha: 0.35, size: 0.5, size1: 1.3, speed: 40, drag: 0.4, life: 1100, jitter: a.h * 0.3 })
          }),
      },
      crippling_slash: {
        hit: ({ tgs, src, color }) =>
          tgs.forEach(([a]) => {
            emit(a.x0, a.y0 - a.h * 0.12, { n: 22, tex: "streak", color: [color, 0xffffff], size: 0.5, speed: 600, angle: src.dir > 0 ? 0 : Math.PI, spread: 0.3, drag: 0.05, life: 320, jitter: a.h * 0.3, flat: 0.2 })
            emit(a.x0, a.y0, { n: 6, tex: "smoke", color: 0xb8a68a, alpha: 0.45, size: 0.4, size1: 1.1, speed: 120, angle: src.dir > 0 ? -0.3 : Math.PI + 0.3, spread: 0.8, drag: 0.1, life: 800 })
          }),
      },
      poke: {
        hit: ({ tgs, src, color }) =>
          tgs.forEach(([a]) => {
            through(a, src.dir, color, 14)
            zoomBlur(mid(a).x, mid(a).y, 180, 0.035)
          }),
      },
      impale: {
        hit: ({ tgs, src }) =>
          tgs.forEach(([a]) => {
            through(a, src.dir, 0xff5050, 26)
            decal("crack", a.x0, a.y0, a.h * 0.7)
            debris(a.x0, a.y0, a.h, 8)
            zoomBlur(mid(a).x, mid(a).y, 200, 0.04)
            const m = mid(a)
            lance({ x: m.x - src.dir * a.h * 0.5, y: m.y - a.h * 2.6 }, { x: m.x, y: a.y0 - a.h * 0.1 }, 0xff6a5a, a.h, { over: 0.15, w: 0.2, dur: 520 })
            pillar(a.x0, a.y0, a.h * 0.55, a.h * 2.2, 0xff5050, 650)
            shockRing(a.x0, a.y0 - a.h * 0.05, a.h * 1.6, 0xff8a7a)
            shake = Math.max(shake, 1)
          }),
      },
      puncture: {
        hit: ({ tgs, src }) =>
          tgs.forEach(([a]) => {
            const m = mid(a)
            emit(m.x, m.y, { n: 16, color: [0xc8ccd4, 0x9aa0aa, 0xffffff], size: 0.32, speed: 380, angle: src.dir > 0 ? -0.5 : Math.PI + 0.5, spread: 1.6, gravity: 1100, life: 700 })
            through(a, src.dir, 0xffb03b, 12)
          }),
      },
      penetrating_strike: {
        hit: ({ tgs, src, color }) =>
          tgs.forEach(([a]) => {
            through(a, src.dir, color, 30)
            shockRing(mid(a).x, mid(a).y, a.h * 1.1, color)
            beam({ x: mid(a).x - src.dir * a.h * 2, y: mid(a).y }, mid(a), color, a.h * 1.6)
            zoomBlur(mid(a).x, mid(a).y, 260, 0.06)
            slow(220, 0.3)
            focusOn(mid(a).x, mid(a).y, 0.07, 520)
          }),
      },
      smack: { hit: ({ tgs }) => tgs.forEach(([a]) => debris(a.x0, a.y0, a.h, 12)) },
      sweep: {
        hit: ({ tgs, src }) => {
          if (!tgs.length) return
          const S = spanOf(tgs)
          for (let k = 0; k < 10; k++) emit(S.cx - src.dir * S.w * 0.5, S.ground, { n: 1, tex: "smoke", color: [0xb8a68a, 0xc8b89a], alpha: 0.5, size: 0.6, size1: 1.5, speed: 380, angle: src.dir > 0 ? 0 : Math.PI, spread: 0.2, drag: 0.15, life: 1000, jitter: S.h * 0.2, flat: 0.2 })
          tgs.forEach(([a]) => debris(a.x0, a.y0, a.h, 8))
          shake = Math.max(shake, 0.8)
        },
      },
      stunning_blow: {
        hit: ({ tgs, color }) =>
          tgs.forEach(([a]) => {
            const m = mid(a)
            ripple(a.x0, a.y0, a.h * 1.2, color, { n: 2, dur: 600 })
            debris(a.x0, a.y0, a.h, 14)
            zoomBlur(m.x, m.y, 220, 0.05)
            focusOn(m.x, m.y, 0.06, 450)
          }),
      },
      fracturing_impact: {
        hit: ({ tgs }) => {
          if (!tgs.length) return
          const S = spanOf(tgs)
          tgs.forEach(([a]) => {
            decal("crack", a.x0, a.y0, a.h * 1.2, { dur: 3200 })
            debris(a.x0, a.y0, a.h, 22)
            emit(a.x0, a.y0, { n: 8, tex: "smoke", color: [0xb8a68a, 0xa08c70], alpha: 0.55, size: 0.6, size1: 1.6, speed: 160, angle: -Math.PI / 2, spread: 2.6, drag: 0.15, life: 1200, flat: 0.3, jitter: a.h * 0.5 })
          })
          zoomBlur(S.cx, S.ground - S.h * 0.3, 280, 0.06)
          shake = Math.max(shake, 1.2)
        },
      },
      shield_bash: {
        hit: ({ tgs, src, color }) =>
          tgs.forEach(([a]) => {
            shockRing(mid(a).x - src.dir * a.h * 0.25, mid(a).y, a.h * 1.2, color)
            through(a, src.dir, 0xffffff, 12)
          }),
      },
    }

    const onEach = f => ({ all, src, color }) => all.forEach(a => f(a, src, color))
    const MAIN = {
      fireball: onEach((a, src) => fireballBlast(a, src.dir)),
      smoke_burst: onEach(a => fireExplosion(mid(a).x, mid(a).y, a.h * 0.4)),
      flame_blast: onEach(a => {
        flameColumn(a.x0, a.y0, a.h * 0.8, a.h * 1.7, 950, { rate: 4 })
        fireExplosion(a.x0, a.y0 - a.h * 0.3, a.h * 0.5)
      }),
      firestorm: onEach(a => fireTornado(a.x0, a.y0, a.h * 1.9, 1200)),
      water_strike: () => {},
      mana_spring: onEach(a => {
        circle(a, "mana", 1300)
        waterColumn(a.x0, a.y0, a.h * 1, a.h * 2.3, 1200, { body: 0x4a62f0, core: 0xc0ccff, spray: [0x8f9cff, 0xd8d0ff, 0xffffff] })
        tween(1100, p => p < 1 && Math.random() < 0.7 && emit(a.x0 + (Math.random() - 0.5) * a.h, a.y0, { n: 1, color: [0xc8b8ff, 0xffffff, 0x8fdcff], size: 0.3, size1: 0.05, speed: 20, up: a.h * 1.6, gravity: -a.h * 0.5, life: 900 }))
      }),
      ice_spear: onEach(a => iceSpikes(a.x0, a.y0, a.h * 0.5, a.h * 0.6, { n: 4, dur: 900 })),
      frost_surge: onEach(a => iceSpikes(a.x0, a.y0, a.h * 1.1, a.h * 1.2, { n: 8 })),
      entangle: onEach(a => vinesGrow(a.x0, a.y0, a.h * 0.75, a.h * 1.0, 1900)),
      natures_veil: ({ all }) => {
        if (!all.length) return
        const S = span(all)
        sporeFog(S, podAt(S))
        all.forEach((a, k) => later(80 + k * 70, () => mushroomClump(a)))
      },
      toxic_pollen: onEach(a => emit(mid(a).x, mid(a).y, { n: 30, color: TOXIC, size: 0.4, size1: 0.1, speed: 220, drag: 0.1, gravity: -40, life: 900 })),
      life_drain: onEach(a => impactStar(mid(a).x, mid(a).y, a.h * 0.35, 0xc8306e)),
      cleave: onEach((a, src, color) => slashArc(mid(a).x, mid(a).y, a.h * 0.75, src.dir, color, { width: 1.3, tilt: 0.3 })),
      maim: onEach((a, src) => {
        slashArc(mid(a).x, mid(a).y, a.h * 0.6, src.dir, 0xff3b3b, { tilt: -0.4 })
        later(60, () => slashArc(mid(a).x, mid(a).y, a.h * 0.6, src.dir, 0xff3b3b, { tilt: 0.9 }))
      }),
      crippling_slash: onEach((a, src, color) => slashArc(a.x0, a.y0 - a.h * 0.15, a.h * 0.6, src.dir, color, { tilt: 1.15, width: 1.2 })),
      scratch: onEach((a, src) => claws(mid(a).x, mid(a).y, a.h * 0.5, src.dir, 0xffe3a3)),
    }
    for (const [k, f] of Object.entries(MAIN)) (SKILL_FX[k] ||= {}).main = f
    SKILL_FX.natures_veil.pre = [5000, () => Assets.has("fx", "area_natures_veil") || loadVeilSheet()]
    SKILL_FX.natures_veil.charge = ({ src, from, until }) => {
      const o = (src.pod = sporePod(src.h))
      tween(until, p => {
        const T = from()
        if (o.destroyed) return
        if (T) o.position.set(T.x, T.y)
        o.scale.set(0.15 + 0.85 * ease(p))
        o.rotation = Math.sin(p * 12) * 0.2
        if (T && p < 1 && Math.random() < 0.6) {
          const an = Math.random() * Math.PI * 2
          const r = src.h * (0.35 + Math.random() * 0.25)
          emit(T.x + Math.cos(an) * r, T.y + Math.sin(an) * r, { n: 1, color: [0xe6c2ff, 0xb46cff], size: 0.3, speed: 1, life: 300, to: from, pull: 40, drag: 0.02, fadeIn: 0.3 })
        }
      })
    }
    const podAt = S => ({ x: S.cx, y: S.ground - S.h * 1.35 })
    SKILL_FX.natures_veil.release = ({ src, all, flight, from }) => {
      const o = src.pod || sporePod(src.h)
      src.pod = null
      if (!all.length) return o.destroyed || o.destroy(GONE)
      const A = from()
      const B = podAt(span(all))
      const top = Math.min(A.y, B.y) - src.h * 1.1
      tween(flight, p => {
        if (o.destroyed) return
        const x = lerp(A.x, B.x, p)
        const y = (1 - p) * (1 - p) * A.y + 2 * (1 - p) * p * top + p * p * B.y
        o.position.set(x, y)
        o.rotation += 0.25
        o.scale.set(1)
        if (Math.random() < 0.8) emit(x, y, { n: 1, color: [0xe6c2ff, 0xb46cff, 0xff9ad8], size: 0.3, size1: 0.05, speed: 30, life: 500 })
        if (p >= 1) o.destroy(GONE)
      })
    }
    SKILL_FX.toxic_pollen.pre = [380, ({ src, all }) => all.length && sporeStream(() => tipOf(src) || mid(src), span(all), 380)]
    SKILL_FX.fireball.charge = ({ src, from, until }) => (src.fireOrb = fireCharge(from, src.h, until))
    SKILL_FX.fireball.release = ({ src, all, flight, from }) => {
      const o = src.fireOrb || fireOrb(src.h)
      src.fireOrb = null
      const A = from()
      light(A.x, A.y, 0xffb04a, src.h * 0.6, 260, 1.4)
      emit(A.x, A.y, { n: 12, color: FIRE, color1: 0x5a0800, alpha: 0.6, size: 0.5 * K(src.h), size1: 0.1, speed: src.h * 2, angle: src.dir > 0 ? 0 : Math.PI, spread: 1.6, drag: 0.1, life: 300 })
      all.forEach((a, k) => fireFlight(k ? fireOrb(src.h) : o, A, mid(a), flight, src.h))
      if (!all.length && !o.destroyed) o.destroy(GONE)
    }
    SKILL_FX.water_strike.release = ({ src, all, flight }) => {
      const from = (tipOf(src) || mid(src)).x
      all.forEach(a => waveCrash(a, src.dir, { from, travel: flight }))
    }

    function playLite(e, src, tgs) {
      const heal = e.effect === "heal" || e.effect === "regen"
      const act = src ? play1(src, heal || e.effect !== "damage" ? "cast" : e.ab && actionOf(src.kind, "skill") ? "skill" : "attack") : null
      if (e.effect !== "damage" && !heal) return
      later(src ? act?.hit ?? 300 : 0, () =>
        tgs.forEach(([a, tg]) => {
          if (heal) {
            if (tg.revived) return revive(a, tg)
            a.hp = tg.hp
            return drawHp(a)
          }
          a.hp = tg.hp
          if (tg.dHP && !tg.quiet) {
            const m = mid(a)
            sparks(m.x, m.y, SKILL_COL[e.ab?.key] ?? (COLOR[e.element] || COLOR.physical), 8, { speed: 200, size: 0.4 })
            a.jig = Math.max(a.jig, 0.6)
          }
          drawHp(a)
          if (tg.died) die(a)
        }),
      )
    }
    const CROWD_SHOW_MS = 1000
    let crowdShowAt = 0
    function liteOf(e, src, tgs) {
      if (!many) return false
      const me = units.p[0]
      if (src === me || tgs.some(([a]) => a === me) || e.actor?.side === "m") return false
      if (!e.ab || e.effect !== "damage") return true
      const t = now()
      if (t - crowdShowAt < CROWD_SHOW_MS) return true
      crowdShowAt = t
      return false
    }
    function play(evs) {
      if (!app) return
      for (const e of evs) {
        const src = e.actor ? units[e.actor.side]?.[e.actor.i] : null
        const tgs = (e.targets || []).map(tg => [units[tg.side]?.[tg.i], tg]).filter(([a]) => a)
        const lite = liteOf(e, src, tgs)
        if (lite) {
          playLite(e, src, tgs)
          continue
        }
        const isSkill = !!e.ab
        const color = SKILL_COL[e.ab?.key] ?? (COLOR[e.element] || COLOR.physical)
        if (e.effect === "heal" || e.effect === "regen") {
          if (src) {
            play1(src, "cast")
            light(src.x0, src.y0 - src.h * 0.4, COLOR.heal, src.h, 600)
            circle(src, "heal", 900)
            later(300, () => tgs.forEach(([a]) => pillar(a.x0, a.y0, a.h * 0.8, a.h * 1.8, e.ab?.key === "revive" ? 0xffe680 : COLOR.heal, 950)))
            later(300, () => tgs.forEach(([a]) => healFx(a, e.ab?.key)))
          }
          tgs.forEach(([a, tg]) => later(src ? 300 : 0, () => heal(a, tg)))
          continue
        }
        if (e.effect !== "damage") {
          if (src) {
            later(260, () => grant(src, e.ab))
            play1(src, "cast")
            circle(src, "buff", 900)
            const allies = e.ab?.target === "allAllies" ? units[e.actor.side].filter(a => !a.dead) : [src]
            const [bc, extra] = BUFF_FX[e.ab?.key] || [COLOR.buff]
            later(260, () => allies.forEach(a => (pillar(a.x0, a.y0, a.h * 0.75, a.h * 1.7, bc, 900), buffFx(a, bc), extra?.(a))))
            if (src.off === "relic") later(300, () => relicGlow(src))
            later(300, () => {
              light(src.x0, src.y0 - src.h * 1.05, COLOR.buff, src.h * 0.7, 800, 1.2)
              light(src.x0, src.y0 - src.h * 0.5, COLOR.buff, src.h * 0.9, 700)
              sparks(src.x0, src.y0 - src.h * 1.05, COLOR.buff, 34, { speed: 110, up: 60, gravity: -40, life: 900, size: 0.4 })
            })
          }
          continue
        }
        if (!src) {
          tgs.forEach(([a, tg]) => hit(a, tg, null, e, false))
          continue
        }
        const sets = ["attack", "attack2", "attack3", "attack4"].filter(n => actionOf(src.kind, n)).concat(src.off === "dagger" ? ["off:stab", "off:slash"] : [])
        const name = isSkill ? (actionOf(src.kind, "skill:" + e.ab.key) ? "skill:" + e.ab.key : e.ab.target === "allEnemies" && actionOf(src.kind, "skill:all") ? "skill:all" : "skill") : sets[Math.floor(Math.random() * sets.length)] || "attack"
        const act = play1(src, name)
        const recipe = isSkill ? SKILL_FX[e.ab.key] : null
        if (e.style === "magic") circle(src, SKILL_COL[e.ab?.key] ?? e.element, (act?.hit ?? 300) + 300)
        if (src.off === "relic") later(act?.hit ?? 300, () => relicGlow(src))
        const at = act?.hit ?? 300
        if (isSkill) loadArea(e.ab.key)
        const areaOn = isSkill && !!areaFrames[e.ab.key] && tgs.length > 0
        if (areaOn) later(Math.max(0, at - AREA_LEAD), () => areaFx(e.ab.key, tgs.map(([a]) => a), src.dir))
        for (const t of act?.hits || [])
          if (t < at)
            later(t, () => {
              tgs.forEach(([a]) => {
                hitFx(a, src, e.style, e.element, false, false)
                flash(a, 0xffffff, 160)
                a.jig = 0.7
              })
              if (isSpear(src)) spearBlow(src, tgs, isSkill ? tcol : SPEAR_COL, false, name)
            })
        const tcol = act?.color != null ? act.color : isSkill ? (e.element && e.element !== "physical" ? color : 0xffd84a) : 0xeef4ff
        if (act?.shot == null) {
          src.trail = { on: true, color: tcol, w: isSkill ? 0.6 : 0.4, life: isSkill ? 220 : 150, pts: src.trail?.pts || [] }
          later(act?.dur || 800, () => src.trail && (src.trail.on = false))
        }
        if (isSkill) {
          banner(src, e.ab.name || "", tcol)
          const charge = Math.max(200, at * 0.6)
          gather(() => (act?.from === "ho" ? handOf(src, "ho") : act?.from === "head" ? mouthOf(src) : tipOf(src)) || mid(src), tcol, src.h, charge)
          later(charge * 0.5, () => {
            const tp = tipOf(src)
            if (tp) light(tp.x, tp.y, tcol, src.h * 0.5, charge, 1.2)
          })
          light(src.x0, src.y0 - src.h * 0.4, color, src.h * 1.2, Math.max(500, at))
        }
        if (act?.ring != null) later(act.ring, () => ring(src, tcol))
        if (recipe?.pre) later(Math.max(0, at - recipe.pre[0]), () => recipe.pre[1]({ src, all: tgs.map(([a]) => a) }))
        const shotFrom = () => (act.from === "ho" ? handOf(src, "ho") : act.from === "head" ? mouthOf(src) : tipOf(src)) || mid(src)
        if (act?.shot != null && recipe?.charge) recipe.charge({ src, from: shotFrom, until: act.shot })
        if (act?.shot != null && recipe?.release) {
          const flight = Math.max(80, at - act.shot)
          later(act.shot, () => recipe.release({ src, all: tgs.map(([a]) => a), flight, from: shotFrom }))
        } else if (act?.shot != null) {
          const flight = Math.max(80, at - act.shot)
          const kind = act.missile || "arrow"
          const opt = { color: kind !== "arrow" ? (isSkill ? tcol : color) : tcol, big: isSkill, h: src.h, element: e.element, onFly: recipe?.fly && (q => recipe.fly(q, src)) }
          const fromOf = () => (act.from === "ho" ? handOf(src, "ho") : act.from === "head" ? mouthOf(src) : tipOf(src)) || mid(src)
          for (const t of act.shots || [])
            later(t, () =>
              tgs.forEach(([a]) => {
                shoot(kind, fromOf(), mid(a), flight, opt)
                later(flight, () => {
                  flash(a, 0xffffff, 160)
                  a.jig = 0.7
                })
              }),
            )
          later(act.shot, () => {
            const from = fromOf()
            muzzle(from, src, opt.color, isSkill)
            if (act.pierce) later(flight, () => tgs.forEach(([a]) => beam(from, mid(a), opt.color, src.h)))
            if (act.pierce)
              return tgs.forEach(([a]) => {
                const m = mid(a)
                const far = { x: m.x + src.dir * app.screen.width, y: m.y + ((m.y - from.y) * app.screen.width) / Math.max(1, Math.abs(m.x - from.x)) }
                shoot(kind, from, far, (flight * Math.hypot(far.x - from.x, far.y - from.y)) / Math.max(1, Math.hypot(m.x - from.x, m.y - from.y)), { ...opt, arc: 0 })
              })
            if (!act.rain) return tgs.forEach(([a]) => shoot(kind, from, mid(a), flight, opt))
            for (let n = 0; n < 3; n++) shoot(kind, from, { x: from.x + src.dir * src.h * (0.3 + n * 0.15), y: from.y - src.h * 2.5 }, flight * 0.4, { ...opt, arc: 0 })
            tgs.forEach(([a]) => {
              for (let n = 0; n < 14; n++)
                later(Math.max(0, flight - 140 - n * 35), () => {
                  const ground = n % 2 === 0
                  if (areaOn && !ground) return
                  const x = a.x0 + (Math.random() - 0.5) * a.h * (ground ? 1.3 : 0.6)
                  const y = ground ? a.y0 + (Math.random() - 0.3) * a.h * 0.12 : a.y0 - a.h * (0.15 + Math.random() * 0.45)
                  shoot(kind, { x: x - src.dir * a.h * 0.5, y: y - a.h * 2.4 }, { x, y }, 260, {
                    ...opt,
                    arc: 0,
                    onLand: B => {
                      emit(B.x, a.y0, { n: 3, tex: "smoke", color: 0xb8a68a, alpha: 0.5, size: 0.25, size1: 0.6, speed: 50, angle: -Math.PI / 2, spread: 2.4, life: 700 })
                      sparks(B.x, B.y, opt.color, 4, { speed: 160, up: 80, life: 300, size: 0.3 })
                      if (ground) decal("arrow", B.x, B.y, a.h * 0.4, { color: opt.color, dir: src.dir, dur: 2800 })
                    },
                  })
                })
            })
          })
        }
        if (act?.drain)
          for (let n = 0; n < 7; n++)
            later(at + 80 + n * 60, () => tgs.forEach(([a]) => shoot("orb", mid(a), mid(src), 420, { color, h: src.h * 0.6, arc: (Math.random() - 0.5) * 0.5 })))
        const tgt = tgs[0]?.[0]
        if (act?.lunge && tgt) {
          const reach = act.through ? tgt.x0 - src.x0 + src.dir * tgt.h * 0.55 : tgt.x0 - src.x0 - src.dir * (tgt.h + src.h) * 0.3
          tween(at * 0.45, p => (src.dash = reach * ease(p)), at * 0.55)
          tween(Math.max(200, act.dur - at - 80), p => (src.dash = reach * (1 - ease(p))), at + 80)
          src.cont.zIndex = 1e4
          later(act.dur, () => (src.cont.zIndex = src.y0))
        }
        later(at, () => {
          const shown = !!recipe?.main || areaOn
          if (recipe?.main && !areaOn) recipe.main({ src, all: tgs.map(([a]) => a), color: tcol })
          tgs.forEach(([a, tg]) => hit(a, tg, src, e, isSkill, shown))
          if (isSpear(src) && act?.shot == null) spearBlow(src, tgs.filter(([, tg]) => tg.dHP), isSkill ? tcol : SPEAR_COL, isSkill, name)
          if (isSkill)
            tgs.forEach(([a, tg]) => {
              if (!tg.dHP || (many && a.side === "p" && a !== units.p[0])) return
              const m = mid(a)
              rays(m.x, m.y, tcol, a.h * 1.1)
              emit(m.x, m.y, { n: 16, tex: "streak", color: [tcol, 0xffffff], size: 0.5, speed: 520, angle: src.dir > 0 ? 0 : Math.PI, spread: 2.2, gravity: 700, drag: 0.08, life: 380 })
              if (e.style === "smash") {
                emit(a.x0, a.y0, { n: 8, tex: "smoke", color: 0xb8a68a, alpha: 0.55, size: 0.5, size1: 1.3, speed: 120, angle: -Math.PI / 2, spread: 2.6, drag: 0.1, life: 900, flat: 0.3, jitter: a.h * 0.4 })
                decal("crack", a.x0, a.y0, a.h * 0.7)
              }
            })
          recipe?.hit?.({ src, tgs: tgs.filter(([, tg]) => tg.dHP), color: tcol, area: areaOn })
          if (isSkill && !many) {
            for (const u of [src, ...tgs.map(([a]) => a)]) if (u.act) u.act.t0 += 90
            punch = Math.max(punch, 0.7)
            shake = Math.max(shake, 0.6)
          }
        })
      }
    }

    let resumeAt = 0
    function waitShown() {
      clearTimeout(resumeAt)
      resumeAt = setTimeout(() => {
        if (!app || !host?.isConnected) return
        if (onScreen()) app.ticker.start()
        else waitShown()
      }, 400)
    }
    function frame() {
      if (!onScreen()) {
        app.ticker.stop()
        return waitShown()
      }
      try {
        frameBody()
      } catch (e) {
        console.warn("[战斗动画] frame", e)
      }
    }
    let many = false
    const QUALITY = [
      { cap: 3, fx: 1, glow: true, level: 0 },
      { cap: 2, fx: 1, glow: true, level: 1 },
      { cap: 1.5, fx: 0.5, glow: false, level: 3 },
      { cap: 1, fx: 0.33, glow: false, level: 4 },
    ]
    const perf = { check: 0, ...(QUALITY[cfg.quality] || QUALITY[0]) }
    function setQuality() {
      Object.assign(perf, QUALITY[cfg.quality] || QUALITY[0])
      if (glowLayer) glowLayer.filters = perf.glow ? [bloom] : null
      sharp()
    }
    function wantRes() {
      const scale = host?.clientWidth ? host.getBoundingClientRect().width / host.clientWidth : 1
      return Math.max(1, Math.min(perf.cap, (devicePixelRatio || 1) * (scale || 1)))
    }
    function sharp() {
      if (!app || !host?.clientWidth) return
      const want = wantRes()
      if (Math.abs(want - app.renderer.resolution) < 0.05) return
      app.renderer.resolution = want
      app.renderer.resize(host.clientWidth, host.clientHeight)
      layout()
    }
    function keepUp() {
      const at = performance.now()
      if (at - perf.check > 2000) (perf.check = at), sharp()
    }
    function warmUp() {
      try {
        const rt = P.RenderTexture.create({ width: 8, height: 8 })
        const c = new P.Container()
        const s = new P.Sprite(dot)
        s.width = s.height = 8
        c.addChild(s)
        const map = new P.Sprite(hazeTex)
        const fs = [bloom, new P.DisplacementFilter({ sprite: map, scale: 1 }), F.ZoomBlurFilter && new F.ZoomBlurFilter({ strength: 0.01 }), new F.ShockwaveFilter({ center: { x: 4, y: 4 } }), P.Filter.from({ resolution: "inherit", gl: { vertex: F.vertex, fragment: FRAG, name: "bfx-body" }, resources: { u: { uFlash: { value: 0, type: "f32" }, uColor: { value: new Float32Array([1, 1, 1]), type: "vec3<f32>" }, uDis: { value: 0, type: "f32" }, uSeed: { value: 0, type: "f32" } } } })].filter(Boolean)
        for (const f of fs) {
          c.filters = [f]
          app.renderer.render({ container: c, target: rt })
        }
        c.filters = null
        for (const f of fs) if (f !== bloom) f.destroy()
        c.destroy(GONE)
        map.destroy()
        rt.destroy(true)
      } catch (e) {
        console.warn("[战斗动画] warm up", e)
      }
    }
    function setFxAlpha() {
      if (!app) return
      for (const l of [glowLayer, shotLayer, lights, smokeLayer, decalLayer]) l.alpha = cfg.fxAlpha
    }
    function info() {
      if (!app || !host) return null
      const r = host.getBoundingClientRect()
      return { dpr: devicePixelRatio || 1, scale: host.clientWidth ? r.width / host.clientWidth : 1, res: app.renderer.resolution, cap: perf.cap, level: perf.level, canvas: [app.canvas.width, app.canvas.height], shown: [Math.round(r.width), Math.round(r.height)] }
    }
    function frameBody() {
      keepUp()
      many = crowd()
      if (stale) freshen()
      const k = performance.now() < slowUntil ? slowK : 1
      clock += Math.min(50, app.ticker.deltaMS) * k
      const t = now()
      dt = Math.min(0.05, app.ticker.deltaMS / 1000) * k
      for (let k = 0; k < tweens.length; k++) {
        const w = tweens[k]
        if (t < w.t0) continue
        const p = w.dur ? Math.min(1, (t - w.t0) / w.dur) : 1
        try {
          w.f(p)
        } catch (e) {
          console.warn("[战斗动画]", e)
          tweens.splice(k--, 1)
          continue
        }
        if (p >= 1) tweens.splice(k--, 1)
      }
      for (let k = 0; k < parts.length; k++) {
        const q = parts[k]
        const age = (t - q.t0) / q.life
        if (age >= 1) {
          q.s.destroy()
          parts.splice(k--, 1)
          continue
        }
        if (q.orb) {
          const o = q.orb
          o.ang += o.spin * dt
          o.y -= o.rise * dt
          const R = o.r * (1 + o.widen * age)
          q.s.position.set(o.cx + Math.cos(o.ang) * R, o.y + Math.sin(o.ang) * R * 0.3)
          q.vx = q.vy = q.g = 0
        }
        if (q.to) {
          const T = q.to()
          if (T) {
            q.vx += (T.x - q.s.x) * q.pull * dt
            q.vy += (T.y - q.s.y) * q.pull * dt
          }
        }
        if (q.drag) {
          const f = Math.pow(q.drag, dt)
          q.vx *= f
          q.vy *= f
        }
        q.vy += q.g * dt
        q.s.x += q.vx * dt
        q.s.y += q.vy * dt
        if (q.s1 != null) q.s.scale.set(lerp(q.s0, q.s1, age))
        if (q.c1 != null) q.s.tint = mixColor(q.c0, q.c1, age)
        if (q.spin) q.s.rotation += q.spin * dt
        if (q.stretch) {
          q.s.rotation = Math.atan2(q.vy, q.vx)
          q.s.scale.set(q.s0 * (1 + Math.hypot(q.vx, q.vy) * q.stretch), q.s0)
        }
        q.s.alpha = (q.a0 ?? 1) * (q.fadeIn && age < q.fadeIn ? age / q.fadeIn : 1) * (1 - age)
      }
      for (const side of ["p", "m"])
        for (const a of units[side]) {
          a.jig *= Math.pow(0.02, dt)
          if (a.jig < 0.01) a.jig = 0
          a.cont.x = a.x0 + (a.dash || 0)
          if (a.hudW < Infinity) a.hud.x = -(a.dash || 0)
          if (a.rig) {
            rigFrame(a, t)
            if (a.rig.arms.length) rigArms(a)
          } else if (a.flat) flatFrame(a, t)
          statusFrame(a, t)
          stunFrame(a, t)
          blindFrame(a, t)
        }
      trails(t)
      shake *= Math.pow(0.004, dt)
      punch *= Math.pow(0.01, dt)
      const W2 = app.screen.width
      const H = app.screen.height
      const fz = focus && t < focus.until ? focus.amt * Math.sin(Math.PI * Math.min(1, (t - focus.t0) / (focus.until - focus.t0))) : 0
      const z = cfg.camZoom ? 1 + 0.05 * punch + fz : 1
      const fx = fz ? focus.x : W2 / 2
      const fy = fz ? focus.y : H / 2
      world.scale.set(z)
      world.position.set(fx - fx * z + (Math.random() - 0.5) * 14 * shake * cfg.shakeK, fy - fy * z + (Math.random() - 0.5) * 10 * shake * cfg.shakeK)
      if (shock) {
        const age = (t - shock.t0) / 1000
        shock.f.time = age
        if (age > 0.9) {
          worldFx.delete(shock.f)
          setWorldFx()
          shock.f.destroy()
          shock = null
        }
      }
      dim *= Math.pow(0.05, dt)
      const d = Math.round(255 * (1 - dim * cfg.fxAlpha))
      bg.tint = (d << 16) | (d << 8) | Math.min(255, Math.round(d + 30 * dim))
    }

    const still = (side, i, name, ms) => units[side]?.[i] && (units[side][i].still = name ? [name, ms] : null)
    const stats = () => app && { fx: fxLayer.children.length, shots: shotLayer.children.length, parts: parts.length, text: textLayer.children.length, tweens: tweens.length, lost: !!app.renderer.gl?.isContextLost?.(), running: app.ticker.started, textures: app.renderer.texture?.managedTextures?.filter(Boolean).length, heapMB: Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576), units: units.p.length + units.m.length, unitLayer: unitsLayer.children.length }
    return { setFxAlpha, setQuality, info, open, close, sync, play, playLive, newBattle, liveOn, background, units: () => units, still, setArms, armsOn: () => armsOn, stats, view: () => ({ ...view }) }
  })()



  function panel(title, build) {
    document.querySelector(".bfx-dlg")?.remove()
    const wrap = document.createElement("div")
    wrap.className = "bfx-dlg"
    Object.assign(wrap.style, { position: "fixed", inset: "0", zIndex: "2147483000", background: "rgba(0,0,0,.45)", display: "flex", alignItems: "center", justifyContent: "center", font: "14px/1.5 sans-serif" })
    const box = document.createElement("div")
    Object.assign(box.style, { background: "#1d2440", color: "#e6ebff", border: "1px solid #4a5590", borderRadius: "10px", padding: "14px 16px", width: "min(320px, 86vw)", boxShadow: "0 6px 30px rgba(0,0,0,.6)" })
    const h = document.createElement("div")
    h.textContent = title
    Object.assign(h.style, { fontWeight: "700", marginBottom: "10px" })
    box.appendChild(h)
    const close = () => wrap.remove()
    wrap.addEventListener("click", e => e.target === wrap && close())
    build(box, close)
    wrap.appendChild(box)
    document.body.appendChild(wrap)
  }
  const dlgButton = (text, onClick, main) => {
    const b = document.createElement("button")
    b.textContent = text
    Object.assign(b.style, { padding: "6px 14px", borderRadius: "6px", border: "1px solid #4a5590", background: main ? "#3f5bd8" : "#2a3460", color: "#fff", font: "14px sans-serif", cursor: "pointer" })
    b.addEventListener("click", onClick)
    return b
  }
  function showInfo(title, text) {
    panel(title, (box, close) => {
      const t = document.createElement("div")
      t.textContent = text
      Object.assign(t.style, { whiteSpace: "pre-wrap", fontSize: "13px", marginBottom: "12px" })
      const row = document.createElement("div")
      Object.assign(row.style, { display: "flex", justifyContent: "flex-end" })
      row.appendChild(dlgButton(L("关闭", "Close"), close, true))
      box.append(t, row)
    })
  }
  function askNumber(title, value, min, max, step, fmtV, onSet) {
    panel(title, (box, close) => {
      const v = document.createElement("div")
      Object.assign(v.style, { textAlign: "center", fontSize: "20px", fontWeight: "700", margin: "4px 0 8px" })
      const r = document.createElement("input")
      Object.assign(r, { type: "range", min, max, step, value })
      Object.assign(r.style, { width: "100%" })
      const show = () => (v.textContent = fmtV(+r.value))
      r.addEventListener("input", show)
      show()
      const row = document.createElement("div")
      Object.assign(row.style, { display: "flex", justifyContent: "flex-end", gap: "8px", marginTop: "12px" })
      row.append(dlgButton(L("取消", "Cancel"), close), dlgButton(L("确定", "OK"), () => (close(), onSet(+r.value)), true))
      box.append(v, r, row)
    })
  }
  let menuIds = []
  const menuSoon = () => setTimeout(menu, 50)
  function menu() {
    menuIds.forEach(id => GM_unregisterMenuCommand?.(id))
    const toggle = (key, label, after) =>
      GM_registerMenuCommand(`${cfg[key] ? "✅" : "⬜"} ${label}`, () => {
        cfg[key] = !cfg[key]
        saveCfg()
        after?.()
        menuSoon()
      })
    menuIds = [
      GM_registerMenuCommand(L(`当前版本 v${GM_info?.script?.version || "?"}`, `Version ${GM_info?.script?.version || "?"}`), () => Assets.refresh(true)),
      toggle("enabled", L("战斗动画", "Battle animations"), () => Stage.ensureTab()),
      toggle("monGirl", L("怪物娘化（新版舞台；形象参考 LaoTY 的「娘化怪物换皮」）", "Monster girls (new stage; designs after LaoTY's 娘化怪物换皮)"), () => Arena.sync()),
      GM_registerMenuCommand(L(`战斗舞台：${cfg.stageEngine === "classic" ? "老版（整张立绘）" : "新版（骨骼动画）"}（点击切换）`, `Battle stage: ${cfg.stageEngine === "classic" ? "old (pose pictures)" : "new (rigged)"} (click to switch)`), () =>
        Live.setEngine(cfg.stageEngine === "classic" ? "rig" : "classic"),
      ),
      toggle("life", L("生活技能动画（小窗）", "Skilling animation window"), () => Life.ensure()),
      toggle("lifeTown", L("小窗：空闲 / 战斗时显示小镇", "Window: show the town when idle / fighting"), () => Life.ensure()),
      GM_registerMenuCommand(L(`技能特效透明度：${Math.round(cfg.fxAlpha * 100)}%（点击调整）`, `Skill effect opacity: ${Math.round(cfg.fxAlpha * 100)}% (click to change)`), () =>
        askNumber(L("技能特效的不透明度（100% = 原样，0% = 不显示）", "Skill effect opacity (100% = as is, 0% = hidden)"), Math.round(cfg.fxAlpha * 100), 0, 100, 5, v => v + "%", v => {
          cfg.fxAlpha = v / 100
          saveCfg()
          Arena.setFxAlpha()
          document.querySelectorAll(".bfx-stage canvas").forEach(c => (c.style.opacity = cfg.fxAlpha))
          menuSoon()
        }),
      ),
      GM_registerMenuCommand(L(`屏幕震动：${Math.round(cfg.shakeK * 100)}%（点击调整）`, `Screen shake: ${Math.round(cfg.shakeK * 100)}% (click to change)`), () =>
        askNumber(L("屏幕震动强度（100% = 原样，0% = 关闭）", "Screen shake (100% = as is, 0% = off)"), Math.round(cfg.shakeK * 100), 0, 200, 10, v => v + "%", v => {
          cfg.shakeK = v / 100
          saveCfg()
          menuSoon()
        }),
      ),
      toggle("camZoom", L("镜头拉近（技能聚焦 / 重击冲击 / 径向模糊）", "Camera zoom (skill focus / heavy-hit punch / radial blur)")),
      GM_registerMenuCommand(L(`动画大小：${cfg.scale}`, `Animation size: ${cfg.scale}`), () =>
        askNumber(L("动画大小倍率", "Animation size"), cfg.scale, 0.5, 2, 0.05, v => v.toFixed(2) + "×", v => {
          cfg.scale = Math.round(v * 100) / 100
          saveCfg()
          Stage.layout()
          menuSoon()
        }),
      ),
    ]
  }
  menu()
  Stage.start()
  setInterval(() => (GuildLive.ensure(), Live.ensure()), 1000)
  Assets.refresh(true)
  Assets.probe()

  const WANTED = /^(new_battle|battle_updated|new_guild_battle|guild_battle_updated|labyrinth_updated|init_character_data|profile_shared|items_updated|actions_updated|action_completed|new_guild_skilling|guild_skilling_updated|labyrinth_room_progress|guild_updated|guild_characters_updated|chat_message_received)$|party|buff|house/
  function onCharacterMessage(obj) {
    if (obj.type !== "action_completed") Looks.onMessage(obj)
    Life.onMessage(obj)
    if (obj.type === "action_completed") return
    const act = combatActionIn(obj)
    if (act) {
      where.zone = shortId(act.actionHrid)
      where.tier = act.difficultyTier || 0
      Stage.setBackground()
    }
  }
  onWsMessage = msg => {
    const type = (/"type":"([a-z_]+)"/.exec(msg.slice(0, 200)) || (msg.length < 20000 && /"type":"([a-z_]+)"/.exec(msg)) || [])[1]
    if (type && WANTED.test(type)) {
      setTimeout(() => {
        try {
          const obj = JSON.parse(msg)
          if (obj.type === "new_battle") onNewBattle(obj)
          else if (obj.type === "battle_updated") onBattleUpdated(obj)
          else if (obj.type === "new_guild_battle") onNewGuildBattle(obj)
          else if (obj.type === "guild_battle_updated") onBattleUpdated(obj, gunits, "guild")
          else if (obj.type === "labyrinth_updated") {
            where.labyrinth = !!obj.labyrinth?.isActive
            where.floor = obj.labyrinth?.currentFloor || 0
            Stage.setBackground()
            Life.onMessage(obj) // the skilling rooms are the window's
          }
          else onCharacterMessage(obj)
        } catch (e) {
        }
      }, 0)
    }
  }
  for (const msg of earlyWs.splice(0)) onWsMessage(msg)

})()
 } catch (e) { console.warn('[GM] 牛牛引擎隔离报错', e); }
    }
})();

