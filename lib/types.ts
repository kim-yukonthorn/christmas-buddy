export type Phase = "setup" | "playing" | "join_closed" | "reveal" | "event";

export const PHASES: { id: Phase; label: string }[] = [
  { id: "setup", label: "เตรียมเกม" },
  { id: "playing", label: "เริ่มเกม" },
  { id: "join_closed", label: "ปิดรับคนเพิ่ม" },
  { id: "reveal", label: "เฉลย" },
  { id: "event", label: "กิจกรรมในงาน" },
];

export type Player = {
  id: string;
  name: string;
  is_admin: boolean;
  active: boolean;
  line_user_id: string | null;
  line_display_name: string | null;
  line_picture_url: string | null;
  gift_bought_for: string | null;
  gift_bought_at: string | null;
};

export type Mission = {
  id: number;
  title: string;
  kind: string;
  points: number;
  cap: number;
  photo_required: boolean;
  photo_hint: string | null;
  active: boolean;
  sort: number;
};

export type Submission = {
  id: number;
  player_id: string;
  receiver_id: string | null;
  mission_id: number;
  mission_title: string;
  points: number;
  note: string;
  photo_path: string | null;
  revoked: boolean;
  created_at: string;
};
