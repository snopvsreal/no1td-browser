'use strict';

// Danh sách hồ sơ của đợt 0. Mỗi hồ sơ có một partition "persist:" riêng,
// nên Electron lưu cookie/localStorage/IndexedDB vào thư mục
// <userData>/Partitions/<tên> riêng biệt.
const PROFILES = Object.freeze([
  Object.freeze({ id: 'A', partition: 'persist:no1td-profile-a', title: 'no1td · Hồ sơ A' }),
  Object.freeze({ id: 'B', partition: 'persist:no1td-profile-b', title: 'no1td · Hồ sơ B' }),
]);

module.exports = { PROFILES };
