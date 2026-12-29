import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

// No external database URL is accepted. Both containers share a disposable local network namespace.
const engine = process.env.CONTAINER_ENGINE || 'podman';
const tag = 'noor-test-' + randomUUID();
const postgres = tag + '-db';
const rest = tag + '-api';
const secret = randomBytes(36).toString('hex');
const created = [];
function container(args, input) {
  return execFileSync(engine,args,{ input, encoding:'utf8', stdio:['pipe','pipe','pipe'] }).trim();
}
function psql(sql) {
  return container(['exec','-i',postgres,'psql','-v','ON_ERROR_STOP=1','-U','postgres'],sql);
}
const teacher = randomUUID(), student = randomUUID();
function jwt(sub) {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const message = [encode({alg:'HS256',typ:'JWT'}), encode({role:'authenticated',sub,exp:Math.floor(Date.now()/1000)+180})].join('.');
  return message+'.'+createHmac('sha256',secret).update(message).digest('base64url');
}
async function ready(check) {
  for (let i=0;i<80;i++) {
    try { if (await check()) return; } catch { /* Service is starting. */ }
    await delay(250);
  }
  throw new Error('Local test service did not become ready');
}
try {
  container(['run','-d','--rm','--name',postgres,'-p','127.0.0.1::3000',
    '-e','POSTGRES_HOST_AUTH_METHOD=trust','docker.io/library/postgres:17-alpine']);
  created.push(postgres);
  await ready(() => container(['exec',postgres,'pg_isready','-h','127.0.0.1','-U','postgres']).includes('accepting'));
  const dir = new URL('../supabase/migrations/',import.meta.url);
  const migrations = readdirSync(dir).sort().map((name)=>readFileSync(new URL(name,dir),'utf8')).join('\n');
  psql('begin;\n'+readFileSync(new URL('./bootstrap.sql',import.meta.url),'utf8')+'\n'+migrations+'\ncommit;');
  psql(`create role noor_api login noinherit;
    grant anon, authenticated to noor_api;
    insert into auth.users(id,email) values ('${teacher}','teacher@example.invalid'),('${student}','student@example.invalid');`);
  container(['run','-d','--rm','--name',rest,'--network','container:'+postgres,
    '-e','PGRST_DB_URI=postgres://noor_api@127.0.0.1:5432/postgres','-e','PGRST_DB_SCHEMAS=public',
    '-e','PGRST_DB_ANON_ROLE=anon','-e','PGRST_JWT_SECRET='+secret,'docker.io/postgrest/postgrest:v13.0.4']);
  created.push(rest);
  const origin = 'http://'+container(['port',postgres,'3000/tcp']);
  await ready(async()=> (await fetch(origin+'/course_cards')).ok);
  async function api(path, actor, body, prefer) {
    const response = await fetch(origin+'/'+path, {
      method:body===undefined?'GET':'POST', body:body===undefined?undefined:JSON.stringify(body),
      headers:{ 'Content-Type':'application/json', ...(prefer ? {Prefer: prefer} : {}), ...(actor?{Authorization:'Bearer '+jwt(actor)}:{}) },
    });
    const text=await response.text();
    assert.ok(response.ok, response.status+' '+text);
    return text ? JSON.parse(text) : null;
  }
  const course=await api('rpc/publish_course',teacher,{payload:{title:'HTTP course',category:'AI',level:'Beginner',price:100,
    sections:[{title:'Outline',lessons:[{type:'article',title:'Study material',content:'Enrolled reading',
      assignment:'Describe an example',quiz:{questions:[{prompt:'Pick A',options:['A','B'],correctIndex:0}]}}]}]}});
  const [card]=await api('course_cards?select=*');
  assert.equal(card.lesson_count,1);
  const [detail]=await api('courses?select=*,sections(id,title,position,lessons(id,title,type,position,is_preview,preview_video_url)),reviews(*),qna_questions(*,qna_replies(*))');
  const lesson=detail.sections[0].lessons[0].id;
  const material=(actor)=>api('rpc/lesson_material',actor,{p_lesson:lesson});
  assert.deepEqual(await material(),[]);
  assert.deepEqual(await material(student),[]);
  assert.equal((await material(teacher))[0].content,'Enrolled reading');
  await api('cart_items',student,{user_id:student,course_id:course});
  const submit=()=>api('rpc/create_order',student,{
    p_request:randomUUID(),p_courses:[course],p_method:'alif',p_coupon:'',p_total:100,
  });
  const [order, simultaneousOrder]=await Promise.all([submit(),submit()]);
  assert.equal(simultaneousOrder,order);
  assert.deepEqual(await api('orders?select=id',teacher),[]);
  assert.deepEqual(await material(student),[]);
  psql(`select public.confirm_order('${order}','local-settlement',100,'TJS');`);
  assert.equal((await material(student))[0].content,'Enrolled reading');
  assert.equal((await api('orders?select=id,status,order_items(course_id,title)',student))[0].status,'confirmed');
  const study = (await material(student))[0];
  assert.equal(study.assignment, 'Describe an example');
  assert.deepEqual(study.quiz.questions[0], {prompt:'Pick A',options:['A','B']});
  assert.equal((await api('rpc/submit_lesson_quiz', student, {p_lesson:lesson,p_answers:[0]})).passed,true);
  const finish = {user_id:student,course_id:course,lesson_id:lesson};
  await assert.rejects(api('completed_lessons',student,finish), /Submit the assignment/);
  for (const answer of ['First draft','Revised example']) {
    await api('lesson_submissions?on_conflict=user_id,lesson_id',student,
      {...finish,body:answer},'resolution=merge-duplicates,return=minimal');
  }
  assert.equal((await api('rpc/instructor_submissions',teacher,{}))[0].body,'Revised example');
  assert.deepEqual(await api('rpc/instructor_submissions',student,{}),[]);
  await api('support_messages',null,{name:'Guest',email:'guest@example.invalid',message:'Access query'});
  assert.deepEqual(await api('support_messages?select=id',student),[]);
  assert.ok((await api('course_categories?select=name')).some((row)=>row.name==='AI'));
  await api('completed_lessons',student,{user_id:student,course_id:course,lesson_id:lesson});
  assert.equal((await api('rpc/instructor_sales',teacher,{}))[0].revenue,100);
  const editable=await api('rpc/course_for_edit',teacher,{p_course:course});
  assert.equal(editable.sections[0].lessons[0].content,'Enrolled reading');
  editable.title='HTTP course updated';
  await api('rpc/update_course',teacher,{p_course:course,payload:editable});
  const [updatedCard]=await api('course_cards?select=title&id=eq.'+course);
  assert.equal(updatedCard.title,'HTTP course updated');
  console.log('PASS PostgreSQL 17 + PostgREST HTTP: catalog, embedding, lesson access, editing, order, receipt, grading, assignment resubmission, support, categories, progress and author totals.');
} finally {
  for (const name of created.reverse()) container(['stop','-t','1',name]);
}
