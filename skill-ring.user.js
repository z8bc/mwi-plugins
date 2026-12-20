// ==UserScript==
// @name         [银河奶牛]技能绿环
// @namespace    http://tampermonkey.net/
// @version      1.2.0
// @updateURL    https://raw.githubusercontent.com/z8bc/mwi-plugins/main/skill-ring.meta.js
// @downloadURL  https://raw.githubusercontent.com/z8bc/mwi-plugins/main/skill-ring.user.js
// @description  生活技能绿环：折叠侧栏绿环+Lv等级+精准百分比，官方经验表计算，经验实时更新。iPhone 适配。
// @author       Muse
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @match        https://test.milkywayidlecn.com/*
// @icon         https://www.milkywayidle.com/favicon.svg
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function(){
"use strict";
var LZString=function(){var r=String.fromCharCode,o="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=",n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-$",e={};function t(r,o){if(!e[r]){e[r]={};for(var n=0;n<r.length;n++)e[r][r.charAt(n)]=n}return e[r][o]}var i={compressToBase64:function(r){if(null==r)return"";var n=i._compress(r,6,function(r){return o.charAt(r)});switch(n.length%4){default:case 0:return n;case 1:return n+"===";case 2:return n+"==";case 3:return n+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(n){return t(o,r.charAt(n))})},compressToUTF16:function(o){return null==o?"":i._compress(o,15,function(o){return r(o+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compressToUint8Array:function(r){for(var o=i.compress(r),n=new Uint8Array(2*o.length),e=0,t=o.length;e<t;e++){var s=o.charCodeAt(e);n[2*e]=s>>>8,n[2*e+1]=s%256}return n},decompressFromUint8Array:function(o){if(null==o)return i.decompress(o);for(var n=new Array(o.length/2),e=0,t=n.length;e<t;e++)n[e]=256*o[2*e]+o[2*e+1];var s=[];return n.forEach(function(o){s.push(r(o))}),i.decompress(s.join(""))},compressToEncodedURIComponent:function(r){return null==r?"":i._compress(r,6,function(r){return n.charAt(r)})},decompressFromEncodedURIComponent:function(r){return null==r?"":""==r?null:(r=r.replace(/ /g,"+"),i._decompress(r.length,32,function(o){return t(n,r.charAt(o))}))},compress:function(o){return i._compress(o,16,function(o){return r(o)})},_compress:function(r,o,n){if(null==r)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<r.length;i+=1)if(a=r.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;e<h;e++)m<<=1,v==o-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;e<8;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;e<h;e++)m=m<<1|t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;e<16;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}0==--l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;0==--l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;e<h;e++)m=m<<1|1&t,v==o-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==o-1){d.push(n(m));break}v++}return d.join("")},decompress:function(r){return null==r?"":""==r?null:i._decompress(r.length,32768,function(o){return r.charCodeAt(o)})},_decompress:function(o,n,e){var t,i,s,u,a,p,c,l=[],f=4,h=4,d=3,m="",v=[],g={val:e(0),position:n,index:1};for(t=0;t<3;t+=1)l[t]=t;for(s=0,a=Math.pow(2,2),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;c=r(s);break;case 2:return""}for(l[3]=c,i=c,v.push(c);;){if(g.index>o)return"";for(s=0,a=Math.pow(2,d),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;switch(c=s){case 0:for(s=0,a=Math.pow(2,8),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 1:for(s=0,a=Math.pow(2,16),p=1;p!=a;)u=g.val&g.position,g.position>>=1,0==g.position&&(g.position=n,g.val=e(g.index++)),s|=(u>0?1:0)*p,p<<=1;l[h++]=r(s),c=h-1,f--;break;case 2:return v.join("")}if(0==f&&(f=Math.pow(2,d),d++),l[c])m=l[c];else{if(c!==h)return null;m=i+i.charAt(0)}v.push(m),l[h++]=i+m.charAt(0),i=m,0==--f&&(f=Math.pow(2,d),d++)}}};return i}();"function"==typeof define&&define.amd?define(function(){return LZString}):"undefined"!=typeof module&&null!=module?module.exports=LZString:"undefined"!=typeof angular&&null!=angular&&angular.module("LZString",[]).factory("LZString",function(){return LZString});

var SKILLS=[['milking','挤奶','Milking'],['foraging','采摘','Foraging'],['woodcutting','伐木','Woodcutting'],['cheesesmithing','奶酪锻造','Cheesesmithing'],['crafting','制作','Crafting'],['tailoring','缝纫','Tailoring'],['cooking','烹饪','Cooking'],['brewing','冲泡','Brewing'],['alchemy','炼金','Alchemy'],['enhancing','强化','Enhancing']];
var own={},xpTable=null,queue=[],ready=false,seen={},obs=null,timer=null,last=0;
try{var c=JSON.parse(localStorage.getItem('skill_ring_v1')||'null');if(c&&c.skills)own=c.skills;}catch(e){}
function save(){try{localStorage.setItem('skill_ring_v1',JSON.stringify({skills:own,at:Date.now()}));}catch(e){}}
function loadXp(){try{var raw=localStorage.getItem('initClientData');if(!raw)return;var d=JSON.parse(LZString.decompressFromUTF16(raw));if(d&&Array.isArray(d.levelExperienceTable))xpTable=d.levelExperienceTable;}catch(e){}}
function extract(root){var found={},seenSet=new Set();
 function walk(n,depth){if(!n||typeof n!=='object'||depth>8||seenSet.has(n))return;seenSet.add(n);
  if(Array.isArray(n)){n.forEach(function(x){walk(x,depth+1);});return;}
  var h=n.skillHrid||n.hrid;
  if(typeof h==='string'&&h.indexOf('/skills/')===0){var name=h.replace('/skills/','');
   if(typeof n.experience==='number'||typeof n.level==='number'){var p=found[name]||{};
    found[name]={experience:typeof n.experience==='number'?n.experience:p.experience,level:typeof n.level==='number'?n.level:p.level};}}
  Object.keys(n).forEach(function(k){walk(n[k],depth+1);});}
 walk(root,0);return found;}
function merge(skills){if(!skills)return false;var ch=false;
 Object.keys(skills).forEach(function(k){var sk=skills[k];if(!sk)return;var cur=own[k]||{};
  if(typeof sk.experience==='number'&&(typeof cur.experience!=='number'||sk.experience>cur.experience)){cur.experience=sk.experience;ch=true;}
  if(typeof sk.level==='number'&&sk.level!==cur.level){cur.level=sk.level;ch=true;}
  own[k]=cur;});
 if(ch)save();return ch;}
function levelFromExp(exp){if(!xpTable)return null;var lo=0,hi=xpTable.length-1;
 while(lo<hi){var mid=Math.ceil((lo+hi)/2);if(xpTable[mid]<=exp)lo=mid;else hi=mid-1;}return lo;}
function pctOf(id){var sk=own[id];if(!sk||typeof sk.experience!=='number'||!xpTable)return null;
 var lvl=levelFromExp(sk.experience);if(!lvl)lvl=sk.level;if(!lvl)return null;
 var cur=xpTable[lvl],nxt=xpTable[lvl+1];
 if(typeof cur!=='number'||typeof nxt!=='number'||nxt<=cur)return null;
 return{level:lvl,pct:Math.max(0,Math.min(100,(sk.experience-cur)/(nxt-cur)*100))};}
function handle(msg){try{var obj=JSON.parse(msg);if(!obj||!obj.type)return;
 if(obj.type==='init_character_data'||/skill/i.test(obj.type)){if(merge(extract(obj)))apply();}
 }catch(e){}}
function feed(msg){if(typeof msg!=='string')return;
 if(msg.indexOf('"init_character_data"')<0&&msg.indexOf('"skills_updated"')<0)return;
 var h=5381;for(var i=0;i<msg.length;i++)h=((h<<5)+h+msg.charCodeAt(i))|0;
 var now=Date.now();if(seen[h]&&now-seen[h]<3000)return;seen[h]=now;
 if(ready)handle(msg);else{queue.push(msg);if(queue.length>20)queue.shift();}}
window.addEventListener('message',function(e){try{if(e.origin&&e.origin!==location.origin)return;
 var d=e.data;if(d&&d.__skillRingBridge===1&&typeof d.message==='string')feed(d.message);}catch(err){}});
function pageHook(){try{if(window.__skillRingPageHook)return;window.__skillRingPageHook=true;
 var desc=Object.getOwnPropertyDescriptor(MessageEvent.prototype,'data');
 if(!desc||typeof desc.get!=='function')return;var ori=desc.get;
 desc.get=function(){var s=this.currentTarget;
  if(!(s instanceof WebSocket))return ori.call(this);
  if((s.url||'').indexOf('milkywayidle')<0)return ori.call(this);
  var m=ori.call(this);try{Object.defineProperty(this,'data',{value:m});}catch(e){}
  try{if(typeof m==='string'&&(m.indexOf('"init_character_data"')>-1||m.indexOf('"skills_updated"')>-1))
   window.postMessage({__skillRingBridge:1,message:m},location.origin);}catch(e){}
  return m;};
 Object.defineProperty(MessageEvent.prototype,'data',desc);}catch(e){}}
var tries=0;
function inject(){try{if(window.__skillRingPageHook)return;
 var root=document.head||document.documentElement;if(!root)throw 0;
 var sc=document.createElement('script');sc.textContent='('+pageHook.toString()+')();';
 root.appendChild(sc);sc.remove();}catch(e){if(++tries<20)setTimeout(inject,250);}}
inject();
try{var d2=Object.getOwnPropertyDescriptor(MessageEvent.prototype,'data');
 if(d2&&typeof d2.get==='function'){var o2=d2.get;
  d2.get=function(){var s=this.currentTarget;
   if(!(s instanceof WebSocket))return o2.call(this);
   if((s.url||'').indexOf('milkywayidle')<0)return o2.call(this);
   var m=o2.call(this);try{Object.defineProperty(this,'data',{value:m});}catch(e){}
   feed(m);return m;};
  Object.defineProperty(MessageEvent.prototype,'data',d2);}}catch(e){}
function badgeHtml(pct,size,level){var half=size/2,r=half-2,c=2*Math.PI*r,off=c*(1-pct/100);
 var pctText=pct>=99.95?'100%':pct.toFixed(1)+'%';
 return '<div style="display:flex;flex-direction:row;align-items:stretch;width:'+(size+13)+'px;height:'+(size+12)+'px">'
 +'<div style="width:'+size+'px;flex:none">'
 +'<span style="display:block;text-align:center;font-size:8.5px;font-weight:700;color:#fff;line-height:12px;height:12px;white-space:nowrap;text-shadow:0 1px 2px #000">Lv'+level+'</span>'
 +'<svg width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" style="display:block;margin:0 auto;transform:rotate(-90deg);filter:drop-shadow(0 0 3px rgba(46,230,140,.45))">'
 +'<circle cx="'+half+'" cy="'+half+'" r="'+r+'" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="2.5"/>'
 +'<circle cx="'+half+'" cy="'+half+'" r="'+r+'" fill="none" stroke="#2ee68c" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="'+c.toFixed(1)+'" stroke-dashoffset="'+off.toFixed(1)+'"/></svg>'
 +'</div>'
 +'<span style="flex:none;width:12px;margin-left:1px;display:flex;align-items:center;justify-content:center;writing-mode:vertical-rl;text-orientation:upright;font-size:8.5px;font-weight:800;color:#8ff5bc;line-height:1;letter-spacing:-1.6px;white-space:nowrap;text-shadow:0 1px 3px #000,0 0 4px rgba(0,0,0,.85)">'+pctText+'</span>'
 +'</div>';}
function apply(){try{if(!document.body)return;if(!xpTable)loadXp();
 var nameToId={};SKILLS.forEach(function(d){nameToId[d[1]]=d[0];nameToId[d[2]]=d[0];});
 nameToId['酿造']='brewing';
 var rows={},els=document.querySelectorAll('div,span,a,button,li');
 for(var i=0;i<els.length;i++){var el=els[i];
  if(el.children&&el.children.length>0)continue;
  var id=nameToId[(el.textContent||'').trim()];if(!id)continue;
  if(el.closest&&el.closest('.skill-ring-badge'))continue;
  var node=el;
  for(var up=0;up<5&&node;up++){var nr=node.getBoundingClientRect();
   if(nr.height>=24&&nr.height<=64&&nr.width>=24&&nr.width<=240&&nr.left<220&&node.querySelector&&node.querySelector('svg,img')){
    if(!rows[id]||nr.width<rows[id].getBoundingClientRect().width)rows[id]=node;break;}
   node=node.parentElement;}}
 SKILLS.forEach(function(d){var row=rows[d[0]];if(!row)return;
  var info=pctOf(d[0]);if(!info)return;
  var badge=row.querySelector(':scope > .skill-ring-badge');
  var rowRect=row.getBoundingClientRect();
  if(rowRect.width>115){if(badge)badge.remove();return;}
  var icon=null,area=0;
  row.querySelectorAll('svg,img').forEach(function(n){
   if(n.closest&&n.closest('.skill-ring-badge'))return;
   var ir=n.getBoundingClientRect(),a=ir.width*ir.height;
   if(ir.width>=12&&ir.height>=12&&a>area){icon=n;area=a;}});
  if(!icon){if(badge)badge.remove();return;}
  var iRect=icon.getBoundingClientRect();
  var size=Math.round(Math.max(24,Math.min(31,Math.max(iRect.width,iRect.height)+7,rowRect.width-17)));
  var badgeW=size+13,badgeH=size+12;
  var cx=iRect.left-rowRect.left+iRect.width/2,cy=iRect.top-rowRect.top+iRect.height/2;
  var left=Math.max(0,Math.min(rowRect.width-badgeW,cx-size/2)),top=cy-badgeH/2+3;
  if(!badge){badge=document.createElement('div');badge.className='skill-ring-badge';
   if(getComputedStyle(row).position==='static')row.style.position='relative';
   row.appendChild(badge);}
  badge.style.cssText='position:absolute;left:'+left.toFixed(1)+'px;top:'+top.toFixed(1)+'px;width:'+badgeW+'px;height:'+badgeH+'px;z-index:9999;pointer-events:none;font-family:-apple-system,system-ui,sans-serif;max-width:100%';
  var key=info.pct.toFixed(2)+'|'+info.level+'|'+size;
  if(badge.getAttribute('data-pct')!==key){badge.innerHTML=badgeHtml(info.pct,size,info.level);badge.setAttribute('data-pct',key);}
  badge.title=d[1]+' 等级'+info.level+' '+info.pct.toFixed(2)+'%';});
 if(!obs&&typeof MutationObserver!=='undefined'){
  obs=new MutationObserver(function(){var now=Date.now();if(now-last<500)return;last=now;setTimeout(apply,60);});
  obs.observe(document.body,{childList:true,subtree:true});}
 if(!timer)timer=setInterval(apply,2000);
}catch(e){}}
function start(){loadXp();ready=true;queue.splice(0).forEach(handle);apply();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
setTimeout(start,1500);
})();
