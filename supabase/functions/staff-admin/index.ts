import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const origins = new Set([
  "https://ultra-sneakers-admin.victorvencef7.workers.dev",
  "https://ultra-sneakers.vercel.app",
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  const headers: Record<string,string> = {
    "Content-Type": "application/json", "Cache-Control": "no-store",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS", "Vary": "Origin"
  };
  if (origins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  const reply = (message: string, status = 400, extra = {}) => new Response(JSON.stringify({message,...extra}), {status,headers});
  if (origin && !origins.has(origin)) return reply("Origin not allowed",403);
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers});
  if (req.method !== "POST") return reply("Method not allowed",405);
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token) return reply("Sign in as the owner.",401);
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !secret) return reply("Account service is unavailable.",503);
  const options = {auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:"Bearer "+token}}};
  const caller = createClient(url,anon,options);
  const {data:{user},error:authError} = await caller.auth.getUser(token);
  if (authError || !user) return reply("Your session has expired. Sign in again.",401);
  const {data:owner,error:ownerError} = await caller.rpc("is_store_owner");
  if (ownerError || owner!==true) return reply("Owner access required.",403);
  const service = createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  try {
    const raw=await req.text();
    if(raw.length>12000) return reply("Request too large.",413);
    let input;
    try{input=JSON.parse(raw);}catch{return reply("Invalid request.");}
    const action=String(input?.action||"");
    const password=typeof input?.password==="string"?input.password:"";
    const validPassword= password.length>=12 && password.length<=128 && /[a-z]/.test(password) && /[A-Z]/.test(password) && /[0-9]/.test(password);
    if(action==="create"){
      const name=String(input.display_name||"").trim(),email=String(input.email||"").trim().toLowerCase(),role=String(input.role_key||"");
      if(!name||name.length>120||email.length>254||!/^\S+@\S+\.\S+$/.test(email)||!validPassword) return reply("Enter a valid name, email and password (12+ characters, upper/lowercase and a number).");
      const {data:roleRow,error:roleError}=await service.from("admin_roles").select("role_key").eq("role_key",role).eq("assignment_enabled",true).neq("role_key","owner").maybeSingle();
      if(roleError||!roleRow)return reply("Select an enabled staff role.");
      const {data:created,error:createError}=await service.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:name},app_metadata:{ultra_staff:true}});
      if(createError||!created.user)return reply("Account could not be created. Check whether this email already exists and try a stronger password.",409);
      const id=created.user.id;
      const {error:registerError}=await service.rpc("staff_register_created",{p_actor:user.id,p_user_id:id,p_email:email,p_name:name,p_role_key:role});
      if(registerError){
        // The account was just provisioned by this request. Remove it if registration
        // failed; if cleanup cannot complete it has no administrative access.
        await service.auth.admin.deleteUser(id);
        return reply("Staff registration failed. No administrative access was granted.",409);
      }
      return reply("Staff account created.",200,{user_id:id});
    }
    if(!["reset_password","block","unblock","remove"].includes(action))return reply("Unknown action.");
    const id=String(input.user_id||"");
    if(!uuid.test(id)||id===user.id)return reply("Invalid staff member.");
    const {data:member,error:memberError}=await service.from("staff_members").select("user_id,status,role_key").eq("user_id",id).maybeSingle();
    if(memberError||!member||member.status==="removed")return reply("Staff member not found.",404);
    if(action==="reset_password"){
      if(!validPassword)return reply("Use at least 12 characters, uppercase, lowercase and a number.");
      const {error:revokeError}=await caller.rpc("staff_team_write",{p_action:"credentials_reset",p_data:{user_id:id}});
      if(revokeError)return reply("Could not invalidate prior sessions.",409);
      const {error:passwordError}=await service.auth.admin.updateUserById(id,{password});
      if(passwordError)return reply("Password was not changed. Try another password.",409);
      const {error:finalRevoke}=await caller.rpc("staff_team_write",{p_action:"credentials_reset",p_data:{user_id:id}});
      if(finalRevoke)return reply("Password changed, but final session revocation could not be confirmed.",409);
      return reply("Password changed. Previous admin sessions are invalid.",200);
    }
    if(action==="unblock"){
      const {error:authUnban}=await service.auth.admin.updateUserById(id,{ban_duration:"none"});
      if(authUnban)return reply("Account could not be unblocked.",409);
      const {error:unblockError}=await caller.rpc("staff_team_write",{p_action:"unblock",p_data:{user_id:id}});
      if(unblockError)return reply("Admin access is still blocked. Verify the role is enabled.",409);
      return reply("Staff access restored. A new sign-in is required.",200);
    }
    // Revoke DB privileges first. Existing access tokens cannot retain admin powers.
    const {error:statusError}=await caller.rpc("staff_team_write",{p_action:action,p_data:{user_id:id}});
    if(statusError)return reply("Access change was not saved.",409);
    const {error:banError}=await service.auth.admin.updateUserById(id,{ban_duration:"876000h"});
    return reply(banError ? "Administrative access revoked; sign-in restriction could not be synchronized." : action==="remove" ? "Staff access permanently removed. Audit history retained." : "Staff account blocked.",200);
  } catch {
    // Never return or log passwords, tokens, service keys, or raw request bodies.
    return reply("Unable to complete the account operation.",500);
  }
});
