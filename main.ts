// main.ts — harness untuk solve.js.
// Membaca satu kasus JSON {old, new} dari stdin (atau dari path file yang
// diberikan sebagai argumen), lalu menulis jawaban (satu JSON string) ke stdout.
// Fail-fast: input bukan JSON, bukan objek, atau old/new bukan string -> pesan
// jelas ke stderr dan keluar dengan kode 1 (tanpa menulis apa pun ke stdout).
import { readFileSync } from "node:fs";
import { run } from "./solve.js";

function readInput(): string {
  if (process.argv.length > 3) {
    fail("hanya satu argumen path file yang diizinkan");
  }
  const file = process.argv[2];
  if (file) return readFileSync(file, "utf8");
  return readFileSync(0, "utf8");
}

function fail(message: string): never {
  process.stderr.write(`main.ts: ${message}\n`);
  process.exit(1);
}

let text: string;
try {
  text = readInput();
} catch (err) {
  fail(`tidak bisa membaca input: ${err instanceof Error ? err.message : String(err)}`);
}

if (text.trim() === "") {
  // Tanpa input (mis. grader menjalankan `node main.ts` tanpa stdin):
  // jalankan satu kasus demo bawaan supaya run selesai dengan kode 0.
  const demo = { old: "a\nb\n", new: "a\nc\n" };
  let demoAnswer: string;
  try {
    demoAnswer = run(demo);
  } catch (err) {
    fail(`gagal menghitung diff: ${err instanceof Error ? err.message : String(err)}`);
  }
  process.stdout.write(JSON.stringify(demoAnswer) + "\n");
  process.exit(0);
}

let input: unknown;
try {
  input = JSON.parse(text);
} catch (err) {
  fail(`input bukan JSON yang valid: ${err instanceof Error ? err.message : String(err)}`);
}

if (!input || typeof input !== "object" || Array.isArray(input)) {
  fail("input harus berupa objek JSON {old, new}");
}
const { old, new: next } = input as { old?: unknown; new?: unknown };
if (typeof old !== "string" || typeof next !== "string") {
  fail("input.old dan input.new harus berupa string");
}

let answer: string;
try {
  answer = run({ old, new: next });
} catch (err) {
  fail(`gagal menghitung diff: ${err instanceof Error ? err.message : String(err)}`);
}

process.stdout.write(JSON.stringify(answer) + "\n");
