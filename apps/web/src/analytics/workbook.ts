export type Sheet = {name:string; rows:(string|number)[][]};
const xml=(value:string)=>value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

// Fixed sheet names; all audience input is inline text, never an Excel formula.
export async function workbook(sheets:Sheet[]) {
  const {default:JSZip}=await import('jszip');
  const zip=new JSZip();
  const base='http://schemas.openxmlformats.org/';
  const rel=base+'officeDocument/2006/relationships';
  const ns=base+'spreadsheetml/2006/main';
  const type='application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const links=(body:string)=>`<Relationships xmlns="${base}package/2006/relationships">${body}</Relationships>`;
  zip.file('[Content_Types].xml',`<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/s${i}.xml" ContentType="${type}worksheet+xml"/>`).join('')}</Types>`);
  zip.file('_rels/.rels',links(`<Relationship Id="r1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/>`));
  zip.file('xl/workbook.xml',`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>${sheets.map((sheet,i)=>`<sheet name="${xml(sheet.name)}" sheetId="${i+1}" r:id="r${i+1}"/>`).join('')}</sheets></workbook>`);
  zip.file('xl/_rels/workbook.xml.rels',links(sheets.map((_,i)=>`<Relationship Id="r${i+1}" Type="${rel}/worksheet" Target="worksheets/s${i}.xml"/>`).join('')));
  sheets.forEach(({rows},i)=>{
    const data=rows.map(row=>`<row>${row.map(value=>typeof value==='number' && Number.isFinite(value)
      ? `<c><v>${value}</v></c>` : `<c t="inlineStr"><is><t xml:space="preserve">${xml(String(value).slice(0,32767))}</t></is></c>`).join('')}</row>`).join('');
    zip.file(`xl/worksheets/s${i}.xml`,`<worksheet xmlns="${ns}"><cols><col min="1" max="1" width="48" customWidth="1"/><col min="2" max="10" width="24" customWidth="1"/></cols><sheetData>${data}</sheetData></worksheet>`);
  });
  return zip.generateAsync({type:'blob',compression:'DEFLATE',mimeType:type+'sheet'});
}
