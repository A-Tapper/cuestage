// Original vector artwork for a standalone CueStage build. No inputs or asset dependencies.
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
  "illus/skill": group("rotate(-9 256 256)",
    line("M256 168V84","ink",21)+dot(256,74,32,"coral")+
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
const logo = svg(group("translate(5 4) scale(.8)",box(0,0,54,44,9,"sky")+box(6,6,54,44,9,"purple")+
  box(12,12,54,44,9,"ink")+path("M32 21L51 34L32 47Z","foam"))+
  '<text x="68" y="41" font-family="Arial,sans-serif" font-size="39" letter-spacing="-2" font-weight="700" fill="#231863">CueStage</text>',249,56);
const files = Object.fromEntries(Object.entries(art).map(([name,body])=>[name,svg(body)]));
files["logo-yellow"]=logo;
for (const [name,content] of Object.entries(files)) {
  const file = join(target,name+".svg");
  await mkdir(dirname(file),{recursive:true});
  await writeFile(file,content,{flag:"wx"}).catch(e => {if(e.code!=="EEXIST") throw e;});
}
