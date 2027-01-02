export const customerTiers=Object.freeze({
 standard:{label:'Standard',icon:'person-outline',color:'#c4d4ee',background:'rgba(184,213,250,.10)'},
 bronze:{label:'Bronze',icon:'medal-outline',color:'#efbb8b',background:'rgba(174,100,54,.16)'},
 silver:{label:'Silver',icon:'ribbon-outline',color:'#e0e9fa',background:'rgba(189,208,230,.12)'},
 gold:{label:'Gold',icon:'gold-medal-outline',color:'#ffda87',background:'rgba(213,166,65,.14)'},
 premium:{label:'Premium',icon:'diamond-outline',color:'#d6b8ff',background:'rgba(152,99,232,.16)'},
 vip:{label:'VIP',icon:'crown-outline',color:'#ff9db4',background:'rgba(236,91,137,.16)'}
});
export function customerTier(value){return typeof value==='string'&&Object.hasOwn(customerTiers,value)?customerTiers[value]:null;}
