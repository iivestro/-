export const portals = [
  {
    id: 'patient',
    title: 'بوابة المراجع',
    description: 'الدخول إلى خدمات المراجعين والحجوزات الطبية.',
    path: 'M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-2a7 7 0 0 1 14 0v2M19 8v6M16 11h6',
  },
  {
    id: 'home-provider',
    title: 'بوابة مقدمي الرعاية المنزلية',
    description: 'المختبرات والتمريض وإدارة الزيارات.',
    path: 'M3 10l9-7 9 7M5 9v12h14V9M12 11v6M9 14h6',
  },
  {
    id: 'doctor',
    title: 'بوابة الطبيب',
    description: 'إدارة حجوزات المراجعين والمندوبين وأوقات الدوام.',
    path: 'M12 3v5M9.5 5.5h5M7 8H5a2 2 0 0 0-2 2v4a7 7 0 0 0 14 0v-1M17 10h4v4h-4zM10 21v-2',
  },
  {
    id: 'representative',
    title: 'بوابة المندوبين',
    description: 'متابعة الزيارات والمواعيد وتنظيم التواصل.',
    path: 'M3 7h18v14H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M10 12v2h4v-2',
  },
  {
    id: 'center',
    title: 'بوابة المراكز الطبية',
    description: 'إدارة المركز ومتابعة حجوزات الأطباء التابعين له.',
    path: 'M3 21h18M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M9 7h2M13 7h2M9 11h2M13 11h2M10 21v-5h4v5M12 2v3M10.5 3.5h3',
  },
] as const;
