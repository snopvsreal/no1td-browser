'use strict';

// Service worker thử cho ca S14 (M2 B4e; Phụ lục B.3 "S14 hai pha"). Không chứa bí mật.
// Phiên bản = mã của lần đăng ký (?v=<mã pha a>): yêu cầu "mở lại" mang nhãn này để chứng minh nó đến từ worker CŨ.
//   - Tin nhắn { lenh: 'chay', ma, giay }: vòng gửi giữ sống bằng waitUntil — mỗi giây một yêu cầu /t/<ma>-sw-<n>. Trang đã rời đi
//     thì đây là nguồn yêu cầu DUY NHẤT (pha a: "sau khi đóng tab").
//   - Điều hướng tới /sw-thu?pha=b&ma=<mã>: gửi thêm một yêu cầu riêng /t/<mã>-mo-lai-<phiên bản> (pha b: "sau khi mở lại hồ sơ").

const PHIEN_BAN = (() => { const v = new URL(self.location.href).searchParams.get('v') || ''; return /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : 'khong-ro'; })();
const MA_HOP_LE = /^[A-Za-z0-9_-]{1,40}$/;
const ngu = (ms) => new Promise((r) => setTimeout(r, ms));

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.lenh !== 'chay' || !MA_HOP_LE.test(String(d.ma))) return;
  const giay = Math.min(Math.max(Number(d.giay) || 20, 1), 120);
  e.waitUntil((async () => {
    for (let n = 1; n <= giay; n += 1) {
      fetch(`/t/${d.ma}-sw-${n}?r=${Math.random().toString(36).slice(2, 8)}`, { cache: 'no-store' }).catch(() => {});
      await ngu(1000);
    }
  })());
});

self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  const u = new URL(e.request.url);
  if (u.pathname !== '/sw-thu' || u.searchParams.get('pha') !== 'b') return;
  const ma = u.searchParams.get('ma') || '';
  if (!MA_HOP_LE.test(ma)) return;
  e.waitUntil(fetch(`/t/${ma}-mo-lai-${PHIEN_BAN}?r=${Math.random().toString(36).slice(2, 8)}`, { cache: 'no-store' }).catch(() => {}));
});
