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
