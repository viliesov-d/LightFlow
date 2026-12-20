export const reply=(data,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'
}});
export const missing=()=>reply({error:'not_found'},404);
export const unavailable=()=>reply({error:'address_source_unavailable'},503);
export const invalid=()=>reply({error:'invalid_address'},400);
export const label=s=>typeof s==='string' && s.trim() && s.length<180 && !/[<>\x00-\x1f]/u.test(s);
export const options=()=>({redirect:'manual',signal:AbortSignal.timeout(10000)});
