import assert from 'node:assert/strict';
import {test} from 'node:test';
import {extractVoiceFields,groundVoiceFields} from './voice-fields';

test('fills district, landmark, duration and category from Indian English speech',()=>{
  assert.deepEqual(extractVoiceFields('In Chennai, a tree branch has been touching power lines near the North Gate School for two days. I can see sparks.'),{
    district:'Chennai',location:'the North Gate School',duration:'for two days',category:'Electricity',
  });
});

test('recognizes Tamil district suffixes and conversational durations',()=>{
  assert.deepEqual(extractVoiceFields('மதுரையில், அரசு பள்ளி அருகே, ரெண்டு நாளா மரக்கிளை மின்கம்பி மீது தொங்குகிறது.'),{
    district:'Madurai',location:'அரசு பள்ளி',duration:'ரெண்டு நாளா',category:'Electricity',
  });
});

test('handles mixed speech and leaves a missing address or ambiguous district for review',()=>{
  assert.deepEqual(extractVoiceFields('கோவையில், bus stop பக்கத்துல street light வேலை செய்யல, three days.'),{
    district:'Coimbatore',location:'bus stop',duration:'three days',category:'Street lighting',
  });
  const details=extractVoiceFields('There is a power outage in Chennai. My friend lives in Salem.');
  assert.equal(details.district,undefined);
  assert.equal(details.location,undefined);
  assert.equal(details.duration,undefined);
});

test('drops cloud suggestions that are absent from the transcript',()=>{
  const speech='The road near Anna Nagar School has a pothole.';
  const details=groundVoiceFields(speech,{district:'Chennai',location:'Rajaji School',duration:'three days',category:'Roads'});
  assert.equal(details.district,undefined);
  assert.equal(details.location,'Anna Nagar School');
  assert.equal(details.duration,undefined);
});
