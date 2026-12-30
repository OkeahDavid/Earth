import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createMetricsHandler} from '../netlify/functions/metrics.mjs';

const origin = 'https://interactive-earth-3d.netlify.app';
const id = 'a0000000-0000-4000-8000-000000000001';
const payload = {page:'/',sessionId:id,deviceType:'mobile',referrer:'https://example.test/a?private=1'};
const key = 'test-only-key';
const script=readFileSync(new URL('../js/metrics-tracking.js',import.meta.url),'utf8');

function browserVisit(extra={}) {
  const calls=[];
  runInNewContext(script,{
    window:{location:{origin,pathname:'/'}},
    navigator:{userAgent:'Mozilla Android Mobile'},
    document:{referrer:payload.referrer},
    crypto:{randomUUID:()=>id},
    URL,
    fetch:(url,options)=>{calls.push({url,options,body:JSON.parse(options.body)});return Promise.resolve();},
    ...extra
  });
  return calls;
}

test('globe records a minimal page view and sends only to its own origin',async()=>{
  const calls=browserVisit();
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'/api/metrics');
  assert.equal(calls[0].options.credentials,'omit');
  assert.deepEqual(calls[0].body,{...payload,referrer:'https://example.test'});
});

test('privacy signals and preview/local sites suppress page views',async()=>{
  for(const extra of [{window:{location:{origin:'http://localhost:1234',pathname:'/'}}},{navigator:{globalPrivacyControl:true}},{navigator:{doNotTrack:'1'}}]){
    assert.equal(browserVisit(extra).length,0);
  }
  assert.doesNotThrow(()=>browserVisit({fetch:()=>{throw Error('offline');}}));
});

function request(data=payload,headers={}) {
  return new Request(origin+'/api/metrics',{method:'POST',headers:{origin,'content-type':'application/json','sec-fetch-site':'same-origin',...headers},body:JSON.stringify(data)});
}

test('proxy sends server-held key and coarse country, stripping all extra fields', async () => {
  const handler=createMetricsHandler({getKey:()=>key,send:async(url,opts)=>{
    assert.equal(url,'https://metrics-hub.netlify.app/api/track');
    assert.equal(opts.redirect,'error');
    assert.deepEqual(JSON.parse(opts.body),{projectApiKey:key,...payload,referrer:'https://example.test',country:'Germany'});
    return new Response('{"success":true}');
  }});
  const result=await handler(request({...payload,projectApiKey:'spoof',userAgent:'private',country:'spoof',ip:'private',city:'private'}),{geo:{country:{name:'Germany'},city:'private'}});
  assert.equal(result.status,204);
  assert.equal(await result.text(),'');
  assert.equal(result.headers.get('cache-control'),'no-store');
});

test('proxy rejects invalid or foreign events and respects privacy headers',async()=>{
  let calls=0;
  const handler=createMetricsHandler({getKey:()=>key,send:async()=>{calls++;return new Response('ok');}});
  assert.equal((await handler(new Request(origin+'/api/metrics'))).status,405);
  assert.equal((await handler(request(payload,{origin:'https://other.test'}))).status,403);
  assert.equal((await handler(request(payload,{'sec-fetch-site':'cross-site'}))).status,403);
  assert.equal((await handler(request(payload,{'sec-gpc':'1'}))).status,204);
  assert.equal((await handler(request(payload,{dnt:'1'}))).status,204);
  assert.equal((await handler(request({...payload,page:'/private'}))).status,400);
  assert.equal((await handler(request({...payload,sessionId:'persistent-fingerprint'}))).status,400);
  assert.equal((await handler(request({...payload,extra:'a'.repeat(1100)}))).status,413);
  assert.equal(calls,0);
});

test('unconfigured or unavailable upstream does not leak keys',async()=>{
  assert.equal((await createMetricsHandler({getKey:()=>undefined})(request())).status,503);
  const handler=createMetricsHandler({getKey:()=>key,send:async()=>new Response(key,{status:401})});
  const result=await handler(request());
  assert.equal(result.status,502);
  assert.equal(await result.text(),'');
});
