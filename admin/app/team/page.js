'use client';
import {useEffect,useState,useRef} from 'react';
import {createClient} from '@supabase/supabase-js';
const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
const emptyMember={display_name:'',email:'',role_key:'',password:''};
const emptyRole={name:'',description:'',enabled:true,permissions:{}};
const levels=[['off','Disabled'],['read','View only'],['manage','Manage']];
function generatePassword(){
 const bytes=crypto.getRandomValues(new Uint8Array(18)),chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%';
 return 'Aa7!'+Array.from(bytes,b=>chars[b%chars.length]).join('');
}
function PermissionGrid({permissions,value,onChange,inherit=false,defaults={},disabled=false}){
 return <div className="team-permissions">{permissions.map(p=><label className="team-permission" key={p.permission_key}>
 <span>{p.permission_name}{inherit&&<small>Role default: {levels.find(x=>x[0]===(defaults[p.permission_key]||'off'))?.[1]}</small>}</span>
 <select disabled={disabled} value={value[p.permission_key]??(inherit?'inherit':'off')} onChange={e=>{
 const copy={...value};if(e.target.value==='inherit')delete copy[p.permission_key];else copy[p.permission_key]=e.target.value;onChange(copy);
 }}>{inherit&&<option value="inherit">Use role default</option>}{levels.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select>
 </label>)}</div>;
}
export default function Team(){
 const [snapshot,S]=useState(null),[tab,T]=useState('members'),[busy,B]=useState(false),[msg,M]=useState(''),[error,E]=useState(''),[create,C]=useState(null),[edit,D]=useState(null),[role,R]=useState(null),[reset,P]=useState(null),[showPassword,V]=useState(false);
 const active=useRef(false);
 async function refresh(){const {data,error}=await db.rpc('staff_team_snapshot');if(error)throw error;S(data);}
 useEffect(()=>{refresh().catch(e=>E(e.message||'Unable to load team.'));},[]);
 async function run(fn){
  if(active.current)return;active.current=true;B(true);M('');E('');
  try{const message=await fn();await refresh();M(message||'Saved.');}catch(e){E(e.message||'Operation failed.');}
  finally{B(false);active.current=false;}
 }
 async function action(name,payload){const {data,error}=await db.rpc('staff_team_write',{p_action:name,p_data:payload});if(error)throw error;return data;}
 async function account(name,payload){
  const {data,error}=await db.functions.invoke('staff-admin',{body:{action:name,...payload}});
  if(error){let message=error.message;try{const x=await error.context?.json();message=x?.message||message;}catch{}throw Error(message);}
  return data?.message;
 }
 function roleDefaults(key){return Object.fromEntries((snapshot?.defaults||[]).filter(p=>p.role_key===key).map(p=>[p.permission_key,p.can_manage?'manage':p.can_read?'read':'off']));}
 const roles=(snapshot?.roles||[]).filter(r=>r.role_key!=='owner');
 const members=(snapshot?.members||[]).filter(m=>m.status!=='removed');
 const enabledRoles=roles.filter(r=>r.assignment_enabled);
 const roleName=key=>roles.find(r=>r.role_key===key)?.role_name||key;
 function chooseRole(r){R({role_key:r.role_key,name:r.role_name,description:r.description||'',enabled:r.assignment_enabled,permissions:roleDefaults(r.role_key)});}
 function newStaff(){C({...emptyMember,role_key:enabledRoles[0]?.role_key||''});V(false);D(null);P(null);}
 function editStaff(m){D({user_id:m.user_id,display_name:m.display_name,role_key:m.role_key,overrides:{...m.overrides}});C(null);P(null);}
 function staffAction(m,name){
  const verb=name==='remove'?'permanently remove administrative access for':name==='block'?'block':'unblock';
  if(!window.confirm('Are you sure you want to '+verb+' '+m.display_name+'?'))return;
  run(async()=>{const message=await account(name,{user_id:m.user_id});D(null);P(null);return message;});
 }
 const passwordField=(value,onChange)=><><label>New password<input type={showPassword?'text':'password'} autoComplete="new-password" minLength={12} maxLength={128} required value={value} onChange={e=>onChange(e.target.value)}/></label><div className="team-actions"><button type="button" className="outline" onClick={()=>V(v=>!v)}>{showPassword?'Hide password':'Show password'}</button><button type="button" className="outline" onClick={()=>{onChange(generatePassword());V(true);}}>Generate strong password</button></div><small>At least 12 characters, uppercase, lowercase and a number. Passwords are never stored in the team directory. Share the initial password securely.</small></>;
 return <main className="team-page">
 <style jsx global>{`
 .team-page{max-width:1120px;margin:0 auto;padding:22px;color:#f5f7fb;}
 .team-page h1{margin:4px 0 7px;letter-spacing:-.6px}.team-page h2{font-size:21px;margin:4px 0 12px}
 .team-page p{line-height:1.5}.team-page small{color:#b7c3d6;display:block;margin-top:5px}
 .team-card{border:1px solid #53617b;border-radius:18px;padding:20px;margin:16px 0;background:linear-gradient(135deg,#152743,#20263c 60%,#302238);box-shadow:0 12px 28px #0003}
 .team-page input,.team-page select,.team-page textarea{background:#142036;color:#eef4ff;border:1px solid #61718d;border-radius:10px;padding:12px;width:100%;box-sizing:border-box;margin:6px 0 12px}
 .team-page button{border-radius:10px;padding:11px 15px;font-weight:700;cursor:pointer;border:1px solid #ef365e;background:linear-gradient(135deg,#ef2a55,#bd123c);color:white;width:auto}
 .team-page button:disabled{opacity:.5;cursor:not-allowed}.team-page .outline{background:#27364c;border-color:#566782}.team-page .danger{background:#54202e;border-color:#b14c63}
 .team-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:8px 0}.team-tabs{display:flex;gap:9px;flex-wrap:wrap}
 .team-tabs button[aria-selected=false]{background:#24334b;border-color:#53617b}
 .team-page .team-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,275px),1fr));gap:12px}
 .team-member{padding:15px;border:1px solid #46556e;border-radius:13px;background:#132138aa;min-width:0;overflow-wrap:anywhere}
 .team-member header{display:flex;justify-content:space-between;align-items:flex-start;gap:10px}.team-pill{display:inline-block;border-radius:20px;padding:6px 11px;font-size:11px;font-weight:800;text-transform:uppercase;background:#233740;color:#98f0c2;white-space:nowrap}.team-pill.blocked{color:#ffc3d0;background:#542537}
 .team-permissions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:8px}
 .team-permission{background:#141e31;border:1px solid #45556c;border-radius:10px;padding:12px;display:flex;flex-direction:column;justify-content:space-between;font-weight:700}
 .team-permission select{margin:9px 0 0}.team-notice{padding:12px;border-radius:9px;background:#17384a;border:1px solid #47849e}.team-error{padding:12px;background:#512337;border:1px solid #a65c74;border-radius:9px}.team-audit{border-bottom:1px solid #475269;padding:12px 0}
 @media(max-width:500px){.team-page{padding:14px}.team-card{padding:15px}.team-actions button{flex:1;min-width:110px}}
 `}</style>
 <p style={{color:'#ec8da6',letterSpacing:2,fontWeight:800}}>ADMIN CONTROL CENTER</p>
 <h1>Team &amp; Access</h1><p>Create staff accounts, assign positions and control access to every management module.</p>
 <div className="team-card"><span className="team-pill">Protected</span><h2>Owner</h2><p>Full control of Ultra Sneakers, including staff, security and store settings. The owner account cannot be blocked, removed or edited here.</p></div>
 <div className="team-tabs" role="tablist">{[['members','Staff'],['roles','Roles & permissions'],['audit','Activity history']].map(([key,label])=><button role="tab" aria-selected={tab===key} key={key} onClick={()=>{T(key);C(null);D(null);R(null);P(null);V(false);}}>{label}</button>)}</div>
 {error&&<p className="team-error" role="alert">{error}</p>}{msg&&<p className="team-notice" role="status">{msg}</p>}{!snapshot&&<p>Loading secure team directory…</p>}
 {snapshot&&tab==='members'&&<section className="team-card"><div className="team-actions"><h2>Staff members ({members.length})</h2><button disabled={busy||!enabledRoles.length} onClick={newStaff}>+ Create staff account</button><button className="outline" disabled={busy} onClick={()=>run(async()=> 'Refreshed.')}>Refresh</button></div>
 {!members.length&&<p>No staff accounts yet. Create one using an available role.</p>}
 <div className="team-grid">{members.map(m=><article className="team-member" key={m.user_id}><header><strong>{m.display_name}</strong><span className={'team-pill '+(m.status==='blocked'?'blocked':'')}>{m.status}</span></header><small>{m.email}</small><p>{roleName(m.role_key)} {Object.keys(m.overrides||{}).length? '· Custom access':''}</p><div className="team-actions"><button className="outline" disabled={busy} onClick={()=>editStaff(m)}>Edit access</button><button className="outline" disabled={busy} onClick={()=>{P({user_id:m.user_id,name:m.display_name,password:''});V(false);D(null);C(null);}}>Set password</button><button className="outline" disabled={busy} onClick={()=>staffAction(m,m.status==='blocked'?'unblock':'block')}>{m.status==='blocked'?'Unblock':'Block'}</button><button className="danger" disabled={busy} onClick={()=>staffAction(m,'remove')}>Remove</button></div></article>)}</div>
 {create&&<form className="team-card" onSubmit={e=>{e.preventDefault();const payload={...create};run(async()=>{try{const result=await account('create',payload);C(null);return result;}finally{C(v=>v?{...v,password:''}:null);V(false);}});}}><h2>Create staff account</h2><fieldset disabled={busy} style={{border:0,padding:0}}>
 <label>Full name<input required maxLength={120} value={create.display_name} onChange={e=>C({...create,display_name:e.target.value})}/></label>
 <label>Staff email<input type="email" autoComplete="off" required value={create.email} onChange={e=>C({...create,email:e.target.value})}/></label>
 <label>Position<select required value={create.role_key} onChange={e=>C({...create,role_key:e.target.value})}>{enabledRoles.map(r=><option value={r.role_key} key={r.role_key}>{r.role_name}</option>)}</select></label>
 {passwordField(create.password,v=>C({...create,password:v}))}<div className="team-actions"><button>Create account</button><button className="outline" type="button" onClick={()=>{C(null);V(false);}}>Cancel</button></div></fieldset></form>}
 {edit&&<form className="team-card" onSubmit={e=>{e.preventDefault();run(async()=>{await action('edit_member',edit);D(null);return 'Staff permissions saved.';});}}><h2>Edit staff access</h2><fieldset disabled={busy} style={{border:0,padding:0}}>
 <label>Full name<input required value={edit.display_name} maxLength={120} onChange={e=>D({...edit,display_name:e.target.value})}/></label>
 <label>Position<select value={edit.role_key} onChange={e=>D({...edit,role_key:e.target.value})}>{roles.filter(r=>r.assignment_enabled||r.role_key===edit.role_key).map(r=><option key={r.role_key} value={r.role_key}>{r.role_name}{!r.assignment_enabled?' (disabled)':''}</option>)}</select></label>
 <p>Override any permission individually. Disabled modules cannot be accessed. View-only staff cannot make changes.</p>
 <PermissionGrid permissions={snapshot.permissions} value={edit.overrides} onChange={overrides=>D({...edit,overrides})} inherit defaults={roleDefaults(edit.role_key)} disabled={busy}/>
 <div className="team-actions"><button>Save access</button><button type="button" className="outline" onClick={()=>D(null)}>Cancel</button></div></fieldset></form>}
 {reset&&<form className="team-card" onSubmit={e=>{e.preventDefault();if(!window.confirm('Change the password and revoke previous admin sessions for '+reset.name+'?'))return;const payload={user_id:reset.user_id,password:reset.password};run(async()=>{try{const result=await account('reset_password',payload);P(null);return result;}finally{P(v=>v?{...v,password:''}:null);V(false);}});}}><h2>Change password · {reset.name}</h2><fieldset disabled={busy} style={{border:0,padding:0}}>{passwordField(reset.password,password=>P({...reset,password}))}<div className="team-actions"><button>Set new password</button><button type="button" className="outline" onClick={()=>{P(null);V(false);}}>Cancel</button></div></fieldset></form>}
 <small>Removing a staff account permanently revokes admin access while retaining audit history and existing business records.</small></section>}
 {snapshot&&tab==='roles'&&<section className="team-card"><div className="team-actions"><h2>Positions ({roles.length+1})</h2><button disabled={busy} onClick={()=>R({...emptyRole,permissions:{}})}>+ Create custom role</button></div><p>Each role defines default access. Disable a role to suspend all staff assigned to it. Owner, security and settings are never assignable.</p>
 <div className="team-grid">{roles.map(r=><article className="team-member" key={r.role_key}><header><strong>{r.role_name}</strong><span className={'team-pill '+(!r.assignment_enabled?'blocked':'')}>{r.assignment_enabled?'Enabled':'Disabled'}</span></header><p>{r.description}</p><small>{snapshot.members.filter(m=>m.role_key===r.role_key&&m.status!=='removed').length} assigned staff · {Object.values(roleDefaults(r.role_key)).filter(v=>v!=='off').length} enabled permissions</small><button className="outline" disabled={busy} onClick={()=>chooseRole(r)}>Edit role &amp; access</button></article>)}</div>
 {role&&<form className="team-card" onSubmit={e=>{e.preventDefault();if(role.role_key&&!window.confirm('Save this role? Changes apply immediately to assigned staff.'))return;run(async()=>{await action(role.role_key?'update_role':'create_role',role);R(null);return 'Role saved.';});}}><fieldset disabled={busy} style={{border:0,padding:0}}><h2>{role.role_key?'Edit role':'New custom role'}</h2><label>Position name<input maxLength={80} required value={role.name} onChange={e=>R({...role,name:e.target.value})}/></label><label>Description<textarea maxLength={500} value={role.description} onChange={e=>R({...role,description:e.target.value})}/></label>
 <label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" style={{width:'auto'}} checked={role.enabled} onChange={e=>R({...role,enabled:e.target.checked})} disabled={!role.role_key||busy}/>Role enabled</label>
 <PermissionGrid permissions={snapshot.permissions} value={role.permissions} onChange={permissions=>R({...role,permissions})} disabled={busy}/>
 <p><small>Related records, such as order details needed by shipping or payments, may be shared across those modules. Financial changes require the Payments permission.</small></p><div className="team-actions"><button>Save role</button><button className="outline" type="button" onClick={()=>R(null)}>Cancel</button></div></fieldset></form>}
 </section>}
 {snapshot&&tab==='audit'&&<section className="team-card"><h2>Latest security activity</h2><small>Password contents never appear in this log.</small>{snapshot.audit.map((a,i)=><article className="team-audit" key={a.created_at+String(i)}><strong>{a.action} · {a.changed_fields?.join(', ')||'Security change'}</strong><small>{new Date(a.created_at).toLocaleString()} · {a.record_id}</small></article>)}</section>}
 </main>;
}
