import { randomBytes,randomUUID } from 'node:crypto';
import { NextRequest,NextResponse } from 'next/server';
import { z } from 'zod';
import { analysisSchema,categories,citizenActions,inputSchema,languages,officerTransitions,officialPortal,routeFor,similar,statuses,type Report,type Role,type Route,type State } from '../../../lib/domain';
import { deleteMedia,loadMedia,mediaExpired,saveMedia,sweepMedia,transact } from '../../../lib/store';
import { configured,extractSpokenDetails,structure,transcribe,translate } from '../../../lib/providers';

export const runtime='nodejs';
const demo=process.env.DEMO_MODE!=='false';
const fail=(error:string,status=400)=>NextResponse.json({error},{status});
class HttpError extends Error {constructor(public status:number,message:string){super(message);}}
const assert=(ok:unknown,status:number,message:string)=>{if(!ok)throw new HttpError(status,message);};
const publicIssue=(r:Report)=>({id:r.id,category:r.category,district:r.district,status:r.status,coords:r.coords?.map(n=>Math.round(n*100)/100),followers:r.followers.length});
const clean=(r:Report,role:Role)=>role==='citizen'?{...r,events:r.events.filter(e=>!e.internal),followers:[]}:r;
const readable=(r:Report,role:Role,id:string)=>role!=='citizen'||r.owner===id||r.owner==='example';
const acceptMedia=/^(audio\/(webm|ogg|mp4|mpeg|wav|x-m4a|aac)|video\/webm|image\/(png|jpeg|webp)|application\/pdf)$/;
const mediaFile=(v:FormDataEntryValue|null):v is File=>v instanceof File && v.size>0 && v.size<=8*1024*1024 && acceptMedia.test(v.type.split(';')[0]);
const now=()=>new Date().toISOString();
const hit=new Map<string,{at:number,count:number}>();
const rate=(id:string)=>{
  const time=Date.now();
  const slot=hit.get(id);
  if(hit.size>2000) for(const [key,value] of hit) if(time-value.at>60000)hit.delete(key);
  if(!slot||time-slot.at>60000)hit.set(id,{at:time,count:1});
  else assert(++slot.count<=50,429,'Too many requests. Try again in a minute.');
};
const routeSchema=z.object({
  category:z.enum(categories),district:z.string().trim().min(1).max(100),department:z.string().trim().min(1).max(120),
  channel:z.enum(['demo','portal','manual']),url:z.string().refine(s=>!s||/^https:\/\//.test(s)),
  reminderHours:z.number().int().min(0).max(8760),source:z.string().refine(s=>!s||/^https:\/\//.test(s)),
});
const resolveReport=(state:State,id:string)=> {
  const report=state.reports.find(r=>r.id===id);
  if(!report)throw new HttpError(404,'Report not found.');
  return report;
};
function session(req:NextRequest) {
  const id=req.cookies.get('civic_id')?.value;
  const role=req.cookies.get('civic_role')?.value;
  return {id:id && /^[a-f0-9]{36}$/.test(id)?id:'',role:(demo&&(role==='officer'||role==='admin')?role:'citizen') as Role};
}
function headers(req:NextRequest,response:NextResponse,id:string) {
  response.headers.set('Cache-Control','no-store');
  if(!session(req).id)response.cookies.set('civic_id',id,{httpOnly:true,sameSite:'strict',path:'/',maxAge:60*60*24*30});
  return response;
}
type Context={params:Promise<{action:string[]}>};
export async function GET(req:NextRequest,{params}:Context) {
  if (process.env.K_SERVICE) return fail('Endpoint not found.',404);
  const [action,id,mediaId]= (await params).action;
  const auth=session(req);
  const owner=auth.id||randomBytes(18).toString('hex');
  try {
    void sweepMedia().catch(console.error);
    if(action==='bootstrap') {
      const payload=await transact(state=>({
        role:auth.role,demo,ai:configured(),portal:officialPortal,
        reports:state.reports.filter(r=>(auth.role==='citizen'||r.status!=='Draft')&&(readable(r,auth.role,owner)||r.followers.includes(owner))).map(r=>
          readable(r,auth.role,owner)?clean(r,auth.role):{...publicIssue(r),following:true}),
        issues:state.reports.filter(r=>r.status!=='Draft'&&r.coords&&(r.shareMap||auth.role!=='citizen')).map(publicIssue),
        routes:auth.role==='admin'?state.routes:[],
      }));
      return headers(req,NextResponse.json(payload),owner);
    }
    if(action==='media') {
      const media=await transact(state=>{
        const report=resolveReport(state,id);
        assert(readable(report,auth.role,owner),404,'File not found.');
        const item=report.media.find(m=>m.id===mediaId);
        if(!item||mediaExpired(item.at))throw new HttpError(404,'File expired or unavailable.');
        return item;
      });
      const content=await loadMedia(media.id);
      const audio=media.type.startsWith('audio/')||media.type==='video/webm';
      return new NextResponse(new Uint8Array(content),{headers:{
        'Content-Type':media.type,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',
        'Content-Disposition':`${audio?'inline':'attachment'}; filename*=UTF-8''${encodeURIComponent(media.name)}`,
      }});
    }
    return fail('Endpoint not found.',404);
  } catch(error) {return handle(error);}
}
const handle=(error:unknown)=>{
  if(error instanceof HttpError)return fail(error.message,error.status);
  if(error instanceof z.ZodError)return fail('Check the highlighted details and try again.');
  if(error instanceof SyntaxError)return fail('The request could not be read.');
  console.error(error);
  return fail('The service could not complete the request. Please retry.',500);
};
export async function POST(req:NextRequest,{params}:Context) {
  if (process.env.K_SERVICE) return fail('Endpoint not found.',404);
  const [action,id]=(await params).action;
  const auth=session(req);
  const owner=auth.id;
  try {
    assert(owner,401,'Open the app before making changes.');
    assert(!req.headers.get('origin')||req.headers.get('origin')===req.nextUrl.origin||new URL(req.headers.get('origin')!).host===req.headers.get('host'),403,'Invalid request origin.');
    rate(owner);
    const length=Number(req.headers.get('content-length')||0);
    assert(length<=25*1024*1024,413,'Uploads must be under 25 MB in total.');
    if(action==='media'||action==='transcribe'||action==='officer-audio') {
      const form=await req.formData();
      const file=form.get('file');
      if(!mediaFile(file))throw new HttpError(400,'Choose an audio recording, PNG, JPEG, WebP or PDF under 8 MB.');
      if(action==='transcribe') {
        assert(file.type.startsWith('audio/')||file.type==='video/webm',400,'An audio recording is required.');
        assert(configured(),503,'Speech service key not set. Keep the recording and type the details.');
        const language=z.enum(languages).parse(form.get('language')||'en');
        try {
          const text=await transcribe(file,language);
          const fields=await extractSpokenDetails(text,language,true);
          return NextResponse.json({text,fields});
        }
        catch {return fail('Speech service unavailable. Keep the recording and type the details.',503);}
      }
      const access=await transact(state=>{
        const r=resolveReport(state,id);
        if(action==='officer-audio') {
          assert(auth.role!=='citizen' && r.status!=='Draft',403,'Officer access required.');
          assert(configured(),503,'Speech service key not set. Use a text update.');
        } else assert(r.owner===owner && auth.role==='citizen',403,'Only the report owner can add evidence.');
        return r;
      });
      const media={id:randomUUID(),name:file.name.slice(0,140),type:file.type.split(';')[0],at:now()};
      let message='';
      if(action==='officer-audio') {
        try {message=await translate(await transcribe(file),access.language);}
        catch {return fail('Voice update could not be transcribed. Use a text update.',503);}
      }
      await saveMedia(media,Buffer.from(await file.arrayBuffer()));
      try {
        await transact(state=>{
          const r=resolveReport(state,id);
          assert(r.media.length<12,409,'This complaint already has 12 attachments.');
          r.media.push(media);
          r.events.push({at:now(),text:message||'Supporting evidence added.'});
        },true);
      } catch(error) {await deleteMedia(media.id);throw error;}
      return NextResponse.json({ok:true});
    }
    const body=await req.json();
    if(action==='role') {
      assert(demo,403,'Demo access is disabled.');
      const role=z.enum(['citizen','officer','admin']).parse(body.role);
      const response=NextResponse.json({ok:true});
      response.cookies.set('civic_role',role,{httpOnly:true,sameSite:'strict',path:'/'});
      return response;
    }
    if(action==='analyze') {
      assert(auth.role==='citizen',403,'Switch to the citizen workspace.');
      const input=inputSchema.parse(body.input);
      const result=await structure(input,body.optIn===true);
      const category=z.enum(categories).safeParse(body.category);
      if(category.success) {
        result.analysis.english=result.analysis.english.replace('Subject: '+result.analysis.category+' inspection request','Subject: '+category.data+' inspection request');
        if(input.language==='en'&&result.provider!=='ai')result.analysis.preferred=result.analysis.english;
        result.analysis.category=category.data;
      }
      const routing=await transact(state=>({
        route:routeFor(state.routes,result.analysis.category,input.district),
        duplicates:state.reports.filter(r=>(r.shareMap||r.owner===owner)&&similar({...input,...result.analysis},r)).slice(0,5).map(publicIssue),
      }));
      return NextResponse.json({...result,...routing});
    }
    if(action==='create') {
      assert(auth.role==='citizen',403,'Switch to the citizen workspace.');
      const input=inputSchema.parse(body.input);
      const analysis=analysisSchema.parse(body.analysis);
      const idem=z.string().uuid().parse(body.requestId);
      const report=await transact(state=>{
        const reportId='CG-'+idem.replaceAll('-','').slice(0,12).toUpperCase();
        const previous=state.reports.find(r=>r.id===reportId);
        if(previous) {
          assert(previous.owner===owner,409,'Report identifier already exists.');
          return previous;
        }
        const route=routeFor(state.routes,analysis.category,input.district);
        const record:Report={...input,...analysis,id:reportId,owner,status:'Draft',created:now(),route,
          events:[{at:now(),text:'Complaint draft saved.',status:'Draft'}],followers:[],media:[]};
        state.reports.unshift(record);
        return record;
      },true);
      return NextResponse.json({id:report.id});
    }
    if(action==='route') {
      assert(auth.role==='admin',403,'Administrator access required.');
      const route=routeSchema.parse(body) as Route;
      assert(!route.reminderHours||Boolean(route.source),400,'Add a verified timeline source before setting escalation hours.');
      await transact(state=>{
        state.routes=state.routes.filter(r=>r.category!==route.category||r.district!==route.district);
        state.routes.unshift(route);
      },true);
      return NextResponse.json({ok:true});
    }
    if(action==='officer'&&body.translate===true&&typeof body.message==='string'&&body.message.trim()) {
      assert(auth.role!=='citizen',403,'Officer access required.');
      const report=await transact(state=>resolveReport(state,id));
      body.message=await translate(body.message.slice(0,3500),report.language);
    }
    await transact(state=>{
      const r=resolveReport(state,id);
      if(action==='follow') {
        assert(auth.role==='citizen'&&r.status!=='Draft'&&(r.shareMap||r.owner===owner||r.followers.includes(owner)),403,'This issue cannot be followed.');
        if(!r.followers.includes(owner)&&r.owner!==owner)r.followers.push(owner);
        return;
      }
      if(action==='draft') {
        assert(r.owner===owner&&auth.role==='citizen'&&r.status==='Draft',403,'Only the owner can edit this draft.');
        const input=inputSchema.parse(body.input);
        const analysis=analysisSchema.parse(body.analysis);
        Object.assign(r,input,analysis,{coords:input.coords,route:routeFor(state.routes,analysis.category,input.district)});
        r.events.push({at:now(),text:'Complaint draft updated.'});
        return;
      }
      if(action==='dispatch') {
        assert(r.owner===owner&&auth.role==='citizen',403,'Only the report owner can submit.');
        if(r.status!=='Draft')return;
        assert(r.location&&r.district,400,'Add a district and an issue location before submitting.');
        assert(demo&&r.route.channel==='demo',409,'Use the official portal or download the complaint for manual submission.');
        r.status='Dispatched';
        r.events.push({at:now(),text:'Dispatched to the simulated officer queue. No government submission was made.',status:r.status});
        return;
      }
      if(action==='citizen') {
        assert(r.owner===owner&&auth.role==='citizen',403,'Only the report owner can update this complaint.');
        const command=z.string().parse(body.command);
        assert(citizenActions(r).includes(command),409,'That action is unavailable for this status.');
        if(command==='Confirm resolution')r.confirmed=true;
        if(command==='Reopen'){r.status='Reopened';r.confirmed=false;}
        if(command==='Escalate')r.status='Escalated';
        r.events.push({at:now(),text:command==='Request update'?'Citizen requested an update.':command==='Reopen'?'Citizen reopened the complaint.':command==='Escalate'?'Citizen escalated the complaint in this workspace.':'Citizen confirmed the resolution.',status:r.status});
        return;
      }
      if(action==='officer') {
        assert(auth.role!=='citizen'&&r.status!=='Draft',403,'Officer access required.');
        const update=z.object({status:z.enum(statuses).optional(),message:z.string().trim().max(3500).optional(),assignee:z.string().trim().max(100).optional(),internal:z.boolean().optional()}).parse(body);
        if(update.status) {
          assert(officerTransitions[r.status]?.includes(update.status),409,'This status change is unavailable.');
          assert(update.status!=='Resolved'||Boolean(update.message),400,'Add a resolution update.');
          assert(!update.internal,400,'Status changes must be visible to the citizen.');
          r.status=update.status;
        }
        if(update.assignee) r.assignee=update.assignee;
        assert(update.status||update.message||update.assignee,400,'Add an update.');
        r.events.push({at:now(),status:update.status,text:update.message|| (update.assignee?`Assigned to ${update.assignee}.`:`Simulated officer set status to ${r.status}.`),internal:update.internal});
        return;
      }
      throw new HttpError(404,'Endpoint not found.');
    },true);
    return NextResponse.json({ok:true});
  } catch(error) {return handle(error);}
}
