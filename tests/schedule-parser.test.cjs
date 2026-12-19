// Kiểm thử bộ đọc thời khoá biểu: chạy `npm test` (Node 18+)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const P = require(path.join(__dirname, '../www/js/schedule-parser.js'));
const XLSX = require(path.join(__dirname, '../www/vendor/xlsx.full.min.js'));

const brief = (res) => P.finalize(res).items.map((i) => `${i.weekday}|${i.start_time}-${i.end_time}|${i.title}`);

test('nhận Thứ nhiều kiểu viết', () => {
  for (const [txt, wd] of [['Thứ 2', 0], ['T.3', 1], ['T4', 2], ['Thứ năm', 3], ['thu 6', 4], ['Thứ Bảy', 5], ['CN', 6], ['Chủ nhật', 6]]) {
    assert.strictEqual(P.matchWeekday(txt, { strict: true }).weekday, wd, txt);
  }
  assert.strictEqual(P.matchWeekday('Thứ 2 (15/12)', { strict: true, fallbackYear: 2026 }).date, '2026-12-15');
  assert.strictEqual(P.matchWeekday('Thứ', { strict: true }), null);
  assert.strictEqual(P.matchWeekday('Tin học', { strict: true }), null);
});

test('nhận khoảng giờ', () => {
  assert.deepStrictEqual([P.parseTimeRange('7h-8h30').start, P.parseTimeRange('7h-8h30').end], ['07:00', '08:30']);
  assert.strictEqual(P.parseTimeRange('Từ 13h45-16h45').end, '16:45');
  assert.strictEqual(P.parseTimeRange('1h30-3h').start, '13:30');
  assert.strictEqual(P.parseTimeRange('9G2 T.Dũng'), null);
  assert.strictEqual(P.parseTimeRange('phòng 1.1+1.2'), null);
  assert.deepStrictEqual(P.splitCellContent('12YD Từ 16h trệt TQK'), { title: '12YD trệt TQK', start: '16:00', end: '' });
});

test('TKB trường dạng lưới nhiều giáo viên (Buổi sáng / chiều, Có tác dụng)', () => {
  const H = ['', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const grid = [
    ['', 'Giáo viên', 'Nguyễn Thị A'], ['', 'Có tác dụng', '', '14/12/26'], ['', 'Buổi sáng'], H,
    ['1', '10A1 - Tin học'], ['2'], ['3'], ['4'], ['5'],
    ['', 'Giáo viên', 'Phạm Văn Dũng'], ['', 'Có tác dụng', '', '14/12/26'], ['', 'Buổi sáng'], H,
    ['1', '', '', '', '', '', '10A2 - Tin học'], ['2'], ['3'], ['4'], ['5', '', '', '10A2 - Tin học'],
    ['', 'Buổi chiều'], H,
    ['1', '11A8 - GD Trí tuệ NT', '11A14 - Tin học'], ['2'], ['3'], ['4'], ['5'],
  ];
  const res = P.finalize(P.parseGrid(grid, { fallbackYear: 2026 }));
  assert.deepStrictEqual(res.meta.teachers, ['Nguyễn Thị A', 'Phạm Văn Dũng']);
  assert.strictEqual(res.meta.effectiveFrom, '2026-12-14');
  const mine = res.items.filter((x) => x.teacher === P.pickTeacher(res.meta.teachers, 'Thầy Phạm Văn Dũng'))
    .map((i) => `${i.weekday}|${i.start_time}-${i.end_time}|${i.title}`);
  assert.deepStrictEqual(mine, [
    '0|13:00-13:45|11A8 - GD Trí tuệ NT',
    '1|13:00-13:45|11A14 - Tin học',
    '2|10:40-11:25|10A2 - Tin học',
    '5|07:00-07:45|10A2 - Tin học',
  ]);
});

test('TKB trung tâm: khung giờ, ô nhãn gộp, ô gộp dọc nhiều ca, giờ ghi trong ô', () => {
  const grid = [
    ['', 'Thứ hai', 'Thứ  ba', 'Chủ nhật'],
    ['Chiều 2', '', '10YD TQK\nTừ 13h45-16h45', 'Lớp 8\nTừ 14h45'],
    ['Chiều 3', '', '10YD TQK\nTừ 13h45-16h45', ''],
    ['17h45-19h15', '11G1 trệt TQK\nT/cường 9 TQK', '', ''],
    ['17h45-19h15', '12 Khá Hà 2.2', '', ''],
  ];
  const origin = grid.map((r) => r.map(() => null));
  origin[1][2] = '1:2'; origin[2][2] = '1:2';
  assert.deepStrictEqual(brief(P.parseGrid(grid, {}, origin)), [
    '0|17:45-19:15|11G1 trệt TQK • T/cường 9 TQK',
    '0|17:45-19:15|12 Khá Hà 2.2',
    '1|13:45-16:45|10YD TQK',
    '6|14:45-|Lớp 8',
  ]);
});

test('dạng danh sách (mẫu Excel của app, ô Thứ để trống = theo dòng trên)', () => {
  const grid = [
    ['BẢNG 1'],
    ['Thứ', 'Nhóm lịch', 'Tên đơn vị / Nhóm', 'Tiết / Ca', 'Giờ bắt đầu', 'Giờ kết thúc', 'Nội dung / Lớp dạy', 'Địa điểm'],
    ['Thứ Hai', 'Trường / Công việc chính', 'THPT A', 'Tiết 1 (Chiều)', '13:00', '13:45', 'Lớp 11A8', 'Trường A'],
    ['', 'Trung tâm / Dạy thêm', 'TT B', 'Ca Tối 1', 0.739583333, '', 'Toán 11G1', 'TT B'],
    ['Thứ Ba', '', '', 'Tiết 2', '', '', 'Lớp 10A1', ''],
  ];
  const items = P.finalize(P.parseGrid(grid, {})).items;
  assert.deepStrictEqual(items.map((i) => `${i.weekday}|${i.start_time}-${i.end_time}|${i.title}|${i.group_type}|${i.place_label}`), [
    '0|13:00-13:45|Lớp 11A8|primary|THPT A',
    '0|17:45-|Toán 11G1|secondary|TT B',
    '1|08:10-08:55|Lớp 10A1||',
  ]);
});

test('dạng xoay ngang (hàng = Thứ, cột = Tiết)', () => {
  const grid = [['Thứ', 'Tiết 1', 'Tiết 2'], ['T.2 (15/12)', 'Toán', 'Văn'], ['CN', '7h-9h Họp phụ huynh', '']];
  const items = P.finalize(P.parseGrid(grid, { fallbackYear: 2026 })).items;
  assert.deepStrictEqual(items.map((i) => `${i.weekday}|${i.task_date}|${i.start_time}|${i.title}`), [
    '0|2026-12-15|07:00|Toán', '0|2026-12-15|08:10|Văn', '6||07:00|Họp phụ huynh',
  ]);
});

test('văn bản dán (tin nhắn Zalo)', () => {
  const txt = 'Lịch tuần này:\nThứ 2 (15/12): 17h45-19h15 lớp 11G1; 19h30-21h lớp 12YD\nT3: Tiết 1-2 (chiều) 11A14 Tin học\nThứ 6 - 19/12/2026\n  13h45-16h45 10YD';
  const items = P.finalize(P.parseText(txt, { fallbackYear: 2026 })).items;
  assert.deepStrictEqual(items.map((i) => `${i.weekday}|${i.task_date}|${i.start_time}-${i.end_time}|${i.title}`), [
    '0|2026-12-15|17:45-19:15|lớp 11G1',
    '0|2026-12-15|19:30-21:00|lớp 12YD',
    '1||13:00-14:40|11A14 Tin học',
    '4|2026-12-19|13:45-16:45|10YD',
  ]);
});

test('lưới từ OCR: dòng tiêu đề bị dồn ô, số tiết đọc sai', () => {
  const grid = [
    ['', '', 'Giáo viên\nCó tác dụng\nBuôi sáng\nThịr 3', 'Phạm Văn\nThư 4', 'ũng\n14/12/26\nThư Ã', '', ''],
    ['L', '', '', '', '', '', '10A2 - Tin\nhọc'],
    ['2', '', '', '', '', '', ''],
    ['S', '', '', '10A2 - Tin\nhọc', '', '', ''],
  ];
  const res = P.finalize(P.parseGrid(grid, { ocr: true, fallbackYear: 2026 }));
  assert.strictEqual(P.pickTeacher(res.meta.teachers, 'Phạm Văn Dũng'), 'Phạm Văn ũng');
  assert.deepStrictEqual(res.items.map((i) => `${i.weekday}|${i.start_time}`), ['2|09:00', '5|07:00']);
});

test('đọc .xlsx có ô gộp qua SheetJS', () => {
  const ws = XLSX.utils.aoa_to_sheet([['', 'Thứ 2', 'Thứ 3'], ['7h-8h30', 'Họp tổ', ''], ['8h30-10h', '', '']]);
  ws['!merges'] = [{ s: { r: 1, c: 1 }, e: { r: 2, c: 1 } }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'S');
  const res = P.finalize(P.parseWorkbook(XLSX, XLSX.read(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }), { type: 'array' })));
  assert.deepStrictEqual(res.items.map((i) => `${i.weekday}|${i.start_time}-${i.end_time}|${i.title}`), ['0|07:00-10:00|Họp tổ']);
});

test('đọc .docx (bảng Word, gộp ô gridSpan / vMerge)', () => {
  const tc = (t, extra = '') => `<w:tc><w:tcPr>${extra}</w:tcPr><w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
  const xml = `<w:document><w:body><w:p><w:r><w:t>THỜI KHÓA BIỂU</w:t></w:r></w:p><w:tbl>
    <w:tr>${tc('')}${tc('Thứ hai')}${tc('Thứ ba')}</w:tr>
    <w:tr>${tc('Chiều 2')}${tc('10YD Từ 13h45-16h45', '<w:vMerge w:val="restart"/>')}${tc('')}</w:tr>
    <w:tr>${tc('Chiều 3')}${tc('', '<w:vMerge/>')}${tc('12G1 Từ 16h')}</w:tr>
  </w:tbl></w:body></w:document>`;
  const blocks = P.docxXmlToBlocks(xml);
  const tbl = blocks.find((b) => b.type === 'table');
  assert.strictEqual(tbl.grid[2][1], '10YD Từ 13h45-16h45');
  assert.deepStrictEqual(brief(P.parseGrid(tbl.grid, {}, tbl.origin)), ['0|13:45-16:45|10YD', '1|16:00-|12G1']);
});
