// Pure request builder so provider routing can be tested without network or secrets.
const email=/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export function providerRequest(provider,apiKey,sender,job,subject,text){
 if(provider==='brevo'){
  if(!email.test(sender))throw Error('Invalid configured Brevo sender');
  return {url:'https://api.brevo.com/v3/smtp/email',options:{method:'POST',headers:{'api-key':apiKey,'Accept':'application/json','Content-Type':'application/json'},
   body:JSON.stringify({sender:{name:'Ultra Sneakers',email:sender},to:[{email:job.recipient}],subject,textContent:text,headers:{idempotencyKey:job.id}})}};
 }
 if(provider==='resend'){
  return {url:'https://api.resend.com/emails',options:{method:'POST',headers:{Authorization:'Bearer '+apiKey,'Content-Type':'application/json','Idempotency-Key':'ultra-admin-alert/'+job.id},
   body:JSON.stringify({from:sender,to:[job.recipient],subject,text})}};
 }
 throw Error('Unsupported email provider');
}
export function classifyProviderResult(provider,status,errorCode){
 if(status>=200&&status<300)return 'accepted';
 // Brevo documents duplicate_parameter for an already processed idempotency key.
 if(provider==='brevo'&&errorCode==='duplicate_parameter')return 'accepted';
 return status===408||status===429||status>=500?'retry':'failed';
}
