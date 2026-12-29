import { categoryLabels } from '../src/i18n/translations.js';
import { expect } from '@playwright/test';

// Synthetic Auth and PostgREST responses for browser scenarios. Actual SQL grants,
// functions, constraints and role boundaries are exercised by database.test.js.
export const api = 'http://127.0.0.1:19238';
export const course = {
  id: 51, title: 'Graphics studio', category: 'Дизайн', level: 'Начальный', price: 100,
  language: 'ru', duration_minutes: 95, requirements: 'Базовые навыки работы на ПК',
  outcomes: 'Создавать дизайн-макеты\nРаботать с композицией', status: 'published', student_count: 12,
  teacher_name: 'Instructor', teacher_id: '00000000-0000-4000-8000-000000000002',
  tone: 'green', lesson_count: 1, review_count: 0,
  sections: [{ id: 1, title: 'Module', position: 0, lessons: [{ id: 8, title: 'First lesson', position: 0, type: 'article', is_preview: false }] }],
  reviews: [], qna_questions: [],
};
export async function backend(page, options = {}) {
  const catalogCourse = options.free ? { ...course, price: 0 } : course;
  const user = {
    id: options.author ? course.teacher_id : '00000000-0000-4000-8000-000000000001',
    email: 'student@example.invalid', aud: 'authenticated', role: 'authenticated',
    app_metadata: options.admin ? { role: 'admin' } : {}, user_metadata: {},
  };
  const payload = Buffer.from(JSON.stringify({ sub: user.id, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url');
  const session = {
    access_token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + payload + '.dGVzdA',
    token_type: 'bearer', refresh_token: 'local-test', expires_in: 3600, user,
  };
  const state = {
    cart: [], enrolled: false, progress: [], order: null, submissions: 0, publication: null,
    updatedCourse: null, profileName: 'Student', profileBio: '', passwordUpdated: false,
    assignment: null, messages: [], failSupport: false,
    categories: Object.entries(categoryLabels).filter(([name]) => name !== 'Все')
      .map(([name, labels]) => ({ name, label_tg: labels.tg, label_en: labels.en })),
    lastLessonId: null, note: '', quizAttempt: null, reports: [],
    adminActions: [], courseStatus: 'published', userBlocked: false, reviewDeleted: false, reportStatus: 'open',
    signedUp: false, slowProfile: false, failCart: false,
  };
  await page.route('https://fonts.googleapis.com/**', (r) => r.fulfill({ contentType:'text/css', body:'' }));
  await page.route(api+'/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const table = url.pathname.split('/').at(-1);
    const method = req.method();
    const body = req.postDataJSON();
    const signed = req.headers().authorization === 'Bearer '+session.access_token;
    let value;
    switch (table) {
      case 'signup': state.signedUp = true; value = session; break;
      case 'token': value = session; break;
      case 'user':
        if (method === 'PUT') state.passwordUpdated = true;
        value = user; break;
      case 'logout': return route.fulfill({ status: 204 });
      case 'course_categories': {
        if (method === 'GET') { value = state.categories; break; }
        expect(options.admin && signed).toBe(true);
        const name = url.searchParams.get('name')?.slice(3);
        const index = state.categories.findIndex((row) => row.name === name);
        if (method === 'POST') state.categories.push(body);
        if (method === 'PATCH') state.categories[index] = body;
        if (method === 'DELETE') state.categories.splice(index, 1);
        value = { name: body?.name ?? name }; break;
      }
      case 'support_messages':
        if (method === 'POST') {
          if (state.failSupport) return route.fulfill({status:503,json:{message:'Support unavailable'}});
          state.messages.push({ ...body, id: state.messages.length + 1, created_at: new Date().toISOString() });
          value = null;
        } else { expect(options.admin && signed).toBe(true); value = state.messages; }
        break;
      case 'enrolled_course_cards': value = []; break;
      case 'instructor_submissions': value = []; break;
      case 'lesson_submissions':
        if (method === 'POST') { expect(signed && state.enrolled).toBe(true); state.assignment = body; value = null; }
        else value = state.assignment;
        break;
      case 'submit_lesson_quiz': {
        expect(signed && state.enrolled).toBe(true);
        expect(body.p_lesson).toBe(8);
        const correct = body.p_answers[0] === 1;
        state.quizAttempt = { score: Number(correct), total: 1, passed: correct };
        value = state.quizAttempt; break;
      }
      case 'cancel_order':
        expect(signed && state.order?.id === body.p_order).toBe(true);
        state.order.status = 'cancelled'; value = null; break;
      case 'profiles':
        if (state.slowProfile) await new Promise((resolve) => setTimeout(resolve, 350));
        if (method === 'PATCH') {
          if (body?.name) state.profileName = body.name;
          if (body?.bio !== undefined) state.profileBio = body.bio;
        }
        value = { name: state.profileName, bio: state.profileBio }; break;
      case 'course_cards': {
        const base = state.updatedCourse ? { ...catalogCourse, title: state.updatedCourse.title } : catalogCourse;
        value = state.publication ? [base, state.publication] : [base];
        break;
      }
      case 'courses':
        value = url.searchParams.has('teacher_id')
          ? (options.author ? [{ id: course.id }] : [])
          : (state.updatedCourse ? { ...catalogCourse, title: state.updatedCourse.title } : catalogCourse);
        break;
      case 'cart_items':
        if (state.failCart) return route.fulfill({ status: 403, json: { message:'Basket unavailable' } });
        if (method === 'POST') state.cart = [body.course_id];
        if (method === 'DELETE') state.cart = [];
        value = state.cart.map((course_id) => ({course_id})); break;
      case 'enrollments':
        value = state.enrolled ? [{ course_id:course.id, enrolled_at:'2026-10-10', last_lesson_id: state.lastLessonId }] : [];
        break;
      case 'completed_lessons':
        if (method === 'POST') { body.completed_at = new Date().toISOString(); state.progress.push(body); }
        if (method === 'DELETE') state.progress = [];
        value = state.progress; break;
      case 'wishlist_items': case 'instructor_subscriptions': value = []; break;
      case 'lesson_material':
        value = signed && (state.enrolled || options.author)
          ? {
            content: 'Protected reading',
            video_url: null,
            resources: [{ title: 'Lesson slides', url: 'https://example.invalid/slides.pdf' }],
            assignment: 'Describe a design choice',
            quiz: { questions: [{ prompt: 'What is 2 + 2?', options: ['3', '4'] }] },
          }
          : null;
        break;
      case 'lesson_notes':
        if (method === 'POST') { state.note = body.content; value = [body]; }
        else value = state.note ? { content: state.note } : null;
        break;
      case 'quiz_attempts':
        expect(method).toBe('GET'); value = state.quizAttempt;
        break;
      case 'save_last_lesson':
        state.lastLessonId = body.p_lesson;
        value = null; break;
      case 'enroll_free':
        expect(signed && catalogCourse.price === 0).toBe(true);
        expect(body.p_course).toBe(catalogCourse.id);
        state.enrolled = true;
        value = true; break;
      case 'reports':
        if (method === 'POST') { state.reports.push(body); value = [body]; }
        else value = state.reports;
        break;
      case 'create_order': {
        expect(signed).toBe(true);
        expect(body.p_courses).toEqual(state.cart);
        expect(body.p_total).toBe(100);
        state.submissions++;
        state.order = { id:'00000000-0000-4000-8000-000000000050', status:'pending', method:'alif', coupon:'', total:100, currency:'TJS', created_at:'2026-12-01T00:00:00Z',
          order_items:[{course_id:51,title:course.title,amount:100}] };
        value = state.order.id; break;
      }
      case 'orders':
        if (url.searchParams.has('order')) {
          value = signed && state.order ? [state.order] : [];
          return route.fulfill({ contentType:'application/json', body: JSON.stringify(value) });
        }
        value = signed && state.order && (url.searchParams.has('id')
          ? url.searchParams.get('id') === 'eq.'+state.order.id
          : state.order.status === 'pending') ? state.order : null;
        break;
      case 'publish_course':
        expect(options.author && signed).toBe(true);
        state.publication = { ...course, id:52, title:body.payload.title, sections:body.payload.sections };
        value = 52; break;
      case 'course_for_edit':
        expect((options.author || options.admin) && signed).toBe(true);
        value = state.updatedCourse ?? {
          id: course.id, title: course.title, category: course.category, level: course.level,
          language: 'ru', durationMinutes: 95, requirements: course.requirements, outcomes: course.outcomes, status: 'published',
          price: course.price, discountPrice: null, description: 'Course summary',
          sections: [{ id: 1, title: 'Module', lessons: [{ id: 8, title: 'First lesson', type: 'article', content: 'Protected reading', videoUrl: '', isPreview: false, assignment: 'Describe a design choice', resources: [], quiz: {questions: [
              {prompt:'Question A',options:['A','B'],correctIndex:1}, {prompt:'Question B',options:['C','D'],correctIndex:0},
            ]} }] }],
        };
        break;
      case 'update_course':
        expect((options.author || options.admin) && signed).toBe(true);
        state.updatedCourse = body.payload;
        value = body.p_course; break;
      case 'instructor_courses':
        value = options.author ? [{ ...course, status: state.courseStatus }] : []; break;
      case 'instructor_sales': value = [{course_id:51,sale_day:'2026-12-01',sales:2,revenue:160}]; break;
      case 'instructor_students':
        value = options.author ? [{ course_id: 51, course_title: course.title, student_count: 12, completed_students: 4, avg_progress: 65 }] : []; break;
      case 'instructor_reviews':
        value = options.author ? [{ id: 1, course_id: 51, course_title: course.title, author_name: 'Student', rating: 5, text: 'Отличный курс!', created_at: '2026-12-01T00:00:00Z' }] : []; break;
      case 'admin_enrollment_count': expect(options.admin && signed).toBe(true); value = 3; break;
      case 'admin_users':
        expect(options.admin && signed).toBe(true);
        value = [
          { id: course.teacher_id, name: 'Instructor', created_at: '2026-10-01T00:00:00Z', course_count: 1, enrollment_count: 0, is_blocked: state.userBlocked },
          { id: '00000000-0000-4000-8000-000000000001', name: 'Student', created_at: '2026-10-02T00:00:00Z', course_count: 0, enrollment_count: 2, is_blocked: false },
        ];
        break;
      case 'admin_courses':
        expect(options.admin && signed).toBe(true);
        value = [{ ...course, status: state.courseStatus }]; break;
      case 'admin_reviews':
        expect(options.admin && signed).toBe(true);
        value = state.reviewDeleted ? [] : [{ id: 7, course_id: 51, course_title: course.title, author_name: 'Student', rating: 5, text: 'Super!', created_at: '2026-12-01T00:00:00Z' }]; break;
      case 'admin_reports':
        expect(options.admin && signed).toBe(true);
        value = [{ id: 9, reporter_name: 'Student', target_type: 'course', target_id: '51', reason: 'Typo in lesson', status: state.reportStatus, created_at: '2026-12-01T00:00:00Z' }]; break;
      case 'admin_audit_logs':
        expect(options.admin && signed).toBe(true);
        value = [{ id: 1, admin_name: 'Admin', action: 'course.status', target_type: 'course', target_id: '51', details: { status: state.courseStatus }, created_at: '2026-12-01T00:00:00Z' }]; break;
      case 'admin_set_course_status':
        expect(options.admin && signed).toBe(true);
        state.courseStatus = body.p_status; state.adminActions.push(body); value = null; break;
      case 'admin_delete_review':
        expect(options.admin && signed).toBe(true);
        state.reviewDeleted = true; state.adminActions.push(body); value = null; break;
      case 'admin_set_user_blocked':
        expect(options.admin && signed).toBe(true);
        state.userBlocked = body.p_blocked; state.adminActions.push(body); value = null; break;
      case 'admin_resolve_report':
        expect(options.admin && signed).toBe(true);
        state.reportStatus = body.p_status; state.adminActions.push(body); value = null; break;
      case 'admin_orders':
        expect(options.admin && signed).toBe(true);
        value = [
          { id: '00000000-0000-4000-8000-000000000050', buyer_name: 'Student', method: 'alif', coupon: '', total: 100, currency: 'TJS', status: 'confirmed', item_count: 1, created_at: '2026-12-01T00:00:00Z', confirmed_at: '2026-12-01T00:05:00Z' },
        ];
        break;
      default: throw new Error('Unhandled fixture endpoint: '+table);
    }
    // supabase-js uses array responses for GET maybeSingle on this client version.
    if (method === 'GET' && ['orders','profiles','lesson_notes','quiz_attempts','lesson_submissions'].includes(table) && !req.headers().accept?.includes('vnd.pgrst.object')) {
      value = value ? [value] : [];
    }
    await route.fulfill({ contentType:'application/json', body: JSON.stringify(value) });
  });
  return state;
}
export async function login(page) {
  await page.goto('/login');
  await page.locator('input[type=email]').fill('student@example.invalid');
  await page.locator('input[type=password]').fill('local-test-password');
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/student$/);
}
