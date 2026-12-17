# Hướng Dẫn Xuất File `.APK` / `.AAB` (CH Play) & `.IPA` (App Store)

Dự án **Lịch Nhắc Việc Thông Minh (Bản Beta)** đã được nâng cấp sang kiến trúc **100% Offline-First + Capacitor 6** (mọi dữ liệu lịch, tính Âm lịch, đọc/xuất Excel `.xlsx`, xuất lịch `.ics`, thông báo màn hình khóa và đọc giọng nói Tiếng Việt đều chạy độc lập ngay trên điện thoại, **không tốn chi phí thuê máy chủ**).

---

## Cách 1: Xuất file `.APK` (cài thử ngay) và `.AAB` (nộp CH Play) KHÔNG CẦN cài phần mềm nặng trên máy (Khuyên dùng)

Dự án đã tích hợp sẵn dây chuyền đóng gói đám mây tự động tại `.github/workflows/build-mobile-store.yml`:

1. Đăng nhập tài khoản [GitHub.com](https://github.com) (miễn phí) → bấm **New repository** tạo kho mới (chọn *Private* hoặc *Public*).
2. Kéo thả toàn bộ các tệp trong thư mục `e:\Ai Agent\LichNhacViec` lên kho GitHub đó (hoặc dùng phần mềm *GitHub Desktop*).
3. Mở tab **Actions** trên GitHub → chọn workflow **Build Android APK & AAB (CH Play) + iOS (App Store)** → bấm **Run workflow**.
4. Sau khoảng **3 – 4 phút**, GitHub tự động biên dịch và trả về ngay ở mục **Artifacts**:
   - `LichNhacViec-Beta-Android-APK.zip` → giải nén lấy file **`app-debug.apk`** gửi qua Zalo/Drive vào điện thoại Android để **cài thử nghiệm Beta ngay lập tức**!
   - `LichNhacViec-CHPlay-Bundle-AAB.zip` → chứa file **`app-release.aab`** đúng chuẩn nộp lên **Google Play Console (CH Play)**.
   - `LichNhacViec-iOS-Xcode-Project.zip` → dự án Xcode hoàn chỉnh đã gắn sẵn Icon `1024×1024` cho **App Store**.

---

## Cách 2: Đóng gói trực tiếp ngay trên máy tính Windows của thầy

1. Cài đặt **Node.js LTS** (mở PowerShell gõ `winget install OpenJS.NodeJS.LTS`) và cài **Android Studio** (từ trang chủ `developer.android.com/studio`).
2. Nháy đúp vào tệp **`Build_APK_AAB_Tren_Windows.bat`** trong thư mục dự án.
3. Khi Android Studio mở ra:
   - **Để xuất file `.APK` cài thử Beta:** Chọn menu **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
   - **Để xuất file `.AAB` có chữ ký số nộp lên CH Play:** Chọn menu **Build → Generate Signed Bundle / APK → Android App Bundle** → bấm *Create new...* để tạo khóa `keystore.jks` riêng của thầy (cất kỹ file khóa này để cập nhật các bản sau) → chọn **release** → **Create**.

---

## Hồ sơ đã chuẩn bị sẵn trong dự án để nộp lên CH Play & App Store

- **Tên gói định danh (Package / Bundle ID):** `vn.lichnhacviec.thongminh`
- **Icon CH Play (`512×512`):** `www/assets/icon-512.png`
- **Icon App Store (`1024×1024` không trong suốt chuẩn Apple):** `www/assets/icon-1024.png`
- **Trang Chính sách bảo mật (Privacy Policy bắt buộc khi nộp Store):** `www/privacy.html` (khi đăng ký Store, thầy có thể bật GitHub Pages cho kho của mình để lấy link `https://<ten-tai-khoan>.github.io/<ten-kho>/www/privacy.html` điền vào mục Privacy Policy URL của Google Play & App Store).
