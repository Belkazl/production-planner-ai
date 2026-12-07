import {readFileSync} from "node:fs";
import {createPublicKey} from "node:crypto";
import {sealPhoto,openPhoto} from "/app/photo-seal.mjs";
const pk=readFileSync("/app/industries-stock-key.pem");
const pub=createPublicKey(pk).export({format:"pem",type:"spki"});
const b=readFileSync("/app/industry-bundle/files/liftorbit-screenshot.webp");
const encrypted=sealPhoto(b,pub);
if(encrypted.equals(b)||!openPhoto(encrypted,pk).equals(b))throw Error("stock image encryption test failed");
console.log("INDUSTRIES_STOCK_CRYPTO_VERIFIED");
