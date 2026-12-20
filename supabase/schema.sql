-- Christmas buddy game schema. Run once in Supabase > SQL Editor.
-- Safe to re-run: uses IF NOT EXISTS / ON CONFLICT.

create extension if not exists pgcrypto;

create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  is_admin boolean not null default false,
  active boolean not null default true,
  line_user_id text unique,
  line_display_name text,
  line_picture_url text,
  bound_at timestamptz,
  gift_bought_for uuid references players(id),
  gift_bought_at timestamptz,
  removed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Added 5 Dec: LINE profile picture shown on the buddy card.
alter table players add column if not exists line_picture_url text;

create table if not exists game_state (
  id int primary key default 1 check (id = 1),
  phase text not null default 'setup'
    check (phase in ('setup', 'playing', 'join_closed', 'reveal', 'event')),
  updated_at timestamptz not null default now()
);
insert into game_state (id) values (1) on conflict (id) do nothing;

-- Added 20 Dec: big-screen results reveal. 0 = not started, 1..5 = rank 5..1 shown, 6 = everyone.
alter table game_state add column if not exists reveal_step int not null default 0;

-- One row per giver -> receiver link. Current ring = rows with ended_at is null.
create table if not exists ring_links (
  id bigserial primary key,
  giver_id uuid not null references players(id),
  receiver_id uuid not null references players(id),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index if not exists ring_links_current_giver on ring_links (giver_id) where ended_at is null;
create unique index if not exists ring_links_current_receiver on ring_links (receiver_id) where ended_at is null;

create table if not exists missions (
  id serial primary key,
  title text not null,
  kind text not null default 'ต่อหน้า',
  points int not null check (points >= 0),
  cap int not null default 1 check (cap >= 1),
  photo_required boolean not null default false,
  photo_hint text,
  active boolean not null default true,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists player_slots (
  player_id uuid not null references players(id) on delete cascade,
  slot int not null check (slot between 0 and 4),
  mission_id int references missions(id),
  primary key (player_id, slot)
);

create table if not exists shuffle_usage (
  player_id uuid not null references players(id) on delete cascade,
  day date not null,
  used int not null default 0,
  primary key (player_id, day)
);

create table if not exists submissions (
  id bigserial primary key,
  player_id uuid not null references players(id),
  receiver_id uuid references players(id),
  mission_id int not null references missions(id),
  mission_title text not null,
  points int not null,
  note text not null,
  photo_path text,
  revoked boolean not null default false,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists submissions_player on submissions (player_id);
create index if not exists submissions_receiver on submissions (receiver_id);

create table if not exists event_picks (
  player_id uuid primary key references players(id) on delete cascade,
  picked_at timestamptz not null default now()
);

-- Only the server (secret key) touches these tables. RLS on with no policies
-- blocks the public anon/publishable key completely.
alter table players enable row level security;
alter table game_state enable row level security;
alter table ring_links enable row level security;
alter table missions enable row level security;
alter table player_slots enable row level security;
alter table shuffle_usage enable row level security;
alter table submissions enable row level security;
alter table event_picks enable row level security;

-- Private bucket for mission photos (served to the app via signed URLs).
insert into storage.buckets (id, name, public)
values ('mission-photos', 'mission-photos', false)
on conflict (id) do nothing;

-- Mission pool from the spec (4 Dec 2026). Only inserted when the table is empty.
insert into missions (sort, title, kind, points, cap, photo_required, photo_hint)
select * from (values
  (1,  'อธิษฐานเผื่อต่อหน้า', 'ต่อหน้า', 15, 3, false, null),
  (2,  'อธิษฐานเผื่อลับหลัง', 'ลับหลัง', 7, 3, false, null),
  (3,  'พูดคุยเกิน 5 นาที', 'ต่อหน้า', 5, 5, false, null),
  (4,  'เติมน้ำให้', 'ต่อหน้า/ลับหลัง', 6, 5, false, null),
  (5,  'ส่งข้อพระคัมภีร์ให้ทางไลน์', 'ต่อหน้า', 13, 3, true, 'แคปหน้าจอ'),
  (6,  'เขียนข้อดีของ buddy 5 ข้อ แล้วเอาไปบอก', 'ต่อหน้า', 5, 1, false, null),
  (7,  'เขียนจดหมายถึง buddy', 'ลับหลัง', 13, 1, true, null),
  (8,  'ให้ของขวัญ', 'ต่อหน้า/ลับหลัง', 10, 1, true, null),
  (9,  'High five', 'ต่อหน้า', 3, 5, false, null),
  (10, 'ส่งข้อความให้กำลังใจทางไลน์', 'ต่อหน้า', 4, 5, true, 'แคปหน้าจอ'),
  (11, 'วางขนมหรือเครื่องดื่มไว้ให้แบบลับ', 'ลับหลัง', 8, 3, true, null),
  (12, 'แปะโน้ตลับไว้ให้เจอ', 'ลับหลัง', 6, 3, true, null),
  (13, 'ชวนกินข้าวด้วยกัน', 'ต่อหน้า', 10, 2, false, null),
  (14, 'ถามเรื่องที่อยากให้อธิษฐานเผื่อ แล้วจดไว้', 'ต่อหน้า', 8, 2, false, null),
  (15, 'ทักทายเรียกชื่อพร้อมรอยยิ้ม', 'ต่อหน้า', 2, 5, false, null),
  (16, 'ชม buddy ต่อหน้าคนอื่น', 'ต่อหน้า', 6, 3, false, null),
  (17, 'ช่วยถือของหรือช่วยงาน', 'ต่อหน้า', 5, 3, false, null),
  (18, 'ถ่ายรูปคู่กับ buddy', 'ต่อหน้า', 4, 2, true, null),
  (19, 'ส่งเพลงนมัสการที่ชอบให้ฟัง', 'ต่อหน้า', 6, 2, true, 'แคปหน้าจอ'),
  (20, 'ทำการ์ดคริสต์มาสทำมือ', 'ลับหลัง', 12, 1, true, null),
  (21, 'ฟังคำพยานการรับเชื่อของ buddy', 'ต่อหน้า', 10, 1, false, null),
  (22, 'อธิษฐานเผื่อครอบครัวของ buddy', 'ลับหลัง', 7, 2, false, null),
  (23, 'อดอาหาร 1 มื้อเผื่อ buddy', 'ลับหลัง', 15, 1, false, null),
  (24, 'นั่งข้าง buddy ตอนนมัสการ', 'ต่อหน้า', 4, 3, false, null),
  (25, 'แนะนำ buddy ให้รู้จักคนใหม่ 1 คน', 'ต่อหน้า', 6, 2, false, null),
  (26, 'ชวน buddy มากิจกรรมคริสตจักรหรือกลุ่มเซลล์', 'ต่อหน้า', 8, 2, false, null),
  (27, 'ฝากคนอื่นส่งของหรือข้อความให้แบบลับ', 'ลับหลัง', 7, 2, true, null),
  (28, 'แบ่งปันพระพรจากพระคำสัปดาห์นี้ให้ฟัง', 'ต่อหน้า', 6, 3, false, null),
  (29, 'ถามว่ามีอะไรให้ช่วยไหม แล้วช่วยจริง', 'ต่อหน้า', 9, 2, false, null),
  (30, 'ทำอาหารหรือขนมให้', 'ต่อหน้า/ลับหลัง', 12, 1, true, null)
) as v(sort, title, kind, points, cap, photo_required, photo_hint)
where not exists (select 1 from missions);

-- Roster: the admin page can add names too. Mark admins with is_admin = true, e.g.
-- insert into players (name, is_admin) values ('Kim', true) on conflict (name) do nothing;

-- The server uses the secret (service_role) key. Make sure it can reach every table.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
