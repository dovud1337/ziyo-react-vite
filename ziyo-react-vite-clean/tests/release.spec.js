import { test, expect } from '@playwright/test';
import { api, backend, course, login } from './browser-fixture.js';

test('signup, auth restore, paid order, confirmation and persisted lesson progress', async ({ page }) => {
  const state = await backend(page);
  await page.goto('/register');
  await page.locator('input:not([type])').fill('Student');
  await page.locator('input[type=email]').fill('student@example.invalid');
  await page.locator('input[type=password]').fill('local-test-password');
  await page.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/student$/);
  expect(state.signedUp).toBe(true);
  await page.goto('/student/lesson/51/8');
  await expect(page.getByRole('heading',{name:'Материал доступен после записи'})).toBeVisible();
  await page.goto('/courses/51');
  await page.locator('.purchase-card button').first().click();
  await expect(page).toHaveURL(/\/cart$/);
  await page.getByRole('button', {name:'Оформить заказ',exact:true}).click();
  await expect(page).toHaveURL(/\/checkout$/);
  state.slowProfile = true;
  await page.reload();
  await expect(page.locator('.order-summary')).toContainText(course.title);
  await expect(page).toHaveURL(/\/checkout$/);
  await page.locator('button[type=submit]').click();
  await expect(page.getByRole('heading',{name:'Заказ ожидает подтверждения оплаты'})).toBeVisible();
  expect(state.submissions).toBe(1);
  await page.reload();
  await expect(page.getByText('Проверить статус')).toBeVisible();
  state.order.status='confirmed'; state.enrolled=true; state.cart=[];
  await page.getByText('Проверить статус').click();
  await expect(page.getByRole('heading',{name:'Оплата прошла успешно'})).toBeVisible();
  await page.goto('/student/lesson/51/8');
  await expect(page.getByText('Protected reading')).toBeVisible();
  await expect(page.getByText('Lesson slides')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Отметить как пройденный' })).toBeDisabled();
  await page.locator('.assignment-box textarea').fill('Use contrasting colors');
  await page.locator('.assignment-box button[type=submit]').click();
  await expect(page.locator('.assignment-box')).toContainText('Ответ сохранён');
  await page.locator('.quiz-option input').nth(0).check();
  await page.locator('.quiz-box button[type=submit]').click();
  await expect(page.locator('.quiz-box')).toContainText('0 из 1');
  await expect(page.getByRole('button', { name: 'Отметить как пройденный' })).toBeDisabled();
  await page.locator('.quiz-option input').nth(1).check();
  await page.locator('.quiz-box button[type=submit]').click();
  await expect(page.locator('.quiz-box')).toContainText('1 из 1');
  await page.locator('.notes-box textarea').fill('Key takeaway');
  await page.locator('.notes-box button[type=submit]').click();
  expect(state.note).toBe('Key takeaway');
  await page.getByRole('button', { name: 'Отметить как пройденный' }).click();
  await expect.poll(() => state.progress.length).toBe(1);
  await page.reload();
  await expect(page.locator('.progress__bar')).toHaveCSS('width', /.+/);
  await expect(page.getByRole('button', { name: 'Урок пройден ✓' })).toBeVisible();
  await expect(page.locator('.assignment-box textarea')).toHaveValue('Use contrasting colors');
  await expect(page.locator('.quiz-box')).toContainText('1 из 1');
  await page.goto('/student/certificates');
  await expect(page.locator('.certificate-card')).toContainText(course.title);
  await page.goto('/student/orders');
  await expect(page.locator('tbody')).toContainText('100 TJS');
});

test('direct success URL, cart read error and admin role guard', async ({ page }) => {
  const state = await backend(page);
  await page.goto('/payment-success');
  await expect(page).toHaveURL(/\/cart$/);
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/login$/);
  await login(page);
  await page.goto('/admin/users');
  await expect(page).toHaveURL(/\/student$/);
  state.failCart=true;
  await page.goto('/checkout');
  await expect(page.getByRole('alert')).toContainText('Basket unavailable');
  await expect(page).toHaveURL(/\/checkout$/);
  state.failCart=false;
  await page.getByText('Повторить').click();
  await expect(page).toHaveURL(/\/cart$/);
});

test('admin can inspect real users, moderate courses/reviews/complaints, and read audit logs', async ({page}) => {
  const state = await backend(page,{admin:true});
  await login(page);
  await page.goto('/admin/users');
  await expect(page.locator('tbody')).toContainText('Instructor');
  await expect(page.locator('tbody')).toContainText('Student');
  await page.goto('/admin/courses');
  await page.getByRole('button', { name: 'В архив' }).click();
  await page.locator('[role=dialog] button').last().click();
  expect(state.courseStatus).toBe('archived');
  await page.goto('/admin/reviews');
  await page.getByRole('button', { name: 'Удалить' }).click();
  await page.locator('[role=dialog] button').last().click();
  expect(state.reviewDeleted).toBe(true);
  await page.goto('/admin/complaints');
  await page.getByRole('button', { name: 'Решить' }).click();
  expect(state.reportStatus).toBe('resolved');
  await page.goto('/admin/audit');
  await expect(page.locator('tbody')).toContainText('course.status');
  await page.goto('/admin/orders');
  await expect(page.locator('tbody')).toContainText('100 TJS');
  await page.goto('/admin/reports');
  await expect(page.locator('.stat-card').first()).toContainText('100 TJS');
  await page.goto('/admin');
  await expect(page.locator('.stat-card').last()).toContainText('3');
});

for (const delayed of ['course_cards','courses']) {
  test('course remains open with late '+delayed, async ({page}) => {
    await backend(page);
    let release;
    const gate = new Promise((res) => { release=res; });
    await page.route(api+'/rest/v1/'+delayed+'?**',async route => { await gate; await route.fallback(); });
    await page.goto('/courses/51',{ waitUntil:'domcontentloaded' });
    if (delayed==='course_cards') await expect(page.locator('main h1')).toHaveText(course.title);
    else await expect(page.locator('main')).toContainText('Загрузка');
    const done = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith('/'+delayed));
    release();
    await done;
    await expect(page.locator('main h1')).toHaveText(course.title);
    await page.locator('summary').first().click();
    await expect(page.locator('main details')).toContainText('First lesson');
  });
}

test('instructor publishes curriculum and sees settled revenue', async ({page}) => {
  const state=await backend(page,{author:true});
  await login(page);
  await page.goto('/instructor');
  await expect(page.locator('.stat-card').nth(1)).toContainText('2');
  await expect(page.locator('.stat-card').nth(2)).toContainText('128 TJS');
  await page.goto('/instructor/create');
  const form=page.locator('main form');
  await form.locator('input').first().fill('New course');
  await form.locator('button').last().click();
  await form.locator('.curriculum-section__header input').fill('Module A');
  await form.locator('.curriculum-lesson__row input').fill('Introduction');
  await form.locator('textarea').fill('Example lesson');
  await form.locator('input[type=checkbox]').check();
  await form.locator('button').last().click();
  await form.locator('input[type=number]').first().fill('100');
  await form.locator('button').last().click();
  await expect(form.locator('.quick-facts')).toContainText('New course');
  expect(state.publication).toBeNull();
  await form.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/instructor\/courses$/);
  expect(state.publication.sections[0].lessons[0].isPreview).toBe(true);
});

test('instructor edits an existing course and preserves curriculum fields', async ({ page }) => {
  const state = await backend(page, { author: true });
  await login(page);
  await page.goto('/instructor/students');
  await expect(page.locator('tbody')).toContainText('65%');
  await page.goto('/instructor/reviews');
  await expect(page.locator('main')).toContainText('Отличный курс!');
  await page.goto('/instructor');
  await page.getByRole('link', { name: 'Редактировать' }).first().click();
  await expect(page).toHaveURL(/\/instructor\/courses\/51\/edit$/);
  const form = page.locator('main form');
  await expect(form.locator('input').first()).toHaveValue('Graphics studio');
  await form.locator('input').first().fill('Graphics studio v2');
  await form.locator('button').last().click();
  await form.locator('button').last().click();
  await form.locator('button').last().click();
  await form.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/instructor\/courses$/);
  expect(state.updatedCourse.title).toBe('Graphics studio v2');
  const edited = state.updatedCourse.sections[0].lessons[0];
  expect(edited.quiz.questions.map((question) => question.correctIndex)).toEqual([1,0]);
  expect(edited.assignment).toBe('Describe a design choice');
});

test('profile editing, settings, notifications, cart shortcut and 404 page work end-to-end', async ({ page }) => {
  const state = await backend(page);
  await login(page);
  await page.goto('/student/profile');
  const nameInput = page.locator('main form input').first();
  await expect(nameInput).toHaveValue('Student');
  await nameInput.fill('Updated Student');
  await page.locator('main form button[type=submit]').click();
  expect(state.profileName).toBe('Updated Student');
  await page.goto('/student/settings');
  const pwInputs = page.locator('input[type=password]');
  await pwInputs.nth(0).fill('new-secret-123');
  await pwInputs.nth(1).fill('new-secret-123');
  await page.locator('main form button[type=submit]').click();
  expect(state.passwordUpdated).toBe(true);
  await page.goto('/catalog');
  await page.locator('.course-card__cart-btn').first().click();
  await expect(page.locator('.course-card__cart-btn').first()).toHaveText('В корзине · перейти');
  await page.locator('.course-card__cart-btn').first().click();
  await expect(page).toHaveURL(/\/cart$/);
  state.enrolled = true;
  await page.goto('/student/notifications');
  await expect(page.locator('.notification-list')).toContainText(course.title);
  await page.goto('/missing-route-check');
  await expect(page.locator('main h1')).toHaveText('404');
  await expect(page.getByRole('link', { name: 'Перейти в каталог' })).toBeVisible();
  await page.goto('/help');
  await expect(page.locator('.faq-list details').first()).toBeVisible();
  await page.goto('/privacy');
  await expect(page.locator('.draft-banner')).toBeVisible();
  await page.goto('/terms');
  await expect(page.locator('.draft-banner')).toBeVisible();
  await page.goto('/contact');
  await page.locator('main form textarea').fill('Hello NOOR');
  await page.locator('main form button[type=submit]').click();
  await expect(page.locator('main')).toContainText('Сообщение получено');
});

test('catalog search, filters, responsive layouts, menu focus and preferences', async ({page}) => {
  await backend(page);
  await page.goto('/');
  await page.locator('.hero-search-form input').fill('Graphics');
  await page.locator('.hero-search-form button').click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button',{name:'Маркетинг',exact:true}).click();
  await expect(page.locator('tbody tr')).toHaveCount(0);
  await page.getByRole('button',{name:'Все',exact:true}).click();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  for (const language of ['ru','tg','en']) {
    await page.locator('.language-switcher').selectOption(language);
    for (const theme of ['dark','light']) {
      if (await page.locator('html').getAttribute('data-theme') !== theme) await page.locator('.theme-toggle').click();
      for(const width of [320,375,768,820,821,1024,1440]) {
        await page.setViewportSize({width,height:812});
        expect(await page.evaluate(()=>document.documentElement.scrollWidth), `${language}/${theme}/${width}`).toBeLessThanOrEqual(width);
      }
    }
  }
  await page.setViewportSize({width:375,height:812});
  await page.locator('.menu-button').click();
  await expect(page.locator('.menu-button')).toHaveAttribute('aria-expanded','true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu-button')).toBeFocused();
  for(let i=0;i<12;i++){
    await page.keyboard.press('Tab');
    expect(await page.evaluate(()=>!!document.activeElement.closest('#site-sidebar'))).toBe(false);
  }
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang','en');
  await expect(page.locator('html')).toHaveAttribute('data-theme','light');
  await page.setViewportSize({width:320,height:812});
  for(const path of ['/','/courses/51','/login','/register','/cart','/student','/instructors','/about']) {
    await page.goto(path);
    await expect(page.locator('h1').first()).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth),path).toBeLessThanOrEqual(320);
  }
});

test('narrow screens keep the checkout, lesson and instructor actions reachable', async ({ page }) => {
  const state = await backend(page, {author:true});
  await login(page);
  state.cart = [51];
  state.enrolled = true;
  for (const path of ['/checkout', '/student/lesson/51/8', '/student/profile', '/student/settings', '/student/notifications', '/student/orders', '/instructor','/instructor/create', '/instructor/courses/51/edit', '/instructor/students', '/instructor/reviews', '/help', '/privacy', '/contact']) {
    await page.goto(path);
    await expect(page.locator('main h1')).toBeVisible();
    for (const width of [320,375,768,820,821,1024,1440]) {
      await page.setViewportSize({width,height:812});
      const size = await page.evaluate(() => ({
        width: document.documentElement.scrollWidth,
        overflow: [...document.querySelectorAll('header *,main *')].filter((el) => el.getBoundingClientRect().right > innerWidth + 1 && !el.closest('.table-wrap'))
          .slice(0,8).map((el) => el.className || el.tagName),
      }));
      expect(size.width, path+' at '+width+' '+size.overflow.join(',')).toBeLessThanOrEqual(width);
    }
  }
});
