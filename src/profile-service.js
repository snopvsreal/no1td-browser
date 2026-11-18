'use strict';

// Đợt 1: logic quản lý hồ sơ không phụ thuộc Electron (kiểm thử được bằng Node thuần).
// src/main.js dùng module này để xử lý yêu cầu từ cửa sổ quản lý (qua IPC).
//
// Dữ liệu từ renderer luôn bị coi là không tin cậy: chỉ nhận đúng các trường cho phép,
// đúng kiểu, rồi mới chuyển cho profile-store (nơi kiểm tra độ dài/định dạng).

// Hồ sơ của đợt 0. Khi CSDL hồ sơ được tạo lần đầu, tạo sẵn hai hồ sơ này trỏ vào
// đúng partition cũ để không mất cookie/đăng nhập đã có.
const LEGACY_PROFILES = Object.freeze([
  Object.freeze({ name: 'Hồ sơ A', partition: 'persist:no1td-profile-a' }),
  Object.freeze({ name: 'Hồ sơ B', partition: 'persist:no1td-profile-b' }),
]);

const APP_LABEL = 'no1td';
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

function serviceError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

// Chỉ tạo khi CSDL vừa được tạo (schema trước migration = 0) và chưa có hồ sơ nào.
// Người dùng xóa hết hồ sơ sau đó thì KHÔNG tạo lại.
function seedLegacyProfiles(store) {
  if (store.initialSchemaVersion() !== 0) return [];
  if (store.listProfiles().length > 0) return [];
  return LEGACY_PROFILES.map((p) => store.createProfile({ name: p.name, partition: p.partition }));
}

function windowTitle(profile) {
  return `${APP_LABEL} · ${profile.name}`;
}

function assertPlainObject(v, what) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw serviceError('NO1TD_INVALID_PROFILE', `${what} phải là object`);
  }
}

function pickStrings(input, allowed, what) {
  assertPlainObject(input, what);
  const out = {};
  for (const key of Object.keys(input)) {
    if (!allowed.includes(key)) throw serviceError('NO1TD_INVALID_PROFILE', `Trường không được phép: ${key}`);
    if (typeof input[key] !== 'string') throw serviceError('NO1TD_INVALID_PROFILE', `${key} phải là chuỗi`);
    out[key] = input[key];
  }
  return out;
}

function parseId(id) {
  if (typeof id !== 'string' || !ID_RE.test(id)) throw serviceError('NO1TD_INVALID_PROFILE', 'id hồ sơ không hợp lệ');
  return id;
}

// Dịch vụ hồ sơ.
//   store  : kết quả openProfileStore()
//   runtime: cầu nối tới Electron (main.js cung cấp; test cung cấp bản giả)
//     isOpen(id) -> boolean
//     open(profile) -> void              mở hoặc đưa cửa sổ hồ sơ lên trước
//     retitle(profile) -> void           cập nhật tiêu đề cửa sổ đang mở (nếu có)
//     clearData(profile) -> Promise      xóa cookie/storage/cache của partition
//   now    : thời điểm ISO (tiêm vào khi kiểm thử)
function createProfileService(store, runtime, { now = () => new Date().toISOString() } = {}) {
  const view = (p) => ({ ...p, isOpen: runtime.isOpen(p.id) });
  // Xóa gồm 2 lớp khóa:
  //  - removing (bộ nhớ): lượt xóa đang chạy, chặn cả lượt xóa thứ hai;
  //  - deletingAt (CSDL): đặt trước khi dọn dữ liệu, chỉ gỡ khi xóa xong metadata. Dọn lỗi giữa chừng hoặc
  //    app thoát thì hồ sơ vẫn ở trạng thái "đang xóa": không mở/sửa được, xóa lại được, tự làm tiếp khi khởi động.
  const removing = new Map(); // id -> Promise
  let closing = false;        // đang thoát app: từ chối thao tác mới
  let resumeJob = null;       // vòng tự xóa tiếp khi khởi động

  function assertOpenForWork() {
    if (closing) throw serviceError('NO1TD_SHUTTING_DOWN', 'Ứng dụng đang thoát');
  }

  function assertNotBusy(p) {
    if (removing.has(p.id)) throw serviceError('NO1TD_PROFILE_BUSY', `Hồ sơ "${p.name}" đang được xóa`);
    if (p.deletingAt) throw serviceError('NO1TD_PROFILE_BUSY', `Hồ sơ "${p.name}" xóa chưa xong; hãy bấm Xóa để làm tiếp`);
  }

  async function doRemove(p) {
    if (!store.markDeleting(p.id)) return false; // hồ sơ đã bị xóa ở nơi khác
    await runtime.clearData(p);
    store.deleteProfile(p.id);
    return true;
  }

  function startRemove(p) {
    const job = doRemove(p).finally(() => removing.delete(p.id));
    removing.set(p.id, job); // đặt đồng bộ, trước await đầu tiên
    return job;
  }

  function requireProfile(id) {
    const p = store.getProfile(parseId(id));
    if (!p) throw serviceError('NO1TD_PROFILE_NOT_FOUND', 'Không tìm thấy hồ sơ');
    return p;
  }

  return {
    list() {
      return store.listProfiles().map(view);
    },

    create(input) {
      assertOpenForWork();
      const { name, notes = '' } = pickStrings(input, ['name', 'notes'], 'Dữ liệu hồ sơ');
      if (name === undefined) throw serviceError('NO1TD_INVALID_PROFILE', 'Thiếu tên hồ sơ');
      // Partition luôn do ứng dụng sinh ra, renderer không chọn được.
      return view(store.createProfile({ name, notes }));
    },

    update(id, patch) {
      assertOpenForWork();
      const cur = requireProfile(id);
      assertNotBusy(cur);
      const clean = pickStrings(patch, ['name', 'notes'], 'Thay đổi');
      const updated = store.updateProfile(cur.id, clean);
      runtime.retitle(updated);
      return view(updated);
    },

    open(id) {
      assertOpenForWork();
      const p = requireProfile(id);
      assertNotBusy(p);
      const updated = store.updateProfile(p.id, { lastOpenedAt: now() });
      runtime.open(updated);
      return view(updated);
    },

    // Xóa hồ sơ: xóa dữ liệu duyệt web của partition rồi xóa metadata.
    // Không cho xóa khi hồ sơ đang mở.
    // Lỗi khi dọn dữ liệu: hồ sơ giữ trạng thái "đang xóa" (không mở được), người dùng xóa lại được.
    async remove(id) {
      assertOpenForWork();
      const p = requireProfile(id);
      if (removing.has(p.id)) throw serviceError('NO1TD_PROFILE_BUSY', `Hồ sơ "${p.name}" đang được xóa`);
      if (runtime.isOpen(p.id)) {
        throw serviceError('NO1TD_PROFILE_OPEN', `Hãy đóng cửa sổ "${p.name}" trước khi xóa`);
      }
      return startRemove(p);
    },

    // Gọi khi khởi động: làm tiếp các lượt xóa dở. Trả về [{ id, ok, error? }].
    // Mỗi hồ sơ được đọc lại ngay trước khi xóa (danh sách có thể đã cũ do người dùng xóa song song).
    resumePendingDeletions() {
      if (resumeJob) return resumeJob;
      resumeJob = (async () => {
        const out = [];
        for (const { id } of store.listDeleting()) {
          if (closing) break;
          if (removing.has(id)) {
            await removing.get(id).catch(() => {});
            continue;
          }
          const p = store.getProfile(id);
          if (!p || !p.deletingAt || runtime.isOpen(id)) continue;
          try {
            if (await startRemove(p)) out.push({ id, ok: true });
          } catch (err) {
            out.push({ id, ok: false, error: err });
          }
        }
        return out;
      })();
      return resumeJob;
    },

    // Thoát app: từ chối thao tác mới, chờ vòng tự xóa và mọi lượt xóa đang chạy. Gọi nhiều lần trả cùng kết quả.
    shutdown() {
      closing = true;
      return Promise.allSettled([resumeJob, ...removing.values()].filter(Boolean)).then(() => undefined);
    },
  };
}

// Chuyển lỗi thành dạng gửi qua IPC được (không lộ stack).
function toIpcError(err) {
  const code = typeof err?.code === 'string' && err.code.startsWith('NO1TD_') ? err.code : 'NO1TD_INTERNAL';
  const message = code === 'NO1TD_INTERNAL' ? 'Lỗi nội bộ, xem log của ứng dụng' : String(err.message);
  return { code, message };
}

module.exports = {
  LEGACY_PROFILES,
  seedLegacyProfiles,
  windowTitle,
  createProfileService,
  toIpcError,
};
