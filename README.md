# গার্মেন্টস ERP
1. Neon-এ প্রজেক্ট খুলে Connection string কপি করুন।
2. `.env.example` কপি করে `.env` বানান, `DATABASE_URL` ও `SESSION_SECRET` বসান।
3. `npm install && npm start` — টেবিল ও প্রথম অ্যাডমিন (admin / admin123) নিজে তৈরি হবে। প্রথম লগইনেই পাসওয়ার্ড বদলাতে হবে।

`SESSION_SECRET` না দিলে (বা `change-me` থাকলে) অ্যাপ চালু হবে না।
Render: Build `npm install`, Start `npm start`, ENV: DATABASE_URL, SESSION_SECRET, ADMIN_PASS।
