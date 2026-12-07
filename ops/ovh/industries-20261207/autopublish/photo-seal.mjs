import {constants,createCipheriv,createDecipheriv,createHash,createPrivateKey,createPublicKey,privateDecrypt,publicEncrypt,randomBytes} from 'node:crypto';
const magic=Buffer.from('LIMG1\0\0\0','ascii');
const wrapLen=384, header=8+wrapLen+12+16+32;
const sha=b=>createHash('sha256').update(b).digest();
export function checkWebp(b){
 if(!Buffer.isBuffer(b)||b.length<=15||b.length>2_000_000||b.toString('ascii',0,4)!=='RIFF'||b.toString('ascii',8,12)!=='WEBP'||b.readUInt32LE(4)+8!==b.length)throw Error('invalid WebP');
}
export function checkSealed(b){
 if(!Buffer.isBuffer(b)||b.length<=header+15||b.length>2_000_000||!b.subarray(0,8).equals(magic))throw Error('invalid encrypted photo');
 return b.subarray(header-32,header).toString('hex');
}
function rsa(p,isPrivate){
 const k=isPrivate?createPrivateKey(p):createPublicKey(p);
 if(k.asymmetricKeyType!=='rsa'||k.asymmetricKeyDetails?.modulusLength!==3072)throw Error('expected RSA 3072 media key');
 return {key:k,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256'};
}
export function sealPhoto(b,pem){
 checkWebp(b);if(b.length+header>2_000_000)throw Error('image too large');
 const key=randomBytes(32),iv=randomBytes(12),digest=sha(b);
 const c=createCipheriv('aes-256-gcm',key,iv);
 c.setAAD(Buffer.concat([magic,digest]));
 const data=Buffer.concat([c.update(b),c.final()]);
 return Buffer.concat([magic,publicEncrypt(rsa(pem,false),key),iv,c.getAuthTag(),digest,data]);
}
export function openPhoto(b,pem){
 const digest=checkSealed(b);
 let pos=8;const key=privateDecrypt(rsa(pem,true),b.subarray(pos,pos+=wrapLen));
 const iv=b.subarray(pos,pos+=12),tag=b.subarray(pos,pos+=16),digestBytes=b.subarray(pos,pos+=32);
 const d=createDecipheriv('aes-256-gcm',key,iv);
 d.setAAD(Buffer.concat([magic,digestBytes]));d.setAuthTag(tag);
 const bytes=Buffer.concat([d.update(b.subarray(pos)),d.final()]);
 checkWebp(bytes);if(sha(bytes).toString('hex')!==digest)throw Error('photo digest mismatch');
 return bytes;
}
