import { expect, test } from '@playwright/test';
import { backend, course, login } from './browser-fixture.js';

test.afterEach(async ({ page }) => {
  expect(await page.pageErrors({ filter: 'all' })).toEqual([]);
});

test('admin category changes reach the catalog in all three languages', async ({ page }) => {
  const state = await backend(page, { admin: true });
  await login(page);
  await page.goto('/admin/categories');
  const form = page.locator('main form');
  await form.getByLabel('Русский').fill('Робототехника');
  await form.getByLabel('Тоҷикӣ').fill('Роботсозӣ');
  await form.getByLabel('English').fill('Robotics');
  await form.locator('button[type=submit]').click();
  const category = page.getByRole('row').filter({ hasText: 'Робототехника' });
  await expect(category).toContainText('Robotics');

  await page.goto('/catalog');
  for (const [language, name] of [['ru', 'Робототехника'], ['tg', 'Роботсозӣ'], ['en', 'Robotics']]) {
    await page.locator('.language-switcher').selectOption(language);
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await page.locator('.language-switcher').selectOption('ru');
  await page.goto('/admin/categories');
  await category.getByRole('button', { name: 'Редактировать' }).click();
  await form.getByLabel('English').fill('Robot engineering');
  await form.locator('button[type=submit]').click();
  await expect(category).toContainText('Robot engineering');
  await category.getByRole('button', { name: 'Удалить' }).click();
  await page.getByRole('dialog').getByRole('button').last().click();
  await expect(category).toHaveCount(0);
  await page.goto('/catalog');
  await expect(page.getByRole('button', { name: 'Дизайн', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Робототехника', exact: true })).toHaveCount(0);
  expect(state.categories.some((item) => item.name === 'Робототехника')).toBe(false);
});

test('guest support message survives a failed submit and reaches the admin inbox', async ({ page }) => {
  const state = await backend(page, { admin: true });
  state.failSupport = true;
  await page.goto('/contact');
  const form = page.locator('main form');
  const message = 'В уроке по композиции пропала ссылка на упражнение.';
  await form.locator('input').first().fill('Саида');
  await form.locator('input[type=email]').fill('reader@example.invalid');
  await form.locator('textarea').fill(message);
  await form.locator('button[type=submit]').click();
  await expect(form.getByRole('alert')).toContainText('Support unavailable');
  await expect(form.locator('textarea')).toHaveValue(message);
  expect(state.messages).toHaveLength(0);

  state.failSupport = false;
  await form.locator('button[type=submit]').click();
  await expect(page.locator('main')).toContainText('Сообщение получено');
  expect(state.messages).toHaveLength(1);
  await login(page);
  await page.goto('/admin/support');
  const received = page.locator('article').filter({ hasText: message });
  await expect(received).toContainText('Саида');
  await expect(received).toContainText('reader@example.invalid');
});

test('student cancels a pending order and can return to checkout', async ({ page }) => {
  const state = await backend(page);
  state.cart = [course.id];
  await login(page);
  await page.goto('/checkout');
  await page.locator('main button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Заказ ожидает подтверждения оплаты' })).toBeVisible();
  await page.goto('/student/orders');
  const cancel = page.getByRole('button', { name: 'Отменить заказ', exact: true });
  await cancel.click();
  await page.keyboard.press('Escape');
  await expect(cancel).toBeFocused();
  expect(state.order.status).toBe('pending');
  await cancel.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Отменить заказ' }).click();
  await expect(page.locator('tbody')).toContainText('Заказ отменён');
  await page.reload();
  await expect(page.locator('tbody')).toContainText('Заказ отменён');
  await expect(cancel).toHaveCount(0);
  expect(state.enrolled).toBe(false);
  await page.goto('/checkout');
  await expect(page.locator('main .order-summary')).toContainText(course.title);
});

test('mobile search, filter, category and back navigation restore the catalog state', async ({ page }) => {
  await backend(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/catalog');
  const search = page.locator('.catalog-search');
  await search.getByRole('searchbox').fill('Graphics');
  await search.getByRole('button').click();
  await expect(page).toHaveURL(/q=Graphics/);
  await page.getByRole('button', { name: 'Дизайн', exact: true }).click();
  const filters = page.locator('.catalog-filters-toggle');
  await filters.click();
  const level = page.getByRole('checkbox', { name: 'Начальный', exact: true });
  await level.check();
  const saved = page.url();
  await expect(page.locator('.catalog-results')).toContainText(course.title);
  const fits = await page.locator('.catalog-results').evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(fits).toBe(true);

  await page.reload();
  await expect(search.getByRole('searchbox')).toHaveValue('Graphics');
  await expect(page.getByRole('button', { name: 'Дизайн', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await filters.click();
  await expect(level).toBeChecked();
  await search.getByRole('searchbox').fill('неизвестный курс');
  await search.getByRole('button').click();
  await expect(page.locator('.catalog-results')).toHaveCount(0);
  await page.getByRole('button', { name: /Сбросить/ }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(search.getByRole('searchbox')).toHaveValue('');
  await expect(page.locator('.catalog-results')).toContainText(course.title);
  await page.goBack();
  await expect(search.getByRole('searchbox')).toHaveValue('неизвестный курс');
  await page.goBack();
  await expect(page).toHaveURL(saved);
  await expect(page.locator('.catalog-results')).toContainText(course.title);
});

test('guest registers from a free course and starts its first lesson', async ({ page }) => {
  const state = await backend(page, { free: true });
  await page.goto('/courses/51');
  const enroll = page.getByRole('button', { name: 'Записаться бесплатно' });
  await enroll.click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByRole('link', { name: 'Зарегистрироваться' }).click();
  await expect(page).toHaveURL(/\/register$/);
  const form = page.locator('form');
  await form.getByLabel('Имя').fill('Зарина');
  await form.getByLabel('Email').fill('student@example.invalid');
  await form.getByLabel('Пароль').fill('local-test-password');
  await form.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/courses\/51$/);
  await enroll.click();
  await expect(page).toHaveURL(/\/student\/lesson\/51\/8$/);
  await expect(page.getByText('Protected reading')).toBeVisible();
  expect(state.enrolled).toBe(true);
  expect(state.signedUp).toBe(true);
  expect(state.submissions).toBe(0);
  await page.reload();
  await expect(page.getByText('Protected reading')).toBeVisible();
});

test('admin adds a lesson to another instructor’s course', async ({ page }) => {
  const state = await backend(page, { admin: true });
  await login(page);
  await page.goto('/admin/courses');
  await page.getByRole('link', { name: 'Редактировать', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/courses\/51\/edit$/);
  const form = page.locator('main form');
  await form.locator('button').last().click();
  await form.getByRole('button', { name: '+ Добавить урок' }).click();
  const lesson = form.locator('.curriculum-lesson').nth(1);
  await lesson.locator('.curriculum-lesson__row input').fill('Обзор композиции');
  await lesson.getByPlaceholder('Текст урока / заметки').fill('Сравните две композиции и объясните свой выбор.');
  await form.locator('button').last().click();
  await form.locator('button').last().click();
  await form.locator('button[type=submit]').click();
  await expect(page).toHaveURL(/\/admin\/courses$/);
  expect(state.updatedCourse.sections[0].lessons).toHaveLength(2);
  expect(state.updatedCourse.sections[0].lessons[0].id).toBe(8);
  expect(state.updatedCourse.sections[0].lessons[1].title).toBe('Обзор композиции');
  await page.getByRole('link', { name: 'Редактировать', exact: true }).click();
  await form.locator('button').last().click();
  await expect(form.locator('.curriculum-lesson__row input').nth(1)).toHaveValue('Обзор композиции');
});
