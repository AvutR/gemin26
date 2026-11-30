import {z} from 'zod';
import {categories,keywords} from './domain';

const districtNames = {
  Ariyalur:'அரியலூர்', Chengalpattu:'செங்கல்பட்டு', Chennai:'சென்னை|Madras', Coimbatore:'கோயம்புத்தூர்|கோவை|Kovai',
  Cuddalore:'கடலூர்', Dharmapuri:'தருமபுரி|தர்மபுரி', Dindigul:'திண்டுக்கல்', Erode:'ஈரோடு',
  Kallakurichi:'கள்ளக்குறிச்சி', Kancheepuram:'காஞ்சிபுரம்|Kanchipuram', Kanniyakumari:'கன்னியாகுமரி|Kanyakumari',
  Karur:'கரூர்', Krishnagiri:'கிருஷ்ணகிரி', Madurai:'மதுரை', Mayiladuthurai:'மயிலாடுதுறை', Nagapattinam:'நாகப்பட்டினம்',
  Namakkal:'நாமக்கல்', Nilgiris:'நீலகிரி|The Nilgiris', Perambalur:'பெரம்பலூர்', Pudukkottai:'புதுக்கோட்டை',
  Ramanathapuram:'ராமநாதபுரம்|இராமநாதபுரம்', Ranipet:'ராணிப்பேட்டை', Salem:'சேலம்', Sivaganga:'சிவகங்கை',
  Tenkasi:'தென்காசி', Thanjavur:'தஞ்சாவூர்|Tanjore', Theni:'தேனி', Thoothukudi:'தூத்துக்குடி|Tuticorin',
  Tiruchirappalli:'திருச்சி|திருச்சிராப்பள்ளி|Trichy|Tiruchi', Tirunelveli:'திருநெல்வேலி|நெல்லை', Tirupathur:'திருப்பத்தூர்|Tirupattur',
  Tiruppur:'திருப்பூர்|Tirupur', Tiruvallur:'திருவள்ளூர்|Thiruvallur', Tiruvannamalai:'திருவண்ணாமலை', Tiruvarur:'திருவாரூர்|Thiruvarur',
  Vellore:'வேலூர்', Viluppuram:'விழுப்புரம்|Villupuram', Virudhunagar:'விருதுநகர்',
};
export const voiceDistricts=Object.keys(districtNames);
const districtPatterns=Object.entries(districtNames).map(([name,aliases])=>[name, new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${[name,...aliases.split('|')].join('|')})(?:யில்|யில|வில்|வுல|க்குள்|ல|ல்|க்கு)?(?![\\p{L}\\p{M}])`, 'iu',
)] as const);
export const voiceFieldsSchema=z.object({
  district:z.string().max(100).optional(),
  location:z.string().max(250).optional(),
  duration:z.string().max(120).optional(),
  category:z.enum(categories).optional(),
});
export type VoiceFields=z.infer<typeof voiceFieldsSchema>;

const durationPatterns=[
  /\b(?:since (?:yesterday|last (?:night|week|month)|(?:this )?(?:morning|afternoon|evening)|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:for\s+)?(?:the (?:last|past)\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|a|an|several|a few)\s+(?:minutes?|hours?|days?|weeks?|months?|years?)(?:\s+ago)?)\b/iu,
  /(?:நேற்று|நேத்து|இன்று காலை|இன்னைக்கு காலை|கடந்த வாரம்|கடந்த மாதம்)\s*(?:இருந்து|முதல்)|இன்று காலை|இன்னைக்கு காலை|(?:(?:கடந்த|போன)\s*)?(?:[0-9௦-௯]+|ஒரு|ஒண்ணு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|சில)\s*(?:நாட்களாக|நாளாக|நாளா|நாள்|நாட்கள்|தினங்களாக|மணி நேரமாக|மணி நேரம்|மணிநேரமா|வாரங்களாக|வாரமா|வாரம்|மாதங்களாக|மாசமா|மாதம்|வருடங்களாக)/u,
];
const englishPlace=/(?<![\p{L}\p{M}])(?:near|opposite|outside|behind|next to|in front of|at|on|in)\s+([^,.!?;\n]{2,90}?)(?=\s+(?:for|since|and|has|have|is|are|was|were|with|there)\b|[,.!?;\n]|$)/giu;
const tamilPlace=/([\p{L}\p{M}\p{N}]+(?:[ \t]+[\p{L}\p{M}\p{N}]+){0,4})\s+(?:அருகில்|அருகே|பக்கத்தில்|பக்கத்துல|பக்கத்தில|எதிரில்|எதிரே|முன்னால்|பின்னால்)/u;

export function extractVoiceFields(text:string):VoiceFields {
  const mentioned=districtPatterns.filter(([,pattern])=>pattern.test(text));
  const district=mentioned.length===1?mentioned[0][0]:undefined;
  const duration=durationPatterns.map(pattern=>text.match(pattern)?.[0]?.trim()).find(Boolean);
  const places=[...text.matchAll(englishPlace)].map(match=>match[1].trim()).filter(place=>
    !districtPatterns.some(([,pattern])=>place.replace(pattern,'').trim()==='') &&
    !/^(?:my|our) (?:home|house|area|street|village)$|^(?:the |a )?(?:morning|evening|night|water|air|front|back|danger)$/i.test(place),
  );
  const tamil=text.match(tamilPlace)?.[1]?.trim();
  const location=tamil||places.find(place=>/\b(?:street|road|avenue|lane|school|stop|temple|junction|market|gate|colony|nagar|bus|hospital|ward)\b/i.test(place))||places[0];
  const categoryIndex=[5,2,0,1,3,4,6,7].find(index=>keywords[index].test(text));
  return {district,location,duration,category:categoryIndex===undefined?undefined:categories[categoryIndex]};
}

export function groundVoiceFields(text:string,suggestions:VoiceFields):VoiceFields {
  const local=extractVoiceFields(text);
  const normalized=text.toLowerCase().normalize('NFC').replace(/\s+/g,' ');
  const spoken=(value?:string)=>value&&normalized.includes(value.trim().toLowerCase().normalize('NFC').replace(/\s+/g,' '))?value.trim():undefined;
  return {
    district:local.district,
    location:spoken(suggestions.location)||local.location,
    duration:spoken(suggestions.duration)||local.duration,
    category:suggestions.category==='Other'?local.category:suggestions.category||local.category,
  };
}
