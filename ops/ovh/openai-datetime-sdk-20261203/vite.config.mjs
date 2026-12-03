import {defineConfig} from "vite";
import tailwindcss from "@tailwindcss/vite";
import {fileURLToPath} from "node:url";
import {dirname,resolve} from "node:path";
const dir=dirname(fileURLToPath(import.meta.url));
export default defineConfig({
 root:dir,define:{"process.env.NODE_ENV":JSON.stringify("production")},plugins:[{
  name:"liftorbit-sdk-native-modal-portal",
  enforce:"pre",
  resolveId(source,importer){
   if(source==="radix-ui"&&importer&&/\/@openai\/apps-sdk-ui\/dist\/es\/components\/(Popover|Select)\//.test(importer))return resolve(dir,"radix-portal.mjs");
  }
 },tailwindcss()],build:{
  target:"chrome120",outDir:resolve(dir,"dist"),emptyOutDir:true,
  lib:{entry:resolve(dir,"picker.jsx"),name:"LiftOrbitDateTimeSDK",formats:["iife"],fileName:()=>"sdk-datetime.js",cssFileName:"sdk-datetime"},
  cssMinify:false,minify:"esbuild",sourcemap:false
 }
});
