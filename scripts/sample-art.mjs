// Original vector artwork for a standalone CoreStudio build. No inputs or asset dependencies.
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

if (!process.argv[2]) throw new Error("Usage: node scripts/sample-art.mjs <output-directory>");
const target = resolve(process.argv[2], "brand");
if (target === fileURLToPath(new URL("../apps/web/public/brand", import.meta.url))) {
  throw new Error("Choose a separate output directory for sample artwork");
}

const colors = {
  purple:["#af9bff","#7952fa","#3922a5"], ink:["#494284","#231863","#17154d"],
  foam:["#ffffff","#f1edff","#cbc4ff"], lime:["#f4ffab","#bcfa6d","#64d4a0"],
  sky:["#baf7ff","#65dff7","#4983ed"], coral:["#ffdfc3","#ff9477","#eb4c7b"],
  lilac:["#e6dfff","#c7baff","#9281ed"],
  gold:["#fffbb2","#ffe455","#ffae21"],
};
const gradients = Object.entries(colors).map(([id,c]) =>
  '<linearGradient id="'+id+'" x1="0" y1="0" x2=".78" y2="1"><stop stop-color="'+c[0]+'"/><stop offset=".52" stop-color="'+c[1]+'"/><stop offset="1" stop-color="'+c[2]+'"/></linearGradient>'
).join("");
const group = (tx,art) => '<g transform="'+tx+'">'+art+'</g>';
const path = (d,c) => '<path d="'+d+'" fill="url(#'+c+')"/>';
const line = (d,c,w) => '<path d="'+d+'" fill="none" stroke="url(#'+c+')" stroke-width="'+w+'" stroke-linecap="round" stroke-linejoin="round"/>';
const box = (x,y,w,h,r,c) => '<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="url(#'+c+')"/>';
const dot = (x,y,r,c) => '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="url(#'+c+')"/>';
const slab = (x,y,w,h,r,c,edge="ink") => box(x,y+12,w,h,r,edge)+box(x,y,w,h,r,c);
const spark = (x,y,z,c) => group('translate('+x+' '+y+') scale('+z+')',path('M0 -40 Q4 -4 40 0 Q4 4 0 40 Q-4 4 -40 0 Q-4 -4 0 -40Z',c));
const svg = (body,width=512,height=512) => '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+width+' '+height+'" width="'+width+'" height="'+height+'"><defs>'+gradients+'</defs>'+body+'</svg>\n';

const face = dot(206,252,17,"lime")+dot(305,252,17,"lime")+line("M230 286 Q256 312 282 286","foam",10);
const orbit = line("M70 337 C-65 487 507 223 453 144 Q432 116 387 150","sky",12);
const art = {
  "3d/sim-zero":group("rotate(-16 230 246)",
    path("M105 95Q105 52 148 52H292L401 161V419Q401 462 358 462H148Q105 462 105 419Z","ink")+
    path("M91 80Q91 37 134 37H278L387 146V404Q387 447 344 447H134Q91 447 91 404Z","purple")+
    box(137,97,130,103,24,"gold")+line("M137 147H267M180 100V197M225 100V197","ink",7)+
    box(136,355,115,16,8,"foam")+box(136,386,82,12,6,"sky"))+
    group("rotate(14 330 311)",line("M256 269a81 81 0 0 1 162 0v83a81 81 0 0 1 -162 0Z","ink",67)+
      line("M243 256a81 81 0 0 1 162 0v83a81 81 0 0 1 -162 0Z","foam",62)+
      line("M250 228Q262 189 302 182","sky",10))+spark(412,92,1.3,"gold")+dot(69,353,20,"lime"),
  "3d/gift-apps":group("rotate(-7 252 320)",
    slab(88,251,331,181,32,"ink")+box(95,250,317,175,29,"purple")+
    box(220,250,65,175,6,"gold")+slab(66,231,375,68,21,"foam","ink")+box(217,231,71,68,7,"gold"))+
    group("rotate(-25 135 164)",slab(62,89,135,135,32,"sky")+path("M110 122L169 156L110 190Z","ink"))+
    group("rotate(12 270 125)",slab(194,43,151,151,39,"foam","purple")+
      line("M235 134V103M270 146V80M305 133V105","purple",17))+
    group("rotate(23 390 194)",slab(330,135,119,119,30,"coral")+spark(389,195,1.08,"foam"))+
    spark(64,285,.87,"gold")+spark(394,76,.94,"lime")+dot(437,360,19,"sky"),
  "illus/day":group("rotate(-9 250 268)",slab(66,106,360,321,46,"foam","purple")+
    box(66,106,360,101,38,"purple")+box(66,163,360,48,0,"purple")+
    [148,344].map(x=>slab(x-15,68,30,87,15,"gold")).join("")+
    [0,1,2,3,4,5].map(i=>box(110+69*(i%3),246+72*Math.floor(i/3),45,45,11,i===3?"coral":"purple")).join(""))+
    dot(357,334,103,"ink")+dot(357,322,103,"gold")+line("M357 265V322L401 348","ink",19)+spark(425,83,1,"sky"),
  "illus/inbox":group("rotate(-8 256 256)",
    slab(66,154,373,258,43,"ink")+box(66,154,373,258,43,"purple")+
    group("rotate(15 235 240)",slab(122,85,277,227,26,"sky","ink"))+
    slab(110,69,265,227,26,"foam","sky")+box(149,114,188,21,10,"purple")+box(149,160,136,21,10,"ink")+
    path("M66 191L231 295Q254 310 276 295L439 191V372Q439 412 399 412H106Q66 412 66 372Z","purple")+
    path("M69 380L217 272Q252 245 287 272L435 380Q430 411 397 411H107Q74 411 69 380Z","ink")+
    dot(399,142,64,"ink")+dot(399,133,64,"coral")+line("M399 104V162M370 133H428","foam",13))+
    spark(81,111,1.1,"gold"),
  "illus/guides":group("rotate(8 256 254)",
    slab(44,119,424,293,27,"purple")+box(226,125,60,294,16,"ink")+
    path("M64 96Q159 68 249 124V390Q160 333 64 363Z","foam")+
    path("M448 96Q353 68 263 124V390Q352 333 448 363Z","foam")+
    [147,199,251].map((y,i)=>line("M102 "+y+"q62 -9 108 18",i===0?"ink":"purple",16)).join("")+
    path("M343 88Q372 82 404 86V255L374 225L343 255Z","coral")+
    line("M298 308q53 -30 111 -17","purple",16))+
    spark(105,75,1,"gold")+spark(371,417,.83,"sky"),
  "illus/hunter":group("rotate(-7 236 260)",
    slab(151,275,175,127,47,"purple")+slab(160,377,59,63,21,"foam")+slab(259,377,59,63,21,"foam")+
    line("M153 316L97 353L67 294","purple",49)+dot(65,291,32,"foam")+spark(235,336,.8,"gold")+
    line("M226 125L226.1 72","ink",17)+dot(226,62,26,"gold")+
    slab(75,112,315,182,74,"foam","purple")+slab(98,143,267,118,54,"ink")+
    group("translate(27 -13) scale(.8)",face)+slab(55,167,44,80,17,"gold","coral"))+
    group("rotate(-32 364 263)",slab(346,327,47,123,20,"gold")+
      dot(369,254,100,"ink")+dot(369,245,96,"purple")+dot(369,245,74,"sky")+
      spark(371,245,1.2,"foam"))+spark(417,98,1.2,"gold")+dot(79,101,17,"sky"),
  "illus/skill": group("rotate(-9 256 256)",
    line("M256 168L256.1 84","ink",21)+dot(256,74,32,"coral")+
    slab(90,128,332,265,98,"foam","purple")+slab(123,180,266,158,68,"purple")+box(124,189,264,149,68,"ink")+face+
    slab(64,214,53,102,21,"gold","coral")+slab(395,214,53,102,21,"gold","coral")+
    box(197,358,115,13,6,"purple")) + spark(406,100,1.15,"sky")+spark(99,411,.8,"lime")+dot(438,378,14,"coral"),
  "illus/prep": group("rotate(10 256 256)",slab(110,66,312,370,40,"purple"))+
    group("rotate(-9 256 256)",slab(85,64,302,368,36,"foam","purple")+slab(145,38,183,45,18,"sky","purple")+
      [142,216,290].map((y,i) => line("M125 "+y+"l14 14 23 -28",i === 2 ? "coral":"purple",13)+
        box(183,y-4,162-24*i,14,7,"ink")+box(183,y+22,108-i*10,9,4,"purple")).join(""))+
    dot(368,357,89,"ink")+dot(368,346,89,"lime")+line("M326 350l28 28 55 -63","ink",19)+spark(418,91,.84,"gold"),
  "illus/rehearsal": group("rotate(-12 256 256)",
    slab(100,157,245,179,56,"foam","purple")+path("M151 318L124 397L238 321Z","purple")+
    box(130,198,154,16,8,"ink")+box(130,237,106,16,8,"purple"))+
    group("rotate(9 285 293)",slab(189,181,263,184,58,"purple")+path("M301 348L398 417L385 329Z","purple")+
      [257,319,381].map(x=>dot(x,275,17,"lime")).join(""))+spark(331,102,1.3,"gold")+dot(88,125,21,"sky"),
  "illus/portrait":group("rotate(9 256 256)",slab(107,76,303,354,48,"purple"))+
    group("rotate(-8 256 256)",slab(95,85,301,346,42,"foam","ink")+box(120,108,251,243,24,"sky")+
      path("M142 350Q147 268 245 268Q341 268 350 350Z","purple")+box(220,223,50,75,18,"coral")+
      box(186,148,118,115,51,"coral")+path("M183 215Q155 123 234 123Q316 95 314 192L278 165Q241 208 183 186Z","ink")+
      dot(228,209,6,"ink")+dot(271,209,6,"ink")+line("M236 231q11 13 22 0","foam",5)+
      box(140,380,167,15,7,"purple"))+dot(389,352,67,"ink")+dot(389,342,67,"lime")+line("M359 341l21 22 41 -47","ink",14)+spark(98,92,.91,"gold"),
  "illus/fogger-tamed":dot(256,252,169,"sky")+dot(156,271,101,"foam")+dot(342,268,112,"foam")+
    box(108,211,290,168,78,"foam")+group("translate(32 24) scale(.88)",slab(122,194,266,147,64,"purple")+face)+
    orbit+spark(382,110,.9,"gold")+spark(125,388,.75,"coral"),
  "3d/shields":group("rotate(9 264 250)",path("M260 51L422 113Q453 369 259 456Q64 369 95 113Z","ink")+
    path("M247 42L409 104Q440 360 246 447Q51 360 82 104Z","purple")+
    path("M247 88L367 134Q382 322 246 393Q110 322 125 134Z","foam")+
    line("M176 238l50 47 92 -111","purple",30))+spark(428,308,1.12,"gold")+dot(103,362,19,"lime"),
  "3d/sim-infinity":group("rotate(-18 256 256)",slab(94,100,324,309,64,"purple")+
    slab(121,117,270,253,48,"foam","sky")+box(205,134,102,14,7,"ink")+
    line("M256 249C208 162 139 184 149 251C158 323 219 311 256 249C303 161 372 190 362 251C353 323 292 311 256 249","ink",34)+
    line("M256 240C208 153 139 175 149 242C158 314 219 302 256 240C303 152 372 181 362 242C353 314 292 302 256 240","purple",32))+
    spark(436,104,1.0,"coral")+dot(93,370,22,"gold")+spark(133,90,.64,"lime"),
  "spot/question":group("rotate(-9 256 256)",slab(67,67,378,317,94,"purple")+
    path("M207 368L157 456L318 361Z","purple")+line("M196 187C199 109 322 119 320 185Q317 216 275 232Q253 240 253 261","foam",35)+
    dot(254,319,20,"lime"))+spark(388,71,1.2,"gold")+spark(421,382,.8,"sky"),
};
const logo = (dark = false) => svg(group("translate(5 4) scale(.8)",box(0,0,54,44,9,"sky")+box(6,6,54,44,9,"purple")+
  box(12,12,54,44,9,"ink")+path("M32 21L51 34L32 47Z","foam"))+
  '<text x="68" y="41" font-family="Arial,sans-serif" font-size="39" letter-spacing="-2" font-weight="700" fill="'+(dark ? "#fff" : "#231863")+'">CoreStudio</text>',270,56);
const files = Object.fromEntries(Object.entries(art).map(([name,body])=>[name,svg(body)]));
files["logo-yellow"]=logo();
files["logo-violet"]=logo(true);

// Oversized folded panels for a wide poster, transparent over the slide colour.
const panel = (x,y,turn,fill) => group("translate("+x+" "+y+") rotate("+turn+" 200 200)",
  path("M0 0H400V212Q400 400 212 400H0Z",fill));
files.pattern=svg(
  panel(0,-98,0,"gold")+panel(400,-98,180,"lilac")+panel(800,-98,90,"foam")+panel(1200,-98,270,"purple")+
  panel(0,302,180,"foam")+panel(400,302,90,"lilac")+panel(800,302,270,"gold")+panel(1200,302,0,"foam")+
  panel(0,702,90,"purple")+panel(400,702,0,"foam")+panel(800,702,180,"lilac")+panel(1200,702,270,"gold"),
  1600,1003);
files["pattern-light"] = files.pattern.replaceAll("url(#purple)", "url(#lilac)");
for (const [name,content] of Object.entries(files)) {
  const file = join(target,name+".svg");
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,content,{flag:"wx"}).catch(e => {if(e.code!=="EEXIST") throw e;});
}
