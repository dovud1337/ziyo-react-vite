import assert from 'node:assert/strict';
import { test } from 'node:test';

test('upload allocation requires an authenticated user and handles unavailable storage', async (t) => {
  let handle;
  globalThis.Deno = {
    env: { get: (name) => ({
      SUPABASE_URL: 'https://auth.example.invalid', SUPABASE_ANON_KEY: 'public-test',
      BUNNY_API_KEY: 'local-fixture', BUNNY_LIBRARY_ID: '123',
    })[name] },
    serve: (handler) => { handle = handler; },
  };
  t.after(() => { delete globalThis.Deno; });
  await import('../supabase/functions/create-bunny-upload/index.ts');
  const incoming = (auth) => new Request('https://example.invalid/upload', {
    method:'POST', headers: auth ? { Authorization:auth } : {}, body:JSON.stringify({title:'Lesson'}),
  });
  const calls=[];
  let signed=false, storageOk=false;
  t.mock.method(globalThis,'fetch',async (url) => {
    calls.push(new URL(url).hostname);
    if (new URL(url).pathname === '/auth/v1/user') return Response.json({}, { status:signed ? 200 : 401 });
    return Response.json({guid:'test-video'}, { status:storageOk ? 200 : 503 });
  });
  assert.equal((await handle(incoming())).status,401);
  assert.deepEqual(calls,[]);
  assert.equal((await handle(incoming('Bearer fixture'))).status,401);
  assert.deepEqual(calls,['auth.example.invalid']);
  signed=true;
  assert.equal((await handle(incoming('Bearer fixture'))).status,502);
  storageOk=true;
  const response=await handle(incoming('Bearer fixture'));
  assert.equal(response.status,200);
  const data=await response.json();
  assert.equal(data.videoGuid,'test-video');
  assert.deepEqual(Object.keys(data).sort(),['expiration','libraryId','signature','videoGuid']);
});
