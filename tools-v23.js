"use strict";
/* NoteDesk Version 23 PDF suite. Original code. Files process locally.
   pdf-lib and pdf.js library code loads from cdnjs with SRI hashes. */
(function(){
function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?"":s).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})}
function fmt(n){if(n<1024)return n+" B";if(n<1048576)return(n/1024).toFixed(1)+" KB";return(n/1048576).toFixed(2)+" MB"}
function base(name){return String(name||"document").replace(/\.[^.]*$/,"").replace(/[^\w-]+/g,"-")||"document"}
function dl(blob,name){var a=document.createElement("a");a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();setTimeout(function(){URL.revokeObjectURL(a.href);a.remove()},900)}
function parseRanges(text,total,allowDup){
 var s=String(text||"").trim();if(!s||s.length>10000)return null;var out=[],seen={};
 for(var part of s.split(",")){part=part.trim();var m=part.match(/^(\d+)\s*-\s*(\d+)$/),o=part.match(/^(\d+)$/);
  if(m){var a=+m[1],b=+m[2];if(a<1||b<a||b>total)return null;for(var n=a;n<=b;n++){if(allowDup||!seen[n]){seen[n]=1;out.push(n)}}}
  else if(o){var v=+o[1];if(v<1||v>total)return null;if(allowDup||!seen[v]){seen[v]=1;out.push(v)}}
  else return null}
 return out.length&&out.length<=2000?out:null}
function parseOrder(text,total){return parseRanges(text,total,true)}
window.NoteDeskV23={parseRanges:parseRanges,parseOrder:parseOrder,fmtBytes:fmt};
var form=$("pdf23Form");if(!form)return;
var kind=form.getAttribute("data-pdf23"),out=$("pdf23Out");
form.addEventListener("input",function(){out.innerHTML='<p class="muted">Changed. Run it again for a fresh result.</p>'});
form.addEventListener("change",function(){out.innerHTML='<p class="muted">Changed. Run it again for a fresh result.</p>'});
function val(name){var el=form.querySelector('[name="'+name+'"]');return el?el.value.trim():""}
function loadScript(src,integrity){return new Promise(function(res,rej){var s=document.createElement("script");s.src=src;s.integrity=integrity;s.crossOrigin="anonymous";s.onload=res;s.onerror=function(){rej(new Error("Could not download library code from cdnjs. Check connection. Your file was not sent anywhere."))};document.head.appendChild(s)})}
var libP=null,jsP=null;
function pdfLib(){if(window.PDFLib)return Promise.resolve(window.PDFLib);if(!libP)libP=loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js","sha512-z8IYLHO8bTgFqj+yrPyIJnzBDf7DDhWwiEsk4sY+Oe6J2M+WQequeGS7qioI5vT6rXgVRb4K1UVQC5ER7MKzKQ==").then(function(){return window.PDFLib});return libP}
function pdfJs(){if(window.pdfjsLib)return Promise.resolve(window.pdfjsLib);if(!jsP)jsP=loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js","sha512-q+4liFwdPC/bNdhUpZx6aXDx/h77yEQtn4I1slHydcbZK34nLaR3cAeYSJshoxIOq3mjEf7xJE8YWIUHMn+oCQ==").then(function(){window.pdfjsLib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";return window.pdfjsLib});return jsP}
function check(file){if(!file)return"Choose a PDF file first.";if(!/\.pdf$/i.test(file.name)&&file.type!=="application/pdf")return file.name+" does not look like a PDF.";if(file.size>60*1048576)return"File is over 60 MB. Split it first.";return null}
function resultPdf(bytes,name,note){var blob=new Blob([bytes],{type:"application/pdf"});out.innerHTML='<p><strong>Done.</strong> '+esc(note||"")+' Size '+fmt(blob.size)+'.</p><p><button class="btn btn-primary" type="button" id="pdf23Dl">Download PDF</button></p>';$("pdf23Dl").onclick=function(){dl(blob,name)}}
function pagesOrAll(text,total){if(total>2000)return null;if(!text)return Array.from({length:total},function(_,i){return i+1});return parseRanges(text,total)}
async function renderPages(file,scale,gray){
 var lib=await pdfJs(),buf=await file.arrayBuffer(),doc=await lib.getDocument({data:buf,isEvalSupported:false,enableScripting:false}).promise,pages=[];if(doc.numPages>200)throw new Error("Raster tools are capped at 200 pages so the browser does not run out of memory. Split the PDF first.");
 for(var i=1;i<=doc.numPages;i++){var page=await doc.getPage(i),baseVp=page.getViewport({scale:1}),fit=Math.min(scale,10000/Math.max(baseVp.width,baseVp.height),Math.sqrt(40000000/(baseVp.width*baseVp.height))),vp=page.getViewport({scale:fit}),c=document.createElement("canvas");c.width=vp.width;c.height=vp.height;var ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,c.width,c.height);await page.render({canvasContext:ctx,viewport:vp}).promise;
  if(gray){var im=ctx.getImageData(0,0,c.width,c.height),d=im.data;for(var j=0;j<d.length;j+=4){var g=0.299*d[j]+0.587*d[j+1]+0.114*d[j+2];d[j]=d[j+1]=d[j+2]=g}ctx.putImageData(im,0,0)}
  pages.push({canvas:c,width:baseVp.width,height:baseVp.height})}
 return pages}
function canvasBlob(c,type,q){return new Promise(function(r){c.toBlob(r,type,q)})}
async function rebuildFromImages(file,scale,quality,gray){
 var pages=await renderPages(file,scale,gray),PDFLib=await pdfLib(),doc=await PDFLib.PDFDocument.create();
 for(var p of pages){var blob=await canvasBlob(p.canvas,"image/jpeg",quality),bytes=new Uint8Array(await blob.arrayBuffer()),img=await doc.embedJpg(bytes),page=doc.addPage([p.width,p.height]);page.drawImage(img,{x:0,y:0,width:p.width,height:p.height})}
 return doc.save({useObjectStreams:true})}
/* signature drawing */
var sig=$("pdf23Sig"),sigDrawn=false;
if(sig){var sctx=sig.getContext("2d");sctx.lineWidth=3;sctx.lineCap="round";sctx.strokeStyle="#111";var down=false,last=null;
 function pos(e){var r=sig.getBoundingClientRect();return{x:(e.clientX-r.left)*sig.width/r.width,y:(e.clientY-r.top)*sig.height/r.height}}
 sig.addEventListener("pointerdown",function(e){down=true;last=pos(e);sig.setPointerCapture(e.pointerId)});
 sig.addEventListener("pointermove",function(e){if(!down)return;var p=pos(e);sctx.beginPath();sctx.moveTo(last.x,last.y);sctx.lineTo(p.x,p.y);sctx.stroke();last=p;sigDrawn=true});
 sig.addEventListener("pointerup",function(){down=false});
 $("pdf23SigClear").onclick=function(){sctx.clearRect(0,0,sig.width,sig.height);sigDrawn=false}}
async function checkDocx(file){var buf=await file.arrayBuffer(),v=new DataView(buf),n=buf.byteLength;for(var i=n-22;i>=Math.max(0,n-66000);i--){if(v.getUint32(i,true)===0x06054b50){var count=v.getUint16(i+10,true),off=v.getUint32(i+16,true);if(count>2000)throw new Error("That DOCX has too many parts.");var total=0;for(var k=0;k<count;k++){if(off+46>n||v.getUint32(off,true)!==0x02014b50)break;total+=v.getUint32(off+24,true);if(total>100*1048576)throw new Error("That DOCX expands too large to process safely.");off+=46+v.getUint16(off+28,true)+v.getUint16(off+30,true)+v.getUint16(off+32,true)}return buf}}throw new Error("That file is not a valid DOCX (zip) file.")}
form.addEventListener("submit",async function(e){e.preventDefault();out.innerHTML='<p class="muted">Working on this device...</p>';
 try{

  if(kind==="word-to-pdf"||kind==="pdf-to-word"){
   var wfile=$("pdf23File").files[0];if(!wfile)throw new Error("Choose a file first.");if(wfile.size>60*1048576)throw new Error("File is over 60 MB.");
   if(kind==="word-to-pdf"){
    if(!/\.docx$/i.test(wfile.name))throw new Error("Only .docx is supported. Old .doc files must be saved as .docx in Word first.");
    if(!window.mammoth)await loadScript("https://cdn.jsdelivr.net/npm/mammoth@1.12.0/mammoth.browser.min.js","sha512-5yXJREg8WYqqRUEg8GN4T3arZm8jvp3ETT2M7i6VQAELoXTComkRbK168NTCKlHWUjMh0KQ/xvM4Ruouy4Y/9A==");
    var conv=await window.mammoth.convertToHtml({arrayBuffer:await checkDocx(wfile)},{convertImage:window.mammoth.images.imgElement(function(){return{src:""}})});if(conv.value.length>5000000)throw new Error("That document is too large to convert here.");
    var holder=document.createElement("template");holder.innerHTML=conv.value;holder=holder.content;
    var blocks=[];holder.querySelectorAll("h1,h2,h3,p,li,tr").forEach(function(el){
      var txt=el.tagName==="TR"?Array.from(el.children).map(function(c){return c.textContent.trim()}).join(" | "):el.textContent.trim();
      if(txt)blocks.push({text:(el.tagName==="LI"?"- ":"")+txt,head:/^H[123]$/.test(el.tagName)})});
    if(!blocks.length)throw new Error("No readable text found in that DOCX.");
    var PDFLibW=await pdfLib(),docW=await PDFLibW.PDFDocument.create(),fontW=await docW.embedFont(PDFLibW.StandardFonts.Helvetica),boldW=await docW.embedFont(PDFLibW.StandardFonts.HelveticaBold);
    var pageW=docW.addPage([595,842]),yW=790;
    function wrap(text,size,font){var words=text.split(/\s+/),lines=[],line="";words.forEach(function(w){if(font.widthOfTextAtSize(line+" "+w,size)>495&&line){lines.push(line);line=w}else line=line?line+" "+w:w});if(line)lines.push(line);return lines}
    for(var bl of blocks){var size=bl.head?16:11,font=bl.head?boldW:fontW;
      for(var line of wrap(bl.text.replace(/[^\x20-\x7E]/g,"?"),size,font)){if(yW<50){pageW=docW.addPage([595,842]);yW=790}pageW.drawText(line,{x:50,y:yW,size:size,font:font});yW-=size+6}
      yW-=bl.head?8:5}
    resultPdf(await docW.save(),base(wfile.name)+".pdf","Converted locally with simplified formatting. Check layout before sending.");return}
   if(!/\.pdf$/i.test(wfile.name))throw new Error("Choose a PDF file.");
   var libW=await pdfJs(),pdfW=await libW.getDocument({data:await wfile.arrayBuffer(),isEvalSupported:false,enableScripting:false}).promise,paras=[];if(pdfW.numPages>2000)throw new Error("Capped at 2000 pages here.");
   for(var pi=1;pi<=pdfW.numPages;pi++){var pg=await pdfW.getPage(pi),tc=await pg.getTextContent(),rows={};
     tc.items.forEach(function(it){var y=Math.round(it.transform[5]/4)*4;(rows[y]=rows[y]||[]).push(it)});
     Object.keys(rows).map(Number).sort(function(a,b){return b-a}).forEach(function(y){var line=rows[y].sort(function(a,b){return a.transform[4]-b.transform[4]}).map(function(i){return i.str}).join(" ").replace(/\s+/g," ").trim();if(line)paras.push(line)});
     paras.push("")}
   if(paras.join("").length>5000000)throw new Error("Extracted text is too large here.");if(!paras.join("").trim())throw new Error("No selectable text found. This scanned PDF needs OCR, which this tool does not do.");
   if(!window.docx)await loadScript("https://cdn.jsdelivr.net/npm/docx@9.0.0/build/index.umd.min.js","sha512-NCFgKteJvtKU9+yzilZ3GnApJljyGyc1p46mFrt3qstcZcch15AxFQ7Bu2AR7N0I9Wbssw6sj5i2ryvHqStpsA==");
   var D=window.docx,docX=new D.Document({sections:[{children:paras.map(function(t){return new D.Paragraph({children:[new D.TextRun(t)]})})}]});
   var blobX=await D.Packer.toBlob(docX);
   out.innerHTML='<p><strong>Done.</strong> Editable DOCX created locally. Layout is simplified, check before sending.</p><p><button class="btn btn-primary" type="button" id="pdf23Dl">Download DOCX</button></p>';
   $("pdf23Dl").onclick=function(){dl(blobX,base(wfile.name)+".docx")};return}
  if(kind==="html-text-to-pdf"){
   var PDFLib0=await pdfLib(),doc0=await PDFLib0.PDFDocument.create(),font=await doc0.embedFont(PDFLib0.StandardFonts.Helvetica),bold=await doc0.embedFont(PDFLib0.StandardFonts.HelveticaBold);
   var content=val("content");if(!content)throw new Error("Type or paste some content first.");
   if(content.length>1000000)throw new Error("Content is capped at 1,000,000 characters here.");if(val("mode")==="Simple HTML"){var tmp=document.createElement("template");tmp.innerHTML=content;content=tmp.content.textContent}
   var lines=[];content.split(/\n/).forEach(function(par){var words=par.split(/\s+/),line="";words.forEach(function(w){if((line+" "+w).length>92){lines.push(line);line=w}else line=line?line+" "+w:w});lines.push(line)});
   var page=doc0.addPage([595,842]),y=790;page.drawText(val("title")||"Document",{x:50,y:y,size:18,font:bold});y-=36;
   for(var ln of lines){if(y<50){page=doc0.addPage([595,842]);y=790}page.drawText(ln.replace(/[^\x20-\x7E]/g,"?"),{x:50,y:y,size:11,font:font});y-=16}
   resultPdf(await doc0.save(),base(val("title")||"document")+".pdf","Created locally.");return}
  var file=$("pdf23File").files[0],bad=check(file);if(bad)throw new Error(bad);
  if(kind==="pdf-to-image"||kind==="pdf-to-text"){
   var lib=await pdfJs(),docJs=await lib.getDocument({data:await file.arrayBuffer(),isEvalSupported:false,enableScripting:false}).promise,sel=pagesOrAll(val("pages"),docJs.numPages);
   if(!sel)throw new Error("Page list is invalid for a "+docJs.numPages+" page PDF. Example 1-3, 5.");
   if(kind==="pdf-to-text"){var text="";
    for(var pn of sel){var pg=await docJs.getPage(pn),tc=await pg.getTextContent();text+="\n\n--- Page "+pn+" ---\n"+tc.items.map(function(i){return i.str}).join(" ")}
    if(!text.replace(/--- Page \d+ ---/g,"").trim())throw new Error("No selectable text found. This looks like a scanned PDF and needs OCR.");
    out.innerHTML='<p><strong>Done.</strong> Extracted text from '+sel.length+' page(s).</p><textarea rows="14" style="width:100%">'+esc(text.trim())+'</textarea><p><button class="btn btn-primary" type="button" id="pdf23Dl">Download text</button></p>';
    $("pdf23Dl").onclick=function(){dl(new Blob([text.trim()],{type:"text/plain"}),base(file.name)+".txt")};return}
   var scale=val("scale").indexOf("300")===0?300/72:val("scale").indexOf("200")===0?200/72:150/72,fmtImg=val("format");
   out.innerHTML='<p><strong>Done.</strong> '+sel.length+' image(s) ready. Download each below.</p><div id="pdf23Imgs"></div>';
   for(var pn2 of sel){var pg2=await docJs.getPage(pn2),vp=pg2.getViewport({scale:scale}),c=document.createElement("canvas");c.width=vp.width;c.height=vp.height;var cx=c.getContext("2d");cx.fillStyle="#fff";cx.fillRect(0,0,c.width,c.height);await pg2.render({canvasContext:cx,viewport:vp}).promise;
    var blob=await canvasBlob(c,fmtImg==="PNG"?"image/png":"image/jpeg",0.9),btn=document.createElement("button");btn.className="btn";btn.type="button";btn.textContent="Download page "+pn2+" "+fmtImg+" ("+fmt(blob.size)+")";
    (function(b,n){btn.onclick=function(){dl(b,n)}})(blob,base(file.name)+"-page-"+pn2+"."+fmtImg.toLowerCase());
    var pEl=document.createElement("p");pEl.appendChild(btn);$("pdf23Imgs").appendChild(pEl)}
   return}
  if(kind==="pdf-compress"&&val("mode").indexOf("Strong")===0){
   var dpi=val("quality").indexOf("Smaller")===0?110:val("quality").indexOf("Smallest")===0?80:150;
   var bytesC=await rebuildFromImages(file,dpi/72,0.72,false);
   resultPdf(bytesC,base(file.name)+"-compressed.pdf","Original "+fmt(file.size)+". Strong mode rebuilds pages as images, so selectable text is lost.");return}
  if(kind==="pdf-grayscale"){
   var dpiG=val("scale").indexOf("200")===0?200:val("scale").indexOf("110")===0?110:150;
   resultPdf(await rebuildFromImages(file,dpiG/72,0.85,true),base(file.name)+"-grayscale.pdf","Pages rebuilt in grayscale, selectable text is lost.");return}
  var PDFLib=await pdfLib(),doc=await PDFLib.PDFDocument.load(await file.arrayBuffer()),total=doc.getPageCount();if(total>2000)throw new Error("This tool is capped at 2000 pages so the browser does not run out of memory.");
  if(kind==="pdf-compress"){doc.setTitle(doc.getTitle()||"");resultPdf(await doc.save({useObjectStreams:true}),base(file.name)+"-compressed.pdf","Original "+fmt(file.size)+". Structural mode keeps text selectable, savings vary.");return}
  if(kind==="pdf-repair"){var fresh=await PDFLib.PDFDocument.create(),copied=await fresh.copyPages(doc,doc.getPageIndices());copied.forEach(function(p){fresh.addPage(p)});resultPdf(await fresh.save({useObjectStreams:true}),base(file.name)+"-repaired.pdf","Rebuilt "+total+" page(s).");return}
  if(kind==="pdf-flatten"){try{doc.getForm().flatten()}catch(ex){}resultPdf(await doc.save(),base(file.name)+"-flattened.pdf","Form fields flattened where present.");return}
  if(kind==="pdf-extract-pages"||kind==="pdf-delete-pages"||kind==="pdf-organize"){
   var sel2=kind==="pdf-organize"?parseOrder(val("order"),total):parseRanges(val("pages"),total);
   if(!sel2)throw new Error("Page list is invalid for a "+total+" page PDF.");
   var keep=kind==="pdf-delete-pages"?Array.from({length:total},function(_,i){return i+1}).filter(function(n){return sel2.indexOf(n)<0}):sel2;
   if(!keep.length)throw new Error("That would leave zero pages.");
   var outDoc=await PDFLib.PDFDocument.create(),cp=await outDoc.copyPages(doc,keep.map(function(n){return n-1}));cp.forEach(function(p){outDoc.addPage(p)});
   resultPdf(await outDoc.save(),base(file.name)+"-"+kind.replace("pdf-","")+".pdf",keep.length+" page(s) in result.");return}
  if(kind==="pdf-alternate-mix"){
   var file2=$("pdf23File2").files[0],bad2=check(file2);if(bad2)throw new Error(bad2);
   var doc2=await PDFLib.PDFDocument.load(await file2.arrayBuffer()),mix=await PDFLib.PDFDocument.create();
   var idx2=doc2.getPageIndices();if(val("reverse")==="Reverse order")idx2=idx2.slice().reverse();
   var max=Math.max(total,doc2.getPageCount());
   for(var i=0;i<max;i++){if(i<total){var a=await mix.copyPages(doc,[i]);mix.addPage(a[0])}if(i<idx2.length){var b=await mix.copyPages(doc2,[idx2[i]]);mix.addPage(b[0])}}
   resultPdf(await mix.save(),base(file.name)+"-mixed.pdf",mix.getPageCount()+" page(s).");return}
  if(kind==="pdf-n-up"){
   var per=val("layout").indexOf("4")===0?4:2,sheet=val("size").indexOf("Letter")===0?[792,612]:val("size").indexOf("portrait")>0?[595,842]:[842,595];
   var ndoc=await PDFLib.PDFDocument.create(),cols=2,rows=per/2;
   for(var s=0;s<total;s+=per){var sp=ndoc.addPage(sheet);
    for(var k=0;k<per&&s+k<total;k++){var emb=await ndoc.embedPage(doc.getPage(s+k)),cw=sheet[0]/cols,ch=sheet[1]/rows,sc=Math.min(cw/emb.width,ch/emb.height)*0.96;
     sp.drawPage(emb,{x:(k%cols)*cw+(cw-emb.width*sc)/2,y:sheet[1]-(Math.floor(k/cols)+1)*ch+(ch-emb.height*sc)/2,width:emb.width*sc,height:emb.height*sc})}}
   resultPdf(await ndoc.save(),base(file.name)+"-nup.pdf",ndoc.getPageCount()+" sheet(s).");return}
  var font2=await doc.embedFont(PDFLib.StandardFonts.Helvetica),bold2=await doc.embedFont(PDFLib.StandardFonts.HelveticaBold);
  if(kind==="pdf-rotate"){var selR=pagesOrAll(val("pages"),total);if(!selR)throw new Error("Page list invalid.");var ang=parseInt(val("angle"),10);
   selR.forEach(function(n){var p=doc.getPage(n-1);p.setRotation(PDFLib.degrees((p.getRotation().angle+ang)%360))})}
  else if(kind==="pdf-page-numbers"){var start=parseInt(val("start"),10)||1;
   doc.getPages().forEach(function(p,i){var t=val("format")==="1"?String(start+i):val("format")==="1 / 10"?(start+i)+" / "+(start+total-1):"Page "+(start+i)+" of "+(start+total-1);
    var w=font2.widthOfTextAtSize(t,10),x=val("position").indexOf("right")>0?p.getWidth()-w-36:(p.getWidth()-w)/2,y=val("position").indexOf("Top")===0?p.getHeight()-28:24;
    p.drawText(t,{x:x,y:y,size:10,font:font2,color:PDFLib.rgb(0.2,0.2,0.2)})})}
  else if(kind==="pdf-watermark"){var wt=val("text")||"DRAFT",op=Math.min(90,Math.max(5,parseInt(val("opacity"),10)||18))/100,sz=Math.min(120,Math.max(12,parseInt(val("size"),10)||54));
   doc.getPages().forEach(function(p){var w=bold2.widthOfTextAtSize(wt,sz);p.drawText(wt,{x:(p.getWidth()-w)/2,y:p.getHeight()/2,size:sz,font:bold2,color:PDFLib.rgb(0.45,0.45,0.45),opacity:op,rotate:PDFLib.degrees(35)})})}
  else if(kind==="pdf-metadata-editor"){
   if(val("title"))doc.setTitle(val("title"));if(val("author"))doc.setAuthor(val("author"));if(val("subject"))doc.setSubject(val("subject"));
   if(val("keywords"))doc.setKeywords(val("keywords").split(",").map(function(s){return s.trim()}).filter(Boolean));
   doc.setModificationDate(new Date())}
  else if(kind==="pdf-crop"){var mm=72/25.4,t=(parseFloat(val("top"))||0)*mm,b=(parseFloat(val("bottom"))||0)*mm,l=(parseFloat(val("left"))||0)*mm,r=(parseFloat(val("right"))||0)*mm;
   doc.getPages().forEach(function(p){var w=p.getWidth(),h=p.getHeight();if(l+r>=w||t+b>=h)throw new Error("Crop margins are larger than a page.");p.setCropBox(l,b,w-l-r,h-t-b)})}
  else if(kind==="pdf-resize-pages"){var sizes={A4:[595,842],A5:[420,595],Letter:[612,792],Legal:[612,1008]},target=sizes[val("size")]||sizes.A4;
   var rdoc=await PDFLib.PDFDocument.create();
   for(var pi=0;pi<total;pi++){var emb2=await rdoc.embedPage(doc.getPage(pi)),tw=target[0],th=target[1];
    if(val("orientation")==="Landscape"||(val("orientation")==="Keep page orientation"&&emb2.width>emb2.height)){var tmp2=tw;tw=th;th=tmp2}
    var np=rdoc.addPage([tw,th]),sc2=Math.min(tw/emb2.width,th/emb2.height);
    np.drawPage(emb2,{x:(tw-emb2.width*sc2)/2,y:(th-emb2.height*sc2)/2,width:emb2.width*sc2,height:emb2.height*sc2})}
   resultPdf(await rdoc.save(),base(file.name)+"-resized.pdf",total+" page(s) resized.");return}
  else if(kind==="pdf-header-footer"){
   doc.getPages().forEach(function(p){if(val("header"))p.drawText(val("header"),{x:36,y:p.getHeight()-28,size:10,font:font2,color:PDFLib.rgb(0.25,0.25,0.25)});
    if(val("footer"))p.drawText(val("footer"),{x:36,y:24,size:10,font:font2,color:PDFLib.rgb(0.25,0.25,0.25)})})}
  else if(kind==="pdf-add-text"||kind==="pdf-sign"){
   var pn3=parseInt(val("page"),10);if(!(pn3>=1&&pn3<=total))throw new Error("Page number must be between 1 and "+total+".");
   var pg3=doc.getPage(pn3-1),pos=val("position");
   if(kind==="pdf-add-text"){var txt=val("text");if(!txt)throw new Error("Type the text to add.");var fs=Math.min(72,Math.max(8,parseInt(val("size"),10)||14)),tw2=font2.widthOfTextAtSize(txt,fs);
    var x3=pos.indexOf("right")>0?pg3.getWidth()-tw2-36:pos==="Centre"?(pg3.getWidth()-tw2)/2:36;
    var y3=pos.indexOf("Top")===0?pg3.getHeight()-44:pos==="Centre"?pg3.getHeight()/2:44;
    pg3.drawText(txt,{x:x3,y:y3,size:fs,font:font2,color:PDFLib.rgb(0.05,0.25,0.25)})}
   else{if(!sigDrawn)throw new Error("Draw your signature in the box first.");
    var sblob=await canvasBlob(sig,"image/png"),simg=await doc.embedPng(new Uint8Array(await sblob.arrayBuffer()));
    var sw=(parseFloat(val("width"))||45)*72/25.4,sh=sw*sig.height/sig.width;
    var sx=pos.indexOf("right")>0?pg3.getWidth()-sw-36:pos.indexOf("centre")>0?(pg3.getWidth()-sw)/2:36;
    var sy=pos.indexOf("Top")===0?pg3.getHeight()-sh-36:36;
    pg3.drawImage(simg,{x:sx,y:sy,width:sw,height:sh})}}
  else throw new Error("Unknown tool.");
  resultPdf(await doc.save(),base(file.name)+"-"+kind.replace("pdf-","")+".pdf",total+" page(s) processed.");
 }catch(ex){out.innerHTML='<p class="form-error">'+esc(ex&&ex.message||ex)+'</p>'}
});
})();
