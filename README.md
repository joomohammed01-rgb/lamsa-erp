# نظام إدارة شركة لمسة (Lamsa ERP)

نظام داخلي عربي (`RTL`) للرفع على **GitHub Pages** والربط بـ **Supabase**.

## خطوات التشغيل السريعة

1. أنشئ مشروعًا جديدًا على **Supabase**.
2. افتح **SQL Editor** ونفّذ محتوى `supabase/schema.sql`.
3. ارفع دالة `supabase/functions/create-employee/index.ts` عبر Supabase CLI (`supabase functions deploy create-employee`) لتمكين إنشاء الحسابات من داخل السيستم بالضغط على **موافق**.
4. ضع `SUPABASE_URL` و `SUPABASE_ANON_KEY` داخل `assets/js/config.js`.
5. ارفع المجلد على **GitHub** وفعّل **GitHub Pages** من `Settings → Pages`.
6. أول حساب صاحب شركة (`owner`) أنشئه من لوحة مستخدمي Supabase (بإيميل بالصيغة `201xxxxxxxxx@lamsa.internal` ثم أضف صفه في جدول `profiles` بدور `owner`)، وبعدها أنشئ باقي الحسابات مباشرة من شاشة **المستخدمين وسجل التعديلات** داخل السيستم.
