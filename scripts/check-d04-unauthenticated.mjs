import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const id='00000000-0000-4000-8000-000000000004';
const cases=[['GET',''],['POST',''],['GET','/'+id],['PATCH','/'+id],['DELETE','/'+id],['GET','/'+id+'/export?target=B']];
const results=[];
for(const [method,path]of cases){const response=await fetch('http://127.0.0.1:3000/api/compositions'+path,{method,headers:{'Content-Type':'application/json'},...(['POST','PATCH','DELETE'].includes(method)?{body:'{}'}:{})});const payload=await response.json();assert.equal(response.status,401);assert.equal(payload.error.code,'AUTH_REQUIRED');results.push({method,path,status:response.status,code:payload.error.code});}
writeFileSync('docs/artifacts/d04/http-unauthenticated.json',JSON.stringify({mode:'actual local Next HTTP without bearer; no database queries',results},null,2));console.log('6 actual unauthenticated HTTP checks passed; no database migration or data access.');
