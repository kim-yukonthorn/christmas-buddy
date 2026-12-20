# Christmas buddy game

เกม Buddy คริสต์มาส (วงรถไฟ) เล่นผ่าน LINE LIFF · Next.js บน Vercel + Supabase

## ตั้งค่า

1. Supabase: SQL Editor > วางไฟล์ `supabase/schema.sql` แล้ว Run (สร้างตาราง bucket รูป และภารกิจ 30 ข้อ)
2. ผู้เล่นทุกคน (รวมแอดมิน) เปิดแอปแล้วตั้งชื่อเล่นภาษาไทยเอง จากนั้นตั้งแอดมินคนแรกใน SQL Editor:
   ```sql
   update players set is_admin = true where name = 'ชื่อเล่นของแอดมิน';
   ```
3. Vercel: ใส่ env ตาม `.env.example` (ห้ามตั้ง `DEV_LOGIN` บน production)
4. LIFF Endpoint URL = URL ของ Vercel, rich menu ลิงก์ไป `https://liff.line.me/<LIFF_ID>`

## หน้า

- `/` หน้าผู้เล่น: ตั้งชื่อเล่นเอง (เข้าวงทันทีถ้าเกมเริ่มแล้ว), การ์ด buddy พร้อมรูปและชื่อ LINE, buddy, ภารกิจ 5 ช่อง, สุ่มใหม่วันละ 15 ครั้ง, ส่งภารกิจ + รูป, ปุ่มซื้อของขวัญ
- `/admin` แอดมิน: ช่วงเกม, สุ่มวง, รายชื่อ, ฟีดภารกิจ + ตัดคะแนน, คลังภารกิจ, คะแนน, ปุ่มคุมการประกาศผล
- `/screen` จอใหญ่ประกาศผล: ไม่ต้องล็อคอิน แสดงอันดับ 5 ถึง 1 ทีละคน แล้วที่เหลือทีเดียว เฉพาะช่วง "เฉลย" และ "กิจกรรมในงาน" ช่วงนั้นกดเลื่อนที่จอเองได้ (คลิก, Space, ลูกศร) หรือกดจากแท็บ "ประกาศผล" ในแอดมิน

## ทดสอบในเครื่อง

`cp .env.example .env.local` แล้วตั้ง `DEV_LOGIN=1` จากนั้น `npm run dev` และเปิด `/api/auth/dev?id=tester1`
