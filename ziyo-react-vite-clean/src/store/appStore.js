import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { supabase } from '../lib/supabaseClient.js';
import { tones } from '../data/courses.js';

function mapCourseCardRow(row) {
  return {
    id: row.id,
    teacher: row.teacher_name,
    teacherId: row.teacher_id,
    category: row.category,
    level: row.level,
    language: row.language ?? 'ru',
    durationMinutes: row.duration_minutes != null ? Number(row.duration_minutes) : 0,
    status: row.status ?? 'published',
    studentCount: row.student_count != null ? Number(row.student_count) : 0,
    createdAt: row.created_at ?? null,
    price: Number(row.price),
    discountPrice: row.discount_price != null ? Number(row.discount_price) : null,
    tone: row.tone,
    title: row.title,
    lessonCount: row.lesson_count ?? 0,
    reviewCount: row.review_count ?? 0,
    avgRating: row.avg_rating != null ? Number(row.avg_rating) : null,
    previewVideoUrl: row.first_video_url ?? null,
  };
}

function mapCourseDetailRow(row) {
  return {
    id: row.id,
    title: row.title,
    teacher: row.teacher_name,
    teacherId: row.teacher_id,
    category: row.category,
    level: row.level,
    language: row.language ?? 'ru',
    durationMinutes: row.duration_minutes != null ? Number(row.duration_minutes) : 0,
    requirements: row.requirements ?? '',
    outcomes: row.outcomes ?? '',
    status: row.status ?? 'published',
    createdAt: row.created_at ?? null,
    price: Number(row.price),
    discountPrice: row.discount_price != null ? Number(row.discount_price) : null,
    description: row.description,
    tone: row.tone,
    sections: [...(row.sections ?? [])]
      .sort((a, b) => a.position - b.position)
      .map((section) => ({
        id: section.id,
        title: section.title,
        lessons: [...(section.lessons ?? [])]
          .sort((a, b) => a.position - b.position)
          .map((lesson) => ({
            id: lesson.id,
            title: lesson.title,
            type: lesson.type,
            isPreview: lesson.is_preview,
            videoUrl: lesson.preview_video_url,
          })),
      })),
    reviews: [...(row.reviews ?? [])]
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
      .map((review) => ({
        id: review.id,
        authorId: review.author_id,
        author: review.author_name,
        rating: review.rating,
        text: review.text,
        date: review.created_at,
      })),
    qna: [...(row.qna_questions ?? [])]
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
      .map((question) => ({
        id: question.id,
        author: question.author_name,
        question: question.question,
        date: question.created_at,
        replies: [...(question.qna_replies ?? [])]
          .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
          .map((reply) => ({
            id: reply.id,
            author: reply.author_name,
            text: reply.text,
            date: reply.created_at,
          })),
      })),
  };
}

function mergeCourseIntoList(courses, course) {
  const index = courses.findIndex((item) => item.id === course.id);
  if (index === -1) return [...courses, course];
  const next = [...courses];
  next[index] = { ...next[index], ...course };
  return next;
}

async function fetchCoursesList() {
  const cards = [];
  const pageSize = 500;
  let lastId = null;
  while (true) {
    let query = supabase.from('course_cards').select('*').order('id').limit(pageSize);
    if (lastId !== null) query = query.gt('id', lastId);
    const { data, error } = await query;
    if (error) throw error;
    cards.push(...data.map(mapCourseCardRow));
    if (data.length < pageSize) return cards;
    lastId = data.at(-1).id;
  }
}

async function fetchCourseDetailRow(courseId) {
  const { data, error } = await supabase
    .from('courses')
    .select('*, sections(id,title,position,lessons(id,title,type,position,is_preview,preview_video_url)), reviews(*), qna_questions(*, qna_replies(*))')
    .eq('id', courseId)
    .single();
  if (error) throw error;
  return mapCourseDetailRow(data);
}

const emptyUserData = {
  pendingOrder: null, cartIds: [], enrollments: {}, archivedCourses: [], wishlistIds: [], subscribedInstructorIds: [], instructorCourseIds: [],
};

const RECENT_KEY = 'noor_recent_courses';

function readRecentIds() {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id) => Number.isInteger(id)).slice(0, 6) : [];
  } catch {
    return [];
  }
}

async function loadUserData(userId) {
  const results = await Promise.all([
    supabase.from('profiles').select('name, bio').eq('id', userId).single(),
    supabase.from('cart_items').select('course_id').eq('user_id', userId),
    supabase.from('enrollments').select('course_id, enrolled_at, last_lesson_id').eq('user_id', userId),
    supabase.from('completed_lessons').select('course_id, lesson_id, completed_at').eq('user_id', userId),
    supabase.from('wishlist_items').select('course_id').eq('user_id', userId),
    supabase.from('instructor_subscriptions').select('instructor_id').eq('user_id', userId),
    supabase.from('courses').select('id').eq('teacher_id', userId),
    supabase.from('orders').select('id').eq('user_id', userId).eq('status', 'pending').maybeSingle(),
    supabase.from('enrolled_course_cards').select('*').eq('status', 'archived'),
  ]);
  const failure = results.find((result) => result.error);
  if (failure) throw failure.error;
  const [profile, cart, enrolled, progress, wishlist, subscriptions, authored, pending, archived] = results.map((r) => r.data);
  const enrollments = Object.fromEntries(enrolled.map((row) => [row.course_id, {
    enrolledAt: new Date(row.enrolled_at).getTime(),
    lastLessonId: row.last_lesson_id ?? null,
    completedLessonIds: [],
    completionDates: {},
  }]));
  for (const row of progress) {
    const enrollment = enrollments[row.course_id];
    if (enrollment) {
      enrollment.completedLessonIds.push(row.lesson_id);
      if (row.completed_at) enrollment.completionDates[row.lesson_id] = row.completed_at;
    }
  }
  return {
    name: profile.name,
    bio: profile.bio ?? '',
    pendingOrder: pending?.id ?? null,
    archivedCourses: archived.map(mapCourseCardRow),
    enrollments,
    cartIds: cart.map((r) => r.course_id),
    wishlistIds: wishlist.map((r) => r.course_id),
    subscribedInstructorIds: subscriptions.map((r) => r.instructor_id),
    instructorCourseIds: authored.map((r) => r.id),
  };
}

let sessionVersion = 0;
let activeIdentity;
let loadingUser;
let listVersion = 0;
const detailVersions = new Map();

let toastCounter = 0;
const toastTimers = new Map();

export const useAppStore = create((set, get) => ({
  ...emptyUserData,
  user: null,
  courses: [],
  coursesLoaded: false,
  coursesError: null,
  userDataLoaded: false,
  userDataError: null,
  toasts: [],
  recentlyViewedIds: readRecentIds(),

  recordCourseView: (courseId) => {
    const id = Number(courseId);
    if (!Number.isInteger(id)) return;
    set((state) => {
      const next = [id, ...state.recentlyViewedIds.filter((item) => item !== id)].slice(0, 6);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return { recentlyViewedIds: next };
    });
  },

  notify: (message, tone = 'info') => {
    const id = ++toastCounter;
    set((state) => ({ toasts: [...state.toasts.slice(-3), { id, message, tone }] }));
    const timer = setTimeout(() => {
      toastTimers.delete(id);
      set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
    }, 4000);
    toastTimers.set(id, timer);
  },

  dismissToast: (id) => {
    const timer = toastTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      toastTimers.delete(id);
    }
    set((state) => ({ toasts: state.toasts.filter((item) => item.id !== id) }));
  },

  syncSession: (session, force = false) => {
    const identity = session?.user.id ?? null;
    const isAdmin = session?.user.app_metadata?.role === 'admin';
    if (!force && identity === activeIdentity && Boolean(get().user?.isAdmin) === isAdmin) return loadingUser;
    activeIdentity = identity;
    const version = ++sessionVersion;
    const user = identity ? { id: identity, email: session.user.email, name: session.user.email?.split('@')[0], isAdmin } : null;
    set({ ...emptyUserData, user, userDataLoaded: !user, userDataError: null });
    if (!user) return;
    loadingUser = loadUserData(identity).then(({ name, bio, ...data }) => {
      if (version === sessionVersion) set({ ...data, user: { ...user, name, bio }, userDataLoaded: true });
    }).catch((err) => {
      if (version === sessionVersion) set({ userDataError: err.message, userDataLoaded: true });
    });
    return loadingUser;
  },

  setPendingOrder: (userId, pendingOrder) => set((state) => (state.user?.id === userId ? { pendingOrder } : state)),

  updateProfileName: async (name, bio) => {
    const { user } = get();
    if (!user) return;
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Name is required');
    const patch = bio !== undefined ? { name: trimmed, bio: bio.trim() } : { name: trimmed };
    const { error } = await supabase.from('profiles').update(patch).eq('id', user.id);
    if (error) throw error;
    if (get().user?.id === user.id) {
      set((state) => ({ user: state.user ? { ...state.user, ...patch } : null }));
    }
  },

  enrollFree: async (courseId) => {
    const { user } = get();
    if (!user) return;
    const { error } = await supabase.rpc('enroll_free', { p_course: Number(courseId) });
    if (error) throw error;
    await Promise.allSettled([get().reloadUser(), get().refreshCourses()]);
  },

  saveLastLesson: async (courseId, lessonId) => {
    const { user, enrollments } = get();
    const numericCourse = Number(courseId);
    const numericLesson = Number(lessonId);
    if (!user || !enrollments[numericCourse] || enrollments[numericCourse].lastLessonId === numericLesson) return;
    const { error } = await supabase.rpc('save_last_lesson', { p_course: numericCourse, p_lesson: numericLesson });
    if (error) return;
    if (get().user?.id === user.id) {
      set((s) => {
        const entry = s.enrollments[numericCourse];
        if (!entry) return s;
        return { enrollments: { ...s.enrollments, [numericCourse]: { ...entry, lastLessonId: numericLesson } } };
      });
    }
  },

  submitReport: async ({ targetType, targetId, reason }) => {
    const { user } = get();
    if (!user) return;
    const { error } = await supabase.from('reports').insert({
      reporter_id: user.id,
      target_type: targetType,
      target_id: String(targetId),
      reason: reason.trim(),
    });
    if (error) throw error;
  },

  reloadUser: async () => {
    const { data, error } = await supabase.auth.getSession();
    if (error) { set({ userDataLoaded: true, userDataError: error.message }); return; }
    await get().syncSession(data.session, true);
  },

  init: () => {
    if (!supabase) return;
    get().refreshCourses().catch(() => {});
    let timer;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      clearTimeout(timer);
      timer = setTimeout(() => get().syncSession(session), 0);
    });
    return () => { clearTimeout(timer); sessionVersion++; subscription.unsubscribe(); };
  },

  refreshCourses: async () => {
    const version = ++listVersion;
    try {
      const cards = await fetchCoursesList();
      if (version === listVersion) set((state) => {
        const cached = new Map(state.courses.map((course) => [course.id, course]));
        return { courses: cards.map((card) => ({ ...cached.get(card.id), ...card })), coursesLoaded: true, coursesError: null };
      });
      return cards;
    } catch (err) {
      if (version === listVersion) set({ coursesLoaded: true, coursesError: err.message });
      throw err;
    }
  },

  fetchCourseDetail: async (courseId) => {
    const version = (detailVersions.get(courseId) ?? 0) + 1;
    detailVersions.set(courseId, version);
    const viewer = activeIdentity;
    const detail = await fetchCourseDetailRow(courseId);
    if (viewer === activeIdentity && detailVersions.get(courseId) === version) {
      set((state) => ({
        courses: detail.status === 'published'
          ? mergeCourseIntoList(state.courses, detail)
          : state.courses.filter((course) => course.id !== courseId),
      }));
    }
    return detail;
  },

  login: async (email, password) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await get().syncSession(data.session);
  },

  loginWithGoogle: async (redirectPath = '/student') => {
    const safePath = typeof redirectPath === 'string' && redirectPath.startsWith('/') && !redirectPath.startsWith('//')
      ? redirectPath
      : '/student';
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${safePath}` },
    });
    if (error) throw error;
    return data;
  },

  resetPassword: async (email) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    if (error) throw error;
  },

  updatePassword: async (password) => {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
  },

  register: async (name, email, password) => {
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { name: name.trim() } } });
    if (error) throw error;
    if (data.session) await get().syncSession(data.session);
    return Boolean(data.session);
  },

  logout: async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    get().syncSession(null);
  },

  addToCart: async (id) => {
    const { user, cartIds } = get();
    if (!user || cartIds.includes(id)) return;
    const { error } = await supabase.from('cart_items').upsert({ user_id: user.id, course_id: id }, { ignoreDuplicates: true });
    if (error) throw error;
    if (get().user?.id === user.id) set((s) => ({ cartIds: [...new Set([...s.cartIds, id])] }));
  },

  removeFromCart: async (id) => {
    const { user } = get();
    if (!user) return;
    const { error } = await supabase.from('cart_items').delete().eq('user_id', user.id).eq('course_id', id);
    if (error) throw error;
    if (get().user?.id === user.id) set((s) => ({ cartIds: s.cartIds.filter((item) => item !== id) }));
  },

  toggleLessonComplete: async (courseId, lessonId) => {
    const { user, enrollments } = get();
    const enrollment = enrollments[courseId];
    if (!user || !enrollment) return;
    const completed = enrollment.completedLessonIds.includes(lessonId);
    const { data, error } = completed
      ? await supabase.from('completed_lessons').delete().eq('user_id', user.id).eq('lesson_id', lessonId)
      : await supabase.from('completed_lessons').upsert({ user_id: user.id, course_id: courseId, lesson_id: lessonId }, { ignoreDuplicates: true }).select('completed_at').maybeSingle();
    if (error) throw error;
    if (get().user?.id !== user.id) return;
    set((s) => {
      const entry = s.enrollments[courseId];
      if (!entry) return s;
      const ids = new Set(entry.completedLessonIds);
      if (completed) ids.delete(lessonId);
      else ids.add(lessonId);
      const completionDates = { ...entry.completionDates };
      if (completed) delete completionDates[lessonId];
      else if (data?.completed_at) completionDates[lessonId] = data.completed_at;
      return { enrollments: { ...s.enrollments, [courseId]: { ...entry, completedLessonIds: [...ids], completionDates } } };
    });
  },

  toggleWishlist: async (id) => {
    const { user, wishlistIds } = get();
    if (!user) return;
    const saved = wishlistIds.includes(id);
    const { error } = saved
      ? await supabase.from('wishlist_items').delete().eq('user_id', user.id).eq('course_id', id)
      : await supabase.from('wishlist_items').upsert({ user_id: user.id, course_id: id }, { ignoreDuplicates: true });
    if (error) throw error;
    if (get().user?.id === user.id) set((s) => ({
      wishlistIds: saved ? s.wishlistIds.filter((v) => v !== id) : [...new Set([...s.wishlistIds, id])],
    }));
  },

  toggleSubscribe: async (id) => {
    const { user, subscribedInstructorIds } = get();
    if (!user) return;
    const subscribed = subscribedInstructorIds.includes(id);
    const { error } = subscribed
      ? await supabase.from('instructor_subscriptions').delete().eq('user_id', user.id).eq('instructor_id', id)
      : await supabase.from('instructor_subscriptions').upsert({ user_id: user.id, instructor_id: id }, { ignoreDuplicates: true });
    if (error) throw error;
    if (get().user?.id === user.id) set((s) => ({
      subscribedInstructorIds: subscribed ? s.subscribedInstructorIds.filter((v) => v !== id) : [...new Set([...s.subscribedInstructorIds, id])],
    }));
  },

  addCourse: async (course) => {
    const { courses, user } = get();
    const { data: id, error } = await supabase.rpc('publish_course', {
      payload: { ...course, tone: tones[courses.length % tones.length] },
    });
    if (error) throw error;
    // The transaction is committed. A later list refresh failure must not invite a second publication.
    if (user?.id === get().user?.id) set((state) => ({ instructorCourseIds: [...state.instructorCourseIds, id] }));
    await get().refreshCourses().catch(() => {});
    return id;
  },

  updateCourse: async (courseId, course) => {
    const numericId = Number(courseId);
    const { data: id, error } = await supabase.rpc('update_course', {
      p_course: numericId,
      payload: course,
    });
    if (error) throw error;
    await Promise.allSettled([get().refreshCourses(), get().fetchCourseDetail(numericId)]);
    return id;
  },

  addReview: async (courseId, { rating, text }) => {
    const { user } = get();
    if (!user) return;
    const { error } = await supabase.from('reviews').insert({
      course_id: courseId,
      author_id: user.id,
      author_name: user.name,
      rating,
      text,
    });
    if (error) throw error;
    await get().fetchCourseDetail(courseId);
  },

  addQuestion: async (courseId, question) => {
    const { user } = get();
    if (!user) return;
    const { error } = await supabase.from('qna_questions').insert({
      course_id: courseId,
      author_id: user.id,
      author_name: user.name,
      question,
    });
    if (error) throw error;
    await get().fetchCourseDetail(courseId);
  },

  addReply: async (courseId, questionId, text) => {
    const { user } = get();
    if (!user) return;
    const { error } = await supabase.from('qna_replies').insert({
      question_id: questionId,
      author_id: user.id,
      author_name: user.name,
      text,
    });
    if (error) throw error;
    await get().fetchCourseDetail(courseId);
  },
}));

const dispose = useAppStore.getState().init();
if (import.meta.hot) import.meta.hot.dispose(() => dispose?.());

export function useApp(selector) {
  return useAppStore(useShallow(selector));
}
