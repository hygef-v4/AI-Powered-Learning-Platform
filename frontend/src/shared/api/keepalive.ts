/**
 * Trình duyệt chỉ nhận yêu cầu `keepalive` (vẫn gửi khi trang đã đóng) có body tới 64 KB. Giới hạn tính theo byte UTF-8:
 * mỗi chữ tiếng Việt có dấu chiếm 2–3 byte. Chừa một phần cho yêu cầu khác cùng gửi lúc rời trang.
 */
export const KEEPALIVE_MAX_BYTES = 60_000;

/** Body đủ nhỏ để gửi bằng `keepalive`; lớn hơn thì trình duyệt từ chối ngay, phải gửi bằng yêu cầu thường. */
export function fitsKeepalive(body: unknown): boolean {
  return new TextEncoder().encode(JSON.stringify(body)).length <= KEEPALIVE_MAX_BYTES;
}
