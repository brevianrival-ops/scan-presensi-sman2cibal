/**
 * ====================================================================
 * PWA SCANNER PRESENSI - LOGIC UTAMA
 * ====================================================================
 * WAJIB DIISI: ganti nilai APPS_SCRIPT_URL di bawah dengan URL Web App
 * Apps Script kamu sendiri, format:
 *   https://script.google.com/macros/s/XXXXXXXXXXXXXXXXXXXXX/exec
 * ====================================================================
 */
const APPS_SCRIPT_URL = "GANTI_DENGAN_URL_WEB_APP_APPS_SCRIPT_ANDA";

// ----------------------------------------------------------------------
// STATE GLOBAL
// ----------------------------------------------------------------------
const state = {
  token: null,
  nama: null,
  role: null,
  idUser: null,
  modeAktif: 'siswa',   // 'siswa' | 'mandiri'
  sesiAktif: null,       // { id_sesi, kelas, mapel, ... } -- untuk mode siswa
  html5QrInstance: null,
  sedangMemproses: false
};

const STORAGE_KEY = 'pwa_scanner_session';

// ----------------------------------------------------------------------
// JSONP HELPER -- satu-satunya cara komunikasi yang andal ke Apps Script,
// karena fetch() akan selalu diblokir (Apps Script tidak mengirim header
// CORS sama sekali pada responsnya).
// ----------------------------------------------------------------------
let jsonpCounter = 0;

function panggilAppsScript(params) {
  return new Promise((resolve, reject) => {
    if (!APPS_SCRIPT_URL || APPS_SCRIPT_URL.indexOf('GANTI_DENGAN_URL') !== -1) {
      reject(new Error('APPS_SCRIPT_URL belum diisi di app.js. Edit file ini dan masukkan URL Web App Apps Script Anda.'));
      return;
    }

    const namaCallback = 'jsonpCallback_' + (++jsonpCounter) + '_' + Date.now();
    const timeoutMs = 15000;

    let sudahSelesai = false;
    const bersihkan = () => {
      delete window[namaCallback];
      const scriptEl = document.getElementById(namaCallback);
      if (scriptEl) scriptEl.remove();
      clearTimeout(timer);
    };

    window[namaCallback] = function(hasil) {
      if (sudahSelesai) return;
      sudahSelesai = true;
      bersihkan();
      resolve(hasil);
    };

    const timer = setTimeout(() => {
      if (sudahSelesai) return;
      sudahSelesai = true;
      bersihkan();
      reject(new Error('Waktu permintaan ke server habis. Periksa koneksi internet Anda.'));
    }, timeoutMs);

    const queryParts = Object.keys(params).map(k =>
      encodeURIComponent(k) + '=' + encodeURIComponent(params[k])
    );
    queryParts.push('callback=' + namaCallback);

    const scriptEl = document.createElement('script');
    scriptEl.id = namaCallback;
    scriptEl.src = APPS_SCRIPT_URL + '?' + queryParts.join('&');
    scriptEl.onerror = function() {
      if (sudahSelesai) return;
      sudahSelesai = true;
      bersihkan();
      reject(new Error('Gagal menghubungi server. Periksa URL Apps Script atau koneksi internet.'));
    };
    document.body.appendChild(scriptEl);
  });
}

// ----------------------------------------------------------------------
// SESI LOGIN (disimpan di memori + localStorage milik PWA ini sendiri,
// TERPISAH dari sessionStorage Apps Script -- karena ini domain berbeda)
// ----------------------------------------------------------------------
function simpanSesi() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      token: state.token, nama: state.nama, role: state.role, idUser: state.idUser
    }));
  } catch (e) { /* localStorage mungkin tidak tersedia, abaikan */ }
}

function muatSesiTersimpan() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    state.token = data.token; state.nama = data.nama; state.role = data.role; state.idUser = data.idUser;
    return !!state.token;
  } catch (e) {
    return false;
  }
}

function hapusSesiTersimpan() {
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
}

// ----------------------------------------------------------------------
// LOGIN
// ----------------------------------------------------------------------
async function prosesLogin() {
  const username = document.getElementById('input-username').value.trim();
  const password = document.getElementById('input-password').value;
  const btn = document.getElementById('btn-login-submit');
  const errorBox = document.getElementById('login-error-box');

  errorBox.style.display = 'none';
  btn.disabled = true;
  btn.innerHTML = '<span class="loading-spinner"></span> Memproses...';

  try {
    const res = await panggilAppsScript({ action: 'login', username, password });
    if (!res.success) throw new Error(res.message);

    state.token = res.token;
    state.nama = res.nama;
    state.role = res.role;
    state.idUser = res.id_user;
    simpanSesi();

    tampilkanViewScanner();
  } catch (err) {
    errorBox.textContent = err.message || err.toString();
    errorBox.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.innerHTML = 'Masuk';
  }
}

function logout() {
  if (!confirm('Keluar dari Scan Presensi?')) return;
  hentikanKamera();
  hapusSesiTersimpan();
  state.token = null; state.nama = null; state.role = null; state.idUser = null; state.sesiAktif = null;
  document.getElementById('view-scanner').style.display = 'none';
  document.getElementById('view-login').style.display = 'flex';
  document.getElementById('btn-logout').classList.add('hidden');
}

// ----------------------------------------------------------------------
// VIEW SWITCHING
// ----------------------------------------------------------------------
async function tampilkanViewScanner() {
  document.getElementById('view-login').style.display = 'none';
  document.getElementById('view-scanner').style.display = 'flex';
  document.getElementById('btn-logout').classList.remove('hidden');
  document.getElementById('header-user-info').textContent = state.nama + ' · Guru';

  await muatSesiAktifGuru();
  gantiMode('siswa');
}

async function muatSesiAktifGuru() {
  try {
    const res = await panggilAppsScript({ action: 'sesiAktifGuru', token: state.token });
    if (res.success && res.data && res.data.length > 0) {
      state.sesiAktif = res.data[0]; // ambil sesi pertama jika ada lebih dari satu
    } else {
      state.sesiAktif = null;
    }
  } catch (e) {
    state.sesiAktif = null;
  }
  perbaruiSesiInfoBar();
}

function perbaruiSesiInfoBar() {
  const bar = document.getElementById('sesi-info-bar');
  if (state.modeAktif === 'siswa') {
    if (state.sesiAktif) {
      bar.style.display = 'block';
      bar.textContent = '📚 Sesi aktif: ' + state.sesiAktif.kelas + ' · ' + state.sesiAktif.mapel;
    } else {
      bar.style.display = 'block';
      bar.textContent = '⚠️ Belum ada sesi aktif. Buka sesi presensi dulu di sistem utama (browser).';
    }
  } else {
    bar.style.display = 'none';
  }
}

function gantiMode(mode) {
  state.modeAktif = mode;
  document.getElementById('tab-siswa').classList.toggle('active', mode === 'siswa');
  document.getElementById('tab-mandiri').classList.toggle('active', mode === 'mandiri');
  perbaruiSesiInfoBar();
  sembunyikanToast();

  if (mode === 'siswa' && !state.sesiAktif) {
    // Tetap nyalakan kamera supaya guru bisa lihat preview, tapi submit akan ditolak server jika tidak ada sesi
    muatSesiAktifGuru();
  }

  mulaiKamera();
}

// ----------------------------------------------------------------------
// KAMERA SCANNER
// ----------------------------------------------------------------------
function mulaiKamera() {
  hentikanKamera();

  const placeholder = document.getElementById('scanner-placeholder');
  placeholder.classList.remove('hidden');
  placeholder.textContent = 'Memuat kamera...';

  state.html5QrInstance = new Html5Qrcode('qr-reader');
  state.html5QrInstance.start(
    { facingMode: 'environment' },
    { fps: 10, qrbox: 240 },
    (decodedText) => { handleHasilScan(decodedText); },
    () => { /* abaikan error per-frame saat QR belum terdeteksi */ }
  ).then(() => {
    placeholder.classList.add('hidden');
  }).catch((err) => {
    placeholder.classList.remove('hidden');
    placeholder.innerHTML = '⚠️ Kamera tidak dapat diakses.<br>Pastikan izin kamera diberikan ke browser, atau gunakan input manual di bawah.';
    console.warn('Kamera error:', err);
  });
}

function hentikanKamera() {
  const instance = state.html5QrInstance;
  state.html5QrInstance = null;
  if (!instance) return;
  try {
    const hasil = instance.stop();
    if (hasil && typeof hasil.then === 'function') {
      hasil.then(() => { try { instance.clear(); } catch (e) {} }).catch(() => {});
    }
  } catch (e) {
    console.warn('Gagal menghentikan kamera (diabaikan):', e);
  }
}

// ----------------------------------------------------------------------
// SUBMIT HASIL SCAN
// ----------------------------------------------------------------------
function submitManual() {
  const kode = document.getElementById('input-manual-qr').value.trim();
  if (!kode) return;
  handleHasilScan(kode);
}

async function handleHasilScan(kodeQR) {
  if (state.sedangMemproses) return; // cegah scan ganda beruntun dalam beberapa frame
  state.sedangMemproses = true;

  tampilkanToast('warning', '⏳ Memproses ' + kodeQR + '...');

  try {
    let res;
    if (state.modeAktif === 'mandiri') {
      res = await panggilAppsScript({ action: 'scanMandiri', token: state.token, kodeQR });
    } else {
      if (!state.sesiAktif) {
        await muatSesiAktifGuru();
        if (!state.sesiAktif) {
          tampilkanToast('error', '⚠️ Tidak ada sesi presensi aktif. Buka sesi dulu di sistem utama.');
          state.sedangMemproses = false;
          return;
        }
      }
      res = await panggilAppsScript({ action: 'scanSiswa', token: state.token, idSesi: state.sesiAktif.id_sesi, kodeQR });
    }

    if (res.success) {
      tampilkanToast('success', '✅ ' + res.nama + ' - Hadir (' + (res.waktu || '') + ')');
    } else {
      tampilkanToast(res.duplikat ? 'warning' : 'error', (res.duplikat ? '⚠️ ' : '❌ ') + res.message);
    }
  } catch (err) {
    tampilkanToast('error', '❌ ' + (err.message || err.toString()));
  } finally {
    document.getElementById('input-manual-qr').value = '';
    // Beri jeda sebelum mengizinkan scan berikutnya, supaya tidak double-submit
    // dari frame kamera yang masih mendeteksi QR yang sama berturut-turut.
    setTimeout(() => { state.sedangMemproses = false; }, 1500);
  }
}

function tampilkanToast(jenis, teks) {
  const toast = document.getElementById('result-toast');
  toast.className = 'result-toast ' + jenis;
  toast.textContent = teks;
}

function sembunyikanToast() {
  const toast = document.getElementById('result-toast');
  toast.className = 'result-toast';
  toast.textContent = '';
}

// ----------------------------------------------------------------------
// INISIALISASI SAAT HALAMAN DIMUAT
// ----------------------------------------------------------------------
window.addEventListener('DOMContentLoaded', () => {
  if (muatSesiTersimpan()) {
    tampilkanViewScanner();
  }

  // Enter di kolom manual QR langsung kirim
  document.getElementById('input-manual-qr').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') submitManual();
  });
});

// Registrasi Service Worker untuk dukungan PWA (install ke home screen, dll)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => {
      console.warn('Service worker gagal didaftarkan (tidak fatal):', err);
    });
  });
}
