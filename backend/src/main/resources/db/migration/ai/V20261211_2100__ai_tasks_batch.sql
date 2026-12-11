-- Mục của lô chấm AI hàng loạt: đếm riêng với giới hạn 3 yêu cầu đơn lẻ và chạy ở luồng riêng (BR-U06-17).
alter table ai_tasks add column batch boolean not null default false;
