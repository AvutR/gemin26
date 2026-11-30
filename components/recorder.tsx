'use client';
import {useEffect,useRef,useState} from 'react';
import {Mic,Square} from 'lucide-react';
import type {Language} from '../lib/domain';
type Recognition = {lang:string;continuous:boolean;interimResults:boolean;start:()=>void;stop:()=>void;
  onresult:((ev:{results:ArrayLike<ArrayLike<{transcript:string}>>})=>void)|null;onerror:(()=>void)|null;onend:(()=>void)|null};
export const locales={en:'en-IN',ta:'ta-IN',hi:'hi-IN'};
export function Recorder({language,onFile,onText,large=false,label,ready,disabled=false,cloud=false}:{language:Language;onFile:(file:File,text:string)=>void;onText:(text:string)=>void;large?:boolean;label?:string;ready?:()=>boolean;disabled?:boolean;cloud?:boolean}) {
  const [recording,setRecording]=useState(false);
  const [starting,setStarting]=useState(false);
  const [seconds,setSeconds]=useState(0);
  const [message,setMessage]=useState('');
  const recorder=useRef<MediaRecorder|null>(null);
  const stream=useRef<MediaStream|null>(null);
  const recognition=useRef<Recognition|null>(null);
  const [finishing,setFinishing]=useState(false);
  const timer=useRef<ReturnType<typeof setInterval>|null>(null);
  const alive=useRef(true);
  useEffect(()=>{
    alive.current=true;
    return ()=>{
      alive.current=false;
      if(recorder.current?.state==='recording')recorder.current.stop();
      recognition.current?.stop();
      stream.current?.getTracks().forEach(track=>track.stop());
      if(timer.current)clearInterval(timer.current);
    };
  },[]);
  function stop() {
    if(recorder.current?.state==='recording')recorder.current.stop();
    recognition.current?.stop();
    stream.current?.getTracks().forEach(track=>track.stop());
    if(timer.current)clearInterval(timer.current);
    setRecording(false);
    setFinishing(true);
  }
  async function start() {
    setMessage('');
    if(ready&&!ready())return;
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){
      setMessage('Microphone recording requires localhost or HTTPS and a supported browser. You can type instead.');
      return;
    }
    setStarting(true);
    try {
      stream.current=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
      if(!alive.current){stream.current.getTracks().forEach(track=>track.stop());return;}
      const formats=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'];
      const mimeType=formats.find(format=>MediaRecorder.isTypeSupported(format));
      const rec=new MediaRecorder(stream.current,mimeType?{mimeType}:undefined);
      recorder.current=rec;
      const chunks:Blob[]=[];
      let transcript='';
      let endRecognition:()=>void=()=>{};
      const recognitionDone=new Promise<void>(resolve=>{endRecognition=resolve;});
      rec.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      rec.onstop=async()=>{
        await Promise.race([recognitionDone,new Promise(resolve=>setTimeout(resolve,800))]);
        if(!alive.current)return;
        setFinishing(false);
        if(!chunks.length){setMessage('No audio was captured. Try recording again.');return;}
        const type=rec.mimeType||chunks[0].type||'audio/webm';
        const ext=type.includes('mp4')?'m4a':type.includes('ogg')?'ogg':'webm';
        onFile(new File(chunks,`Recording.${ext}`,{type:type.split(';')[0]}),transcript);
      };
      rec.start();
      setSeconds(0);
      const started=Date.now();
      timer.current=setInterval(()=>{
        const elapsed=Math.floor((Date.now()-started)/1000);
        setSeconds(elapsed);
        if(elapsed>=90)stop();
      },500);
      setRecording(true);
      const browser=window as unknown as {SpeechRecognition?:new()=>Recognition;webkitSpeechRecognition?:new()=>Recognition};
      const Speech=browser.SpeechRecognition||browser.webkitSpeechRecognition;
      if(Speech) {
        try {
          const service=new Speech();
          recognition.current=service;
          service.lang=locales[language];
          service.continuous=true;
          service.interimResults=true;
          service.onresult=event=>{
            transcript=Array.from(event.results,result=>result[0].transcript).join(' ').trim().slice(0,6000);
            if(alive.current)onText(transcript);
          };
          service.onend=endRecognition;
          service.onerror=()=>{
            endRecognition();
            if(alive.current&&!cloud)setMessage('Live transcription is unavailable. Your recording can still be played back.');
          };
          service.start();
        } catch {
          endRecognition();
          if(!cloud)setMessage('Live transcription is unavailable. You can type the details.');
        }
      } else {
        endRecognition();
        if(!cloud)setMessage('Live transcription is unavailable in this browser. You can type while recording.');
      }
    } catch {
      stream.current?.getTracks().forEach(track=>track.stop());
      setMessage('Microphone permission was declined or the device is unavailable. You can type instead.');
    } finally {if(alive.current)setStarting(false);}
  }
  return <div className={large?'recorder large':'recorder'}>
    <button type="button" className={large?'mic-button':'button secondary'} aria-label={recording?'Stop recording':label||'Start recording'} onClick={recording?stop:start} disabled={starting||finishing||(!recording&&disabled)}>
      {recording?<Square size={large?30:17} fill="currentColor"/>:<Mic size={large?36:18}/>}
      {!large&&(recording?'Stop recording':starting?'Opening microphone…':label||'Record voice')}
    </button>
    {large&&<strong>{recording?'Recording · tap to stop':starting?'Opening microphone…':label||'Tap to speak'}</strong>}
    {recording&&<span className="recording" role="status">● 0{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>}
    {message&&<small className="error">{message}</small>}
  </div>;
}
