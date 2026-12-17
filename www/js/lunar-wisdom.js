/* ==========================================================================
   LUNAR-WISDOM.JS — BỘ TÍNH ÂM LỊCH VIỆT NAM (GMT+7), PPCT & TRANH MAY MẮN OFFLINE
   Chạy độc lập 100% trên điện thoại Android / iOS không cần kết nối mạng
   ========================================================================== */

(function (global) {
  const PI = Math.PI;

  function INT(d) {
    return Math.floor(d);
  }

  function jdFromDate(dd, mm, yy) {
    const a = INT((14 - mm) / 12);
    const y = yy + 4800 - a;
    const m = mm + 12 * a - 3;
    let jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - INT(y / 100) + INT(y / 400) - 32045;
    if (jd < 2299161) {
      jd = dd + INT((153 * m + 2) / 5) + 365 * y + INT(y / 4) - 32083;
    }
    return jd;
  }

  function getNewMoonDay(k, timeZone = 7.0) {
    const T = k / 1236.85;
    const T2 = T * T;
    const T3 = T2 * T;
    const dr = PI / 180.0;
    let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
    Jd1 += 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
    const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
    const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
    const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
    let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
    C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
    C1 -= 0.0004 * Math.sin(dr * 3 * Mpr);
    C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
    C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
    C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
    C1 = C1 + 0.0010 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));
    const deltat = T < -11
      ? 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3
      : -0.000278 + 0.000265 * T + 0.000262 * T2;
    const JdNew = Jd1 + C1 - deltat;
    return INT(JdNew + 0.5 + timeZone / 24.0);
  }

  function getSunLongitude(jdn, timeZone = 7.0) {
    const T = (jdn - 2451545.5 - timeZone / 24.0) / 36525.0;
    const T2 = T * T;
    const dr = PI / 180.0;
    const M = 357.52910 + 35999.05030 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
    const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
    let DL = (1.914600 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
    DL += (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.000290 * Math.sin(dr * 3 * M);
    let L = (L0 + DL) * dr;
    L = L - PI * 2 * INT(L / (PI * 2));
    if (L < 0) L += PI * 2;
    return INT((L / PI) * 6);
  }

  function getLunarMonth11(yy, timeZone = 7.0) {
    const off = jdFromDate(31, 12, yy) - 2415021;
    const k = INT(off / 29.530588853);
    let nm = getNewMoonDay(k, timeZone);
    if (getSunLongitude(nm, timeZone) >= 9) {
      nm = getNewMoonDay(k - 1, timeZone);
    }
    return nm;
  }

  function getLeapMonthOffset(a11, timeZone = 7.0) {
    const k = INT((a11 - 2415021.076998695) / 29.530588853 + 0.5);
    let last = 0;
    let i = 1;
    let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
    do {
      last = arc;
      i += 1;
      arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
    } while (arc !== last && i < 14);
    return i - 1;
  }

  const CAN = ['Giáp', 'Ất', 'Bính', 'Đinh', 'Mậu', 'Kỷ', 'Canh', 'Tân', 'Nhâm', 'Quý'];
  const CHI = ['Tý', 'Sửu', 'Dần', 'Mão', 'Thìn', 'Tỵ', 'Ngọ', 'Mùi', 'Thân', 'Dậu', 'Tuất', 'Hợi'];
  const GIO_HOANG_DAO = {
    0: 'Tý (23-1h), Sửu (1-3h), Mão (5-7h), Ngọ (11-13h), Thân (15-17h), Dậu (17-19h)',
    1: 'Dần (3-5h), Mão (5-7h), Tỵ (9-11h), Thân (15-17h), Tuất (19-21h), Hợi (21-23h)',
    2: 'Tý (23-1h), Sửu (1-3h), Thìn (7-9h), Tỵ (9-11h), Mùi (13-15h), Tuất (19-21h)',
    3: 'Tý (23-1h), Dần (3-5h), Mão (5-7h), Ngọ (11-13h), Mùi (13-15h), Dậu (17-19h)',
    4: 'Dần (3-5h), Thìn (7-9h), Tỵ (9-11h), Thân (15-17h), Dậu (17-19h), Hợi (21-23h)',
    5: 'Sửu (1-3h), Thìn (7-9h), Ngọ (11-13h), Mùi (13-15h), Tuất (19-21h), Hợi (21-23h)',
    6: 'Tý (23-1h), Sửu (1-3h), Mão (5-7h), Ngọ (11-13h), Thân (15-17h), Dậu (17-19h)',
    7: 'Dần (3-5h), Mão (5-7h), Tỵ (9-11h), Thân (15-17h), Tuất (19-21h), Hợi (21-23h)',
    8: 'Tý (23-1h), Sửu (1-3h), Thìn (7-9h), Tỵ (9-11h), Mùi (13-15h), Tuất (19-21h)',
    9: 'Tý (23-1h), Dần (3-5h), Mão (5-7h), Ngọ (11-13h), Mùi (13-15h), Dậu (17-19h)',
    10: 'Dần (3-5h), Thìn (7-9h), Tỵ (9-11h), Thân (15-17h), Dậu (17-19h), Hợi (21-23h)',
    11: 'Sửu (1-3h), Thìn (7-9h), Ngọ (11-13h), Mùi (13-15h), Tuất (19-21h), Hợi (21-23h)',
  };

  function solarToLunar(dd, mm, yy) {
    const dayNumber = jdFromDate(dd, mm, yy);
    const k = INT((dayNumber - 2415021.076998695) / 29.530588853);
    let monthStart = getNewMoonDay(k + 1, 7.0);
    if (monthStart > dayNumber) monthStart = getNewMoonDay(k, 7.0);
    let a11 = getLunarMonth11(yy, 7.0);
    let b11 = a11;
    let lunarYear;
    if (a11 >= monthStart) {
      lunarYear = yy;
      a11 = getLunarMonth11(yy - 1, 7.0);
    } else {
      lunarYear = yy + 1;
      b11 = getLunarMonth11(yy + 1, 7.0);
    }
    const lunarDay = dayNumber - monthStart + 1;
    const diff = INT((monthStart - a11) / 29);
    let lunarLeap = 0;
    let lunarMonth = diff + 11;
    if (b11 - a11 > 365) {
      const leapMonthDiff = getLeapMonthOffset(a11, 7.0);
      if (diff >= leapMonthDiff) {
        lunarMonth = diff + 10;
        if (diff === leapMonthDiff) lunarLeap = 1;
      }
    }
    if (lunarMonth > 12) lunarMonth -= 12;
    if (lunarMonth >= 11 && diff < 4) lunarYear -= 1;

    const canYear = CAN[(lunarYear + 6) % 10];
    const chiYear = CHI[(lunarYear + 8) % 12];
    const canDay = CAN[(dayNumber + 9) % 10];
    const chiDayIdx = (dayNumber + 1) % 12;
    const chiDay = CHI[chiDayIdx];
    const canMonth = CAN[(lunarYear * 12 + lunarMonth + 3) % 10];
    const chiMonth = CHI[(lunarMonth + 1) % 12];

    return {
      day: lunarDay,
      month: lunarMonth,
      year: lunarYear,
      leap: Boolean(lunarLeap),
      can_chi_year: `${canYear} ${chiYear}`,
      can_chi_month: `${canMonth} ${chiMonth}`,
      can_chi_day: `${canDay} ${chiDay}`,
      gio_hoang_dao: GIO_HOANG_DAO[chiDayIdx],
    };
  }

  const DAILY_QUOTES = [
    { quote: 'Chuẩn bị chu đáo là một nửa của thành công.', author: 'Ngạn ngữ' },
    { quote: 'Tâm sáng bền lâu, vạn sự tự khắc hanh thông.', author: 'Châm ngôn Việt' },
    { quote: 'Mỗi ngày tận tâm là một ngày trọn niềm vui.', author: 'Sống đẹp' },
    { quote: 'Kiên trì từng bước nhỏ, thành quả lớn sẽ về.', author: 'Robert Collier' },
    { quote: 'Giữ tâm an tĩnh, mọi việc rối đều hóa giản đơn.', author: 'Thiền ngữ' },
    { quote: 'Đúng giờ và chữ tín tạo nên giá trị bền vững.', author: 'Danh ngôn' },
    { quote: 'Gieo hạt mầm tử tế, gặt mùa quả bình an.', author: 'Tục ngữ mới' },
    { quote: 'Năng lượng tích cực mở ra mọi cánh cửa may mắn.', author: 'Helen Keller' },
    { quote: 'Làm việc bằng cả trái tim, mệt nhọc hóa niềm vui.', author: 'Khổng Tử' },
    { quote: 'Hôm nay làm tốt nhất, ngày mai ắt rạng ngời.', author: 'Franklin' },
    { quote: 'Tri thức là ngọn đèn, hành động là bước chân.', author: 'Thomas Fuller' },
    { quote: 'Nước chảy đá mòn nhờ bền bỉ chẳng ngơi nghỉ.', author: 'Cổ ngữ' },
    { quote: 'Thuận buồm xuôi gió bắt đầu từ tay lái vững vàng.', author: 'Châm ngôn' },
    { quote: 'Sự giản dị và rõ ràng là đỉnh cao trí tuệ.', author: 'Da Vinci' },
    { quote: 'Trân quý từng giờ phút là làm chủ vận may.', author: 'Goethe' },
    { quote: 'Một nụ cười buổi sớm thắp sáng cả ngày dài.', author: 'Sống an nhiên' },
    { quote: 'Sức khỏe và bình yên là hai tài sản quý nhất.', author: 'Cicero' },
    { quote: 'Chăm chỉ hôm nay chính là phúc lộc ngày mai.', author: 'Ca dao Việt' },
    { quote: 'Lòng biết ơn biến điều bình dị thành hạnh phúc.', author: 'Danh ngôn' },
    { quote: 'Tập trung vào điều quan trọng, hiệu quả nhân đôi.', author: 'Quản trị thời gian' },
    { quote: 'Tận tụy với nghề, nghề chẳng phụ lòng người.', author: 'Ngạn ngữ Việt' },
    { quote: 'Khởi đầu gọn gàng cho cả ngày thêm nhẹ nhõm.', author: 'Lịch Việt' },
    { quote: 'Vững vàng trước thử thách, bản lĩnh càng tỏa sáng.', author: 'Châm ngôn' },
    { quote: 'Mỗi việc hoàn thành đúng hẹn là một niềm vui nhỏ.', author: 'Sống chủ động' },
    { quote: 'Tâm an vạn sự an, lòng rộng đường thênh thang.', author: 'Cổ nhân' },
    { quote: 'Học hỏi mỗi ngày giúp tâm hồn luôn tươi mới.', author: 'Danh ngôn' },
    { quote: 'Lời nói ấm áp kết nối mọi tấm lòng chân thành.', author: 'Ngạn ngữ' },
    { quote: 'Kế hoạch rõ ràng giúp đôi vai luôn thư thái.', author: 'Sống hiệu quả' },
    { quote: 'Cây vững gốc mới vươn cành đón nắng ban mai.', author: 'Triết lý Việt' },
    { quote: 'Bình tĩnh và chủ động là chìa khóa mọi thành công.', author: 'Châm ngôn' },
    { quote: 'Sống trọn hôm nay bằng tất cả lòng nhiệt thành.', author: 'Lịch Bloc' },
  ];

  const LUCKY_THEMES = [
    {
      id: 'lotus_sunrise',
      title: 'Sen Vàng Bình Minh — Tâm An Vạn Sự Hưng',
      meaning: 'Hoa sen vàng đón nắng sớm mang năng lượng thanh tịnh, sáng suốt và mọi việc trong ngày hanh thông.',
      lucky_color: 'Vàng Kim & Ngọc Lục Bảo',
      lucky_number: '08 • 16',
      image_url: './assets/lucky/lucky_lotus.jpg',
    },
    {
      id: 'koi_moon',
      title: 'Song Ngư Cát Tường — Tài Lộc & Thành Đạt',
      meaning: 'Đôi cá Koi bên ánh trăng vàng biểu trưng cho sự kiên trì, công việc thuận lợi và tài lộc viên mãn.',
      lucky_color: 'Lam Ngọc & Đỏ Chu Sa',
      lucky_number: '09 • 26',
      image_url: './assets/lucky/lucky_koi.jpg',
    },
    {
      id: 'golden_sailboat',
      title: 'Thuận Buồm Xuôi Gió — Lịch Trình Suôn Sẻ',
      meaning: 'Cánh buồm vàng căng gió vượt sóng ban mai mang vận khí thuận lợi, đi lại an toàn và suôn sẻ.',
      lucky_color: 'Xanh Biển & Vàng Nắng',
      lucky_number: '06 • 18',
      image_url: './assets/lucky/sailboat.svg',
    },
    {
      id: 'mai_vang',
      title: 'Mai Vàng Khai Phúc — Phú Quý Cát Tường',
      meaning: 'Nhành mai vàng năm cánh rực rỡ tượng trưng cho phúc khí dồi dào, sức khỏe và niềm vui trọn ngày.',
      lucky_color: 'Vàng Hoàng Mai',
      lucky_number: '05 • 29',
      image_url: './assets/lucky/maivang.svg',
    },
    {
      id: 'pine_crane',
      title: 'Tùng Hạc Trường Xuân — Tinh Thần Minh Mẫn',
      meaning: 'Hạc trắng bay trên đỉnh núi tùng xanh mang nguồn năng lượng bền bỉ, thư thái và uy tín vững bền.',
      lucky_color: 'Xanh Tùng & Bạch Ngọc',
      lucky_number: '03 • 15',
      image_url: './assets/lucky/crane.svg',
    },
    {
      id: 'four_leaf_clover',
      title: 'Cỏ Bốn Lá Ban Mai — Đón Nhận Tin Vui',
      meaning: 'Bốn cánh lá hội tụ Niềm tin, Hy vọng, Nhiệt huyết và May mắn tươi sáng suốt cả ngày.',
      lucky_color: 'Xanh Lá Non & Ánh Vàng',
      lucky_number: '04 • 24',
      image_url: './assets/lucky/clover.svg',
    },
    {
      id: 'jade_bamboo',
      title: 'Trúc Ngọc Minh Đăng — Trí Tuệ Tỏa Sáng',
      meaning: 'Rừng trúc xanh ngay thẳng cùng ánh đèn trí tuệ mang lại sự tập trung và hiệu quả công việc cao nhất.',
      lucky_color: 'Xanh Ngọc Bích & Hổ Phách',
      lucky_number: '01 • 19',
      image_url: './assets/lucky/bamboo.svg',
    },
  ];

  // Phân phối chương trình Tin học 10 & 11 (70 tiết) cho Giáo viên khi nạp lịch có cột Khối PPCT
  const PPCT_10 = {
    28: 'Bài 17. Biến và lệnh gán (LT)', 29: 'Bài 17. Biến và lệnh gán (TH)',
    30: 'Bài 18. Các lệnh vào ra đơn giản (LT)', 31: 'Bài 18. Các lệnh vào ra đơn giản (TH)',
    32: 'Bài 19. Câu lệnh rẽ nhánh if (LT)', 33: 'Bài 19. Câu lệnh rẽ nhánh if (TH)',
    34: 'Bài 20. Câu lệnh lặp For (LT)', 35: 'Bài 20. Câu lệnh lặp For (TH)',
    36: 'Kiểm tra cuối kì I (K12online)',
    37: 'Bài 21. Câu lệnh lặp While (LT)', 38: 'Bài 21. Câu lệnh lặp While (TH)',
    39: 'Bài 22. Kiểu dữ liệu danh sách (LT)', 40: 'Bài 22. Kiểu dữ liệu danh sách (TH)',
  };

  const PPCT_11 = {
    28: 'Bài 13. Cơ sở dữ liệu quan hệ (Tiết 1)', 29: 'Bài 13. Cơ sở dữ liệu quan hệ (Tiết 2)',
    30: 'Bài 14. SQL – Ngôn ngữ truy vấn có cấu trúc (TH 1)', 31: 'Bài 14. SQL – Ngôn ngữ truy vấn có cấu trúc (TH 2)',
    32: 'Bài 15. Bảo mật và an toàn hệ CSDL (Tiết 1)', 33: 'Bài 15. Bảo mật và an toàn hệ CSDL (Tiết 2)',
    34: 'Bài 16. Công việc quản trị CSDL (Tiết 1)', 35: 'Bài 16. Công việc quản trị CSDL (Tiết 2)',
    36: 'Kiểm tra cuối kì I (K12online)',
    37: 'Bài 17. Quản trị CSDL trên máy tính (Tiết 1)', 38: 'Bài 17. Quản trị CSDL trên máy tính (Tiết 2)',
    39: 'Bài 18. Xác định cấu trúc bảng và trường khóa (TH 1)', 40: 'Bài 18. Xác định cấu trúc bảng và trường khóa (TH 2)',
  };

  function getPPCTTitle(grade, weekNum, orderInWeek) {
    const p = Math.max(1, Math.min(70, (weekNum - 1) * 2 + orderInWeek));
    if (Number(grade) === 10) return `PPCT Tiết ${p}: ${PPCT_10[p] || 'Theo kế hoạch Tin học 10'}`;
    if (Number(grade) === 11) return `PPCT Tiết ${p}: ${PPCT_11[p] || 'Theo kế hoạch Tin học 11'}`;
    return `PPCT Tiết ${p}`;
  }

  function getDailyInspiration(isoDate) {
    const [yy, mm, dd] = isoDate.split('-').map(Number);
    const jd = jdFromDate(dd, mm, yy);
    const lunar = solarToLunar(dd, mm, yy);
    const quote = DAILY_QUOTES[jd % DAILY_QUOTES.length];
    const anchorJd = jdFromDate(15, 12, 2026);
    const idx = ((jd - anchorJd) % LUCKY_THEMES.length + LUCKY_THEMES.length) % LUCKY_THEMES.length;
    return { lunar, quote, lucky: LUCKY_THEMES[idx] };
  }

  global.LunarWisdom = {
    solarToLunar,
    getDailyInspiration,
    getPPCTTitle,
  };
})(window);
