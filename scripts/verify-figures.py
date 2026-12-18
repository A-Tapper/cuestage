"""Verify the installed kit against source contracts without a server or dist build."""
import json
import re
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright, Error

ROOT = Path(__file__).resolve().parents[1]
KIT = ROOT / "apps/web/public/brand/originals"
catalog = json.loads((KIT / "catalog.json").read_text())
guide = (ROOT / "skills/cuestage/references/original-layouts.md").read_text()
counts = {key: int(count.replace("—", "0")) for key, count in re.findall(
    r"^\| `([^`]+)` [^|]+\|[^|]+\| ([^ ]+) \|", guide, re.M)}
assert len(counts) == 138 and counts.keys() == catalog.keys()

# Count top-level semantic units. Exclude headings, totals, recommendations,
# alternative states of a card and supporting metrics.
selectors = {
    ".j-row": "J03 J24 agenda rows-summary", ".j-cliche": "J06", "p": "J07",
    "li": "J08 J29 J35 B04 B28 B49 text-3d browser donut",
    ".j-tile": "J10 J11 J12 J13 J14 J15 J17 J18 J19 J21 tiles-2-lists tiles-3 tiles-4-icons grid-6-icons two-col-text pic-text conclusion",
    ".j-ico": "J16", ".j-ba": "J20 before-after", ".j-frame": "J22",
    ".b": "J23 B39", "tr:has(td):not(:last-child)": "J25 vs-table table",
    ".s": "J26 B32", ".j-sk:not(.new)": "J27", ".j-stk": "J28",
    "li:not(.or)": "J30", ".j-ch": "J31", ".j-card": "J32", ".clip": "J34",
    ".cols > div": "B06", "h3": "B07 B16 B19 B23 steps", ".hd": "B08 B09",
    ".card": "B10 B13 B14 B15 B17 B18 B20 B21 B22 B24 B25", ".kpi": "B26",
    ".org": "B30", ".ic": "B31", ".num": "B33 B37", ".tabs span": "B34",
    ".steps span": "B35", ".bubble": "B36 B38", "circle": "B40",
    ".sbars > div": "B41", ".pn > div": "B42", "text[data-field^=t]": "B43",
    ".g": "B44", "tr:has(td)": "B45 B46 kr-table next-steps", ".callout": "B48",
    ".j-tile:not(.mid)": "bento", ".j-tile, .j-mt": "quote-tiles", "ul": "pros-cons",
    ".j-mx > div": "matrix", ".j-mt": "metrics-6 metric-hero metrics-3",
    ".j-prog": "plan-fact", "[data-value-slot]": "bars hbars funnel",
    "text[data-field^=n]": "line", ".j-tl": "timeline", ".it": "roadmap", ".nm": "gantt",
    ".j-pc": "video-side video-wide phones-3", ".j-call": "phone-callouts",
    ".orig-button": "demo-tabs", ".j-ppl": "team", ".j-tag": "org", ".j-link": "thanks",
}
units = {key: selector for selector, names in selectors.items() for key in names.split()}
assert units.keys() == {key for key, count in counts.items() if count}
bundle = subprocess.check_output([
    "node_modules/.bin/esbuild", "--bundle", "--global-name=api", "--loader:.css=empty",
    "--alias:@annual/shared=./packages/shared/src/index.ts",
], cwd=ROOT, text=True, input="""
export { DESIGN_PACKS, ORIGINAL_LAYOUTS, ORIGINAL_BINDINGS, checkPresentation, originalFigureError } from "@annual/shared";
export { renderNeutral } from "./apps/web/src/handoff/neutral.ts";
export { updateFigures } from "./apps/web/src/handoff/originalFigures.ts";
export { findLayouts } from "./apps/mcp/src/layouts.ts";
""")
with sync_playwright() as pw:
    try:
        browser = pw.chromium.launch(channel="chrome")
    except Error:
        browser = pw.chromium.launch()
    page = browser.new_page()
    page.add_script_tag(content=bundle)
    page.add_style_tag(content=(KIT / "masters.css").read_text())
    page.evaluate(r"""([catalog, counts, units]) => {
      const {DESIGN_PACKS:packs, ORIGINAL_LAYOUTS, ORIGINAL_BINDINGS, checkPresentation,
        originalFigureError, updateFigures, findLayouts} = api;
      const server = {packs, enabledPackIds:packs.map(p=>p.id), presets:[]};
      function assert(value, message) { if (!value) throw Error(message) }
      function make(node, svg=false) {
        if (typeof node === 'string') return document.createTextNode(node);
        svg ||= node.tag === "svg";
        const el = svg ? document.createElementNS("http://www.w3.org/2000/svg",node.tag) : document.createElement(node.tag);
        for (const [k,v] of Object.entries(node.attrs || {})) if (k !== "src") el.setAttribute(k,v);
        if (node.slot) el.dataset.field = node.slot;
        for (const child of node.children || []) el.append(make(child,svg));
        return el;
      }
      const root = document.createElement('div');
      document.body.append(root);
      function render(id, edits) {
        const master = catalog[id];
        root.replaceChildren(...master.nodes.map(node=>make(node)));
        const defaults = Object.fromEntries(master.slots.map(s=>[s.key,s.value]));
        updateFigures(root,id,defaults,edits ?? defaults);
      }
      assert(ORIGINAL_LAYOUTS.length===138, "catalog");
      for (const {id, minItems, maxItems, packId} of ORIGINAL_LAYOUTS) {
        root.className = "ho-orig-" + packId;
        render(id);
        const n = units[id] ? root.querySelectorAll(units[id]).length : 0;
        assert(minItems===n && maxItems===n && counts[id]===n, id+" actual="+n+" expected="+maxItems);
        const keys = new Set(ORIGINAL_BINDINGS[id].keys);
        for (const slot of catalog[id].slots) assert(keys.has(slot.key), id+" "+slot.key);
        for (const el of root.querySelectorAll("[data-value-slot]"))
          for (const key of el.dataset.valueSlot.split(" ")) assert(keys.has(key), id+" "+key);
        for (const count of [n,n+1]) {
          const found = findLayouts(server,{count,limit:138}).layouts.some(l=>l.id===id);
          assert(found===(n===count), "MCP "+id);
        }
      }
      root.className = "ho-orig-brand";
      render("B42");
      assert(root.querySelector(".pn").style.getPropertyValue("--z")==="24%", "unchanged B42");
      for (const points of [[-20,-10,0,10,20,-5,2,3],[-10,-5,-4,-3,-2,-1,-1,-1],Array(8).fill(0)]) {
        render("B42", Object.fromEntries(points.map((v,i)=>["n"+(4+i*2),String(v).replace("-","−")])));
        const bars = root.querySelectorAll(".pn > div i");
        const scale = bars[0].getBoundingClientRect().height / Math.abs(points[0] || 1);
        const zero = root.querySelector(".pn").getBoundingClientRect().bottom -
          parseFloat(getComputedStyle(root.querySelector(".pn"),"::after").bottom);
        assert(scale>0 || points.every(n=>!n), "B42 invisible");
        bars.forEach((bar,i)=>{
          const r = bar.getBoundingClientRect();
          assert(Math.abs(r.height-Math.abs(points[i])*scale)<0.1, "B42 scale "+i);
          assert(Math.abs((points[i]<0?r.top:r.bottom)-zero)<0.1, "B42 zero "+i);
        });
      }
      function neutral(id, edits) {
        root.replaceChildren();
        api.renderNeutral(root,id,ORIGINAL_BINDINGS[id].keys.map(key=>({key,value:edits[key] || "0"})),Infinity);
      }
      neutral("B42",{n4:"−20",n6:"10",n8:"−10"});
      const [a,b,c] = [...root.querySelectorAll(".hn-stage > div")].filter(el=>el.style.width==="80px"&&!el.childElementCount);
      assert(Math.abs(parseFloat(a.style.height)-2*parseFloat(b.style.height))<.01 && b.style.height===c.style.height &&
        Math.abs(parseFloat(a.style.top)-parseFloat(b.style.top)-parseFloat(b.style.height))<.01, "neutral B42");
      for (const [id,keys] of [["B40",["n7","n8","n9","n10"]],["J24",["n6","n9","n12"]],["donut",["n7","n9","n11"]]]) {
        const values = Object.fromEntries(keys.map((k,i)=>[k,(i===0?40:i===1?30:keys.length===3?30:i===2?20:10)+"%"]));
        assert(!originalFigureError(id, values), id+" valid");
        for (const bad of ["20%", "−10%", "", "3%а"]) {
          const edits = {...values,[keys.at(-1)]:bad};
          const slide = {id,layout:"hero",designLayout:id,design:ORIGINAL_LAYOUTS.find(l=>l.id===id).packId,
            data:{headline:"Example",highlights:[],templateValues:edits}};
          assert(checkPresentation({title:"Test",slides:[slide]}).some(i=>i.code==="original-figure"&&i.severity==="error"),id+" preflight");
          neutral(id,edits);
          assert(!root.querySelector(".hn-ring"),id+" invalid neutral ring");
          render(id,edits);
          assert(root.querySelector("[data-value-slot]").style.visibility==="hidden",id+" invalid visible");
        }
        neutral(id,values);
        assert(root.querySelector(".hn-ring"),id+" valid neutral ring");
        render(id,values);
        if(id==="donut") assert(root.querySelector("[data-field=n4]").textContent==="40%", "center");
        else assert(root.querySelector("circle").style.getPropertyValue("--v")==="40",id+" arc");
      }
    }""", [catalog, counts, units])
    browser.close()
print("OK · 138 layouts, MCP, Skill, B42 scale and ring arithmetic")
