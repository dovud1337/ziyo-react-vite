import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const migrationDir = new URL('../supabase/migrations/', import.meta.url);
const userId = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const rows = async (query, params) => (await db.query(query, params)).rows;
const scalar = async (query, params) => Object.values((await rows(query, params))[0])[0];
async function as(role, id, admin = false) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: id ? userId(id) : null, app_metadata: admin ? { role: 'admin' } : {} }),
  ]);
  await db.exec(`set role ${role}`);
}

let course, other, lesson, preview;
function document(title, price = 100) {
  return { title, category: 'AI', level: 'Beginner', price, sections: [{ title: 'Program', lessons: [
    { title: 'Private', content: 'Private material', type: 'article' },
    { title: 'Preview', content: 'Public introduction', type: 'video', isPreview: true, videoUrl: 'https://example.invalid/intro' },
  ] }] };
}
before(async () => {
  await db.exec(await readFile(new URL('./bootstrap.sql', import.meta.url), 'utf8'));
  for (const name of (await readdir(migrationDir)).sort()) {
    const sql = await readFile(new URL(name, migrationDir), 'utf8');
    await db.transaction((tx) => tx.exec(sql));
  }
  for (const n of [1, 2, 3, 4]) {
    await db.query('insert into auth.users values ($1,$2,$3)', [userId(n), `u${n}@example.invalid`, { name: 'User ' + n }]);
  }
  await as('authenticated', 1);
  course = await scalar('select public.publish_course($1)', [document('First')]);
  await as('authenticated', 4);
  other = await scalar('select public.publish_course($1)', [document('Other', 200)]);
  [lesson, preview] = (await rows('select id from lessons where course_id=$1 order by position', [course])).map((r) => r.id);
});
after(() => db.close());

test('catalog and explicit previews are public; full material is scoped to the owner or enrollment', async () => {
  await as('anon');
  const cards = await rows('select * from course_cards order by id');
  assert.equal(cards.length, 2);
  assert.equal(Number(cards[0].lesson_count), 2);
  assert.equal(cards[0].first_video_url, 'https://example.invalid/intro');
  assert.equal((await rows('select * from lesson_material($1)', [lesson])).length, 0);
  assert.equal(await scalar('select content from lesson_material($1)', [preview]), 'Public introduction');
  for (const role of ['anon', 'authenticated']) {
    for (const col of ['content','video_url','resources','quiz']) {
      assert.equal(await scalar("select has_column_privilege($1,'public.lessons',$2,'SELECT')", [role,col]), false);
    }
    assert.equal(await scalar("select has_function_privilege($1,'public.confirm_order(uuid,text,numeric,text)','EXECUTE')", [role]), false);
    assert.equal(await scalar("select has_table_privilege($1,'public.enrollments','INSERT')", [role]), false);
    assert.equal(await scalar("select has_table_privilege($1,'public.courses','INSERT')", [role]), false);
  }
  await as('authenticated', 4);
  assert.deepEqual(await rows('select * from lesson_material($1)', [lesson]), []);
  await as('authenticated', 1);
  assert.equal(await scalar('select content from lesson_material($1)', [lesson]), 'Private material');
});

test('invalid publication rolls back the course and its sections', async () => {
  await as('authenticated', 1);
  const invalid = document('Incomplete');
  invalid.sections.push({ title: 'Empty', lessons: [] });
  await assert.rejects(scalar('select publish_course($1)', [invalid]), /Invalid section/);
  assert.equal(Number(await scalar("select count(*) from courses where title='Incomplete'")), 0);
});

test('orders are idempotent, receipts are private, progress is constrained and sales use settled prices', async () => {
  for (const student of [2,3]) {
    await as('authenticated', student);
    await db.query('insert into cart_items(user_id,course_id) values ($1,$2)', [userId(student),course]);
    const args = [userId(student + 10),[course],'SALE20','alif',80];
    const create = (params) => scalar('select create_order($1,$2,$3,$4,$5)', params);
    const order = await create(args);
    assert.equal(await create(args), order);
    assert.equal(await create([userId(student + 20),...args.slice(1)]), order);
    assert.deepEqual(await rows('select * from lesson_material($1)', [lesson]), []);
    const save = (cid) => db.query('insert into completed_lessons(user_id,course_id,lesson_id) values ($1,$2,$3)', [userId(student),cid,lesson]);
    await assert.rejects(save(course), /foreign key/i);
    await as('authenticated', 1);
    assert.deepEqual(await rows('select id from orders where id=$1', [order]), []);
    await as('service_role');
    const confirm = (amount) => db.query('select confirm_order($1,$2,$3,$4)', [order,'test/'+student,amount,'TJS']);
    await assert.rejects(confirm(79), /Payment mismatch/);
    await confirm(80);
    await confirm(80);
    await as('authenticated', student);
    assert.equal(await scalar('select status from orders where id=$1',[order]), 'confirmed');
    assert.equal(await scalar('select content from lesson_material($1)',[lesson]), 'Private material');
    await save(course);
    assert.deepEqual(await rows('select * from cart_items'), []);
    assert.deepEqual(await rows('select * from instructor_sales()'), []);
  }
  await as('authenticated', 2);
  await db.query('insert into cart_items(user_id,course_id) values ($1,$2)', [userId(2), other]);
  const order = await scalar('select create_order($1,$2,$3,$4,$5)',[userId(100),[other],'','card',200]);
  await db.exec('reset role');
  await db.query('insert into enrollments(user_id,course_id) values ($1,$2)', [userId(2), other]);
  await as('service_role');
  await db.query("select confirm_order($1,'second-course',200,'TJS')",[order]);
  await as('authenticated', 2);
  await assert.rejects(db.query('update completed_lessons set course_id=$1', [other]), /permission denied/);
  const wrongLesson = await scalar('select id from lessons where course_id=$1 order by id desc limit 1',[other]);
  await assert.rejects(db.query('insert into completed_lessons(user_id,course_id,lesson_id) values ($1,$2,$3)',[userId(2),course,wrongLesson]), /foreign key/i);
  await as('authenticated', 1);
  const sales = await rows('select * from instructor_sales()');
  assert.equal(sales.length,1);
  assert.equal(Number(sales[0].sales),2);
  assert.equal(Number(sales[0].revenue),160);
  assert.equal(sales[0].course_id,course);
  await as('authenticated', 4);
  assert.equal(Number(await scalar('select revenue from instructor_sales()')),200);
  await assert.rejects(scalar('select admin_enrollment_count()'), /Forbidden/);
  await as('authenticated', 4, true);
  assert.equal(Number(await scalar('select admin_enrollment_count()')),3);
  const adminUsers = await rows('select * from admin_users()');
  assert.equal(adminUsers.length, 4);
  const adminOrders = await rows('select * from admin_orders()');
  assert.equal(adminOrders.length, 3);
  assert.equal(adminOrders.filter((o) => o.status === 'confirmed').length, 3);
  await as('authenticated', 2);
  await assert.rejects(rows('select * from admin_users()'), /Forbidden/);
  await assert.rejects(rows('select * from admin_orders()'), /Forbidden/);
});

test('authors edit their own course atomically and preserve existing lesson progress', async () => {
  await as('authenticated', 2);
  await assert.rejects(scalar('select course_for_edit($1)', [course]), /Forbidden/);
  await assert.rejects(scalar('select update_course($1,$2)', [course, document('Hijacked')]), /Forbidden/);
  await as('authenticated', 1);
  const draft = await scalar('select course_for_edit($1)', [course]);
  assert.equal(draft.title, 'First');
  assert.equal(draft.sections[0].lessons[0].content, 'Private material');
  const originalLessonId = draft.sections[0].lessons[0].id;
  draft.title = 'First Updated';
  draft.sections[0].lessons[0].title = 'Private Updated';
  draft.sections[0].lessons[0].content = 'Updated reading';
  draft.sections[0].lessons.push({ title: 'Bonus', type: 'article', content: 'Extra notes', isPreview: false });
  await scalar('select update_course($1,$2)', [course, draft]);
  assert.equal(await scalar('select title from courses where id=$1', [course]), 'First Updated');
  assert.equal(await scalar('select content from lesson_material($1)', [originalLessonId]), 'Updated reading');
  assert.equal(Number(await scalar('select count(*) from lessons where course_id=$1', [course])), 3);
  await as('authenticated', 2);
  assert.equal(Number(await scalar('select count(*) from completed_lessons where course_id=$1 and lesson_id=$2', [course, originalLessonId])), 1);
  await as('authenticated', 1);
  await assert.rejects(scalar('select update_course($1,$2)', [course, { ...draft, sections: [{ title: 'Bad', lessons: [] }] }]), /Invalid section/);
  assert.equal(await scalar('select title from courses where id=$1', [course]), 'First Updated');
});

test('drafts, resources, quizzes, notes, last lesson, free enroll, moderation and audit log', async () => {
  await as('authenticated', 1);
  const draftDoc = {
    title: 'Draft Course', category: 'AI', level: 'Начальный', language: 'en', durationMinutes: 90,
    requirements: 'Basic JS', outcomes: 'Build apps', status: 'draft', price: 0,
    sections: [{ title: 'Intro', lessons: [{
      title: 'Step 1', type: 'article', content: 'Draft text', isPreview: true,
      resources: [{ title: 'Docs', url: 'https://example.invalid/docs' }],
      quiz: { questions: [{ prompt: '2+2?', options: ['3', '4'], correctIndex: 1 }] },
    }] }],
  };
  const draftId = await scalar('select publish_course($1)', [draftDoc]);
  const draftLesson = await scalar('select id from lessons where course_id=$1 limit 1', [draftId]);
  await as('anon');
  assert.equal((await rows('select id from course_cards where id=$1', [draftId])).length, 0);
  assert.deepEqual(await rows('select title from sections where course_id=$1', [draftId]), []);
  assert.deepEqual(await rows('select title,preview_video_url from lessons where course_id=$1', [draftId]), []);
  assert.deepEqual(await rows('select * from lesson_material($1)', [draftLesson]), []);
  await as('authenticated', 2);
  await assert.rejects(scalar('select enroll_free($1)', [draftId]), /Course not found/);
  await as('authenticated', 1);
  assert.equal((await rows('select id from instructor_courses() where id=$1', [draftId])).length, 1);
  await scalar('select update_course($1,$2)', [draftId, { ...draftDoc, status: 'published' }]);
  await as('authenticated', 2);
  assert.equal(await scalar('select enroll_free($1)', [draftId]), true);
  assert.equal(await scalar('select enroll_free($1)', [draftId]), true);
  const freeLesson = await scalar('select id from lessons where course_id=$1 limit 1', [draftId]);
  const mat = (await rows('select * from lesson_material($1)', [freeLesson]))[0];
  assert.equal(mat.resources.length, 1);
  assert.deepEqual(mat.quiz.questions, [{ prompt: '2+2?', options: ['3', '4'] }]);
  await db.query('select save_last_lesson($1,$2)', [draftId, freeLesson]);
  assert.equal(await scalar('select last_lesson_id from enrollments where course_id=$1', [draftId]), freeLesson);
  await db.query('insert into lesson_notes(user_id,course_id,lesson_id,content) values ($1,$2,$3,$4)', [userId(2), draftId, freeLesson, 'My note']);
  assert.equal(await scalar("select has_table_privilege('authenticated','quiz_attempts','INSERT')"), false);
  const submit = (answers) => scalar('select submit_lesson_quiz($1,$2)', [freeLesson, answers]);
  const finish = () => db.query('insert into completed_lessons(user_id,course_id,lesson_id) values ($1,$2,$3)',
    [userId(2), draftId, freeLesson]);
  await assert.rejects(submit([]), /Choose one option/);
  await assert.rejects(submit([2]), /Choose one option/);
  assert.deepEqual(await submit([0]), { score: 0, total: 1, passed: false });
  await assert.rejects(finish(), /Pass the quiz/);
  assert.deepEqual(await submit([1]), { score: 1, total: 1, passed: true });
  await finish();
  assert.ok(await scalar('select completed_at from completed_lessons where lesson_id=$1', [freeLesson]));
  assert.equal(await scalar('select verified from quiz_attempts where lesson_id=$1', [freeLesson]), true);
  await as('authenticated', 3);
  await assert.rejects(submit([1]), /Enrollment required/);
  await as('authenticated', 2);
  await db.query('insert into reviews(course_id,author_id,author_name,rating,text) values ($1,$2,$3,5,$4)', [draftId, userId(2), 'User 2', 'Great!']);
  const reportId = await scalar("insert into reports(reporter_id,target_type,target_id,reason) values ($1,'course',$2,'Needs check') returning id", [userId(2), String(draftId)]);
  await as('authenticated', 1);
  assert.equal((await rows('select * from instructor_reviews() where course_id=$1', [draftId])).length, 1);
  const stu = (await rows('select * from instructor_students() where course_id=$1', [draftId]))[0];
  assert.equal(Number(stu.student_count), 1);
  await as('authenticated', 2);
  await assert.rejects(rows('select * from admin_audit_logs()'), /Forbidden/);
  await as('authenticated', 4, true);
  await db.query("select admin_set_course_status($1,'archived')", [draftId]);
  await as('authenticated', 2);
  assert.equal((await rows('select id from enrolled_course_cards where id=$1', [draftId])).length, 1);
  assert.equal((await rows('select id from course_cards where id=$1', [draftId])).length, 0);
  assert.equal(await scalar('select title from lessons where id=$1', [freeLesson]), 'Step 1');
  assert.equal(await scalar('select content from lesson_material($1)', [freeLesson]), 'Draft text');
  await as('authenticated', 3);
  assert.deepEqual(await rows('select title from lessons where id=$1', [freeLesson]), []);
  assert.deepEqual(await rows('select id from enrolled_course_cards where id=$1', [draftId]), []);
  await as('authenticated', 4, true);
  await db.query("select admin_resolve_report($1,'resolved')", [reportId]);
  const revId = await scalar('select id from admin_reviews() where course_id=$1 limit 1', [draftId]);
  await db.query('select admin_delete_review($1)', [revId]);
  await db.query('select admin_set_user_blocked($1,true)', [userId(3)]);
  const logs = await rows('select * from admin_audit_logs()');
  assert.ok(logs.length >= 4);
  await as('authenticated', 3);
  await assert.rejects(scalar('select publish_course($1)', [document('Blocked')]), /Account blocked/);
  await as('authenticated', 4, true);
  await db.query('select admin_set_user_blocked($1,false)', [userId(3)]);
});

test('zero-price course is confirmed once without a payment and legacy enrollments do not invent revenue', async () => {
  await as('authenticated', 1);
  const id = await scalar('select publish_course($1)', [document('Free',0)]);
  await as('authenticated', 3);
  await db.query('insert into cart_items(user_id,course_id) values ($1,$2)', [userId(3),id]);
  const args = [userId(130),[id],'','card',0];
  const order = await scalar('select create_order($1,$2,$3,$4,$5)',args);
  assert.equal(await scalar('select create_order($1,$2,$3,$4,$5)',args),order);
  assert.equal(await scalar('select status from orders where id=$1',[order]),'confirmed');
  assert.equal(Number(await scalar('select count(*) from enrollments where course_id=$1',[id])),1);
  await db.exec('reset role');
  await db.query('insert into enrollments(user_id,course_id) values ($1,$2)',[userId(4),id]);
  await as('authenticated', 1);
  const [row] = await rows('select sales,revenue from instructor_sales() where course_id=$1',[id]);
  assert.equal(Number(row.sales),1);
  assert.equal(Number(row.revenue),0);
});

test('pending checkout, free enrollment, cancellation and replacement order have independent lifecycles', async () => {
  await as('authenticated', 1);
  const paid = await scalar('select publish_course($1)', [document('Paid order')]);
  const free = await scalar('select publish_course($1)', [document('Free alongside pending', 0)]);
  await as('authenticated', 2);
  await db.query('insert into cart_items(user_id,course_id) values ($1,$2)', [userId(2), paid]);
  const create = (request) => scalar('select create_order($1,$2,$3,$4,$5)', [request, [paid], '', 'card', 100]);
  const first = await create(userId(200));
  assert.equal(await scalar('select enroll_free($1)', [free]), true);
  assert.equal(await scalar('select status from orders where id=$1', [first]), 'pending');
  await as('authenticated', 3);
  await assert.rejects(db.query('select cancel_order($1)', [first]), /Order unavailable/);
  await as('authenticated', 2);
  await db.query('select cancel_order($1)', [first]);
  await db.query('select cancel_order($1)', [first]);
  assert.equal(await scalar('select status from orders where id=$1', [first]), 'cancelled');
  assert.equal(Number(await scalar('select count(*) from enrollments where course_id=$1', [paid])), 0);
  await as('service_role');
  await assert.rejects(db.query("select confirm_order($1,'cancelled-payment',100,'TJS')", [first]), /cancelled/);
  await as('authenticated', 2);
  const second = await create(userId(201));
  assert.notEqual(second, first);
  await as('authenticated', 4, true);
  await db.query('select cancel_order($1)', [second]);
  assert.equal(await scalar("select count(*)::int from admin_audit_logs() where action='order.cancel' and target_id=$1", [second]), 1);
  await db.query('select admin_set_user_blocked($1,true)', [userId(2)]);
  await as('authenticated', 2);
  await assert.rejects(create(userId(202)), /Account unavailable/);
  await as('authenticated', 4, true);
  await db.query('select admin_set_user_blocked($1,false)', [userId(2)]);
  await db.query("select admin_set_course_status($1,'archived')", [paid]);
  await as('authenticated', 2);
  await assert.rejects(create(userId(203)), /Cart changed/);
});

test('upgrade preserves an existing lesson, enrollment and progress; inconsistent progress stops it atomically', async () => {
  const old = new PGlite();
  try {
    await old.exec(await readFile(new URL('./bootstrap.sql',import.meta.url),'utf8'));
    const [baseline, access, ...rest] = (await readdir(migrationDir)).sort();
    const migration = (name) => readFile(new URL(name,migrationDir),'utf8');
    await old.exec(await migration(baseline));
    await old.exec(`
      insert into auth.users(id,email) values ('${userId(1)}','teacher@example.invalid'),('${userId(2)}','student@example.invalid');
      insert into profiles(id,name) values ('${userId(1)}','Teacher'),('${userId(2)}','Student');
      insert into courses(teacher_id,teacher_name,title,category,level,price)
        values ('${userId(1)}','Teacher','Legacy','AI','Beginner',99);
      insert into sections(course_id,title) values (1,'Section');
      insert into lessons(section_id,title,content) values (1,'Lesson','Original material');
      insert into completed_lessons(user_id,course_id,lesson_id) values ('${userId(2)}',1,1);
    `);
    const accessSQL = await migration(access);
    await assert.rejects(old.transaction((tx) => tx.exec(accessSQL)), /foreign key/i);
    assert.equal((await old.query('select content from lessons')).rows[0].content, 'Original material');
    assert.equal((await old.query('select * from completed_lessons')).rows.length, 1);
    // Supply the independently known historical enrollment in this synthetic fixture.
    await old.query('insert into enrollments(user_id,course_id) values ($1,1)',[userId(2)]);
    await old.transaction((tx)=>tx.exec(accessSQL));
    for (const name of rest) await old.exec(await migration(name));
    const record = (await old.query('select course_id,content,is_preview from lessons')).rows[0];
    assert.deepEqual(record, {course_id:1,content:'Original material',is_preview:false});
    assert.equal((await old.query('select * from completed_lessons')).rows.length, 1);
    assert.equal((await old.query('select * from orders')).rows.length, 0);
  } finally {
    await old.close();
  }
});

test('category administration preserves courses and contact messages reach the support inbox', async () => {
  await as('anon');
  await db.query('insert into support_messages(name,email,message) values ($1,$2,$3)', ['Visitor','visitor@example.invalid','Question']);
  await as('authenticated', 1);
  assert.deepEqual(await rows('select id from support_messages'), []);
  const addCategory = () => db.query("insert into course_categories values ('Музыка','Мусиқӣ','Music')");
  await assert.rejects(addCategory(), /row-level security/);
  await as('authenticated', 4, true);
  assert.equal(await scalar("select message from support_messages where name='Visitor'"), 'Question');
  await addCategory();
  await as('authenticated', 1);
  const payload = { ...document('Composition'), category:'Музыка' };
  const id = await scalar('select publish_course($1)',[payload]);
  await as('authenticated', 4, true);
  await db.query("update course_categories set name='Музыкальные курсы' where name='Музыка'");
  assert.equal(await scalar('select category from courses where id=$1',[id]),'Музыкальные курсы');
  await assert.rejects(db.query("delete from course_categories where name='Музыкальные курсы'"), /foreign key/);
  const editable = await scalar('select course_for_edit($1)', [id]);
  editable.sections[0].lessons.push({title:'Exercise',type:'article',content:'Read',assignment:'Write a reflection'});
  await db.query('select update_course($1,$2)',[id,editable]);
  assert.equal(await scalar('select teacher_id from courses where id=$1',[id]),userId(1));
  assert.equal((await rows('select * from admin_audit_logs()')).some((r) => r.action === 'course.edit' && r.target_id === String(id)),true);
  await as('authenticated', 1);
  const updated = await scalar('select course_for_edit($1)',[id]);
  assert.equal(updated.sections[0].lessons.at(-1).assignment,'Write a reflection');
  await as('authenticated', 3);
  await assert.rejects(db.query('select course_for_edit($1)',[id]),/Forbidden/);
});
