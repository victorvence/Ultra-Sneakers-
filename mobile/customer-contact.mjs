export function contactValues(profile){return {name:typeof profile?.['Full name']==='string'?profile['Full name'].trim():'',phone:typeof profile?.['Phone number']==='string'?profile['Phone number'].trim():''};}
export function validContact(name,phone){const digits=phone.replace(/[^0-9]/g,'');return name.length>=2&&name.length<=120&&phone.length<=40&&/^[+0-9(). -]+$/.test(phone)&&digits.length>=7&&digits.length<=15;}
export function hasContact(user){const {name,phone}=contactValues(user?.user_metadata?.store_profile);return validContact(name,phone);}
