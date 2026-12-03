// A separate authenticator and clock for exercising repeated logins without waiting 30 seconds.
const {createHmac}=require('node:crypto');
class TestAuthenticator {
  constructor(){this.keys=new Map();this.time=Date.now();}
  next(key,setup){
    if(setup)this.keys.set(key,setup);
    const secret=this.keys.get(key);
    if(!secret)throw Error('Missing test authenticator for '+key);
    this.time+=30000;
    const bits=[...secret].map(c=>'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5,'0')).join('');
    const counter=Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(this.time/30000)));
    const mac=createHmac('sha1',Buffer.from(bits.match(/.{8}/g).map(b=>parseInt(b,2)))).update(counter).digest();
    return String((mac.readUInt32BE(mac.at(-1)&15)&0x7fffffff)%1000000).padStart(6,'0');
  }
}
module.exports=TestAuthenticator;
