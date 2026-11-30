import { z } from 'zod';

export const categories = ['Electricity','Water','Sewage','Roads','Sanitation','Street lighting','Municipal infrastructure','Land','Other'] as const;
export const languages = ['en','ta','hi'] as const;
export type Language = typeof languages[number];
export const statuses = ['Draft','Dispatched','Acknowledged','Assigned','In progress','Resolved','Reopened','Escalated'] as const;
export type Status = typeof statuses[number];
export type Role = 'citizen' | 'officer' | 'admin';
export const officialPortal = 'https://cmhelpline.tnega.org/';
export const defaultRoutes = ['Electricity distribution utility','Local water supply authority','Local sewerage authority','Local roads authority','Local sanitation authority','Local street lighting team','Municipal engineering team','District revenue office','Grievance intake team'];

export const inputSchema = z.object({
  transcript: z.string().trim().min(5).max(6000),
  language: z.enum(languages),
  district: z.string().trim().max(100),
  location: z.string().trim().max(250),
  duration: z.string().trim().max(120),
  shareMap:z.boolean().optional(),
  coords: z.tuple([z.number().min(-90).max(90),z.number().min(-180).max(180)]).optional(),
});
export type Intake = z.infer<typeof inputSchema>;
export const analysisSchema = z.object({
  category: z.enum(categories),
  priority: z.enum(['Routine','High','Urgent']),
  summary: z.string().min(1).max(2500),
  english: z.string().max(3500),
  preferred: z.string().min(1).max(3500),
});
export type Analysis = z.infer<typeof analysisSchema>;
export type Route = { category: typeof categories[number]; district: string; department: string; channel:'demo'|'portal'|'manual'; url: string; reminderHours: number; source: string };
export type Media = { id:string; name:string; type:string; at:string };
export type Event = { at:string; text:string; internal?:boolean; status?:Status };
export type Report = Intake & Analysis & {
  id:string; owner:string; status:Status; route:Route; created:string;
  events:Event[]; media:Media[]; assignee?:string; confirmed?:boolean;
  officialRef?:string; followers:string[];
};
export type State = {reports:Report[]; routes:Route[]};
export const keywords = [
  /power|electric|wire|voltage|transformer|current|மின்|கரண்ட்|கம்பி|बिजली|तार/i,
  /water|tap|pipeline|தண்ணீர்|குடிநீர்|पानी|नल/i,
  /sewer|drain|sewage|கழிவுநீர்|சாக்கடை|सीवर|नाली/i,
  /pothole|road|street damage|சாலை|ரோடு|सड़क|गड्ढ/i,
  /waste|garbage|rubbish|trash|குப்பை|कचरा/i,
  /street *light|தெருவிளக்கு|தெரு விளக்கு|स्ट्रीट लाइट/i,
  /bridge|infrastructure|footpath|பாலம்|நடைபாதை|पुल/i,
  /land|patta|survey|பட்டா|நிலம்|ज़मीन|जमीन/i,
];
const urgent = /sparks?|live wire|electric shock|exposed wire|overhang|fallen tree|மின்கம்பி|மின்சாரம் தாக்க|आग|चिंगारी|करंट/i;
export function analyzeLocal(input:Intake):Analysis {
  const index = [5,2,0,1,3,4,6,7].find(i => keywords[i].test(input.transcript));
  const category = categories[index ?? 8];
  const priority = urgent.test(input.transcript) ? 'Urgent' : /overflow|flood|blocked|வெள்ளம்|बाढ़/i.test(input.transcript) ? 'High' : 'Routine';
  const {transcript, language, location, district, duration} = input;
  const place = [location,district].filter(Boolean).join(', ');
  const english = `Subject: ${category} inspection request\nLocation: ${place || 'Awaiting confirmation'}\nDuration: ${duration || 'Unspecified'}\nPlease inspect the reported issue and provide a status update.\n${language === 'en' ? 'Resident report:\n'+transcript : 'The original resident report is attached below. English translation is unavailable in offline mode.'}`;
  const preferred = language === 'ta' ? `பொருள்: பொதுச் சேவை குறித்த புகார்\nஇடம்: ${place}\nகாலம்: ${duration}\nகுடியிருப்பாளர் பதிவு: ${transcript}\nதயவுசெய்து ஆய்வு செய்து நடவடிக்கை எடுக்கவும்.` : language === 'hi' ? `विषय: नागरिक सेवा संबंधी शिकायत\nस्थान: ${place}\nअवधि: ${duration}\nनिवासी का विवरण: ${transcript}\nकृपया जाँच कर कार्रवाई की जानकारी दें।` : english;
  return {category,priority,summary:transcript,english,preferred};
}

export function routeFor(routes:Route[], category:Analysis['category'], district:string) {
  return routes.find(r=>r.category===category && r.district===district) ??
    routes.find(r=>r.category===category && r.district==='Tamil Nadu') ??
    {category,district:'Tamil Nadu',department:'Grievance intake team',channel:'manual',url:officialPortal,reminderHours:0,source:''} as Route;
}

export const officerTransitions:Partial<Record<Status,Status[]>> = {
  Dispatched:['Acknowledged','Assigned'], Acknowledged:['Assigned','In progress'],
  Assigned:['In progress','Resolved'], 'In progress':['Resolved'],
  Reopened:['Assigned','In progress'], Escalated:['Assigned','In progress','Resolved'],
};
export function citizenActions(r:Report) {
  if(r.status==='Draft') return [];
  if(r.status==='Resolved') return r.confirmed ? ['Reopen'] : ['Confirm resolution','Reopen'];
  const overdue = r.route.reminderHours > 0 && Boolean(r.route.source) &&
    Date.now() - Date.parse(r.created) >= r.route.reminderHours * 3600000;
  return ['Request update', ...(overdue && r.status!=='Escalated' ? ['Escalate'] : [])];
}

function tokens(text:string) {
  return new Set(text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(word=>word.length>2));
}
export function similar(a:Intake & Analysis,b:Report) {
  if(a.category!==b.category || a.district!==b.district || b.status==='Draft' || b.status==='Resolved') return false;
  let nearby = a.location.toLowerCase().trim()===b.location.toLowerCase().trim() && a.location.length>0;
  if(a.coords && b.coords) {
    const [lat1,lon1] = a.coords.map(n=>n*Math.PI/180);
    const [lat2,lon2] = b.coords.map(n=>n*Math.PI/180);
    const h = Math.sin((lat2-lat1)/2)**2+Math.cos(lat1)*Math.cos(lat2)*Math.sin((lon2-lon1)/2)**2;
    nearby = 12742000*Math.asin(Math.sqrt(h))<=350;
  }
  const left = tokens(a.transcript);
  const right = tokens(b.transcript);
  const common = [...left].filter(word=>right.has(word)).length;
  return nearby && common/Math.max(1,new Set([...left,...right]).size)>=0.30;
}

export function seed():State {
  const routes:Route[] = categories.map((category,i)=>({category,district:'Tamil Nadu',department:defaultRoutes[i],channel:'demo',url:officialPortal,reminderHours:0,source:''}));
  const scenarios = [
    {transcript:'Streetlight not working on the main road near the bus stop.', location:'Anna Nagar, 2nd Avenue',status:'In progress',coords:[13.085,80.212],days:3},
    {transcript:'Drinking water supply has been interrupted for two days.', location:'Velachery, Tansi Nagar',status:'Acknowledged',coords:[12.975,80.223],days:5},
    {transcript:'A pothole near the school entrance needs repair.', location:'Mylapore, Luz Church Road',status:'Resolved',coords:[13.037,80.263],days:8},
  ] as const;
  const reports = scenarios.map((s,i):Report=>{
    const input:Intake = {transcript:s.transcript,location:s.location,language:'en',district:'Chennai',duration:'',shareMap:true,coords:[...s.coords]};
    const details=analyzeLocal(input);
    const created=new Date(Date.now()-s.days*86400000).toISOString();
    return {...input,...details,id:`CG-104${7-i}`,owner:'example',status:s.status,route:routeFor(routes,details.category,input.district),created,
      events:[{at:created,text:'Submitted to the simulated officer queue.',status:'Dispatched'},{at:new Date(Date.parse(created)+3600000).toISOString(),text:'Sample officer update.',status:s.status}],media:[],followers:[]};
  });
  return {reports,routes};
}
