import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeLocal,citizenActions,inputSchema,officerTransitions,routeFor,seed,similar,type Intake } from './domain';

const tamil:Intake={language:'ta',transcript:'ஒரு மரக்கிளை மின்கம்பி மீது தொங்குகிறது.',location:'School gate',district:'Chennai',duration:''};
test('Tamil electrical hazards are urgent and missing details remain unspecified',()=>{
  const result=analyzeLocal(tamil);
  assert.equal(result.category,'Electricity');
  assert.equal(result.priority,'Urgent');
  assert.match(result.english,/Unspecified/);
  assert.match(result.preferred,/மின்கம்பி/);
});
test('district-specific routing takes precedence',()=>{
  const {routes}=seed();
  const local={...routeFor(routes,'Electricity','Chennai'),district:'Chennai',department:'Chennai pilot desk'};
  assert.equal(routeFor([...routes,local],'Electricity','Chennai').department,'Chennai pilot desk');
  assert.equal(routeFor([...routes,local],'Electricity','Madurai').department,'Electricity distribution utility');
});
test('duplicate detection requires proximity and matching complaint content',()=>{
  const report=seed().reports[0];
  assert.ok(similar({...report},report));
  assert.ok(!similar({...report,coords:[8,77]},report));
  assert.ok(!similar({...report,transcript:'Trees obstruct the view of incoming buses.'},report));
});
test('transition rules protect resolution and source-backed escalations',()=>{
  const report=seed().reports[0];
  assert.deepEqual(officerTransitions['In progress'],['Resolved']);
  assert.deepEqual(citizenActions(report),['Request update']);
  assert.deepEqual(citizenActions({...report,status:'Resolved'}),['Confirm resolution','Reopen']);
  assert.ok(citizenActions({...report,route:{...report.route,reminderHours:1,source:'https://example.com'}}).includes('Escalate'));
});
test('out-of-range coordinates and empty transcripts are rejected',()=>{
  assert.equal(inputSchema.safeParse({...tamil,coords:[100,0]}).success,false);
  assert.equal(inputSchema.safeParse({...tamil,transcript:'   '}).success,false);
});
