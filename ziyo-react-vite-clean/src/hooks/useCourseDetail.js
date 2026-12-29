import { useEffect, useState } from 'react';
import { useApp } from '../store/appStore.js';
import { isCourseDetailLoaded } from '../utils/courseHelpers.js';

export default function useCourseDetail(courseId) {
  const viewer = useApp((state) => state.user?.id ?? 'guest');
  const key = `${viewer}/${courseId}`;
  const fetchCourseDetail = useApp((state) => state.fetchCourseDetail);
  const cached = useApp((state) => {
    const course = state.courses.find((item) => item.id === Number(courseId));
    return course && isCourseDetailLoaded(course) ? course : null;
  });
  const [result, setResult] = useState({ key: null, loading: true, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setResult({ key, loading: true, error: null });
    fetchCourseDetail(Number(courseId)).then(
      (course) => { if (active) setResult({ key, course, loading: false, error: null }); },
      (error) => { if (active) setResult({ key, loading: false, error }); },
    );
    return () => { active = false; };
  }, [courseId, key, fetchCourseDetail, attempt]);

  return {
    course: cached ?? (result.key === key ? result.course : null),
    loading: cached ? false : (result.key !== key || result.loading),
    error: result.key === key ? result.error : null,
    retry: () => setAttempt((value) => value + 1),
  };
}
