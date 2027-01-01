import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { providerRequest, classifyProviderResult } from "./provider.mjs";
const sb=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const token=req.headers.get("x-ultra-email-token")||"";
 if(!/^[0-9]{10}\.[a-f0-9]{64}$/.test(token))return json({error:"Unauthorized"},401);
 const params={p_token:token};
 const claimed=await sb.rpc("admin_email_worker_claim",params);
 if(claimed.error)return json({error:"Unauthorized or unavailable"},401);
 const {api_key,sender,jobs,provider="resend"}=claimed.data||{};
 if(!api_key||!sender||!Array.isArray(jobs)||!["brevo","resend"].includes(provider))return json({processed:0});
 const result=await Promise.all(jobs.map(async job=>{
  let outcome="failed";
  if(uuid.test(job.id)&&uuid.test(job.lease)&&uuid.test(job.target_id)&&typeof job.recipient==="string"&&job.recipient.length<320&&["paid","message"].includes(job.kind)){
   const paid=job.kind==="paid";
   const subject=paid?"Ultra Sneakers · New paid order":"Ultra Sneakers · New customer message";
   const path=paid?"/orders?order="+job.target_id:"/messages?customer="+job.target_id;
   const text=(paid?"A new paid order is available in your secure administrative panel.":"A new customer message is waiting in your secure administrative panel.")+"\n\nOpen the admin panel: https://ultra-sneakers-admin.victorvencef7.workers.dev"+path;
   try {
    const request=providerRequest(provider,api_key,sender,job,subject,text);
    const response=await fetch(request.url,{...request.options,signal:AbortSignal.timeout(10000)});
    let code;
    if(provider==="brevo"&&!response.ok){try{const data=await response.json();code=data?.code;}catch{/* no log */}}
    else await response.body?.cancel();
    outcome=classifyProviderResult(provider,response.status,code);
    // Never return or log provider response, email address, or credentials.
   }catch{outcome="retry";}
  }
  const finish=await sb.rpc("admin_email_worker_finish",{...params,p_id:job.id,p_lease:job.lease,p_outcome:outcome});
  return finish.error?"unrecorded":outcome;
 }));
 return json({processed:result.length,accepted:result.filter(x=>x==="accepted").length});
});
