# Christmas buddy game

เกม Buddy คริสต์มาส (วงรถไฟ) เล่นผ่าน LINE LIFF · Next.js บน Vercel + Supabase

## ตั้งค่า

1. Supabase: SQL Editor > วางไฟล์ `supabase/schema.sql` แล้ว Run (สร้างตาราง bucket รูป และภารกิจ 30 ข้อ)
2. ใส่ผู้เล่นแอดมินคนแรก (แก้ชื่อให้ตรง):
   ```sql
   insert into players (name, is_admin) values ('Kim', true) on conflict (name) do update set is_admin = true;
   ```
   ผู้เล่นคนอื่นเพิ่มได้ในหน้า `/admin` แท็บ "ผู้เล่น"
3. Vercel: ใส่ env ตาม `.env.example` (ห้ามตั้ง `DEV_LOGIN` บน production)
4. LIFF Endpoint URL = URL ของ Vercel, rich menu ลิงก์ไป `https://liff.line.me/<LIFF_ID>`

## หน้า

- `/` หน้าผู้เล่น: เลือกชื่อ, buddy, ภารกิจ 5 ช่อง, สุ่มใหม่วันละ 3 ครั้ง, ส่งภารกิจ + รูป, ปุ่มซื้อของขวัญ
- `/admin` แอดมิน: ช่วงเกม, สุ่มวง, รายชื่อ, ฟีดภารกิจ + ตัดคะแนน, คลังภารกิจ, คะแนน

## ทดสอบในเครื่อง

`cp .env.example .env.local` แล้วตั้ง `DEV_LOGIN=1` จากนั้น `npm run dev` และเปิด `/api/auth/dev?id=tester1`
