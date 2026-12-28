// Same-origin, authenticated US-address lookup. Census matches street ranges,
// not postal deliverability or apartment/unit existence. No addresses cached.
const json = (data, status=200) => new Response(JSON.stringify(data), {
  status, headers: {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}
});
export function onRequestGet({env}){
  const ready=!!(env.EXPO_PUBLIC_SUPABASE_URL&&(env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY||env.EXPO_PUBLIC_SUPABASE_ANON_KEY));
  return json({status:ready?'available':'configuration_required',provider:env.GEOAPIFY_API_KEY?'autocomplete':'census'},ready?200:503);
}
export async function onRequestPost({request,env}) {
  if(request.headers.get('Origin') !== new URL(request.url).origin) return json({error:'Forbidden'},403);
  const token=request.headers.get('Authorization');
  if(!token || !/^Bearer [\w.-]+$/.test(token) || token.length>8192) return json({error:'Sign in to search addresses.'},401);
  const base=env.EXPO_PUBLIC_SUPABASE_URL, key=env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY||env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if(!base||!key) return json({error:'Address search configuration is not available.'},503);
  try{
    const auth=await fetch(new URL('/auth/v1/user',base),{headers:{Authorization:token,apikey:key},signal:AbortSignal.timeout(8000)});
    if(!auth.ok)return json({error:'Sign in again to search addresses.'},401);
    const length=Number(request.headers.get('content-length')||0);
    if(length>2048)return json({error:'Search too long.'},400);
    const raw=await request.text();
    if(raw.length>2048)return json({error:'Search too long.'},400);
    const {query}=JSON.parse(raw);
    const q=typeof query==='string'?query.trim().replace(/\s+/g,' '):'';
    if(q.length<8||q.length>200||!/^\d/.test(q))return json({matches:[]});
    // With a configured key, Geoapify supports partial street autocomplete.
    // Keep the key server-side and configure its quotas before enabling it.
    if(env.GEOAPIFY_API_KEY){
      const url=new URL('https://api.geoapify.com/v1/geocode/autocomplete');
      url.search=new URLSearchParams({text:q,filter:'countrycode:us',limit:'6',format:'json',apiKey:env.GEOAPIFY_API_KEY});
      const res=await fetch(url,{signal:AbortSignal.timeout(8000)});
      if(!res.ok)return json({error:'Address suggestions are temporarily unavailable.'},503);
      const data=await res.json();
      const matches=(data.results||[]).filter(x=>x.housenumber&&x.street&&x.postcode&&(x.city||x.town||x.village)&&x.state).map(x=>({line1:x.address_line1||x.housenumber+' '+x.street,city:x.city||x.town||x.village,state:x.state_code||x.state,postal_code:x.postcode,country:'United States',label:x.formatted}));
      return json({matches,source:'Geoapify / OpenStreetMap'});
    }
    // Require a locality/ZIP for the free Census one-line matcher.
    if(!/,/.test(q)&&!/\b\d{5}(?:-\d{4})?$/.test(q))return json({matches:[],needsLocality:true});
    const url=new URL('https://geocoding.geo.census.gov/geocoder/locations/onelineaddress');
    url.search=new URLSearchParams({address:q,benchmark:'Public_AR_Current',format:'json'});
    const res=await fetch(url,{signal:AbortSignal.timeout(10000)});
    if(!res.ok)return json({error:'Address lookup is temporarily unavailable.'},503);
    const data=await res.json();
    const matches=(data.result?.addressMatches||[]).slice(0,6).map(x=>{
      const a=x.addressComponents||{}, label=x.matchedAddress||'';
      return {line1:label.split(',')[0]?.trim()||'',city:a.city||'',state:a.state||'',postal_code:a.zip||'',country:'United States',label};
    }).filter(x=>x.line1&&x.city&&x.state&&/^\d{5}$/.test(x.postal_code));
    return json({matches,source:'U.S. Census Bureau'});
  }catch{return json({error:'Address lookup is temporarily unavailable. Enter your address manually and confirm it.'},503);}
}
