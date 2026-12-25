// Kiểm tra phần tách chữ của bộ đọc ảnh TKB dạng lưới Buổi | Tiết | Thứ (phần OCR chạy trong trình duyệt)
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { window: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../www/js/tiet-grid-scanner.js'), 'utf8'), ctx);
const T = ctx.window.TietGridScanner;

test('nhận tiêu đề Thứ, kể cả khi OCR méo chữ', () => {
  assert.strictEqual(T.weekdayOfHeader('Thứ 2'), 0);
  assert.strictEqual(T.weekdayOfHeader('Thứ7'), 5);
  assert.strictEqual(T.weekdayOfHeader('Chủ nhật'), 6);
  assert.strictEqual(T.weekdayOfHeader('mừ2'), 0);
  assert.strictEqual(T.weekdayOfHeader('Tiết'), -1);
});

test('tách ô môn học: môn / phòng / giảng viên / tiến độ', () => {
  const c = T.splitCell(['DLý1', 'HT11', 'ThS.Xen', '{32/32}']);
  assert.strictEqual(c.title, 'DLý1');
  assert.strictEqual(c.location, 'HT 11');
  assert.strictEqual(c.subtitle, 'ThS.Xen (32/32)');
  const d = T.splitCell(['Tiếng Anh', 'HT T3', 'CN.Huyền', '(39/75-TH}']);
  assert.strictEqual(d.location, 'HT 13');
  assert.strictEqual(d.subtitle, 'CN.Huyền (39/75-TH)');
  assert.strictEqual(T.splitCell(['Văn 1182']).title, 'Văn 11B2');
});

test('khung giờ tự chỉnh cho từng trường', () => {
  const SP = require('../www/js/schedule-parser.js');
  const p = SP.buildPeriods({ morning: '06:45', afternoon: '12:30', evening: '17:45', minutes: 50, brk: 10 });
  assert.deepStrictEqual(p.morning[0], ['06:45', '07:35']);
  assert.deepStrictEqual(p.morning[1], ['07:45', '08:35']);
  assert.deepStrictEqual(p.afternoon[0], ['12:30', '13:20']);
  assert.deepStrictEqual(p.evening[3], ['20:45', '21:35']);
  SP.setCustomPeriods({ morning: '06:45', minutes: 50, brk: 10 }, false);
  assert.deepStrictEqual(SP.periodTimes(2, 'morning', SP.PERIOD_PRESETS.custom).start, '07:45');
  assert.deepStrictEqual(SP.periodTimes(1, 'evening', SP.PERIOD_PRESETS.custom).start, '18:00');
});

test('ô ghi giờ riêng dùng giờ đó', () => {
  ctx.window.ScheduleParser = require('../www/js/schedule-parser.js');
  const c = T.splitCell(['Toán 9A', '17h45-19h15']);
  assert.strictEqual(c.title, 'Toán 9A');
  assert.strictEqual(c.start, '17:45');
  assert.strictEqual(c.end, '19:15');
  assert.strictEqual(T.splitCell(['DLý1 HT11']).start, '');
});

test('gộp cùng môn các tiết liền nhau', () => {
  const SP = require('../www/js/schedule-parser.js');
  const items = [
    { weekday: 0, start_time: '07:00', end_time: '07:45', period_label: 'Tiết 1 (Sáng)', title: 'Toán 12A1', location: '' },
    { weekday: 0, start_time: '08:10', end_time: '08:55', period_label: 'Tiết 2 (Sáng)', title: 'Toán 12A1', location: 'P.3' },
    { weekday: 0, start_time: '09:00', end_time: '09:45', period_label: 'Tiết 3 (Sáng)', title: 'Văn 11B2' },
    { weekday: 1, start_time: '09:50', end_time: '10:35', period_label: 'Tiết 4 (Sáng)', title: 'Toán 12A1' },
    { weekday: 0, start_time: '13:00', end_time: '13:45', period_label: 'Tiết 1 (Chiều)', title: 'Văn 11B2' },
  ];
  const m = SP.mergeContiguous(items);
  assert.strictEqual(m.length, 4);
  assert.strictEqual(m[0].end_time, '08:55');
  assert.strictEqual(m[0].period_label, 'Tiết 1-2 (Sáng)');
  assert.strictEqual(m[0].location, 'P.3');
  // Văn sáng tiết 3 và Văn chiều tiết 1 cách nhau quá xa => không gộp
  assert.strictEqual(m.filter((x) => x.title === 'Văn 11B2').length, 2);
});

test('sửa mã lớp đọc nhầm và nối tên môn xuống dòng', () => {
  assert.strictEqual(T.splitCell(['lIAI1I-GD', 'Trí tuệ NT']).title, '11A11 - GD Trí tuệ NT');
  assert.strictEqual(T.splitCell(['11A1J0-GD', 'Trí tuệ NT']).title, '11A10 - GD Trí tuệ NT');
  assert.strictEqual(T.splitCell(['JIAI1-Tim', 'học']).title, '11A11 - Tin học');
  assert.strictEqual(T.splitCell(['11A7 - Hoạt', 'động trải', 'nghiệm']).title, '11A7 - Hoạt động trải nghiệm');
  assert.strictEqual(T.splitCell(['12A13 - GD', 'Trí tuệ NT']).title, '12A13 - GD Trí tuệ NT');
  assert.strictEqual(T.splitCell(['Tiếng Anh', 'HT 13', 'CN.Huyền']).title, 'Tiếng Anh');
});
