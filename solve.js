// solve.js — drop-in pengganti makefun-diff 1.0.0 yang lebih cepat, jawaban byte-identik.
// ES module. run({old, new}) -> string patch "makefun-diff/1 ...".
//
// Spesifikasi yang diimplementasikan (dari brief bounty):
// - Teks dipotong setelah tiap "\n" (satu-satunya pemisah; "\r" bagian dari baris).
//   Baris terakhir tanpa "\n" tetap satu baris. Dua baris sama hanya bila unit
//   kodenya sama persis, termasuk ada/tidaknya newline.
// - Edit script: awalan umum dipertahankan, lalu akhiran umum dari sisa baris;
//   di antaranya pencarian greedy Myers dari baris pertama. Di tiap diagonal
//   disimpan path yang mencapai paling jauh ke teks lama; bila penghapusan dan
//   penyisipan mencapai titik yang sama, dipilih PENGHAPUSAN (jsdiff memilih
//   penyisipan). Tidak pernah melewati ujung kedua teks (snake dibatasi
//   x < n && y < m), tidak memangkas diagonal tepi, dan setiap run baris yang
//   sama di kedua teks diikuti sejauh mungkin (snake). Path pertama yang
//   mencapai kedua ujung adalah script-nya.
// - Patch: "makefun-diff/1 old=N new=M hunks=H deleted=D inserted=I", lalu tiap
//   hunk "@ os ol ns nl" (os = 1 + baris lama sebelum hunk, dst.) dan satu baris
//   per baris yang dicakup ("=" dipertahankan, "-" dihapus, "+" disisip).
//   Tiap run perubahan mencantumkan penghapusannya sebelum penyisipannya dan
//   menampilkan sampai 3 baris dipertahankan sebelum dan sesudahnya; dua run
//   yang jaraknya paling banyak 6 baris dipertahankan berbagi satu hunk.
//   Baris yang mengakhiri teksnya tanpa newline ditulis dengan satu newline
//   lalu diikuti baris "%". Teks identik hanya baris pertama saja.
//
// Optimasi (tanpa mengubah hasil):
// - Awalan/akhiran umum dibandingkan sebagai string sekali jalan (murah).
// - Myers dua fase: fase pertama membandingkan string langsung (tanpa biaya
//   interning) sampai D=64 — cukup untuk teks yang mirip, kasus umum diff.
//   Bila D melampaui 64, fase kedua mengulang dengan baris tengah yang
//   di-intern jadi integer, sehingga hot loop membandingkan integer bukan
//   string. Kedua fase memakai algoritma dan aturan seri yang sama persis,
//   jadi hasilnya byte-identik.
// - Typed arrays (Int32Array / Uint8Array) untuk array V Myers dan daftar op.
// - Snapshot V per-D hanya sebagai slice 2D+1 (bukan salinan array penuh).
// - Penulisan op di-inline ke typed array (tanpa closure call per op).

function splitLines(text) {
  if (text === "") return [];
  const lines = [];
  let start = 0;
  for (;;) {
    const idx = text.indexOf("\n", start);
    if (idx === -1) {
      lines.push(text.slice(start));
      break;
    }
    lines.push(text.slice(start, idx + 1));
    start = idx + 1;
    if (start === text.length) break;
  }
  return lines;
}

export function run(input) {
  if (!input || typeof input !== "object") {
    throw new TypeError("input must be an object {old, new}");
  }
  const oldText = input.old;
  const newText = input.new;
  if (typeof oldText !== "string" || typeof newText !== "string") {
    throw new TypeError("input.old and input.new must be strings");
  }

  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const N = oldLines.length;
  const M = newLines.length;

  // --- Trim awalan umum, lalu akhiran umum dari sisa baris (banding string).
  const minNM = N < M ? N : M;
  let p = 0;
  while (p < minNM && oldLines[p] === newLines[p]) p++;
  let s = 0;
  while (s < N - p && s < M - p && oldLines[N - 1 - s] === newLines[M - 1 - s]) s++;
  const n = N - p - s; // panjang tengah (teks lama)
  const m = M - p - s; // panjang tengah (teks baru)

  // --- Daftar op: 0 = sama, 1 = hapus (baris lama), 2 = sisip (baris baru).
  // --- Kapasitas N+M aman: tiap baris lama muncul tepat sekali sebagai
  // --- sama/hapus, tiap baris baru tepat sekali sebagai sama/sisip.
  const cap = N + M;
  const opType = new Uint8Array(cap);
  const opOld = new Int32Array(cap);
  const opNew = new Int32Array(cap);
  let opLen = 0;
  for (let i = 0; i < p; i++) {
    opType[opLen] = 0;
    opOld[opLen] = i;
    opNew[opLen] = i;
    opLen++;
  }

  // --- Myers greedy di bagian tengah (koordinat tengah 0..n / 0..m).
  // --- solveMiddle(oldArr, newArr, dCap): forward + backtrack; mengembalikan
  // --- daftar op tengah yang dikumpulkan terbalik, atau null bila ujung
  // --- belum tercapai pada D=dCap. "===" bekerja sama untuk string maupun
  // --- integer, jadi kedua fase setia pada spec yang sama.
  const solveMiddle = (oldArr, newArr, dCap) => {
    const nn = oldArr.length;
    const mm = newArr.length;
    const max = nn + mm;
    const offset = max;
    const V = new Int32Array(2 * max + 1);
    // trace[d] = snapshot V sesudah D=d, panjang 2d+1, indeks k+d.
    const trace = [];
    let foundD = -1;
    outer: for (let D = 0; D <= max && D <= dCap; D++) {
      for (let k = -D; k <= D; k += 2) {
        let x;
        if (k === -D) {
          x = V[offset + k + 1]; // tepi: harus penyisipan
        } else if (k === D) {
          x = V[offset + k - 1] + 1; // tepi: harus penghapusan
        } else if (V[offset + k - 1] + 1 < V[offset + k + 1]) {
          x = V[offset + k + 1]; // penyisipan mencapai strictly lebih jauh
        } else {
          // Penghapusan mencapai lebih jauh, ATAU seri -> pilih penghapusan.
          x = V[offset + k - 1] + 1;
        }
        let y = x - k;
        // Snake: ikuti run baris sama sejauh mungkin, tanpa lewati ujung.
        while (x < nn && y < mm && oldArr[x] === newArr[y]) {
          x++;
          y++;
        }
        V[offset + k] = x;
        if (x >= nn && y >= mm) {
          foundD = D;
          break outer;
        }
      }
      const snap = new Int32Array(2 * D + 1);
      for (let k = -D; k <= D; k += 2) snap[k + D] = V[offset + k];
      trace.push(snap);
    }
    if (foundD === -1) return null;

    // Backtrack dari (nn, mm) ke (0, 0). Aturan seri yang sama: hapus bila
    // xDel >= xIns.
    const revT = [];
    const revO = [];
    const revN = [];
    let x = nn;
    let y = mm;
    for (let d = foundD; d > 0; d--) {
      const vPrev = trace[d - 1]; // panjang 2(d-1)+1, indeks k+(d-1)
      const k = x - y;
      let prevK;
      if (k === -d) {
        prevK = k + 1; // tepi: datang dari penyisipan
      } else if (k === d) {
        prevK = k - 1; // tepi: datang dari penghapusan
      } else {
        const xDel = vPrev[k - 1 + (d - 1)] + 1;
        const xIns = vPrev[k + 1 + (d - 1)];
        prevK = xDel >= xIns ? k - 1 : k + 1;
      }
      const prevX = vPrev[prevK + (d - 1)];
      const prevY = prevX - prevK;
      let sx;
      let sy;
      let isIns;
      if (prevK === k + 1) {
        isIns = true;
        sx = prevX;
        sy = prevY + 1;
      } else {
        isIns = false;
        sx = prevX + 1;
        sy = prevY;
      }
      // Snake (sx,sy) -> (x,y), dikumpulkan terbalik.
      for (let j = x - 1; j >= sx; j--) {
        revT.push(0);
        revO.push(j);
        revN.push(sy + (j - sx));
      }
      if (isIns) {
        revT.push(2);
        revO.push(-1);
        revN.push(sy - 1);
      } else {
        revT.push(1);
        revO.push(prevX);
        revN.push(-1);
      }
      x = prevX;
      y = prevY;
    }
    // Snake D=0 dari (0,0) ke (x,y): diagonal, jadi indeks lama == baru.
    for (let j = x - 1; j >= 0; j--) {
      revT.push(0);
      revO.push(j);
      revN.push(j + (y - x));
    }
    return { revT, revO, revN };
  };

  if (n === 0) {
    for (let j = 0; j < m; j++) {
      opType[opLen] = 2;
      opOld[opLen] = -1;
      opNew[opLen] = p + j;
      opLen++;
    }
  } else if (m === 0) {
    for (let i = 0; i < n; i++) {
      opType[opLen] = 1;
      opOld[opLen] = p + i;
      opNew[opLen] = -1;
      opLen++;
    }
  } else {
    // Fase 1: banding string, D dibatasi 64. Fase 2 (bila perlu): intern.
    let rev = solveMiddle(oldLines.slice(p, p + n), newLines.slice(p, p + m), 64);
    if (rev === null) {
      const idMap = new Map();
      let nextId = 0;
      const oldMid = new Int32Array(n);
      for (let x = 0; x < n; x++) {
        const line = oldLines[p + x];
        let id = idMap.get(line);
        if (id === undefined) {
          id = nextId++;
          idMap.set(line, id);
        }
        oldMid[x] = id;
      }
      const newMid = new Int32Array(m);
      for (let y = 0; y < m; y++) {
        const line = newLines[p + y];
        let id = idMap.get(line);
        if (id === undefined) {
          id = nextId++;
          idMap.set(line, id);
        }
        newMid[y] = id;
      }
      rev = solveMiddle(oldMid, newMid, Infinity);
    }
    const { revT, revO, revN } = rev;
    for (let i = revT.length - 1; i >= 0; i--) {
      const t = revT[i];
      opType[opLen] = t;
      opOld[opLen] = revO[i] >= 0 ? p + revO[i] : -1;
      opNew[opLen] = revN[i] >= 0 ? p + revN[i] : -1;
      opLen++;
    }
  }

  for (let j = 0; j < s; j++) {
    opType[opLen] = 0;
    opOld[opLen] = N - s + j;
    opNew[opLen] = M - s + j;
    opLen++;
  }

  // --- Hitung posisi baris sebelum tiap op (untuk header hunk).
  const oldBefore = new Int32Array(opLen + 1);
  const newBefore = new Int32Array(opLen + 1);
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < opLen; i++) {
    const t = opType[i];
    oldBefore[i + 1] = oldBefore[i] + (t === 0 || t === 1 ? 1 : 0);
    newBefore[i + 1] = newBefore[i] + (t === 0 || t === 2 ? 1 : 0);
    if (t === 1) deleted++;
    else if (t === 2) inserted++;
  }

  // --- Kelompokkan run perubahan: dua run dengan jarak <= 6 baris sama
  // --- berbagi satu hunk; jarak > 6 jadi hunk terpisah.
  const groups = [];
  let gFirst = -1;
  let gLast = -1;
  for (let i = 0; i < opLen; i++) {
    if (opType[i] !== 0) {
      if (gFirst === -1) {
        gFirst = i;
        gLast = i;
      } else if (i - gLast - 1 > 6) {
        groups.push([gFirst, gLast]);
        gFirst = i;
        gLast = i;
      } else {
        gLast = i;
      }
    }
  }
  if (gFirst !== -1) groups.push([gFirst, gLast]);

  // --- Susun patch.
  const out = [];
  out.push(
    `makefun-diff/1 old=${N} new=${M} hunks=${groups.length} deleted=${deleted} inserted=${inserted}\n`,
  );
  const emitLine = (t, oi) => {
    let prefix;
    let line;
    if (t === 0) {
      prefix = "=";
      line = oldLines[opOld[oi]];
    } else if (t === 1) {
      prefix = "-";
      line = oldLines[opOld[oi]];
    } else {
      prefix = "+";
      line = newLines[opNew[oi]];
    }
    if (line.endsWith("\n")) out.push(prefix + line);
    else out.push(prefix + line + "\n%\n");
  };
  for (const [gf, gl] of groups) {
    let before = 0;
    for (let i = gf - 1; i >= 0 && before < 3 && opType[i] === 0; i--) before++;
    let after = 0;
    for (let i = gl + 1; i < opLen && after < 3 && opType[i] === 0; i++) after++;
    const hs = gf - before;
    const he = gl + after;
    const os = oldBefore[hs] + 1;
    const ol = oldBefore[he + 1] - oldBefore[hs];
    const ns = newBefore[hs] + 1;
    const nl = newBefore[he + 1] - newBefore[hs];
    out.push(`@ ${os} ${ol} ${ns} ${nl}\n`);
    let idx = hs;
    while (idx <= he) {
      if (opType[idx] === 0) {
        emitLine(0, idx);
        idx++;
      } else {
        let runEnd = idx;
        while (runEnd <= he && opType[runEnd] !== 0) runEnd++;
        // Tiap run: penghapusan dulu, baru penyisipan.
        for (let j = idx; j < runEnd; j++) if (opType[j] === 1) emitLine(1, j);
        for (let j = idx; j < runEnd; j++) if (opType[j] === 2) emitLine(2, j);
        idx = runEnd;
      }
    }
  }
  return out.join("");
}

export default run;
