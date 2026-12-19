import type { Business } from './planner';
export const CHAT_HANDOFF_KEY = 'tiegui-chat-handoff-v1';
export function makeChatHandoff(messages: {role:string;content:string}[]) {
  const notes=messages.filter(m=>m.role==='user').map(m=>m.content.trim()).filter(Boolean).join('\n\n');
  const amount=[...notes.matchAll(/\$[\d,]+(?:\.\d{2})?(?:\s*(?:k|thousand))?/gi)].at(-1)?.[0]?.replace(/[,.]+$/,'') || '';
  const timing=[...notes.matchAll(/(?:in|within|launch in|done in)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:days?|weeks?|months?)/gi)].at(-1)?.[0] || '';
  const industry=/auto shop|transmission|mechanic|car repair/i.test(notes)?'Auto services':/landscap|lawn|hardscap/i.test(notes)?'Landscaping & trades':/therapist|therapy practice|coaching/i.test(notes)?'Therapy & coaching':/real estate|realtor/i.test(notes)?'Real estate':'';
  const business:Partial<Business>={challenge:notes.slice(0,1500),industry,budget:amount,timing};
  return {business,savedAt:Date.now()};
}
export function readChatHandoff(raw:string|null):Partial<Business>|null {
 try { const value=JSON.parse(raw||'null');if(!value||typeof value.savedAt!=='number'||value.savedAt>Date.now()+60000||value.savedAt<Date.now()-86400000)return null;
 const b=value.business;if(!b||typeof b.challenge!=='string'||!b.challenge.trim()||b.challenge.length>1500)return null;
 return Object.fromEntries(Object.entries(b).filter(([key,v])=>['company','industry','challenge','website','tools','volume','budget','timing'].includes(key)&&typeof v==='string'&&v.length<=(key==='challenge'?1500:200))) as Partial<Business>;
 }catch{return null;}
}
