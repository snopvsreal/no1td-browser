'use strict';

// Windows: Chromium không ghi được tệp có đường dẫn khoảng 250 ký tự (giới hạn MAX_PATH). Kiểm thử Electron tạo
// thêm ~150 ký tự thư mục con dưới dự án (.test-data\run-…\control-empty-data\Partitions\…\IndexedDB\…).
// Đo 19/11/2026: thư mục dự án 101 ký tự => IndexedDB "Unable to create writable file" và kiểm thử trượt
// khó hiểu; 26 và 35 ký tự => chạy được. 80 là ngưỡng thận trọng chọn cho bộ thử. Dừng sớm với thông báo rõ thay vì trượt giữa chừng.
const MAX_PROJECT_PATH = 80;

function assertShortProjectPath(root, { platform = process.platform, exit = process.exit } = {}) {
  if (platform !== 'win32' || root.length <= MAX_PROJECT_PATH) return true;
  console.error(`\nĐường dẫn thư mục dự án dài ${root.length} ký tự; bộ kiểm thử này trên Windows chỉ chạy với tối đa `
    + `${MAX_PROJECT_PATH} ký tự (ngưỡng thận trọng, không phải giới hạn chung của Windows):\n  ${root}\n`
    + 'Kiểm thử tạo thêm ~150 ký tự thư mục con; Chromium không ghi được tệp ở đường dẫn quá dài nên sẽ trượt giữa chừng.\n'
    + 'Chuyển dự án lên chỗ ngắn hơn, VD C:\\no1td-browser hoặc Desktop.');
  exit(2);
  return false;
}

module.exports = { assertShortProjectPath, MAX_PROJECT_PATH };
