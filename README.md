[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Elluddd/diff-speed-20261127/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Elluddd/diff-speed-20261127/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed-20261127

Drop-in yang lebih cepat untuk `makefun-diff` 1.0.0 — menjawab **persis sama**
(byte-identik) di semua kasus, dengan CPU time lebih rendah.

Entry untuk bounty [Diff two texts faster](https://make.fun/bounty/diff-speed-01-run-20261126)
(`diff-speed-01-run-20261126`).

## Cara kerja

- `solve.js` — ES module, mengekspor `run({old, new})` yang mengembalikan
  string patch `makefun-diff/1 ...`. Implementasi setia 100% pada spesifikasi
  brief: potong teks setelah tiap `\n` (`\r` bagian dari baris), trim awalan
  dan akhiran umum, lalu pencarian greedy Myers di bagian tengah dengan
  aturan seri **penghapusan dipilih bila penghapusan dan penyisipan mencapai
  titik yang sama** (jsdiff memilih penyisipan), snake mengikuti run baris
  sama sejauh mungkin, dan patch diformat dengan konteks 3 baris
  (dua run yang jaraknya ≤ 6 baris sama berbagi satu hunk; baris tanpa
  newline akhir ditulis dengan satu newline lalu baris `%`).
- `main.ts` — program yang dijalankan harness: membaca satu kasus JSON
  `{old, new}` dari stdin (atau dari path file sebagai argumen) dan menulis
  jawaban (satu JSON string) ke stdout.

## Optimasi kecepatan (tanpa mengubah hasil)

- Baris di-intern menjadi integer — hot loop Myers membandingkan integer,
  bukan string.
- Typed arrays (`Int32Array` / `Uint8Array`) untuk array V Myers dan daftar op.
- Alokasi minimal di hot loop; snapshot V per-D hanya sebagai slice `2D+1`.

## Menjalankan

```sh
# dari stdin
echo '{"old":"a\nb\n","new":"a\nc\n"}' | node main.ts

# dari file kasus
node main.ts case.json
```

Contoh keluaran (satu JSON string di stdout):

```json
"makefun-diff/1 old=2 new=2 hunks=1 deleted=1 inserted=1\n@ 1 2 1 2\n=a\n-b\n+c\n"
```

Tidak ada dependensi, tidak ada network, tidak ada file hasil generate —
entry membangun jawabannya saat jalan.

## Verifikasi

` solve.js` diuji terhadap implementasi referensi independen (Myers dengan
penyimpanan path penuh, bukan snapshot+backtrack) plus brute-force LCS untuk
kasus kecil: ratusan kasus acak (berbagai ukuran, blok umum besar,
semua-beda, teks identik) dan edge cases (teks kosong, tanpa trailing
newline, `\r` di dalam baris, baris duplikat, satu baris) — semua jawaban
byte-identik, dan setiap patch yang dihasilkan bila diterapkan ke teks lama
menghasilkan tepat teks baru. Detail angka ada di laporan build.

## Lisensi

MIT — lihat [LICENSE](LICENSE).
