'use strict';

function mediaKeys(db) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('media').objectStore('media').getAllKeys();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openStoredMedia(db, path) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('media').objectStore('media').get(path);
    request.onsuccess = () => request.result ? resolve(request.result) : reject(Error('找不到已匯入的媒體'));
    request.onerror = () => reject(request.error);
  });
}

async function loadMedia(db, media) {
  for (const path of await mediaKeys(db)) media.set(path, {getFile: () => openStoredMedia(db, path)});
}

function pairSelectedMedia(records, files) {
  const normalized = path => path.replace(/\\/g, '/').normalize('NFC').replace(/^\.\//, '');
  const relative = path => {
    const clean = normalized(path);
    const posts = clean.match(/(?:^|\/)posts\/(.+)$/i);
    return posts ? 'posts/' + posts[1] : clean;
  };
  const add = (map, key, value) => {
    if (map.has(key) && map.get(key) !== value) map.set(key, null);
    else map.set(key, value);
  };
  const byPath = new Map();
  const byName = new Map();
  const selectedByName = new Map();
  const matches = new Map();
  for (const post of records.values()) {
    for (const path of post.files) {
      add(byPath, relative(path), path);
      add(byName, normalized(path).split('/').at(-1), path);
    }
  }
  for (const file of files) {
    add(selectedByName, normalized(file.name), file);
    const path = file.webkitRelativePath && byPath.get(relative(file.webkitRelativePath));
    if (path && file.size) add(matches, path, file);
  }
  for (const [name, file] of selectedByName) {
    const path = byName.get(name);
    if (file?.size && path && !matches.has(path)) matches.set(path, file);
  }
  return [...matches].filter(([, file]) => file);
}

function storeMediaBatch(db, batch) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('media', 'readwrite');
    const store = transaction.objectStore('media');
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || Error('無法儲存照片'));
    for (const [path, file] of batch) store.put(file, path);
  });
}

function scanMedia(records, media, files) {
  const candidates = files.filter(file => /\.(jpe?g|png|gif|webp|avif|mp4|mov)$/i.test(file.name));
  const pairs = pairSelectedMedia(records, candidates);
  const matches = pairs.filter(([path]) => !media.has(path));
  return {matches, mediaCount: candidates.length, existingCount: pairs.length - matches.length,
    unmatchedCount: candidates.length - new Set(pairs.map(([, file]) => file)).size};
}

async function importMedia(db, records, media, files, status, render, jsonCount, indexReport='') {
  const {matches, mediaCount, existingCount, unmatchedCount} = scanMedia(records, media, files);
  let saved = 0;
  try {
    for (let offset = 0; offset < matches.length; offset += 16) {
      const batch = matches.slice(offset, offset + 16);
      await storeMediaBatch(db, batch);
      for (const [path] of batch) media.set(path, {getFile: () => openStoredMedia(db, path)});
      saved += batch.length;
      status('正在匯入媒體 '+saved+' / '+matches.length);
    }
  } catch (error) {
    throw Error('已儲存 '+saved+' 個媒體。'+(error.name === 'QuotaExceededError' ? '手機儲存空間不足' : '無法繼續儲存'));
  } finally {
    render();
  }
  const summary = ['掃描 '+files.length+' 個檔案', '媒體 '+mediaCount+' 個', '本次儲存 '+saved+' 個',
    '先前已配對 '+existingCount+' 個', '待配對 '+unmatchedCount+' 個'];
  if (Number.isInteger(jsonCount)) summary.splice(1, 0, 'Facebook JSON '+jsonCount+' 份');
  status([summary.join('，'), indexReport].filter(Boolean).join('｜'));
}
