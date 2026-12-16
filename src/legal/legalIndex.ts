/** Small index of the legal pages, safe to load at startup. The full text lives in legal.json and loads only when a page is opened. */
export type LegalId='faq'|'privacy'|'terms'|'subscriptions'|'deletion'|'permissions'|'content'|'licenses';
export const LEGAL_INDEX:{id:LegalId;title:string;summary:string}[]=[
 {id:'faq',title:'FAQs',summary:'Quick answers to common questions.'},
 {id:'privacy',title:'Privacy Policy',summary:'What Onion collects, why, and your choices.'},
 {id:'terms',title:'Terms of Service',summary:'The rules for using Onion.'},
 {id:'subscriptions',title:'Subscriptions, Payments & Refunds',summary:'Pricing, how Pro works and how to get a refund.'},
 {id:'deletion',title:'Data & Account Deletion',summary:'Delete your account and the data Onion holds.'},
 {id:'permissions',title:'Permissions & Data Safety',summary:'What Onion asks for and what leaves your device.'},
 {id:'content',title:'Copyright & Content Policy',summary:'Respecting creators, and how to report a problem.'},
 {id:'licenses',title:'Open-source Licenses & Notices',summary:'Third-party software that makes Onion possible.'},
];
/** Accepts an id, a title, or one of the older short names used by search. */
export function resolveLegal(name:string):LegalId|undefined{
 const n=name.trim().toLowerCase();
 const hit=LEGAL_INDEX.find(x=>x.id===n||x.title.toLowerCase()===n);
 if(hit)return hit.id;
 if(n==='licenses & copyright')return 'licenses';
 return undefined;
}
