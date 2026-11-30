'use client';
import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {AudioLines,Check,ChevronDown,ChevronRight,ClipboardList,Download,Droplet,FileText,Globe2,Headphones,House,Keyboard,Landmark,Lightbulb,Map,MapPin,Mic,Plus,Radio,Route as RouteIcon,Settings,ShieldCheck,TriangleAlert,Trash2,Zap} from 'lucide-react';
import {categories,citizenActions,officerTransitions,statuses,type Analysis,type Intake,type Language,type Report,type Role,type Route} from '../lib/domain';
import {locales,Recorder} from './recorder';
import {extractVoiceFields,voiceDistricts,type VoiceFields} from '../lib/voice-fields';

type View='home'|'reports'|'map'|'help'|'intake'|'detail'|'officer'|'admin';
type Issue={id:string;category:string;district:string;status:string;coords?:number[];followers:number;following?:boolean};
type Bootstrap={role:Role;demo:boolean;ai:boolean;portal:string;reports:(Report|Issue)[];issues:Issue[];routes:Route[]};
type Preview={analysis:Analysis;route:Route;provider:string;duplicates:Issue[]};
const words={
  en:{share:'Share an approximate location on the issue map',home:'Home',reports:'My complaints',map:'Issue map',help:'Help',title:'What problem are you facing today?',intro:'Tell us in your own words. We’ll help turn what you say into a complaint you can track.',speak:'Tap to speak',type:'Type instead',recent:'Recent complaints',see:'View all',topics:'Common issues',topicNote:'Choose a category to get started',area:'Tamil Nadu',private:'Recordings are visible to demo officers. Use sample data.',details:'Describe the issue',location:'Street, village or nearby landmark',review:'Review complaint',district:'District',duration:'How long has this been happening?',consent:'I agree to microphone recording and browser speech recognition, which may use the browser provider’s service.',track:'Track a complaint'},
  ta:{share:'பிரச்சினை வரைபடத்தில் தோராயமான இடத்தைப் பகிரவும்',home:'முகப்பு',reports:'என் புகார்கள்',map:'பிரச்சினை வரைபடம்',help:'உதவி',title:'இன்று நீங்கள் என்ன பிரச்சினையை எதிர்கொள்கிறீர்கள்?',intro:'உங்கள் சொந்த வார்த்தைகளில் சொல்லுங்கள். அதைப் புகாராக மாற்றிக் கண்காணிக்க உதவுவோம்.',speak:'பேசத் தொடங்குங்கள்',type:'தட்டச்சு செய்யுங்கள்',recent:'சமீபத்திய புகார்கள்',see:'அனைத்தும்',topics:'பொதுவான பிரச்சினைகள்',topicNote:'தொடங்க ஒரு வகையைத் தேர்வு செய்யவும்',area:'தமிழ்நாடு',private:'ஒலிப்பதிவை மாதிரி அதிகாரிகள் பார்க்கலாம். மாதிரித் தரவைப் பயன்படுத்தவும்.',details:'பிரச்சினையை விவரிக்கவும்',location:'தெரு, கிராமம் அல்லது அருகிலுள்ள அடையாளம்',review:'புகாரைச் சரிபார்க்கவும்',district:'மாவட்டம்',duration:'எவ்வளவு காலமாக இந்தப் பிரச்சினை உள்ளது?',consent:'ஒலிப்பதிவுக்கும் உலாவியின் பேச்சு அறிதல் சேவைக்கும் ஒப்புக்கொள்கிறேன்.',track:'புகாரைக் கண்காணிக்கவும்'},
  hi:{share:'समस्या मानचित्र पर अनुमानित स्थान साझा करें',home:'होम',reports:'मेरी शिकायतें',map:'समस्या मानचित्र',help:'मदद',title:'आज आप किस समस्या का सामना कर रहे हैं?',intro:'अपने शब्दों में बताएं। हम उसे ऐसी शिकायत में बदलेंगे जिसकी प्रगति आप देख सकें।',speak:'बोलने के लिए टैप करें',type:'लिखकर बताएं',recent:'हाल की शिकायतें',see:'सभी देखें',topics:'आम समस्याएँ',topicNote:'शुरू करने के लिए एक श्रेणी चुनें',area:'तमिलनाडु',private:'डेमो अधिकारी रिकॉर्डिंग देख सकते हैं। नमूना डेटा इस्तेमाल करें।',details:'समस्या का विवरण दें',location:'सड़क, गाँव या आस-पास का पहचान स्थल',review:'शिकायत की समीक्षा करें',district:'ज़िला',duration:'यह समस्या कब से है?',consent:'मैं माइक्रोफ़ोन रिकॉर्डिंग और ब्राउज़र की वाक् पहचान सेवा के लिए सहमत हूँ।',track:'शिकायत की स्थिति देखें'},
};
const topicList=[
  ['Electricity','மின்சாரம்','बिजली',Zap],
  ['Water','குடிநீர்','पानी',Droplet],
  ['Roads','சாலைகள்','सड़कें',RouteIcon],
  ['Sanitation','தூய்மை','स्वच्छता',Trash2],
  ['Street lighting','தெரு விளக்கு','स्ट्रीट लाइट',Lightbulb],
  ['Other','மற்றவை','अन्य',Landmark],
] as const;
const label=(category:string,language:Language)=>{const item=topicList.find(t=>t[0]===category);return item?.[language==='ta'?1:language==='hi'?2:0]||category;};
const isReport=(item:Report|Issue):item is Report=>'transcript' in item;
async function api<T>(action:string,body?:object|FormData):Promise<T> {
  const response=await fetch('/api/'+action,body===undefined?{cache:'no-store'}:{
    method:'POST',headers:body instanceof FormData?undefined:{'Content-Type':'application/json'},
    body:body instanceof FormData?body:JSON.stringify(body),
  });
  const data=await response.json().catch(()=>({error:'Unable to reach the workspace. Try again.'}));
  if(!response.ok)throw new Error(data.error||'Request failed. Try again.');
  return data;
}
const badge=(value:string)=><span className={'badge '+value.toLowerCase().replaceAll(' ','-')}>{value}</span>;
const emptyIntake=(language:Language):Intake=>({transcript:'',language,district:'',location:'',duration:'',shareMap:false});
const formatDate=(date:string)=>new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(date));
const sample:Record<Language,string>={
  en:'In Chennai, a tree branch has been touching power lines near the North Gate School for two days. I can see sparks.',
  ta:'மதுரையில், அரசு பள்ளி அருகே, இரண்டு நாட்களாக மரக்கிளை மின்கம்பி மீது தொங்குகிறது. தீப்பொறி வருகிறது.',
  hi:'एक पेड़ की टहनी बिजली के तार पर लटक रही है और चिंगारी निकल रही है।',
};
function download(r:Report|({analysis:Analysis;route:Route}&Partial<Intake>)) {
  const details='analysis' in r?r.analysis:r;
  const text=[`Suggested authority: ${r.route.department}`,`Jurisdiction: ${r.district||r.route.district}`,details.english,details.preferred===details.english?'':details.preferred,'Original statement',r.transcript||''].filter(Boolean).join('\n\n');
  const url=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download='civic-complaint.txt';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function speak(text:string,language:Language) {
  if(!('speechSynthesis' in window))return;
  window.speechSynthesis.cancel();
  const message=new SpeechSynthesisUtterance(text);message.lang=locales[language];
  window.speechSynthesis.speak(message);
}

export default function Workspace(){
  const [language,setLanguage]=useState<Language>('en');
  const [view,setView]=useState<View>('home');
  const [data,setData]=useState<Bootstrap>();
  const [intake,setIntake]=useState<Intake>(emptyIntake('en'));
  const [preview,setPreview]=useState<Preview>();
  const [choice,setChoice]=useState('');
  const [consent,setConsent]=useState(false);
  const [voiceMode,setVoiceMode]=useState(false);
  const [optIn,setOptIn]=useState(false);
  const cloudConsent=useRef(false);
  function updateOptIn(checked:boolean){cloudConsent.current=checked;setOptIn(checked);}
  const [transcribing,setTranscribing]=useState(false);
  const [voiceMessage,setVoiceMessage]=useState('');
  const voiceRequest=useRef(0);
  const [voiceLanguage,setVoiceLanguage]=useState<Language>();
  const editedTranscript=useRef(false);
  const [recording,setRecording]=useState<File>();
  const [audioUrl,setAudioUrl]=useState('');
  const [files,setFiles]=useState<File[]>([]);
  const [selected,setSelected]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [filter,setFilter]=useState('All');
  const [priority,setPriority]=useState('All');
  const [mapIssue,setMapIssue]=useState('');
  const pending=useRef<{request:string;id?:string;uploaded:Set<File>}|null>(null);
  const w=words[language];
  const role=data?.role||'citizen';
  const refresh=useCallback(async()=>{const fresh=await api<Bootstrap>('bootstrap');setData(fresh);return fresh;},[]);
  useEffect(()=>{
    const saved=localStorage.getItem('civic-language');
    if(saved==='ta'||saved==='hi'){setLanguage(saved);setIntake(emptyIntake(saved));}
    refresh().then(fresh=>{if(fresh.role!=='citizen')setView(fresh.role);}).catch(e=>setError(e.message));
  },[refresh]);
  useEffect(()=>{
    if(!recording){setAudioUrl('');return;}
    const url=URL.createObjectURL(recording);setAudioUrl(url);
    return ()=>URL.revokeObjectURL(url);
  },[recording]);
  useEffect(()=>{document.documentElement.lang=language;localStorage.setItem('civic-language',language);},[language]);
  const all=data?.reports||[];
  const reports=all.filter(isReport);
  const current=reports.find(r=>r.id===selected);
  function go(next:View) {voiceRequest.current++;setTranscribing(false);setVoiceMessage('');setError('');setNotice('');setView(next);setFilter('All');setPriority('All');window.scrollTo(0,0);}
  function begin(voice:boolean,category='') {
    setIntake(emptyIntake(language));setPreview(undefined);setChoice(category);setVoiceMode(voice);
    setRecording(undefined);setVoiceLanguage(undefined);setFiles([]);setConsent(false);updateOptIn(false);pending.current=null;go('intake');
  }
  async function task(fn:()=>Promise<void>){
    setBusy(true);setError('');setNotice('');
    try {await fn();}catch(e){setError(e instanceof Error?e.message:'Something went wrong. Try again.');}
    finally {setBusy(false);}
  }
  function detail(id:string){setSelected(id);go('detail');}
  function setField<K extends keyof Intake>(key:K,value:Intake[K]) {setIntake(old=>({...old,[key]:value}));setPreview(undefined);}
  function fillSpokenFields(text:string,fields=extractVoiceFields(text),updateTranscript=true) {
    setIntake(old=>({
      ...old,transcript:updateTranscript?text:old.transcript,
      district:old.district||fields.district||'',location:old.location||fields.location||'',duration:old.duration||fields.duration||'',
    }));
    setChoice(old=>old||fields.category||'');
    setPreview(undefined);
  }
  async function finishRecording(file:File,browserText:string,spokenLanguage=language,useCloud=cloudConsent.current&&Boolean(data?.ai)) {
    const request=++voiceRequest.current;
    setRecording(file);
    setVoiceLanguage(spokenLanguage);
    if(!useCloud) {
      if(browserText&&!editedTranscript.current)fillSpokenFields(browserText);
      setVoiceMessage(editedTranscript.current?'Your transcript edits were kept. Use “Fill from transcript” to update empty fields.':browserText?'Review the details filled from your recording.':'Recording saved. Type what you said, then fill the form from the transcript.');
      return;
    }
    setVoiceMessage('Transcribing your recording and finding complaint details…');
    setTranscribing(true);
    try {
      const body=new FormData();
      body.set('file',file);
      body.set('language',spokenLanguage);
      const result=await api<{text:string;fields:VoiceFields}>('transcribe',body);
      if(request!==voiceRequest.current)return;
      if(!editedTranscript.current)fillSpokenFields(result.text,result.fields);
      setVoiceMessage(editedTranscript.current?'Your transcript edits were kept. Use “Fill from transcript” to update empty fields.':'Review the details filled from your recording.');
    } catch {
      if(request!==voiceRequest.current)return;
      if(browserText&&!editedTranscript.current)fillSpokenFields(browserText);
      setVoiceMessage(browserText?'Cloud transcription was unavailable. Review the browser transcript or retry.':'Cloud transcription was unavailable. Retry or type the details. Your recording is still available.');
    } finally {
      if(request===voiceRequest.current)setTranscribing(false);
    }
  }
  async function upload(id:string,file:File,path='media'){
    const body=new FormData();body.set('file',file);await api(path+'/'+id,body);
  }
  const submit=(dispatch:boolean)=>task(async()=>{
    if(!preview)return;
    if(dispatch&&(!intake.district||!intake.location))throw new Error('Add the district and a landmark or shared GPS location.');
    const draft=pending.current??={request:crypto.randomUUID(),uploaded:new Set()};
    if(!draft.id){draft.id=(await api<{id:string}>('create',{input:intake,analysis:preview.analysis,requestId:draft.request})).id;}
    else await api('draft/'+draft.id,{input:intake,analysis:preview.analysis});
    for(const file of [...(recording?[recording]:[]),...files]) {
      if(draft.uploaded.has(file))continue;
      await upload(draft.id,file);draft.uploaded.add(file);
    }
    if(dispatch)await api('dispatch/'+draft.id,{});
    await refresh();detail(draft.id);setNotice(dispatch?'Complaint sent to the simulated officer queue.':'Complaint draft saved.');
    pending.current=null;
  });
  function editDraft(r:Report){
    setLanguage(r.language);setIntake(r);setChoice(r.category);setRecording(undefined);setFiles([]);
    setPreview(undefined);setVoiceMode(false);setConsent(false);updateOptIn(false);
    pending.current={request:crypto.randomUUID(),id:r.id,uploaded:new Set()};go('intake');
  }
  function location(){
    setError('');
    if(!navigator.geolocation){setError('Location is unavailable. Enter a nearby landmark.');return;}
    navigator.geolocation.getCurrentPosition(({coords})=>{
      setIntake(old=>({...old,coords:[coords.latitude,coords.longitude],location:old.location||`GPS ${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`}));
      setPreview(undefined);
    },()=>setError('Location could not be accessed. Enter a nearby landmark.'),{timeout:8000,maximumAge:30000});
  }
  const analyze=(event:FormEvent)=>{event.preventDefault();void task(async()=>{
    const result=await api<Preview>('analyze',{input:intake,optIn,category:choice});
    setPreview(result);
    if(voiceMode&&!intake.location)speak(w.location,language);
  });};
  const changeRole=(next:Role)=>task(async()=>{await api('role',{role:next});await refresh();go(next==='citizen'?'home':next);});
  const nav=role==='citizen'?[['home',w.home,House],['reports',w.reports,ClipboardList],['map',w.map,Map],['help',w.help,Headphones]] as const:
    [['officer','Officer queue',ClipboardList],['map','Issue map',Map],...(role==='admin'?[['admin','Routing registry',Settings] as const]:[]),['help','Help',Headphones]] as const;
  const active=view==='intake'?'home':view==='detail'?(role==='citizen'?'reports':'officer'):view;

  return <div className="shell">
    <aside className="sidebar">
      <button className="brand" onClick={()=>go(role==='citizen'?'home':role)}><span className="brand-icon"><AudioLines size={23}/></span><span>Civic grievances<small>Citizen services</small></span></button>
      <nav aria-label="Main navigation">{nav.map(([target,name,Icon])=><button key={target} onClick={()=>go(target)} className={active===target?'nav active':'nav'} aria-current={active===target?'page':undefined}><Icon size={19}/>{name}</button>)}</nav>
      <div className="sidebar-bottom"><span className="sidebar-location"><MapPin size={17}/>{w.area}</span><div className="sidebar-demo"><Radio size={15}/> Independent prototype</div></div>
    </aside>
    <div className="main-shell">
      <header className="topbar">
        <span className="crumb">{nav.find(item=>item[0]===active)?.[1]||w.home}</span>
        <div className="top-actions">
          {data?.demo&&<label className="select compact"><span className="demo-dot"/><select aria-label="Demo role" value={role} onChange={e=>void changeRole(e.target.value as Role)} disabled={busy}><option value="citizen">Citizen demo</option><option value="officer">Officer demo</option><option value="admin">Admin demo</option></select><ChevronDown size={14}/></label>}
          <label className="select compact"><Globe2 size={17}/><select aria-label="Language" value={language} onChange={e=>{const next=e.target.value as Language;setLanguage(next);setField('language',next);}}><option value="en">English</option><option value="ta">தமிழ்</option><option value="hi">हिन्दी</option></select><ChevronDown size={14}/></label>
        </div>
      </header>
      <main className="content" aria-busy={busy}>
        {error&&<div className="banner error" role="alert"><TriangleAlert size={18}/><span>{error}</span><button onClick={()=>setError('')} aria-label="Dismiss error">×</button></div>}
        {notice&&<div className="banner success" role="status"><Check size={18}/><span>{notice}</span></div>}
        {view==='home'&&<>
          <section className="hero">
            <div className="hero-art" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/><i/></div>
            <div className="hero-content">
              <div className="region"><MapPin size={14}/>{w.area}</div>
              <h1>{w.title}</h1>
              <p>{w.intro}</p>
              <div className="hero-actions"><button className="home-mic" onClick={()=>begin(true)}><span><Mic size={28}/></span><strong>{w.speak}</strong></button><button className="button secondary typing" onClick={()=>begin(false)}><Keyboard size={18}/>{w.type}</button></div>
              <small className="privacy"><ShieldCheck size={15}/>{w.private}</small>
            </div>
          </section>
          <section className="section"><div className="section-heading"><div><h2>{w.topics}</h2><p>{w.topicNote}</p></div></div>
            <div className="topics">{topicList.map(([cat,ta,hi,Icon],i)=><button className="topic" key={cat} onClick={()=>begin(false,cat==='Other'?'':cat)}><span className={'topic-icon topic-'+i}><Icon size={22}/></span><strong>{language==='ta'?ta:language==='hi'?hi:cat}</strong></button>)}</div>
          </section>
          <section className="section"><div className="section-heading"><h2>{w.recent}</h2><button className="link-button" onClick={()=>go('reports')}>{w.see}<ChevronRight size={16}/></button></div>
            <ReportList reports={reports.slice(0,3)} open={detail}/>
          </section>
        </>}
        {view==='intake'&&<>
          <div className="section-heading"><div><button className="link-button" onClick={()=>go('home')}>{w.home}</button><h1>{preview?w.review:w.details}</h1></div></div>
          <form className="panel stack" onSubmit={analyze}>
            {voiceMode&&<div className="voice-panel"><label className="checkbox"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>{w.consent}</label>
              {data?.ai&&<label className="checkbox"><input type="checkbox" checked={optIn} onChange={e=>updateOptIn(e.target.checked)}/>Use cloud transcription and form filling. Your audio and transcript will be sent to the AI provider.</label>}
              <Recorder language={language} large label={w.speak} disabled={transcribing} cloud={optIn&&Boolean(data?.ai)} ready={()=>{
                if(!consent){setError('Give recording consent to use the microphone.');return false;}
                setError('');setVoiceMessage('');editedTranscript.current=false;return true;
              }} onText={text=>{if(!editedTranscript.current)setField('transcript',text);}} onFile={(file,text)=>void finishRecording(file,text)}/></div>}
            {voiceMessage&&<p role="status">{voiceMessage}</p>}
            {audioUrl&&<div className="row"><audio controls src={audioUrl}/>{data?.ai&&optIn&&<button type="button" className="button secondary" disabled={transcribing} onClick={()=>void finishRecording(recording!,intake.transcript,voiceLanguage,true)}>Retry cloud transcription</button>}<button type="button" className="link-button" onClick={()=>{voiceRequest.current++;setTranscribing(false);setVoiceMessage('');setRecording(undefined);}}>Remove recording</button></div>}
            <label>{w.details}<textarea rows={4} minLength={5} maxLength={6000} required value={intake.transcript} onChange={e=>{editedTranscript.current=true;setField('transcript',e.target.value);}} placeholder={w.intro}/></label>
            <div className="row"><button className="link-button" type="button" onClick={()=>{editedTranscript.current=true;fillSpokenFields(sample[language]);}}>Try a sample complaint</button><button className="link-button" type="button" disabled={!intake.transcript.trim()} onClick={()=>fillSpokenFields(intake.transcript)}>Fill from transcript</button>{!voiceMode&&<button type="button" className="link-button" onClick={()=>setVoiceMode(true)}>Use microphone</button>}</div>
            <div className="field-grid"><label>{w.district}<select value={intake.district} onChange={e=>setField('district',e.target.value)}><option value="">Choose district</option>{[...voiceDistricts,...(intake.district&&!voiceDistricts.includes(intake.district)?[intake.district]:[]),'Other Tamil Nadu district'].filter((d,i,all)=>all.indexOf(d)===i).map(d=><option key={d}>{d}</option>)}</select></label>
              <label>Category<select value={choice} onChange={e=>{setChoice(e.target.value);setPreview(undefined);}}><option value="">Suggest from description</option>{categories.map(c=><option key={c} value={c}>{label(c,language)}</option>)}</select></label></div>
            <label>{w.location}<input value={intake.location} onChange={e=>setField('location',e.target.value)} maxLength={250}/></label>
            <div className="row"><button type="button" className="button secondary" onClick={location}><MapPin size={17}/>Use my location</button><button type="button" className="button secondary" onClick={()=>speak(w.location,language)}><AudioLines size={17}/>Hear the question</button></div>
            {intake.coords&&<label className="checkbox"><input type="checkbox" checked={Boolean(intake.shareMap)} onChange={e=>setField('shareMap',e.target.checked)}/>{w.share}</label>}
            <label>{w.duration}<input value={intake.duration} onChange={e=>setField('duration',e.target.value)} maxLength={120} placeholder="Optional"/></label>
            <label>Photos or documents<input type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf" onChange={e=>setFiles(Array.from(e.target.files||[]))}/></label>
            {data?.ai&&!voiceMode&&<label className="checkbox"><input type="checkbox" checked={optIn} onChange={e=>updateOptIn(e.target.checked)}/>Send these complaint details to the optional AI provider.</label>}
            <button className="button primary" disabled={busy||transcribing||!data}>{busy?'Working…':w.review}<ChevronRight size={17}/></button>
          </form>
          {preview&&<section className="panel stack review" aria-live="polite">
            <div className="section-heading"><h2>Complaint review</h2>{badge(preview.analysis.priority)}</div>
            {preview.analysis.priority==='Urgent'&&<div className="banner error"><TriangleAlert size={20}/><span>Keep a safe distance. For immediate danger in India, <a href="tel:112">call 112</a>.</span></div>}
            {!intake.location&&<div className="banner"><MapPin size={19}/><span>{w.location}? Add it above before submitting.</span></div>}
            {preview.provider==='fallback'&&<div className="banner">Optional AI is unavailable. This draft uses local routing rules.</div>}
            <div className="meta"><span>{label(preview.analysis.category,language)}</span><span>{preview.route.department}</span><span>{intake.district}</span></div>
            <label>Complaint in English<textarea rows={6} maxLength={3500} value={preview.analysis.english} onChange={e=>setPreview({...preview,analysis:{...preview.analysis,english:e.target.value}})}/></label>
            {language!=='en'&&<label>Complaint in your language<textarea rows={6} maxLength={3500} value={preview.analysis.preferred} onChange={e=>setPreview({...preview,analysis:{...preview.analysis,preferred:e.target.value}})}/></label>}
            {preview.duplicates.map(issue=><div key={issue.id} className="banner"><span>Potential match · {issue.category} · {issue.id}</span><button className="link-button" onClick={()=>void task(async()=>{await api('follow/'+issue.id,{});await refresh();go('reports');setNotice('You are following the existing issue.');})}>Follow issue</button></div>)}
            <div className="row"><button disabled={busy} className="button secondary" onClick={()=>void submit(false)}>Save draft</button><button className="button secondary" onClick={()=>download({...preview,...intake})}><Download size={17}/>Download</button>
              {data?.demo&&preview.route.channel==='demo'?<button disabled={busy} className="button primary" onClick={()=>void submit(true)}>Submit to demo queue</button>:<a className="button primary" href={preview.route.url||data?.portal} target="_blank" rel="noreferrer">Open official portal</a>}</div>
          </section>}
        </>}
        {(view==='reports'||view==='officer')&&<>
          <div className="section-heading"><div><h1>{view==='reports'?w.reports:'Officer queue'}</h1><p>{view==='reports'?'Track complaints and see their latest updates.':'Review priority, assign work and post updates in the simulated workspace.'}</p></div>
          {view==='reports'&&<button className="button primary" onClick={()=>begin(true)}><Plus size={18}/> New complaint</button>}</div>
          {view==='officer'&&<div className="stats">
            {[['Open complaints',reports.filter(r=>!['Draft','Resolved'].includes(r.status)).length],['Urgent reports',reports.filter(r=>r.priority==='Urgent'&&!['Draft','Resolved'].includes(r.status)).length],['Resolved',reports.filter(r=>r.status==='Resolved').length],['Citizen confirmed',reports.filter(r=>r.confirmed).length]].map(([title,value])=><div key={title} className="panel"><strong>{value}</strong><span>{title}</span></div>)}
          </div>}
          <div className="row filters"><label>Status<select value={filter} onChange={e=>setFilter(e.target.value)}><option>All</option>{statuses.filter(s=>view==='reports'||s!=='Draft').map(s=><option key={s}>{s}</option>)}</select></label>
            {view==='officer'&&<label>Suggested priority<select value={priority} onChange={e=>setPriority(e.target.value)}>{['All','Urgent','High','Routine'].map(p=><option key={p}>{p}</option>)}</select></label>}</div>
          <ReportList reports={reports.filter(r=>(filter==='All'||r.status===filter)&&(view==='reports'||r.status!=='Draft')&&(priority==='All'||r.priority===priority))} open={detail}/>
          {view==='reports'&&all.some(r=>!isReport(r))&&<section className="panel stack"><h2>Followed issues</h2>{all.filter(r=>!isReport(r)).map(r=><div key={r.id} className="row"><strong>{r.category}</strong><span>{r.id} · {r.district}</span>{badge(r.status)}</div>)}</section>}
        </>}
        {view==='detail'&&current&&<ReportDetail key={current.id} report={current} role={role} data={data} busy={busy} back={()=>go(role==='citizen'?'reports':'officer')} run={task} update={refresh} upload={upload} edit={editDraft}/>}
        {view==='map'&&<IssueMap issues={data?.issues||[]} selected={mapIssue} choose={setMapIssue} follow={id=>void task(async()=>{await api('follow/'+id,{});await refresh();setNotice('Issue followed. Updates appear in My complaints.');})} role={role} open={detail}/>}
        {view==='admin'&&role==='admin'&&<Admin routes={data?.routes||[]} busy={busy} save={route=>void task(async()=>{await api('route',route);await refresh();setNotice('Routing rule saved.');})}/>}
        {view==='help'&&<section className="panel stack"><h1>{w.help}</h1><p>Report electricity, water, sanitation, road and other local issues with your voice or by typing. Review the draft before saving or sending it to the demo queue.</p>
          <p>Demo updates and complaint IDs are internal. For an official grievance, download the complaint and use Tamil Nadu’s grievance portal.</p>
          <div className="row"><a className="button secondary" href={data?.portal||'https://cmhelpline.tnega.org/'} target="_blank" rel="noreferrer">Tamil Nadu grievance portal</a><a className="button secondary" href="tel:112"><TriangleAlert size={17}/>Emergency · 112</a></div>
          <p>Voice recordings document what was reported. They do not verify the speaker’s identity or the underlying facts.</p></section>}
        <footer><ShieldCheck size={15}/>Independent civic prototype<span>Government delivery is simulated</span></footer>
      </main>
    </div>
  </div>;
}

function ReportList({reports,open}:{reports:Report[];open:(id:string)=>void}){
  return <div className="report-list">{reports.length?reports.map(r=>{
    const Icon=topicList.find(t=>t[0]===r.category)?.[3]||FileText;
    return <button className="report-row" key={r.id} onClick={()=>open(r.id)}>
      <span className="report-icon"><Icon size={20}/></span><span className="report-info"><strong>{r.summary}</strong><small>{r.id} <b>·</b> {r.location||r.district}{r.owner==='example'?' · Sample':''}</small></span>
      <span className="report-date">{formatDate(r.created)}</span>{badge(r.status)}<ChevronRight className="row-chevron" size={17}/>
    </button>;
  }):<p className="empty">No complaints match this view.</p>}</div>;
}

function ReportDetail({report:r,role,data,busy,back,run,update,upload,edit}:{report:Report;role:Role;data?:Bootstrap;busy:boolean;back:()=>void;run:(fn:()=>Promise<void>)=>Promise<void>;update:()=>Promise<Bootstrap>;upload:(id:string,file:File,path?:string)=>Promise<void>;edit:(r:Report)=>void}) {
  const [draftStatus,setDraftStatus]=useState('');
  const [message,setMessage]=useState('');
  const [assignee,setAssignee]=useState('');
  const [internal,setInternal]=useState(false);
  const [translation,setTranslation]=useState(false);
  const [evidence,setEvidence]=useState<File>();
  const [voice,setVoice]=useState(false);
  const owner=role==='citizen'&&r.owner!=='example';
  const officer=role!=='citizen'&&r.status!=='Draft';
  const change=(action:string,body:object)=>run(async()=>{await api(action+'/'+r.id,body);await update();});
  return <div className="stack">
    <button className="link-button back" onClick={back}>‹ Back to complaints</button>
    <section className="panel stack">
      <div className="section-heading"><div><div className="eyebrow">{r.id} · {r.owner==='example'?'Sample report':'Internal complaint ID'}</div><h1>{r.category}</h1></div>{badge(r.status)}</div>
      <p>{r.summary}</p><div className="meta"><span><MapPin size={16}/>{r.location||'Location pending'}{r.district&&', '+r.district}</span><span>{r.route.department}</span><span>{formatDate(r.created)}</span></div>
      <div className="row"><span>Suggested priority</span>{badge(r.priority)}{r.assignee&&<span>Assigned to {r.assignee}</span>}</div>
      {r.priority==='Urgent'&&<div className="banner error"><TriangleAlert size={18}/><span>Keep a safe distance. For immediate danger, <a href="tel:112">call 112</a>.</span></div>}
      <details><summary>Complaint and original transcript</summary><pre>{r.english}</pre>{r.preferred!==r.english&&<pre>{r.preferred}</pre>}<p>{r.transcript}</p><button className="button secondary" onClick={()=>speak(r.transcript,r.language)}><AudioLines size={17}/>Read aloud</button></details>
      <div className="row"><span className="chip">{r.officialRef?'Official reference '+r.officialRef:'No official acknowledgement'}</span><button className="button secondary" onClick={()=>download(r)}><Download size={17}/>Download</button>
      {r.status==='Draft'&&owner&&<button className="button secondary" onClick={()=>edit(r)}>Edit draft</button>}
      {r.status==='Draft'&&owner&&(r.route.channel==='demo'&&data?.demo?<button disabled={busy||!r.location||!r.district} className="button primary" onClick={()=>void change('dispatch',{})}>Submit to demo queue</button>:<a className="button primary" href={r.route.url||data?.portal} target="_blank" rel="noreferrer">Open official portal</a>)}</div>
    </section>
    <section className="panel stack"><h2>Activity timeline</h2><ol className="timeline">{r.events.map((event,i)=><li key={event.at+i}><div><strong>{event.internal?'Internal note':event.status||'Update'}</strong><small>{formatDate(event.at)}</small></div><p>{event.text}</p></li>)}</ol>
      {owner&&<div className="row">{citizenActions(r).map(command=><button key={command} disabled={busy} className="button secondary" onClick={()=>void change('citizen',{command})}>{command}</button>)}</div>}
    </section>
    <section className="panel stack"><h2>Supporting evidence</h2>
      {r.media.length===0&&<p>No attachments yet.</p>}
      {r.media.map(file=><div className="row" key={file.id}>{file.type.startsWith('audio/')||file.type==='video/webm'?<audio controls preload="metadata" src={`/api/media/${r.id}/${file.id}`}/>:<a href={`/api/media/${r.id}/${file.id}`} className="link-button">{file.name}<Download size={17}/></a>}</div>)}
      {owner&&<div className="row"><input aria-label="Choose supporting evidence" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" onChange={e=>setEvidence(e.target.files?.[0])}/><button className="button secondary" disabled={!evidence||busy} onClick={()=>void run(async()=>{if(evidence)await upload(r.id,evidence);setEvidence(undefined);await update();})}>Add evidence</button></div>}
    </section>
    {officer&&<form className="panel stack" onSubmit={e=>{e.preventDefault();void run(async()=>{
      await api('officer/'+r.id,{status:draftStatus||undefined,message,internal,assignee,translate:translation});
      await update();setDraftStatus('');setMessage('');setAssignee('');setInternal(false);setTranslation(false);
    });}}>
      <h2>Officer update</h2>
      <div className="field-grid"><label>Set status<select disabled={busy} value={draftStatus} onChange={e=>setDraftStatus(e.target.value)}><option value="">Keep current status</option>{officerTransitions[r.status]?.map(s=><option key={s}>{s}</option>)}</select></label>
      <label>Assignee<input disabled={busy} value={assignee} maxLength={100} onChange={e=>setAssignee(e.target.value)} placeholder={r.assignee||r.route.department}/></label></div>
      <label>Update<textarea disabled={busy} rows={3} maxLength={3500} value={message} onChange={e=>setMessage(e.target.value)}/></label>
      <label className="checkbox"><input type="checkbox" checked={internal} onChange={e=>setInternal(e.target.checked)}/>Internal note</label>
      {data?.ai&&<label className="checkbox"><input type="checkbox" checked={translation} onChange={e=>setTranslation(e.target.checked)}/>Translate using the optional AI provider</label>}
      <div className="row"><button className="button primary" disabled={busy||!(message.trim()||draftStatus||assignee.trim())}>Post update</button>{data?.ai&&<button type="button" className="button secondary" onClick={()=>setVoice(!voice)}>{voice?'Close voice reply':'Voice reply'}</button>}</div>
      {voice&&<><p>Recording an officer reply sends it to the optional transcription provider and posts the result publicly to this complaint.</p><Recorder language="en" onText={setMessage} onFile={file=>void run(async()=>{await upload(r.id,file,'officer-audio');await update();setVoice(false);})}/></>}
    </form>}
  </div>;
}

function IssueMap({issues,selected,choose,follow,role,open}:{issues:Issue[];selected:string;choose:(id:string)=>void;follow:(id:string)=>void;role:Role;open:(id:string)=>void}){
  const points=issues.filter(i=>i.coords);
  const picked=points.find(i=>i.id===selected);
  const clusters=Object.values(Object.groupBy(points,point=>point.coords!.join(','))).filter(group=>group!==undefined);
  const lat=points.map(p=>p.coords![0]),lng=points.map(p=>p.coords![1]);
  const lowY=Math.min(...lat,12.95)-0.025,highY=Math.max(...lat,13.10)+0.025;
  const lowX=Math.min(...lng,80.18)-0.025,highX=Math.max(...lng,80.28)+0.025;
  return <div className="stack"><div><h1>Issue map</h1><p>Approximate locations of reports shared on the map.</p></div>
    <div className="issue-map" aria-label="Geographic plot of reported issues"><span className="map-north">N ↑</span>{clusters.map(group=>{
      const point=group[0];
      const here=group.findIndex(issue=>issue.id===selected);
      return <button key={point.id}
      className={'pin '+(here>=0?'selected':'')} aria-label={group.length>1?`Show next of ${group.length} issues at this location`:point.category+' '+point.id} onClick={()=>choose(group[(here+1)%group.length].id)}
      style={{left:`${(point.coords![1]-lowX)/(highX-lowX)*100}%`,top:`${(highY-point.coords![0])/(highY-lowY)*100}%`}}><MapPin size={22}/>{group.length>1&&<small>{group.length}</small>}</button>;})}<span className="map-caption">Approximate location · latitude / longitude</span></div>
    {picked&&<div className="panel row"><strong>{picked.category}</strong><span>{picked.district} · {picked.id}</span>{badge(picked.status)}<span>{picked.followers} following</span>{role==='citizen'?<button className="button secondary" onClick={()=>follow(picked.id)}>Follow issue</button>:<button className="button secondary" onClick={()=>open(picked.id)}>Open complaint</button>}</div>}
    <div className="report-list">{points.map(i=><button key={i.id} className="report-row" onClick={()=>choose(i.id)}><span className="report-icon"><MapPin size={19}/></span><span className="report-info"><strong>{i.category}</strong><small>{i.district} · {i.id}</small></span>{badge(i.status)}</button>)}</div>
  </div>;
}

function Admin({routes,busy,save}:{routes:Route[];busy:boolean;save:(route:Route)=>void}) {
  const [form,setForm]=useState<Route>({category:'Electricity',district:'Tamil Nadu',department:'',url:'https://cmhelpline.tnega.org/',channel:'demo',reminderHours:0,source:''});
  const field=<K extends keyof Route>(key:K,value:Route[K])=>setForm(old=>({...old,[key]:value}));
  return <div className="stack"><div><h1>Routing registry</h1><p>District-specific rules take precedence over Tamil Nadu defaults.</p></div>
    <form className="panel stack" onSubmit={e=>{e.preventDefault();save(form);}}><h2>Routing rule</h2>
      <div className="field-grid"><label>Category<select value={form.category} onChange={e=>field('category',e.target.value as Route['category'])}>{categories.map(c=><option key={c}>{c}</option>)}</select></label><label>District or statewide rule<input required value={form.district} onChange={e=>field('district',e.target.value)}/></label></div>
      <label>Responsible department<input required value={form.department} onChange={e=>field('department',e.target.value)}/></label>
      <div className="field-grid"><label>Delivery channel<select value={form.channel} onChange={e=>field('channel',e.target.value as Route['channel'])}><option value="demo">Simulated queue</option><option value="portal">Official portal</option><option value="manual">Manual handoff</option></select></label><label>Portal or guidance URL<input type="url" value={form.url} onChange={e=>field('url',e.target.value)}/></label></div>
      <div className="field-grid"><label>Hours before escalation (0 disables)<input type="number" min="0" max="8760" value={form.reminderHours} onChange={e=>field('reminderHours',Number(e.target.value))}/></label><label>Verified timeline source<input type="url" required={form.reminderHours>0} value={form.source} onChange={e=>field('source',e.target.value)}/></label></div>
      <button className="button primary" disabled={busy}>Save routing rule</button>
    </form>
    <div className="report-list">{routes.map(route=><button className="report-row" key={route.category+route.district} onClick={()=>{setForm(route);window.scrollTo({top:0,behavior:'smooth'});}}><span className="report-icon"><RouteIcon size={18}/></span><span className="report-info"><strong>{route.department}</strong><small>{route.category} · {route.district} · {route.channel}</small></span><ChevronRight size={18}/></button>)}</div>
  </div>;
}
