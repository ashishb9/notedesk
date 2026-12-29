"use strict";
(function(){
function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function copyBtn(text,label){return '<button class="btn" type="button" data-copy="'+esc(text)+'">'+esc(label||"Copy")+'</button>'}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-copy]");if(!b)return;var t=b.getAttribute("data-copy");function done(){var o=b.textContent;b.textContent="Copied";setTimeout(function(){b.textContent=o},1500)}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(done).catch(function(){b.textContent="Copy failed"})}else{b.textContent="Copy failed"}});
function isV4(ip){var p=String(ip).split(".");return p.length===4&&p.every(function(x){return /^\d{1,3}$/.test(x)&&Number(x)<=255&&String(Number(x))===String(x).replace(/^0+(?=\d)/,"")})}
function isV6(ip){if(typeof ip!=="string"||ip.indexOf(":")<0)return false;var halves=ip.split("::");if(halves.length>2)return false;function groups(part){return part===""?[]:part.split(":")}var left=groups(halves[0]),right=halves.length===2?groups(halves[1]):[];var all=left.concat(right);if(halves.length===1&&all.length!==8)return false;if(halves.length===2&&all.length>7)return false;return all.every(function(g){return /^[0-9a-fA-F]{1,4}$/.test(g)})}
function cleanDomain(raw){
 var s=String(raw||"").trim().toLowerCase();
 s=s.replace(/^https?:\/\//,"").split("/")[0].split("?")[0].split("#")[0].split("@").pop().split(":")[0].replace(/\.$/,"");
 if(s.indexOf("www.")===0)s=s.slice(4);
 if(!s||s.length>253||s.indexOf(".")<0)return null;
 if(!/^[a-z0-9.-]+$/.test(s))return null;
 var labels=s.split(".");
 if(labels.some(function(l){return !l||l.length>63||/^-|-$/.test(l)}))return null;
 if(!/^[a-z]{2,}$/.test(labels[labels.length-1])&&!/^xn--[a-z0-9-]+$/.test(labels[labels.length-1]))return null;
 return s;
}
function fmtDate(v){if(!v)return "Not listed";var d=new Date(v);return isNaN(d)?String(v):d.toLocaleDateString("en-IN",{day:"numeric",month:"short",year:"numeric"})+" ("+String(v).slice(0,10)+")"}
function rdapSummary(data,domain){
 var events={};(data.events||[]).forEach(function(e){events[e.eventAction]=e.eventDate});
 var registrar="Not listed";
 (data.entities||[]).forEach(function(en){if((en.roles||[]).indexOf("registrar")>-1){var card=en.vcardArray&&en.vcardArray[1]||[];card.forEach(function(row){if(row[0]==="fn")registrar=row[3]})}});
 var ns=(data.nameservers||[]).map(function(n){return n.ldhName}).filter(Boolean);
 return {domain:data.ldhName||domain,status:(data.status||[]).join(", ")||"Not listed",registrar:registrar,created:events.registration,updated:events["last changed"],expires:events.expiration,nameservers:ns};
}
window.NoteDeskV20={cleanDomain:cleanDomain,isV4:isV4,isV6:isV6,rdapSummary:rdapSummary};
var main=document.querySelector("main[data-tool]");if(!main)return;var kind=main.getAttribute("data-tool");
if(kind==="my-ip"){
 var seq=0;
 function run(){
  var my=++seq,out=$("myIpOut"),mode=$("myIpMode").value,btn=$("myIpBtn");
  btn.disabled=true;btn.textContent="Checking...";out.innerHTML='<p class="muted">Asking ipify for your public address...</p>';
  var urls=[];
  if(mode==="both"||mode==="ipv4")urls.push(["IPv4","https://api.ipify.org?format=json"]);
  if(mode==="both"||mode==="ipv6")urls.push(["IPv6","https://api64.ipify.org?format=json"]);
  Promise.all(urls.map(function(u){return fetch(u[1]).then(function(r){if(!r.ok)throw new Error(r.status);return r.json()}).then(function(d){return{label:u[0],ip:d.ip,ok:u[0]==="IPv4"?isV4(d.ip):isV6(d.ip)}}).catch(function(){return{label:u[0],ip:null,ok:false}})}))
  .then(function(rows){
   if(my!==seq)return;btn.disabled=false;btn.textContent="Check again";
   var html='<div class="result-box">';
   rows.forEach(function(r){
     if(r.ok){html+='<p><strong>'+esc(r.label)+' public address:</strong> <code>'+esc(r.ip)+'</code> '+copyBtn(r.ip,"Copy "+r.label)+'</p>'}
     else html+='<p><strong>'+esc(r.label)+' public address:</strong> No public '+esc(r.label)+' address detected on this connection.</p>';
   });
   html+='<p class="muted">This is the address websites see, usually your router or VPN exit. It is not your private address inside your home network, like 192.168.1.10. No city or ISP is shown, this tool only reports the address.</p></div>';
   out.innerHTML=html;
  });
 }
 $("myIpMode").addEventListener("change",function(){seq++;$("myIpOut").innerHTML='<p class="muted">Choice changed. Press Check my IP for a fresh result.</p>';$("myIpBtn").disabled=false;$("myIpBtn").textContent="Check my IP"});
 $("myIpForm").addEventListener("submit",function(e){e.preventDefault();run()});
 run();
}
if(kind==="whois"){
 var wseq=0;
 $("whoisDomain").addEventListener("input",function(){wseq++;$("whoisOut").innerHTML='<p class="muted">Domain changed. Press Look up for a fresh result.</p>'});
 $("whoisForm").addEventListener("submit",function(e){
  e.preventDefault();var my=++wseq,out=$("whoisOut"),btn=$("whoisBtn");
  var domain=cleanDomain($("whoisDomain").value);
  if(!domain){out.innerHTML='<p class="form-error">Enter a valid domain like example.com. A full web address is fine too, the extra parts are removed.</p>';return}
  $("whoisDomain").value=domain;
  btn.disabled=true;btn.textContent="Looking up...";out.innerHTML='<p class="muted">Asking the official RDAP registry for '+esc(domain)+'...</p>';
  function rdapFetch(url){return fetch(url,{headers:{accept:"application/rdap+json, application/json"}}).then(function(r){if(r.status===404)throw new Error("notfound");if(!r.ok)throw new Error("http"+r.status);return r.json()})}
  rdapFetch("https://rdap.org/domain/"+encodeURIComponent(domain))
  .catch(function(err){
    if(err.message==="notfound"||err.message==="unsupported")throw err;
    var tld=domain.split(".").pop();
    return fetch("https://data.iana.org/rdap/dns.json").then(function(r){return r.json()}).then(function(boot){
      var base=null;(boot.services||[]).forEach(function(svc){if(svc[0].indexOf(tld)>-1){svc[1].forEach(function(u){if(u.indexOf("https://")===0&&!base)base=u})}});
      if(!base)throw new Error("unsupported");
      return rdapFetch(base.replace(/\/?$/,"/")+"domain/"+encodeURIComponent(domain));
    });
  }).then(function(data){
    if(my!==wseq)return;btn.disabled=false;btn.textContent="Look up";
    var s=rdapSummary(data,domain);
    out.innerHTML='<div class="result-box"><p><strong>Domain:</strong> <code>'+esc(s.domain)+'</code> '+copyBtn(s.domain)+'</p>'+
    '<p><strong>Registrar:</strong> '+esc(s.registrar)+'</p><p><strong>Status:</strong> '+esc(s.status)+'</p>'+
    '<p><strong>Registered:</strong> '+esc(fmtDate(s.created))+'</p><p><strong>Last updated:</strong> '+esc(fmtDate(s.updated))+'</p>'+
    '<p><strong>Expires:</strong> '+esc(fmtDate(s.expires))+'</p>'+
    '<p><strong>Nameservers:</strong> '+(s.nameservers.length?s.nameservers.map(function(n){return "<code>"+esc(n)+"</code>"}).join(" "):"Not listed")+'</p>'+
    '<p class="muted">Owner personal details are usually withheld by privacy rules, so they are not shown here.</p></div>';
  }).catch(function(err){
    if(my!==wseq)return;btn.disabled=false;btn.textContent="Look up";
    if(err.message==="notfound"||err.message==="unsupported")out.innerHTML='<p class="form-error">No RDAP record found for '+esc(domain)+'. The domain may not be registered, or its ending (some country endings) has no RDAP service. Check the spelling, or try the registry for that ending.</p>';
    else out.innerHTML='<p class="form-error">Lookup failed for '+esc(domain)+'. The RDAP service may be unreachable or does not support this ending. Try again in a minute.</p>';
  });
 });
}
})();
