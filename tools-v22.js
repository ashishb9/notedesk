"use strict";
/* NoteDesk Version 22 tools. Original code. File tools run locally:
   images and EXIF use canvas and file reading on this device, PDF
   merge/split/JPG use the pdf-lib library code loaded from cdnjs with
   an integrity hash, and the files themselves are never uploaded. */
(function(){
function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?"":s).replace(/[&<>\"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function fmtBytes(n){if(!isFinite(n))return "?";if(n<1024)return n+" B";if(n<1048576)return (n/1024).toFixed(1)+" KB";if(n<1073741824)return (n/1048576).toFixed(2)+" MB";return (n/1073741824).toFixed(2)+" GB"}
function inr(n){return "₹"+Number(n).toLocaleString("en-IN",{maximumFractionDigits:2,minimumFractionDigits:2})}
function num(n,d){return Number(n).toLocaleString("en-IN",{maximumFractionDigits:d==null?4:d})}
function downloadBlob(blob,name){var a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},800)}
function baseName(name){return String(name||"file").replace(/\.[^.]*$/,"").replace(/[^\w-]+/g,"-")||"file"}
function err(out,msg){out.innerHTML='<p class="form-error">'+esc(msg)+"</p>"}
function clearOn(ids,out,msg){ids.forEach(function(id){var el=$(id);if(!el)return;var ev=(el.tagName==="SELECT"||el.type==="file"||el.type==="checkbox")?"change":"input";el.addEventListener(ev,function(){out.innerHTML='<p class="muted">'+esc(msg||"Changed. Run it again for a fresh result.")+"</p>"})})}
document.addEventListener("click",function(e){var b=e.target.closest&&e.target.closest("[data-copy22]");if(!b)return;var t=b.getAttribute("data-copy22");function done(){var o=b.textContent;b.textContent="Copied";setTimeout(function(){b.textContent=o},1500)}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(done).catch(function(){b.textContent="Copy failed"})}else b.textContent="Copy failed"});
function copyBtn(text,label){return '<button class="btn" type="button" data-copy22="'+esc(text)+'">'+esc(label||"Copy")+"</button>"}

/* Pure helpers, exported for tests. */
function emiCalc(principal,annualRate,months){
  if(!(principal>0)||!(months>0)||!(annualRate>=0))return null;
  var r=annualRate/1200,emi=r===0?principal/months:principal*r*Math.pow(1+r,months)/(Math.pow(1+r,months)-1);
  return {emi:emi,total:emi*months,interest:emi*months-principal};
}
function gstCalc(amount,rate,mode){
  if(!(amount>=0)||!(rate>=0))return null;
  if(mode==="remove"){var base=amount/(1+rate/100);return{base:base,gst:amount-base,total:amount}}
  var gst=amount*rate/100;return{base:amount,gst:gst,total:amount+gst};
}
function percentCalc(mode,a,b){
  if(!isFinite(a)||!isFinite(b))return null;
  if(mode==="of")return a/100*b;
  if(mode==="isWhat")return b===0?null:a/b*100;
  if(mode==="change")return a===0?null:(b-a)/Math.abs(a)*100;
  if(mode==="increase")return a*(1+b/100);
  if(mode==="decrease")return a*(1-b/100);
  return null;
}
var UNITS={
 length:{label:"Length",units:{mm:0.001,cm:0.01,m:1,km:1000,inch:0.0254,foot:0.3048,yard:0.9144,mile:1609.344}},
 weight:{label:"Weight",units:{mg:0.000001,g:0.001,kg:1,tonne:1000,ounce:0.028349523125,pound:0.45359237}},
 data:{label:"Data size",units:{B:1,KB:1000,MB:1e6,GB:1e9,TB:1e12,KiB:1024,MiB:1048576,GiB:1073741824,TiB:1099511627776}},
 speed:{label:"Speed",units:{"m/s":1,"km/h":1/3.6,mph:0.44704,knot:0.514444}},
 area:{label:"Area",units:{"sq m":1,"sq km":1e6,"sq ft":0.09290304,acre:4046.8564224,hectare:10000}},
 volume:{label:"Volume",units:{ml:0.001,litre:1,"cubic m":1000,gallon:3.785411784}},
 temperature:{label:"Temperature",units:{Celsius:1,Fahrenheit:1,Kelvin:1}}
};
function unitConvert(cat,value,from,to){
  if(!UNITS[cat]||!isFinite(value))return null;
  if(cat==="temperature"){
    var c=from==="Celsius"?value:from==="Fahrenheit"?(value-32)*5/9:value-273.15;
    return to==="Celsius"?c:to==="Fahrenheit"?c*9/5+32:c+273.15;
  }
  var u=UNITS[cat].units;if(!(from in u)||!(to in u))return null;
  return value*u[from]/u[to];
}
function hexToRgb(hex){var m=String(hex||"").trim().match(/^#?([0-9a-f]{6})$/i);if(!m)return null;var n=parseInt(m[1],16);return{r:n>>16&255,g:n>>8&255,b:n&255}}
function luminance(rgb){function f(v){v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)}return 0.2126*f(rgb.r)+0.7152*f(rgb.g)+0.0722*f(rgb.b)}
function contrastRatio(fg,bg){var a=hexToRgb(fg),b=hexToRgb(bg);if(!a||!b)return null;var l1=luminance(a),l2=luminance(b);if(l1<l2){var t=l1;l1=l2;l2=t}return (l1+0.05)/(l2+0.05)}
function parsePageRanges(text,total){
  var s=String(text||"").trim();if(!s)return null;
  var pages=[],seen={};
  var parts=s.split(",");
  for(var i=0;i<parts.length;i++){
    var p=parts[i].trim(),m=p.match(/^(\d+)\s*-\s*(\d+)$/),one=p.match(/^(\d+)$/);
    if(m){var a=+m[1],b=+m[2];if(a<1||b<a||(total&&b>total))return null;for(var n=a;n<=b;n++){if(!seen[n]){seen[n]=1;pages.push(n)}}}
    else if(one){var v=+one[1];if(v<1||(total&&v>total))return null;if(!seen[v]){seen[v]=1;pages.push(v)}}
    else return null;
  }
  return pages.length?pages:null;
}
function parseHeaders(text){
  var lines=String(text||"").split(/\r?\n/),status=null,headers=[];
  lines.forEach(function(line){
    line=line.trim();if(!line)return;
    if(/^HTTP\//i.test(line)){status=line;return}
    var i=line.indexOf(":");if(i>0)headers.push({name:line.slice(0,i).trim().toLowerCase(),value:line.slice(i+1).trim()});
  });
  return{status:status,headers:headers};
}
var SECURITY_HEADERS=["strict-transport-security","content-security-policy","x-content-type-options","x-frame-options","referrer-policy","permissions-policy"];
function headerVerdict(headers){
  var names={};headers.forEach(function(h){names[h.name.toLowerCase()]=h.value});
  return SECURITY_HEADERS.map(function(h){return{name:h,present:h in names,value:names[h]||null}});
}
window.NoteDeskV22={emiCalc:emiCalc,gstCalc:gstCalc,percentCalc:percentCalc,unitConvert:unitConvert,contrastRatio:contrastRatio,parsePageRanges:parsePageRanges,parseHeaders:parseHeaders,headerVerdict:headerVerdict,fmtBytes:fmtBytes};

/* EXIF: read common JPEG TIFF tags, strip by re-encoding. */
function parseExif(buffer){
  var view=new DataView(buffer),out={};
  if(view.byteLength<4||view.getUint16(0)!==0xFFD8)return out;
  var offset=2;
  while(offset+4<=view.byteLength){
    var marker=view.getUint16(offset);offset+=2;
    if(marker===0xFFDA)break;
    var len=view.getUint16(offset);
    if(marker===0xFFE1&&offset+10<=view.byteLength&&view.getUint32(offset+2)===0x45786966){
      var tiff=offset+2+6;
      var little=view.getUint16(tiff)===0x4949;
      var get16=function(o){return view.getUint16(o,little)},get32=function(o){return view.getUint32(o,little)};
      var typeSize={1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8};
      function readValue(entry){
        var type=get16(entry+2),count=get32(entry+4),size=(typeSize[type]||1)*count;
        var at=size<=4?entry+8:tiff+get32(entry+8);
        if(at+size>view.byteLength)return null;
        if(type===2){var s="";for(var i=0;i<count-1;i++)s+=String.fromCharCode(view.getUint8(at+i));return s.trim()}
        var vals=[];
        for(var j=0;j<count;j++){
          if(type===3)vals.push(get16(at+j*2));
          else if(type===4)vals.push(get32(at+j*4));
          else if(type===5){var d=get32(at+j*8+4);vals.push(d?get32(at+j*8)/d:0)}
          else if(type===10){var dd=view.getInt32(at+j*8+4,little);vals.push(dd?view.getInt32(at+j*8,little)/dd:0)}
          else if(type===1||type===7)vals.push(view.getUint8(at+j));
          else if(type===9)vals.push(view.getInt32(at+j*4,little));
        }
        return vals.length===1?vals[0]:vals;
      }
      var NAMES={0x010F:"Camera make",0x0110:"Camera model",0x0112:"Orientation",0x0131:"Software",0x0132:"Modified",0x9003:"Date taken",0x9004:"Date digitised",0xA002:"Pixel width",0xA003:"Pixel height",0x8827:"ISO",0x829A:"Exposure time",0x829D:"Aperture",0x920A:"Focal length",0xA405:"Focal length (35mm)",0x0100:"Image width",0x0101:"Image height"};
      function readIFD(at,prefix){
        if(at+2>view.byteLength)return;
        var count=get16(at);
        for(var i=0;i<count;i++){
          var entry=at+2+i*12;if(entry+12>view.byteLength)break;
          var tag=get16(entry);
          if(tag===0x8769){readIFD(tiff+get32(entry+8),"");continue}
          if(tag===0x8825){readGPS(tiff+get32(entry+8));continue}
          if(NAMES[tag]){var v=readValue(entry);if(v!==null&&v!=="")out[NAMES[tag]]=Array.isArray(v)?v.join(", "):v}
        }
      }
      function readGPS(at){
        if(at+2>view.byteLength)return;
        var count=get16(at),lat=null,lon=null,latRef="",lonRef="";
        for(var i=0;i<count;i++){
          var entry=at+2+i*12;if(entry+12>view.byteLength)break;
          var tag=get16(entry),v=readValue(entry);
          if(tag===1)latRef=v;else if(tag===2)lat=v;else if(tag===3)lonRef=v;else if(tag===4)lon=v;else if(tag===6)out["GPS altitude"]=v;
        }
        function dms(a){return Array.isArray(a)&&a.length>=3?a[0]+a[1]/60+a[2]/3600:null}
        var la=dms(lat),lo=dms(lon);
        if(la!==null)out["GPS latitude"]=(latRef==="S"?-la:la).toFixed(6);
        if(lo!==null)out["GPS longitude"]=(lonRef==="W"?-lo:lo).toFixed(6);
      }
      readIFD(tiff+get32(tiff+4),"");
      break;
    }
    offset+=len;
  }
  return out;
}
window.NoteDeskV22.parseExif=parseExif;
var main=document.querySelector("main[data-tool]");if(!main)return;var kind=main.getAttribute("data-tool");

/* Shared image loading through canvas, entirely local. */
function loadImage(file){
  return new Promise(function(resolve,reject){
    if(!file||!/^image\//.test(file.type)){reject(new Error("Choose an image file (JPG, PNG, WebP or similar)."));return}
    if(file.size>30*1048576){reject(new Error("That image is over 30 MB. Pick a smaller file so your browser does not run out of memory."));return}
    var url=URL.createObjectURL(file),img=new Image();
    img.onload=function(){if(img.naturalWidth*img.naturalHeight>50000000){URL.revokeObjectURL(url);reject(new Error("That image is over 50 megapixels. Resize it in a desktop editor first so the browser does not run out of memory."));return}resolve({img:img,url:url,width:img.naturalWidth,height:img.naturalHeight})};
    img.onerror=function(){URL.revokeObjectURL(url);reject(new Error("That file could not be read as an image. It may be corrupt or in a format this browser cannot open, like HEIC on some systems."))};
    img.src=url;
  });
}
function canvasBlob(canvas,type,quality){
  return new Promise(function(resolve,reject){
    canvas.toBlob(function(b){b?resolve(b):reject(new Error("This browser could not create that format. Try JPG or PNG."))},type,quality);
  });
}
function drawToCanvas(img,w,h,fillWhite){
  var c=document.createElement("canvas");c.width=Math.max(1,Math.round(w));c.height=Math.max(1,Math.round(h));
  var ctx=c.getContext("2d");if(fillWhite){ctx.fillStyle="#ffffff";ctx.fillRect(0,0,c.width,c.height)}
  ctx.drawImage(img,0,0,c.width,c.height);return c;
}
var EXT={"image/jpeg":"jpg","image/png":"png","image/webp":"webp"};

if(kind==="image-compressor"){
  var out=$("imgCompOut");clearOn(["imgCompFile","imgCompQuality","imgCompFormat","imgCompMaxW"],out);
  $("imgCompQuality").addEventListener("input",function(){$("imgCompQualityVal").textContent=$("imgCompQuality").value+"%"});
  $("imgCompForm").addEventListener("submit",function(e){
    e.preventDefault();var file=$("imgCompFile").files[0];
    if(!file){err(out,"Choose an image first.");return}
    var q=Number($("imgCompQuality").value)/100,format=$("imgCompFormat").value,maxW=Number($("imgCompMaxW").value);
    out.innerHTML='<p class="muted">Compressing on this device...</p>';
    loadImage(file).then(function(r){
      var scale=maxW&&r.width>maxW?maxW/r.width:1;
      var canvas=drawToCanvas(r.img,r.width*scale,r.height*scale,format==="image/jpeg");
      return canvasBlob(canvas,format,format==="image/png"?undefined:q).then(function(blob){
        var pct=file.size?Math.round((1-blob.size/file.size)*100):0;
        var url=URL.createObjectURL(blob);
        out.innerHTML='<div class="result-box"><p><strong>Original:</strong> '+esc(fmtBytes(file.size))+" ("+r.width+" x "+r.height+')</p>'+
        '<p><strong>Compressed:</strong> '+esc(fmtBytes(blob.size))+" ("+canvas.width+" x "+canvas.height+"), "+(pct>=0?pct+"% smaller":Math.abs(pct)+"% larger, try lower quality or WebP")+'</p>'+
        '<img class="tool-preview" alt="Compressed image preview" src="'+url+'">'+
        '<div class="tool-actions"><button class="btn btn-primary" type="button" id="imgCompDl">Download compressed image</button></div>'+
        '<p class="muted">Done locally in your browser. The image was not uploaded. Metadata such as location is not carried into the new file.</p></div>';
        $("imgCompDl").addEventListener("click",function(){downloadBlob(blob,baseName(file.name)+"-compressed."+EXT[format])});
      });
    }).catch(function(ex){err(out,ex.message)});
  });
}

if(kind==="image-resize"){
  var rout=$("imgResizeOut");var natural=null;
  clearOn(["imgResizeFormat"],rout);
  $("imgResizeFile").addEventListener("change",function(){
    var file=$("imgResizeFile").files[0];natural=null;
    if(!file){rout.innerHTML="";return}
    loadImage(file).then(function(r){
      natural=r;$("imgResizeW").value=r.width;$("imgResizeH").value=r.height;
      rout.innerHTML='<p class="muted">Loaded '+esc(file.name)+": "+r.width+" x "+r.height+", "+esc(fmtBytes(file.size))+". Set the new size and press Resize.</p>";
    }).catch(function(ex){err(rout,ex.message)});
  });
  $("imgResizePreset").addEventListener("change",function(){
    var v=$("imgResizePreset").value;
    if(v==="custom"){rout.innerHTML='<p class="muted">Custom size. Type width and height below.</p>';return}
    var p=v.split("x");$("imgResizeW").value=p[0];$("imgResizeH").value=p[1];
    rout.innerHTML='<p class="muted">Preset set to '+esc(v.replace("x"," x "))+". Press Resize for a fresh result.</p>";
  });
  function syncAspect(changed){
    if(!natural||!$("imgResizeKeep").checked)return;
    if(changed==="w"){var w=Number($("imgResizeW").value);if(w>0)$("imgResizeH").value=Math.round(w*natural.height/natural.width)}
    else{var h=Number($("imgResizeH").value);if(h>0)$("imgResizeW").value=Math.round(h*natural.width/natural.height)}
  }
  $("imgResizeW").addEventListener("input",function(){syncAspect("w")});
  $("imgResizeH").addEventListener("input",function(){syncAspect("h")});
  $("imgResizeForm").addEventListener("submit",function(e){
    e.preventDefault();var file=$("imgResizeFile").files[0];
    if(!file){err(rout,"Choose an image first.");return}
    var w=Number($("imgResizeW").value),h=Number($("imgResizeH").value),format=$("imgResizeFormat").value;
    if(!(w>=1&&w<=12000)||!(h>=1&&h<=12000)||w*h>64000000){err(rout,"Width and height must be 1 to 12000 pixels and under 64 megapixels total.");return}
    rout.innerHTML='<p class="muted">Resizing on this device...</p>';
    loadImage(file).then(function(r){
      var canvas=drawToCanvas(r.img,w,h,format==="image/jpeg");
      return canvasBlob(canvas,format,0.92).then(function(blob){
        var url=URL.createObjectURL(blob);
        rout.innerHTML='<div class="result-box"><p><strong>New image:</strong> '+canvas.width+" x "+canvas.height+", "+esc(fmtBytes(blob.size))+" ("+esc(EXT[format].toUpperCase())+')</p>'+
        '<img class="tool-preview" alt="Resized image preview" src="'+url+'">'+
        '<div class="tool-actions"><button class="btn btn-primary" type="button" id="imgResizeDl">Download resized image</button></div>'+
        '<p class="muted">Converted locally. Nothing was uploaded.</p></div>';
        $("imgResizeDl").addEventListener("click",function(){downloadBlob(blob,baseName(file.name)+"-"+canvas.width+"x"+canvas.height+"."+EXT[format])});
      });
    }).catch(function(ex){err(rout,ex.message)});
  });
}

/* PDF library, lazy loaded with integrity check. Files stay local. */
var pdfLibPromise=null;
function loadPdfLib(){
  if(window.PDFLib)return Promise.resolve(window.PDFLib);
  if(pdfLibPromise)return pdfLibPromise;
  pdfLibPromise=new Promise(function(resolve,reject){
    var s=document.createElement("script");
    s.src="https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js";
    s.integrity="sha512-z8IYLHO8bTgFqj+yrPyIJnzBDf7DDhWwiEsk4sY+Oe6J2M+WQequeGS7qioI5vT6rXgVRb4K1UVQC5ER7MKzKQ==";
    s.crossOrigin="anonymous";
    s.onload=function(){window.PDFLib?resolve(window.PDFLib):reject(new Error("PDF library loaded but did not start. Reload and try again."))};
    s.onerror=function(){pdfLibPromise=null;reject(new Error("Could not download the PDF library code from cdnjs. Check your connection and try again. Your file was not sent anywhere."))};
    document.head.appendChild(s);
  });
  return pdfLibPromise;
}
function checkPdf(file){
  if(!file)return "Choose a PDF file first.";
  if(file.type&&file.type!=="application/pdf"&&!/\.pdf$/i.test(file.name))return file.name+" does not look like a PDF.";
  if(file.size>60*1048576)return file.name+" is over 60 MB. Split it first or use a desktop tool, browsers can run out of memory.";
  return null;
}
function pdfError(ex){
  var m=String(ex&&ex.message||ex);
  if(/encrypt/i.test(m))return "That PDF is password protected or encrypted, so it cannot be processed here. Remove the password in your PDF app first.";
  return "That PDF could not be read. It may be corrupt or use features this tool cannot handle. ("+m.slice(0,140)+")";
}

if(kind==="pdf-merge"){
  var mout=$("pdfMergeOut");clearOn(["pdfMergeFiles"],mout);
  $("pdfMergeForm").addEventListener("submit",function(e){
    e.preventDefault();var files=Array.prototype.slice.call($("pdfMergeFiles").files||[]);
    if(files.length>20){err(mout,"Merge up to 20 PDFs at a time.");return}if(files.reduce(function(a,f){return a+f.size},0)>150*1048576){err(mout,"Those PDFs total over 150 MB. Merge in smaller batches.");return}if(files.length<2){err(mout,"Choose at least two PDF files. They merge in the order listed in the file picker.");return}
    for(var i=0;i<files.length;i++){var p=checkPdf(files[i]);if(p){err(mout,p);return}}
    mout.innerHTML='<p class="muted">Merging '+files.length+" PDFs on this device...</p>";
    loadPdfLib().then(function(PDFLib){
      return PDFLib.PDFDocument.create().then(function(merged){
        var chain=Promise.resolve(),totalPages=0;
        files.forEach(function(f){
          chain=chain.then(function(){return f.arrayBuffer()}).then(function(buf){return PDFLib.PDFDocument.load(buf)}).then(function(doc){
            totalPages+=doc.getPageCount();if(totalPages>2000)throw new Error("Merged total is over 2000 pages.");
            return merged.copyPages(doc,doc.getPageIndices()).then(function(pages){pages.forEach(function(pg){merged.addPage(pg)})});
          });
        });
        return chain.then(function(){return merged.save()}).then(function(bytes){
          var blob=new Blob([bytes],{type:"application/pdf"});
          mout.innerHTML='<div class="result-box"><p><strong>Merged:</strong> '+files.length+" files, "+totalPages+" pages, "+esc(fmtBytes(blob.size))+'</p>'+
          '<p class="muted">Order: '+esc(files.map(function(f){return f.name}).join(", "))+'</p>'+
          '<div class="tool-actions"><button class="btn btn-primary" type="button" id="pdfMergeDl">Download merged PDF</button></div>'+
          '<p class="muted">Merged locally. Files were not uploaded.</p></div>';
          $("pdfMergeDl").addEventListener("click",function(){downloadBlob(blob,"merged.pdf")});
        });
      });
    }).catch(function(ex){err(mout,pdfError(ex))});
  });
}

if(kind==="pdf-split"){
  var sout=$("pdfSplitOut");
  function splitMode(){
    var mode=$("pdfSplitMode").value;
    $("pdfSplitRangeWrap").hidden=mode!=="extract";
    $("pdfSplitRange").value="1-3";
    sout.innerHTML='<p class="muted">'+(mode==="extract"?"Extract mode. Choose a PDF and the pages to keep, like 1-3, 5.":"Every page mode. Each page downloads as its own PDF, up to 30 pages.")+"</p>";
  }
  $("pdfSplitMode").addEventListener("change",splitMode);
  clearOn(["pdfSplitFile"],sout);
  $("pdfSplitForm").addEventListener("submit",function(e){
    e.preventDefault();var file=$("pdfSplitFile").files[0],p=checkPdf(file);
    if(p){err(sout,p);return}
    var mode=$("pdfSplitMode").value;
    sout.innerHTML='<p class="muted">Reading the PDF on this device...</p>';
    loadPdfLib().then(function(PDFLib){
      return file.arrayBuffer().then(function(buf){return PDFLib.PDFDocument.load(buf)}).then(function(doc){
        var total=doc.getPageCount();
        if(mode==="extract"){
          var pages=parsePageRanges($("pdfSplitRange").value,total);
          if(!pages){err(sout,"Enter pages within this PDF, which has "+total+" page"+(total===1?"":"s")+". Example: 1-3, 5");return}
          return PDFLib.PDFDocument.create().then(function(outDoc){
            return outDoc.copyPages(doc,pages.map(function(n){return n-1})).then(function(copied){
              copied.forEach(function(pg){outDoc.addPage(pg)});
              return outDoc.save().then(function(bytes){
                var blob=new Blob([bytes],{type:"application/pdf"});
                sout.innerHTML='<div class="result-box"><p><strong>Extracted:</strong> page'+(pages.length===1?"":"s")+" "+esc(pages.join(", "))+" of "+total+", "+esc(fmtBytes(blob.size))+'</p>'+
                '<div class="tool-actions"><button class="btn btn-primary" type="button" id="pdfSplitDl">Download extracted PDF</button></div>'+
                '<p class="muted">Done locally. The file was not uploaded.</p></div>';
                $("pdfSplitDl").addEventListener("click",function(){downloadBlob(blob,baseName(file.name)+"-pages.pdf")});
              });
            });
          });
        }
        if(total>30){err(sout,"This PDF has "+total+" pages. Every-page mode is capped at 30 downloads. Use Extract pages for a range instead.");return}
        var chain=Promise.resolve();
        for(var n=1;n<=total;n++)(function(pageNo){
          chain=chain.then(function(){return PDFLib.PDFDocument.create()}).then(function(outDoc){
            return outDoc.copyPages(doc,[pageNo-1]).then(function(copied){outDoc.addPage(copied[0]);return outDoc.save()}).then(function(bytes){
              downloadBlob(new Blob([bytes],{type:"application/pdf"}),baseName(file.name)+"-page-"+pageNo+".pdf");
            });
          });
        })(n);
        return chain.then(function(){
          sout.innerHTML='<div class="result-box"><p><strong>Done:</strong> '+total+" single-page PDFs downloading. If your browser asks, allow multiple downloads for this site.</p></div>";
        });
      });
    }).catch(function(ex){err(sout,pdfError(ex))});
  });
}

if(kind==="jpg-to-pdf"){
  var jout=$("jpgPdfOut");clearOn(["jpgPdfFiles","jpgPdfSize"],jout);
  $("jpgPdfForm").addEventListener("submit",function(e){
    e.preventDefault();var files=Array.prototype.slice.call($("jpgPdfFiles").files||[]);
    if(!files.length){err(jout,"Choose at least one JPG or PNG image.");return}
    if(files.length>40){err(jout,"Choose up to 40 images at a time.");return}if(files.some(function(f){return f.size>30*1048576})){err(jout,"Each image must be under 30 MB.");return}if(files.reduce(function(a,f){return a+f.size},0)>100*1048576){err(jout,"Those images total over 100 MB.");return}
    var size=$("jpgPdfSize").value;
    jout.innerHTML='<p class="muted">Building the PDF on this device...</p>';
    loadPdfLib().then(function(PDFLib){
      return PDFLib.PDFDocument.create().then(function(doc){
        var chain=Promise.resolve();
        files.forEach(function(f){
          chain=chain.then(function(){
            if(f.type==="image/jpeg"||f.type==="image/png"){
              return f.arrayBuffer().then(function(buf){return f.type==="image/jpeg"?doc.embedJpg(buf):doc.embedPng(buf)});
            }
            return loadImage(f).then(function(r){
              var canvas=drawToCanvas(r.img,r.width,r.height,true);
              return canvasBlob(canvas,"image/png").then(function(b){return b.arrayBuffer()}).then(function(buf){return doc.embedPng(buf)});
            });
          }).then(function(image){
            var pageW,pageH,margin=36;
            if(image.width>12000||image.height>12000||image.width*image.height>50000000)throw new Error("An image is over 50 megapixels.");if(size==="fit"){pageW=Math.min(image.width,1440);pageH=image.height*pageW/image.width;margin=0}
            else{var dims=size==="letter"?[612,792]:[595.28,841.89];var landscape=image.width>image.height;pageW=landscape?dims[1]:dims[0];pageH=landscape?dims[0]:dims[1]}
            var scale=Math.min((pageW-margin*2)/image.width,(pageH-margin*2)/image.height);
            var w=image.width*scale,h=image.height*scale;
            var page=doc.addPage([pageW,pageH]);
            page.drawImage(image,{x:(pageW-w)/2,y:(pageH-h)/2,width:w,height:h});
          });
        });
        return chain.then(function(){return doc.save()}).then(function(bytes){
          var blob=new Blob([bytes],{type:"application/pdf"});
          jout.innerHTML='<div class="result-box"><p><strong>PDF ready:</strong> '+files.length+" page"+(files.length===1?"":"s")+", "+esc(fmtBytes(blob.size))+'</p>'+
          '<div class="tool-actions"><button class="btn btn-primary" type="button" id="jpgPdfDl">Download PDF</button></div>'+
          '<p class="muted">Built locally. Images were not uploaded.</p></div>';
          $("jpgPdfDl").addEventListener("click",function(){downloadBlob(blob,"images.pdf")});
        });
      });
    }).catch(function(ex){err(jout,ex.message||"Could not build that PDF. Check the images and try again.")});
  });
}

if(kind==="exif"){
  var eout=$("exifOut");clearOn(["exifFile","exifFormat"],eout,"Changed. Press View metadata or Remove metadata for a fresh result.");
  function exifFile(){var f=$("exifFile").files[0];if(!f){err(eout,"Choose an image first, ideally a JPG from a phone or camera.");return null}if(f.size>30*1048576){err(eout,"That image is over 30 MB.");return null}return f}
  $("exifViewBtn").addEventListener("click",function(){
    var file=exifFile();if(!file)return;
    eout.innerHTML='<p class="muted">Reading metadata on this device...</p>';
    file.arrayBuffer().then(function(buf){
      var data=parseExif(buf),keys=Object.keys(data);
      var rows='<tr><th>File</th><td>'+esc(file.name)+"</td></tr><tr><th>Size</th><td>"+esc(fmtBytes(file.size))+"</td></tr><tr><th>Type</th><td>"+esc(file.type||"unknown")+"</td></tr>";
      keys.forEach(function(k){rows+="<tr><th>"+esc(k)+"</th><td>"+esc(data[k])+"</td></tr>"});
      var gps=data["GPS latitude"]?'<p class="form-error"><strong>Location found.</strong> This photo carries GPS coordinates. Remove metadata before sharing it publicly.</p>':"";
      eout.innerHTML='<div class="result-box">'+gps+'<table class="result-table">'+rows+"</table>"+
      (keys.length?"":'<p class="muted">No common EXIF tags found. PNG and WebP files, screenshots and already cleaned photos often have none. This viewer reads common JPEG EXIF tags.</p>')+
      '<p class="muted">Read locally. The photo was not uploaded.</p></div>';
    }).catch(function(){err(eout,"That file could not be read.")});
  });
  $("exifRemoveBtn").addEventListener("click",function(){
    var file=exifFile();if(!file)return;
    var format=$("exifFormat").value;
    eout.innerHTML='<p class="muted">Removing metadata on this device...</p>';
    loadImage(file).then(function(r){
      var canvas=drawToCanvas(r.img,r.width,r.height,format==="image/jpeg");
      return canvasBlob(canvas,format,0.95).then(function(blob){
        eout.innerHTML='<div class="result-box"><p><strong>Clean copy ready:</strong> '+esc(fmtBytes(blob.size))+", "+r.width+" x "+r.height+'</p>'+
        '<div class="tool-actions"><button class="btn btn-primary" type="button" id="exifDl">Download clean image</button></div>'+
        '<p class="muted">The image was re-encoded from pixels only, so EXIF, GPS and camera details are not carried over. Quality is kept high, but re-encoding JPG is not bit-identical to the original.</p></div>';
        $("exifDl").addEventListener("click",function(){downloadBlob(blob,baseName(file.name)+"-clean."+EXT[format])});
      });
    }).catch(function(ex){err(eout,ex.message)});
  });
}

if(kind==="http-headers"){
  var hout=$("headersOut");
  function headersMode(){
    var mode=$("headersMode").value;
    $("headersUrlWrap").hidden=mode!=="url";
    $("headersPasteWrap").hidden=mode!=="paste";
    if(mode==="url"){$("headersUrl").value="https://example.com";hout.innerHTML='<p class="muted">URL mode. Browsers can only read headers when the site allows cross-origin access, see the guide. Paste mode always works.</p>'}
    else{$("headersPaste").value="";hout.innerHTML='<p class="muted">Paste mode. Run curl -I on the address, then paste the full output here.</p>'}
  }
  $("headersMode").addEventListener("change",headersMode);
  function renderHeaders(status,headers,note){
    var verdict=headerVerdict(headers);
    var rows=headers.map(function(h){return "<tr><th>"+esc(h.name)+"</th><td>"+esc(h.value)+"</td></tr>"}).join("");
    var checks=verdict.map(function(v){return "<li>"+(v.present?"Present: ":"Missing: ")+"<code>"+esc(v.name)+"</code></li>"}).join("");
    var present=verdict.filter(function(v){return v.present}).length;
    hout.innerHTML='<div class="result-box">'+(status?'<p><strong>Status:</strong> <code>'+esc(status)+"</code></p>":"")+
    '<p><strong>Security headers:</strong> '+present+" of "+verdict.length+" present. Missing is not automatically unsafe, it depends on the site, but HSTS and X-Content-Type-Options are expected on most HTTPS sites.</p>"+
    '<ul class="plain-list">'+checks+"</ul>"+
    (rows?'<table class="result-table">'+rows+"</table>":'<p class="muted">No individual headers were exposed to the browser.</p>')+
    (note?'<p class="muted">'+esc(note)+"</p>":"")+"</div>";
  }
  $("headersForm").addEventListener("submit",function(e){
    e.preventDefault();var mode=$("headersMode").value;
    if(mode==="paste"){
      var parsed=parseHeaders($("headersPaste").value);
      if(!parsed.headers.length&&!parsed.status){err(hout,"Paste header output first, one header per line, like the output of curl -I https://example.com");return}
      renderHeaders(parsed.status,parsed.headers,"Analysed locally from what you pasted. Nothing was sent anywhere.");
      return;
    }
    var raw=$("headersUrl").value.trim();
    if(!/^https?:\/\//i.test(raw))raw="https://"+raw;
    var url;try{url=new URL(raw)}catch(ex){err(hout,"Enter a valid web address like https://example.com");return}
    $("headersUrl").value=url.href;
    hout.innerHTML='<p class="muted">Asking '+esc(url.hostname)+" from your browser...</p>";
    fetch(url.href,{method:"HEAD",mode:"cors",redirect:"follow"}).then(function(res){
      var headers=[];res.headers.forEach(function(v,k){headers.push({name:k,value:v})});
      renderHeaders(res.status+" "+res.statusText,headers,"Only headers the site exposes to browsers are listed. That is a browser security rule, not a fault in the site.");
    }).catch(function(){
      var cmd="curl -I '"+url.href.replace(/'/g,"'\\''")+"'";
      hout.innerHTML='<div class="result-box"><p class="form-error"><strong>The browser could not read headers for '+esc(url.hostname)+'.</strong></p>'+
      '<p>Most sites do not allow other websites to read their response headers (the CORS rule), so a static page like this cannot fetch them directly. That does not mean the site is down.</p>'+
      '<p>Run this in a terminal, then switch to Paste headers mode above:</p><p><code>'+esc(cmd)+"</code> "+copyBtn(cmd,"Copy command")+"</p></div>";
    });
  });
}

if(kind==="contrast"){
  var cout=$("contrastOut");
  function syncColor(which){
    if(which==="fg")$("contrastFgHex").value=$("contrastFg").value;
    else $("contrastBgHex").value=$("contrastBg").value;
    runContrast();
  }
  function runContrast(){
    var fg=$("contrastFgHex").value.trim(),bg=$("contrastBgHex").value.trim();
    var ratio=contrastRatio(fg,bg);
    if(ratio===null){err(cout,"Enter colours as hex like #0f766e.");return}
    function badge(label,need){return "<li>"+label+": <strong>"+(ratio>=need?"Pass":"Fail")+"</strong> (needs "+need+":1)</li>"}
    cout.innerHTML='<div class="result-box"><p><strong>Contrast ratio:</strong> '+ratio.toFixed(2)+':1</p>'+
    '<div class="contrast-preview" style="background:'+esc(bg)+";color:"+esc(fg)+'"><p><strong>Preview text</strong> in your colours. The quick brown fox jumps over the lazy dog.</p></div>'+
    '<ul class="plain-list">'+badge("AA normal text",4.5)+badge("AA large text",3)+badge("AAA normal text",7)+badge("AAA large text",4.5)+"</ul>"+
    '<p class="muted">WCAG 2.1 ratios. Large text means about 18pt, or 14pt bold, and up.</p></div>';
  }
  $("contrastFg").addEventListener("input",function(){syncColor("fg")});
  $("contrastBg").addEventListener("input",function(){syncColor("bg")});
  $("contrastFgHex").addEventListener("input",function(){var v=$("contrastFgHex").value.trim();if(hexToRgb(v))$("contrastFg").value=v.charAt(0)==="#"?v:"#"+v;runContrast()});
  $("contrastBgHex").addEventListener("input",function(){var v=$("contrastBgHex").value.trim();if(hexToRgb(v))$("contrastBg").value=v.charAt(0)==="#"?v:"#"+v;runContrast()});
  $("contrastSwap").addEventListener("click",function(){
    var f=$("contrastFgHex").value;$("contrastFgHex").value=$("contrastBgHex").value;$("contrastBgHex").value=f;
    $("contrastFg").value=$("contrastFgHex").value;$("contrastBg").value=$("contrastBgHex").value;runContrast();
  });
  runContrast();
}

if(kind==="unit-converter"){
  var uout=$("unitOut");
  var DEFAULTS={length:["km","mile"],weight:["kg","pound"],data:["GB","GiB"],speed:["km/h","mph"],area:["acre","hectare"],volume:["litre","gallon"],temperature:["Celsius","Fahrenheit"]};
  function fillUnits(){
    var cat=$("unitCat").value,names=Object.keys(UNITS[cat].units);
    [$("unitFrom"),$("unitTo")].forEach(function(sel){
      sel.innerHTML=names.map(function(n){return '<option value="'+esc(n)+'">'+esc(n)+"</option>"}).join("");
    });
    $("unitFrom").value=DEFAULTS[cat][0];$("unitTo").value=DEFAULTS[cat][1];
    $("unitValue").value=cat==="temperature"?"37":"1";
    runUnit();
  }
  function runUnit(){
    var cat=$("unitCat").value,v=Number($("unitValue").value),from=$("unitFrom").value,to=$("unitTo").value;
    if($("unitValue").value.trim()===""||!isFinite(v)){err(uout,"Enter a number to convert.");return}
    var r=unitConvert(cat,v,from,to);
    if(r===null){err(uout,"That conversion is not available.");return}
    uout.innerHTML='<div class="result-box"><p><strong>'+esc(num(v,6))+" "+esc(from)+" = "+esc(num(r,6))+" "+esc(to)+"</strong> "+copyBtn(num(r,6),"Copy result")+"</p>"+
    (cat==="data"?'<p class="muted">GB is decimal (1000 based, how drive makers label). GiB is binary (1024 based, how Windows reports). That gap is why a 500 GB drive shows about 465 GiB.</p>':"")+"</div>";
  }
  $("unitCat").addEventListener("change",fillUnits);
  ["unitValue","unitFrom","unitTo"].forEach(function(id){$(id).addEventListener("input",runUnit);$(id).addEventListener("change",runUnit)});
  $("unitSwap").addEventListener("click",function(){var f=$("unitFrom").value;$("unitFrom").value=$("unitTo").value;$("unitTo").value=f;runUnit()});
  fillUnits();
}

if(kind==="percentage"){
  var pout=$("pctOut");
  var PCT={
    of:{a:"Percent (%)",b:"Of number",av:"15",bv:"200",label:function(a,b,r){return num(a)+"% of "+num(b)+" = "+num(r)}},
    isWhat:{a:"Part",b:"Whole",av:"45",bv:"200",label:function(a,b,r){return num(a)+" is "+num(r)+"% of "+num(b)}},
    change:{a:"Old value",b:"New value",av:"200",bv:"250",label:function(a,b,r){return "Change from "+num(a)+" to "+num(b)+" = "+num(r)+"%"}},
    increase:{a:"Starting number",b:"Increase by (%)",av:"200",bv:"15",label:function(a,b,r){return num(a)+" increased by "+num(b)+"% = "+num(r)}},
    decrease:{a:"Starting number",b:"Decrease by (%)",av:"200",bv:"15",label:function(a,b,r){return num(a)+" decreased by "+num(b)+"% = "+num(r)}}
  };
  function pctMode(){
    var cfg=PCT[$("pctMode").value];
    $("pctALabel").textContent=cfg.a;$("pctBLabel").textContent=cfg.b;
    $("pctA").value=cfg.av;$("pctB").value=cfg.bv;runPct();
  }
  function runPct(){
    var mode=$("pctMode").value,a=Number($("pctA").value),b=Number($("pctB").value);
    if($("pctA").value.trim()===""||$("pctB").value.trim()===""||!isFinite(a)||!isFinite(b)){err(pout,"Enter both numbers.");return}
    var r=percentCalc(mode,a,b);
    if(r===null){err(pout,mode==="change"?"Old value cannot be zero for a percentage change.":"The whole cannot be zero.");return}
    pout.innerHTML='<div class="result-box"><p><strong>'+esc(PCT[mode].label(a,b,r))+"</strong> "+copyBtn(num(r),"Copy result")+"</p></div>";
  }
  $("pctMode").addEventListener("change",pctMode);
  ["pctA","pctB"].forEach(function(id){$(id).addEventListener("input",runPct)});
  pctMode();
}

if(kind==="emi"){
  var emiOut=$("emiOut");
  function runEmi(){
    var principal=Number($("emiPrincipal").value),rate=Number($("emiRate").value),tenure=Number($("emiTenure").value);
    var months=$("emiTenureUnit").value==="years"?Math.round(tenure*12):Math.round(tenure);
    if(!(principal>0)||!(rate>=0&&rate<=60)||!(months>=1&&months<=600)){err(emiOut,"Enter a loan amount above zero, a yearly rate from 0 to 60, and a tenure up to 50 years.");return}
    var r=emiCalc(principal,rate,months);
    var rows="",balance=principal,monthlyRate=rate/1200,yearInterest=0,yearPrincipal=0;
    for(var m=1;m<=months;m++){
      var interest=balance*monthlyRate,principalPart=r.emi-interest;
      if(m===months){principalPart=balance}
      balance-=principalPart;yearInterest+=interest;yearPrincipal+=principalPart;
      if(m%12===0||m===months){rows+="<tr><th>Year "+Math.ceil(m/12)+"</th><td>"+esc(inr(yearPrincipal))+"</td><td>"+esc(inr(yearInterest))+"</td><td>"+esc(inr(Math.max(0,balance)))+"</td></tr>";yearInterest=0;yearPrincipal=0}
    }
    emiOut.innerHTML='<div class="result-box"><p><strong>Monthly EMI: '+esc(inr(r.emi))+"</strong> "+copyBtn(r.emi.toFixed(2),"Copy EMI")+"</p>"+
    "<p>Total interest: "+esc(inr(r.interest))+"<br>Total payable: "+esc(inr(r.total))+" over "+months+" months</p>"+
    '<table class="result-table"><tr><th>Period</th><th>Principal paid</th><th>Interest paid</th><th>Balance left</th></tr>'+rows+"</table>"+
    '<p class="muted">Reducing balance method, monthly rests. Processing fees, insurance and prepayments are not included, so the bank figure can differ a little.</p></div>';
  }
  ["emiPrincipal","emiRate","emiTenure","emiTenureUnit"].forEach(function(id){$(id).addEventListener("input",runEmi);$(id).addEventListener("change",runEmi)});
  runEmi();
}

if(kind==="gst"){
  var gout=$("gstOut");
  function runGst(){
    var amount=Number($("gstAmount").value),rateSel=$("gstRate").value;
    $("gstCustomWrap").hidden=rateSel!=="custom";
    var rate=rateSel==="custom"?Number($("gstCustom").value):Number(rateSel);
    if(!(amount>=0)||!(rate>=0&&rate<=100)){err(gout,"Enter an amount of zero or more and a GST rate from 0 to 100.");return}
    var mode=$("gstMode").value,place=$("gstPlace").value,r=gstCalc(amount,rate,mode);
    var split=place==="intra"
      ?"CGST ("+num(rate/2)+"%) "+inr(r.gst/2)+"<br>SGST ("+num(rate/2)+"%) "+inr(r.gst/2)
      :"IGST ("+num(rate)+"%) "+inr(r.gst);
    gout.innerHTML='<div class="result-box"><p><strong>'+(mode==="add"?"Total with GST: ":"Base amount before GST: ")+esc(inr(mode==="add"?r.total:r.base))+"</strong></p>"+
    "<p>Base amount: "+esc(inr(r.base))+"<br>"+split+"<br>Total GST: "+esc(inr(r.gst))+"<br>Invoice total: "+esc(inr(r.total))+"</p>"+
    '<p class="muted">Within the same state GST splits into CGST plus SGST. Between states it is IGST. Confirm the slab for your goods or service, rates change by notification.</p></div>';
  }
  ["gstAmount","gstRate","gstCustom","gstMode","gstPlace"].forEach(function(id){$(id).addEventListener("input",runGst);$(id).addEventListener("change",runGst)});
  runGst();
}

if(kind==="speaker-test"){
  var spOut=$("speakerOut"),audioCtx=null,osc=null,gainNode=null,stopTimer=null;
  function stopTone(msg){
    if(stopTimer){clearTimeout(stopTimer);stopTimer=null}
    if(osc){try{osc.stop()}catch(e){}osc.disconnect();osc=null}
    if(gainNode){gainNode.disconnect();gainNode=null}
    if(msg)spOut.innerHTML='<p class="muted">'+esc(msg)+"</p>";
  }
  ["speakerChannel","speakerTone","speakerVolume"].forEach(function(id){$(id).addEventListener("change",function(){stopTone("Changed. Press Play tone for a fresh test.")})});
  $("speakerVolume").addEventListener("input",function(){$("speakerVolumeVal").textContent=$("speakerVolume").value+"%"});
  $("speakerStop").addEventListener("click",function(){stopTone("Stopped.")});
  $("speakerPlay").addEventListener("click",function(){
    stopTone();
    var AC=window.AudioContext||window.webkitAudioContext;
    if(!AC){err(spOut,"This browser does not support Web Audio, so it cannot play test tones.");return}
    audioCtx=audioCtx||new AC();
    if(audioCtx.state==="suspended")audioCtx.resume();
    var channel=$("speakerChannel").value,tone=$("speakerTone").value;
    osc=audioCtx.createOscillator();gainNode=audioCtx.createGain();
    gainNode.gain.value=Math.min(0.5,Number($("speakerVolume").value)/100*0.5);
    var dest=gainNode;
    if(audioCtx.createStereoPanner&&(channel==="left"||channel==="right")){
      var panner=audioCtx.createStereoPanner();panner.pan.value=channel==="left"?-1:1;
      gainNode.connect(panner);dest=panner;
    }
    osc.connect(gainNode);dest.connect(audioCtx.destination);
    var now=audioCtx.currentTime;
    if(tone==="sweep"){osc.frequency.setValueAtTime(100,now);osc.frequency.exponentialRampToValueAtTime(8000,now+3)}
    else osc.frequency.value=Number(tone);
    osc.start();
    spOut.innerHTML='<div class="result-box"><p><strong>Playing:</strong> '+(tone==="sweep"?"100 Hz to 8 kHz sweep":esc(tone)+" Hz tone")+", "+esc(channel)+" channel, for 3 seconds.</p>"+
    '<p class="muted">Left and right only separate on stereo speakers or headphones. If both sides sound the same, check mono audio in your system settings. Keep volume moderate, test tones are piercing.</p></div>';
    stopTimer=setTimeout(function(){stopTone("Finished. Try the other channel to compare.")},3000);
  });
}

if(kind==="refresh-rate"){
  var rfOut=$("refreshOut"),running=false;
  $("refreshBtn").addEventListener("click",function(){
    if(running)return;running=true;
    var btn=$("refreshBtn");btn.disabled=true;btn.textContent="Measuring...";
    rfOut.innerHTML='<p class="muted">Measuring for about 3 seconds. Keep this tab in front and do not switch apps.</p>';
    var frames=[],last=null,start=null;
    function tick(t){
      if(start===null){start=t;last=t;requestAnimationFrame(tick);return}
      frames.push(t-last);last=t;
      if(t-start<3000){requestAnimationFrame(tick);return}
      running=false;btn.disabled=false;btn.textContent="Measure again";
      var sorted=frames.slice().sort(function(a,b){return a-b});
      var median=sorted[Math.floor(sorted.length/2)];
      var avg=frames.reduce(function(a,b){return a+b},0)/frames.length;
      var fps=1000/median;
      var nearest=[30,48,60,75,90,120,144,165,240].reduce(function(best,v){return Math.abs(v-fps)<Math.abs(best-fps)?v:best},60);
      rfOut.innerHTML='<div class="result-box"><p><strong>About '+Math.round(fps)+" Hz</strong> (closest common rate "+nearest+" Hz)</p>"+
      "<p>Frames measured: "+frames.length+"<br>Median frame time: "+median.toFixed(2)+" ms<br>Average frame time: "+avg.toFixed(2)+" ms<br>Slowest frame: "+Math.max.apply(null,frames).toFixed(1)+" ms</p>"+
      '<p class="muted">This measures how often the browser can draw, which is capped by your display refresh rate and by battery saver or background limits. It is a good estimate, not a lab measurement.</p></div>';
    }
    requestAnimationFrame(tick);
  });
}

if(kind==="printer-test"){
  var prOut=$("printerOut");
  function sheetHtml(){
    var paper=$("printerPaper").value,pattern=$("printerPattern").value;
    var bars=["#000000","#ff0000","#00a651","#0066cc","#ffcc00","#ff00aa","#00cccc","#888888"].map(function(c){return '<span style="display:inline-block;width:12%;height:46px;background:'+c+'"></span>'}).join("");
    var grey=[0,15,30,45,60,75,90,100].map(function(p){var v=Math.round(255*(1-p/100));return '<span style="display:inline-block;width:12%;height:34px;background:rgb('+v+","+v+","+v+')"></span>'}).join("");
    return '<div class="print-sheet" id="printSheet"><h2>NoteDesk Printer Test Page</h2>'+
    '<p>Paper: '+esc(paper==="letter"?"US Letter":"A4")+" &middot; Pattern: "+esc(pattern)+'</p>'+
    (pattern!=="text"?'<p>'+bars+"</p><p>"+grey+"</p>":"")+
    '<p style="font-size:28px">ABCDEFGHIJKLMNOPQRSTUVWXYZ</p><p style="font-size:20px">abcdefghijklmnopqrstuvwxyz 0123456789</p>'+
    '<p style="font-size:12px">Small text 12px: check for smudging, missing lines and faint patches.</p>'+
    '<p style="font-size:10px">Smaller text 10px: The quick brown fox jumps over the lazy dog.</p>'+
    '<div style="border:2px solid #000;height:120px;position:relative"><span style="position:absolute;left:6px;top:4px">Top left</span><span style="position:absolute;right:6px;top:4px">Top right</span><span style="position:absolute;left:6px;bottom:4px">Bottom left</span><span style="position:absolute;right:6px;bottom:4px">Bottom right</span><span style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)">Centre</span></div>'+
    '<p>Check: colours solid with no white streaks, grey steps separate, text sharp, border straight and evenly spaced from the paper edges.</p></div>';
  }
  function renderSheet(){
    prOut.innerHTML='<div class="result-box">'+sheetHtml()+
    '<div class="tool-actions"><button class="btn btn-primary" type="button" id="printerPrint">Print test page</button>'+
    '<button class="btn" type="button" id="printerPng">Download PNG</button></div>'+
    '<p class="muted">Print at 100 percent scale, actual size, with background graphics on so the colour bars print.</p></div>';
    $("printerPrint").addEventListener("click",function(){window.print()});
    $("printerPng").addEventListener("click",function(){
      var c=document.createElement("canvas");c.width=1240;c.height=1754;var x=c.getContext("2d");
      x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.fillStyle="#000";
      x.font="bold 54px sans-serif";x.fillText("NoteDesk Printer Test Page",70,100);
      var cols=["#000","#f00","#00a651","#06c","#fc0","#f0a","#0cc","#888"];
      cols.forEach(function(col,i){x.fillStyle=col;x.fillRect(70+i*138,160,130,110)});
      x.fillStyle="#000";x.font="64px sans-serif";x.fillText("ABCDEFGHIJKLMNOPQRSTUVWXYZ",70,420);
      x.font="48px sans-serif";x.fillText("abcdefghijklmnopqrstuvwxyz 0123456789",70,510);
      x.font="30px sans-serif";x.fillText("Small text: check smudging and faint patches.",70,600);
      x.lineWidth=5;x.strokeRect(70,680,1100,420);
      x.font="32px sans-serif";x.fillText("Top left",90,730);x.fillText("Centre",560,900);x.fillText("Bottom right",920,1070);
      x.font="30px sans-serif";x.fillText("Colours solid, grey steps separate, text sharp, border straight.",70,1220);
      canvasBlob(c,"image/png").then(function(b){downloadBlob(b,"printer-test-page.png")});
    });
  }
  ["printerPaper","printerPattern"].forEach(function(id){$(id).addEventListener("change",renderSheet)});
  renderSheet();
}
})();
