export const sidebarGroups = [
  {
    titleKey: 'sidebar.learning',
    items: [
      ['/', 'sidebar.home'],
      ['/catalog', 'sidebar.catalog'],
      ['/instructors', 'nav.instructors'],
      ['/business', 'nav.business'],
      ['/teach', 'nav.teach'],
      ['/student', 'student.cabinetEyebrow'],
      ['/student/courses', 'sidebar.myCourses'],
      ['/student/wishlist', 'sidebar.wishlist'],
      ['/cart', 'nav.cart'],
    ],
  },
  {
    titleKey: 'sidebar.account',
    items: [
      ['/student/orders', 'platform.orderHistoryTitle'],
      ['/student/certificates', 'sidebar.certificates'],
      ['/student/notifications', 'sidebar.notifications'],
      ['/student/profile', 'sidebar.profile'],
      ['/student/settings', 'sidebar.settings'],
      ['/help', 'platform.helpTitle'],
    ],
  },
];
