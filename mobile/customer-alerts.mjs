const uuid='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const orderEvent=new RegExp('^(paid|shipped|delivered|tracking):('+uuid+')(?::|$)','i');
const requestEvent=new RegExp('^(?:request|special[_-]request):('+uuid+')(?::|$)','i');
export const isStoreAlert=row=>typeof row?.event_key==='string'&&!row.event_key.toLowerCase().startsWith('message:');
export function alertTarget(eventKey){
 const order=orderEvent.exec(String(eventKey||''));
 if(order)return {type:'order',id:order[2],kind:order[1].toLowerCase()};
 const request=requestEvent.exec(String(eventKey||''));
 return request?{type:'request',id:request[1],kind:'request'}:null;
}
export function alertIcon(eventKey){return {paid:'checkmark-circle-outline',shipped:'car-outline',delivered:'cube-outline',tracking:'location-outline',request:'document-outline'}[alertTarget(eventKey)?.kind]||'notifications-outline';}
