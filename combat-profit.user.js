// ==UserScript==
// @name         [银河奶牛]战斗利润预测
// @name:en      Milky Way Idle Combat Profit Predictor
// @namespace    http://tampermonkey.net/
// @version      1.2.0
// @updateURL    https://raw.githubusercontent.com/z8bc/mwi-plugins/main/combat-profit.user.js
// @downloadURL  https://raw.githubusercontent.com/z8bc/mwi-plugins/main/combat-profit.user.js
// @description  按当前装备/技能/消耗品自动模拟各战斗区域利润：区域列表与弹窗直接显示预计净利/小时（含±区间），利润总览排行，固定种子同装备结果不变，计算明细可展开核对，官方 UI 风，Safari/Addons 兼容
// @author       Muse
// @license      MIT
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://test.milkywayidlecn.com/*
// @icon         https://www.milkywayidle.com/favicon.svg
// @run-at       document-start
// ==/UserScript==

/*
 * 战斗公式移植/参考自 azhu949/MWICombatSimulator（MIT License，
 * https://github.com/azhu949/MWICombatSimulator ，fork 自
 * AmVoidGuy/MWICombatSimulatorTest，Copyright (c) 2024 AmVoidGuy）。
 * 本插件为独立重写的轻量蒙特卡洛模拟（单人、解析掉落期望），
 * 公式口径与模拟器一致：命中率 rating^1.4、暴击固定放大最大值、
 * 护甲/抗性百分比减伤、难度缩放、食物缺失量触发等。
 * 游戏数据来自官方 initClientData 与官方 marketplace.json。
 * 掉落收入按收购价扣 4% 税（金币免税），消耗按出售价。
 * v1.1.0：全中文界面；固定种子 PRNG（种子由装备/技能/消耗品+区域+难度派生，
 * 同装备每次结果完全一致）；多段模拟给出净利±标准差区间；计算明细可展开核对。
 */

var LZString=function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i}();"function"==typeof define&&define.amd?define(function(){return LZString}):"undefined"!=typeof module&&null!=module?module.exports=LZString:"undefined"!=typeof angular&&null!=angular&&angular.module("LZString",[]).factory("LZString",function(){return LZString});

(function () {
'use strict';
var VERSION = '1.2.0';
if (window.__mwiProfitInstalled) return;
window.__mwiProfitInstalled = true;

/* ============ 提前监听：document-start 缓存 + 页面注入 + 同环境兜底 ============ */
var earlyQueue = [];
var handleMessage = null;
var seenHash = {};
function feed(message) {
    try {
        if (typeof message !== 'string') return;
        if (message.indexOf('"new_battle"') <= -1 &&
            message.indexOf('"init_character_data"') <= -1) return;
        var h = 5381;
        for (var i = 0; i < message.length; i++) h = ((h << 5) + h + message.charCodeAt(i)) | 0;
        var now = Date.now();
        if (seenHash[h] && now - seenHash[h] < 3000) return;
        seenHash[h] = now;
        if (handleMessage) handleMessage(message);
        else { earlyQueue.push(message); if (earlyQueue.length > 10) earlyQueue.shift(); }
    } catch (e) {}
}
window.addEventListener('message', function (e) {
    try {
        if (e.origin && e.origin !== window.location.origin) return;
        var d = e.data;
        if (d && d.__mwiProfitBridge === 1 && typeof d.message === 'string') feed(d.message);
    } catch (err) {}
});
function pageHook() {
    try {
        if (window.__mwiProfitPageHook) return;
        window.__mwiProfitPageHook = true;
        var desc = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data');
        if (!desc || typeof desc.get !== 'function') return;
        var oriGet = desc.get;
        desc.get = function () {
            var socket = this.currentTarget;
            if (!(socket instanceof WebSocket)) return oriGet.call(this);
            var url = socket.url || '';
            if (url.indexOf('milkywayidle') <= -1) return oriGet.call(this);
            var message = oriGet.call(this);
            try { Object.defineProperty(this, 'data', { value: message }); } catch (e) {}
            try {
                if (typeof message === 'string' &&
                    (message.indexOf('"new_battle"') > -1 ||
                     message.indexOf('"init_character_data"') > -1)) {
                    window.postMessage({ __mwiProfitBridge: 1, message: message }, window.location.origin);
                }
            } catch (e) {}
            return message;
        };
        Object.defineProperty(MessageEvent.prototype, 'data', desc);
    } catch (e) {}
}
var injectTries = 0;
function injectPageHook() {
    try {
        if (window.__mwiProfitPageHook) return;
        var root = document.head || document.documentElement;
        if (!root) throw new Error('no root');
        var sc = document.createElement('script');
        sc.textContent = '(' + pageHook.toString() + ')();';
        root.appendChild(sc);
        sc.remove();
    } catch (e) {
        if (++injectTries < 20) setTimeout(injectPageHook, 250);
    }
}
injectPageHook();
try {
    var desc2 = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'data');
    if (desc2 && typeof desc2.get === 'function') {
        var oriGet2 = desc2.get;
        desc2.get = function () {
            var socket = this.currentTarget;
            if (!(socket instanceof WebSocket)) return oriGet2.call(this);
            var url = socket.url || '';
            if (url.indexOf('milkywayidle') <= -1) return oriGet2.call(this);
            var message = oriGet2.call(this);
            try { Object.defineProperty(this, 'data', { value: message }); } catch (e) {}
            feed(message);
            return message;
        };
        Object.defineProperty(MessageEvent.prototype, 'data', desc2);
    }
} catch (e) {}

/* ============ 状态 ============ */
var clientData = null;       // initClientData
var playerSnap = null;       // {name, combatDetails, abilities:[{abilityHrid,level}], consumables:[{itemHrid,count}], triggers}
var charData = null;         // init_character_data 原包
var market = null;           // {hrid:{a,b}} 或 {name:{ask,bid}}
var marketByName = false;
var zones = [];              // [{hrid,name,isDungeon,spawns,bossSpawns,battlesPerBoss,dropTable,essenceDropTable,rareDropTable,maxDifficulty}]
var simCache = {};           // key zoneHrid|tier -> result
var simTier = 0;
try { simTier = parseInt(localStorage.getItem('mwi_profit_tier') || '0', 10) || 0; } catch (e) {}
var status = { data: false, player: false, market: false, zones: 0 };

function pick(obj, names) {
    for (var i = 0; i < names.length; i++) {
        if (obj && obj[names[i]] !== undefined && obj[names[i]] !== null) return obj[names[i]];
    }
    return undefined;
}
function num(v, def) { return (typeof v === 'number' && isFinite(v)) ? v : (def || 0); }
function fmt(n) { // 官方 K/M/B 单位，不翻译
    if (!isFinite(n)) return '-';
    var a = Math.abs(n);
    function trim(x) { return x.replace(/\.0$/, ''); }
    if (a >= 1e12) return trim((n / 1e12).toFixed(2)) + 'T';
    if (a >= 1e9) return trim((n / 1e9).toFixed(2)) + 'B';
    if (a >= 1e6) return trim((n / 1e6).toFixed(2)) + 'M';
    if (a >= 1e3) return trim((n / 1e3).toFixed(1)) + 'K';
    return Math.round(n).toLocaleString();
}
/* ============ 汉化映射（clientData 英文名 -> 中文；已是中文则原样） ============ */
var ZONE_RULES = [
    ['smelly', '臭臭星球'], ['swamp', '沼泽星球'], ['aqua', '海洋星球'], ['ocean', '海洋星球'],
    ['jungle', '丛林星球'], ['gobo', '哥布林星球'], ['goblin', '哥布林星球'], ['eye', '眼球星球'],
    ['sorcerer', '巫师之塔'], ['wizard', '巫师之塔'], ['bear', '熊熊星球'], ['golem', '魔像洞穴'],
    ['twilight', '暮光之地'], ['infernal', '地狱深渊'], ['abyss', '地狱深渊'],
    ['chimerical', '奇幻洞穴'], ['sinister', '阴森马戏团'], ['enchanted', '秘法要塞'], ['pirate', '海盗基地']
];
function hasZh(str) { return /[\u4e00-\u9fff]/.test(String(str || '')); }
function zoneZhName(hrid, en) {
    if (hasZh(en)) return en;
    var k = (String(hrid || '') + ' ' + String(en || '')).toLowerCase();
    for (var i = 0; i < ZONE_RULES.length; i++) if (k.indexOf(ZONE_RULES[i][0]) > -1) return ZONE_RULES[i][1];
    return en || String(hrid || '').replace('/actions/combat/', '');
}
/* 物品中文名：子集借用 GM 插件 e2c 表（食物/饮料/茶/咖啡/代币/宝箱/钥匙/精华/卷轴等）+ 常见掉落 */
var ITEM_ZH = {"Abyssal Essence": "地狱精华", "Advanced Coffee Crate": "进阶咖啡箱", "Advanced Food Crate": "进阶食物箱", "Advanced Tea Crate": "进阶茶叶箱", "Alchemy Essence": "炼金精华", "Alchemy Tea": "炼金茶", "Amber": "琥珀", "Antenna": "触角", "Antlers": "鹿角", "Apple": "苹果", "Apple Gummy": "苹果软糖", "Apple Yogurt": "苹果酸奶", "Aqua Essence": "海洋精华", "Artisan Tea": "工匠茶", "Attack Coffee": "攻击咖啡", "Bark": "树皮", "Basic Coffee Crate": "基础咖啡箱", "Basic Food Crate": "基础食物箱", "Basic Tea Crate": "基础茶叶箱", "Beak": "喙", "Bear Essence": "熊熊精华", "Bear Fluff": "熊毛", "Berry": "浆果", "Bishop's Scroll": "主教卷轴", "Blackberry": "黑莓", "Blackberry Cake": "黑莓蛋糕", "Blackberry Donut": "黑莓甜甜圈", "Blessed Tea": "福气茶", "Blood": "血液", "Blue Guild Credit": "蓝色公会信用点", "Blue Key Fragment": "蓝色钥匙碎片", "Blueberry": "蓝莓", "Blueberry Cake": "蓝莓蛋糕", "Blueberry Donut": "蓝莓甜甜圈", "Bone": "骨头", "Brain": "大脑", "Brewing Essence": "冲泡精华", "Brewing Tea": "冲泡茶", "Brown Guild Credit": "棕色公会信用点", "Brown Key Fragment": "棕色钥匙碎片", "Burning Key Fragment": "燃烧钥匙碎片", "Butter": "黄油", "Carapace": "甲壳", "Catalytic Tea": "催化茶", "Channeling Coffee": "吟唱咖啡", "Cheese": "奶酪", "Cheesesmithing Essence": "奶酪锻造精华", "Cheesesmithing Tea": "奶酪锻造茶", "Chimerical Chest": "奇幻宝箱", "Chimerical Chest Key": "奇幻宝箱钥匙", "Chimerical Entry Key": "奇幻钥匙", "Chimerical Essence": "奇幻精华", "Chimerical Refinement Chest": "奇幻精炼宝箱", "Chimerical Token": "奇幻代币", "Chitin": "几丁质", "Chocolate": "巧克力", "Claw": "爪子", "Clay": "黏土", "Cocoa Bean": "可可豆", "Coffee Bean": "咖啡豆", "Coin": "金币", "Cooking Essence": "烹饪精华", "Cooking Tea": "烹饪茶", "Coral": "珊瑚", "Cowbell": "牛铃", "Crafting Essence": "制作精华", "Crafting Tea": "制作茶", "Cream": "奶油", "Critical Coffee": "暴击咖啡", "Crystal": "水晶", "Dark Key Fragment": "黑暗钥匙碎片", "Defense Coffee": "防御咖啡", "Donut": "甜甜圈", "Dragon Fruit": "火龙果", "Dragon Fruit Gummy": "火龙果软糖", "Dragon Fruit Yogurt": "火龙果酸奶", "Efficiency Tea": "效率茶", "Egg": "鸡蛋", "Enchanted Chest": "秘法宝箱", "Enchanted Chest Key": "秘法宝箱钥匙", "Enchanted Entry Key": "秘法钥匙", "Enchanted Essence": "秘法精华", "Enchanted Refinement Chest": "秘法精炼宝箱", "Enchanted Token": "秘法代币", "Enhancing Essence": "强化精华", "Enhancing Tea": "强化茶", "Expert Coffee Crate": "专家咖啡箱", "Expert Food Crate": "专家食物箱", "Expert Tea Crate": "专家茶叶箱", "Eye": "眼球", "Fang": "獠牙", "Feather": "羽毛", "Fin": "鱼鳍", "Flour": "面粉", "Flower": "花", "Foraging Essence": "采摘精华", "Foraging Tea": "采摘茶", "Fur": "毛皮", "Gathering Tea": "采集茶", "Gem": "宝石", "Gill": "鱼鳃", "Glass": "玻璃", "Gobo Essence": "哥布林精华", "Gold Guild Credit": "金色公会信用点", "Golem Essence": "魔像精华", "Goo": "黏液", "Gourmet Tea": "美食茶", "Green Guild Credit": "绿色公会信用点", "Green Key Fragment": "绿色钥匙碎片", "Guild Token": "公会代币", "Gummy": "软糖", "Gummy Bear": "软糖熊", "Heart": "心脏", "Herb": "草药", "Hide": "兽皮", "Honey": "蜂蜜", "Hoof": "蹄子", "Horn": "角", "Intelligence Coffee": "智力咖啡", "Jungle Essence": "丛林精华", "Labyrinth Essence": "迷宫精华", "Labyrinth Refinement Chest": "迷宫精炼宝箱", "Labyrinth Token": "迷宫代币", "Large Artisan's Crate": "大工匠匣", "Large Meteorite Cache": "大陨石舱", "Large Treasure Chest": "大宝箱", "Leaf": "叶子", "Leather": "皮革", "Leg": "腿", "Log": "原木", "Lucky Coffee": "幸运咖啡", "Magic Coffee": "魔法咖啡", "Mane": "鬃毛", "Marsberry": "火星莓", "Marsberry Cake": "火星莓蛋糕", "Marsberry Donut": "火星莓甜甜圈", "Medium Artisan's Crate": "中工匠匣", "Medium Meteorite Cache": "中陨石舱", "Medium Treasure Chest": "中宝箱", "Melee Coffee": "近战咖啡", "Membrane": "膜", "Milk": "牛奶", "Milking Essence": "挤奶精华", "Milking Tea": "挤奶茶", "Mooberry": "哞莓", "Mooberry Cake": "哞莓蛋糕", "Mooberry Donut": "哞莓甜甜圈", "Moonstone": "月亮石", "Moss": "苔藓", "Mushroom": "蘑菇", "Nectar": "花蜜", "Nut": "坚果", "Orange": "橙子", "Orange Gummy": "橙子软糖", "Orange Key Fragment": "橙色钥匙碎片", "Orange Yogurt": "橙子酸奶", "Peach": "桃子", "Peach Gummy": "桃子软糖", "Peach Yogurt": "桃子酸奶", "Pearl": "珍珠", "Pelt": "兽皮", "Pirate Chest": "海盗宝箱", "Pirate Chest Key": "海盗宝箱钥匙", "Pirate Entry Key": "海盗钥匙", "Pirate Essence": "海盗精华", "Pirate Refinement Chest": "海盗精炼宝箱", "Pirate Token": "海盗代币", "Plum": "李子", "Plum Gummy": "李子软糖", "Plum Yogurt": "李子酸奶", "Pollen": "花粉", "Processing Tea": "加工茶", "Purple Guild Credit": "紫色公会信用点", "Purple Key Fragment": "紫色钥匙碎片", "Purple's Gift": "小紫牛的礼物", "Ranged Coffee": "远程咖啡", "Red Guild Credit": "红色公会信用点", "Resin": "树脂", "Root": "根", "Sand": "沙子", "Sap": "树液", "Scale": "鳞片", "Seed": "种子", "Shell": "贝壳", "Silk": "丝绸", "Silver Guild Credit": "银色公会信用点", "Sinister Chest": "阴森宝箱", "Sinister Chest Key": "阴森宝箱钥匙", "Sinister Entry Key": "阴森钥匙", "Sinister Essence": "阴森精华", "Sinister Refinement Chest": "阴森精炼宝箱", "Sinister Token": "阴森代币", "Slime": "史莱姆凝胶", "Small Artisan's Crate": "小工匠匣", "Small Meteorite Cache": "小陨石舱", "Small Treasure Chest": "小宝箱", "Sorcerer Essence": "法师精华", "Soul Fragment": "灵魂碎片", "Spaceberry": "太空莓", "Spaceberry Cake": "太空莓蛋糕", "Spaceberry Donut": "太空莓甜甜圈", "Stamina Coffee": "耐力咖啡", "Star Fragment": "星光碎片", "Star Fruit": "杨桃", "Star Fruit Gummy": "杨桃软糖", "Star Fruit Yogurt": "杨桃酸奶", "Stinger": "毒刺", "Stone": "石头", "Stone Key Fragment": "石头钥匙碎片", "Strawberry": "草莓", "Strawberry Cake": "草莓蛋糕", "Strawberry Donut": "草莓甜甜圈", "Sugar": "糖", "Sunstone": "太阳石", "Super Alchemy Tea": "超级炼金茶", "Super Attack Coffee": "超级攻击咖啡", "Super Brewing Tea": "超级冲泡茶", "Super Cheesesmithing Tea": "超级奶酪锻造茶", "Super Cooking Tea": "超级烹饪茶", "Super Crafting Tea": "超级制作茶", "Super Defense Coffee": "超级防御咖啡", "Super Enhancing Tea": "超级强化茶", "Super Foraging Tea": "超级采摘茶", "Super Intelligence Coffee": "超级智力咖啡", "Super Magic Coffee": "超级魔法咖啡", "Super Melee Coffee": "超级近战咖啡", "Super Milking Tea": "超级挤奶茶", "Super Ranged Coffee": "超级远程咖啡", "Super Stamina Coffee": "超级耐力咖啡", "Super Tailoring Tea": "超级缝纫茶", "Super Woodcutting Tea": "超级伐木茶", "Swamp Essence": "沼泽精华", "Swiftness Coffee": "迅捷咖啡", "Tail": "尾巴", "Tailoring Essence": "缝纫精华", "Tailoring Tea": "缝纫茶", "Talon": "利爪", "Task Token": "任务代币", "Tea Leaf": "茶叶", "Thread": "线", "Tusk": "獠牙", "Twilight Essence": "暮光精华", "Ultra Alchemy Tea": "究极炼金茶", "Ultra Attack Coffee": "究极攻击咖啡", "Ultra Brewing Tea": "究极冲泡茶", "Ultra Cheesesmithing Tea": "究极奶酪锻造茶", "Ultra Cooking Tea": "究极烹饪茶", "Ultra Crafting Tea": "究极制作茶", "Ultra Defense Coffee": "究极防御咖啡", "Ultra Enhancing Tea": "究极强化茶", "Ultra Foraging Tea": "究极采摘茶", "Ultra Intelligence Coffee": "究极智力咖啡", "Ultra Magic Coffee": "究极魔法咖啡", "Ultra Melee Coffee": "究极近战咖啡", "Ultra Milking Tea": "究极挤奶茶", "Ultra Ranged Coffee": "究极远程咖啡", "Ultra Stamina Coffee": "究极耐力咖啡", "Ultra Tailoring Tea": "究极缝纫茶", "Ultra Woodcutting Tea": "究极伐木茶", "Venom": "毒液", "Vine": "藤蔓", "Wheat": "小麦", "White Guild Credit": "白色公会信用点", "White Key Fragment": "白色钥匙碎片", "Wing": "翅膀", "Wisdom Coffee": "经验咖啡", "Wisdom Tea": "经验茶", "Woodcutting Essence": "伐木精华", "Woodcutting Tea": "伐木茶", "Wool": "羊毛", "Yogurt": "酸奶"};
var MON_ZH = {
    fly: '苍蝇', jerry: '杰瑞', skunk: '臭鼬', porcupine: '豪猪', slime: '史莱姆',
    frog: '青蛙', snake: '蛇', swamp_bug: '沼泽虫', crocodile: '鳄鱼', shoebill: '鲸头鹳',
    snail: '蜗牛', crab: '螃蟹', seahorse: '海马', dolphin: '海豚', turtle: '海龟', betta: '斗鱼',
    mushroom: '蘑菇怪', fairy: '小精灵', centaur: '半人马', centaur_archer: '半人马弓箭手',
    treant: '树人', moon_butterfly: '月神之蝶', luna_moth: '月神之蝶', jungle_sprite: '丛林精灵',
    goblin_spear: '哥布林矛手', goblin_dagger: '哥布林刺客', goblin_mace: '哥布林锤手',
    goblin_archer: '哥布林弓手', goblin_mage: '哥布林法师', goblin_chief: '哥布林酋长', gobo_chief: '哥布林酋长',
    eye_single: '独眼怪', eye_double: '双眼怪', eye_multi: '多眼怪', beholder: '眼魔',
    wizard_novice: '巫师学徒', wizard_frost: '冰霜巫师', wizard_fire: '火焰巫师',
    wizard_arcane: '奥术巫师', wizard_archmage: '大法师',
    gummy_bear: '软糖熊', panda: '熊猫', black_bear: '黑熊', brown_bear: '棕熊',
    polar_bear: '北极熊', red_panda: '小熊猫', grizzly_bear: '灰熊',
    golem_magnet: '磁石魔像', golem_stalactite: '钟乳石魔像', golem_granite: '花岗岩魔像', golem_crystal: '水晶魔像',
    zombie: '僵尸', vampire: '吸血鬼', werewolf: '狼人', reaper: '死神',
    abyss_imp: '深渊小鬼', soul_hunter: '灵魂猎手', hell_warlock: '地狱术士', demon_lord: '恶魔领主',
    butterfly_cat: '蝴蝶猫', jackalope: '鹿角兔', camel_dodo: '骆驼渡渡鸟', manticore: '蝎狮', griffin: '狮鹫',
    circus_rabbit: '马戏团兔子', circus_bear: '马戏团熊', acrobat: '杂技演员', juggler: '杂耍艺人',
    magician: '魔术师', clown: '小丑',
    squire: '侍从', knight: '骑士', bishop: '主教', rook: '车', queen: '皇后', king: '国王',
    pirate_parrot: '海盗鹦鹉', hammerhead: '锤头鲨', pirate_archer: '海盗弓手',
    skeleton_captain: '骷髅船长', cat_captain: '猫船长', octopus: '章鱼'
};
function slugTitle(hrid) {
    return String(hrid || '').replace(/^\/[^/]+\//, '').replace(/_/g, ' ')
        .replace(/\b\w/g, function (c) { return c.toUpperCase(); });
}
function itemEnName(hrid) {
    var d = clientData && clientData.itemDetailMap && clientData.itemDetailMap[hrid];
    return (d && d.name) || slugTitle(hrid);
}
function itemName(hrid) {
    var en = itemEnName(hrid);
    if (hasZh(en)) return en;
    return ITEM_ZH[en] || ITEM_ZH[slugTitle(hrid)] || en;
}
function monsterName(hrid, en) {
    if (hasZh(en)) return en;
    var slug = String(hrid || '').replace('/monsters/', '');
    return MON_ZH[slug] || en || slugTitle(hrid);
}
function esc(str) {
    return String(str === undefined || str === null ? '' : str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function price(hrid, side) { // side 'a' bid / 'b' ask 语义：a=ask,b=bid（官方 json）
    if (hrid === '/items/coin') return 1;
    if (!market) return 0;
    var e = null;
    if (marketByName) e = market[itemEnName(hrid)] || market[String(hrid).replace('/items/', '').replace(/_/g, ' ')];
    else {
        var m = market[hrid];
        if (m) e = m['0'] || m[0] || m;
    }
    if (!e) return 0;
    var v = side === 'ask' ? (e.a !== undefined ? e.a : e.ask) : (e.b !== undefined ? e.b : e.bid);
    if (!v || v < 0) v = side === 'ask' ? (e.b !== undefined ? e.b : e.bid) : (e.a !== undefined ? e.a : e.ask);
    return v && v > 0 ? v : 0;
}

/* ============ 固定种子随机（mulberry32） ============
 * 种子 = 哈希(玩家等级+装备属性+技能+消耗品选择 + 区域 + 难度)。
 * 同装备/同区域/同难度每次打开结果完全一致；换装备、升级、换消耗品才变。
 * 模拟内部所有随机都走 rng，不再用 Math.random。 */
var rng = Math.random;
var LAST_ROLL = { hit: false, crit: false, dmg: 0 };
function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
        a |= 0; a = a + 0x6D2B79F5 | 0;
        var t = Math.imul(a ^ a >>> 15, 1 | a);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
}
function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
function playerSeedKey() {
    if (!playerSnap) return 'none';
    var cd = playerSnap.combatDetails || {}, st = cd.combatStats || {};
    var parts = [cd.staminaLevel, cd.intelligenceLevel, cd.attackLevel, cd.meleeLevel,
        cd.defenseLevel, cd.rangedLevel, cd.magicLevel].join(',');
    Object.keys(st).sort().forEach(function (k) {
        var v = st[k];
        parts += '|' + k + '=' + (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
    });
    parts += '|技能:' + (playerSnap.abilities || []).map(function (a) { return a.abilityHrid + '@' + a.level; }).sort().join(',');
    parts += '|消耗:' + (playerSnap.consumables || []).map(function (c) { return c.itemHrid; }).sort().join(',');
    return parts;
}
function zoneSeed(zone, tier) { return hashStr(playerSeedKey() + '#' + zone.hrid + '#' + tier); }
function seedText(seed) { return '#' + ('0000000' + (seed >>> 0).toString(16)).slice(-8); }

/* ============ 数据加载 ============ */
function loadClientData() {
    if (clientData) return true;
    try {
        var raw = localStorage.getItem('initClientData');
        if (!raw) return false;
        var json = (typeof LZString !== 'undefined') ? LZString.decompressFromUTF16(raw) : null;
        if (!json) return false;
        var obj = JSON.parse(json);
        if (!obj || obj.type !== 'init_client_data') return false;
        clientData = obj;
        status.data = true;
        buildZones();
        return true;
    } catch (e) { return false; }
}
function buildZones() {
    zones = [];
    var map = (clientData && clientData.actionDetailMap) || {};
    Object.keys(map).forEach(function (hrid) {
        if (hrid.indexOf('/actions/combat/') !== 0) return;
        var a = map[hrid];
        if (!a || !a.combatZoneInfo) return;
        var z = {
            hrid: hrid, name: zoneZhName(hrid, a.name), nameEn: a.name || '',
            isDungeon: !!a.combatZoneInfo.isDungeon,
            maxDifficulty: num(a.maxDifficulty, 5),
            dropTable: a.dropTable || [], essenceDropTable: a.essenceDropTable || [],
            rareDropTable: a.rareDropTable || [],
            spawns: [], bossSpawns: [], battlesPerBoss: 0,
            maxSpawnCount: 1, maxTotalStrength: 999
        };
        var fi = a.combatZoneInfo.fightInfo;
        if (fi && fi.randomSpawnInfo) {
            z.spawns = fi.randomSpawnInfo.spawns || [];
            z.maxSpawnCount = num(fi.randomSpawnInfo.maxSpawnCount, 1);
            z.maxTotalStrength = num(fi.randomSpawnInfo.maxTotalStrength, 999);
            z.bossSpawns = fi.bossSpawns || [];
            z.battlesPerBoss = num(fi.battlesPerBoss, 0);
        } else if (a.combatZoneInfo.dungeonInfo) {
            var di = a.combatZoneInfo.dungeonInfo;
            z.dungeon = di;
            // 地下城：fixedSpawnsMap 各波次怪物合并为生成池近似
            var pool = {};
            var fsm = di.fixedSpawnsMap || {};
            Object.keys(fsm).forEach(function (k) {
                (fsm[k] || []).forEach(function (s) {
                    if (s && s.combatMonsterHrid) pool[s.combatMonsterHrid] = { combatMonsterHrid: s.combatMonsterHrid, strength: num(s.strength, 1) };
                });
            });
            var rsm = di.randomSpawnInfoMap || {};
            Object.keys(rsm).forEach(function (k) {
                var r = rsm[k];
                if (r && r.spawns) r.spawns.forEach(function (s) {
                    if (s && s.combatMonsterHrid) pool[s.combatMonsterHrid] = { combatMonsterHrid: s.combatMonsterHrid, strength: num(s.strength, 1) };
                });
                if (r) { z.maxSpawnCount = Math.max(z.maxSpawnCount, num(r.maxSpawnCount, 1)); z.maxTotalStrength = Math.max(z.maxTotalStrength, num(r.maxTotalStrength, 999)); }
            });
            z.spawns = Object.keys(pool).map(function (k) { return pool[k]; });
            z.keyItemHrid = di.keyItemHrid;
            z.rewardDropTable = di.rewardDropTable || [];
            z.maxWaves = num(di.maxWaves, 0);
        }
        if (z.spawns.length) zones.push(z);
    });
    // 同名区域去重：标签/弹窗/面板必须指向同一个 zone 对象，否则数字对不上
    var seenName = {}, dedup = [];
    zones.forEach(function (z) {
        if (seenName[z.name]) return;
        seenName[z.name] = 1; dedup.push(z);
    });
    zones = dedup;
    status.zones = zones.length;
}
function loadMarket() {
    // 先用本地缓存（MWITools / 食用工具），再拉官方
    try {
        var m1 = JSON.parse(localStorage.getItem('MWITools_marketAPI_json') || 'null');
        if (m1 && m1.marketData) { market = m1.marketData; marketByName = false; status.market = true; }
    } catch (e) {}
    if (!market) {
        try {
            var m2 = JSON.parse(localStorage.getItem('Edible_Tools_marketAPI_json') || 'null');
            if (m2 && m2.market) { market = m2.market; marketByName = true; status.market = true; }
        } catch (e) {}
    }
    var host = location.hostname.indexOf('milkywayidlecn') > -1
        ? 'https://www.milkywayidlecn.com' : 'https://www.milkywayidle.com';
    fetch(host + '/game_data/marketplace.json').then(function (r) { return r.json(); }).then(function (d) {
        if (d && d.marketData) {
            market = d.marketData; marketByName = false; status.market = true;
            simCache = {};
            refreshLabels();
        }
    }).catch(function () {});
}



/* ============ 战斗单位构建（公式同 azhu949 模拟器，MIT） ============ */
var STYLES = ['stab', 'slash', 'smash', 'ranged', 'magic'];
function styleOf(stats) {
    var h = String((stats && stats.combatStyleHrid) || '');
    for (var i = 0; i < STYLES.length; i++) if (h.indexOf(STYLES[i]) > -1) return STYLES[i];
    return 'slash';
}
function buildUnit(cd, tierScale) {
    // cd: combatDetails（含等级与 combatStats）
    if (!cd) return null;
    var s = cd.combatStats || {};
    var lv = {
        stamina: num(cd.staminaLevel), intelligence: num(cd.intelligenceLevel),
        attack: num(cd.attackLevel), melee: num(cd.meleeLevel),
        defense: num(cd.defenseLevel), ranged: num(cd.rangedLevel), magic: num(cd.magicLevel)
    };
    if (tierScale) { // 怪物难度缩放
        var t = tierScale;
        var lm = 1 + 0.25 * t, dm = 1 + 0.15 * t, bonus = 20 * t;
        ['stamina', 'intelligence', 'attack', 'melee', 'ranged', 'magic'].forEach(function (k) {
            lv[k] = lm * (lv[k] + bonus);
        });
        lv.defense = dm * (lv.defense + bonus);
    }
    var u = {
        lv: lv, stats: s, style: styleOf(s),
        maxHP: Math.floor((10 * (10 + lv.stamina) + num(s.maxHitpoints)) * (1 + num(s.maxHitpointsRatio))),
        maxMP: Math.floor((10 * (10 + lv.intelligence) + num(s.maxManapoints)) * (1 + num(s.maxManapointsRatio))),
        acc: {}, maxDmg: {}, eva: {},
        armor: 0.2 * lv.defense + num(s.armor),
        waterRes: 0.2 * lv.defense + num(s.waterResistance),
        natureRes: 0.2 * lv.defense + num(s.natureResistance),
        fireRes: 0.2 * lv.defense + num(s.fireResistance),
        attackInterval: (num(s.attackInterval, 3e9) / 1e9) / (1 + lv.attack / 2000) / (1 + num(s.attackSpeed))
    };
    if (cd.maxHitpoints && !tierScale) u.maxHP = num(cd.maxHitpoints, u.maxHP);
    if (cd.maxManapoints && !tierScale) u.maxMP = num(cd.maxManapoints, u.maxMP);
    STYLES.forEach(function (st) {
        var dmgLv = st === 'ranged' ? lv.ranged : st === 'magic' ? lv.magic : lv.melee;
        u.acc[st] = (10 + lv.attack) * (1 + num(s[st + 'Accuracy']));
        u.maxDmg[st] = (10 + dmgLv) * (1 + num(s[st + 'Damage']));
        u.eva[st] = (10 + lv.defense) * (1 + num(s[st + 'Evasion']));
    });
    if (String(s.combatStyleHrid || '').indexOf('bulwark') > -1 || num(s.defensiveDamage)) {
        u.maxDmg.smash += (10 + lv.defense) * (1 + num(s.defensiveDamage)) * (String(s.combatStyleHrid || '').indexOf('bulwark') > -1 ? 1 : 0);
    }
    return u;
}
function hitChance(acc, eva) {
    var a = Math.pow(Math.max(acc, 0.01), 1.4), e = Math.pow(Math.max(eva, 0.01), 1.4);
    return a / (a + e);
}
function mitigate(dmg, resistance, penetration) {
    var pen = (resistance > 0 && penetration > 0) ? resistance / (1 + penetration) : resistance;
    var ratio = pen >= 0 ? 100 / (100 + pen) : (100 - pen) / 100;
    return Math.ceil(ratio * dmg);
}
function damageTypeOf(stats, effect) {
    var dt = String((effect && effect.damageType) || (stats && stats.damageType) || '');
    if (dt.indexOf('water') > -1) return 'water';
    if (dt.indexOf('nature') > -1) return 'nature';
    if (dt.indexOf('fire') > -1) return 'fire';
    return 'physical';
}
function rollDamage(src, tgt, effect, abilityLevel) {
    // 返回实际伤害（0=未命中）；effect 为 null 表示普攻
    var st = src.style;
    if (effect && effect.combatStyleHrid) {
        for (var i = 0; i < STYLES.length; i++) if (String(effect.combatStyleHrid).indexOf(STYLES[i]) > -1) st = STYLES[i];
    }
    var acc = src.acc[st] || src.acc[src.style];
    var bonusAcc = 0, dmgFlat = 0, dmgRatio = 1, armorRatio = 0;
    if (effect) {
        var l = Math.max(1, abilityLevel || 1) - 1;
        bonusAcc = num(effect.bonusAccuracyRatio) + l * num(effect.bonusAccuracyRatioLevelBonus);
        dmgFlat = num(effect.baseDamageFlat) + l * num(effect.baseDamageFlatLevelBonus);
        dmgRatio = num(effect.baseDamageRatio, 1) + l * num(effect.baseDamageRatioLevelBonus);
        armorRatio = num(effect.armorDamageRatio) + l * num(effect.armorDamageRatioLevelBonus);
    }
    acc *= (1 + bonusAcc);
    var hc = hitChance(acc, tgt.eva[st] !== undefined ? tgt.eva[st] : tgt.eva[tgt.style]);
    if (rng() > hc) { LAST_ROLL = { hit: false, crit: false, dmg: 0 }; return 0; }
    var dt = damageTypeOf(src.stats, effect);
    var amp = 1 + num(src.stats[dt + 'Amplify']);
    var armorFlat = armorRatio * src.armor;
    var minD = amp * (1 + dmgFlat + armorFlat);
    var maxD = amp * (dmgRatio * (src.maxDmg[st] || src.maxDmg[src.style]) + dmgFlat + armorFlat);
    var critChance = num(src.stats.criticalRate) + (st === 'ranged' ? 0.3 * hc : 0);
    var roll, isCrit = false;
    if (rng() < critChance) {
        isCrit = true;
        maxD *= (1 + num(src.stats.criticalDamage));
        roll = maxD;
    } else {
        roll = minD + rng() * Math.max(0, maxD - minD);
    }
    roll *= (1 + num(src.stats.taskDamage)) * (1 + num(tgt.stats.damageTaken));
    if (effect) roll *= (1 + num(src.stats.abilityDamage));
    else roll += roll * num(src.stats.autoAttackDamage);
    var res, pen;
    if (dt === 'water') { res = tgt.waterRes; pen = num(src.stats.waterPenetration); }
    else if (dt === 'nature') { res = tgt.natureRes; pen = num(src.stats.naturePenetration); }
    else if (dt === 'fire') { res = tgt.fireRes; pen = num(src.stats.firePenetration); }
    else { res = tgt.armor; pen = num(src.stats.armorPenetration); }
    var finalDmg = mitigate(roll, res, pen);
    LAST_ROLL = { hit: true, crit: isCrit, dmg: finalDmg };
    return finalDmg;
}

/* ============ 玩家快照 ============ */
function snapshotFromBattle(obj) {
    try {
        var p = obj.players && obj.players[0];
        if (!p || !p.combatDetails) return;
        playerSnap = {
            name: (p.character && p.character.name) || '',
            combatDetails: p.combatDetails,
            abilities: (p.combatAbilities || []).map(function (a) {
                return { abilityHrid: a.abilityHrid, level: num(a.level, 1) };
            }),
            consumables: (p.combatConsumables || []).map(function (c) {
                return { itemHrid: c.itemHrid, count: num(c.count) };
            })
        };
        playerSnap.fromBattle = true;
        status.player = true;
        simCache = {};
        refreshLabels();
    } catch (e) {}
}
function snapshotFromChar(obj) {
    // 无战斗快照时：由技能等级+已穿装备 combatStats 求和近似
    try {
        if (playerSnap && playerSnap.fromBattle) return;
        if (!clientData) return;
        var skills = {};
        (obj.characterSkills || []).forEach(function (s) { skills[s.skillHrid] = num(s.level); });
        var stats = {};
        var weaponStyle = null;
        (obj.characterItems || []).forEach(function (it) {
            var loc = String(it.itemLocationHrid || '');
            if (loc.indexOf('/item_locations/') !== 0 || /\/inventory$/.test(loc) || /_tool$/.test(loc)) return;
            var det = clientData.itemDetailMap && clientData.itemDetailMap[it.itemHrid];
            var ed = det && det.equipmentDetail;
            if (!ed || !ed.combatStats) return;
            var mult = 0;
            var table = clientData.enhancementLevelTotalBonusMultiplierTable || {};
            mult = num(table[it.enhancementLevel] !== undefined ? table[it.enhancementLevel] : table[String(it.enhancementLevel)]);
            Object.keys(ed.combatStats).forEach(function (k) {
                var v = ed.combatStats[k];
                if (typeof v === 'number') stats[k] = num(stats[k]) + v + mult * num(ed.combatEnhancementBonuses && ed.combatEnhancementBonuses[k]);
                else if (k === 'combatStyleHrids' && Array.isArray(v) && v[0]) weaponStyle = v[0];
                else if (k === 'damageType') stats.damageType = v;
            });
            if (ed.combatStats.attackInterval) stats.attackInterval = ed.combatStats.attackInterval;
        });
        if (weaponStyle) stats.combatStyleHrid = weaponStyle;
        var cd = {
            staminaLevel: skills['/skills/stamina'] || 1,
            intelligenceLevel: skills['/skills/intelligence'] || 1,
            attackLevel: skills['/skills/attack'] || 1,
            meleeLevel: skills['/skills/melee'] || 1,
            defenseLevel: skills['/skills/defense'] || 1,
            rangedLevel: skills['/skills/ranged'] || 1,
            magicLevel: skills['/skills/magic'] || 1,
            combatStats: stats
        };
        var abilities = [];
        (obj.characterAbilities || []).forEach(function (a) {
            if (a && a.abilityHrid && num(a.slotNumber, -1) >= 0) abilities.push({ abilityHrid: a.abilityHrid, level: num(a.level, 1) });
        });
        playerSnap = {
            name: (obj.character && obj.character.name) || '',
            combatDetails: cd, abilities: abilities,
            consumables: (obj.combatConsumables || []).map(function (c) { return { itemHrid: c.itemHrid, count: num(c.count) }; }),
            approx: true
        };
        status.player = true;
        simCache = {};
        refreshLabels();
    } catch (e) {}
}



/* ============ 掉落期望 ============ */
function dropEV(list, rateMult, qtyMult, collect) {
    var ev = 0, priced = true;
    (list || []).forEach(function (d) {
        if (!d || !d.itemHrid) return;
        var cnt = (num(d.minCount, 1) + num(d.maxCount, num(d.minCount, 1))) / 2;
        var expect = num(d.dropRate) * rateMult * cnt * qtyMult; // 期望件数 = 概率 x 平均数量
        var unit;
        if (d.itemHrid === '/items/coin') { unit = 1; }
        else {
            var pr = price(d.itemHrid, 'bid'); // 收购价
            if (!pr) priced = false;
            unit = pr * 0.96; // 扣 4% 税后单价
        }
        ev += unit * expect;
        if (collect) {
            var c = collect[d.itemHrid] || (collect[d.itemHrid] = { hrid: d.itemHrid, count: 0, value: 0, unit: unit });
            c.count += expect; c.value += unit * expect; c.unit = unit;
        }
    });
    return { ev: ev, priced: priced };
}

/* ============ 蒙特卡洛模拟（单人） ============ */
function monsterUnit(hrid, tier) {
    var m = clientData.combatMonsterDetailMap[hrid];
    if (!m) return null;
    var u = buildUnit(m.combatDetails, tier);
    if (!u) return null;
    u.hrid = hrid; u.name = monsterName(hrid, m.name);
    u.experience = (1 + 0.5 * tier) * (num(m.experience) + 5 * tier);
    u.dropTable = m.dropTable || [];
    u.rareDropTable = m.rareDropTable || [];
    u.abilities = (m.abilities || []).filter(function (a) {
        return num(a.minDifficultyTier) <= tier;
    }).map(function (a) { return { abilityHrid: a.abilityHrid, level: num(a.level, 1) }; });
    return u;
}
function abilityEffects(hrid) {
    var d = clientData.abilityDetailMap && clientData.abilityDetailMap[hrid];
    if (!d) return null;
    return d;
}
function pickDamageEffect(detail) {
    var effs = (detail && detail.abilityEffects) || [];
    for (var i = 0; i < effs.length; i++) {
        var e = effs[i];
        if (e && (num(e.baseDamageRatio) > 0 || num(e.baseDamageFlat) > 0) &&
            String(e.targetType || '').indexOf('enemy') > -1) return e;
    }
    for (var j = 0; j < effs.length; j++) {
        if (effs[j] && (num(effs[j].baseDamageRatio) > 0 || num(effs[j].baseDamageFlat) > 0)) return effs[j];
    }
    return null;
}
function sampleEncounter(zone) {
    var list = [], strength = 0;
    var guard = 0;
    while (list.length < zone.maxSpawnCount && guard++ < 50) {
        var s = zone.spawns[Math.floor(rng() * zone.spawns.length)];
        if (!s) break;
        var st = num(s.strength, 1);
        if (list.length && strength + st > zone.maxTotalStrength) break;
        list.push(s.combatMonsterHrid);
        strength += st;
        if (strength >= zone.maxTotalStrength) break;
    }
    return list.length ? list : [zone.spawns[0].combatMonsterHrid];
}

function simulate(zone, tier, simSeconds, seed) {
    if (!playerSnap || !clientData) return null;
    rng = mulberry32((seed || 0) >>> 0); // 固定种子：整段模拟可复现
    var player = buildUnit(playerSnap.combatDetails, 0);
    if (!player) return null;
    var ps = player.stats;
    var dropRateMult = 1 + num(ps.combatDropRate);
    var rareMult = 1 + num(ps.combatRareFind);
    var qtyMult = 1 + num(ps.combatDropQuantity);
    var xpMult = 1 + num(ps.combatExperience);

    // 玩家技能（只模拟伤害技能；治疗/增益以回复近似计入）
    var pAbilities = [];
    (playerSnap.abilities || []).forEach(function (a) {
        var d = abilityEffects(a.abilityHrid);
        if (!d || d.isSpecialAbility) return;
        var eff = pickDamageEffect(d);
        var healEff = null;
        (d.abilityEffects || []).forEach(function (e) {
            if (e && String(e.effectType || '').indexOf('heal') > -1) healEff = e;
        });
        if (!eff && !healEff) return;
        pAbilities.push({
            hrid: a.abilityHrid, level: a.level, eff: eff, healEff: healEff,
            manaCost: num(d.manaCost),
            cooldown: num(d.cooldownDuration) / 1e9 * (num(ps.abilityHaste) > 0 ? 100 / (100 + num(ps.abilityHaste)) : 1),
            cast: num(d.castDuration) / 1e9,
            nextReady: 0
        });
    });
    // 消耗品
    var consumables = [];
    (playerSnap.consumables || []).forEach(function (c) {
        var det = clientData.itemDetailMap && clientData.itemDetailMap[c.itemHrid];
        var cd = det && det.consumableDetail;
        if (!cd) return;
        var trig = (cd.defaultCombatTriggers || [])[0] || {};
        consumables.push({
            hrid: c.itemHrid, detail: cd,
            isDrink: num(cd.manapointRestore) > 0 && num(cd.hitpointRestore) <= 0,
            threshold: num(trig.value, 0),
            cooldown: num(cd.cooldownDuration) / 1e9,
            nextReady: 0, used: 0
        });
    });

    var t = 0, kills = 0, deaths = 0, encounters = 0, xp = 0, income = 0;
    var pAtk = 0, pHit = 0, pCrit = 0, pDmg = 0, combatTime = 0;
    var dropCollect = {}, killMonsters = {};
    var hp = player.maxHP, mp = player.maxMP;
    var battleCount = 0;
    var hpRegen = Math.floor(player.maxHP * num(ps.hpRegenPer10, 0.01));
    var mpRegen = Math.floor(player.maxMP * num(ps.mpRegenPer10, 0.01));
    var nextRegen = 10;
    var guard = 0;

    while (t < simSeconds && guard++ < 200000) {
        // 生成一波
        battleCount++;
        var isBoss = zone.battlesPerBoss > 0 && zone.bossSpawns.length && battleCount % zone.battlesPerBoss === 0;
        var hrids = isBoss
            ? zone.bossSpawns.map(function (b) { return b.combatMonsterHrid; }).filter(Boolean)
            : sampleEncounter(zone);
        var mons = [];
        hrids.forEach(function (h) {
            var mu = monsterUnit(h, tier);
            if (mu) {
                mu.hp = mu.maxHP; mu.mp = mu.maxMP;
                mu.nextAttack = mu.attackInterval * (0.5 + rng() * 0.5);
                mu.abilityState = (mu.abilities || []).map(function (a) {
                    var d = abilityEffects(a.abilityHrid);
                    return { a: a, d: d, eff: d ? pickDamageEffect(d) : null, nextReady: 5 + rng() * 5 };
                }).filter(function (x) { return x.eff; });
                mons.push(mu);
            }
        });
        if (!mons.length) break;
        encounters++;
        var encStart = t;
        var pNextAttack = player.attackInterval;
        var castUntil = 0;
        pAbilities.forEach(function (a) { a.nextReady = Math.max(a.nextReady, t + 1); });
        var dead = false;

        while (mons.some(function (m) { return m.hp > 0; }) && t < simSeconds && guard++ < 400000) {
            // 下一事件时间
            var nextT = Math.min(pNextAttack, nextRegen);
            mons.forEach(function (m) { if (m.hp > 0) nextT = Math.min(nextT, encStart + m.nextAttack); });
            pAbilities.forEach(function (a) { if (a.nextReady > t) nextT = Math.min(nextT, a.nextReady); });
            if (!isFinite(nextT) || nextT <= t) nextT = t + 0.1;
            t = nextT;

            if (t >= nextRegen) {
                hp = Math.min(player.maxHP, hp + hpRegen);
                mp = Math.min(player.maxMP, mp + mpRegen);
                nextRegen = t + 10;
            }
            // 消耗品触发（缺失量阈值）
            consumables.forEach(function (c) {
                if (t < c.nextReady) return;
                var cd = c.detail;
                var haste = c.isDrink ? num(ps.drinkConcentration) : num(ps.foodHaste);
                var fire = false;
                if (num(cd.hitpointRestore) > 0 && player.maxHP - hp >= Math.max(c.threshold, 1)) fire = true;
                if (num(cd.manapointRestore) > 0 && player.maxMP - mp >= Math.max(c.threshold, 1)) fire = true;
                if (!c.threshold && ((num(cd.hitpointRestore) > 0 && hp < player.maxHP * 0.6) ||
                    (num(cd.manapointRestore) > 0 && mp < player.maxMP * 0.4))) fire = true;
                if (fire) {
                    hp = Math.min(player.maxHP, hp + num(cd.hitpointRestore));
                    mp = Math.min(player.maxMP, mp + num(cd.manapointRestore));
                    c.used++;
                    c.nextReady = t + c.cooldown / (1 + haste);
                }
            });
            // 玩家技能
            var target = mons.filter(function (m) { return m.hp > 0; })[0];
            if (target && t >= castUntil) {
                for (var ai = 0; ai < pAbilities.length; ai++) {
                    var ab = pAbilities[ai];
                    if (t < ab.nextReady || mp < ab.manaCost) continue;
                    if (ab.healEff && !ab.eff && hp > player.maxHP * 0.7) continue;
                    mp -= ab.manaCost;
                    ab.nextReady = t + ab.cooldown;
                    castUntil = t + ab.cast / (1 + num(ps.castSpeed));
                    if (ab.eff) {
                        var sd = rollDamage(player, target, ab.eff, ab.level);
                        pAtk++; if (LAST_ROLL.hit) { pHit++; pDmg += sd; if (LAST_ROLL.crit) pCrit++; }
                        target.hp -= sd;
                        if (target.hp <= 0) { /* 击杀结算在波次后统一 */ }
                    }
                    if (ab.healEff) {
                        var heal = num(ab.healEff.baseDamageFlat) + num(ab.healEff.baseDamageRatio) * player.maxDmg.magic;
                        hp = Math.min(player.maxHP, hp + Math.max(0, heal) * (1 + num(ps.healingAmplify)));
                    }
                    break;
                }
            }
            // 玩家普攻
            target = mons.filter(function (m) { return m.hp > 0; })[0];
            if (target && t >= pNextAttack && t >= castUntil) {
                var dmg = rollDamage(player, target, null, 1);
                pAtk++; if (LAST_ROLL.hit) { pHit++; pDmg += dmg; if (LAST_ROLL.crit) pCrit++; }
                target.hp -= dmg;
                if (dmg > 0) {
                    hp = Math.min(player.maxHP, hp + Math.floor(num(ps.lifeSteal) * dmg));
                    mp = Math.min(player.maxMP, mp + Math.floor(num(ps.manaLeech) * dmg));
                }
                pNextAttack = t + player.attackInterval;
            }
            // 怪物行动
            for (var mi = 0; mi < mons.length; mi++) {
                var m = mons[mi];
                if (m.hp <= 0) continue;
                // 怪物技能
                m.abilityState.forEach(function (st) {
                    if (t - encStart >= st.nextReady && m.mp >= num(st.d.manaCost)) {
                        m.mp -= num(st.d.manaCost);
                        st.nextReady = (t - encStart) + num(st.d.cooldownDuration) / 1e9;
                        hp -= rollDamage(m, player, st.eff, st.a.level);
                    }
                });
                if (t - encStart >= m.nextAttack) {
                    hp -= rollDamage(m, player, null, 1);
                    m.nextAttack += m.attackInterval;
                }
                if (hp <= 0) break;
            }
            if (hp <= 0) { dead = true; break; }
        }
        // 波次结算
        combatTime += Math.max(0, t - encStart);
        mons.forEach(function (m) {
            if (m.hp <= 0) {
                kills++;
                killMonsters[m.name] = (killMonsters[m.name] || 0) + 1;
                xp += m.experience * xpMult;
                income += dropEV(m.dropTable, dropRateMult, qtyMult, dropCollect).ev;
                income += dropEV(m.rareDropTable, rareMult, qtyMult, dropCollect).ev;
            }
        });
        if (!dead) {
            income += dropEV(zone.dropTable, dropRateMult, qtyMult, dropCollect).ev;
            income += dropEV(zone.essenceDropTable, dropRateMult, qtyMult, dropCollect).ev;
            income += dropEV(zone.rareDropTable, rareMult, qtyMult, dropCollect).ev;
            t += 3; // 重生间隔
        } else {
            deaths++;
            t += 150; // 复活+赶路
            hp = player.maxHP; mp = player.maxMP;
        }
        if (t - encStart > 600 && !dead) { /* 打太久视为卡住，跳出 */ break; }
    }
    var hours = Math.max(t, 1) / 3600;
    var cost = 0, usedList = [];
    consumables.forEach(function (c) {
        var perHour = c.used / hours;
        var pr = price(c.hrid, 'ask');
        cost += perHour * pr;
        if (c.used > 0) usedList.push({ name: itemName(c.hrid), perHour: perHour, unitPrice: pr, costPerHour: perHour * pr });
    });
    var incomePerHour = income / hours;
    return {
        zone: zone, tier: tier,
        killsPerHour: kills / hours,
        xpPerHour: xp / hours,
        incomePerHour: incomePerHour,
        costPerHour: cost,
        netPerHour: incomePerHour - cost,
        deathsPerHour: deaths / hours,
        encountersPerHour: encounters / hours,
        winRate: encounters ? 1 - deaths / encounters : 1,
        usedList: usedList,
        simHours: hours,
        seed: (seed || 0) >>> 0,
        detail: {
            attacks: pAtk, hits: pHit, crits: pCrit,
            hitRate: pAtk ? pHit / pAtk : 0,
            critRate: pAtk ? pCrit / pAtk : 0,
            avgDmgPerHit: pHit ? pDmg / pHit : 0,
            avgKillSec: kills ? combatTime / kills : 0,
            avgEncSec: encounters ? combatTime / encounters : 0,
            drops: Object.keys(dropCollect).map(function (k) {
                var c = dropCollect[k];
                return { name: itemName(c.hrid), countPerHour: c.count / hours,
                    valuePerHour: c.value / hours, unitPrice: c.unit,
                    perKill: kills ? c.count / kills : 0 };
            }).sort(function (a, b) { return b.valuePerHour - a.valuePerHour; }),
            monsters: Object.keys(killMonsters).map(function (k) {
                return { name: k, killsPerHour: killMonsters[k] / hours,
                    share: kills ? killMonsters[k] / kills : 0 };
            }).sort(function (a, b) { return b.killsPerHour - a.killsPerHour; })
        }
    };
}
function simZone(zone, tier, quick) {
    var seed = zoneSeed(zone, tier);
    var key = zone.hrid + '|' + tier + '|' + seed; // 列表/面板/弹窗同一口径同一结果
    if (simCache[key]) return simCache[key];
    // 同一固定种子派生 N 段独立子种子，取均值 ± 标准差 = 利润区间；整组可复现
    var segs = 8, segSec = 900, runs = []; // 每区 120 分钟 x 8 段（实测约 8ms/区）
    for (var i = 0; i < segs; i++) {
        var r = simulate(zone, tier, segSec, (seed + Math.imul(i + 1, 0x9E3779B9)) >>> 0);
        if (r) runs.push(r);
    }
    if (!runs.length) return null;
    function mean(f) { return runs.reduce(function (a, r) { return a + f(r); }, 0) / runs.length; }
    function std(f) {
        var m = mean(f);
        return Math.sqrt(runs.reduce(function (a, r) { var d = f(r) - m; return a + d * d; }, 0) / runs.length);
    }
    var usedMap = {}, dropMap = {}, monMap = {};
    runs.forEach(function (r) {
        r.usedList.forEach(function (u) {
            var e = usedMap[u.name] || (usedMap[u.name] = { name: u.name, perHour: 0, unitPrice: u.unitPrice, costPerHour: 0 });
            e.perHour += u.perHour / runs.length; e.costPerHour += u.costPerHour / runs.length;
        });
        r.detail.drops.forEach(function (d) {
            var e = dropMap[d.name] || (dropMap[d.name] = { name: d.name, countPerHour: 0, valuePerHour: 0, unitPrice: d.unitPrice, perKill: 0 });
            e.countPerHour += d.countPerHour / runs.length; e.valuePerHour += d.valuePerHour / runs.length;
            e.perKill += d.perKill / runs.length;
        });
        r.detail.monsters.forEach(function (m) {
            var e = monMap[m.name] || (monMap[m.name] = { name: m.name, killsPerHour: 0, share: 0 });
            e.killsPerHour += m.killsPerHour / runs.length; e.share += m.share / runs.length;
        });
    });
    var out = {
        zone: zone, tier: tier, seed: seed, segments: runs.length,
        simMinutes: Math.round(segs * segSec / 60),
        killsPerHour: mean(function (r) { return r.killsPerHour; }),
        xpPerHour: mean(function (r) { return r.xpPerHour; }),
        incomePerHour: mean(function (r) { return r.incomePerHour; }),
        costPerHour: mean(function (r) { return r.costPerHour; }),
        netPerHour: mean(function (r) { return r.netPerHour; }),
        netStd: std(function (r) { return r.netPerHour; }),
        incomeStd: std(function (r) { return r.incomePerHour; }),
        costStd: std(function (r) { return r.costPerHour; }),
        deathsPerHour: mean(function (r) { return r.deathsPerHour; }),
        encountersPerHour: mean(function (r) { return r.encountersPerHour; }),
        winRate: mean(function (r) { return r.winRate; }),
        usedList: Object.keys(usedMap).map(function (k) { return usedMap[k]; })
            .sort(function (a, b) { return b.costPerHour - a.costPerHour; }),
        detail: {
            attacks: mean(function (r) { return r.detail.attacks; }),
            hits: mean(function (r) { return r.detail.hits; }),
            crits: mean(function (r) { return r.detail.crits; }),
            hitRate: mean(function (r) { return r.detail.hitRate; }),
            critRate: mean(function (r) { return r.detail.critRate; }),
            avgDmgPerHit: mean(function (r) { return r.detail.avgDmgPerHit; }),
            avgKillSec: mean(function (r) { return r.detail.avgKillSec; }),
            avgEncSec: mean(function (r) { return r.detail.avgEncSec; }),
            drops: Object.keys(dropMap).map(function (k) { return dropMap[k]; })
                .sort(function (a, b) { return b.valuePerHour - a.valuePerHour; }),
            monsters: Object.keys(monMap).map(function (k) { return monMap[k]; })
                .sort(function (a, b) { return b.killsPerHour - a.killsPerHour; })
        }
    };
    simCache[key] = out;
    return out;
}
function detailHtml(r) {
    var d = r.detail, h = '';
    h += '<div>命中率 <b>' + (d.hitRate * 100).toFixed(1) + '%</b>（每段出手约 ' + Math.round(d.attacks)
        + ' 次，暴击率 ' + (d.critRate * 100).toFixed(1) + '%）· 平均伤害（命中时）<b>' + fmt(d.avgDmgPerHit) + '</b></div>';
    h += '<div>平均击杀用时 <b>' + d.avgKillSec.toFixed(1) + ' 秒/只</b> · 场均用时 ' + d.avgEncSec.toFixed(1)
        + ' 秒 · 击杀 ' + Math.round(r.killsPerHour) + '/时</div>';
    if (d.monsters.length) {
        h += '<div>怪物构成：' + d.monsters.slice(0, 8).map(function (m) {
            return esc(m.name) + ' ' + (m.share * 100).toFixed(0) + '%';
        }).join('、') + '</div>';
    }
    h += '<div style="margin-top:4px"><b>掉落期望逐项</b>（期望件数/时 × 单价 = 期望/时；单价为收购价扣税 4% 后，金币免税）</div>';
    if (d.drops.length) {
        h += '<table class="mp-det"><tr><th>物品</th><th>每杀期望</th><th>件/时</th><th>单价</th><th>期望/时</th></tr>';
        d.drops.slice(0, 12).forEach(function (x) {
            h += '<tr><td>' + esc(x.name) + '</td><td>' + x.perKill.toFixed(3) + '</td><td>'
                + x.countPerHour.toFixed(1) + '</td><td>' + fmt(x.unitPrice) + '</td><td>' + fmt(x.valuePerHour) + '</td></tr>';
        });
        h += '</table>';
        if (d.drops.length > 12) h += '<div class="mp-sub">其余 ' + (d.drops.length - 12) + ' 项价值较小，已计入收入但未列出。</div>';
    } else h += '<div>无掉落收入。</div>';
    h += '<div style="margin-top:4px"><b>消耗逐项</b>（用量/时 × 出售价 = 成本/时）</div>';
    if (r.usedList.length) {
        h += '<table class="mp-det"><tr><th>消耗品</th><th>用量/时</th><th>出售价</th><th>成本/时</th></tr>';
        r.usedList.forEach(function (u) {
            h += '<tr><td>' + esc(u.name) + '</td><td>' + u.perHour.toFixed(1) + '</td><td>'
                + fmt(u.unitPrice) + '</td><td>' + fmt(u.costPerHour) + '</td></tr>';
        });
        h += '</table>';
    } else h += '<div>无消耗。</div>';
    h += '<div class="mp-sub">掉落按期望值计入（概率 × 数量 × 市价），不是逐件随机掉落，所以收入较平滑；'
        + '±区间来自 ' + r.segments + ' 段战斗过程的波动（标准差）。</div>';
    return h;
}



/* ============ UI（官方风格） ============ */
var CSS = ''
+ '#mwi-profit-panel{position:fixed;left:50%;top:8%;transform:translateX(-50%);z-index:99999;width:92vw;max-width:420px;max-height:82vh;overflow:auto;background:rgba(22,27,52,.98);border:1px solid rgba(130,150,255,.35);border-radius:8px;color:#e8ecff;font-size:12px;padding:8px 10px;box-shadow:0 8px 30px rgba(0,0,0,.5);display:none}'
+ '#mwi-profit-panel h3{font-size:14px;margin:0 0 6px;color:#fff}'
+ '#mwi-profit-panel .mp-sub{color:#93a0d8;font-size:11px;margin:4px 0}'
+ '#mwi-profit-panel table{width:100%;border-collapse:collapse}'
+ '#mwi-profit-panel td,#mwi-profit-panel th{padding:4px 3px;border-bottom:1px solid rgba(130,150,255,.15);text-align:right;white-space:nowrap}'
+ '#mwi-profit-panel td:first-child,#mwi-profit-panel th:first-child{text-align:left}'
+ '#mwi-profit-panel .mp-pos{color:#ff8fa3}#mwi-profit-panel .mp-neg{color:#8fe8c0}'
+ '#mwi-profit-panel select,#mwi-profit-panel button{background:#232c58;color:#e8ecff;border:1px solid rgba(130,150,255,.4);border-radius:5px;padding:3px 8px;font-size:12px}'
+ '.mwi-profit-label{display:inline-block;margin-left:6px;padding:0 6px;border-radius:8px;background:rgba(59,91,219,.85);color:#fff;font-size:11px;line-height:18px;white-space:nowrap;vertical-align:middle}'
+ '.mwi-profit-label.mp-neg{background:rgba(90,100,140,.85)}'
+ '.mwi-profit-detail{margin:6px 0;padding:6px 8px;background:rgba(35,44,88,.9);border:1px solid rgba(130,150,255,.35);border-radius:6px;color:#e8ecff;font-size:12px;line-height:1.5;text-align:left;box-sizing:border-box;max-width:100%}'
+ '.mwi-profit-detail b{color:#fff}'
+ '.mwi-profit-detail .mp-sub{color:#93a0d8;font-size:10.5px}'
+ '.mp-det{width:100%;border-collapse:collapse;font-size:11.5px;margin:2px 0}'
+ '.mp-det td,.mp-det th{padding:2px 3px;border-bottom:1px solid rgba(130,150,255,.15);text-align:right;white-space:nowrap}'
+ '.mp-det td:first-child,.mp-det th:first-child{text-align:left}'
+ '.mp-detwrap summary{cursor:pointer;color:#aebfff;margin-top:4px}'
+ '#mwi-profit-panel .mp-row{cursor:pointer}'
+ '#mwi-profit-fallback{position:fixed;right:10px;bottom:86px;z-index:99998;background:rgba(22,27,52,.95);color:#e8ecff;border:1px solid rgba(130,150,255,.4);border-radius:16px;padding:6px 12px;font-size:12.5px;display:none;cursor:pointer}';
function ensureStyle() {
    if (document.getElementById('mwi-profit-style')) return;
    var st = document.createElement('style');
    st.id = 'mwi-profit-style';
    st.textContent = CSS;
    (document.head || document.documentElement).appendChild(st);
}
function statusLine() {
    return '数据' + (status.data ? '✓' : '✗') + ' 玩家' + (status.player ? '✓' : '✗')
        + (playerSnap && playerSnap.approx ? '(近似)' : '')
        + ' 市场' + (status.market ? '✓' : '✗') + ' 区域' + status.zones;
}
function tierSelectHtml() {
    var h = '<select id="mwi-profit-tier">';
    for (var i = 0; i <= 5; i++) h += '<option value="' + i + '"' + (i === simTier ? ' selected' : '') + '>难度' + i + '</option>';
    return h + '</select>';
}
function renderPanel() {
    ensureStyle();
    var panel = document.getElementById('mwi-profit-panel');
    if (!panel) {
        panel = document.createElement('div');
        panel.id = 'mwi-profit-panel';
        document.body.appendChild(panel);
    }
    var html = '<h3>战斗利润预测 <span style="float:right;cursor:pointer" id="mwi-profit-close">✕</span></h3>'
        + '<div class="mp-sub">' + statusLine() + ' · 按当前装备/技能/消耗品模拟 · 掉落按收购价扣税4% · 消耗按出售价 · 固定种子（同装备结果不变）</div>'
        + '<div style="margin:6px 0">难度 ' + tierSelectHtml()
        + ' <button id="mwi-profit-refresh">重新模拟</button></div>';
    if (!status.player) {
        html += '<div class="mp-sub">还没抓到玩家数据：刷新游戏页，进一次战斗后自动获取装备/技能。</div>';
    } else if (!zones.length) {
        html += '<div class="mp-sub">还没读到区域数据，等游戏加载完再点。</div>';
    } else {
        var rows = zones.map(function (z) { return simZone(z, Math.min(simTier, z.maxDifficulty), true); })
            .filter(Boolean)
            .sort(function (a, b) { return b.netPerHour - a.netPerHour; });
        html += '<table><tr><th>区域</th><th>净利/时</th><th>收入/时</th><th>消耗/时</th><th>经验/时</th><th>击杀/时</th><th>死亡/时</th></tr>';
        rows.forEach(function (r) {
            html += '<tr class="mp-row" data-zone="' + r.zone.hrid + '" title="点开看计算明细"><td>' + esc(r.zone.name) + (r.zone.isDungeon ? '（副本）' : '') + '</td>'
                + '<td class="' + (r.netPerHour >= 0 ? 'mp-pos' : 'mp-neg') + '">' + fmt(r.netPerHour)
                + '<div class="mp-sub">±' + fmt(r.netStd) + '</div></td>'
                + '<td>' + fmt(r.incomePerHour) + '</td><td>' + fmt(r.costPerHour) + '</td>'
                + '<td>' + fmt(r.xpPerHour) + '</td><td>' + Math.round(r.killsPerHour) + '</td>'
                + '<td>' + r.deathsPerHour.toFixed(2) + '</td></tr>';
        });
        var r0 = rows[0];
        html += '</table><div id="mwi-profit-panel-detail"></div>'
            + '<div class="mp-sub">模拟时长：每区 ' + (r0 ? r0.simMinutes : 30) + ' 分钟（' + (r0 ? r0.segments : 5)
            + ' 段）· 固定种子：同装备/同区域每次结果完全一致，换装备、升级或换消耗品才变；'
            + '± 为各段净利的标准差（波动区间）。点任意一行看该区计算明细。</div>';
    }
    panel.innerHTML = html;
    panel.style.display = 'block';
    var close = document.getElementById('mwi-profit-close');
    if (close) close.onclick = function () { panel.style.display = 'none'; };
    var sel = document.getElementById('mwi-profit-tier');
    if (sel) sel.onchange = function () {
        simTier = parseInt(sel.value, 10) || 0;
        try { localStorage.setItem('mwi_profit_tier', String(simTier)); } catch (e) {}
        renderPanel(); refreshLabels();
    };
    var ref = document.getElementById('mwi-profit-refresh');
    if (ref) ref.onclick = function () { simCache = {}; renderPanel(); refreshLabels(); };
    var rowEls = panel.querySelectorAll('.mp-row');
    for (var ri = 0; ri < rowEls.length; ri++) {
        rowEls[ri].onclick = function () {
            var z = null;
            for (var zi = 0; zi < zones.length; zi++) if (zones[zi].hrid === this.getAttribute('data-zone')) z = zones[zi];
            var box = document.getElementById('mwi-profit-panel-detail');
            if (!z || !box) return;
            var full = simZone(z, Math.min(simTier, z.maxDifficulty), false);
            if (!full) return;
            box.innerHTML = '<div style="margin:8px 0;padding:8px;background:rgba(35,44,88,.9);border-radius:6px">'
                + '<b>' + esc(z.name) + '（难度' + full.tier + '）计算明细</b><br>'
                + '净利 <b>' + fmt(full.netPerHour) + ' ± ' + fmt(full.netStd) + '/时</b> · 收入 ' + fmt(full.incomePerHour)
                + '/时 · 消耗 ' + fmt(full.costPerHour) + '/时<br>'
                + '模拟时长 ' + full.simMinutes + ' 分钟（' + full.segments + ' 段）· 固定种子 ' + seedText(full.seed)
                + ' · 同装备每次一致<br>' + detailHtml(full) + '</div>';
            box.scrollIntoView({ block: 'nearest' });
        };
    }
}

/* ---- 利润 tab：钉在交战 tab 行，升级之后 ---- */
function findTabRow() {
    var tabs = document.querySelectorAll('button.MuiTab-root');
    var anchor = null, official = 0;
    for (var i = 0; i < tabs.length; i++) {
        var t = (tabs[i].textContent || '').trim();
        if (t.indexOf('交战') === 0 && t.length <= 12) anchor = tabs[i];
        if (t === '战斗区域' || t === '寻找队伍' || t === '我的队伍') official++;
    }
    if (anchor && official >= 1) return anchor;
    return null;
}
function ensureTab() {
    if (!document.body) return;
    ensureStyle();
    var anchor = findTabRow();
    var tab = document.getElementById('mwi-profit-tab');
    var fb = document.getElementById('mwi-profit-fallback');
    if (!fb) {
        fb = document.createElement('div');
        fb.id = 'mwi-profit-fallback';
        fb.textContent = '利润';
        fb.onclick = renderPanel;
        document.body.appendChild(fb);
    }
    if (!anchor || !anchor.parentNode) {
        if (tab) tab.style.display = 'none';
        fb.style.display = 'block';
        return;
    }
    fb.style.display = 'none';
    if (!tab) {
        tab = document.createElement('button');
        tab.id = 'mwi-profit-tab';
        tab.textContent = '利润';
        tab.onclick = function (e) { e.stopPropagation(); renderPanel(); };
    }
    // 克隆官方 tab 样式（底色取未选中同排）
    var colorSrc = anchor;
    var sibs = anchor.parentNode.children;
    for (var i = 0; i < sibs.length; i++) {
        var st = (sibs[i].textContent || '').trim();
        if (sibs[i] !== anchor && !(sibs[i].classList && sibs[i].classList.contains('Mui-selected'))
            && (st === '战斗区域' || st === '寻找队伍' || st === '我的队伍')) { colorSrc = sibs[i]; break; }
    }
    tab.className = String(anchor.className || '').split(' ').filter(function (c) {
        return c && c !== 'Mui-selected';
    }).join(' ');
    var cs = getComputedStyle(anchor), cc = getComputedStyle(colorSrc);
    var props = {
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: cs.height, minHeight: cs.minHeight, padding: cs.padding, margin: cs.margin,
        fontSize: cs.fontSize, fontFamily: cs.fontFamily, fontWeight: cs.fontWeight,
        lineHeight: cs.lineHeight, borderRadius: cs.borderRadius, border: cc.border,
        backgroundColor: cc.backgroundColor, backgroundImage: cc.backgroundImage,
        color: cc.color, cursor: 'pointer', whiteSpace: 'nowrap', boxSizing: cs.boxSizing,
        flexShrink: '0', userSelect: 'none', webkitUserSelect: 'none'
    };
    Object.keys(props).forEach(function (k) { tab.style[k] = props[k]; });
    // 插入位置：升级 tab 之后；没有升级则出警/分赃之后；再没有则交战之后
    var after = null;
    var all = anchor.parentNode.querySelectorAll('*');
    ['升级', '出警', '分赃'].forEach(function (name) {
        if (after) return;
        for (var j = 0; j < all.length; j++) {
            if ((all[j].textContent || '').trim() === name && all[j].id !== 'mwi-profit-tab') { after = all[j]; break; }
        }
    });
    after = after || anchor;
    if (tab.parentNode !== anchor.parentNode || tab.previousElementSibling !== after) {
        // after 可能在 display:contents 容器里，插到其容器之后仍在同一 tab 行
        var refNode = after;
        while (refNode.parentNode && refNode.parentNode !== anchor.parentNode) refNode = refNode.parentNode;
        anchor.parentNode.insertBefore(tab, refNode.nextSibling);
    }
    tab.style.display = 'flex';
}

/* ---- 区域列表利润标签 + 弹窗明细 ---- */
function zoneByName(name) {
    for (var i = 0; i < zones.length; i++)
        if (zones[i].name === name || zones[i].nameEn === name || zones[i].hrid === name) return zones[i];
    return null;
}
function labelText(r) {
    return '净利 ' + fmt(r.netPerHour) + '/时';
}
function refreshLabels() {
    if (!document.body || !status.player || !zones.length) return;
    ensureStyle();
    try { labelZoneList(); } catch (e) {}
    try { labelModal(); } catch (e) {}
}
function labelZoneList() {
    // 找文本恰为区域名的叶子元素（列表项/卡片标题），在其后加标签
    var zoneNames = {};
    zones.forEach(function (z) { zoneNames[z.name] = z; if (z.nameEn) zoneNames[z.nameEn] = z; });
    var els = document.querySelectorAll('div,span,button');
    var done = 0;
    for (var i = 0; i < els.length && done < 40; i++) {
        var el = els[i];
        if (el.children.length > 0) continue;
        var t = (el.textContent || '').trim().replace(/^\d+\.\s*/, '');
        var zone = zoneNames[t];
        if (!zone) continue;
        var r0 = el.getBoundingClientRect();
        if (!r0.width || !r0.height) continue;
        var parent = el.parentNode;
        if (!parent) continue;
        var olds = parent.querySelectorAll(':scope > .mwi-profit-label');
        for (var oi = 0; oi < olds.length; oi++)
            if (olds[oi].getAttribute('data-zone') !== zone.hrid) olds[oi].remove();
        var exist = parent.querySelector(':scope > .mwi-profit-label[data-zone="' + zone.hrid + '"]');
        var r = simZone(zone, Math.min(simTier, zone.maxDifficulty), true);
        if (!r) continue;
        if (!exist) {
            exist = document.createElement('span');
            exist.className = 'mwi-profit-label';
            exist.setAttribute('data-zone', zone.hrid);
            parent.appendChild(exist);
        }
        exist.textContent = labelText(r);
        exist.classList.toggle('mp-neg', r.netPerHour < 0);
        done++;
    }
}
var lastModalSeen = 0;
function removeDetailBoxes(except) {
    var boxes = document.querySelectorAll('.mwi-profit-detail, #mwi-profit-detail');
    for (var i = 0; i < boxes.length; i++)
        if (boxes[i] !== except) boxes[i].remove();
}
function labelModal() {
    // 区域弹窗：含 BOSS + (旅行时间|入口钥匙) + 区域名的最小可见容器
    var all = document.querySelectorAll('div');
    var best = null, bestArea = Infinity, bestZone = null;
    for (var i = 0; i < all.length; i++) {
        var el = all[i];
        if (el.classList && el.classList.contains('mwi-profit-detail')) continue;
        var txt = el.textContent || '';
        if (txt.length > 2000) continue;
        if (txt.indexOf('BOSS') <= -1) continue;
        if (txt.indexOf('旅行时间') <= -1 && txt.indexOf('入口钥匙') <= -1) continue;
        var zone = null;
        for (var j = 0; j < zones.length; j++) {
            if (txt.indexOf(zones[j].name) > -1 || (zones[j].nameEn && txt.indexOf(zones[j].nameEn) > -1)) { zone = zones[j]; break; }
        }
        if (!zone) continue;
        var r = el.getBoundingClientRect();
        var area = r.width * r.height;
        if (area > 0 && area < bestArea) { best = el; bestArea = area; bestZone = zone; }
    }
    if (!best || !bestZone) {
        // 弹窗已关闭：清掉残留明细框，不挂主界面（留 1.2 秒宽限防重绘误清）
        if (Date.now() - lastModalSeen > 1200) removeDetailBoxes(null);
        return;
    }
    lastModalSeen = Date.now();
    var res = simZone(bestZone, Math.min(simTier, bestZone.maxDifficulty), false);
    if (!res) return;
    // 单例：全页只留一个明细框，且必须在当前弹窗内
    var detail = null;
    var boxes = best.querySelectorAll('.mwi-profit-detail, #mwi-profit-detail');
    for (var bi = 0; bi < boxes.length; bi++) {
        if (!detail) detail = boxes[bi]; else boxes[bi].remove();
    }
    removeDetailBoxes(detail);
    if (!detail) {
        detail = document.createElement('div');
        detail.className = 'mwi-profit-detail';
        best.appendChild(detail);
    }
    var dkey = bestZone.hrid + '|' + res.tier + '|' + res.seed + '|' + Math.round(res.netPerHour);
    if (detail.getAttribute('data-key') === dkey) return; // 内容未变不重写，保住展开状态
    detail.setAttribute('data-key', dkey);
    var used = res.usedList.length
        ? res.usedList.map(function (u) { return esc(u.name) + ' ' + u.perHour.toFixed(1) + '/时(' + fmt(u.costPerHour) + ')'; }).join('、')
        : '无';
    detail.innerHTML = '<b>预计利润（难度' + res.tier + '）</b> 净利 <b>' + fmt(res.netPerHour) + ' ± ' + fmt(res.netStd) + '/时</b>'
        + ' · 收入 ' + fmt(res.incomePerHour) + '/时 · 消耗 ' + fmt(res.costPerHour) + '/时<br>'
        + '经验 ' + fmt(res.xpPerHour) + '/时 · 击杀 ' + Math.round(res.killsPerHour) + '/时'
        + ' · 胜率 ' + (res.winRate * 100).toFixed(1) + '% · 死亡 ' + res.deathsPerHour.toFixed(2) + '/时<br>'
        + '消耗品：' + used + '<br>'
        + '<span class="mp-sub">模拟 ' + res.simMinutes + ' 分钟（' + res.segments + ' 段）· 固定种子 ' + seedText(res.seed) + ' · 同装备每次一致</span>'
        + '<details class="mp-detwrap"><summary>计算明细（点开核对）</summary>' + detailHtml(res) + '</details>';
}

/* ============ 消息处理与启动 ============ */
handleMessage = function (message) {
    try {
        var obj = JSON.parse(message);
        if (!obj) return;
        loadClientData();
        if (obj.type === 'new_battle') snapshotFromBattle(obj);
        else if (obj.type === 'init_character_data') { charData = obj; snapshotFromChar(obj); }
    } catch (e) {}
};
earlyQueue.splice(0).forEach(handleMessage);

var bootTries = 0;
function boot() {
    loadClientData();
    if (!status.data && bootTries++ < 90) { setTimeout(boot, 500); return; }
    loadMarket();
    ensureTab();
    refreshLabels();
    var moTimer = null;
    try {
        var mo = new MutationObserver(function () {
            if (moTimer) return;
            moTimer = setTimeout(function () {
                moTimer = null;
                loadClientData();
                ensureTab();
                refreshLabels();
            }, 400);
        });
        if (document.body) mo.observe(document.body, { childList: true, subtree: true });
    } catch (e) {}
    setInterval(function () { ensureTab(); refreshLabels(); }, 3000);
}
if (document.body) boot();
else document.addEventListener('DOMContentLoaded', boot);

window.__mwiProfitDebug = {
    version: VERSION, status: function () { return status; },
    zones: function () { return zones.map(function (z) { return z.name; }); },
    sim: function (name, tier) {
        var z = zoneByName(name) || zones[0];
        return z ? simZone(z, tier || 0, true) : null;
    },
    simFresh: function (name, tier, quick) {
        var z = zoneByName(name) || zones[0];
        if (!z) return null;
        simCache = {};
        return simZone(z, tier || 0, quick !== false);
    },
    seed: function (name, tier) {
        var z = zoneByName(name) || zones[0];
        return z ? seedText(zoneSeed(z, tier || 0)) : null;
    },
    renderPanel: renderPanel, refreshLabels: refreshLabels
};
})();

