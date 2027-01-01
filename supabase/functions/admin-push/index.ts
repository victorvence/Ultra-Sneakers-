import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false }
});
const json = (body: unknown, status=200) => new Response(JSON.stringify(body), { status, headers: {"Content-Type":"application/json", "Cache-Control":"no-store"} });
const allowed = /^https:\/\/(web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com)\/[^\s#]+$/;
const safePath = /^(\/|\/messages\?customer=[0-9a-f-]{36}|\/orders\?order=[0-9a-f-]{36})$/i;
Deno.serve(async req => {
  if(req.method !== "POST") return json({error:"Method not allowed"},405);
  const token = req.headers.get("x-ultra-push-token") || "";
  if(!/^(?:[0-9]{10}\.[a-f0-9]{64}|[a-f0-9]{64})$/.test(token)) return json({error:"Unauthorized"},401);
  const params = {p_token: token};
  const config = await sb.rpc("admin_push_worker_config",params);
  if(config.error) return json({error:"Unauthorized or unavailable"},401);
  let keys = config.data;
  if(!keys?.publicKey) {
    const generated = webpush.generateVAPIDKeys();
    const init = await sb.rpc("admin_push_worker_config", {...params,p_public:generated.publicKey,p_private:generated.privateKey});
    if(init.error || !init.data?.privateKey) return json({error:"Configuration unavailable"},503);
    keys=init.data;
  }
  if(!keys?.privateKey) return json({error:"Configuration unavailable"},503);
  const claim = await sb.rpc("admin_push_worker_claim",params);
  if(claim.error) return json({error:"Queue unavailable"},503);
  const jobs = Array.isArray(claim.data) ? claim.data : [];
  const result = await Promise.all(jobs.map(async (job) => {
    let outcome="failed";
    if(allowed.test(job.endpoint) && safePath.test(job.path)) {
      const text = job.kind==="paid" ? "New paid order. Open the admin panel to review." :
        job.kind==="message" ? "New customer message. Open the admin panel to reply." : "Your Ultra Sneakers alerts are working.";
      try {
        await webpush.sendNotification({endpoint:job.endpoint,keys:{p256dh:job.p256dh,auth:job.auth}},
          JSON.stringify({title:"ULTRA SNEAKERS",body:text,path:job.path,tag:"ultra-"+job.id}),
          {TTL:3600,urgency:"high",timeout:8000,vapidDetails:{subject:"https://ultra-sneakers.pages.dev",publicKey:keys.publicKey,privateKey:keys.privateKey}});
        outcome="sent";
      } catch(e) {
        const status = Number((e as {statusCode?:number}).statusCode || 0);
        outcome = [404,410].includes(status) ? "gone" : (!status || status===429 || status>=500 ? "retry" : "failed");
      }
    }
    const complete = await sb.rpc("admin_push_worker_finish", {...params,p_id:job.id,p_lease:job.lease,p_outcome:outcome});
    return complete.error ? "unrecorded" : outcome;
  }));
  return json({processed:result.length,sent:result.filter(x=>x==="sent").length});
});
