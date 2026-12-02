const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("../web/portals/node_modules/typescript");
const source = fs.readFileSync(path.join(__dirname,"../src/shared/api/native-session.ts"),"utf8");
const runtime = fs.readFileSync(path.join(__dirname,"../services/booking-api/native/stage_portals/native-session.js"),"utf8");
function tokens(code) {
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022,true,ts.LanguageVariant.Standard,code);
  const result = [];
  while(scanner.scan() !== ts.SyntaxKind.EndOfFileToken) result.push(scanner.getTokenText());
  return result;
}
test("native transport runtime matches strict TypeScript source",()=>{
  const compiled = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,alwaysStrict:true,module:ts.ModuleKind.None}}).outputText;
  assert.deepEqual(tokens(runtime),tokens(compiled));
});
function setup() {
  const calls=[], responses=[];
  const context=vm.createContext({URL,AbortSignal,fetch:async(url,options)=>{
    calls.push({url:String(url),options});
    assert(responses.length,"unexpected network call");
    const [status,body]=responses.shift();
    return {ok:status>=200&&status<300,status,text:async()=>body===null?"":JSON.stringify(body)};
  }});
  vm.runInContext(runtime+"\nglobalThis.Transport=HaderNativeTransport;",context);
  return {client:new context.Transport("https://stage.invalid"),Transport:context.Transport,calls,responses};
}
test("Django CSRF rotates on login and is removed on logout",async()=>{
  const {client,calls,responses}=setup();
  await assert.rejects(client.request("/v2/bookings","POST",{}),/Initialize/);
  responses.push([200,{role:null,csrfToken:"before"}],[200,{role:"patient",csrfToken:"after"}],[201,{id:"booking"}],[204,null]);
  await client.request("/v2/session");
  await client.request("/v2/session","POST",{identifier:"synthetic",password:"test"});
  await client.request("/v2/bookings","POST",{kind:"doctor"});
  await client.request("/v2/session","DELETE");
  assert.equal(calls[1].options.headers["X-CSRFToken"],"before");
  assert.equal(calls[2].options.headers["X-CSRFToken"],"after");
  assert.equal(calls[2].options.credentials,"same-origin");
  assert.equal(calls[2].options.cache,"no-store");
  assert.equal(calls[2].options.redirect,"error");
  assert.equal(calls[2].options.headers.Authorization,undefined);
  await assert.rejects(client.request("/v2/bookings","POST",{}),/Initialize/);
  assert.equal(calls.length,4);
});
test("rejects foreign hosts, non-HTTPS origins, legacy routes and redirects",async()=>{
  const {client,Transport,calls}=setup();
  assert.throws(()=>new Transport("http://stage.invalid"),/HTTPS/);
  for(const route of ["https://foreign.invalid/v2/session","//foreign.invalid/v2/session","/v1/bookings","/v2/../health","/v2/session#fragment"])
    await assert.rejects(client.request(route),/Invalid native API route/);
  assert.equal(calls.length,0);
});
test("failed write is surfaced without retry or legacy fallback",async()=>{
  const {client,calls,responses}=setup();
  responses.push([200,{csrfToken:"valid",role:"doctor"}],[409,{detail:"Booking unavailable"}]);
  await client.request("/v2/session");
  await assert.rejects(client.request("/v2/bookings/decision","POST",{}),error=>error.status===409);
  assert.equal(calls.length,2);
});
test("malformed session does not authorize writes",async()=>{
  const {client,calls,responses}=setup();
  responses.push([200,{role:"patient"}]);
  await assert.rejects(client.request("/v2/session"),/Invalid Django session/);
  await assert.rejects(client.request("/v2/bookings","POST",{}),/Initialize/);
  assert.equal(calls.length,1);
});
