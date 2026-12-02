import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
const hidden='<button id="regTab" type="button" hidden aria-hidden="true" tabindex="-1">';
const visible='<button id="regTab" type="button">';
export function restoreRegistration(html){
  assert.equal(html.split(hidden).length,2,"Exactly one hidden registration tab required");
  assert(html.includes('get("regTab").onclick=()=>setMode("register")'),"Existing registration handler missing");
  const after=html.replace(hidden,visible);
  assert.equal(after.replace(visible,hidden),html,"Only visibility attributes may change");
  return after;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [before,after]=process.argv.slice(2);
  assert(before&&after,"Expected input and output paths");
  writeFileSync(after,restoreRegistration(readFileSync(before,"utf8")),{mode:0o600});
}
